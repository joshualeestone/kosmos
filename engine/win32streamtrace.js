'use strict';
/*
 * kosmos#10083: an opt-in record of what a Windows agent's stream publisher was told, so a false
 * "Messages stuck" can be replayed exactly. The Claude Code transcript is not what the reader reads,
 * and on Windows nothing else keeps the stdout stream.
 *
 * Off unless the file `<data root>/win32-trace/<key>.on` exists, where <key> is the agent's name as
 * store.safeKey gives it (the same key as its win32-state file); nothing creates the folder, so make it
 * too. The flag is looked at no more than every FLAG_CHECK_MS, so it can be turned on and off while the
 * agent runs, with no restart. While on, every call into the publisher is appended to `<key>.jsonl`
 * beside it: the time, which call, and for a stream event only its shape (type, subtype, whether it is
 * a subagent's, the stop reason, the kinds of its content blocks, is_error). Never a message's words, a
 * tool's input or output, or an id: nothing a person wrote or an agent read ever reaches the file.
 *
 * The per-turn runners (codex, Gemini, Grok: win32codexsup) feed the same publisher some `result`
 * events of their own making, so on those agents a `result` line is not always one the runner streamed.
 *
 * The file stops growing at MAX_BYTES (one last line says so); delete it, or the flag, to start over.
 * Nothing here can stop the publisher: every trace failure is swallowed, and the call goes through.
 * With the flag off, a call costs one clock read (and a file check every FLAG_CHECK_MS) and nothing else.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FLAG_CHECK_MS = 10 * 1000;
const MAX_BYTES = 20 * 1024 * 1024;

function traceDir() { return path.join(store.ROOT, 'win32-trace'); }

/** The shape of one stream event, with nothing anyone wrote in it. */
function shapeOf(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { type: e === null ? 'null' : typeof e };
  const s = { type: typeof e.type === 'string' ? e.type.slice(0, 40) : typeof e.type };
  if (typeof e.subtype === 'string') s.subtype = e.subtype.slice(0, 40);
  if (e.parent_tool_use_id) s.parent = true;
  const m = e.message && typeof e.message === 'object' ? e.message : null;
  if (m && typeof m.stop_reason === 'string') s.stop = m.stop_reason.slice(0, 40);
  if (m && Array.isArray(m.content)) s.blocks = m.content.map((c) => (c && typeof c.type === 'string' ? c.type.slice(0, 30) : '?')).slice(0, 50);
  else if (m && typeof m.content === 'string') s.blocks = ['string'];
  if (typeof e.is_error === 'boolean') s.is_error = e.is_error;
  return s;
}

/**
 * A publisher whose every call is made unchanged, and recorded first while the agent's flag is on.
 * opts: { now(), dir(), maxBytes } for tests.
 */
function traced(name, publisher, opts) {
  const o = opts || {};
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const dir = typeof o.dir === 'function' ? o.dir : traceDir;
  const maxBytes = Number.isFinite(o.maxBytes) && o.maxBytes > 0 ? o.maxBytes : MAX_BYTES;
  let key;
  try { key = store.safeKey(name); } catch { return publisher; }
  let checkedAt = -Infinity;
  let on = false;
  let size = null;   // the trace file's size, read once at each flag check and then kept here (no stat per call)
  function fileOf() { return path.join(dir(), key + '.jsonl'); }
  function enabled() {
    const t = now();
    if (t - checkedAt >= FLAG_CHECK_MS) {
      checkedAt = t;
      try { on = fs.existsSync(path.join(dir(), key + '.on')); } catch { on = false; }
      /* Re-read at each check, so a file deleted (or cut) while the flag stays on starts a new allowance. */
      if (on) { try { size = fs.statSync(fileOf()).size; } catch { size = 0; } }
    }
    return on;
  }
  function record(call, extra) {
    try {
      if (!enabled() || size === null || size >= maxBytes) return;
      const line = JSON.stringify({ t: new Date(now()).toISOString(), call, ...(typeof extra === 'function' ? extra() : extra || {}) }) + '\n';
      const bytes = Buffer.byteLength(line);
      if (size + bytes > maxBytes) {
        size = maxBytes;   // full: this line is the last until the next check finds room
        fs.appendFileSync(fileOf(), JSON.stringify({ t: new Date(now()).toISOString(), call: 'trace-full' }) + '\n');
        return;
      }
      fs.appendFileSync(fileOf(), line);
      size += bytes;
    } catch { /* a trace that cannot be written changes nothing else */ }
  }
  const wrapped = Object.create(null);
  for (const k of Object.keys(publisher)) {
    const fn = publisher[k];
    if (typeof fn !== 'function') { wrapped[k] = fn; continue; }
    wrapped[k] = function tracedCall(...args) {
      if (k === 'event') record('event', () => shapeOf(args[0]));   // shaped only when it is written
      else if (k === 'started') record('started', { pid: Number.isInteger(args[0]) ? args[0] : null });
      else record(k);
      return fn.apply(publisher, args);
    };
  }
  return wrapped;
}

module.exports = { traced, shapeOf, traceDir, FLAG_CHECK_MS, MAX_BYTES };
