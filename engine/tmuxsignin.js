'use strict';
/*
 * The hidden-tmux plumbing that a sign-in run in its own tmux session needs (kosmos #4195).
 * engine/agysignin.js (Gemini's Antigravity sign-in) and engine/musesignin.js (#3939) both use it,
 * so a fix to one of these (a new transient tmux error, say) reaches both sign-ins (convention 5). Each sign-in keeps its own session name, screens and seams; only the plumbing
 * under them lives here.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/* One tmux call's limit: a slow machine is a retry on the next tick, not a hang. */
const TMUX_CALL_MS = 5000;

/* A sign-in's own tmux socket, so its session is invisible to every agent-listing tmux call. Named
   after this macOS account's home: each sign-in is one per account, so one started in one Kosmos and
   left behind by a switch to another is the one the next start ends, not an orphan on a socket
   nobody asks about. A test names its own socket through envVar, so it never meets a real one. */
function homeSocket(prefix, envVar) {
  if (process.env[envVar]) return process.env[envVar];
  return prefix + crypto.createHash('sha256').update(String(require('node:os').homedir())).digest('hex').slice(0, 10);
}

/* Looked up once and kept: binPaths() resolves every runner, and a sign-in asks every tick. ONE cache
   for every sign-in that uses this module (they all ask binPaths() for the same tmux), so
   forgetTmuxBin() in one sign-in's start makes the next call look again for all of them (tmux may
   have been installed since). */
let tmuxBinCached = null;
function tmuxBin() { return tmuxBinCached || (tmuxBinCached = require('./create').binPaths().tmuxBin); }
function forgetTmuxBin() { tmuxBinCached = null; }

/* Every real side effect goes through the live-execution gate (CLAUDE.md convention 3): a test that
   forgot its seam throws instead of driving a real sign-in; production warns and fails closed.
   `owner` names the sign-in in the gate's report. */
function live(owner, file, args) {
  const gate = require('./live-execution');
  if (gate.liveExecutionAllowed()) return true;
  gate.refuseOrWarn(owner, file, args);
  return false;
}

/* One tmux call on the sign-in's socket. Finding tmux is Kosmos's own work, not the sign-in's: a
   failure there is marked kosmosInternal, so a screen reader takes it as "try again", never as the
   signed-in program exiting. stderr is piped, not inherited, so a speculative kill before a start is
   not an error line in the board's log. */
function runTmux(owner, socketName, args) {
  const full = ['-L', socketName].concat(args);
  let bin;
  try { bin = tmuxBin(); } catch (e) { const x = new Error('Kosmos could not find tmux: ' + (e && e.message)); x.kosmosInternal = true; throw x; }
  if (!live(owner, bin, full)) throw new Error('live execution is off');
  return execFileSync(bin, full, { encoding: 'utf8', timeout: TMUX_CALL_MS, stdio: ['ignore', 'pipe', 'pipe'] });
}

/* A tmux call that timed out or was killed may or may not have reached the session: its delivery is
   unknown, which is not the same as "it failed". */
function deliveryUnknown(e) { return !!(e && (e.code === 'ETIMEDOUT' || e.signal)); }

/* One argument quoted for /bin/sh. */
function shq(v) { return "'" + String(v).replace(/'/g, "'\\''") + "'"; }

/* ---- #10229: a sign-in that ends also ends the program it started -------------------------------
   Killing the tmux session closes the pane's terminal, and what the program does then is up to it: an
   agy started on 12-03 kept running for three days after its sign-in ended, its tmux server gone. So the
   pane's own process, and every process under it, is ended by pid (never by name: the person's own agy
   or muse must never be touched). Its pid and start time are kept in the sign-in's folder, so a leftover
   from an earlier board is found after a restart, and a pid the system has since given to another
   program is left alone. */
const RECORD = 'signin-process.json';
const KILL_AFTER_MS = 2000;   // TERM first (it ended the real agy within a second); KILL for one that ignores TERM
let killAfterMs = KILL_AFTER_MS;
const GROUP_WINDOW_MS = 10000;   // see snapshot(): a dead pane's group counts only what started this soon after it
/* Start times this close are the same process's: lstart is per second, and on Linux procps derives it from a boot
   time that can move by a second between two reads. Used for every start-time comparison. */
const START_SLACK_MS = 2000;
/* One line in the board's log, so a process left running can be explained from the log alone. */
const LOG_PREFIX = { agysignin: 'agy sign-in', musesignin: 'muse sign-in' };   // the sign-ins' own log prefixes
function note(owner, what) { try { console.error((LOG_PREFIX[owner] || owner) + ': ' + what); } catch { /* nothing to log to */ } }

/* ps in one fixed time zone and locale: a start time is compared across board restarts, and a board
   started by launchd and one started from a shell must print the same words for the same process. */
const PS_ENV = Object.freeze({ PATH: '/usr/bin:/bin', TZ: 'UTC', LC_ALL: 'C' });
function ps(owner, args) {
  if (!live(owner, '/bin/ps', args)) throw new Error('live execution is off');
  return execFileSync('/bin/ps', args, { encoding: 'utf8', timeout: TMUX_CALL_MS, stdio: ['ignore', 'pipe', 'pipe'], env: PS_ENV,
    maxBuffer: 16 * 1024 * 1024 });   // a large host's process table must not read as "ps failed"
}
/* Every process's parent and start time, in ONE ps (one call per process ran on the board's event loop).
   null when ps could not run: "ps failed" is not "the process is gone", and only the second may drop a record. */
const TABLE_ARGS = Object.freeze(['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'lstart=']);
function table(owner) {
  let out;
  try { out = ps(owner, [...TABLE_ARGS]); } catch (e) {
    note(owner, 'could not read the process table (' + ((e && (e.code || e.message)) || 'unknown') + ')');
    return null;
  }
  return parseTable(out);
}
/* The same table from its text, for windowleft.js (kosmos#10812), which runs ps off the board's thread. */
function parseTable(out) {
  const rows = new Map();
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S.*?)\s*$/);
    if (m) rows.set(Number(m[1]), { ppid: Number(m[2]), pgid: Number(m[3]), started: m[4] });
  }
  return rows;
}
/* Two start times are the same process's when within 2 s: lstart is per second, and on Linux procps derives it
   from the boot time, which can move by a second between calls. A reused pid would have to start within
   those 2 s of the recorded one. Unparseable text compares only as equal strings. */
function sameStart(a, b) {
  if (a === b) return true;
  const d = Math.abs(utc(a) - utc(b));
  return Number.isFinite(d) && d <= START_SLACK_MS;
}
/* ps prints UTC (PS_ENV); read it as UTC, never in the board's zone (a DST gap would move it). NaN fails closed. */
function utc(text) { return text ? Date.parse(text + ' UTC') : NaN; }
function isPid(pid) { return Number.isInteger(pid) && pid > 1 && pid !== process.pid; }
/* pid and every process under it, each with its start time, read while the tree is still whole: once a parent dies
   its children belong to launchd and no longer look like its children. `knownStart`, when given, must match. */
function snapshot(owner, pid, knownStart, given) {
  if (!isPid(pid)) return [];
  const rows = given || table(owner);
  if (!rows) return [];
  const root = rows.get(pid);
  if (root && knownStart && !sameStart(root.started, knownStart)) return [];   // a reused pid: not ours
  /* The pane's process leads its own process group (tmux starts each pane in a new session), and what it runs stays in
     that group. A group's number is never given to a new process while the group has members, so after the pane's
     shell has died (Muse: sh -c ... muse login, its tmux server gone) the group still finds muse login.
     With the pane's process gone, its number may since have led an unrelated group, whose members started later
    . So then only members started within GROUP_WINDOW_MS of the pane count: muse login starts within
     milliseconds of its shell. With the pane's process alive and its start time matching, the group is ours. */
  const since = utc(knownStart || (root && root.started));
  if (!root && !Number.isFinite(since)) return [];
  const queue = [];
  if (root) queue.push(pid);
  const until = root ? Infinity : since + GROUP_WINDOW_MS;
  for (const [p, row] of rows) {
    const t = utc(row.started);
    if (row.pgid === pid && p !== pid && t >= since - START_SLACK_MS && t <= until) queue.push(p);
  }
  const out = [];
  while (queue.length) {
    const p = queue.shift();
    if (out.some((m) => m.pid === p) || !isPid(p) || !rows.has(p)) continue;
    out.push({ pid: p, started: rows.get(p).started });
    for (const [child, row] of rows) if (row.ppid === p) queue.push(child);
  }
  return out;
}
function signal(owner, pid, sig) {
  if (!isPid(pid)) return;
  /* The gate's report throws in a test process: never out of end(), start() or the KILL timer. */
  try { if (!live(owner, '/bin/kill', ['-' + sig, String(pid)])) return; process.kill(pid, sig); } catch { /* gone, or refused */ }
}
/* TERM to the whole tree now; KILL later to any of it still running with the same start time. */
function endTree(owner, members) {
  if (!members.length) return;
  for (const m of members) signal(owner, m.pid, 'SIGTERM');
  const t = setTimeout(() => {
    try {
      const rows = table(owner);   // one ps for every member
      if (rows) for (const m of members) { const r = rows.get(m.pid); if (r && sameStart(r.started, m.started)) signal(owner, m.pid, 'SIGKILL'); }
    } catch { /* nothing escapes a timer */ }
  }, killAfterMs);
  if (t.unref) t.unref();
}
/* The pane's process (the program, or the shell that runs it), through the sign-in's own tmux call, so a
   test that stands tmux in never reaches a real process: anything but a pid there means none. */
function panePid(tmux, session) {
  let out;
  // '=' AND ':': this session by its exact name. '=name' alone is not exact for list-panes (kosmos#10819, measured on
  // tmux 3.5a and 3.7c: it lists a longer-named session's panes, or a window of that name); '=name:' is. The sign-in's
  // tmux is its own, with no other session, so this is the same form as everywhere else rather than a live risk.
  try { out = tmux(['list-panes', '-t', '=' + session + ':', '-F', '#{pane_pid}']); } catch { return null; }
  const first = String(out == null ? '' : out).split('\n')[0].trim();
  return /^\d+$/.test(first) ? Number(first) : null;
}
function recordFile(folder) { return path.join(folder, RECORD); }
function readRecord(folder) {
  try {
    const r = JSON.parse(fs.readFileSync(recordFile(folder), 'utf8'));
    return r && isPid(r.pid) && typeof r.started === 'string' && r.started ? r : null;
  } catch { return null; }
}
function forgetRecord(folder) { try { fs.rmSync(recordFile(folder), { force: true }); } catch { /* none */ } }

/** After new-session: keep the pane's pid and start time, and the board's own, in the sign-in's folder. */
function recordPane(owner, tmux, session, folder) {
  /* A record still here was kept because its process could not be checked: never overwrite it, or that leftover
     becomes unfindable. This sign-in is still ended through its pane. */
  if (readRecord(folder)) { note(owner, 'an earlier sign-in\'s record is kept; this one is not recorded'); return; }
  const pid = panePid(tmux, session);
  if (!pid) return;
  const rows = table(owner);
  const pane = rows && rows.get(pid);
  if (!pane) return;
  const board = rows.get(process.pid);
  const rec = { pid, started: pane.started, board: process.pid, boardStarted: board ? board.started : null };
  /* Flushed temp-then-rename (#8718): a torn record would read as none, which is safe, but the census holds. */
  try { require('./securewrite').writeSecret(recordFile(folder), JSON.stringify(rec) + '\n', 0o600, { atomicOnly: true }); } catch { /* the session still ends; only a restart cannot find it */ }
}
/** The recorded program, if it is still the same one (same pid AND start time), is ended; the record goes.
    opts.except: a pid already ended. opts.replacing: a new Sign in, which replaces another running board's sign-in
    (several boards can share one data folder); the start-up sweep and an end() leave that one alone. */
function endLeftover(owner, folder, opts) {
  const o = opts || {};
  const r = readRecord(folder);
  if (!r) { forgetRecord(folder); return; }
  const rows = o.rows || table(owner);
  /* ps could not run: keep the record for the next start or start-up (dropping it here made the leftover
     unfindable, the three-day orphan again). */
  if (!rows) { note(owner, 'kept the sign-in record: its process could not be checked'); return; }
  /* Another board still running owns this sign-in, and only a new Sign in replaces it: the start-up
     sweep and an end() leave it. A board whose start time was not read counts as running while its pid does.
     (A record this board wrote names process.pid, which isPid() excludes, so it is never spared.) */
  if (!o.replacing && isPid(r.board)) {
    const board = rows.get(r.board);
    if (board && (!r.boardStarted || sameStart(board.started, r.boardStarted))) return;
  }
  forgetRecord(folder);
  if (r.pid === o.except) return;
  endTree(owner, snapshot(owner, r.pid, r.started, rows));
}
/** Ends a sign-in's session AND what ran in it: the pane's process tree, then anything the record still names. */
function endSession(owner, tmux, session, folder, opts) {
  if (process.platform === 'win32') return;   // the tmux sign-ins do not run there
  const pid = panePid(tmux, session);
  /* Read BEFORE the session is killed: its death ends a shell in the pane at once, and the program under that shell
     then belongs to launchd and is no longer found under it (measured: Muse's sh -c ... muse login). */
  const rows = pid ? table(owner) : null;   // one ps for the pane's tree and the record both
  const members = pid ? snapshot(owner, pid, null, rows) : [];
  try { tmux(['kill-session', '-t', '=' + session]); } catch { /* already gone */ }   // '=': exact (kosmos#10819)
  endTree(owner, members);
  /* `except` only when the pane's tree was found and ended: otherwise the record must still end it. */
  const replacing = !!(opts && opts.replacing);
  if (folder) endLeftover(owner, folder, members.length ? { except: pid, rows, replacing } : rows ? { rows, replacing } : { replacing });
}

function setForTests(o) { if (o.killAfterMs) killAfterMs = o.killAfterMs; }
function resetForTests() { killAfterMs = KILL_AFTER_MS; }

module.exports = { homeSocket, tmuxBin, forgetTmuxBin, live, runTmux, deliveryUnknown, shq,
  endSession, recordPane, endLeftover, RECORD, TABLE_ARGS, PS_ENV, parseTable, sameStart, isPid, setForTests, resetForTests };
