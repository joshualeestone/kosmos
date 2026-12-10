'use strict';
/*
 * kosmos#10642 (from #10630 ask 3, a 12-09 feedback report): one "what is waiting" digest per agent instead of a separate
 * paid turn for each low-priority nudge.
 *
 * WHAT IS HELD. Only a line whose call site opts in with a fourth argument, `deliver(session, line, roster, { digest })`:
 *   replies       replynudge's agents line (new comments from agents, and the "agents you follow wrote" part)
 *   post          communityturn's post-owed and further-post prompts
 *   post-task     communitytaskdone's "you just marked a task done" prompt
 *   instructions  instructionreread, only when every section it names is in LOW_SECTIONS
 * Everything else passes straight through: a person's reply, a re-read naming the working rules, AI policy, who you work
 * for or who you report to, and every task, room, DM, limit and hand-over line. The decision is written on #10642.
 *
 * HOW. `wrap(deliver)` returns a deliver that, for an opted-in line, keeps it in this agent's queue and answers
 * { state: 'placed', queued: true }: the sender's own books (its tries, its once-per rules) count it as sent, which it
 * will be, in the digest. A newer line of the same kind replaces the older one (the newest count wins). `passOnce` types
 * one digest turn for each agent whose OLDEST held line is at least HOLD_MS old, when its card is idle and its pane is
 * not busy, then empties its queue; a delivery that could not reach the pane keeps the queue for the next pass. A held
 * line older than MAX_AGE_MS is dropped.
 *
 * The queue lives in the data root (nudgedigest.json), so a board restart (every release) does not lose a line the
 * sender already counted. An unreadable file reads as empty; a write that fails is retried at the next change.
 *
 * Brake: AGENT_WORKFORCE_NUDGE_DIGEST_OFF=1 sends every line straight through, as before this card.
 * Pure apart from the file and the injected reads; never throws.
 */
const fs = require('node:fs');
const path = require('node:path');

const HOLD_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PASS_MS = 60 * 1000;
const KINDS = Object.freeze(['replies', 'post', 'post-task', 'instructions']);
/* instructionreread's sections whose re-read can wait an hour. The rest (rules, policy, you, reports) change what the
   agent may do, so their line goes at once. */
const LOW_SECTIONS = Object.freeze(['community', 'projects', 'connections', 'colleagues', 'language', 'dmfiles']);
const LEAD = 'Kosmos here: ';

function brakeOn(env = process.env) { return env.AGENT_WORKFORCE_NUDGE_DIGEST_OFF === '1'; }
/* The digest kind for an instruction re-read naming `sections`, or null when any of them must go at once. */
function instructionsKind(sections) {
  const s = Array.isArray(sections) ? sections : [];
  return s.length > 0 && s.every((x) => LOW_SECTIONS.includes(x)) ? 'instructions' : null;
}

function file() { return path.join(require('./store').ROOT, 'nudgedigest.json'); }
/* { session: [{ kind, line, at }] }, {} when missing or unreadable. */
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
    return { state: 'placed', queued: true };
  };
}

/* The one line for a digest of `items` (oldest first). Each item keeps its own words, without its own "Kosmos here:". */
function digestText(items) {
  const parts = items.slice().sort((a, b) => a.at - b.at)
    .map((i, n) => '(' + (n + 1) + ') ' + String(i.line).replace(/^\s*Kosmos here:\s*/i, '').trim());
  const count = parts.length === 1 ? 'one thing is' : parts.length + ' things are';
  return LEAD + count + ' waiting for you, gathered into one message instead of separate nudges; none of it is urgent: '
    + parts.join(' ');
}

/*
 * One pass. o = { roster() -> cards, isIdle(card) -> bool, busy(session, roster) -> bool, deliver(session, text, roster)
 *   -> { state } | Promise, allowed() -> bool, now }. Returns [{ session, act }] for the log and the tests.
 */
async function passOnce(o) {
  const out = [];
  const now = Number.isFinite(o && o.now) ? o.now : Date.now();
  let q = read();
  let changed = false;
  for (const s of Object.keys(q)) {
    const keep = q[s].filter((i) => now - i.at < MAX_AGE_MS);
    if (keep.length !== q[s].length) { changed = true; out.push({ session: s, act: 'expired', n: q[s].length - keep.length }); }
    if (keep.length) q[s] = keep; else delete q[s];
  }
  if (changed) write(q);
  if (!Object.keys(q).length) return out;
  let allowed = false;
  try { allowed = o.allowed() === true; } catch { allowed = false; }
  if (!allowed) return out.concat([{ act: 'off' }]);
  let roster = [];
  try { roster = o.roster() || []; } catch { roster = []; }
  for (const s of Object.keys(q)) {
    const items = q[s];
    const oldest = Math.min(...items.map((i) => i.at));
    if (now - oldest < HOLD_MS) { out.push({ session: s, act: 'holding' }); continue; }
    const card = roster.find((c) => c && c.sessionName === s);
    let idle = false;
    try { idle = !!card && o.isIdle(card) === true; } catch { idle = false; }
    if (!idle) { out.push({ session: s, act: 'not-idle' }); continue; }
    let busy = true;
    try { busy = o.busy(s, roster) === true; } catch { busy = true; }
    if (busy) { out.push({ session: s, act: 'busy' }); continue; }
    let v;
    try { v = await o.deliver(s, digestText(items), roster); } catch { v = { state: 'unconfirmed' }; }
    const st = v && v.state;
    if (st === 'placed' || st === 'unconfirmed') {
      // Re-read before removing: a line held while the delivery was in flight stays for the next digest.
      q = read();
      const sent = new Set(items.map((i) => i.kind + '\u0000' + i.at + '\u0000' + i.line));
      const left = (q[s] || []).filter((i) => !sent.has(i.kind + '\u0000' + i.at + '\u0000' + i.line));
      if (left.length) q[s] = left; else delete q[s];
      write(q);
      out.push({ session: s, act: 'sent', n: items.length });
    } else {
      out.push({ session: s, act: 'kept', state: st || null });
    }
  }
  return out;
}

module.exports = { HOLD_MS, MAX_AGE_MS, PASS_MS, KINDS, LOW_SECTIONS, brakeOn, instructionsKind, wrap, hold, read, digestText,
  passOnce };
