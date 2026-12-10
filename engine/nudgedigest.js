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
 *  - and then only the items `wanted(session, item)` answers true for, read NOW, as every sender reads at typing time
 *    (review 1). `false` (a switch is off: the Prompter, the community switch or policy, the brake, the agent out of the
 *    community, a paused project) KEEPS the item for a later pass, since the sender already booked it as told and would
 *    have offered it again once the switch came back (review 2); 'stale' (a post already made, replies already read since
 *    the line was held) DROPS it, because nothing it says is still true.
 * A delivery that could not reach the pane keeps the queue for the next pass, up to MAX_TRIES; a held or busy answer (the
 * agent at its limit, signed out, its box holding the person's text, another line being typed) is not a try (review 2).
 * A held line older than MAX_AGE_MS is dropped. Every drop is returned for the board's log. With the brake on, lines
 * already held are typed at the next settled idle moment without waiting out their hour.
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
/* { session: [{ kind, line, at, marks?, tries? }] }, {} when missing or unreadable. */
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
function hold(session, kind, line, now = Date.now(), marks = null) {
  const q = read();
  const items = q[session] || [];
  const old = items.find((i) => i.kind === kind);
  const at = old ? old.at : now;
  const mark = old && typeof old.marks === 'string' ? old.marks : (typeof marks === 'string' ? marks : null);   // as at the FIRST hold
  q[session] = items.filter((i) => i.kind !== kind).concat([{ kind, line: String(line), at, ...(mark !== null ? { marks: mark } : {}) }]);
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
    if (!hold(session, kind, line, now(), meta.marks)) return deliver(session, line, roster, meta);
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
 *   passes), env, now }. wanted answers true (type it), false (keep it) or 'stale' (drop it). Returns [{ session, act, ... }] for the log and the tests.
 */
async function passOnce(o) {
  const out = [];
  const flush = brakeOn(o && o.env ? o.env : process.env);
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
    const card = roster.find((c) => c && typeof c.sessionName === 'string' && c.sessionName.toLowerCase() === s.toLowerCase());   // senders may name it in another case
    let idle = false;
    try { idle = !!card && o.isIdle(card) === true; } catch { idle = false; }
    let busy = true;
    if (idle) { try { busy = o.busy(s, roster) === true; } catch { busy = true; } }
    if (!idle || busy) { idleSince.delete(s); out.push({ session: s, act: idle ? 'busy' : 'not-idle' }); continue; }
    if (!idleSince.has(s)) idleSince.set(s, now);
    if (!flush && now - Math.min(...q[s].map((i) => i.at)) < HOLD_MS) { out.push({ session: s, act: 'holding' }); continue; }
    if (now - idleSince.get(s) < IDLE_MS) { out.push({ session: s, act: 'settling' }); continue; }
    const verdict = new Map(q[s].map((i) => { let w = false; try { w = o.wanted(s, i); } catch { w = false; } return [i, w]; }));
    const stale = q[s].filter((i) => verdict.get(i) === 'stale');
    if (stale.length) {
      const drop = new Set(stale.map(key));
      update(s, (items) => items.filter((i) => !drop.has(key(i))));
      out.push({ session: s, act: 'stale', kinds: stale.map((i) => i.kind) });
    }
    const items = q[s].filter((i) => verdict.get(i) === true);
    const waiting = q[s].length - stale.length - items.length;
    if (waiting) out.push({ session: s, act: 'switched-off', n: waiting });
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
    } else if (v && (v.held === true || v.busy === true)) {
      idleSince.delete(s);
      out.push({ session: s, act: v.held === true ? 'held' : 'busy', state: st || null });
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
