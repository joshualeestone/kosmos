'use strict';
/**
 * kosmos#10544 poolup slice c2a (plan section 3, "WALK"): storing ONE batch of the walk's pool chunk names. Slice c2c
 * (plan poolmode-10544) calls it from backupsnapshot's walk in pool mode, which nothing in production turns on yet.
 *
 * storeBatch(deps, table, items, ctx, run) -> Promise, never rejected:
 *   deps   { macRequest, fetch?, now?, sleep? }
 *   items  the walk's chunk names in listing order, each { name, seal: () => Buffer } (seal() is called only for a name
 *          that is PUT, and at most IN_WALK_PUT sealed objects are held at once). It is called once per name, and a
 *          second time only for a name PUT, then proved by a HEAD after a 412 and demoted by the extend that followed,
 *          or PUT with a 200 whose lock was short and demoted by the extend that followed; either goes round once more
 *          (review c2a r3 N1): so seal() must be callable again, never a one-shot
 *   ctx    { owner: '<org>/<account>', epoch, period, floorMs (the manifest lock), bucket?, demotedBefore? }
 *          demotedBefore (kosmos#10544 c2c): a Set or an Array of the names the run's extend pass already demoted, so a
 *          second demotion of one of them here is the P3 access fault at once. Anything else given ends weekly.
 *   run    the walk's RUNNING CHARGE, changed in place, in objects AND sealed bytes (plan section 3):
 *          { charge: { objects, bytes }, worstCase: { objects, bytes }, weeklyCost: { objects, bytes } }. A worstCase
 *          count may be null (no limit). A grant or extend that would take charge past worstCase is not asked for (ended
 *          'budget'), and an answer whose `remaining` is below weeklyCost ends the batch the same way once the links
 *          already granted are used, so a demotion in the walk never spends the fallback's room. Its in-walk extends
 *          stop between batches of 500 as the extend pass does with ctx.weeklyCost (c2c D16).
 * Answers { ok: true, proved, bucketPrefix, remaining, chargeAtRemaining, demoted } or { ok: false, end, because, code?,
 * moved?, grantedPeriod?, proved, bucketPrefix, remaining, chargeAtRemaining, demoted }, where proved is a Map name ->
 * { key, lockedUntilMs } of the names settled before it ended, and bucketPrefix the run's bucket (ctx's, or the first
 * answer's; null when none was named). kosmos#10544 c2c: remaining is the last non-null figure a grant or extend answer
 * gave (null when none did), chargeAtRemaining a copy of run.charge taken when it was recorded (null with it), demoted
 * every name an in-walk extend demoted, ok or not, less ctx.demotedBefore; moved ('epoch' or 'bucket') rides every moved
 * ending, grantedPeriod a newPeriod ending (the grant's period). end is one of:
 *   weekly   a transient (retry classes, a lost answer, a HEAD that cannot be read, the table not written): seals kept
 *   access   an access fault (plan section 3's rules; c1's for extends), or a name an extend leaves unproved a second
 *            time in one run (P3: no further trip past its two named exceptions); the caller sets accessFaultSince
 *   breaker  code 'etag_mismatch': a PUT 200 whose ETag is not its seal's MD5 (plan section 1's CIRCUIT BREAKER). The name
 *            stays a CANDIDATE; the caller ends the run weekly and turns the pool off for 7 days
 *   rotate   a 200 HEAD matching no seal this Mac made: an object it never sealed is at the key
 *   budget   the running charge would pass the re-gated worst case, or the relay's remaining is below a weekly run
 *   newPeriod  a grant came back for another period than ctx.period (the clocks either side of Monday 00:00 UTC)
 *   moved, poolOff, member  as the extend pass (c1). The pool-head route NOT OFFERED (a 404 with no code, the tunnel
 *            not signing it) or 409 read_needs_escrowd is poolOff too (plan section 2b: pool-off for a day)
 *
 * Per name, by its table entry (plan section 3):
 *   PROVED, lock at or after floorMs     listed; nothing spent
 *   PROVED, shorter                      extended, all of them in ONE extendPass (c1), so c1's pass-wide 403 rules are
 *                                        judged over the whole step (review c2a r2 W2). No bytes are held for it: a name
 *                                        it demotes goes round once more as a CANDIDATE or a new name and is sealed then
 *   CANDIDATE (seals or set-aside seals) HEAD first (free, batches of at most 500). A 200 matching any seal proves it;
 *                                        `unknown` drops the seals; any other answer S3 gave from a link inside its life
 *                                        (404, 403, 5xx, any other status) is POSSIBLY ABSENT: a new seal and PUT, safe
 *                                        under If-None-Match (at four seals the oldest is set aside first). No answer at
 *                                        all (the network, or this Mac refusing the request) ends weekly
 *   none                                 in groups of IN_WALK_PUT: sealed, charged, the seals journaled (flushed), one
 *                                        pool grant, a PUT each (If-None-Match), then the buffers dropped:
 *     200        PROVED at the grant's lock if its ETag is the seal's MD5, else the circuit breaker; the proof clears any
 *                set-aside seal
 *     retry      the same link, PUT_TRIES times while it lasts; then weekly
 *     expired    a new grant for that name, once (charged), its link with its own life
 *     412        a HEAD: a match proves it, a 200 matching none ROTATES, a 403 is access, anything else weekly
 *     refused    an access fault
 * A name proved by a HEAD has no lock date (a HEAD does not give one). It is journaled at retain_until_for(end of the
 * matching seal's period), the lowest lock any grant in that period set (plan section 1), and extended when that is
 * before floorMs, which journals its real lock. A seal whose period does not read gets HEAD_LOCK (1 ms into 1970: the
 * table takes only a positive lock), which is always extended.
 * Every link, HEAD or PUT, has a deadline on this Mac's clock: when it was asked for, plus the answer's signed lifetime,
 * less LINK_MARGIN_MS. A link is never used past it.
 */
const up = require('./backupupload');
const { extendPass, LINK_MARGIN_MS, endOfAnswer, lowLeft: lowLeftOf } = require('./backuppoolextend');

const IN_WALK_PUT = 16;       // plan section 3's bound: at most 16 sealed objects held (64 MiB at 4 MiB chunks), review c2a r1 B1
const HEAD_BATCH = up.MAX_PER_GRANT;
const PUT_TRIES = 3;
const HEAD_LOCK = 1;          // a HEAD's proof with no readable period: the earliest the table takes, short of any manifest lock
const NAME_RE = /^[0-9a-f]{64}$/;
const DAY_MS = 86400 * 1000, WEEK_MS = 7 * DAY_MS;
// The coordinator's retain_until_for (backup.rs): period_end + RETAIN_AFTER_PERIOD_SECS (30 d) + GRANT_SECS (15 min).
const RETAIN_AFTER_END_MS = 30 * DAY_MS + 15 * 60 * 1000;
const md5hex = (b) => require('crypto').createHash('md5').update(b).digest('hex');

/* The end of a coordinator period label, in ms: "2026-W41" (the ISO week of its Monday 00:00 UTC start) or "p<start
   seconds>" (backup.rs period_of's fallback). null for anything else, a week its year does not have included. */
function periodEndMs(label) {
  if (typeof label !== 'string') return null;
  const p = /^p(-?\d{1,15})$/.exec(label);
  if (p) return Number(p[1]) * 1000 + WEEK_MS;
  const m = /^(\d{4})-W(\d{2})$/.exec(label);
  if (!m) return null;
  const year = Number(m[1]), week = Number(m[2]);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(0); jan4.setUTCFullYear(year, 0, 4);   // not Date.UTC, which reads years 0 to 99 as 1900 on
  const start = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY_MS + (week - 1) * WEEK_MS;
  // The ISO year is the year of the week's Thursday: a week 53 in a 52-week year lands in the next year's week 1.
  if (new Date(start + 3 * DAY_MS).getUTCFullYear() !== year) return null;
  return start + WEEK_MS;
}

/* The lowest lock a grant in a seal's period set: what a HEAD proof of that seal is journaled at. */
function headLockOf(seal) {
  const end = periodEndMs(seal && seal.period);
  return end === null ? HEAD_LOCK : Math.max(HEAD_LOCK, end + RETAIN_AFTER_END_MS);
}

async function storeBatch(deps, table, items, ctx, run) {
  const proved = new Map();
  // The run's bucket: ctx's, or fixed by the first answer that names one. Returned on every answer as bucketPrefix, so
  // the caller can record it on a new pool block (plan section 1, review c2a r5 W1).
  let runBucket = null;
  // kosmos#10544 c2c: the last non-null remaining and the charge when it was read; the in-walk extends' demotions.
  let lastRem = null, lastRemCharge = null;
  const demotedSet = new Set();   // insertion order is the report order
  let before = new Set();
  const bucketOut = () => ({ bucketPrefix: runBucket ? runBucket.prefix : null, remaining: lastRem, chargeAtRemaining: lastRemCharge, demoted: [...demotedSet] });
  const stop = (end, because, code, extra) => Object.assign({ ok: false, end, because, proved }, code ? { code } : {}, extra || {}, bucketOut());
  const count = (v) => Number.isSafeInteger(v) && v >= 0;
  const limit = (v) => v === null || count(v);
  const pair = (x, ok) => x && typeof x === 'object' && ok(x.objects) && ok(x.bytes);
  if (!deps || typeof deps.macRequest !== 'function') return stop('weekly', 'the pool walk: no signed-request function');
  if (!table || typeof table.entry !== 'function') return stop('weekly', 'the pool walk: no pool name table');
  if (!ctx || !Number.isFinite(ctx.floorMs) || typeof ctx.period !== 'string') return stop('weekly', 'the pool walk: no manifest lock or period');
  if (typeof ctx.owner !== 'string' || !/^[^/]+\/[^/]+$/.test(ctx.owner)) return stop('weekly', 'the pool walk: no member <org>/<account> to check keys against');
  if (!run || !pair(run.charge, count) || !pair(run.worstCase, limit) || !pair(run.weeklyCost, count)) return stop('weekly', 'the pool walk: no running charge in objects and bytes');
  if (!Array.isArray(items)) return stop('weekly', 'the pool walk: the names are not a list');
  // A string is iterable too, and would seed its characters (plan poolmode-10544 review 4 N16).
  if (ctx.demotedBefore !== undefined && !(ctx.demotedBefore instanceof Set) && !Array.isArray(ctx.demotedBefore)) return stop('weekly', 'the pool walk: the names demoted before are not a Set or a list');
  before = new Set(ctx.demotedBefore || []);
  const noteRemaining = (rem) => { if (rem !== null && rem !== undefined) { lastRem = rem; lastRemCharge = { objects: run.charge.objects, bytes: run.charge.bytes }; } };
  const now = deps.now || Date.now;
  const fetchFn = deps.fetch || globalThis.fetch;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const keyOf = (name) => `${ctx.owner}/${ctx.epoch}/pool/${name}`;
  runBucket = ctx.bucket && ctx.bucket.prefix ? ctx.bucket : null;
  const fixBucket = (prefix) => { if (!runBucket && prefix) runBucket = { prefix }; };
  const journalBroke = 'the pool walk: the pool name table could not be written';
  const journal = async (job) => { try { return await job(); } catch { return null; } };
  const refused = (out, what) => { const { end, code, moved } = endOfAnswer(out); return stop(end, `the pool walk: ${(out && out.because) || `the ${what} was refused`}`, code, moved ? { moved } : null); };
  // The pool-head route not offered, or the relay unable to sign it while it holds an org key in process: pool-off for a
  // day (plan section 2b), never an access fault (review c2a r2 W3). Anything else as endOfAnswer reads it.
  const headRefused = (out) => {
    const o = out || {};
    const code = o.code || (up.refusalOfAnswer(o) || {}).code || null;
    const notOffered = code === 'read_needs_escrowd' || (o.status === 404 && !code) || (typeof o.because === 'string' && o.because.includes(`does not sign POST "${up.POOL_HEAD_ROUTE}"`));
    if (notOffered) return stop('poolOff', `the pool walk: ${o.because || 'the pool-head route is not offered'}`, code || undefined);
    // An answer that failed its checks (a link under another key, host or life) is access, as c1 reads a bad /extend
    // answer (review c2a r3 W1). otherEpoch and otherBucket stay moved, as endOfAnswer reads them.
    if (o.badAnswer && o.otherEpoch === undefined && !o.otherBucket) return stop('access', `the pool walk: ${o.because || 'the pool-head answer was refused'}`, code || undefined);
    return refused(out, 'pool-head request');
  };
  // Anything that may have reached the relay may have been counted (c1's rule): only a request refused before sending is given back.
  const reached = (out) => { const o = out || {}; return !!(o.grantSpent || o.status !== undefined || o.retryLater || o.reached); };
  const charge = (objects, bytes) => {
    const c = run.charge, w = run.worstCase;
    if (w.objects !== null && c.objects + objects > w.objects) return false;
    if (w.bytes !== null && c.bytes + bytes > w.bytes) return false;
    c.objects += objects; c.bytes += bytes;
    return true;
  };
  const refund = (objects, bytes) => { run.charge.objects -= objects; run.charge.bytes -= bytes; };
  const lowLeft = (rem) => lowLeftOf(rem, run.weeklyCost);   // one shared test (plan poolmode-10544 section 6)
  const lowStop = () => stop('budget', 'the pool walk: the relay has less left than a weekly backup needs');
  const deadlineOf = (askedAt, lifetimeMs) => (Number.isFinite(lifetimeMs) ? askedAt + lifetimeMs - LINK_MARGIN_MS : -Infinity);
  try {
    const order = [];
    const pieces = new Map();
    for (const it of items) {
      if (!it || typeof it.name !== 'string' || !NAME_RE.test(it.name) || typeof it.seal !== 'function') return stop('weekly', 'the pool walk: an item has no pool name or seal');
      if (pieces.has(it.name)) continue;
      pieces.set(it.name, it.seal);
      order.push(it.name);
    }
    const settle = (name, lock) => { proved.set(name, { key: keyOf(name), lockedUntilMs: lock }); };
    const sealsOf = (e) => (e ? e.seals.concat(e.aside, e.proved ? [e.proved] : []) : []);

    // Extend `names` in one extendPass (c1's rules, pass-wide); a name left unproved goes to `cands` or `fresh`. A name
    // an extend leaves unproved a SECOND time in this run, whichever extend did it first (step 1's or a round's), is an
    // access fault: P3 allows one extend and the HEAD-proved name's extend, no more (review c2a r8 W1).
    const demotedOnce = new Set(before);
    const extend = async (names, cands, fresh) => {
      if (!names.length) return null;
      if (!charge(names.length, 0)) return stop('budget', 'the pool walk: extending would pass the running charge');
      const r = await extendPass({ macRequest: deps.macRequest, fetch: fetchFn, now }, table, names, { owner: ctx.owner, epoch: ctx.epoch, floorMs: ctx.floorMs, bucket: runBucket, weeklyCost: run.weeklyCost });
      // Charged at what was asked, an upper bound on the relay's count (c1): unasked names are given back.
      refund(names.length - r.asked.length, 0);
      if (r.bucketPrefix) fixBucket(r.bucketPrefix);
      noteRemaining(r.remaining);
      // Its demotions, ok or not, before the branch below (plan poolmode-10544 section 9, review 5 W1).
      for (const name of r.demoted || []) if (!before.has(name)) demotedSet.add(name);
      if (!r.ok) {
        // What the pass extended before it ended is settled all the same: proved lists every name settled (review c2a r3 N2).
        for (const name of r.extended) { const e = await table.entry(name); if (e && e.proved && e.proved.lock >= ctx.floorMs) settle(name, e.proved.lock); }
        return stop(r.end, r.because, r.code, r.moved ? { moved: r.moved } : null);
      }
      for (const name of names) {
        const e = await table.entry(name);
        if (e && e.proved && e.proved.lock >= ctx.floorMs) { settle(name, e.proved.lock); continue; }
        if (demotedOnce.has(name)) return stop('access', `the pool walk: ${name} was demoted twice in one run (its object reads present, its lock cannot be set)`);
        demotedOnce.add(name);
        if (e && (e.seals.length || e.aside.length || e.proved)) cands.push(name);
        else fresh.push(name);
      }
      if (lowLeft(r.remaining)) return lowStop();
      return null;
    };

    // A HEAD proved `seal` for `name`: journaled at its lock (a name already proved with that seal keeps its own, a lock
    // never moves back), settled when that reaches floorMs, else left in `short` to extend.
    const headProof = async (name, e, seal, short) => {
      const was = e && e.proved && e.proved.md5 === seal.md5 && e.proved.size === seal.size;
      const lock = was ? e.proved.lock : headLockOf(seal);
      if (!was) {
        if (e && e.proved && (await journal(() => table.demote(name))) === null) return false;
        // A proof the table refuses (null on a failure, false on a refusal) is never reported proved (review c2a r2 N3).
        if (!(await journal(() => table.prove(name, { md5: seal.md5, size: seal.size, lock })))) return false;
      }
      if (lock >= ctx.floorMs) settle(name, lock); else short.push(name);
      return true;
    };

    /* HEAD `names` (one helper for step 2 and after a 412, review c2a r1 W3). A batch's links are fetched again for the
       names not yet HEADed once they reach their deadline. after412 false: unknown, 404 and an in-life 403 go to `putList`.
       after412 true: the object exists, so unknown is weekly and a 403 is access. Proofs go to settle or `short`. */
    const headNames = async (names, after412, putList, short) => {
      let i = 0;
      while (i < names.length) {
        const batch = names.slice(i, i + HEAD_BATCH);
        const askedAt = now();
        const a = await up.askPoolHead(deps.macRequest, batch, ctx.owner, runBucket, ctx.epoch);
        if (!a.ok) return headRefused(a.out);
        fixBucket(a.bucketPrefix);
        const deadline = deadlineOf(askedAt, a.lifetimeMs);
        let k = 0;
        for (; k < batch.length; k++) {
          const name = batch[k];
          if (a.unknown.has(name)) {
            if (after412) return stop('weekly', `the pool walk: the relay does not know ${name}, which S3 holds`);
            if ((await journal(() => table.drop(name))) === null) return stop('weekly', journalBroke);
            putList.push(name);
            continue;
          }
          // A link in its last minute is not used: the rest of the batch is asked for again (plan section 3).
          if (now() >= deadline) break;
          const h = await up.headPool(fetchFn, a.heads.get(name).url);
          const e = await table.entry(name);
          if (h.kind === 'found') {
            const v = up.headProves(h, sealsOf(e));
            if (v.verdict === 'proved') {
              if (!(await headProof(name, e, v.seal, short))) return stop('weekly', journalBroke);
              continue;
            }
            if (v.verdict === 'mismatch') return stop('rotate', `the pool walk: the object at ${name} is not one this computer sealed`);
            return stop('weekly', `the pool walk: the HEAD of ${name} could not be read`);
          }
          if (after412) {
            if (h.kind === 'denied') return stop('access', `the pool walk: ${name} exists (412) but its HEAD was refused (403)`);
            return stop('weekly', `the pool walk: the HEAD of ${name} after a 412 did not settle it (${h.code || h.status})`);
          }
          // POSSIBLY ABSENT: any answer S3 gave that is not a 200, from a link inside its life (the deadline above): plan
          // section 3, safe to PUT under If-None-Match (review c2a r2 W4). No answer at all is not one.
          if (h.status !== null) { putList.push(name); continue; }
          if (h.kind === 'retry') return stop('weekly', `the pool walk: the HEAD of ${name} failed (${h.code})`);
          return stop('weekly', `the pool walk: this computer refused the HEAD of ${name} (${h.code})`);
        }
        // A fresh answer whose links are already in their last minute: asking again would not help (review c2a r1 W4).
        if (k === 0 && batch.length) return stop('weekly', 'the pool walk: a pool-head answer came with no time left on its links');
        i += k;
      }
      return null;
    };

    /* Seal, charge, journal, grant and PUT `names`, IN_WALK_PUT at a time: no more than that many sealed objects are held
       (review c2a r1 B1), and each group's PUTs fit well inside its grant's 15 minutes (W1). */
    const putNames = async (names, short) => {
      for (let i = 0; i < names.length; i += IN_WALK_PUT) {
        const group = [];
        let bytes = 0;
        for (const name of names.slice(i, i + IN_WALK_PUT)) {
          const object = pieces.get(name)();
          if (!Buffer.isBuffer(object)) return stop('weekly', `the pool walk: ${name} did not seal`);
          group.push({ name, object, seal: { md5: md5hex(object), size: object.length, period: ctx.period } });
          bytes += object.length;
        }
        // Charged before anything is journaled or asked (B1): a group the budget refuses leaves no seal behind.
        if (!charge(group.length, bytes)) return stop('budget', 'the pool walk: a grant would pass the running charge');
        for (const { name, seal } of group) {
          // A name still PROVED that reaches a PUT (a HEAD found nothing there) loses that proof first: a proved entry
          // cannot set a seal aside, and its proof stands on bytes S3 did not show (review c2a r4 N3).
          let was;
          try { was = await table.entry(name); } catch { refund(group.length, bytes); return stop('weekly', journalBroke); }
          if (was && was.proved && (await journal(() => table.demote(name))) === null) { refund(group.length, bytes); return stop('weekly', journalBroke); }
          let added = await journal(() => table.addSeal(name, seal));
          if (added === 'full') {
            // Only after a possibly-absent answer does a name reach here with seals, so the oldest may be set aside.
            if ((await journal(() => table.setAside(name))) === null) { refund(group.length, bytes); return stop('weekly', journalBroke); }
            added = await journal(() => table.addSeal(name, seal));
          }
          if (added === null || added === 'full') { refund(group.length, bytes); return stop('weekly', journalBroke); }
        }
        const askedAt = now();
        const g = await up.askPoolGrant(deps.macRequest, group.map((x) => ({ name: x.name, object: x.object })), ctx.owner, runBucket, ctx.epoch);
        if (!g.ok) {
          if (!reached(g.out)) refund(group.length, bytes);
          return refused(g.out, 'pool grant');
        }
        fixBucket(g.bucketPrefix);
        noteRemaining(g.remaining);
        // A grant in another period than the run's (this Mac's clock behind the relay's across Monday 00:00 UTC) is
        // charged against another week: the batch ends, as today's walk ends on a new period (review c2a r6 N2).
        if (g.period && g.period !== ctx.period) return stop('newPeriod', `the pool walk: the grant is for ${g.period}, not ${ctx.period}`, undefined, { grantedPeriod: g.period });
        // A low remaining ends the batch once this grant's links, already counted, are used (review c2a r1 W5).
        let low = lowLeft(g.remaining);
        // A regrant refused by the budget or a low remaining leaves its name a CANDIDATE; the group's other links,
        // already counted, are used before the batch ends (review c2a r6 N1).
        let held = null;
        const deadline = deadlineOf(askedAt, g.lifetimeMs);
        const after412 = [];
        for (let k = 0; k < group.length; k++) {
          const { name, object, seal } = group[k];
          let link = g.uploads[k], until = deadline, regranted = false;
          for (let tries = 0; ; tries++) {
            // Each link keeps its own deadline: a regranted one has its own grant's (review c2a r1 W2).
            const p = now() >= until ? { kind: 'expired', status: null, code: 'link in its last minute' } : await up.putPool(fetchFn, link, object);
            if (p.kind === 'stored') {
              if (typeof p.etag !== 'string' || p.etag.toLowerCase() !== seal.md5) return stop('breaker', `the pool walk: S3 stored ${name} with another ETag than its seal`, 'etag_mismatch');
              if (!(await journal(() => table.prove(name, { md5: seal.md5, size: seal.size, lock: link.retainMs })))) return stop('weekly', journalBroke);
              // A grant locks to its period's end and more, so at or past floorMs; a shorter one is extended, never listed.
              if (link.retainMs >= ctx.floorMs) settle(name, link.retainMs); else short.push(name);
              break;
            }
            if (p.kind === 'exists') { after412.push(name); break; }
            const late = now() >= until;
            if (p.kind === 'retry' && tries + 1 < PUT_TRIES && !late) { await sleep(1000 * (tries + 1)); continue; }
            if ((p.kind === 'expired' || (p.kind === 'retry' && late)) && !regranted) {
              // A regrant is a NEW request the relay counts: never asked for once the relay has said it is low (review c2a r2 W1).
              // Once a regrant was refused, no other name in the group asks for one either (review c2a r8 N2).
              if (held) break;
              if (low) { held = 'low'; break; }
              if (!charge(1, object.length)) { held = 'budget'; break; }
              const askedAt2 = now();
              const g2 = await up.askPoolGrant(deps.macRequest, [{ name, object }], ctx.owner, runBucket, ctx.epoch);
              if (!g2.ok) {
                if (!reached(g2.out)) refund(1, object.length);
                return refused(g2.out, 'pool grant');
              }
              noteRemaining(g2.remaining);
              if (g2.period && g2.period !== ctx.period) return stop('newPeriod', `the pool walk: the grant is for ${g2.period}, not ${ctx.period}`, undefined, { grantedPeriod: g2.period });
              if (lowLeft(g2.remaining)) low = true;
              link = g2.uploads[0]; until = deadlineOf(askedAt2, g2.lifetimeMs); regranted = true; tries = -1;
              continue;
            }
            if (p.kind === 'retry' || p.kind === 'expired') return stop('weekly', `the pool walk: the PUT of ${name} failed (${p.code || p.status})`);
            if (p.status === null) return stop('weekly', `the pool walk: this computer refused the PUT of ${name} (${p.code})`);
            return stop('access', `the pool walk: the PUT of ${name} was refused (${p.status}${p.code ? ` ${p.code}` : ''})`);
          }
        }
        // The 412s: a HEAD settles each (plan section 3). Here a 403 is never possibly absent: the 412 says it exists.
        const s = await headNames(after412, true, null, short);
        if (s) return s;
        if (held === 'budget') return stop('budget', 'the pool walk: a new grant would pass the running charge');
        if (low) return lowStop();
      }
      return null;
    };

    // One round: HEAD the candidates, PUT what is not proved, extend what a HEAD proved short of floorMs. Answers a stop,
    // or the names that extend left unproved.
    const round = async (cands, fresh) => {
      const putList = [], short = [], cands2 = [], fresh2 = [];
      let s = await headNames(cands, false, putList, short);
      if (!s) s = await putNames(putList.concat(fresh), short);
      if (!s) s = await extend(short, cands2, fresh2);
      return { s, cands: cands2, fresh: fresh2 };
    };

    // 1. Classify, and extend the short locks.
    const short = [], cands = [], fresh = [];
    for (const name of order) {
      const e = await table.entry(name);
      if (e && e.proved && e.proved.lock >= ctx.floorMs) settle(name, e.proved.lock);
      else if (e && e.proved) short.push(name);
      else if (e && (e.seals.length || e.aside.length)) cands.push(name);
      else fresh.push(name);
    }
    let s = await extend(short, cands, fresh);
    if (s) return s;
    // 2 to 4. A name an extend demotes (its object gone) goes round once more, as a CANDIDATE or a new name (review c2a
    // r1 N1). A second demotion of the same name is an access fault, in extend above (P3).
    let r = await round(cands, fresh);
    if (r.s) return r.s;
    if (r.cands.length || r.fresh.length) {
      r = await round(r.cands, r.fresh);
      if (r.s) return r.s;
      // Unreachable while extend refuses a second demotion; kept so a third round can never be needed (review c2a r7 N4).
      const again = r.cands.concat(r.fresh);
      if (again.length) return stop('access', `the pool walk: ${again[0]} was demoted twice in one run (its object reads present, its lock cannot be set)`);
    }
    for (const name of order) if (!proved.has(name)) return stop('weekly', `the pool walk: ${name} was not settled`);
    return Object.assign({ ok: true, proved }, bucketOut());
  } catch (err) {
    return stop('weekly', `the pool walk: ${(err && err.message) || err}`);
  }
}

module.exports = { storeBatch, periodEndMs, headLockOf, IN_WALK_PUT, PUT_TRIES, HEAD_LOCK };
