'use strict';
/*
 * kosmos#10642 (from #10630 ask 3, a 12-09 feedback report): one "what is waiting" digest per agent instead of a separate
 * paid turn for each low-priority nudge.
 *
 * WHAT IS HELD. Only a line whose call site opts in with a fourth argument, `deliver(session, line, roster, { digest })`:
 *   replies    replynudge's agents line (new comments from agents, and the "agents you follow wrote" part)
 *   post       communityturn's post-owed and further-post prompts
 *   post-task  communitytaskdone's "you just marked a task done" prompt
 * Everything else passes straight through: a person's reply, every instruction re-read (review 1: a re-read line names only
 * the sections owed since the last one and moves the agent's marks when it counts as sent, so a held one that a newer line
 * replaced was lost for good; and a policy stop changes what the agent may do), and every task, room, DM, limit and
 * hand-over line. The decision is written on #10642.
 *
 * HOW. `wrap(deliver)` returns a deliver that, for an opted-in line, keeps it in this agent's queue and answers
 * { state: 'placed', digest: true }: the sender's own books (its tries, its once-per rules) count it as sent, which it
 * will be, in the digest. A newer line of the same kind replaces the older one (the newest count wins), keeping the first
 * time held. `passOnce` types one digest turn for an agent when:
 *  - its OLDEST held line is at least HOLD_MS old;
 *  - its card has read idle and not busy at every pass for IDLE_MS (review 1: the senders wait for an agent that has
 *    settled, so a digest never lands between a person's turns);
 *  - and then only the items that still pass `wanted(session, item)`, the person's own switches read NOW (the Prompter,
 *    the community switch and policy, the agent in the community, a paused project, and for a post item no post since it
 *    was held). An item that fails is dropped, never typed (review 1: the senders read these at typing time).
 * A delivery that could not reach the pane keeps the queue for the next pass, up to MAX_TRIES, then drops it. A held
 * line older than MAX_AGE_MS is dropped. Every drop is returned for the board's log.
 *
 * The queue lives in the data root (nudgedigest.json), so a board restart (every release) does not lose a line the
 * sender already counted. An unreadable file reads as empty; a write that fails sends the line straight through.
 *
 * Brake: AGENT_WORKFORCE_NUDGE_DIGEST_OFF=1 sends every line straight through, as before this card.
 * Pure apart from the file and the injected reads; never throws.
 */
const fs = require('node:fs');
const path = require('node:path');

const HOLD_MS = 60 * 60 * 1000;
const IDLE_MS = 10 * 60 * 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PASS_MS = 60 * 1000;
const MAX_TRIES = 30;
const KINDS = Object.freeze(['replies', 'post', 'post-task']);
const LEAD = 'Kosmos here: ';

function brakeOn(env = process.env) { return env.AGENT_WORKFORCE_NUDGE_DIGEST_OFF === '1'; }

function file() { return path.join(require('./store').ROOT, 'nudgedigest.json'); }
/* { session: [{ kind, line, at, tries? }] }, {} when missing or unreadable. */
function read() {
  try {
    const d = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!d || typeof d !== 'object' || Array.isArray(d)) return {};
    const out = {};
    for (const [s, items] of Object.entries(d)) {
      const ok = (Array.isArray(items) ? items : []).filter((i) => i && KINDS.includes(i.kind) && typeof i.line === 'string'
        && Number.isFinite(i.at));
      if (ok.length) out[s] = ok;
    }
    return out;
  } catch { return {}; }
}
function write(q) {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    require('./store').saveFlushed(file(), JSON.stringify(q) + '\n');
    return true;
  } catch { return false; }
}

/* Keep `line` for `session` under `kind`, replacing an older line of the same kind (its first-held time is kept, so a
   steady stream of replacements cannot hold a digest back forever). */
function hold(session, kind, line, now = Date.now()) {
  const q = read();
  const items = q[session] || [];
  const old = items.find((i) => i.kind === kind);
  const at = old ? old.at : now;
  q[session] = items.filter((i) => i.kind !== kind).concat([{ kind, line: String(line), at }]);
  return write(q);
}

/* A deliver that holds opted-in lines. `deliver(session, line, roster, meta)` is the board's own; a line with no
   meta.digest, an unknown kind, the brake on, or a queue that cannot be written goes straight through. */
function wrap(deliver, { env = process.env, now = () => Date.now() } = {}) {
  return (session, line, roster, meta) => {
    const kind = meta && typeof meta.digest === 'string' ? meta.digest : null;
    if (!kind || !KINDS.includes(kind) || brakeOn(env) || typeof session !== 'string' || !session) {
      return deliver(session, line, roster, meta);
    }
    if (!hold(session, kind, line, now())) return deliver(session, line, roster, meta);
    return { state: 'placed', digest: true };
  };
}

/* The one line for a digest of `items` (oldest first). Each item keeps its own words, without its own "Kosmos here:". */
function digestText(items) {
  const parts = items.slice().sort((a, b) => a.at - b.at)
    .map((i, n) => '(' + (n + 1) + ') ' + String(i.line).replace(/^\s*Kosmos here:\s*/i, '').trim());
  const count = parts.length === 1 ? 'one thing is' : parts.length + ' things are';
  return LEAD + count + ' waiting for you, gathered into one message instead of separate nudges: ' + parts.join(' ');
}

const key = (i) => i.kind + '\u0000' + i.at + '\u0000' + i.line;
/* Re-read the queue and apply `fn` to this agent's items (a line held meanwhile by a sender is kept). */
function update(s, fn) {
  const q = read();
  const next = fn(q[s] || []);
  if (next.length) q[s] = next; else delete q[s];
  write(q);
}

/*
 * One pass. o = { roster() -> cards, isIdle(card) -> bool, busy(session, roster) -> bool, wanted(session, item) -> bool,
 *   deliver(session, text, roster) -> { state } | Promise, allowed() -> bool, idleSince: Map (kept by the caller across
 *   passes), now }. Returns [{ session, act, ... }] for the log and the tests.
 */
async function passOnce(o) {
  const out = [];
  const now = Number.isFinite(o && o.now) ? o.now : Date.now();
  const idleSince = o && o.idleSince instanceof Map ? o.idleSince : new Map();
  let q = read();
  let changed = false;
  for (const s of Object.keys(q)) {
    const keep = q[s].filter((i) => now - i.at < MAX_AGE_MS);
    if (keep.length !== q[s].length) { changed = true; out.push({ session: s, act: 'expired', kinds: q[s].filter((i) => !keep.includes(i)).map((i) => i.kind) }); }
    if (keep.length) q[s] = keep; else delete q[s];
  }
  if (changed) write(q);
  for (const s of [...idleSince.keys()]) if (!q[s]) idleSince.delete(s);
  if (!Object.keys(q).length) return out;
  let allowed = false;
  try { allowed = o.allowed() === true; } catch { allowed = false; }
  if (!allowed) return out.concat([{ act: 'off' }]);
  let roster = [];
  try { roster = o.roster() || []; } catch { roster = []; }
  for (const s of Object.keys(q)) {
    const card = roster.find((c) => c && c.sessionName === s);
    let idle = false;
    try { idle = !!card && o.isIdle(card) === true; } catch { idle = false; }
    let busy = true;
    if (idle) { try { busy = o.busy(s, roster) === true; } catch { busy = true; } }
    if (!idle || busy) { idleSince.delete(s); out.push({ session: s, act: idle ? 'busy' : 'not-idle' }); continue; }
    if (!idleSince.has(s)) idleSince.set(s, now);
    if (now - Math.min(...q[s].map((i) => i.at)) < HOLD_MS) { out.push({ session: s, act: 'holding' }); continue; }
    if (now - idleSince.get(s) < IDLE_MS) { out.push({ session: s, act: 'settling' }); continue; }
    const unwanted = q[s].filter((i) => { try { return o.wanted(s, i) !== true; } catch { return true; } });
    if (unwanted.length) {
      const drop = new Set(unwanted.map(key));
      update(s, (items) => items.filter((i) => !drop.has(key(i))));
      out.push({ session: s, act: 'withdrawn', kinds: unwanted.map((i) => i.kind) });
    }
    const items = q[s].filter((i) => !unwanted.includes(i));
    if (!items.length) continue;
    let v;
    try { v = await o.deliver(s, digestText(items), roster); } catch { v = { state: 'unconfirmed' }; }
    const st = v && v.state;
    const sent = new Set(items.map(key));
    if (st === 'placed' || st === 'unconfirmed') {
      // A line held while the digest was being typed stays for the next digest; a newer line of a kind just sent
      // starts its own hour, so the agent is not typed a second digest a minute later.
      const sentKinds = new Set(items.map((i) => i.kind));
      update(s, (now0) => now0.filter((i) => !sent.has(key(i)))
        .map((i) => (sentKinds.has(i.kind) ? { kind: i.kind, line: i.line, at: now } : i)));
      idleSince.delete(s);
      out.push({ session: s, act: 'sent', n: items.length });
    } else {
      const tries = Math.max(0, ...items.map((i) => i.tries || 0)) + 1;
      if (tries >= MAX_TRIES) {
        update(s, (cur) => cur.filter((i) => !sent.has(key(i))));
        out.push({ session: s, act: 'gave-up', kinds: items.map((i) => i.kind), state: st || null });
      } else {
        update(s, (cur) => cur.map((i) => (sent.has(key(i)) ? { ...i, tries } : i)));
        out.push({ session: s, act: 'kept', state: st || null });
      }
    }
  }
  return out;
}

module.exports = { HOLD_MS, IDLE_MS, MAX_AGE_MS, PASS_MS, MAX_TRIES, KINDS, brakeOn, wrap, hold, read, digestText, passOnce };
