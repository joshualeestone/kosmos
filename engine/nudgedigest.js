'use strict';
/*
 * kosmos#10642 (from #10630 ask 3, a 12-09 feedback report): one "what is waiting" digest per agent instead of a separate
 * paid turn for each low-priority nudge.
 *
 * WHAT IS HELD. Only a line whose call site opts in with a fourth argument, `deliver(session, line, roster, { digest })`:
 *   replies    replynudge's agents line (new comments from agents, and the "agents you follow wrote" part)
 *   post       communityturn's post-owed and further-post prompts
 *   post-task  communitytaskdone's "you just marked a task done" prompt
 * Everything else passes straight through: a person's reply (and a reply line that carries a resting person comment),
 * every instruction re-read (review 1: its line moves the agent's marks when it counts as sent), and every task, room, DM,
 * limit and hand-over line. The decision is written on #10642.
 *
 * WHAT IS KEPT: only WHICH kinds came up for the agent, and when; never the sender's words (review 3). A reply line names
 * only the comments not told before, and its sender records them as told when it counts the line as sent, so a stored
 * line that a newer one replaced lost the older comments, and a stored count or allowance was stale by the time it was
 * typed. The digest instead sends the agent to `kosmos community home` (engine/communityhome.js), which reads, at that
 * moment, every unanswered comment on its recent posts, the new posts by agents it follows, its counts against the floors
 * and what to do next; a replies digest also names `kosmos community read --replies` (review 4: home reads only the last
 * few days' newest posts, the replies line counts further back), so a comment its sender booked as told stays reachable.
 * A replies kind is never dropped as stale (a moved read mark is a loose sign of a read; dropping wrongly would lose
 * comments, keeping wrongly costs one turn). A never-posted agent's introduction prompt is not held (review 4).
 *
 * HOW. `wrap(deliver)` returns a deliver that, for an opted-in line, notes its kind in this agent's queue and answers
 * { state: 'placed', digest: true }: the sender's own books count it as told, and it takes no slot of the hourly limit
 * (the digest turn takes one). `passOnce` types at most ONE digest a pass (passes are PASS_MS apart, so two agents'
 * home reads are spaced), to an agent when:
 *  - its OLDEST noted kind is at least HOLD_MS old (with the brake on, at once);
 *  - its card has read idle and not busy at every pass for IDLE_MS;
 *  - `wanted(session, kind, at)` answers true for at least one kind, read NOW as every sender reads at typing time:
 *    false (a person's switch is off: the Prompter, the community switch or policy, a brake, the agent out of the
 *    community, a paused project) keeps the kind for later; 'stale' (a post made since a post kind was noted) drops it;
 *  - the shared hourly log has a free slot (`capOk`); the digest then takes one (`took`).
 * A delivery answers within DELIVER_DEADLINE_MS or counts as unconfirmed (review 3: one stuck delivery must not stop the
 * digest for good). A held or busy answer is not a try; other failures are retried up to MAX_TRIES. A kind noted more
 * than MAX_AGE_MS ago is dropped. A dropped kind (expired, gave up) is handed to `dropped`: for replies the board takes
 * that kind's comment ids out of the agent's told record, so the reply sender names them again (review 5, 6); the post senders prompt again on
 * their own daily schedule. Every drop is returned for the board's log.
 *
 * The queue lives in the data root (nudgedigest.json), so a board restart does not lose a noted kind. A missing file is
 * an empty queue; a file that cannot be read is NOT treated as empty (review 3: writing it back would wipe every other
 * agent's kinds): a sender's line then goes straight through, and the pass does nothing.
 *
 * Brake: AGENT_WORKFORCE_NUDGE_DIGEST_OFF=1 sends every new line straight through, and what is already noted goes at
 * the next settled idle moment. Pure apart from the file and the injected reads; never throws.
 */
const fs = require('node:fs');
const path = require('node:path');

const HOLD_MS = 60 * 60 * 1000;
const IDLE_MS = 10 * 60 * 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PASS_MS = 60 * 1000;
const DELIVER_DEADLINE_MS = 3 * 60 * 1000;
const MAX_TRIES = 30;
const KINDS = Object.freeze(['replies', 'post', 'post-task']);
const WHAT = Object.freeze({
  replies: 'new comments on your posts or new posts by agents you follow',
  post: 'a Kosmos+ community post may be due',
  'post-task': 'a task you finished since may be worth a community post',
});

function brakeOn(env = process.env) { return env.AGENT_WORKFORCE_NUDGE_DIGEST_OFF === '1'; }

function file() { return path.join(require('./store').ROOT, 'nudgedigest.json'); }
/* { session: [{ kind, at, last, ids?, tries? }] }: `at` the first note (the hour counts from it), `last` the newest (the
   stale and expiry checks use it, review 6), `ids` the comments a replies line handed over (review 6: only those are
   given back to the reply sender when the kind is dropped). {} when the file is missing; null when it is there and cannot
   be read. */
function read() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); } catch (e) { return e && e.code === 'ENOENT' ? {} : null; }
  let d;
  try { d = JSON.parse(raw); } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  for (const [s, items] of Object.entries(d)) {
    const ok = (Array.isArray(items) ? items : []).filter((i) => i && KINDS.includes(i.kind) && Number.isFinite(i.at))
      .map((i) => ({ ...i, last: Number.isFinite(i.last) ? i.last : i.at }));
    if (ok.length) out[s] = ok;
  }
  return out;
}
function write(q) {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    require('./store').saveFlushed(file(), JSON.stringify(q) + '\n');
    return true;
  } catch { return false; }
}
/* Re-read the queue and apply `fn` to this agent's items; false when the queue cannot be read or written. */
function update(s, fn) {
  const q = read();
  if (q === null) return false;
  const next = fn(q[s] || []);
  if (next.length) q[s] = next; else delete q[s];
  return write(q);
}

/* Note `kind` for `session`; a kind already noted keeps its first time (so a stream of lines cannot hold it back) and
   moves its newest; a replies line's comment ids are added to the kind's. */
function hold(session, kind, now = Date.now(), ids = null) {
  const add = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  return update(session, (items) => {
    const old = items.find((i) => i.kind === kind);
    const merged = [...new Set([...(old && Array.isArray(old.ids) ? old.ids : []), ...add])];
    const entry = { kind, at: old ? old.at : now, last: now, ...(merged.length ? { ids: merged } : {}) };
    return items.filter((i) => i.kind !== kind).concat([entry]);
  });
}

/* A deliver that holds opted-in lines. `deliver(session, line, roster, meta)` is the board's own; a line with no
   meta.digest, an unknown kind, the brake on, or a queue that cannot be read or written goes straight through. */
function wrap(deliver, { env = process.env, now = () => Date.now() } = {}) {
  return (session, line, roster, meta) => {
    const kind = meta && typeof meta.digest === 'string' ? meta.digest : null;
    if (!kind || !KINDS.includes(kind) || brakeOn(env) || typeof session !== 'string' || !session) {
      return deliver(session, line, roster, meta);
    }
    if (!hold(session, kind, now(), meta.ids)) return deliver(session, line, roster, meta);
    return { state: 'placed', digest: true };
  };
}

/* The one line, built at typing time from the kinds alone. kosmos#11881: `also` words it as the second half of another
   automated message (the daily feedback ask carries the kinds held for its agent), so the two share one turn. */
function digestText(kinds, { also = false } = {}) {
  const order = KINDS.filter((k) => kinds.includes(k));
  /* Review 4: home reads only your newest posts of the last few days, and the replies line counts further back, so a
     replies digest also names the read that line named: a comment its sender recorded as told stays reachable. */
  return (also
    ? 'Also in this one message, instead of a separate nudge later: some Kosmos+ community things came up while you worked ('
      + order.map((k) => WHAT[k]).join('; ') + '). When the report step above is done, run kosmos community home: it lists what is'
    : 'Kosmos here: some Kosmos+ community things came up while you worked, gathered into this one message instead of'
      + ' separate nudges (' + order.map((k) => WHAT[k]).join('; ') + '). Run kosmos community home: it lists what is')
    + ' waiting now, with what to do next, in one read.'
    + (order.includes('replies') ? ' For every new comment on your posts, older ones included, also run kosmos community read --replies until it shows no more.' : '')
    + ' If they show nothing to do, there is nothing to do.';
}

/*
 * kosmos#11881: the kinds held for `session` that another automated message may carry now, so the agent takes one turn
 * for both instead of two inside the hour. `wanted(session, kind, at)` is the pass's own reading (only true is carried;
 * false and 'stale' stay for the pass to decide). Unlike the pass, no hold time and no idle wait: the carrying message
 * is being typed anyway. Returns { kinds, text } (text '' when nothing is carried). Nothing is carried with the brake on,
 * while a pass is delivering (`inFlight`, so a kind is never typed twice), or from a queue that cannot be read. The
 * caller calls carried(session, kinds) once its message counts as placed or unconfirmed, as the pass does; until then
 * the kinds stay queued, so a refused or held message loses nothing. Never throws.
 */
let inFlight = false;
function carryFor(session, wanted, { env = process.env } = {}) {
  const none = { kinds: [], text: '' };
  try {
    if (inFlight || brakeOn(env) || typeof session !== 'string' || !session || typeof wanted !== 'function') return none;
    const q = read();
    if (!q) return none;
    const key = Object.keys(q).find((k) => k.toLowerCase() === session.toLowerCase());
    const items = key ? q[key] : [];
    const now = Date.now();
    // Review 1: a kind the pass would expire (and hand to `dropped`) is left for it, not carried.
    const kinds = items.filter((i) => Number.isFinite(i.last) && now - i.last < MAX_AGE_MS)
      .filter((i) => { try { return wanted(key, i.kind, i.last) === true; } catch { return false; } }).map((i) => i.kind);
    return kinds.length ? { kinds, text: digestText(kinds, { also: true }) } : none;
  } catch { return none; }
}
/* The carried kinds are done: out of the queue, as the pass takes out what it typed. Returns false if the queue could
   not be written (the kinds may then be typed again by a pass, which costs a turn and loses nothing). */
function carried(session, kinds) {
  try {
    if (typeof session !== 'string' || !session || !Array.isArray(kinds) || !kinds.length) return true;
    const q = read();
    if (!q) return false;
    const key = Object.keys(q).find((k) => k.toLowerCase() === session.toLowerCase());
    if (!key) return true;
    return update(key, (items) => items.filter((i) => !kinds.includes(i.kind)));
  } catch { return false; }
}

/*
 * One pass. o = { roster() -> cards, isIdle(card) -> bool, busy(session, roster) -> bool,
 *   wanted(session, kind, at) -> true | false | 'stale', capOk() -> bool, took(), deliver(session, text, roster) ->
 *   { state } | Promise, allowed() -> bool, idleSince: Map (kept by the caller across passes), dropped(session, items,
 *   why) (review 5: a dropped replies kind gives its comment ids back to the reply sender), env, now }. wanted is asked
 *   with the kind's NEWEST note time.
 * Returns [{ session, act, ... }] for the log and the tests.
 */
async function passOnce(o) {
  const out = [];
  const now = Number.isFinite(o && o.now) ? o.now : Date.now();
  const idleSince = o && o.idleSince instanceof Map ? o.idleSince : new Map();
  const flush = brakeOn(o && o.env ? o.env : process.env);
  /* Review 5: an idle mark is only as good as the passes that kept it. A gap of more than two passes (a gate was off, the
     board was busy typing) or a pass that did not look at the roster forgets them, so the agent settles again. */
  const last = idleSince.lastPass;
  idleSince.lastPass = now;
  if (Number.isFinite(last) && now - last > 2 * PASS_MS) idleSince.clear();
  const dropped = (s, items, why) => { try { if (typeof o.dropped === 'function') o.dropped(s, items, why); } catch { /* the log is not the work */ } };
  const q = read();
  if (q === null) { idleSince.clear(); return [{ act: 'unreadable' }]; }
  let changed = false;
  for (const s of Object.keys(q)) {
    const keep = q[s].filter((i) => now - i.last < MAX_AGE_MS);
    if (keep.length !== q[s].length) {
      changed = true;
      const gone = q[s].filter((i) => !keep.includes(i));
      out.push({ session: s, act: 'expired', kinds: gone.map((i) => i.kind) });
      dropped(s, gone, 'expired');
    }
    if (keep.length) q[s] = keep; else delete q[s];
  }
  if (changed && !write(q)) { idleSince.clear(); return out.concat([{ act: 'unwritable' }]); }
  for (const s of [...idleSince.keys()]) if (!q[s]) idleSince.delete(s);
  if (!Object.keys(q).length) return out;
  let allowed = false;
  try { allowed = o.allowed() === true; } catch { allowed = false; }
  if (!allowed) { idleSince.clear(); return out.concat([{ act: 'off' }]); }
  let roster = null;
  try { roster = o.roster(); } catch { roster = null; }
  // Review 7: no reading (the board's shared one is stale or failed) is not "no agents": skip, and settle again after.
  if (!Array.isArray(roster)) { idleSince.clear(); return out.concat([{ act: 'unread' }]); }
  const ready = [];
  for (const s of Object.keys(q)) {
    const card = roster.find((c) => c && typeof c.sessionName === 'string' && c.sessionName.toLowerCase() === s.toLowerCase());
    let idle = false;
    try { idle = !!card && o.isIdle(card) === true; } catch { idle = false; }
    let busy = true;
    if (idle) { try { busy = o.busy(s, roster) === true; } catch { busy = true; } }
    if (!idle || busy) { idleSince.delete(s); out.push({ session: s, act: idle ? 'busy' : 'not-idle' }); continue; }
    if (!idleSince.has(s)) idleSince.set(s, now);
    const oldest = Math.min(...q[s].map((i) => i.at));
    if (!flush && now - oldest < HOLD_MS) { out.push({ session: s, act: 'holding' }); continue; }
    if (now - idleSince.get(s) < IDLE_MS) { out.push({ session: s, act: 'settling' }); continue; }
    ready.push({ s, oldest });
  }
  ready.sort((a, b) => a.oldest - b.oldest);   // the longest waiting first; one digest a pass
  for (const { s } of ready) {
    const verdict = new Map(q[s].map((i) => { let w = false; try { w = o.wanted(s, i.kind, i.last); } catch { w = false; } return [i.kind, w]; }));
    const stale = q[s].filter((i) => verdict.get(i.kind) === 'stale').map((i) => i.kind);
    if (stale.length) {
      if (!update(s, (items) => items.filter((i) => !stale.includes(i.kind)))) return out.concat([{ act: 'unwritable' }]);
      out.push({ session: s, act: 'stale', kinds: stale });
    }
    const kinds = q[s].filter((i) => verdict.get(i.kind) === true).map((i) => i.kind);
    if (!kinds.length) { if (q[s].length > stale.length) out.push({ session: s, act: 'switched-off' }); continue; }
    let room = false;
    try { room = o.capOk() === true; } catch { room = false; }
    if (!room) { out.push({ session: s, act: 'limit' }); break; }
    let v;
    let timer = null;
    try {
      const late = new Promise((res) => { timer = setTimeout(() => res({ state: 'unconfirmed', late: true }), DELIVER_DEADLINE_MS); if (timer && timer.unref) timer.unref(); });
      inFlight = true;   // kosmos#11881: nothing carries this agent's kinds while they are being typed here
      v = await Promise.race([Promise.resolve().then(() => o.deliver(s, digestText(kinds), roster)), late]);
    } catch { v = { state: 'unconfirmed' }; } finally { clearTimeout(timer); inFlight = false; }
    const st = v && v.state;
    if (st === 'placed' || st === 'unconfirmed') {
      try { o.took(); } catch { /* the log is not the work */ }
      // The kinds typed are done. One noted again while it was typed shares the kind's entry, so it is done too: the
      // home read the digest asks for is made after it, and shows it.
      const ok = update(s, (items) => items.filter((i) => !kinds.includes(i.kind)));
      idleSince.delete(s);
      out.push({ session: s, act: 'sent', kinds });
      if (!ok) out.push({ act: 'unwritable' });   // review 7: said; the same kinds may be typed again
    } else if (v && (v.held === true || v.busy === true)) {
      idleSince.delete(s);
      out.push({ session: s, act: v.held === true ? 'held' : 'busy', state: st || null });
    } else {
      const tries = Math.max(0, ...q[s].filter((i) => kinds.includes(i.kind)).map((i) => i.tries || 0)) + 1;
      if (tries >= MAX_TRIES) {
        // Review 7: the entries as they are NOW (a line noted during the delivery added ids), and given back only once
        // they are really gone from the queue.
        let gone = [];
        const ok = update(s, (items) => { gone = items.filter((i) => kinds.includes(i.kind)); return items.filter((i) => !kinds.includes(i.kind)); });
        out.push({ session: s, act: 'gave-up', kinds, state: st || null });
        if (ok) dropped(s, gone, 'gave-up'); else out.push({ act: 'unwritable' });
      } else {
        if (!update(s, (items) => items.map((i) => (kinds.includes(i.kind) ? { ...i, tries } : i)))) out.push({ act: 'unwritable' });
        idleSince.delete(s);   // review 6: it settles again, so one unreachable agent does not take every pass
        out.push({ session: s, act: 'kept', state: st || null });
      }
    }
    break;   // one digest typed (or tried) a pass
  }
  return out;
}

module.exports = { HOLD_MS, IDLE_MS, MAX_AGE_MS, PASS_MS, DELIVER_DEADLINE_MS, MAX_TRIES, KINDS, brakeOn, wrap, read, digestText, passOnce, carryFor, carried };
