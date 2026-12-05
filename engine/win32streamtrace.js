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

/* Only a word made of these, up to 40 long, is kept from the stream (a type, subtype or stop reason); anything else is
   '?', so "never words" holds by construction, whatever a runner puts there. */
const WORD = /^[A-Za-z0-9_.-]{1,40}$/;
function word(v) { return typeof v === 'string' && WORD.test(v) ? v : '?'; }
const IDS_MAX = 10000;   // tool-call ordinals kept per tracer; past it the map starts over (ordinals keep counting)

/**
 * The shape of one stream event, with nothing anyone wrote in it. `ordinal(id)`, when given, turns a tool call's id into
 * a small number (the same id, the same number), so a call and its result pair up in the trace without the id itself.
 */
function shapeOf(e, ordinal) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { type: e === null ? 'null' : typeof e };
  const s = { type: typeof e.type === 'string' ? word(e.type) : typeof e.type };
  if (typeof e.subtype === 'string') s.subtype = word(e.subtype);
  if (e.parent_tool_use_id) s.parent = true;
  const m = e.message && typeof e.message === 'object' ? e.message : null;
  if (m && typeof m.stop_reason === 'string') s.stop = word(m.stop_reason);
  if (m && Array.isArray(m.content)) {
    s.blocks = m.content.slice(0, 50).map((c) => {
      const t = c && typeof c.type === 'string' ? word(c.type) : '?';
      if (typeof ordinal !== 'function' || !c) return t;
      if (t === 'tool_use' && typeof c.id === 'string') return t + '#' + ordinal(c.id);
      if (t === 'tool_result' && typeof c.tool_use_id === 'string') return t + '>' + ordinal(c.tool_use_id);
      return t;
    });
  } else if (m && typeof m.content === 'string') s.blocks = ['string'];
  if (typeof e.is_error === 'boolean') s.is_error = e.is_error;
  /* The flags the publisher reads to tell a refused or failed turn: only whether each is there. */
  if (e.is_api_error_message === true || e.isApiErrorMessage === true || (m && (m.is_api_error_message === true || m.isApiErrorMessage === true))) s.apiErrMsg = true;
  if (e.error === 'authentication_failed') s.authFailed = true;
  if (e.api_error) s.apiError = true;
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
  let size = 0;        // the trace file's size, read at each flag check and then kept here (no stat per call)
  let full = false;    // once the cap is reached: no more lines until the file is deleted or cut
  let fullAt = 0;      // the file's size when it filled
  const ids = new Map();
  let nextId = 0;
  function ordinal(id) {
    if (!ids.has(id)) { if (ids.size >= IDS_MAX) ids.clear(); nextId += 1; ids.set(id, nextId); }
    return ids.get(id);
  }
  function fileOf() { return path.join(dir(), key + '.jsonl'); }
  function enabled() {
    const t = now();
    if (t - checkedAt >= FLAG_CHECK_MS) {
      checkedAt = t;
      try { on = fs.existsSync(path.join(dir(), key + '.on')); } catch { on = false; }
      if (on) {
        let now_ = 0;
        try { now_ = fs.statSync(fileOf()).size; } catch { now_ = 0; }
        /* A full file starts a new allowance only when it was deleted or cut; one already at the cap (a restart) stays full. */
        if (full && now_ < fullAt) full = false;
        if (!full && now_ >= maxBytes) { full = true; fullAt = now_; }
        size = now_;
      }
    }
    return on;
  }
  function record(call, extra) {
    try {
      if (!enabled() || full) return;
      const line = JSON.stringify({ t: new Date(now()).toISOString(), call, ...(typeof extra === 'function' ? extra() : extra || {}) }) + '\n';
      const marker = JSON.stringify({ t: new Date(now()).toISOString(), call: 'trace-full' }) + '\n';
      const bytes = Buffer.byteLength(line);
      /* Room is always kept for the one marker, so the file never passes the cap. */
      if (size + bytes + Buffer.byteLength(marker) > maxBytes) {
        fs.appendFileSync(fileOf(), marker);
        size += Buffer.byteLength(marker);
        full = true; fullAt = size;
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
      if (k === 'event') record('event', () => shapeOf(args[0], ordinal));   // shaped only when it is written
      /* The publisher branches on whether a session id came, and on keepEarlier: kept as booleans, never the id. */
      else if (k === 'started') record('started', { pid: Number.isInteger(args[0]) ? args[0] : null, sid: typeof args[1] === 'string' && args[1] !== '' });
      else if (k === 'restarting') record('restarting', { keepEarlier: !!(args[0] && args[0].keepEarlier) });
      else record(k);
      return fn.apply(publisher, args);
    };
  }
  return wrapped;
}

module.exports = { traced, shapeOf, traceDir, FLAG_CHECK_MS, MAX_BYTES };
