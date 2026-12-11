'use strict';
/*
 * kosmos#10812: a stopped agent's program that outlives its window.
 *
 * Closing a tmux session hangs up the window's terminal, and what the program does then is up to it. Gemini CLI 0.61.0
 * starts its own shutdown and does not finish it: both its processes (about half a gigabyte) stay, with no window, until
 * the computer restarts (measured 2026-12-11; Codex 0.169.0 was gone within two seconds). `sessionOps().end` asked only
 * whether the session was gone, and it was.
 *
 * So: the window's own processes are read BEFORE the close (`panesOf`, `membersOf`), and what is still there some
 * seconds AFTER it is ended (`endLeft`), TERM first and KILL for one that ignores TERM.
 *
 * WHICH PROCESSES, and why not the whole tree: only the window's own process group, which is the program and the helpers
 * it runs beside it. What an agent starts as a job of its own (a test run left going in the background, a server) has a
 * group of its own (measured on running agents: every one of Claude Code's shell commands does), may be meant to
 * outlive the agent, and is left alone as before. engine/tmuxsignin.js ends the whole tree at once, which is right for
 * a sign-in (nothing in it is meant to stay) and would be wrong here.
 *
 * NEVER BY NAME, and never on a pid alone: the window's process must be a child of the tmux server that named it (so a
 * number that is not a window's, a stand-in tmux's for one, names nobody), and the number and the start time read before
 * the close must both still match.
 */
const { sameStart, isPid } = require('./tmuxsignin');

/* A program that shuts down properly is given this long to do it (Claude Code runs its own end-of-session work then). */
const GRACE_MS = 10000;
const KILL_AFTER_MS = 10000;
const PS_ARGS = Object.freeze(['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'lstart=']);

const said = (r) => (r && r.ok !== false && !r.dryRun && typeof r.stdout === 'string' ? r.stdout : null);

/* Each window's process and the tmux server it belongs to, from a `list-panes -F PANE_FORMAT` answer. */
const PANE_FORMAT = '#{pane_pid} #{pid}';
function panesOf(answer) {
  const out = said(answer);
  return out === null ? [] : out.split('\n').map((l) => l.match(/^\s*(\d+) (\d+)\s*$/)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), server: Number(m[2]) })).filter((p) => isPid(p.pid) && isPid(p.server));
}
/* A `ps` answer (PS_ARGS) as pid -> { ppid, pgid, started }, or null when it could not be read. */
function tableOf(answer) {
  const out = said(answer);
  if (out === null) return null;
  const rows = new Map();
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S.*?)\s*$/);
    if (m) rows.set(Number(m[1]), { ppid: Number(m[2]), pgid: Number(m[3]), started: m[4] });
  }
  return rows.size ? rows : null;
}
/* Each window's own process group, with start times: [{ pane, pid, started }]. tmux starts a pane's process as the
   leader of its own group, so the group's number is the pane's pid; a pane where that is not so gives nothing. */
function membersOf(panes, rows) {
  const out = [];
  if (!rows) return out;
  for (const { pid: pane, server } of panes) {
    const root = rows.get(pane);
    if (!root || root.pgid !== pane || root.ppid !== server) continue;
    for (const [pid, row] of rows) if (row.pgid === pane && isPid(pid)) out.push({ pane, pid, started: row.started });
  }
  return out;
}
const stillThere = (members, rows) => members.filter((m) => { const r = rows.get(m.pid); return Boolean(r && sameStart(r.started, m.started)); });

/**
 * End what is left of `members` once the session is closed. Answers { ended, killed } (counts), or { why } when nothing
 * was signalled. Never throws.
 *
 * io: { ps, panes, kill, wait }: the `ps` answer, the `list-panes -a` answer, process.kill, a wait in ms.
 */
async function endLeft(members, io) {
  try {
    if (!members.length) return { why: 'nothing was read before the close' };
    await io.wait(GRACE_MS);
    const rows = tableOf(await io.ps());
    if (!rows) return { why: 'the processes could not be read' };
    let left = stillThere(members, rows);
    if (!left.length) return { ended: 0, killed: 0 };
    /* A window linked into another session (a person looking on, #8724) is closed there by nobody: its program still has
       a window and goes on. tmux answers 1 when its server has gone with the last session, and then no window is left. */
    const panes = await io.panes();
    if (!(panes && (said(panes) !== null || panes.code === 1))) return { why: 'the open windows could not be read' };
    const open = new Set(panesOf(panes).map((p) => p.pid));
    left = left.filter((m) => !open.has(m.pane));
    if (!left.length) return { why: 'its window is still open in another session' };
    const send = (list, sig) => { for (const m of list) { try { io.kill(m.pid, sig); } catch { /* gone since, or refused */ } } };
    send(left, 'SIGTERM');
    await io.wait(KILL_AFTER_MS);
    const after = tableOf(await io.ps());
    const stubborn = after ? stillThere(left, after) : [];
    send(stubborn, 'SIGKILL');
    return { ended: left.length, killed: stubborn.length };
  } catch (err) { return { why: String((err && err.message) || err) }; }
}

module.exports = { PS_ARGS, PANE_FORMAT, GRACE_MS, KILL_AFTER_MS, panesOf, tableOf, membersOf, endLeft };
