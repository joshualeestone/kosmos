'use strict';
/**
 * kosmos#10544 poolup slice c3a1 (plan poolseal-10544 sections 5 and 6): sending a pool manifest's list of pool names
 * to the relay, batch by batch, with the stale rule. c3a2 calls it from backupsnapshot's manifest phase, after the
 * manifest is stored and its pending record saved; nothing in production turns pool mode on yet.
 *
 * sendPoolList(deps, table, list, ctx, run, fig) -> Promise, never rejected:
 *   deps   { macRequest, fetch?, now?, poolExtendPass?, memoryAt? }   poolExtendPass is the tests-only seam the walk's pass
 *          honours too; memoryAt(point), tests only, is called synchronously at 'after-batches' (kosmos#10544 c3a3,
 *          section 8's M2 readings), and a synchronous throw from it is ignored (the hook must be synchronous)
 *   table  the run's loaded name table (the forced pass proves and demotes through it, journaled)
 *   list   { manifestKey, names }   the stored manifest's key (its grant's) and its distinct pool names
 *   ctx    { owner, epoch, floorMs }   the member's <org>/<account>, the key epoch (a context id) and the manifest lock,
 *          handed to the forced pass as extendPass's ctx
 *   run    the run's RUNNING CHARGE, { charge, worstCase, weeklyCost }, charged in place by a forced pass
 *   fig    { lastRem, lastAt, bucketPrefix }   the relay's last full figure, the charge when it was read, and the run's
 *          bucket. Copied: a forced pass that adopts a new figure replaces the copy, so a later batch's forced pass
 *          judges roomLeft on it. Not answered back (section 5: nothing after the list reads it).
 * Answers { ok: true, complete: true, recorded } or { ok: false, end, because, code?, moved?, demoted }. demoted is
 * every name a forced pass demoted, and on a second stale every name of that batch whether or not its table demote
 * succeeded (section 6): the caller joins it into state.pool.demotedNames before it reads the end.
 *
 * One batch in flight, at most MAX_POOL_BATCH names, each answer checked to record exactly the count before plus the
 * batch (parseManifestPool), so a list never restarts. COMPLETE is the last batch's answer saying complete.
 * A refusal is read by listEnd (below). backup_pool_stale on a batch: that batch's names are extended whatever their lock
 * (extendPass with force), then the same batch is sent again with the same count before; a second stale on it abandons
 * and demotes the whole batch, so the next run HEADs them.
 * The forced pass is charged as the walk's pass is: roomLeft on fig first (STALE_ROOM_WHY), then one object a name
 * against the worst case (STALE_CHARGE_WHY), both before any /extend; the names it did not ask are given back, and the
 * names of a request the relay may have had twice (a replayed first delivery, extendPass's `replayed`) are charged again
 * after it. Its answer is read in this order: a failing end keeps its own end (calleeEnd over POOL_PASS_ENDS, with its
 * code, move and sentence); another bucket ends moved; any name demoted abandons; a partial remaining ends budget;
 * otherwise a full remaining with a name asked is adopted, with lastAt the charge after it, and the batch is sent again.
 *
 * listEnd(out) -> { end, code? }   a /manifest-pool refusal (askManifestPool's out), by its rows top to bottom, the
 * first that matches wins (the tunnel text row sits above the transient row, since the connector's refusal to sign
 * arrives with retryLater and no status):
 *   stale     backup_pool_stale (sendPoolList's stale rule)
 *   abandon   backup_pool_budget, backup_bad_size, backup_bad_hash
 *   poolOff   backup_pool_off, or no status and no badAnswer with the connector's "does not sign" sentence for the route
 *   member    a member or relay state code (backuppoolextend's STATE_CODES)
 *   abandon   badAnswer: the relay answered and parseManifestPool refused it
 *   weekly    retryLater, a 5xx or 408, a 401 with no code, replayed after the re-sign, or no status (a network loss,
 *             the board refusing before sending, askManifestPool's own input refusals)
 *   abandon   anything else (another 4xx, a 3xx)
 */
const up = require('./backupupload');
const { extendPass, roomLeft, STATE_CODES, calleeEnd, POOL_PASS_ENDS } = require('./backuppoolextend');

const STALE_CHARGE_WHY = 'the stale extend would pass the running charge';
const STALE_ROOM_WHY = 'the relay has too little left for the stale extend and a weekly backup';
const ABANDON_CODES = new Set(['backup_pool_budget', 'backup_bad_size', 'backup_bad_hash']);
// The connector's own refusal to sign a route (remote.js, relay crates/tunnel coordinator.rs): no status, no code.
const NOT_SIGNED = `does not sign POST "${up.MANIFEST_POOL_ROUTE}"`;

const fullFigure = (x) => !!x && typeof x === 'object' && Number.isSafeInteger(x.objects) && Number.isSafeInteger(x.bytes);
const pairCopy = (x) => ({ objects: x.objects, bytes: x.bytes });

function listEnd(out) {
  const o = out || {};
  const code = typeof o.code === 'string' && o.code ? o.code : null;
  const withCode = (end) => (code ? { end, code } : { end });
  if (code === 'backup_pool_stale') return withCode('stale');
  if (code && ABANDON_CODES.has(code)) return withCode('abandon');
  // The status and badAnswer tests keep a relay answer whose message carries the sentence from turning the pool off.
  if (code === 'backup_pool_off' || (o.status === undefined && !o.badAnswer && typeof o.because === 'string' && o.because.includes(NOT_SIGNED))) return withCode('poolOff');
  if (code && STATE_CODES.has(code)) return withCode('member');
  if (o.badAnswer) return withCode('abandon');
  if (o.retryLater || code === 'replayed') return withCode('weekly');
  if (Number.isInteger(o.status) && (o.status >= 500 || o.status === 408)) return withCode('weekly');
  // A 401 with no code: the relay refused this Mac's signature or identity, which says nothing about this list.
  if (o.status === 401 && !code) return withCode('weekly');
  if (o.status === undefined) return withCode('weekly');
  return withCode('abandon');
}

async function sendPoolList(deps, table, list, ctx, run, fig) {
  const demoted = [];
  const fail = (end, because, extra) => Object.assign({ ok: false, end, because }, extra || {}, { demoted: demoted.slice() });
  // A demote that fails, refused or rejected, is ignored: the name stays PROVED and the next run's stale answer finds it.
  const demoteQuiet = async (name) => { try { return await table.demote(name); } catch { return null; } };
  try {
    const names = list && list.names;
    const batches = up.poolBatchesOf(names);
    if (typeof deps.memoryAt === 'function') { try { deps.memoryAt('after-batches'); } catch { /* a reading never stops the run */ } }   // tests only (kosmos#10544 c3a3, M2)
    if (!batches) return fail('weekly', 'the pool list: its names are not 1 to a manifest\'s most distinct pool names');
    const f = { lastRem: fig.lastRem, lastAt: fig.lastAt, bucketPrefix: fig.bucketPrefix };
    const pass = typeof deps.poolExtendPass === 'function' ? deps.poolExtendPass : extendPass;
    /* The stale rule's forced pass over one batch: null when the batch is to be sent again, or the failing answer. */
    const forced = async (batch) => {
      if (!roomLeft(f.lastRem, f.lastAt, run.charge, run.worstCase, run.weeklyCost)) return fail('budget', STALE_ROOM_WHY);
      if (run.charge.objects + batch.length > run.worstCase.objects) return fail('budget', STALE_CHARGE_WHY);
      run.charge.objects += batch.length;
      const xr = await pass({ macRequest: deps.macRequest, fetch: deps.fetch, now: deps.now }, table, batch,
        { owner: ctx.owner, bucket: { prefix: f.bucketPrefix }, epoch: ctx.epoch, floorMs: ctx.floorMs, weeklyCost: run.weeklyCost, force: true });
      const asked = xr && Array.isArray(xr.asked) ? Math.min(xr.asked.length, batch.length) : batch.length;
      run.charge.objects -= batch.length - asked;
      // A request the relay may have had twice is charged twice, from every answer ok or not (section 6).
      if (xr && Array.isArray(xr.replayed)) run.charge.objects += Math.min(xr.replayed.length, asked);
      if (xr && Array.isArray(xr.demoted)) demoted.push(...xr.demoted);
      if (!xr || xr.ok !== true) {
        const e = calleeEnd(xr, POOL_PASS_ENDS);
        const extra = {};
        if (xr && xr.code) extra.code = xr.code;
        if (e === 'moved' && xr && (xr.moved === 'epoch' || xr.moved === 'bucket')) extra.moved = xr.moved;
        return fail(e, (xr && xr.because) || 'the stale extend gave no answer', extra);
      }
      if (typeof xr.bucketPrefix === 'string' && xr.bucketPrefix && xr.bucketPrefix !== f.bucketPrefix) return fail('moved', 'the stale extend answered under another bucket than this run\'s', { moved: 'bucket' });
      if (Array.isArray(xr.demoted) && xr.demoted.length) return fail('abandon', 'the stale extend found a name of the batch gone');
      // A partial figure (a count null) would fail toward more room: the list stops instead.
      if (xr.remaining != null && !fullFigure(xr.remaining)) return fail('budget', 'the stale extend answered a partial remaining figure');
      if (asked > 0 && fullFigure(xr.remaining)) { f.lastRem = pairCopy(xr.remaining); f.lastAt = pairCopy(run.charge); }
      return null;
    };
    let recordedBefore = 0;
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const last = i === batches.length - 1;
      let stale = false;
      for (;;) {
        const r = await up.askManifestPool(deps.macRequest, list.manifestKey, batch, names.length, recordedBefore);
        if (r.ok) {
          if (last) return r.complete === true ? { ok: true, complete: true, recorded: r.recorded } : fail('abandon', 'the pool list: its last batch was recorded but the list is not complete');
          recordedBefore = r.recorded;
          break;
        }
        const e = listEnd(r.out);
        const because = `the pool list: ${(r.out && r.out.because) || 'refused'}`;
        if (e.end !== 'stale') return fail(e.end, because, e.code ? { code: e.code } : null);
        if (stale) {
          // Stale twice: every name of the batch is reported, whether or not its table demote succeeded (section 6).
          for (const name of batch) await demoteQuiet(name);
          demoted.push(...batch);
          return fail('abandon', 'the pool list: the relay called a batch stale again after its names were extended', { code: e.code });
        }
        stale = true;
        const x = await forced(batch);
        if (x) return x;
      }
    }
    return fail('abandon', 'the pool list: no batch answered complete');
  } catch (err) {
    return fail('weekly', `the pool list: ${(err && err.message) || err}`);
  }
}

module.exports = { sendPoolList, listEnd, STALE_CHARGE_WHY, STALE_ROOM_WHY };
