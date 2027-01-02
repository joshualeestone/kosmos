'use strict';
/**
 * kosmos#5535 E0.6 slice (c), second half: ONE backup run, composed from the reviewed parts.
 *
 *   engine/backupjob.js        the member-key duties (runOnce: the key step, then a snapshot only under an ok key)
 *   engine/backupstate.js      what one run keeps for the next, per (org, member): the job's state and two periods
 *   engine/backupdevicekey.js  the key the manifest is signed with (the connector's mac_key)
 *   engine/backupsnapshot.js   the snapshot itself
 *
 * Nothing schedules this yet (slice (d), the hourly tick, and production backup is off at Kosmos+). The caller gives
 * the roots (backupsnapshot's `roots`); which folders those are is the tick's business, not the run's.
 *
 * The pair. The state file is per (org, member), and only Kosmos+'s backup-key answer names them. So this computer
 * keeps a pointer, `current.json` beside the state files: the pair the last answer named (not a secret). A run reads
 * that pair's state and passes the pair to backupjob, which sends a lost epoch only for it and refuses an answer for
 * another pair (otherPair). With no pointer (the first run, or a pointer that does not read), or on otherPair, the
 * pointer is set to the pair the answer named and the run starts again ONCE under it, before any snapshot: one more
 * backup-key request, never a snapshot under a pair whose state was not read. A second change inside one run stops it.
 *
 * The caller duties backupstate.js names, kept here:
 *   - the period's naming key is written BEFORE the snapshot (withPeriod, then writeState), so a run that dies keeps it;
 *   - the state is written after the snapshot (withRun), the job's state with it;
 *   - one run at a time: runs are chained in this process (one board process per data root, as backupmemberkey
 *     assumes);
 *   - this clock's week first (periodOf(now)); on newPeriod WITH grantedPeriod, once more in that week; never a loop.
 * A state file that does not read is NOT discarded here: the run stops and says so (refusedState), or (retry) asks the
 * caller to try later. Setting a file aside is a decision the caller makes, once, and says to the person.
 *
 * runBackup({ roots }, deps?) -> { ok, because?, ...flags }. Never throws. Flags:
 *   the snapshot's own (manifestKey, files, uploaded, reused, retryLater, newPeriod, staleIndex, overAllowance ...);
 *   the key step's (waiting, pendingEpoch, unreadableKeyFile, refusal ...) when no snapshot was taken;
 *   the device key's missing (remote access never set up on this computer: a person acts, not a retry) and retry;
 *   refusedState (the state file is not this computer's; the caller may discardState it), retry (a passing error),
 *   paced (kosmos#12032: no run this hour, under the manifest pacing; neither a backup nor a failure), unchanged (an ok
 *   run whose content matched the period's last manifest: nothing sealed or granted),
 *   pairChanged (Kosmos+ named another pair twice in one run). leftOut: index rows withRun could not keep (a bug shows).
 *   pair { org, member }: the pair the run worked under (the one refusedState is about), whenever it knew one; only
 *   ever this, never the key step's own copy.
 *   stateNotKept, stateBecause, stateRetry: the state could not be written AFTER the run; the run's own answer and
 *   flags stand beside them (a snapshot taken is still taken; its chunks are uploaded again next run).
 * A first run (no pointer) whose key step refuses keeps that answer's job state in the named pair's file (when the file
 * holds none of its own) and stops; one whose key step names no pair keeps nothing (there is no file to keep it in).
 * deps: ensureMemberKey, pointerName, requireProof and planGb (a personal backup's); for tests, takeSnapshot, deviceKey, macRequest, now, snapshotId,
 *   and pool (true or false: overrides KOSMOS_BACKUP_POOL, kosmos#10544). kosmos#10544 poolswitch, for tests only (no
 *   production caller passes any): poolRun (true or false: opens the pool run past the closed memory gate, with the
 *   switch on), poolTable (any of { readHeader, reading, startTable, loadTable }, each defaulting to backuppooltable's), poolGateFor,
 *   poolProbe and poolConsumeLeftover (defaulting to backuppoolswitch's gateFor, probe and consumeLeftover),
 *   poolTableLoadMax (the byte cap in place of POOL_TABLE_LOAD_MAX) and poolRunFlags (an observer called once after the
 *   final state write with { periodSkew }; what it returns or throws is ignored).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const backupkeys = require('./backupkeys');
const backupstate = require('./backupstate');
const job = require('./backupjob');

const ID = backupkeys.ID_RE;

/* deps.pointerName: a personal backup's own pointer, so a company's left-over pair is never read for it. */
function pointerFile(deps) { return path.join(store.ROOT, 'backupstate', (deps && deps.pointerName) || 'current.json'); }

/* The pair the last answer named, or null (missing, a link, or not this module's): a null pointer is learned again. */
function readPointer(deps) {
  const f = pointerFile(deps);
  try {
    if (fs.lstatSync(f).isSymbolicLink()) return null;
    const got = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (got && got.v === 1 && typeof got.org === 'string' && ID.test(got.org) && typeof got.member === 'string' && ID.test(got.member)) {
      return { org: got.org, member: got.member };
    }
  } catch { /* missing or malformed: learned again */ }
  return null;
}
function writePointer(pair, deps) {
  fs.mkdirSync(path.dirname(pointerFile(deps)), { recursive: true, mode: 0o700 });
  require('./securewrite').writeSecret(pointerFile(deps), JSON.stringify({ v: 1, org: pair.org, member: pair.member }), 0o600, { atomicOnly: true });
}

/* A snapshot id: the UTC time (sortable) and 4 random bytes, inside the manifest context's alphabet. */
function newSnapshotId(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z') + '-' + crypto.randomBytes(4).toString('hex');
}

const fixed = (err) => (err && typeof err.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(err.code) && err.code !== 'refused' ? ' (' + err.code + ')' : '');

let chain = Promise.resolve();
function runBackup(input, deps) {
  const run = chain.then(() => runNow(input || {}, deps || {}));
  chain = run.catch(() => {});
  return run;
}

/* Every result names the pair the run worked under, when it knew one (review 6): the caller needs it to set aside a
   refused file (discardState(org, member)) or to say which company a refusal is about, and it is the pointer's or the
   one the pointer just moved to, which the caller cannot read. */
async function runNow(input, deps) {
  const seen = { pair: null };
  const r = await runPaired(input, deps, seen);
  const { pair, ...rest } = r;
  return seen.pair ? Object.assign(rest, { pair: { org: seen.pair.org, member: seen.pair.member } }) : rest;
}
async function runPaired(input, deps, seen) {
  try {
    const now = deps.now || Date.now;
    // The device key first, read locally (review 4): without one no manifest can be signed, so nothing is asked of
    // Kosmos+. Remote access never set up (missing) would otherwise send a backup-key request every run until a person
    // acts. It is read again before each snapshot, so a key replaced meanwhile is the one that signs.
    const dk0 = (deps.deviceKey || require('./backupdevicekey').deviceKey)();
    if (!dk0 || !dk0.ok) return deviceKeyRefusal(dk0);
    let pair = readPointer(deps);
    seen.pair = pair;
    for (let attempt = 0; attempt < 2; attempt++) {
      let state;
      if (pair) {
        const read = await backupstate.readStateAsync(pair.org, pair.member);
        if (!read.ok) return Object.assign({ ok: false, because: read.because }, read.retry ? { retry: true } : { refusedState: true });
        state = read.state;
      } else {
        state = { job: {}, periods: [] };
      }
      const ref = { state, leftOut: 0, unwritable: false, took: false, checkpointsLost: 0 };
      const known = pair;
      const r = await job.runOnce(state.job, {
        ensureMemberKey: deps.ensureMemberKey || require('./backupmemberkey').ensureMemberKey,
        pair: known,
        now,
        // Under no known pair nothing is snapshotted: the pair is learned first and the run starts again under it.
        snapshot: (k) => (known ? snapshotStep(known, k, ref, input, deps, now) : { ok: false, learnPair: true, because: 'this computer learned its company and member; it starts again' }),
      });
      if (r.result && r.result.otherPair) {
        if (!keepPointer(r.result.otherPair, deps)) return { ...POINTER_FAILED };
        pair = seen.pair = r.result.otherPair;
        continue;
      }
      if (!known && r.pair) {
        if (!keepPointer(r.pair, deps)) return { ...POINTER_FAILED };
        seen.pair = r.pair;
        // An ok key: start again under the pair, reading its state first (it may have one: a lost pointer).
        if (r.result && r.result.learnPair) { pair = r.pair; continue; }
        // The key step refused (a wait, a pending key, no answer...). Its answer is already this pair's, so it is kept
        // and the run stops: starting again would send the same request again, a registration inside a rotation wait
        // among them (review 1). The job state goes into the pair's file only when that file holds none of its own (a
        // lost pointer over a live file keeps the file's); a file that does not read is left for the next run to report.
        const read = await backupstate.readStateAsync(r.pair.org, r.pair.member);
        if (read.ok && !Object.keys(read.state.job || {}).length && Object.keys(r.state || {}).length) {
          try { await backupstate.writeStateAsync(r.pair.org, r.pair.member, Object.assign({}, read.state, { job: r.state })); } catch { /* kept next time */ }
        }
        return stripState(r.result);
      }
      // No pair named at all (no answer, an unreadable one): nothing to keep the job's state in, so it is not kept. An
      // ok key whose answer named no pair is said as that (review 2), never as the learn-and-restart it did not do.
      if (!known) {
        if (r.result && r.result.learnPair) return { ok: false, because: 'Kosmos+ did not name the company and member this computer backs up for' };
        return Object.assign({ ok: false }, stripState(r.result));
      }
      // The snapshot step could not write the state, so no snapshot was taken: its own answer says why, and writing
      // again would only fail again under a sentence claiming the backup ran.
      // A second pass in a granted week can fail its write after the first pass's checkpoints: their count rides along.
      if (ref.unwritable) return Object.assign(stripState(r.result), ref.checkpointsLost ? { checkpointsLost: ref.checkpointsLost } : {});
      ref.state = Object.assign({}, ref.state, { job: r.state });
      let wrote = true, writeErr;
      try { await backupstate.writeStateAsync(known.org, known.member, ref.state); } catch (err) { wrote = false; writeErr = err; }
      // kosmos#10544 poolswitch: a test-only observer of the run-level flags, after the final write (resolved or not).
      if (typeof deps.poolRunFlags === 'function') { try { deps.poolRunFlags({ periodSkew: ref.periodSkew === true }); } catch { /* ignored */ } }
      if (!wrote) {
        const err = writeErr;
        // The run's own answer stands, flags and all; the write failure rides beside it (review 1). "Ran" only when a
        // snapshot was taken.
        return Object.assign(stripState(r.result), keyFlags(r), ref.leftOut ? { leftOut: ref.leftOut } : {}, ref.checkpointsLost ? { checkpointsLost: ref.checkpointsLost } : {}, { stateNotKept: true,
          stateBecause: (ref.took ? 'the backup ran, but this computer could not keep what it needs for the next one' : 'this computer could not keep the backup state') + fixed(err) },
          err && err.retry ? { stateRetry: true } : {}, err && err.code === 'refused' && !err.retry ? { refusedState: true } : {});
      }
      return Object.assign(stripState(r.result), keyFlags(r), ref.leftOut ? { leftOut: ref.leftOut } : {}, ref.checkpointsLost ? { checkpointsLost: ref.checkpointsLost } : {});
    }
    return { ok: false, pairChanged: true, because: 'Kosmos+ named another company or member twice in one run; this computer tries again next time' };
  } catch (err) {
    return { ok: false, because: 'the backup could not run on this computer' + fixed(err) };
  }
}

/* The result as the caller sees it: `added` (a Map of every chunk stored) is the state's business, already kept, and
   learnPair is this module's own signal. */
function stripState(result) {
  // measuredStop (kosmos#7746) is the state's business too: kept in the state file, not passed on.
  // poolNames (kosmos#10544 slice i) is the snapshot's, read by nobody until slice (ii): not handed to the caller.
  // statEntries and statEntriesDropped (slice c2b) are the walk's stat cache entries, for c3 to write: not handed either.
  // pool (kosmos#10544 poolswitch section 5): a pool answer's own field can name a pool name, and no reader wants it.
  const { added, learnPair, measuredStop, poolNames, statEntries, statEntriesDropped, pool, ...rest } = result || {};
  return rest;
}
/* missing: remote access was never set up here, which a person must act on; never a retry (review 3). */
const deviceKeyRefusal = (dk) => Object.assign({ ok: false, because: (dk && dk.because) || 'the device key could not be read' },
  dk && dk.retry ? { retry: true } : {}, dk && dk.missing ? { missing: true } : {});
/* The key step's flag that rides on runOnce's `key` rather than its result (review 2). */
const keyFlags = (r) => (r.key && r.key.lostEpochIgnored ? { lostEpochIgnored: true } : {});
const POINTER_FAILED = Object.freeze({ ok: false, because: 'this computer could not note which company and member it backs up for; it tries again next time' });
function keepPointer(pair, deps) {
  try { writePointer(pair, deps); return true; } catch { return false; }
}

function snapshotDeps(deps, checkpoint, beforeManifest) {
  const out = { macRequest: deps.macRequest || ((m, r, b) => require('./remote').macRequest(m, r, b)), beforeManifest };
  if (typeof deps.now === 'function') out.now = deps.now;   // so the snapshot's askedAt is the run's clock (review)
  if (deps.planGb) { out.planGb = deps.planGb; out.checkpoint = checkpoint; }
  return out;
}

const STOP_KEPT_MS = 28 * 24 * 3600 * 1000;   // kosmos#7746 item 3: how long a kept stop is handed on
/* The snapshot under an ok key for `pair`: this clock's week, and once more in a granted week. ref.state is kept
   current, so the job's state is written over the latest periods. */
async function snapshotStep(pair, k, ref, input, deps, now) {
  const snapshotsMod = require('./backupsnapshot');
  const take = deps.takeSnapshot || snapshotsMod.takeSnapshot;
  const memberKeyId = snapshotsMod.memberKeyIdOf(k.memberPk);
  const maxIndex = snapshotsMod.indexCapFor(deps.planGb);
  let label = snapshotsMod.periodOf(now());
  // kosmos#7746 item 3: only a stop kept before this run is handed on, so a stop the first pass measures never stops a
  // second pass (a granted week) in the same run.
  const keptStop = ref.state.stop && now() >= ref.state.stop.at && now() - ref.state.stop.at < STOP_KEPT_MS ? ref.state.stop : null;
  let result;
  for (let i = 0; i < 2; i++) {
    let p;
    try { p = backupstate.forPeriod(ref.state, label, { memberKeyId, nowMs: now() }); } catch {
      // Only the granted week can be malformed here (periodOf writes the first): the first run's answer stands.
      if (i > 0) break;
      throw new Error('backuprun: periodOf gave a period backupstate does not read');
    }
    ref.state = backupstate.withPeriod(ref.state, p);
    // kosmos#10544 slice (i): with the chunk pool on, the epoch's pool block is kept (written with the period, before the
    // snapshot) and its naming key handed to the snapshot. A block the write left out (poolLeftOut) is dropped for the
    // rest of the run (poolswitch section 3: whatever the memory gate), so no bad in-memory key reaches a snapshot.
    let pool = null, leftoverThrew = false;
    if (poolOn(deps) && !ref.poolLeftOut) {
      // Defensive: backupjob refuses an epoch below 1 and every safe integer fits forEpoch's form, so no run reaches the
      // catch today; if one did, the pool is only left out of that run (review 3: no flag for a path nothing reaches).
      try { pool = backupstate.forEpoch(ref.state, String(k.epoch), { memberKeyId }); } catch { pool = null; }
      // kosmos#10544 poolswitch 4.2 (2a): a crashed run's mark is consumed in this same write; a throw leaves it as read.
      if (pool && i === 0 && poolRunOn(deps) && pool.runStarted) {
        try { pool = (deps.poolConsumeLeftover || poolSwitch().consumeLeftover)(pool); } catch { leftoverThrew = true; }
      }
      if (pool) ref.state = backupstate.withPool(ref.state, pool);
    }
    try {
      const w = await backupstate.writeStateAsync(pair.org, pair.member, ref.state);
      if (pool && w && w.poolLeftOut) { pool = null; ref.poolLeftOut = true; }
    } catch (err) {
      ref.unwritable = true;
      return Object.assign({ ok: false, because: 'this computer could not keep the backup state, so no backup was taken' + fixed(err) }, err && err.retry ? { retry: true } : {}, err && err.code === 'refused' && !err.retry ? { refusedState: true } : {});
    }
    // kosmos#7404 slice D: a personal manifest without its proof could never be restored, so no run takes one.
    if (deps.requireProof && !k.proofKey) return { ok: false, because: 'the backup key on this computer gave no proof for this backup, so nothing was backed up' };
    // kosmos#12032: the coordinator grants 50 manifests a period, and charges each grant REQUEST. A run that would send
    // one starts at most every PACE_MS after the last run that sent one (for the same epoch and member key), and none
    // starts when its reservation would take the period's count past ASK_CAP (the rest are left for retries). Checked
    // before the walk, so a paced hour reads and uploads nothing. paced: neither a backup nor a failure (the tick
    // neither clears nor backs off).
    const askedFor = `${k.epoch}:${memberKeyId}`;
    const sinceAsk = now() - (p.askedAt || 0);
    // At the cap the week's allowance is used: answered as the coordinator's own refusal would be (overAllowance), so the
    // tick pauses until the week starts and the panel says it waits (review 2), and nothing is asked.
    const overCap = () => (p.manifestAsks || 0) + MANIFEST_RESERVE > ASK_CAP;
    const OVER_CAP = { ok: false, overAllowance: true, because: 'this week\'s backups are used up; the next one runs when the week starts' };
    if (overCap()) return { ...OVER_CAP };
    if (p.askedFor === askedFor && sinceAsk >= 0 && sinceAsk < PACE_MS) return { ok: false, paced: true, because: 'the last backup was asked for less than four hours ago' };
    const dk = (deps.deviceKey || require('./backupdevicekey').deviceKey)();
    if (!dk || !dk.ok) return deviceKeyRefusal(dk);
    // kosmos#12032: the requests are counted in memory and kept with the run's own write. So that a run killed in its
    // manifest step (or whose write fails) cannot undercount what the coordinator charged, the snapshot calls
    // beforeManifest just before its first request: the most one run can send is reserved on disk, with the time, and
    // checkpoints after it keep it; the run's own write then keeps the real count (withRun from `p`, the period before
    // the reservation). A run that dies after it overcounts and waits, the safe way to be wrong; one that dies before
    // (a long first upload) reserved nothing. Both closures read the `p` and `cur` bindings when called, so after a pool
    // run's re-read (poolswitch 4.9) they reserve and checkpoint over the current record.
    let cur = p;
    // The chunks this run uploaded (and their bucket) go into the same write: the reservation is written over `p`'s
    // index, so without them it would erase what the checkpoints kept (review 3).
    const beforeManifest = async (added, bucket) => {
      const reserved = Object.assign({}, p, { manifestAsks: (p.manifestAsks || 0) + MANIFEST_RESERVE, askedAt: now(), askedFor });
      delete reserved.sealed;   // a run killed after its request may have stored another manifest (review 4)
      try {
        const { leftOut, ...kept } = backupstate.withRun(ref.state, reserved, { added, bucket }, { maxIndex, askedFor });
        await backupstate.writeStateAsync(pair.org, pair.member, kept);
        ref.state = kept; cur = reserved;
        return true;
      } catch { return false; }
    };
    const checkpoint = async (added, bucket) => {
      // Never stops the run: a checkpoint that cannot be kept only loses what a kill would have lost anyway.
      try {
        const { leftOut, ...kept } = backupstate.withRun(ref.state, cur, { added, bucket }, { maxIndex, askedFor });
        await backupstate.writeStateAsync(pair.org, pair.member, kept);
      } catch { ref.checkpointsLost++; /* the run's own write comes after; the count rides the answer (kosmos#7746) */ }
    };
    // The take's input, read from the current `p`, `label` and block when it is built (so a re-read is what it sees).
    const inputFor = (block) => ({
      roots: input.roots, memberPk: k.memberPk, namingKey: p.namingKey, namingKeyId: backupkeys.namingKeyId(p.namingKey),
      deviceKey: dk.privateKey, index: p.index, bucket: p.bucket, ...(k.proofKey ? { proofKey: k.proofKey } : {}),
      ...(typeof p.sealed === 'string' && p.askedFor === askedFor ? { lastSealed: p.sealed } : {}),   // kosmos#12032
      ...(block ? { poolNamingKey: block.namingKey } : {}),
      // kosmos#7746 item 3: a kept stop is handed on for STOP_KEPT_MS from its `at` (refreshed while it is measured again
      // within its week; an early stop does not refresh it), and every later-week run no smaller is stopped meanwhile;
      // then one real attempt measures again. So a stop that was wrong (a borderline estimate) holds backups for up to
      // that long, and a right one costs one spent attempt in that time instead of one a week. A stop dated after now (a
      // clock that was ahead) counts as expired.
      ...(keptStop ? { priorStop: keptStop } : {}),
      ctx: { org: pair.org, member: pair.member, epoch: k.epoch, period: label, snapshot: (deps.snapshotId || newSnapshotId)(now()) },
    });
    // The bookkeeping after a take, shared by the pool take and the weekly take (poolswitch 4.9): the reservation
    // fallback, took, the measured stop, and the charged week's move. Answers the answer as kept.
    const bookkeep = (res) => {
      if (!res || typeof res !== 'object') res = { ok: false, because: 'the snapshot failed unexpectedly' };
      // kosmos#12032: an answer without its count after the reservation keeps the reservation (never undercounts).
      if (cur !== p && !Number.isSafeInteger(res.manifestAsks)) res = Object.assign({}, res, { manifestAsks: MANIFEST_RESERVE, askedAt: cur.askedAt });
      // "Ran" means a snapshot was stored (review 4): a refused or failed pass took none.
      if (res.ok === true) ref.took = true;
      // kosmos#7746 item 3: a measured stop is kept for the next run; a run that got a snapshot forgets it.
      if (res.measuredStop) ref.state = Object.assign({}, ref.state, { stop: res.measuredStop });
      else if (res.ok === true && ref.state.stop) { const { stop, ...rest } = ref.state; ref.state = rest; }
      // kosmos#12032 (Baron's review): a manifest the coordinator granted in another week (the next, when Monday 00:00 UTC
      // passed as it was granted; the previous, when this clock is ahead) was charged to that week: its requests are
      // counted in that week's slot, not this one.
      if (typeof res.chargedPeriod === 'string' && res.chargedPeriod !== label && Number.isSafeInteger(res.manifestAsks) && res.manifestAsks > 0) {
        try {
          const pn = backupstate.forPeriod(ref.state, res.chargedPeriod, { memberKeyId, nowMs: now() });
          const { leftOut: _none, ...moved } = backupstate.withRun(ref.state, pn, { manifestAsks: res.manifestAsks, askedAt: res.askedAt }, { maxIndex, askedFor });
          ref.state = moved;
          res = Object.assign({}, res, { manifestAsks: 0 });
          // This week's slot keeps the time, so a clock behind the coordinator's still waits its 4 hours (review 6).
          // Its kept hash is dropped too, whatever the time: a request was sent from it (reviews 7 and 8, the safe side).
          p = Object.assign({}, p, Number.isSafeInteger(res.askedAt) && res.askedAt > 0 ? { askedAt: res.askedAt, askedFor } : {});
          delete p.sealed;
        } catch { /* a period backupstate does not read: counted where the run ran, the safe side of nothing */ }
      }
      return res;
    };
    // The answer's period record (withRun over `p`) into ref.state, with the pool block `block` when one is given.
    const settle = (res, block, deleteSealed) => {
      if (deleteSealed) { p = Object.assign({}, p); delete p.sealed; }
      const after = backupstate.withRun(ref.state, p, res, { maxIndex, askedFor });
      ref.leftOut += after.leftOut || 0;
      const { leftOut, ...kept } = after;
      ref.state = block ? backupstate.withPool(kept, block) : kept;
    };
    if (i === 0 && poolRunOn(deps)) {
      const out = await poolRun({ pair, k, ref, deps, now, label, askedFor, pool, leftoverThrew, getP: () => p,
        takeDeps: () => snapshotDeps(deps, checkpoint, beforeManifest), inputFor, take, bookkeep, settle });
      if (out.final) { result = out.final; break; }
      if (out.skewed) ref.periodSkew = true;
      // The fallback's period (4.9, D3): a pool newPeriod's grantedPeriod, else this clock's week, read now.
      if (out.fellThrough) {
        const fp = out.end === 'newPeriod' && typeof out.grantedPeriod === 'string' ? out.grantedPeriod : snapshotsMod.periodOf(now());
        if (fp !== label) {
          let pf = null;
          try { pf = backupstate.forPeriod(ref.state, fp, { memberKeyId, nowMs: now() }); } catch { pf = null; }
          if (pf) {
            label = fp;
            ref.state = backupstate.withPeriod(ref.state, pf);
            // backuprun.js's caller duty: the new week's naming key is on disk BEFORE its snapshot.
            try { await backupstate.writeStateAsync(pair.org, pair.member, ref.state); } catch (err) {
              ref.unwritable = true;
              return Object.assign({ ok: false, because: 'this computer could not keep the backup state, so no backup was taken' + fixed(err) }, err && err.retry ? { retry: true } : {}, err && err.code === 'refused' && !err.retry ? { refusedState: true } : {});
            }
          }
        }
      }
      // Re-read after the pool run (4.9): the period record, `cur` and the block, so the weekly take never runs on a copy
      // taken before the pool run's writes.
      p = backupstate.forPeriod(ref.state, label, { memberKeyId, nowMs: now() });
      cur = p;
      pool = null;
      if (!ref.poolLeftOut) { try { pool = backupstate.forEpoch(ref.state, String(k.epoch), { memberKeyId }); } catch { pool = null; } }
      // The cap again, on the re-read count (never the pacing: the pool run just set askedAt).
      if (overCap()) return { ...OVER_CAP };
    }
    result = bookkeep(await take(inputFor(pool), snapshotDeps(deps, checkpoint, beforeManifest)));
    settle(result, null, false);
    // kosmos#10544 poolswitch 4.7: the weekly-by-choice mark, set by the weekly run's ok write in a choice period.
    if (poolRunOn(deps) && result.ok === true && ref.state.pool) {
      const m = poolSwitch().markOf(ref.state.pool, label);
      if (m && m.weekly === 'choice') ref.state = backupstate.withPool(ref.state, Object.assign({}, ref.state.pool, { marks: poolSwitch().marksWith(ref.state.pool, label, { weeklyByChoice: true }) }));
    }
    if (i === 0 && result.newPeriod && typeof result.grantedPeriod === 'string' && result.grantedPeriod !== label) {
      label = result.grantedPeriod;
      continue;
    }
    break;
  }
  return result;
}

const poolSwitch = () => require('./backuppoolswitch');
const DAY_MS = 24 * 60 * 60 * 1000;
const TABLE_STEP_MS = 5 * 60 * 1000;     // 2d's header read and load (parent 2d)
const PRE_GATE_MS = 10 * 60 * 1000;      // the pool input's deadline from t2d (parent :176-177)
/* kosmos#10544 poolswitch (plan section 4): the pool run, first pass only. Answers { final: result } (the tick's
   answer: complete, unchanged, precheck), { fellThrough: true, end, grantedPeriod } (the ending's write made), or
   { weekly: true, skewed? }. Every step before and at 2e has its own catch (4.10); there is no outer one. What it holds
   (the table, the pool input, the pool answer, the gate pair, the pool take's deps) lives in this frame only, so it
   is released when it returns, before the fallback's take (4.9). */
async function poolRun(c) {
  const { pair, k, ref, deps, now, label, askedFor } = c;
  const ps = poolSwitch();
  const WEEKLY = { weekly: true };
  if (c.leftoverThrew || !c.pool) return WEEKLY;
  const p = c.getP();
  const blk0 = c.pool;
  // 4.2: the switch-level checks, under the CLOCK's label.
  const mark = ps.markOf(blk0, label);
  if (Number.isSafeInteger(blk0.poolOffUntil) && blk0.poolOffUntil > now()) return WEEKLY;
  if (mark && (mark.weekly || mark.poolListsUsedUp)) return WEEKLY;
  if ((p.manifestAsks || 0) + 2 * MANIFEST_RESERVE > ASK_CAP) return WEEKLY;
  const macRequest = deps.macRequest || ((m, r, b) => require('./remote').macRequest(m, r, b));
  // A write that does not clear the run mark (4.1): ref.state is set only after it resolves. false when it failed.
  // On a poolLeftOut answer ref.state is still set to what was written, but it answers false: the left-out block is
  // left out of every later write and the re-read drops it, so the run goes on as if the pool write was not made.
  const writeKeep = async (next) => {
    try {
      const w = await backupstate.writeStateAsync(pair.org, pair.member, next);
      ref.state = next;
      if (w && w.poolLeftOut) { ref.poolLeftOut = true; return false; }
      return true;
    } catch { return false; }
  };
  // A write that clears the run mark (4.1): ref.state is set to it whether it resolves or rejects.
  const writeClear = async (next) => {
    ref.state = next;
    try { const w = await backupstate.writeStateAsync(pair.org, pair.member, next); if (w && w.poolLeftOut) ref.poolLeftOut = true; } catch { /* the final write carries it */ }
  };
  // 2b: the probe.
  let pr;
  try { pr = await (deps.poolProbe || ps.probe)(macRequest, { owner: `${pair.org}/${pair.member}`, epoch: String(k.epoch), bucket: blk0.bucket ? { prefix: blk0.bucket } : null }); } catch { return WEEKLY; }
  if (pr && pr.poolOff === true) {
    await writeKeep(backupstate.withPool(ref.state, Object.assign({}, blk0, { poolOffUntil: now() + DAY_MS })));
    return WEEKLY;
  }
  if (!pr || pr.admit !== true || typeof pr.period !== 'string') return WEEKLY;
  // 2c: the probe's period must be the clock's label, else weekly with no mark (and the run carries periodSkew).
  if (pr.period !== label) return { weekly: true, skewed: true };
  // 2d step 1: the run mark, before anything else of 2d.
  const t2d = now();
  if (!await writeKeep(backupstate.withPool(ref.state, Object.assign({}, blk0, { runStarted: { period: label, started: t2d, kind: 'run' } })))) return WEEKLY;
  // A throw after the run mark: one write clears it and records the failure (built from ref.state, never the block as read).
  const fail = async (extra) => {
    const b = ref.state.pool;
    await writeClear(backupstate.withPool(ref.state, Object.assign({}, b, { runStarted: null, marks: ps.marksWith(b, label, (ps.markOf(b, label) || {}).weekly === 'failure' ? {} : { weekly: 'failure' }) }, extra || {})));
    return WEEKLY;
  };
  const tbl = Object.assign({}, require('./backuppooltable'), deps.poolTable || {});
  const tableOpts = { deadlineMs: t2d + TABLE_STEP_MS, now };
  // 2d step 2: the rotation triggers. readHeader, reading and the rotation sit in ONE catch (review 13 N5).
  let reading = null, rotated = null;
  try {
    const b = ref.state.pool;
    if (b.rotationOwed === true) rotated = ps.rotate(b, { period: label, nowMs: now() });
    else {
      reading = tbl.reading(b, await tbl.readHeader(pair.org, pair.member, tableOpts));
      if (reading === 'MISSING' || reading === 'MISMATCH') rotated = ps.rotate(b, { period: label, nowMs: now() });
    }
  } catch { return fail(); }
  if (rotated) {
    // The period's kept hash goes with the rotation; the write sits after the catch, in the clearing class.
    const pn = Object.assign({}, p); delete pn.sealed;
    await writeClear(backupstate.withPool(backupstate.withPeriod(ref.state, pn), rotated));
    return WEEKLY;
  }
  // 2d step 3: the readings.
  let table = null;
  if (reading === 'MOVED' || reading === 'FRESH' || reading === 'STRAY') {
    try { table = await tbl.startTable(pair.org, pair.member, ref.state.pool); } catch { return fail(); }
  }
  if (reading === 'MOVED' || reading === 'FRESH' || reading === 'STRAY' || reading === 'ADOPT') {
    const b = ref.state.pool;
    if (!await writeKeep(backupstate.withPool(ref.state, Object.assign({}, b, { tableKeyId: backupkeys.namingKeyId(b.namingKey) })))) return fail();
  }
  if (reading === 'ADOPT' || reading === 'MATCH') {
    try {
      // The cap fails closed here (4.4): a seam value that is not a positive safe integer throws, read as io.
      const cap = deps.poolTableLoadMax !== undefined ? deps.poolTableLoadMax : ps.POOL_TABLE_LOAD_MAX;
      if (!(Number.isSafeInteger(cap) && cap > 0)) throw new Error('backuprun: the pool table load cap is not a positive safe integer');
      table = await tbl.loadTable(pair.org, pair.member, ref.state.pool, Object.assign({}, tableOpts, { maxBytes: cap }));
    } catch (err) {
      const code = err && err.code;
      return fail(code === 'corrupt' || code === 'mismatch' || code === 'toolarge' ? { rotationOwed: true } : null);
    }
  }
  if (!table) return fail();
  // 2e: the gate pair.
  let gate;
  try { gate = (deps.poolGateFor || ps.gateFor)({ remaining: pr.remaining }); } catch { return fail(); }
  const blk = ref.state.pool;
  const takeDeps = Object.assign(c.takeDeps(), { poolGate: gate.poolGate, poolRegate: gate.poolRegate });
  const poolInput = Object.assign(c.inputFor(blk), { pool: { table, bucket: blk.bucket ? { prefix: blk.bucket } : null, deadlineMs: t2d + PRE_GATE_MS } });
  let answer = await c.take(poolInput, takeDeps);
  const { ap, end } = ps.poolOfAnswer(answer);
  // 4.8: compaction at a successful end, before the state write; a compaction that fails costs nothing (D4).
  if (end === 'complete' || end === 'unchanged') {
    try { await table.compact({ evict: { indexCap: require('./backupsnapshot').indexCapFor(deps.planGb) }, deadlineMs: now() + TABLE_STEP_MS, now }); } catch { /* D4 */ }
  }
  answer = c.bookkeep(answer);
  const ended = ps.endedBlock(ref.state.pool, { period: label, end, answer: ap, staleIndex: !!(answer && answer.staleIndex === true), nowMs: now() });
  c.settle(answer, ended.block, ended.deleteSealed);
  if (end === 'complete' || end === 'unchanged' || end === 'precheck') return { final: answer };
  // A fall-through: the ending's one write (clearing class), then only the two fields the fallback reads.
  await writeClear(ref.state);
  return { fellThrough: true, end, grantedPeriod: ap.grantedPeriod };
}
/* kosmos#12032: at most one manifest-sending run every 4 hours (42 a week), and none whose reservation would take a period past 40 requests, of
   the coordinator's 50 (kosmos-relay backup.rs MEMBER_MANIFESTS_PER_PERIOD), so retries always have room. */
const PACE_MS = 4 * 60 * 60 * 1000;
const MANIFEST_RESERVE = require('./backupupload').MAX_REGRANTS + 1;   // the most manifest requests one run sends
const ASK_CAP = 40;
/* kosmos#10544: the chunk pool is off unless KOSMOS_BACKUP_POOL is "1" (trimmed, as the relay reads it; tests pass deps.pool). */
function poolOn(deps) { return deps && typeof deps.pool === 'boolean' ? deps.pool : String(process.env.KOSMOS_BACKUP_POOL || '').trim() === '1'; }
/* kosmos#10544 poolswitch section 3: the pool RUN needs the switch AND the memory gate, which stays closed until d4
   measures it (poolswitch-10544.md section 6). deps.poolRun is a test seam only; no production caller passes it. */
const POOL_MEMORY_GATE_MET = false;   // kosmos#10544 d4 opens it, with its figures (poolswitch-10544.md section 6)
function poolRunOn(deps) {
  if (deps && typeof deps.poolRun === 'boolean') return deps.poolRun && poolOn(deps);   // tests only
  return poolOn(deps) && POOL_MEMORY_GATE_MET;
}

module.exports = { runBackup, PACE_MS, ASK_CAP, POOL_MEMORY_GATE_MET };
