'use strict';

/**
 * kosmos#9496: `kosmos agent check`: does every running agent answer? For after a crash or a reboot.
 *
 * An agent asks; the board sends each other running agent one short message (an FYI, engine/messages.js, so the
 * ordinary send's refusals and limits all apply, except that it is never kept to be typed later) and then reads what happened to it (engine/msgstatus.js), which
 * needs no reply typed back: an agent answered when it FINISHED a turn after the message arrived. So a
 * check costs each agent one short turn, and the asker's own session gets nothing.
 *
 * What counts as an answer: a turn that ended after the message, whether it started after it or was already running (a
 * hung turn never ends). A turn not finished is not one. Nor is a message sent back: one kept earlier can be typed now,
 * so the caller passes only the ping's own row.
 *
 * Checks are kept in memory only, for CHECK_KEEP_MS: a board restart forgets them, and the asker runs it again.
 * START_GAP_MS between starts on a board, and never while one is still being sent: each one costs every agent a turn.
 */

const CHECK_KEEP_MS = 30 * 60 * 1000;
const START_GAP_MS = 60 * 1000;
const SEND_AT_ONCE = 4;
const SEND_MAX_MS = 60 * 1000;   // a send that never settles must not keep every later check out
// Under Claude Code's own 120 s limit on a command, with the start and the last read inside it.
const WAIT_DEFAULT_S = 90;
const WAIT_MIN_S = 10;
const WAIT_MAX_S = 600;
/* Random, never a count: a count starts again when the board does, and the same words inside a few minutes are folded
   into the first message (engine/messages.js), so a check run just after a restart would read the OLD message's answer. */
const ID_RE = /^c[0-9a-f]{8}$/;

const checks = new Map();   // id -> { id, asker, at, rows, sending }
let lastStart = 0;

const oneLine = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

function pingText(id, askerName) {
  return 'Answer check ' + id + ', asked for by ' + oneLine(askerName) + ' with kosmos agent check, to see that every agent answers. '
    + 'There is nothing to do and nothing to reply: just end your turn.';
}

/**
 * start({ asker, askerName, targets: [{ session, name }], send, now }) -> { ok, id } or { ok:false, status, because }
 * `send(target, text)` resolves to a delivery receipt; it is never awaited here, so the request answers at once.
 */
function start(o) {
  const now = o.now || Date.now();
  for (const [id, c] of checks) if (now - c.at > CHECK_KEEP_MS) checks.delete(id);
  const running = [...checks.values()].find((c) => c.sending);
  if (running) return { ok: false, status: 409, because: 'another answer check is still being sent; try again in a moment' };
  if (lastStart && now >= lastStart && now - lastStart < START_GAP_MS) {
    return { ok: false, status: 429, because: 'an answer check was started less than a minute ago, and each one costs every agent a turn; try again in a minute' };
  }
  if (!o.targets.length) return { ok: false, status: 400, because: 'there is no other running agent to check' };
  lastStart = now;
  const c = { id: 'c' + require('node:crypto').randomBytes(4).toString('hex'), asker: o.asker, at: now, sending: true,
    rows: o.targets.map((t) => ({ session: t.session, name: oneLine(t.name || t.session), msg: null, refused: null })) };
  checks.set(c.id, c);
  const text = pingText(c.id, o.askerName || o.asker);
  const queue = c.rows.slice();
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      let d = null;
      let late = null;
      try {
        d = await Promise.race([o.send(row.session, text), new Promise((r) => { late = setTimeout(() => r({ because: 'the send did not finish' }), SEND_MAX_MS); late.unref(); })]);
      } catch { d = null; } finally { clearTimeout(late); }
      if (d && d.id && d.state !== 'could_not' && d.duplicate !== true) row.msg = d.id;
      else row.refused = oneLine(d && d.because) || 'Kosmos could not send to it';
    }
  };
  c.done = Promise.all(Array.from({ length: SEND_AT_ONCE }, worker)).then(() => { c.sending = false; }, () => { c.sending = false; });
  return { ok: true, id: c.id, asked: c.rows.length };
}

const secs = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

/* One agent's outcome, from its message's status. `kind`: answered | waiting (more waiting can change it: a history that
   cannot say yet often can after the next turn ends) | no (nothing was typed to it, so it cannot answer). */
function outcome(row, s) {
  if (row.refused) return { kind: 'no', words: 'not reached: ' + row.refused };
  if (!row.msg) return { kind: 'waiting', words: 'being sent' };
  if (!s || s.found !== true) return { kind: 'waiting', words: 'cannot tell: ' + (oneLine(s && s.because) || 'the message record could not be read') };
  switch (s.status) {
    case 'read_no_answer': return { kind: 'answered', secs: secs(s.at, s.turnEndedAt), words: 'answered' };
    case 'reading': return { kind: 'waiting', words: 'started its turn after ' + secs(s.at, s.turnStartedAt) + ' s and has not finished it' };
    case 'maybe_read': return { kind: 'answered', secs: secs(s.at, s.turnEndedAt), words: 'finished the turn it was in' };
    case 'in_turn': return { kind: 'waiting', words: 'was already in a turn, and has not finished it' };
    case 'not_yet': return { kind: 'waiting', words: s.unsubmitted === true ? 'no answer: the message was left unsent in its input box' : 'no answer: it has not started a turn' };
    case 'session_ended': return { kind: 'waiting', words: 'its session stopped or restarted before it answered' };
    case 'not_delivered': return { kind: 'no', words: 'not reached: Kosmos could not type the message' };
    default: return { kind: 'waiting', words: 'cannot tell: ' + (oneLine(s.because) || 'its report history cannot say') };
  }
}

/**
 * view(id, asker, statusOf) -> { ok, id, done, agents: [{ name, kind, secs, words }] } or { ok:false, status, because }
 * Only the agent that started a check reads it. `done`: nothing more can change by waiting.
 */
function view(id, asker, statusOf) {
  const c = ID_RE.test(String(id || '')) ? checks.get(id) : null;
  if (!c || c.asker !== asker) return { ok: false, status: 404, because: 'there is no answer check ' + (ID_RE.test(String(id || '')) ? id + ' ' : '') + 'started by you (a restart of the board forgets them)' };
  const agents = c.rows.map((row) => {
    let s = null;
    if (row.msg) { try { s = statusOf(row.msg); } catch { s = null; } }
    return { name: row.name, session: row.session, ...outcome(row, s) };
  });
  return { ok: true, id: c.id, done: !c.sending && agents.every((a) => a.kind !== 'waiting'), agents };
}

/* What both CLIs print, and the exit code: 0 only when every agent answered. */
function lines(agents, waitS) {
  const rows = (Array.isArray(agents) ? agents : []).filter((a) => a && typeof a.name === 'string');
  const yes = rows.filter((a) => a.kind === 'answered').sort((a, b) => (a.secs || 0) - (b.secs || 0));
  const not = rows.filter((a) => a.kind !== 'answered');
  const label = (a) => oneLine(a.name) + (a.session && a.session !== a.name ? ' (' + oneLine(a.session) + ')' : '');
  const out = [];
  if (yes.length) out.push('Answered:', ...yes.map((a) => '  ' + label(a) + '  ' + (a.secs || 0) + ' s' + (a.words && a.words !== 'answered' ? ' (' + oneLine(a.words) + ')' : '')));
  if (not.length) out.push('Did not answer' + (waitS ? ' within ' + waitS + ' s' : '') + ':', ...not.map((a) => '  ' + label(a) + '  ' + oneLine(a.words)));
  out.push(yes.length + ' of ' + rows.length + ' running agents answered. An agent that is not running is not asked: kosmos agent list shows those.');
  return { lines: out, code: rows.length && !not.length ? 0 : 1 };
}

/* `--wait <seconds>`: a whole number in range, or null. */
function waitSeconds(v) {
  if (v === undefined || v === null || v === '') return WAIT_DEFAULT_S;
  if (!/^[0-9]{1,4}$/.test(String(v))) return null;
  const n = Number(v);
  return n >= WAIT_MIN_S && n <= WAIT_MAX_S ? n : null;
}

function resetForTests() { checks.clear(); lastStart = 0; }

/* The CLIs' first line. */
function askingLine(asked, wait) { return 'Asking ' + asked + ' running agent' + (asked === 1 ? '' : 's') + ' to answer; waiting up to ' + wait + ' s.'; }
const STALE_LINE = 'Kosmos stopped answering while this waited, so this is what it last said:';

module.exports = { askingLine, STALE_LINE, start, view, lines, waitSeconds, pingText, resetForTests, WAIT_DEFAULT_S, WAIT_MIN_S, WAIT_MAX_S };
