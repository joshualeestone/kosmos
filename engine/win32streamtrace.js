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
 * beside it: the time, which call, which supervisor made it (`sup`, a number per supervisor process), and for a stream
 * event only its shape (see shapeOf, and "What a record holds" in .claude/plans/trace-10083.md). Never a message's words, a
 * tool's input or output, or a session, message or tool id (a tool call is a small number instead; the process id is
 * kept): nothing a person wrote or an agent read ever reaches the file. While on, the tool-call numbers are held in
 * memory for the life of the process: fine for a capture of hours or days, not to leave on for weeks.
 *
 * The per-turn runners (codex, Gemini, Grok: win32codexsup) feed the same publisher some `result`
 * events of their own making, so on those agents a `result` line is not always one the runner streamed.
 *
 * The file stops growing at MAX_BYTES (one last line says so). Delete the file to start over; deleting the flag only
 * stops the record (a full file stays full until it is deleted or cut).
 * Nothing here can stop the publisher: every trace failure is swallowed, and the call goes through.
 * With the flag off, a call costs one clock read (and a file check every FLAG_CHECK_MS) and nothing else. With it on,
 * each call is one synchronous append on the supervisor's own thread: fine for a capture of hours, not to leave on. A
 * line's time is read just before its append and the publisher reads its own clock just after, so on a slow disk they
 * differ by one append: far inside the publisher's shortest window (QUEUE_TAKE_MS, 2 s).
 *
 * Replaying: exact only up to a `trace-gap` line (a line a failed append lost). One publisher per `sup`, the tag
 * holding the process id, its start time and a count (a new supervisor process starts a fresh publisher, nothing carried; a child
 * restart inside one supervisor keeps its publisher), from a `started` line. A `trace-on` line marks where a record
 * begins and says why (`process`, `flag` turned on, or `file` deleted or cut: lines made in the moments before the
 * next check notices a deletion can sit above that line); one begun mid-process has calls
 * already open that it never saw. What the publisher decided is not here: the agent's task log has each
 * `message-unstarted` line, to check a replay against.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
let supSeq = 0;   // with the process id, tells this supervisor's tracers from another's in one file
const PROC_START = Math.round(Date.now() - process.uptime() * 1000).toString(36);

const FLAG_CHECK_MS = 10 * 1000;
const MAX_BYTES = 20 * 1024 * 1024;

function traceDir() { return path.join(store.ROOT, 'win32-trace'); }

/* Only a word made of these, up to 40 long, is kept from the stream (a type, subtype or stop reason); anything else is
   '?', so "never words" holds by construction, whatever a runner puts there. */
const WORD = /^[A-Za-z0-9_.-]{1,40}$/;
function word(v) { return typeof v === 'string' && WORD.test(v) ? v : '?'; }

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
    /* Every block (no cut), so each tool result in a replay closes its call. A tool_use keeps whether it had a name
       (the publisher's step is null without one), never the name. */
    s.blocks = m.content.map((c) => {
      const t = c && typeof c.type === 'string' ? word(c.type) : '?';
      if (!c) return t;
      if (t === 'tool_use') return t + (typeof ordinal === 'function' && typeof c.id === 'string' ? '#' + ordinal(c.id) : '') + (typeof c.name === 'string' && c.name ? '' : ':unnamed');
      if (t === 'tool_result' && typeof ordinal === 'function' && typeof c.tool_use_id === 'string') return t + '>' + ordinal(c.tool_use_id);
      return t;
    });
  } else if (m && typeof m.content === 'string') s.blocks = ['string'];
  if (typeof e.is_error === 'boolean') s.is_error = e.is_error;
  /* The flags the publisher reads to tell a refused or failed turn: only whether each is there. */
  if (e.is_api_error_message === true || e.isApiErrorMessage === true || (m && (m.is_api_error_message === true || m.isApiErrorMessage === true))) s.apiErrMsg = true;
  if (e.error === 'authentication_failed') s.authFailed = true;
  if (e.api_error) s.apiError = true;
  /* The sign-in reading (signInAfterEvent): the status numbers, and whether the result's or api_error's text reads as a
     sign-in error, worked out here as a yes or no; the text itself is never kept. */
  if (e.type === 'result') {
    if (Number.isInteger(e.api_error_status)) s.apiErrorStatus = e.api_error_status;
    if (e.api_error && typeof e.api_error === 'object' && (e.api_error.status === 401 || e.api_error.statusCode === 401)) s.status401 = true;
    if (e.is_error === true) {
      try {
        const { isStreamSignInError } = require('./claudesignintext');
        let apiText = '';
        try { apiText = e.api_error && typeof e.api_error === 'object' ? JSON.stringify(e.api_error) : (typeof e.api_error === 'string' ? e.api_error : ''); } catch { apiText = ''; }
        if (isStreamSignInError(typeof e.result === 'string' ? e.result : '') || isStreamSignInError(apiText)) s.signInText = true;
      } catch { /* not knowable: left out */ }
    }
  }
  /* The usage-limit reading (limitAfterEvent): its status, the overage signs, the reset time and the limit's kind. */
  if (e.type === 'rate_limit_event' && e.rate_limit_info && typeof e.rate_limit_info === 'object') {
    const i = e.rate_limit_info;
    const r = {};
    if (typeof i.status === 'string') r.status = word(i.status);
    if (i.isUsingOverage === true) r.isUsingOverage = true;
    if (i.overageInUse === true) r.overageInUse = true;
    if (typeof i.overageStatus === 'string') r.overageStatus = word(i.overageStatus);
    if (typeof i.resetsAt === 'number' && Number.isFinite(i.resetsAt)) r.resetsAt = i.resetsAt;
    else if (i.resetsAt !== undefined && i.resetsAt !== null) r.resetsAt = '?';   // the publisher reads only a number, so text counts as none, as live
    if (typeof i.rateLimitType === 'string') r.rateLimitType = word(i.rateLimitType);
    s.limit = r;
  }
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
  /* Tool-call ordinals for this process: cleared at each start (a new process has no calls open), never by count. */
  const ids = new Map();
  let nextId = 0;
  function ordinal(id) {
    if (!ids.has(id)) { nextId += 1; ids.set(id, nextId); }
    return ids.get(id);
  }
  let lastKey = null;   // the session id last started or rekeyed with, kept here only to say whether a rekey changed it
  let wasOn = false;
  let calls = 0;        // every call into this wrapper, flag on or off: only a record begun before any is `process`
  let shrunk = false;   // the file was deleted or cut while the flag stayed on
  supSeq += 1;
  /* Windows reuses process ids, so the tag also carries when this process started: two supervisors in turn over a
     capture of days never share one. */
  const sup = process.pid + '.' + PROC_START + '.' + supSeq;
  let dropped = 0;      // lines a failed append lost: said by a trace-gap line before the next one that is written
  /* The 10 s check runs on a clock that never steps back (a wall-clock correction must not hide a flag change); line
     times are wall-clock. A test's `now` drives both. */
  const mono = typeof o.now === 'function' ? o.now : () => performance.now();
  function fileOf() { return path.join(dir(), key + '.jsonl'); }
  function enabled() {
    const m = mono();
    if (m - checkedAt >= FLAG_CHECK_MS) {
      checkedAt = m;
      const t = now();
      const wasOnBefore = on;
      try { on = fs.existsSync(path.join(dir(), key + '.on')); } catch { on = false; }
      if (on) {
        let now_ = 0;
        try { now_ = fs.statSync(fileOf()).size; } catch { now_ = 0; }
        /* A full file starts a new allowance only when it was deleted or cut. One a previous process filled (it ends with
           the marker, usually a little under the cap) is full for this one too. */
        /* A full file that was deleted or cut since it filled is a new file: never judged by its last line (it may hold
           only a marker written before this check noticed the deletion). */
        const cleared = full && now_ < fullAt;
        if (cleared) full = false;
        if (!full && !cleared && now_ > 0 && (now_ >= maxBytes || endsFull())) { full = true; fullAt = now_; }
        if (wasOnBefore && now_ < size) { wasOn = false; shrunk = true; }   // deleted or cut while on: a new record begins
        size = now_;
        /* Turned on (or this supervisor started with it on): said once, so a replay knows where the record begins. Only a
           `process` record (begun before this supervisor made any call) replays exactly; `flag` and `file` records begin
           with the publisher already holding state from calls they never saw. Through the same room check as any line. */
        if (!wasOn && !full) {
          wasOn = true;
          write({ t: new Date(t).toISOString(), sup, call: 'trace-on', why: calls === 0 ? 'process' : (shrunk ? 'file' : 'flag') });
          shrunk = false;
        }
      }
      if (!on) wasOn = false;
    }
    return on;
  }
  function endsFull() {
    try {
      const fd = fs.openSync(fileOf(), 'r');
      try {
        const st = fs.fstatSync(fd);
        const n = Math.min(st.size, 200);
        const b = Buffer.alloc(n);
        fs.readSync(fd, b, 0, n, st.size - n);
        return /"call":"trace-full"\}\s*$/.test(b.toString('utf8'));
      } finally { fs.closeSync(fd); }
    } catch { return false; }
  }
  /* Every line goes through here. Room is always kept for the one marker, so one supervisor's file never passes the cap
     (two overlapping each count only their own lines between checks, so together they can pass it by one check window). */
  function write(obj) {
    try {
      if (full) return;
      /* A line a failed append lost (antivirus or an indexer holding the file, on Windows) is said before the next one
         written, so a replay knows it is exact only up to that gap. */
      const gap = dropped > 0 ? JSON.stringify({ t: obj.t, sup, call: 'trace-gap', dropped }) + '\n' : '';
      const line = gap + JSON.stringify(obj) + '\n';
      const marker = JSON.stringify({ t: obj.t, sup: obj.sup, call: 'trace-full' }) + '\n';
      const bytes = Buffer.byteLength(line);
      if (size + bytes + Buffer.byteLength(marker) > maxBytes) {
        /* Before calling it full, look at the file itself: deleted or cut since the last check, it has room, and its
           record begins here (with its own trace-on line). Only near the cap, so not a stat per line. */
        let real = 0;
        try { real = fs.statSync(fileOf()).size; } catch { real = 0; }
        if (real < size) {
          size = real;
          write({ t: obj.t, sup, call: 'trace-on', why: 'file' });
          shrunk = false; wasOn = true;
          return write(obj);
        }
        if (size + Buffer.byteLength(marker) <= maxBytes) { fs.appendFileSync(fileOf(), marker); size += Buffer.byteLength(marker); }
        full = true; fullAt = size;
        return;
      }
      try { fs.appendFileSync(fileOf(), line); } catch { dropped += 1; return; }
      size += bytes;
      dropped = 0;
    } catch { /* a trace that cannot be written changes nothing else */ }
  }
  function record(call, extra) {
    try {
      if (!enabled() || full) return;
      write({ t: new Date(now()).toISOString(), sup, call, ...(typeof extra === 'function' ? extra() : extra || {}) });
    } catch { /* a trace that cannot be written changes nothing else */ }
  }
  const wrapped = Object.create(null);
  for (const k of Object.keys(publisher)) {
    const fn = publisher[k];
    if (typeof fn !== 'function') { wrapped[k] = fn; continue; }
    wrapped[k] = function tracedCall(...args) {
      try { traceCall(k, args); } catch { /* changes nothing else */ }
      calls += 1;
      return fn.apply(publisher, args);
    };
  }
  function traceCall(k, args) {
      if (k === 'event') record('event', () => shapeOf(args[0], ordinal));   // shaped only when it is written
      /* The publisher branches on whether a session id came, and on keepEarlier: kept as booleans, never the id. */
      else if (k === 'started') {
        ids.clear(); nextId = 0;
        lastKey = typeof args[1] === 'string' && args[1] !== '' ? args[1] : null;
        record('started', { pid: Number.isInteger(args[0]) ? args[0] : null, sid: lastKey !== null });
      } else if (k === 'restarting') record('restarting', { keepEarlier: !!(args[0] && args[0].keepEarlier === true) });
      else if (k === 'rekey') {
        /* The publisher ignores a rekey with no usable id: said as valid:false, and it changes nothing here either. */
        const valid = typeof args[0] === 'string' && args[0] !== '';
        const same = valid && args[0] === lastKey;
        if (valid) lastKey = args[0];
        record('rekey', { valid, same });
      }
      else record(k);
  }
  return wrapped;
}

/**
 * For a replay: a stream event the publisher reads exactly as it read the one this `event` line was recorded from.
 * Words and ids are made up (a tool call's number becomes its id; a sign-in error gets a sentence that reads as one).
 */
function rebuildEvent(line) {
  if (!line || typeof line !== 'object') return null;
  if (line.type === 'null') return null;
  const e = { type: line.type };
  if (line.subtype !== undefined) e.subtype = line.subtype;
  if (line.parent) e.parent_tool_use_id = 'parent';
  if (line.stop !== undefined || line.blocks !== undefined) {
    const m = {};
    if (line.stop !== undefined) m.stop_reason = line.stop;
    if (Array.isArray(line.blocks)) {
      if (line.blocks.length === 1 && line.blocks[0] === 'string') m.content = 'text';
      else {
        m.content = line.blocks.map((b) => {
          let r = /^tool_use(?:#(\d+))?(:unnamed)?$/.exec(b);
          if (r) return { type: 'tool_use', ...(r[1] ? { id: 'tool' + r[1] } : {}), ...(r[2] ? {} : { name: 'Tool' }) };
          r = /^tool_result>(\d+)$/.exec(b);
          if (r) return { type: 'tool_result', tool_use_id: 'tool' + r[1] };
          return { type: b };
        });
      }
    }
    if (line.apiErrMsg) m.is_api_error_message = true;
    e.message = m;
  } else if (line.apiErrMsg) e.message = { is_api_error_message: true };
  if (line.is_error !== undefined) e.is_error = line.is_error;
  if (line.authFailed) e.error = 'authentication_failed';
  if (line.apiError || line.status401) e.api_error = line.status401 ? { status: 401 } : { message: 'error' };
  if (line.apiErrorStatus !== undefined) e.api_error_status = line.apiErrorStatus;
  if (e.type === 'result') e.result = line.signInText ? 'Invalid API key · Please run /login' : 'done';
  if (line.limit) {
    const i = {};
    for (const k of ['status', 'isUsingOverage', 'overageInUse', 'overageStatus', 'rateLimitType']) if (line.limit[k] !== undefined) i[k] = line.limit[k];
    if (line.limit.resetsAt !== undefined) i.resetsAt = line.limit.resetsAt === '?' ? 'unreadable' : line.limit.resetsAt;
    e.rate_limit_info = i;
  }
  return e;
}

module.exports = { traced, shapeOf, rebuildEvent, traceDir, FLAG_CHECK_MS, MAX_BYTES };
