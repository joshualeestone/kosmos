'use strict';
/* kosmos#9977 slice 3: an agent whose Claude Code has been updated on disk but is still running the old version until it
   restarts. Claude Code's native installer keeps each version at .../claude/versions/<x.y.z> and points the launcher
   (~/.local/bin/claude, or wherever the process was started from) at the newest. A running agent keeps the binary it
   started with, so the update waits for its next restart, and the only place that said so was its own pane.

   Read per process, on macOS only: the program the process was started as (`ps -o comm=`, a full path to the launcher
   there; Linux's procps prints a 15-character name, so status.js does not call this off macOS),
   resolved through its links, against the binary it actually runs (`lsof -d txt`, the mapped executable). Both must be
   native-installer versions. Anything else (an npm install, a shell, a process gone between the reads) says nothing:
   no notice is ever a guess. ps and lsof are called by their macOS paths, so a board started with a short PATH
   still reads them. */

const fs = require('node:fs');

const VERSION_PATH = /\/claude\/versions\/(\d+(?:\.\d+){1,3})$/;
function versionFromPath(p) {
  const m = typeof p === 'string' ? p.trim().match(VERSION_PATH) : null;
  return m ? m[1] : null;
}

/* -1, 0 or 1; numeric part by part, so 2.1.99 < 2.1.337. */
function compareVersions(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/* The running binary from `lsof -p <pid> -a -d txt -Fn` output: the first mapped file that is a version. */
function runningFromLsof(out) {
  for (const line of String(out || '').split('\n')) {
    if (line.startsWith('n')) { const v = versionFromPath(line.slice(1)); if (v) return v; }
  }
  return null;
}

/* { running, installed } when the process runs an older version than its launcher now points at, else null. */
function pendingUpdate(running, installed) {
  if (!running || !installed) return null;
  return compareVersions(running, installed) < 0 ? { running, installed } : null;
}

/* Reads one process. `run(cmd, args)` resolves to { ran, status, out } (status.js's shDetailAsync); `realpath` is
   fs.realpathSync, injectable for tests. Resolves to pendingUpdate's answer with the launcher's path; null when the process was read and has
   nothing waiting (or is not a native-installer Claude); undefined when ps or lsof could not be read, so the caller
   can ask again sooner. */
async function readProcess(pid, run, realpath = fs.realpathSync) {
  if (!/^\d+$/.test(String(pid))) return null;
  const ok = (d) => d && d.ran && d.status === 0;
  const comm = await run('/bin/ps', ['-o', 'comm=', '-p', String(pid)]);
  if (!ok(comm)) return undefined;
  const launcher = String(comm.out).trim();
  if (!launcher.startsWith('/')) return null;   // a bare name cannot be resolved to the file it was started from
  let installed;
  try { installed = versionFromPath(realpath(launcher)); } catch { return undefined; }
  if (!installed) return null;
  const txt = await run('/usr/sbin/lsof', ['-p', String(pid), '-a', '-d', 'txt', '-Fn']);
  if (!ok(txt)) return undefined;
  const pu = pendingUpdate(runningFromLsof(txt.out), installed);
  return pu ? { ...pu, launcher } : null;   // the launcher, so the installed version can be read again before it is shown
}

/* The update a reading names, with the installed version read again now (one realpath, no process): a launcher moved
   on to a newer version names that one, and one moved back to the running version (a rollback) names nothing. */
function currentUpdate(got, realpath = fs.realpathSync) {
  if (!got || !got.launcher) return got || null;
  let now;
  try { now = versionFromPath(realpath(got.launcher)); } catch { return null; }
  const pu = pendingUpdate(got.running, now);
  return pu ? { ...got, installed: pu.installed } : null;
}

/* Process start times from `ps -o pid=,lstart= -p <pids>`: Map pid -> start, spaces folded. A pid ps did not list is
   absent (it has exited). The start time is what tells a pid's process from a later one given the same number. */
function parseStarts(out) {
  const m = new Map();
  for (const line of String(out || '').split('\n')) {
    const x = line.trim().match(/^(\d+)\s+(\S.*)$/);
    if (x) m.set(x[1], x[2].trim().replace(/\s+/g, ' '));
  }
  return m;
}

/* Group per-agent readings into the status notice: [{ running, installed, agents: [pane names] }], oldest first. */
function groupUpdates(readings) {
  const by = new Map();
  for (const [name, u] of readings) {
    if (!u) continue;
    const k = u.running + '>' + u.installed;
    if (!by.has(k)) by.set(k, { running: u.running, installed: u.installed, agents: [] });
    by.get(k).agents.push(name);
  }
  const out = [...by.values()];
  for (const g of out) g.agents.sort();
  out.sort((a, b) => compareVersions(a.running, b.running) || compareVersions(a.installed, b.installed));
  return out;
}

module.exports = { currentUpdate, parseStarts, versionFromPath, compareVersions, runningFromLsof, pendingUpdate, readProcess, groupUpdates };
