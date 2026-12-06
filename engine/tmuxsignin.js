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

function ps(owner, args) {
  if (!live(owner, '/bin/ps', args)) throw new Error('live execution is off');
  return execFileSync('/bin/ps', args, { encoding: 'utf8', timeout: TMUX_CALL_MS, stdio: ['ignore', 'pipe', 'pipe'] });
}
/* The start time ps prints for a pid, or null when it is not running (or ps could not say). */
function startedAt(owner, pid) {
  try { return ps(owner, ['-o', 'lstart=', '-p', String(pid)]).trim() || null; } catch { return null; }
}
function isPid(pid) { return Number.isInteger(pid) && pid > 1 && pid !== process.pid; }
/* pid and every process under it, read in one listing BEFORE any signal: once a parent dies its children
   belong to launchd and no longer look like its children. */
function treeOf(owner, pid) {
  let rows;
  try { rows = ps(owner, ['-A', '-o', 'pid=,ppid=']); } catch { return [pid]; }
  const kids = new Map();
  for (const line of rows.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)$/);
    if (!m) continue;
    const parent = Number(m[2]);
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(Number(m[1]));
  }
  const out = [];
  const queue = [pid];
  while (queue.length) {
    const p = queue.shift();
    if (out.includes(p) || !isPid(p)) continue;
    out.push(p);
    for (const k of kids.get(p) || []) queue.push(k);
  }
  return out;
}
function signal(owner, pid, sig) {
  if (!isPid(pid)) return;
  if (!live(owner, '/bin/kill', ['-' + sig, String(pid)])) return;
  try { process.kill(pid, sig); } catch { /* already gone */ }
}
/* The tree and each member's start time, read while the tree is still whole. */
function snapshot(owner, pid, knownStart) {
  if (!isPid(pid)) return [];
  return treeOf(owner, pid).map((p) => ({ pid: p, started: p === pid && knownStart ? knownStart : startedAt(owner, p) }))
    .filter((m) => m.started);
}
/* TERM to the whole tree now; KILL later to any of it still running with the same start time. */
function endTree(owner, members) {
  if (!members.length) return;
  for (const m of members) signal(owner, m.pid, 'SIGTERM');
  const t = setTimeout(() => {
    for (const m of members) if (startedAt(owner, m.pid) === m.started) signal(owner, m.pid, 'SIGKILL');
  }, killAfterMs);
  if (t.unref) t.unref();
}
/* The pane's process (the program, or the shell that runs it), through the sign-in's own tmux call, so a
   test that stands tmux in never reaches a real process: anything but a pid there means none. */
function panePid(tmux, session) {
  let out;
  try { out = tmux(['list-panes', '-t', session, '-F', '#{pane_pid}']); } catch { return null; }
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

/** After new-session: keep the pane's pid and start time in the sign-in's folder. */
function recordPane(owner, tmux, session, folder) {
  const pid = panePid(tmux, session);
  if (!pid) return;
  const started = startedAt(owner, pid);
  if (!started) return;
  try { fs.writeFileSync(recordFile(folder), JSON.stringify({ pid, started }) + '\n', { mode: 0o600 }); } catch { /* the session still ends; only a restart cannot find it */ }
}
/** The recorded program, if it is still the same one (same pid AND start time), is ended; the record goes. */
function endLeftover(owner, folder, except) {
  const r = readRecord(folder);
  forgetRecord(folder);
  if (!r || r.pid === except) return;
  if (startedAt(owner, r.pid) === r.started) endTree(owner, snapshot(owner, r.pid, r.started));
}
/** Ends a sign-in's session AND what ran in it: the pane's process tree, then anything the record still names. */
function endSession(owner, tmux, session, folder) {
  const pid = panePid(tmux, session);
  /* Read BEFORE the session is killed: its death ends a shell in the pane at once, and the program under that shell
     then belongs to launchd and is no longer found under it (measured: Muse's sh -c ... muse login). */
  const members = pid ? snapshot(owner, pid) : [];
  try { tmux(['kill-session', '-t', session]); } catch { /* already gone */ }
  endTree(owner, members);
  if (folder) endLeftover(owner, folder, pid);
}

function setForTests(o) { if (o.killAfterMs) killAfterMs = o.killAfterMs; }
function resetForTests() { killAfterMs = KILL_AFTER_MS; }

module.exports = { homeSocket, tmuxBin, forgetTmuxBin, live, runTmux, deliveryUnknown, shq,
  endSession, recordPane, endLeftover, RECORD, setForTests, resetForTests };
