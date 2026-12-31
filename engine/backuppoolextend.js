'use strict';
/**
 * kosmos#10544 poolup slice c1 (plan section 3, EXTEND PASS): before the walk reads a byte, extend the lock of every
 * predicted name that is PROVED with a lock before this run's manifest lock. No plaintext is needed: the proved seal says
 * which object S3 holds, and a retention request names its key, not its bytes.
 *
 * extendPass(deps, table, predicted, ctx) -> Promise of
 *   { ok: true, asked, extended, demoted }                 every short name was asked about, in order
 *   { ok: false, end, because, code?, asked, extended, demoted }   the run ends (the caller falls through to weekly)
 * deps   { macRequest, fetch, now }       (now defaults to Date.now)
 * table  a loaded backuppooltable table (prove and demote are journaled, flushed for a demotion)
 * predicted  the names this run predicts it lists (any iterable of pool names; repeats are asked once)
 * ctx    { owner, bucket, epoch, floorMs }  the member's <org>/<account>, the pool block's bucket path, the key epoch,
 *        and this run's manifest lock (ms), which every extension must reach
 *
 * Per /extend answer (at most 500 names), every retention request is sent, one at a time, before the next call:
 *   retention 200: the proof's new lock is journaled (table.prove), `extended`.
 *   `unknown`, NoSuchKey: the name becomes a CANDIDATE, keeping its proved seal (table.demote), `demoted`; the walk HEADs it.
 *   403 AccessDenied (not expiry) on SOME names of the answer while others answered: those are read as missing too
 *     (S3 refuses a missing key with 403 when the key cannot list the bucket). On EVERY name of the answer: an access
 *     fault, and none of them is demoted.
 * The run ends (`end`), with what was done so far kept:
 *   'weekly'  a transient (askSigned's retryLater, putRetention's retry or expired, a link past its life on this Mac's
 *             clock) or the extend allowance used up (429 backup_quota). Nothing changed for the name it was on.
 *   'access'  an access fault: a refused answer (section 4's checks), retention refused, a 3xx, any other 4xx, or 403 on
 *             every name of an answer. The caller sets accessFaultSince.
 *   'moved'   the answer is under another key epoch (otherEpoch) or bucket (otherBucket): rotation is the caller's.
 *   'poolOff' the relay says the pool is not on here (backup_pool_off).
 *   'member'  own_lineage, org_consent_changed, backup_not_member: `code` says which, for today's reason.
 * The re-gate (plan section 3, RE-GATE) is the caller's: `demoted` are the names that now cost today's cost.
 */
const up = require('./backupupload');

const EXTEND_BATCH = 500;          // kosmos-relay's most names in one /extend
const LINK_MARGIN_MS = 60 * 1000;  // a link is not used in its last minute (plan section 3: within 60 seconds of expiry)
const MEMBER_CODES = new Set(['own_lineage', 'org_consent_changed', 'backup_not_member']);

function endOf(out) {
  const code = out && out.code ? out.code : (up.refusalOfAnswer(out || {}) || {}).code || null;
  if (out && out.otherEpoch !== undefined) return { end: 'moved', code: null };
  if (out && out.otherBucket) return { end: 'moved', code: null };
  if (code === 'backup_pool_off') return { end: 'poolOff', code };
  if (code && MEMBER_CODES.has(code)) return { end: 'member', code };
  // A transient, and the extend allowance used up: askSigned reads a 429 or backup_quota as retryLater (backupupload.js).
  if (out && out.retryLater) return { end: 'weekly', code };
  return { end: 'access', code };
}

async function extendPass(deps, table, predicted, ctx) {
  const now = (deps && deps.now) || Date.now;
  const fetchFn = (deps && deps.fetch) || globalThis.fetch;
  const done = { asked: [], extended: [], demoted: [] };
  const stop = (end, because, code) => Object.assign({ ok: false, end, because }, code ? { code } : {}, done);
  if (!deps || typeof deps.macRequest !== 'function') return stop('access', 'no signed-request function');
  if (!table || !(table.names instanceof Map)) return stop('access', 'no pool name table');
  if (!ctx || !Number.isFinite(ctx.floorMs)) return stop('access', "no manifest lock to extend to");
  const short = [];
  const seen = new Set();
  for (const n of predicted || []) {
    if (seen.has(n)) continue;
    seen.add(n);
    const e = table.names.get(n);
    if (e && e.proved && e.proved.lock < ctx.floorMs) short.push(n);
  }
  for (let i = 0; i < short.length; i += EXTEND_BATCH) {
    const names = short.slice(i, i + EXTEND_BATCH);
    const askedAt = now();
    const a = await up.askExtend(deps.macRequest, names, ctx.owner, ctx.bucket, ctx.epoch, ctx.floorMs);
    if (!a.ok) {
      const { end, code } = endOf(a.out);
      return stop(end, `the extend pass: ${(a.out && a.out.because) || 'refused'}`, code);
    }
    done.asked.push(...names);
    // This Mac's own deadline for the answer's links: when it asked plus the shortest link's signed life.
    const deadline = askedAt + (a.lifetimeMs || 0) - LINK_MARGIN_MS;
    // `unknown` and NoSuchKey are facts about S3 and the relay: demoted at once, so a later transient in the same answer
    // cannot leave them proved. A 403 waits for the whole answer (some or every).
    const demote = async (name) => { if (await table.demote(name)) done.demoted.push(name); };
    for (const name of a.unknown) await demote(name);
    const denied = [];
    for (const [name, ext] of a.extensions) {
      if (now() >= deadline) return stop('weekly', `the extend pass: the links ran out before ${name} was sent`);
      const r = await up.putRetention(fetchFn, ext);
      if (r.kind === 'extended') {
        const p = table.names.get(name).proved;
        await table.prove(name, { md5: p.md5, size: p.size, lock: a.retainMs });
        done.extended.push(name);
      } else if (r.kind === 'nosuchkey') await demote(name);
      else if (r.kind === 'denied') denied.push(name);
      else if (r.kind === 'retry' || r.kind === 'expired') return stop('weekly', `the extend pass: ${r.because || r.kind} for ${name}`);
      else return stop('access', `the extend pass: ${r.because || 'refused'} for ${name}`);
    }
    // 403 on every retention request the answer gave: an access fault, none of them demoted. On some: read as missing.
    if (denied.length && denied.length === a.extensions.size) return stop('access', `the extend pass: every retention request of an answer was refused (403 AccessDenied, ${denied.length})`);
    for (const name of denied) await demote(name);
  }
  return Object.assign({ ok: true }, done);
}

module.exports = { extendPass, EXTEND_BATCH, LINK_MARGIN_MS };
