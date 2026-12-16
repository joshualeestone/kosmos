'use strict';
/**
 * kosmos#10482: on Windows, the board runs Kosmos.exe's every-launch registration (the Start menu shortcut, the
 * Settings > Apps entry, and the Path entry that lets a person's own terminal find `kosmos`) once at each start.
 *
 * WHY THE BOARD. An in-app update (the Update button and the automatic one) stops the board, swaps the folder and starts
 * the board again from its logon task; it never runs Kosmos.exe. A window the person had open keeps running across the
 * swap as the same process. So after an update the registration did not run until the person closed Kosmos and opened it
 * again, and a terminal could not find `kosmos` meanwhile (measured on the Windows box 2026-12-16, on #10482: the Path
 * entry stayed missing through a rollback and an in-app update; one plain launch of Kosmos.exe put it back). The
 * board's start is the one step every update reaches.
 *
 * WHY Kosmos.exe AND NOT NODE. The Path rules took several rounds to get right (read the value unexpanded, keep its
 * kind, never setx, the entry recorded in the Apps key, the length limit, the broadcast). The board asks the launcher
 * (`--refresh-registration`, tools/windows/KosmosLauncher.cs) rather than keeping a second copy of them, as
 * engine/win32runfolder.js does for `--check-run-folder`.
 *
 * 🛑 ONLY THE BOARD THAT OWNS THE INSTALL. A sandboxed or throwaway board (update.updateOwnerRefusal() is not null)
 * never runs it: it would point the person's real Start menu and Path at a test folder. Off Windows, and for a source
 * checkout (no bundle root), nothing is started either.
 *
 * Never fatal, never waited on: the board is serving meanwhile, and what the step said goes to board.log.
 */
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/* Kosmos.exe starts and answers in well under a second on the Windows box; the Apps entry's size walk reads the whole
   build. The bound is far above that, for a cold start under an antivirus scan. */
const RUN_TIMEOUT_MS = 30000;
const FLAG = '--refresh-registration';
/* Set in the Kosmos.exe the board runs. A SECOND safety only: knowsFlag (below) is what keeps a launcher that predates
   the flag from being run at all, and the new launcher's flag branch starts no board. If one ever were run with it, it
   would take the flag for an ordinary start and could start a board; a board started under this never runs the step
   again. Do not remove knowsFlag on the strength of this guard. */
const RUNNING_ENV = 'KOSMOS_REGISTRATION_RUNNING';

/**
 * Does this Kosmos.exe know the flag? Read from the file itself, before it is run: a launcher that predates it would
 * take it for an ordinary start, with a window or a box. A .NET program keeps its string literals as UTF-16, so the
 * flag's own spelling is in the file exactly when the program knows it.
 */
function knowsFlag(exe) {
  return new Promise((resolve) => {
    fs.readFile(exe, (err, buf) => resolve(!err && buf.indexOf(Buffer.from(FLAG, 'utf16le')) !== -1));
  });
}

function log(o, words) {
  try { (o.log || ((s) => process.stderr.write(s + '\n')))(words); } catch { /* a log line is never fatal */ }
}

/** Reads the launcher's one JSON line: { done, reason } or { done, shortcut, entry, path }, or null for any other shape. */
function readAnswer(stdout) {
  let a = null;
  try { a = JSON.parse(String(stdout || '').trim()); } catch { return null; }
  if (!a || typeof a !== 'object' || typeof a.done !== 'boolean') return null;
  const s = (v) => (typeof v === 'string' && v ? v : null);
  if (!a.done) return { done: false, reason: s(a.reason) || 'no reason given' };
  return { done: true, shortcut: s(a.shortcut), entry: s(a.entry), path: s(a.path) };
}

/**
 * Why a run failed, in words. execFile's own shapes: a time limit kills the child and calls back with killed true, a
 * signal and code null (so code alone would say nothing); a spawn failure carries a string code (ENOENT, EPERM); a
 * non-zero exit carries a number.
 */
function runFailure(err) {
  if (err && err.killed) return 'it did not finish within ' + Math.round(RUN_TIMEOUT_MS / 1000) + ' s and was stopped';
  if (err && typeof err.code === 'string' && err.code) return err.code;
  if (err && typeof err.code === 'number') return 'it exited with code ' + err.code;
  return 'it failed';
}

/** The board.log lines for one answer. */
function describe(root, a) {
  if (!a.done) return ['Kosmos did not refresh its Start menu entry, Apps entry and Path for ' + root + ': ' + a.reason + '.'];
  const lines = [];
  if (a.shortcut) lines.push('Kosmos could not update its Start menu shortcut: ' + a.shortcut);
  if (a.entry) lines.push('Kosmos could not update its entry in Settings > Apps: ' + a.entry);
  if (a.path) lines.push('Kosmos could not add its kosmos command to your Path: ' + a.path);
  if (!lines.length) lines.push('Kosmos refreshed its Start menu entry, Apps entry and Path for ' + root + '.');
  return lines;
}

/**
 * Runs the step once, at start. Resolves to { ran, answer } and never rejects. Seams: `platform`, `env`, `bundleRoot`
 * (a function), `ownerRefusal` (a function: null when this board owns the install), `exists`, `knowsFlag`, `run`
 * (execFile's shape), `log`.
 */
function atStart(opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    const done = (ran, answer) => resolve({ ran, answer: answer || null });
    /* 🛑 NEVER REJECTS: the board calls this and drops the promise (server.js, once it answers on its port), so a
       rejection would be unhandled and would end the board. Every step below is guarded, and this catches the rest. */
    try { begin(o, done); } catch (e) {
      log(o, 'Kosmos could not refresh its registration (' + ((e && e.message) || 'it failed') + ').');
      done(false);
    }
  });
}

/** atStart's body, run inside its guard. `done` may be called more than once; the first call wins. */
function begin(o, done) {
    if ((o.platform || process.platform) !== 'win32') { done(false); return; }
    const env = o.env || process.env;
    if (env[RUNNING_ENV] === '1') { log(o, 'Kosmos did not refresh its registration: this board was started by that step.'); done(false); return; }
    let refusal = null;
    try { refusal = (o.ownerRefusal || (() => require('./update').updateOwnerRefusal()))(); } catch (e) {
      /* Logged, unlike the ordinary skips: a broken owner check would otherwise turn the step off at every start unseen. */
      log(o, 'Kosmos did not refresh its registration: it could not tell whether this board owns its install (' + ((e && e.message) || 'an error') + ').');
      done(false);
      return;
    }
    if (refusal) { done(false); return; }   // a sandboxed or throwaway board: the person's real registration is not its to touch
    let root = null;
    try { root = (o.bundleRoot || (() => require('./win32board').bundleRoot()))(); } catch { root = null; }
    if (!root) { done(false); return; }   // a source checkout, or the updater's own work folder
    const exe = path.win32.join(root, 'Kosmos.exe');
    const exists = o.exists || ((p) => fs.existsSync(p));
    let there = false;
    try { there = exists(exe); } catch { there = false; }
    if (!there) { log(o, 'Kosmos could not refresh its registration: there is no Kosmos.exe in ' + root + '.'); done(false); return; }
    const knows = o.knowsFlag || knowsFlag;
    const run = o.run || ((file, args, opt, cb) => cp.execFile(file, args, opt, cb));
    /* Called inside .then, so even a knowsFlag that throws synchronously lands in the rejection handler below rather
       than rejecting this promise: the board drops it, and an unhandled rejection would end the board. */
    Promise.resolve().then(() => knows(exe)).then((yes) => {
      if (!yes) { log(o, 'Kosmos did not refresh its registration: its Kosmos.exe is older than that step.'); done(false); return; }
      try {
        run(exe, [FLAG], { encoding: 'utf8', timeout: RUN_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024, env: { ...env, [RUNNING_ENV]: '1' } }, (err, stdout) => {
          if (err) { log(o, 'Kosmos could not refresh its registration (' + runFailure(err) + ').'); done(true); return; }
          const a = readAnswer(stdout);
          if (!a) { log(o, 'Kosmos could not read the answer from its registration step.'); done(true); return; }
          for (const line of describe(root, a)) log(o, line);
          done(true, a);
        });
      } catch (e) {
        log(o, 'Kosmos could not refresh its registration (' + ((e && e.message) || 'it failed') + ').');
        done(false);
      }
    }, () => { log(o, 'Kosmos could not read ' + exe + ', so it did not refresh its registration.'); done(false); });
}

module.exports = { atStart, readAnswer, describe, runFailure, knowsFlag, RUN_TIMEOUT_MS, FLAG, RUNNING_ENV };
