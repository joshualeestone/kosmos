'use strict';
/**
 * kosmos#10544 poolup slice c2a (plan section 3, "WALK"): storing ONE batch of the walk's pool chunk names. Nothing calls
 * it yet: slice c2b wires it into backupsnapshot's walk, and the coordinator's KOSMOS_BACKUP_POOL switch is off.
 *
 * storeBatch(deps, table, items, ctx, run) -> Promise, never rejected:
 *   items  the walk's chunk names in listing order, each { name, seal: () => Buffer } (seal() is called only for a name
 *          that is PUT, and at most once per name)
 *   ctx    { owner: '<org>/<account>', epoch, period, floorMs (the manifest lock), bucket? }
 *   run    the walk's RUNNING CHARGE, changed in place: { charge, worstCase, weeklyCost } (objects). A grant or extend that
 *          would take charge past worstCase is not asked for (ended 'budget'), and a grant whose `remaining.objects` is
 *          below weeklyCost ends the batch the same way, so a demotion in the walk never spends the fallback's room.
 * Answers { ok: true, proved } or { ok: false, end, because, code?, proved }, where proved is a Map name ->
 * { key, lockedUntilMs } of the names settled before it ended. end is one of:
 *   weekly  a transient (retry classes, a lost answer, a HEAD that cannot be read, the table not written): seals kept
 *   access  an access fault (plan section 3's rules; c1's for extends); the caller sets accessFaultSince
 *   rotate  a 200 HEAD matching no seal this Mac made: an object it never sealed is at the key
 *   budget  the running charge would pass the re-gated worst case, or the relay's remaining is below a weekly run
 *   moved, poolOff, member  as the extend pass (c1)
 *
 * Per name, by its table entry (plan section 3):
 *   PROVED, lock at or after floorMs     listed; nothing spent
 *   PROVED, shorter                      extended (c1's extendPass, batches of IN_WALK_EXTEND); a name it demotes goes on
 *                                        as a CANDIDATE
 *   CANDIDATE (seals or set-aside seals) HEAD first (free, batches of at most 500). A 200 matching any seal proves it;
 *                                        `unknown` drops the seals; 404, or 403 from a link inside its life, is POSSIBLY
 *                                        ABSENT: a new seal and PUT (at four seals the oldest is set aside first)
 *   none                                 sealed, the seal journaled (flushed), a pool grant, a PUT (If-None-Match):
 *     200        PROVED at the grant's lock if its ETag is the seal's MD5, else an access fault (the circuit breaker); the
 *                proof clears any set-aside seal
 *     retry      the same link, PUT_TRIES times while it lasts; then weekly
 *     expired    a new grant for that name, once
 *     412        a HEAD: a match proves it, a 200 matching none ROTATES, a 403 is access, anything else weekly
 *     refused    an access fault
 * A name proved by a HEAD has no lock date (a HEAD does not give one), so it is journaled with lock HEAD_LOCK and extended in the
 * same batch, which journals its real lock. (Lock HEAD_LOCK, 1 ms into 1970: the table takes only a positive lock.)
 */
const up = require('./backupupload');
const { extendPass, LINK_MARGIN_MS, endOfAnswer } = require('./backuppoolextend');

const IN_WALK_EXTEND = 16;    // plan section 3: at most 16 names extended in the walk at once (64 MiB held at 4 MiB chunks)
const HEAD_BATCH = up.MAX_PER_GRANT;
const GRANT_BATCH = up.MAX_PER_GRANT;
const PUT_TRIES = 3;
const HEAD_LOCK = 1;          // a HEAD's proof: no lock date, so the earliest the table takes, short of any manifest lock
const NAME_RE = /^[0-9a-f]{64}$/;
const md5hex = (b) => require('crypto').createHash('md5').update(b).digest('hex');

async function storeBatch(deps, table, items, ctx, run) {
  const proved = new Map();
  const stop = (end, because, code) => Object.assign({ ok: false, end, because, proved }, code ? { code } : {});
  if (!deps || typeof deps.macRequest !== 'function') return stop('weekly', 'the pool walk: no signed-request function');
  if (!table || typeof table.entry !== 'function') return stop('weekly', 'the pool walk: no pool name table');
  if (!ctx || !Number.isFinite(ctx.floorMs) || typeof ctx.period !== 'string') return stop('weekly', 'the pool walk: no manifest lock or period');
  if (typeof ctx.owner !== 'string' || !/^[^/]+\/[^/]+$/.test(ctx.owner)) return stop('weekly', 'the pool walk: no member <org>/<account> to check keys against');
  if (!run || !Number.isFinite(run.charge) || !Number.isFinite(run.worstCase) || !Number.isFinite(run.weeklyCost)) return stop('weekly', 'the pool walk: no running charge');
  if (!Array.isArray(items)) return stop('weekly', 'the pool walk: the names are not a list');
  const now = deps.now || Date.now;
  const fetchFn = deps.fetch || globalThis.fetch;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const keyOf = (name) => `${ctx.owner}/${ctx.epoch}/pool/${name}`;
  let runBucket = ctx.bucket && ctx.bucket.prefix ? ctx.bucket : null;
  const fixBucket = (prefix) => { if (!runBucket && prefix) runBucket = { prefix }; };
  const journalBroke = 'the pool walk: the pool name table could not be written';
  const journal = async (job) => { try { return await job(); } catch { return null; } };
  const charge = (n) => {
    if (run.charge + n > run.worstCase) return false;
    run.charge += n;
    return true;
  };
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

    // 1. Classify, and extend the short locks (c1's rules) IN_WALK_EXTEND at a time.
    const short = [], candidates = [], fresh = [];
    for (const name of order) {
      const e = await table.entry(name);
      if (e && e.proved && e.proved.lock >= ctx.floorMs) settle(name, e.proved.lock);
      else if (e && e.proved) short.push(name);
      else if (e && (e.seals.length || e.aside.length)) candidates.push(name);
      else fresh.push(name);
    }
    const extend = async (names) => {
      for (let i = 0; i < names.length; i += IN_WALK_EXTEND) {
        const part = names.slice(i, i + IN_WALK_EXTEND);
        if (!charge(part.length)) return stop('budget', 'the pool walk: extending would pass the running charge');
        const r = await extendPass({ macRequest: deps.macRequest, fetch: fetchFn, now }, table, part, { owner: ctx.owner, epoch: ctx.epoch, floorMs: ctx.floorMs, bucket: runBucket });
        // Charged at what was asked, an upper bound on the relay's count (c1): unasked names are given back.
        run.charge -= part.length - r.asked.length;
        if (r.bucketPrefix) fixBucket(r.bucketPrefix);
        if (!r.ok) return stop(r.end, r.because, r.code);
        for (const name of part) {
          const e = await table.entry(name);
          if (e && e.proved && e.proved.lock >= ctx.floorMs) settle(name, e.proved.lock);
          else if (e && (e.seals.length || e.aside.length || e.proved)) candidates.push(name);
          else fresh.push(name);
        }
      }
      return null;
    };
    let s = await extend(short);
    if (s) return s;

    // 2. HEAD the candidates. A name HEADed and proved has no lock date: HEAD_LOCK, extended in step 4.
    const headProved = [];
    const putList = [];
    for (let i = 0; i < candidates.length; i += HEAD_BATCH) {
      const names = candidates.slice(i, i + HEAD_BATCH);
      let a = await up.askPoolHead(deps.macRequest, names, ctx.owner, runBucket, ctx.epoch);
      if (!a.ok) { const { end, code } = endOfAnswer(a.out); return stop(end, `the pool walk: ${(a.out && a.out.because) || 'the pool-head request was refused'}`, code); }
      fixBucket(a.bucketPrefix);
      for (const name of names) {
        if (a.unknown.has(name)) {
          if ((await journal(() => table.drop(name))) === null) return stop('weekly', journalBroke);
          putList.push(name);
          continue;
        }
        // A link in its last minute is fetched again before use (plan section 3).
        if (now() >= a.expiresAtMs - LINK_MARGIN_MS) {
          a = await up.askPoolHead(deps.macRequest, names, ctx.owner, runBucket, ctx.epoch);
          if (!a.ok) { const { end, code } = endOfAnswer(a.out); return stop(end, `the pool walk: ${(a.out && a.out.because) || 'the pool-head request was refused'}`, code); }
          if (a.unknown.has(name)) {
            if ((await journal(() => table.drop(name))) === null) return stop('weekly', journalBroke);
            putList.push(name);
            continue;
          }
        }
        const h = await up.headPool(fetchFn, a.heads.get(name).url);
        const e = await table.entry(name);
        const seals = e ? e.seals.concat(e.aside, e.proved ? [e.proved] : []) : [];
        if (h.kind === 'found') {
          const v = up.headProves(h, seals);
          if (v.verdict === 'proved') {
            const ok = await journal(() => provedByHead(table, name, e, v.seal));
            if (ok === null) return stop('weekly', journalBroke);
            headProved.push(name);
            continue;
          }
          if (v.verdict === 'mismatch') return stop('rotate', `the pool walk: the object at ${name} is not one this computer sealed`);
          return stop('weekly', `the pool walk: the HEAD of ${name} could not be read`);
        }
        // POSSIBLY ABSENT: a 404, or a 403 from a link inside its life (the check above). Safe to PUT: If-None-Match.
        if (h.kind === 'absent' || h.kind === 'denied') { putList.push(name); continue; }
        if (h.kind === 'retry') return stop('weekly', `the pool walk: the HEAD of ${name} failed (${h.code || h.status})`);
        if (h.status === null) return stop('weekly', `the pool walk: this computer refused the HEAD of ${name} (${h.code})`);
        return stop('access', `the pool walk: the HEAD of ${name} was refused (${h.status})`);
      }
    }

    // 3. Seal, journal, grant and PUT every name with no proof (possibly absent, unknown, or new).
    const toPut = putList.concat(fresh);
    const sealed = new Map();
    for (const name of toPut) {
      const object = pieces.get(name)();
      if (!Buffer.isBuffer(object)) return stop('weekly', `the pool walk: ${name} did not seal`);
      const seal = { md5: md5hex(object), size: object.length, period: ctx.period };
      let added = await journal(() => table.addSeal(name, seal));
      if (added === 'full') {
        // Only after a possibly-absent answer does a name reach here with seals, so the oldest may be set aside.
        if ((await journal(() => table.setAside(name))) === null) return stop('weekly', journalBroke);
        added = await journal(() => table.addSeal(name, seal));
      }
      if (added === null || added === 'full') return stop('weekly', journalBroke);
      sealed.set(name, { object, seal });
    }
    const after412 = [];
    for (let i = 0; i < toPut.length; i += GRANT_BATCH) {
      const names = toPut.slice(i, i + GRANT_BATCH);
      const r = await grantAndPut(names);
      if (r) return r;
    }
    async function grantAndPut(names) {
      if (!charge(names.length)) return stop('budget', 'the pool walk: a grant would pass the running charge');
      const entries = names.map((n) => ({ name: n, object: sealed.get(n).object }));
      const g = await up.askPoolGrant(deps.macRequest, entries, ctx.owner, runBucket, ctx.epoch);
      if (!g.ok) {
        const o = g.out || {};
        if (!(o.grantSpent || o.status !== undefined || o.retryLater || o.reached)) run.charge -= names.length;
        const { end, code } = endOfAnswer(g.out);
        return stop(end, `the pool walk: ${(g.out && g.out.because) || 'the pool grant was refused'}`, code);
      }
      fixBucket(g.bucketPrefix);
      if (g.remaining && g.remaining.objects !== null && g.remaining.objects < run.weeklyCost) return stop('budget', 'the pool walk: the relay has less left than a weekly backup needs');
      for (let k = 0; k < names.length; k++) {
        const name = names[k];
        const { object, seal } = sealed.get(name);
        let link = g.uploads[k];
        let regranted = false;
        for (let tries = 0; ; tries++) {
          const p = await up.putPool(fetchFn, link, object);
          if (p.kind === 'stored') {
            if (typeof p.etag !== 'string' || p.etag.toLowerCase() !== seal.md5) return stop('access', `the pool walk: S3 stored ${name} with another ETag than its seal`);
            const ok = await journal(() => table.prove(name, { md5: seal.md5, size: seal.size, lock: link.retainMs }));
            if (ok === null) return stop('weekly', journalBroke);
            settle(name, link.retainMs);
            break;
          }
          if (p.kind === 'exists') { after412.push(name); break; }
          if (p.kind === 'retry' && tries + 1 < PUT_TRIES && now() < g.expiresAtMs - LINK_MARGIN_MS) { await sleep(1000 * (tries + 1)); continue; }
          if ((p.kind === 'expired' || (p.kind === 'retry' && now() >= g.expiresAtMs - LINK_MARGIN_MS)) && !regranted) {
            if (!charge(1)) return stop('budget', 'the pool walk: a new grant would pass the running charge');
            const g2 = await up.askPoolGrant(deps.macRequest, [{ name, object }], ctx.owner, runBucket, ctx.epoch);
            if (!g2.ok) { const { end, code } = endOfAnswer(g2.out); return stop(end, `the pool walk: ${(g2.out && g2.out.because) || 'the pool grant was refused'}`, code); }
            link = g2.uploads[0]; regranted = true; tries = -1;
            continue;
          }
          if (p.kind === 'retry' || p.kind === 'expired') return stop('weekly', `the pool walk: the PUT of ${name} failed (${p.code || p.status})`);
          if (p.status === null) return stop('weekly', `the pool walk: this computer refused the PUT of ${name} (${p.code})`);
          return stop('access', `the pool walk: the PUT of ${name} was refused (${p.status}${p.code ? ` ${p.code}` : ''})`);
        }
      }
      return null;
    }

    // The 412s: a HEAD settles each (plan section 3). Here a 403 is never possibly absent: the 412 says it exists.
    for (let i = 0; i < after412.length; i += HEAD_BATCH) {
      const names = after412.slice(i, i + HEAD_BATCH);
      const a = await up.askPoolHead(deps.macRequest, names, ctx.owner, runBucket, ctx.epoch);
      if (!a.ok) { const { end, code } = endOfAnswer(a.out); return stop(end, `the pool walk: ${(a.out && a.out.because) || 'the pool-head request was refused'}`, code); }
      for (const name of names) {
        if (a.unknown.has(name)) return stop('weekly', `the pool walk: the relay does not know ${name}, which S3 holds`);
        const h = await up.headPool(fetchFn, a.heads.get(name).url);
        const e = await table.entry(name);
        const seals = e ? e.seals.concat(e.aside) : [];
        if (h.kind === 'found') {
          const v = up.headProves(h, seals);
          if (v.verdict === 'proved') {
            const ok = await journal(() => provedByHead(table, name, e, v.seal));
            if (ok === null) return stop('weekly', journalBroke);
            headProved.push(name);
            continue;
          }
          if (v.verdict === 'mismatch') return stop('rotate', `the pool walk: the object at ${name} is not one this computer sealed`);
          return stop('weekly', `the pool walk: the HEAD of ${name} could not be read`);
        }
        if (h.kind === 'denied') return stop('access', `the pool walk: ${name} exists (412) but its HEAD was refused (403)`);
        return stop('weekly', `the pool walk: the HEAD of ${name} after a 412 did not settle it (${h.code || h.status})`);
      }
    }

    // 4. The names a HEAD proved carry HEAD_LOCK: extended now, which journals their real lock.
    s = await extend(headProved);
    if (s) return s;
    for (const name of order) if (!proved.has(name)) return stop('weekly', `the pool walk: ${name} was not settled`);
    return { ok: true, proved };
  } catch (err) {
    return stop('weekly', `the pool walk: ${(err && err.message) || err}`);
  }
}

/* A HEAD proved `seal` for `name`: a proof at HEAD_LOCK (a HEAD gives no lock date), which also clears the set-aside seals
   (the HEAD settled the name). A name already proved with that seal keeps its lock (a lock never moves back). */
async function provedByHead(table, name, e, seal) {
  const was = e && e.proved && e.proved.md5 === seal.md5 && e.proved.size === seal.size;
  if (!was) {
    if (e && e.proved) await table.demote(name);
    await table.prove(name, { md5: seal.md5, size: seal.size, lock: HEAD_LOCK });
  }
  return true;
}

module.exports = { storeBatch, IN_WALK_EXTEND, PUT_TRIES, HEAD_LOCK };
