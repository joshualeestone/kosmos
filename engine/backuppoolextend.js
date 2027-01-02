'use strict';
/**
 * kosmos#10544 poolup slice c1 (plan section 3, EXTEND PASS): before the walk reads a byte, extend the lock of every
 * predicted name that is PROVED with a lock before this run's manifest lock. No plaintext is needed: the proved seal says
 * which object S3 holds, and a retention request names its key, not its bytes.
 *
 * extendPass(deps, table, predicted, ctx) -> Promise of
 *   { ok: true, asked, replayed, charged, extended, demoted, remaining?, poolListsRemaining?, manifestsRemaining? }
 *   { ok: false, end, because, code?, asked, replayed, charged, extended, demoted, ... }   the run ends (the caller falls through to weekly)
 *   asked holds every name sent to the relay that it may have counted: answered, refused, or lost (all but a request
 *   never sent). A request refused as replayed is counted too, even when its retry was never sent: an earlier delivery
 *   of the same body may have been charged (review c1 r10, r11; askSigned marks it reached). It is an UPPER bound on the charge: the relay charges only names it has a row for, and a name answered
 *   unknown for having no row is not charged (kosmos-relay backup.rs take_quota(known)).
 *   replayed (kosmos#10544 c3a1, section 6): the names of every request whose success answer says replayed, or whose
 *   refusal says reached: a first delivery refused as replayed may have been charged as well as its retry, so the relay
 *   may have charged those names twice. Always a subset of asked.
 *   charged counts the passing answers' extensions, a LOWER bound (a row forgotten between the relay's read and write
 *   is unknown yet charged).
 *   remaining, poolListsRemaining and manifestsRemaining are the last passing answer's, the relay's own figures, for the
 *   re-gate (review c1 r7 W2).
 * deps   { macRequest, fetch, now }       (now defaults to Date.now)
 * table  a loaded backuppooltable table (prove and demote are journaled, flushed for a demotion)
 * predicted  the names this run predicts it lists (any iterable of pool names; repeats are asked once)
 * ctx    { owner, bucket, epoch, floorMs }  the member's <org>/<account>, the run's bucket ({ prefix }, as askExtend's runBucket; null before it is known), the key epoch,
 *        and this run's manifest lock (ms), which every extension must reach
 *        kosmos#10544 c3a1 (plan poolseal-10544 section 6, D7): ctx.force === true sends every PROVED name of predicted
 *        whatever its lock (the list's stale rule: a name the relay calls stale is one this Mac holds PROVED past the
 *        floor). Its answers are still checked against floorMs.
 *
 * Per /extend answer (at most 500 names), every retention request is sent, one at a time, before the next call:
 *   retention 200: the proof's new lock is journaled (table.prove), `extended`.
 *   `unknown`, NoSuchKey: the name becomes a CANDIDATE, keeping its proved seal (table.demote), `demoted`; the walk HEADs it.
 *   403 AccessDenied (not expiry) is an access fault, none of the 403 names demoted, when:
 *     - two or more requests are EVERY request of the pass so far, all 403: at the end of their answer, or when the
 *       links run out (review c1 r2, r7 N3);
 *     - an answer of two or more requests is all 403, whatever came before it (review c1 r5);
 *     - the pass also got a NoSuchKey: at the end of the answer, or before a transient ends it (review c1 r5, r6 N3);
 *     - the pass's ONLY request answered 403, at the pass end (the residual, review c1 r6, r7 W1).
 *     Otherwise a 403 is read as missing and demoted when the pass ends (S3 refuses a missing key with 403 when the key
 *     cannot list the bucket): a single 403 never ends the pass early. An ending before the pass is over demotes none,
 *     except the D16 budget stop, which first demotes the 403 names read as missing so far.
 * The run ends (`end`), with what was done so far kept:
 *   'weekly'  a transient (askSigned's retryLater, a coordinator 5xx, putRetention's retry or expired, a link in its
 *             last minute on this Mac's clock unless two or more requests so far are all 403), the extend allowance used up (429 backup_quota), a request that never
 *             reached the relay (the board busy or not connected, or askExtend's own input checks), or a journal write
 *             that failed. Nothing changed for the name it was on.
 *   'access'  an access fault: an answer that failed section 4's checks, a 3xx or any other 4xx from the coordinator,
 *             a retention request refused, or a 403 by the rules above. The caller sets accessFaultSince.
 *   'moved'   the answer is under another key epoch (otherEpoch) or bucket (otherBucket): rotation is the caller's.
 *   'poolOff' the relay says the pool is not on here (backup_pool_off).
 *   'budget'  kosmos#10544 c2c D16: between batches, the next batch would leave the relay too little for a weekly
 *             backup (batchFits on the last remaining). Checked after the 403 rules, so it never hides an access fault.
 *   'member'  the member's or relay's state: own_lineage, org_consent_changed, backup_not_member, backup_off,
 *             backup_not_in_words, personal_backup_key_pending, org_unpaid; and backup_own_bucket_off, which /extend
 *             does not return today (kosmos-relay sends it only from the admin destination route), mapped defensively.
 *             `code` says which, for today's reason.
 * Also weekly: a coordinator 408, replayed after askSigned's fresh signature, a 401 with no code (this Mac's clock or
 * identity), and a request this Mac's own fetch refused. `bucketPrefix` is returned when the caller gave no bucket: the first answer's,
 * which every later answer of the pass must share.
 * Inside an answer, an ending that would be weekly (a retry or expired retention answer, the links running out, this
 * Mac's own fetch refusing a request, a failed journal write of a prove or a NoSuchKey demotion) is access instead once
 * the pass has a 403 and a NoSuchKey (the third 403 rule).
 * The re-gate (plan section 3, RE-GATE) is the caller's: `demoted` are the names that now cost today's cost.
 * kosmos#10544 c2c (plan poolmode-10544 sections 2, 5, 9):
 *   ctx.weeklyCost (optional, { objects, bytes }): after each passing batch but the last, the pass goes on only while
 *     batchFits(the last answer's remaining, the next batch's size, weeklyCost) holds; otherwise, once the end-of-pass 403
 *     rules below have been applied, it ends 'budget' (D16). Absent, the pass runs every batch as before.
 *   Every stop on a moved answer carries `moved`: 'epoch' (otherEpoch) or 'bucket' (otherBucket).
 * shortNamesOf(table, predicted, floorMs, pause?)   the distinct predicted names PROVED with a lock below floorMs, in
 *   first-seen order, lapsed locks included (what the pass sends); awaits pause() every SHORT_YIELD_NAMES names.
 * lowLeft(remaining, weeklyCost)   a remaining below a weekly run (a null figure or field reads as no limit, as before).
 * batchFits(remaining, n, weeklyCost)   remaining.objects - n >= weeklyCost.objects and remaining.bytes >= weeklyCost.bytes;
 *   false on any null or non-integer field (fails closed).
 * roomLeft(R, A, charge, worstCase, weeklyCost)   for objects and bytes, R - (charge - A) >= weeklyCost + max(0, worstCase -
 *   charge): what the relay last said it had, less what this run charged since, covers the weekly fallback on top of all
 *   this run may still spend. false on any null or non-integer field of any argument (fails closed).
 */
const up = require('./backupupload');

const EXTEND_BATCH = 500;          // kosmos-relay's most names in one /extend
const LINK_MARGIN_MS = 60 * 1000;  // a link is not used in its last minute (plan section 3: within 60 seconds of expiry)
// The member's or the relay's state, not access: ended with today's reason for the code (plan section 5's member codes,
// and the relay's switch and consent states, review c1 r2).
const STATE_CODES = new Set(['own_lineage', 'org_consent_changed', 'backup_not_member', 'backup_off', 'backup_not_in_words', 'personal_backup_key_pending',
  'org_unpaid', 'backup_own_bucket_off']);   // company states this route returns (review c1 r3, r4, r5); backup_own_bucket_off
                                             // only defensively: /extend does not send it today (review c1 r8)
// Only codes in kosmos-relay's PUBLIC_CODES (error.rs) reach the Mac: the auth layer's (clock window, an unknown or
// retired Mac) arrive as a 401 with no code (review c1 r4).
// Transient by code: a replay refused after askSigned's one fresh signature. (This Mac's clock outside the relay's
// window arrives as a 401 with no code, handled in endOf, review c1 r5.)
const WEEKLY_CODES = new Set(['replayed']);
const SHORT_YIELD_NAMES = 5000;    // a turn for the event loop every this many names (plan poolmode-10544 section 5)
/* The ends each pool callee may answer (plan poolmode-10544 section 2); any other reads as weekly. Moved here from
   backupsnapshot.js in kosmos#10544 c3a1 (plan poolseal-10544 section 6, read order step 1), so the walk's pass and the
   list's forced pass read one set and one function: backuppoollist.js cannot require backupsnapshot.js. */
const POOL_PASS_ENDS = new Set(['weekly', 'access', 'moved', 'poolOff', 'budget', 'member']);
// The ends the pool list (backuppoollist.js) answers: its refusal classifier's (weekly, poolOff, member, abandon) and its
// forced pass's (access, moved, budget). To be read by the list's caller in c3a2 (plan poolseal-10544 section 6, "The caller's read").
const POOL_LIST_ENDS = new Set(['weekly', 'access', 'moved', 'poolOff', 'budget', 'member', 'abandon']);
const calleeEnd = (x, ends) => (x && typeof x.end === 'string' && ends.has(x.end) ? x.end : 'weekly');

const isInt = (v) => Number.isSafeInteger(v);
const fullPair = (x) => !!x && typeof x === 'object' && isInt(x.objects) && isInt(x.bytes);
/* A remaining below a weekly run: storeBatch's test on every grant and extend answer. A null figure, or a null field,
   reads as no limit there (c2a's callers and tests rest on it). */
function lowLeft(rem, weeklyCost) {
  return !!rem && ((rem.objects !== null && rem.objects < weeklyCost.objects) || (rem.bytes !== null && rem.bytes < weeklyCost.bytes));
}
/* The next extend batch of n names still leaves the weekly fallback its room: the relay charges an extend one object per
   known name and no bytes. Fails closed on any null or non-integer field. */
function batchFits(rem, n, weeklyCost) {
  if (!fullPair(rem) || !fullPair(weeklyCost) || !isInt(n)) return false;
  return rem.objects - n >= weeklyCost.objects && rem.bytes >= weeklyCost.bytes;
}
/* What the relay last said it had (R, when the run's charge was A), less what the run charged since, must cover the
   weekly fallback on top of all the run may still spend (worstCase less charge). Fails closed on any null field. */
function roomLeft(R, A, charge, worstCase, weeklyCost) {
  if (![R, A, charge, worstCase, weeklyCost].every(fullPair)) return false;
  for (const x of ['objects', 'bytes']) {
    if (R[x] - (charge[x] - A[x]) < weeklyCost[x] + Math.max(0, worstCase[x] - charge[x])) return false;
  }
  return true;
}
/* The distinct predicted names whose entry is PROVED with a lock below floorMs (lapsed locks included), in first-seen
   order: exactly what extendPass sends. One filter for the pass and for the caller's pre-charge (plan section 5, D9). */
async function shortNamesOf(table, predicted, floorMs, pause = () => new Promise((r) => setImmediate(r))) {
  const short = [];
  const seen = new Set();
  let n = 0;
  for (const name of predicted || []) {
    if (++n % SHORT_YIELD_NAMES === 0) await pause();
    if (seen.has(name)) continue;
    seen.add(name);
    const e = table.names.get(name);
    if (e && e.proved && e.proved.lock < floorMs) short.push(name);
  }
  return short;
}

function endOf(out) {
  const code = out && out.code ? out.code : (up.refusalOfAnswer(out || {}) || {}).code || null;
  // kosmos#10544 c2c: which move, since the run rotates on a bucket change and never on an epoch change.
  if (out && out.otherEpoch !== undefined) return { end: 'moved', code: null, moved: 'epoch' };
  if (out && out.otherBucket) return { end: 'moved', code: null, moved: 'bucket' };
  if (code === 'backup_pool_off') return { end: 'poolOff', code };
  if (code && STATE_CODES.has(code)) return { end: 'member', code };
  if (code && WEEKLY_CODES.has(code)) return { end: 'weekly', code };
  // A transient, and the extend allowance used up: askSigned reads a 429 or backup_quota as retryLater (backupupload.js).
  if (out && out.retryLater) return { end: 'weekly', code };
  // A coordinator 5xx is a lost answer (as backupsnapshot's lostAnswer reads it), not an access fault (review c1 r1).
  if (out && Number.isInteger(out.status) && (out.status >= 500 || out.status === 408)) return { end: 'weekly', code };
  // A 401 with no code: the relay refused this Mac's signature or identity (its clock, or a retired or unknown Mac),
  // never the bucket's access (review c1 r4).
  if (out && out.status === 401 && !code) return { end: 'weekly', code };
  // Nothing reached the relay: the board refused before sending (busy, not connected) or askExtend's own input checks
  // refused it. Neither says anything about access (review c1 r1).
  if (out && out.status === undefined && !out.grantSpent) return { end: 'weekly', code };
  // What is left is an access fault: an answer that failed section 4's checks (grantSpent: true), a 3xx, any other 4xx
  // (plan section 3). That includes a 404 with no code from a coordinator without /extend: the section 2b probe rules
  // that out before any pass runs (review c1 r7 N5).
  return { end: 'access', code };
}

async function extendPass(deps, table, predicted, ctx) {
  const now = (deps && deps.now) || Date.now;
  const fetchFn = (deps && deps.fetch) || globalThis.fetch;
  const done = { asked: [], charged: 0, extended: [], demoted: [], replayed: [] };
  const stop = (end, because, code, extra) => Object.assign({ ok: false, end, because }, code ? { code } : {}, extra || {}, done);
  // The caller's own input, checked before any request: nothing reached the relay, so never an access fault (review c1 r2).
  if (!deps || typeof deps.macRequest !== 'function') return stop('weekly', 'the extend pass: no signed-request function');
  if (!table || !(table.names instanceof Map)) return stop('weekly', 'the extend pass: no pool name table');
  if (!ctx || !Number.isFinite(ctx.floorMs)) return stop('weekly', 'the extend pass: no manifest lock to extend to');
  // Without an owner, parseExtend would accept keys under any <org>/<account> (review c1 r4).
  if (typeof ctx.owner !== 'string' || !/^[^/]+\/[^/]+$/.test(ctx.owner)) return stop('weekly', 'the extend pass: no member <org>/<account> to check keys against');
  // A predicted list that is not iterable would throw in for...of and reject the promise (review c1 r7 N4).
  if (predicted != null && typeof predicted[Symbol.iterator] !== 'function') return stop('weekly', 'the extend pass: the predicted names are not a list');
  // Anything that throws past the input checks (a predicted iterator, this Mac's clock) ends weekly with what was done,
  // never a rejected promise (review c1 r11).
  try {
    // A journal write that fails ends the run as weekly with what was
    // done so far, never a rejected promise (review c1 r1). journal resolves the job's answer, or null on a failure.
    // Any refusal by the table, I/O or a code error alike, reads as this: the ending (weekly) is safe either way (review c1 r9).
    const journalBroke = 'the extend pass: the pool name table could not be written';
    // (A failed append leaves the table to cut its torn tail at the next write, or, past its deadline, broken.)
    const journal = async (job) => { try { return await job(); } catch { return null; } };
    const demote = async (name) => { const ok = await table.demote(name); if (ok) done.demoted.push(name); return true; };
    const denied = [];
    let sent = 0;
    let sawNoSuchKey = false;
    // A bucket holder with no prefix is no bucket: the first answer that names one fixes it (review c1 r6 N4).
    let runBucket = ctx && ctx.bucket && ctx.bucket.prefix ? ctx.bucket : null;
    const short = await shortNamesOf(table, predicted, ctx.force === true ? Infinity : ctx.floorMs);
    for (let i = 0; i < short.length; i += EXTEND_BATCH) {
      const names = short.slice(i, i + EXTEND_BATCH);
      const askedAt = now();
      const a = await up.askExtend(deps.macRequest, names, ctx.owner, runBucket, ctx.epoch, ctx.floorMs);
      if (!a.ok) {
        // Anything that may have reached the relay may have been counted: the running charge counts it (review c1 r2).
        // Only a request refused before sending (no status, no answer, not a lost one) is left out.
        const o = a.out || {};
        if (o.grantSpent || o.status !== undefined || o.retryLater || o.reached) done.asked.push(...names);
        if (o.reached === true) done.replayed.push(...names);
        const { end, code, moved } = endOf(a.out);
        return stop(end, `the extend pass: ${(a.out && a.out.because) || 'refused'}`, code, moved ? { moved } : null);
      }
      done.asked.push(...names);
      if (a.replayed === true) done.replayed.push(...names);
      done.charged += a.extensions.size;
      // The last passing answer's figures, null included: an older figure predates that answer's charge (review c1 r12).
    for (const k of ['remaining', 'poolListsRemaining', 'manifestsRemaining']) done[k] = a[k] === undefined ? null : a[k];
      // The first answer fixes the run's bucket when the caller had none: every later answer must be in the same one.
      // Only an answer that names a bucket fixes it: an all-unknown answer has none (review c1 r3).
      if (!(runBucket && runBucket.prefix) && a.bucketPrefix) { runBucket = { prefix: a.bucketPrefix }; done.bucketPrefix = a.bucketPrefix; }
      // This Mac's own deadline for the answer's links: when it asked plus the shortest link's signed life.
      const deadline = askedAt + (a.lifetimeMs || 0) - LINK_MARGIN_MS;
      // `unknown` and NoSuchKey are facts about S3 and the relay: demoted at once, so a later transient in the same answer
      // cannot leave them proved. A 403 waits for the whole answer (some or every).
      // A transient or a failed journal write inside an answer ends the pass as weekly, unless an access fault is already certain (review c1 r6
      // N3, r10 N4): a 403 in a pass that also answered NoSuchKey is a denial whatever the rest would have answered. "Every
      // request so far answered 403" is NOT certain mid-answer: a later 200 would make those 403s missing (review c1 r1).
      const weekly = (because) => (denied.length && sawNoSuchKey
        ? stop('access', 'the extend pass: a 403 in a pass that also answered NoSuchKey is a denial')
        : stop('weekly', because));
      // (Plain weekly here: at the start of an answer no 403 and NoSuchKey pair can be standing, since the end of every
      // answer already ends the pass on one, review c1 r11.)
      for (const name of a.unknown) if (!(await journal(() => demote(name)))) return stop('weekly', journalBroke);
      let deniedHere = 0;
      for (const [name, ext] of a.extensions) {
        // Links running out with two or more requests so far ALL 403 is access: a removed policy on a slow uplink would
        // otherwise end weekly every week and spend the allowance each time (review c1 r7 N3).
        if (now() >= deadline) {
          if (denied.length >= 2 && denied.length === sent) return stop('access', `the extend pass: every retention request so far was refused (403 AccessDenied, ${denied.length}) when the links ran out`);
          return weekly(`the extend pass: the links ran out before ${name} was sent`);
        }
        const r = await up.putRetention(fetchFn, ext);
        sent++;
        if (r.kind === 'extended') {
          const e = table.names.get(name);
          // Gone or demoted since the shortlist (a compaction meanwhile): nothing to journal (review c1 r5).
          if (!e || !e.proved) continue;
          const p = e.proved;
          const ok = await journal(() => table.prove(name, { md5: p.md5, size: p.size, lock: a.retainMs }));
          if (ok === null) return weekly(journalBroke);
          if (ok) done.extended.push(name);
        } else if (r.kind === 'nosuchkey') {
          sawNoSuchKey = true; if (!(await journal(() => demote(name)))) return weekly(journalBroke); }
        else if (r.kind === 'denied') { denied.push(name); deniedHere++; }
        else if (r.kind === 'retry' || r.kind === 'expired') return weekly(`the extend pass: ${r.because || r.kind} for ${name}`);
        // A refusal by this Mac's own fetch (status null) never reached S3: not access (review c1 r2).
        else if (r.status === null) return weekly(`the extend pass: this Mac refused the request for ${name} (${r.code})`);
        else return stop('access', `the extend pass: ${r.because || 'refused'} for ${name}`);
      }
      // Every request so far answered 403: an access fault now, so a later transient cannot hide it and no further
      // /extend is spent (review c1 r2). A lone 403 after earlier 200s is still read as missing.
      // So is an answer of two or more requests all answered 403 (a policy removed mid-pass, review c1 r5), and any 403
      // in a pass that also got NoSuchKey: S3 answers NoSuchKey only to a key that can list, so its 403 is a denial.
      if (deniedHere >= 2 && deniedHere === a.extensions.size) return stop('access', `the extend pass: every retention request of an answer was refused (403 AccessDenied, ${deniedHere})`);
      if (denied.length && sawNoSuchKey) return stop('access', 'the extend pass: a 403 in a pass that also answered NoSuchKey is a denial');
      // Two or more, so one missing object in a short first answer cannot end the pass before later answers (review c1 r7 W1).
      if (denied.length >= 2 && denied.length === sent) return stop('access', `the extend pass: every retention request was refused (403 AccessDenied, ${denied.length})`);
      // kosmos#10544 c2c D16: between batches, the next one must leave the weekly fallback its room. The pass's own 403
      // rules come first (the end-of-pass test below), so this stop never hides an access fault (review 18 N7).
      const next = short.length - (i + EXTEND_BATCH);
      if (ctx.weeklyCost && next > 0 && !batchFits(done.remaining, Math.min(next, EXTEND_BATCH), ctx.weeklyCost)) {
        if (denied.length && denied.length === sent) return stop('access', `the extend pass: every retention request was refused (403 AccessDenied, ${denied.length})`);
        for (const name of denied) if (!(await journal(() => demote(name)))) return stop('weekly', journalBroke);
        return stop('budget', 'the extend pass: the relay has too little left for the next batch and a weekly backup');
      }
    }
    // The pass is over. Its only request answered 403: access, the residual (S3 gives a key that cannot list no other
    // sign of a missing object). Otherwise some requests answered other than 403, and those 403s are read as missing:
    // judged over the pass, and a single 403 never ends it early, so a batch boundary cannot turn one missing object into
    // an access fault (review c1 r1, r7 W1).
    if (denied.length && denied.length === sent) return stop('access', `the extend pass: every retention request was refused (403 AccessDenied, ${denied.length})`);
    for (const name of denied) if (!(await journal(() => demote(name)))) return stop('weekly', journalBroke);
    return Object.assign({ ok: true }, done);
  } catch (err) {
    return stop('weekly', `the extend pass: ${(err && err.message) || err}`);
  }
}

module.exports = { extendPass, shortNamesOf, lowLeft, batchFits, roomLeft, EXTEND_BATCH, LINK_MARGIN_MS, endOfAnswer: endOf, STATE_CODES, calleeEnd, POOL_PASS_ENDS, POOL_LIST_ENDS };
