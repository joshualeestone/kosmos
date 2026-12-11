'use strict';
/*
 * kosmos#10812: a stopped agent's program that outlives its window.
 *
 * Closing a tmux session hangs up the window's terminal, and what the program does then is up to it. Gemini CLI 0.61.0
 * starts its own shutdown and does not finish it: both its processes (about half a gigabyte) stay, with no window, until
 * the computer restarts (measured 2026-12-11: 12 of 12 once it had been open a few seconds). `sessionOps().end` asked
 * only whether the session was gone, and it was.
 *
 * So: the window's own processes are read BEFORE the close (`panesOf`, `membersOf`), and what is still there some
 * seconds AFTER it is ended (`endLeft`), TERM first and KILL for one that ignores TERM.
 *
 * WHICH PROCESSES, and why not the whole tree: only the window's own process group, which is the program and the helpers
 * it runs beside it. A job an agent started to outlive it (a test run left going in the background, a server) has a group
 * of its own where the provider gives its shell commands one, and is left alone as before. engine/tmuxsignin.js ends the
 * whole tree at once, which is right for a sign-in (nothing in it is meant to stay) and would be wrong here.
 * MEASURED: Claude Code's shell commands and Gemini CLI's have a group of their own. Not measured: the other providers'.
 * A process in the group that had already let go of the program before the close (its parent is process 1) is not one of
 * its helpers either, and is left alone: a job a hook detached, or a service several agents share.
 *
 * NEVER BY NAME, and never on a pid alone: the window's process must be a child of the tmux server that named it (so a
 * number that is not a window's, a stand-in tmux's for one, names nobody), no window may still hold it, and the number
 * and the start time read before the close must both still match.
 */
const { sameStart, isPid, parseTable, TABLE_ARGS } = require('./tmuxsignin');

/* A program that shuts down properly is given this long to do it (Claude Code runs its own end-of-session work then). */
const GRACE_MS = 10000;
const KILL_AFTER_MS = 10000;

const said = (r) => (r && r.ok !== false && !r.dryRun && typeof r.stdout === 'string' ? r.stdout : null);

/* Each window's process and the tmux server it belongs to, from a `list-panes -F PANE_FORMAT` answer. */
const PANE_FORMAT = '#{pane_pid} #{pid} #{session_name}';
/* `session`: only that session's windows. Asked for by name AND checked by name: measured on tmux 3.6a, list-panes takes
   `=name` for a window's name or the start of a session's, unlike kill-session, and so can answer with another agent's. */
function panesOf(answer, session) {
  const out = said(answer);
  return out === null ? [] : out.split('\n').map((l) => l.match(/^\s*(\d+) (\d+) (.*?)\s*$/)).filter(Boolean)
    .filter((m) => session === undefined || m[3] === session)
    .map((m) => ({ pid: Number(m[1]), server: Number(m[2]) })).filter((p) => isPid(p.pid) && isPid(p.server));
}
/* A `ps` answer (TABLE_ARGS) as pid -> { ppid, pgid, started }, or null when it could not be read. */
function tableOf(answer) {
  const out = said(answer);
  const rows = out === null ? null : parseTable(out);
  return rows && rows.size ? rows : null;
}
/* Each window's own process group, with start times: [{ pane, pid, started, server }], where `server` is its tmux server
   as { pid, started }. tmux starts a window's process as the leader of its own group, so the group's number is that
   process's pid; a window where that is not so gives nothing. */
function membersOf(panes, rows) {
  const out = [];
  if (!rows) return out;
  for (const { pid: pane, server } of panes) {
    const root = rows.get(pane);
    if (!root || root.pgid !== pane || root.ppid !== server || !rows.has(server)) continue;
    if ((rows.get(process.pid) || {}).pgid === pane) continue;   // a board started by hand in that very window
    const from = { pid: server, started: rows.get(server).started };
    for (const [pid, row] of rows) if (row.pgid === pane && isPid(pid) && row.ppid !== 1) out.push({ pane, pid, started: row.started, server: from });
  }
  return out;
}
const same = (rows, p) => { const r = rows.get(p.pid); return Boolean(r && sameStart(r.started, p.started)); };

/**
 * End what is left of `members` once their session is closed. Answers { ended, killed } (how many were told to end, and
 * how many of those had to be forced), with `unsure` when it could not be seen whether they did; or { why } when nothing
 * was signalled. Never throws.
 *
 * io: { ps, panes, kill, wait }: the `ps` answer, the `list-panes -a` answer, process.kill, a wait in ms.
 */
async function endLeft(members, io) {
  try {
    if (!members.length) return { why: 'nothing was read before the close' };
    await io.wait(GRACE_MS);
    /* The windows first, the processes last: what is signalled is judged on the newest read of it. */
    const panes = await io.panes();
    const rows = tableOf(await io.ps());
    if (!rows) return { why: 'the processes could not be read' };
    let left = members.filter((m) => same(rows, m));
    if (!left.length) return { ended: 0, killed: 0 };
    /* A window a person also has open in another session (#8724) is not closed there: its program goes on. tmux answers 1
       when its server has gone, with the last session, and then no window is left; but it also answers 1 when its server
       cannot be reached, so that counts only when the server is seen to be gone. */
    if (said(panes) === null && !(panes && panes.code === 1 && !left.some((m) => same(rows, m.server)))) return { why: 'the open windows could not be read' };
    const open = new Set(panesOf(panes).map((p) => p.pid));
    left = left.filter((m) => !open.has(m.pane));
    if (!left.length) return { why: 'its window is still open' };
    const send = (list, sig) => { for (const m of list) { try { io.kill(m.pid, sig); } catch { /* gone since, or refused */ } } };
    send(left, 'SIGTERM');
    await io.wait(KILL_AFTER_MS);
    const after = tableOf(await io.ps());
    if (!after) return { ended: left.length, killed: 0, unsure: true };
    const stubborn = left.filter((m) => same(after, m));
    send(stubborn, 'SIGKILL');
    return { ended: left.length, killed: stubborn.length };
  } catch (err) { return { why: String((err && err.message) || err) }; }
}

module.exports = { TABLE_ARGS, PANE_FORMAT, GRACE_MS, KILL_AFTER_MS, panesOf, tableOf, membersOf, endLeft };
