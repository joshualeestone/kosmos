'use strict';

/**
 * #7693: says which caller held the board's thread.
 *
 * A blocking child process stops every request while it runs, and a native sample of a stalled board
 * shows the spawn but not the JavaScript that asked for it. So the board wraps the blocking calls of
 * node:child_process and writes one line to board.log for any that took longer than a second: the
 * time, the program's name and the caller's frames.
 *
 * It never logs arguments or output: those can hold message text. It changes no result: a throw is
 * rethrown as it came, and a failure in the watching itself is swallowed. Lines are capped per minute
 * so a stalled machine does not also fill the log.
 *
 * Install before the engine modules load: `const { execFileSync } = require(...)` copies the function
 * at require time, so a module loaded earlier keeps the unwrapped one.
 */

const path = require('node:path');

const NAMES = ['execFileSync', 'execSync', 'spawnSync'];
const SLOW_MS = 1000;
const MAX_PER_MINUTE = 20;
const MAX_FRAMES = 14;   // six stopped inside snapshot() on the live board, short of the timer that called it (#7693, 11-01)
let blocked = 0;   // every wrapped call's time, quick ones too: engine/loopheld.js says how much of a stall this explains
/* kosmos#9486: the same time BY CALLER, quick calls included, so a stall names who held it even when no single call
   crossed SLOW_MS (12-01: about 25 s of each stall Josh felt was calls under a second, which no line named). Keyed by
   the first CALLER_FRAMES frames past the readers below (the module that runs the command is never the answer: the
   question is who asked it). Drained by engine/loopheld.js each tick; at most MAX_CALLERS keys between drains. */
const READERS = /^(status|chat)\.js:/;   // slowspawn.js's own frames never reach here: framesOf drops them
const CALLER_FRAMES = 3;
const MAX_CALLERS = 50;
let byCaller = new Map();   // key -> { ms, calls }
function callerOf(frames) {
  const list = String(frames || '').split(' < ').filter(Boolean);
  let i = 0;
  while (i < list.length - 1 && READERS.test(list[i])) i += 1;
  return list.slice(i, i + CALLER_FRAMES).join(' < ') || '?';
}
function noteCaller(key, took) {
  const had = byCaller.get(key);
  if (had) { had.ms += took; had.calls += 1; return; }
  if (byCaller.size >= MAX_CALLERS) key = '(other callers)';
  const other = byCaller.get(key);
  if (other) { other.ms += took; other.calls += 1; } else byCaller.set(key, { ms: took, calls: 1 });
}
/* The callers since the last drain, most time first, and a fresh count. */
function drainCallers() {
  const out = [...byCaller.entries()].map(([key, v]) => ({ key, ms: v.ms, calls: v.calls })).sort((a, b) => b.ms - a.ms);
  byCaller = new Map();
  return out;
}

// The program's name only. A shell's first argument is a whole command line (execSync, or any call with the shell
// option), which can open with a secret or a quoted path, so none of it is logged.
function programOf(name, file, rest = []) {
  if (name === 'execSync' || rest.some((a) => a && typeof a === 'object' && !Array.isArray(a) && a.shell)) return '(shell)';
  return path.basename(String(file === undefined ? '' : file)) || '?';
}

// The caller's frames as file:line, without the wrapper's own and without home paths.
function framesOf(stack) {
  return String(stack).split('\n').slice(1)
    .filter((l) => !l.includes('slowspawn.js') && !l.includes('node:'))
    .map((l) => { const m = /([^/\\(\s]+:\d+):\d+\)?$/.exec(l.trim()); return m ? m[1] : null; })
    .filter(Boolean).slice(0, MAX_FRAMES).join(' < ');
}

// A stack deep enough to reach the caller: V8 keeps ten frames unless told otherwise, and the wrapper and node take some of them.
function deepStack() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = MAX_FRAMES + 10;
  try { return new Error().stack; } finally { Error.stackTraceLimit = limit; }
}

function install(cp, opts = {}) {
  const log = opts.log || ((line) => console.warn(line));
  const now = opts.now || Date.now;
  let windowAt = 0;
  let inWindow = 0;
  for (const name of NAMES) {
    const real = cp[name];
    if (typeof real !== 'function' || real.slowspawnWrapped) continue;
    const wrapped = function wrapped(...args) {
      const began = now();
      try {
        return real.apply(this, args);
      } finally {
        try {
          const took = now() - began;
          blocked += took;
          /* A stack on every call, quick ones too, so the tally can name them: a few microseconds against a child
             process's milliseconds, and outside `took`, so the tally leaves out its own cost. */
          const frames = framesOf(deepStack());
          noteCaller(callerOf(frames), took);
          if (took >= SLOW_MS) {
            const at = now();
            if (at - windowAt >= 60000) { windowAt = at; inWindow = 0; }
            if (inWindow++ < MAX_PER_MINUTE) log(`[slow-spawn] ${took} ms ${name} ${programOf(name, args[0], args.slice(1))} from ${frames}`);
          }
        } catch { /* watching never breaks the call it watches */ }
      }
    };
    wrapped.slowspawnWrapped = true;
    cp[name] = wrapped;
  }
}

module.exports = { install, programOf, framesOf, blockedMs: () => blocked, drainCallers, callerOf, SLOW_MS, MAX_PER_MINUTE, MAX_FRAMES, MAX_CALLERS };
