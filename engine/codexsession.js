'use strict';

/**
 * Reading a Codex session, the way `status.js` reads a Claude Code one.
 *
 * #244, phase 1 of running agents on OpenAI. Kosmos does not call an API: it
 * launches a terminal agent, keeps it alive, addresses its pane, and READS THE
 * LOG THAT AGENT WRITES. So a second provider is mostly a second reader.
 *
 * 📌 CODEX WRITES A JSONL ROLLOUT, one object per line, at
 * `~/.codex/sessions/<yyyy>/<mm>/<dd>/rollout-<time>-<uuid>.jsonl` -- the same
 * SHAPE Claude writes, in a different place. (It also keeps a SQLite index over
 * that file; this reads the file, because the file is the record and the index
 * is derived from it.) Measured from a real session on 2026-08-22, not taken
 * from documentation, which does not describe this at all.
 *
 * ⭐ AND IT CARRIES ONE THING CLAUDE'S DOES NOT: the context window, stated by
 * the tool on `task_started`. Kosmos has to ASSUME that number for Claude --
 * the card literally says "against a limit we have assumed rather than
 * watched". Here it is measured, so an OpenAI agent's memory ring rests on a
 * firmer footing than a Claude one.
 *
 * ⭐ THE USED HALF IS NOW MEASURED TOO (#2257). A completed Codex turn reports a
 * `token_count` event carrying `info.last_token_usage.input_tokens` -- the last
 * prompt, i.e. how full the window is right now. `contextUsed` reads it from the
 * last such event; it stays null (rendering as the honest "we could not tell")
 * only until a turn has reported usage. This was the field the original version
 * refused to guess -- settled by six real gpt-5.6-sol rollouts on 2026-09-07, not
 * from documentation, which still does not describe it. See the note in `read`.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const codexupdate = require('./codexupdate');
const trust = require('./trust');
/* ⚠️ THE REASONS A PERSON READS ARE SHARED WITH THE CLAUDE PATH, never written
   here. A reason is about the AGENT, not about the runtime underneath it, so
   both providers say the same sentence about the same condition -- and nobody
   can tell which provider an agent runs on from an error message. See
   NO_READING's own note in status.js. (Mona Lisa's principle for the whole
   OpenAI phase.) */
const { NO_READING } = require('./status');

/** Overridable so tests never read the operator's real Codex history. */
/* 🛑 ONE derivation (#1337): call codexupdate rather than restate the rule.
   This copy did not honour `CODEX_HOME`, so it could READ a different home
   than the launch path WROTE to. */
const HOME = () => codexupdate.defaultHome();

/* #2906: an OPTIONAL explicit home. Callers that pass one read THAT account's
   sessions; callers that omit it keep the process-default home, so every existing
   direct caller is unchanged. The status reader passes the target agent's own
   account home so a multi-account agent is not read against the board's account. */
const SESSIONS = (home) => path.join(home || HOME(), 'sessions');

/** Every rollout file, newest first by name (the name carries the timestamp). */
function rollouts(home) {
  const root = SESSIONS(home);
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      /* Bounded rather than unbounded: the layout is year/month/day, so three
         levels is the whole tree. An unbounded walk of somebody's home
         directory is a different and much worse function. */
      if (e.isDirectory() && depth < 3) walk(full, depth + 1);
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) out.push(full);
    }
  };
  walk(root, 0);
  return out.sort().reverse();
}

/*
 * #5054: the session_meta is the FIRST line of a rollout, and a rollout is append-only with a
 * uniquely-named file (timestamp + id), so its head never changes for a given path. forWorkdir called
 * metaOf on every rollout, every refresh, each a 64 KB read -- 60 files is ~4 MB of re-reads per refresh
 * on top of the full-parse this card's main fix removes. Cache the parsed meta (including a null for a
 * non-session_meta or unreadable head) by path, so the walk stays cheap and does not re-open every file.
 * A new rollout is a new path, so it is metaOf'd once; the cache never masks a newer session.
 *
 * GROWTH: one small entry (a cwd string + a few fields, or null) per rollout file this process has
 * walked; entries for deleted rollouts are not pruned here (only readRolloutFields evicts, on a stat
 * failure). It is bounded by the files on disk and cleared on every board restart, so for a normal
 * board (tens to low hundreds of sessions) the memory is negligible. A board kept alive for weeks across
 * thousands of sessions would hold thousands of tiny entries -- still modest, and the deliberate trade
 * for never re-reading a rollout head; a periodic prune can be added if that ever matters.
 */
const META_CACHE = new Map();   // file -> payload | null
const HEAD_UNREAD = new Set();  // files whose head could not be opened or read at the last try (kosmos#9496)

/**
 * The first line of a rollout is its `session_meta`, which carries the folder
 * the session was launched in.
 *
 * ⚠️ THE HEAD, NOT THE TAIL, and that distinction already cost a bug once in
 * this product: the same reader for Claude read the END of the file looking for
 * something written at the START.
 */
function metaOf(file) {
  if (META_CACHE.has(file)) return META_CACHE.get(file);
  const r = metaOfUncached(file);
  if (r.unread) HEAD_UNREAD.add(file); else HEAD_UNREAD.delete(file);
  /* Cache only a CLEAN read (a parsed payload, or a confirmed-null non-session_meta head). A transient
     open/read failure (the file briefly gone, too many fds) is NOT cached: a rollout head never changes,
     so caching a transient null would hide a real session until a board restart. It is retried next call. */
  if (r.ok) META_CACHE.set(file, r.payload);
  return r.payload;
}
function metaOfUncached(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { ok: false, payload: null, unread: true }; }
  try {
    const buf = Buffer.alloc(64 * 1024);
    let n;
    try { n = fs.readSync(fd, buf, 0, buf.length, 0); } catch { return { ok: false, payload: null, unread: true }; }
    const first = buf.slice(0, n).toString('utf8').split('\n')[0];
    const row = JSON.parse(first);
    if (!row || row.type !== 'session_meta') return { ok: true, payload: null };
    return { ok: true, payload: row.payload || null };
  } catch { return { ok: false, payload: null }; }
  finally { try { fs.closeSync(fd); } catch { /* already gone */ } }
}

/**
 * The newest session Codex recorded for a given working directory.
 *
 * 🔑 KEYED ON THE LAUNCH FOLDER, exactly as the Claude reader is, because that
 * is the one fact Kosmos controls: it chooses the directory it starts an agent
 * in. Anything else -- a name, a title, a pane id -- is a coincidence the agent
 * could change.
 */
function forWorkdir(dir, home) {
  if (!dir) return null;
  const want = path.resolve(dir);
  for (const file of rollouts(home)) {
    const meta = metaOf(file);
    if (!meta || !meta.cwd) continue;
    /* #2417: canonicalOnDisk (realpathSync.native) on BOTH sides, not plain realpathSync.
       `want` is the launch folder Kosmos DERIVES; `meta.cwd` is the ON-DISK spelling codex
       wrote via std::fs::canonicalize. Plain realpathSync resolved the /private twin but
       PRESERVED case on macOS, so a case-divergent launch folder (agent started in the
       lowercase 'work' spelling, disk holds 'Work') never matched its rollout and the OpenAI
       ring read "not yet" -- the #2257 symptom via this door, the reason this site was
       deferred into #2417. realpathSync.native folds case + /private + unicode exactly as
       codex's canonicalize did, so the two match by construction; both fall back to
       path.resolve on an absent path, so the gone-folder behavior is unchanged. */
    if (trust.canonicalOnDisk(want) === trust.canonicalOnDisk(meta.cwd)) return { file, meta };
  }
  return null;
}

/* The running fields read() derives from a rollout, all null/0 when nothing has set them. */
function freshAcc() {
  return { contextWindow: null, contextUsed: null, contextUsedAt: null, lastAt: null, messages: 0, model: null, lastAgentMessage: null, turnFailedAt: null, turnFailedCode: null };
}

/* kosmos#9880: a short code for a failed turn, never the API's sentence (it can quote the request and names ids):
   the HTTP status when the sentence starts the way Codex writes one ("unexpected status 401 ..."), and Codex's own
   kind when it is a plain lower-case word. '' when neither is there. */
function failedTurnCode(error) {
  if (!error || typeof error !== 'object') return '';
  const msg = typeof error.message === 'string' ? error.message.slice(0, 200) : '';
  const num = /^unexpected status ([1-5]\d\d)(?!\d)/.exec(msg);
  const kind = typeof error.codex_error_info === 'string' && /^[a-z][a-z_]{0,39}$/.test(error.codex_error_info) ? error.codex_error_info : '';
  return [num && num[1], kind].filter(Boolean).join(' ');
}

/* Apply one parsed rollout row to the running fields. Extracted from read()'s old per-line loop
   UNCHANGED so the incremental fold (#5054) produces exactly what a full re-parse did; every "last X"
   field takes the latest row and `messages` counts, so folding lines in file order is order-correct. */
function foldRow(acc, row) {
  if (row.timestamp) acc.lastAt = row.timestamp;
  if (row.type === 'response_item') acc.messages += 1;
  /* #4416: codex names the model on every turn_context; the last one is what it runs now. */
  if (row.type === 'turn_context' && row.payload && typeof row.payload.model === 'string' && row.payload.model) acc.model = row.payload.model;
  if (row.type === 'event_msg' && row.payload) {
    const p = row.payload;
    /* The tool states its own limit here. Taken only from `task_started`,
       where it is the model's window, rather than from any field that merely
       looks like a number of tokens. */
    if (p.type === 'task_started' && typeof p.model_context_window === 'number') {
      acc.contextWindow = p.model_context_window;
    }
    /* #2257: THE USED HALF, MEASURED. Codex reports usage on a `token_count`
       event as `info.last_token_usage` (the last turn) and `info.total_token_usage`
       (CUMULATIVE across the whole session). The window OCCUPANCY -- what the ring
       needs -- is the last turn's prompt, because each turn re-sends the whole
       conversation as input, so `last_token_usage.input_tokens` tracks how full the
       window is right now. `total_token_usage.total_tokens` is the wrong number: it
       climbs past the window and never resets on a compaction. Keep the LAST such
       event; a session with no completed turn has none, and `contextUsed` stays null.
       Measured against six real gpt-5.6-sol rollouts, 2026-09-07 (window 258400):
       last_token_usage.input_tokens ~11.7k held steady while total_tokens climbed
       23k -> 39k, which is what settled the "one real session decides this" note.
       📌 `input_tokens` already INCLUDES the cached prefix (adding
       `cached_input_tokens` would double-count), and it is the input to the LAST
       request -- so it omits that turn's own `output_tokens`, which the next
       prompt re-sends. That output is small next to the prompt (5 tokens in the
       measured runs) and reasoning tokens are dropped from later context, so the
       prompt size is the right stable proxy for occupancy; Codex's own TUI may
       read a hair differently, which is expected. */
    if (p.type === 'token_count' && p.info && p.info.last_token_usage
        && typeof p.info.last_token_usage.input_tokens === 'number') {
      acc.contextUsed = p.info.last_token_usage.input_tokens;
      /* #2413: WHEN this completed turn was reported, as epoch ms. A `token_count`
         carrying a real `last_token_usage` is a turn that ran to completion -- a
         dead-credential 401 reconnect loop NEVER emits one (#2790 fixture). The
         OpenAI badge overlay records an observed `ok` from this, gated on the
         timestamp's freshness, so a live sign-in greens from real traffic while a
         sign-in whose last real turn is old greys again on its own (no permanent
         green over a dead credential -- the #874 harm). Null when the row carries no
         parseable timestamp, which keeps the badge grey (the safe direction) rather
         than green off an untimed completion. */
      const t = row.timestamp ? Date.parse(row.timestamp) : NaN;
      acc.contextUsedAt = Number.isFinite(t) ? t : null;
    }
    if (p.type === 'task_complete' && typeof p.last_agent_message === 'string') {
      acc.lastAgentMessage = p.last_agent_message;
    }
    /* kosmos#9880: the LAST turn ended in an error and nothing has happened since. Measured (codex-cli 0.149.1,
       12-06, a key the API refused): the turn's end is a task_complete whose `error` holds the API's sentence and a
       `codex_error_info`, and Codex calls nobody (its notify program fires only for a turn that completes), so this
       file is the only place the failure is written. A healthy end has no `error` key (see answerTo's note: any
       value but null is a failure). A new turn, a good end and an interruption each clear it. */
    if (p.type === 'task_started' || p.type === 'turn_aborted') { acc.turnFailedAt = null; acc.turnFailedCode = null; }
    if (p.type === 'task_complete') {
      const failed = p.error != null;
      acc.turnFailedAt = failed ? (row.timestamp || null) : null;
      acc.turnFailedCode = failed ? failedTurnCode(p.error) : null;
    }
  }
}

/* Fold every whole JSON line in `text` into `acc` (blank and unparseable lines skipped, exactly as the
   old `.split('\n')` loop did). */
function foldLines(acc, text) {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    /* A line that parses to null or a non-object (a bare `null`, number, string) is "not a row": skip
       it, as the intent "unparseable lines skipped" means. Without this foldRow would throw on
       `row.timestamp`, and that throw would poison the per-file cache (readRolloutFields deletes the
       entry and every later read full-re-parses) -- the exact cost this cache removes (sonnet review). */
    if (!row || typeof row !== 'object') continue;
    foldRow(acc, row);
  }
}

/*
 * #5054: a per-rollout-file incremental cache, the same shape #562 gave messages.jsonl. Codex rollout
 * files reach 30-100 MB; re-reading and JSON-parsing the whole file on every status refresh took 70%
 * of a busy board's CPU and stopped it answering (a user's profile, 2026-10-02). Here each file keeps
 * its parsed running fields plus the byte offset of the last settled line; a later read folds only the
 * appended bytes. Keyed by absolute file path. Invalidation mirrors #562: a changed inode (replaced),
 * a size that went backwards (truncated), or a changed mtime at the same size (rewritten in place) each
 * drop the entry to a full re-parse, and a byte-exact SEAM check guards the offset before any tail is
 * trusted.
 */
const SEAM_BYTES = 256;
const ROLLOUT_CACHE = new Map();   // file -> { ino, mtimeMs, size, offset, seam, fragment, acc }

function readBytes(file, from, to) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(to - from);
    let got = 0;
    while (got < buf.length) {
      const n = fs.readSync(fd, buf, got, buf.length - got, from + got);
      if (n === 0) break;
      got += n;
    }
    return buf.slice(0, got);
  } finally { try { fs.closeSync(fd); } catch { /* the read is what mattered */ } }
}

/* The settled running fields plus the trailing half-written line for `file`, or null if it cannot be
   stat'd/read. The fragment is NOT folded into the cached acc (a line completed later must re-fold from
   its first byte), so read() folds it into its own copy for the answer -- the same pin #562 uses. */
function readRolloutFields(file) {
  let st;
  try { st = fs.statSync(file); } catch { ROLLOUT_CACHE.delete(file); return null; }
  let cache = ROLLOUT_CACHE.get(file) || null;
  if (cache && (cache.ino !== st.ino || st.size < cache.offset
    || (st.size === cache.size && st.mtimeMs !== cache.mtimeMs))) {
    cache = null;
  }
  try {
    if (cache && cache.offset > 0 && (st.size !== cache.size || st.mtimeMs !== cache.mtimeMs)) {
      /* The seam proof, as BYTES not decoded text (a multibyte char across the boundary decodes
         differently from either side): the bytes just before the offset must still be the parsed ones. */
      const seamAt = Math.max(0, cache.offset - SEAM_BYTES);
      if (!readBytes(file, seamAt, cache.offset).equals(cache.seam)) cache = null;
    }
    if (!cache) {
      cache = { ino: st.ino, mtimeMs: 0, size: -1, offset: 0, seam: Buffer.alloc(0), fragment: '', acc: freshAcc() };
    }
    if (st.size !== cache.size || st.mtimeMs !== cache.mtimeMs) {
      const tailBuf = readBytes(file, cache.offset, st.size);
      /* Find the last newline and split IN RAW BYTES, not in the decoded string: `\n` (0x0a) is ASCII
         so it never falls inside a multibyte sequence, and the settled byte count is then exact. Taking
         it from Buffer.byteLength(decoded) would drift if the tail ever held invalid UTF-8 (toString
         turns each bad byte into a 3-byte U+FFFD), pushing the offset past the real position (sonnet
         review). Settled lines are complete, so decoding them is lossless; only a mid-write fragment
         could end mid-character, and the fragment is re-read next time rather than folded. */
      const lastNl = tailBuf.lastIndexOf(0x0a);
      const settledBytes = lastNl + 1;   // bytes through and including the last '\n'; 0 when none yet
      foldLines(cache.acc, tailBuf.slice(0, settledBytes).toString('utf8'));
      cache.offset += settledBytes;
      cache.fragment = settledBytes < tailBuf.length ? tailBuf.slice(settledBytes).toString('utf8') : '';
      cache.seam = Buffer.from(Buffer.concat([cache.seam, tailBuf.slice(0, settledBytes)]).slice(-SEAM_BYTES));   // kosmos#10381: copied, never a view of the read: a view pins its whole parent (a day's transcript)
      cache.size = st.size;
      cache.mtimeMs = st.mtimeMs;
    }
  } catch { ROLLOUT_CACHE.delete(file); return null; }
  ROLLOUT_CACHE.set(file, cache);
  return { acc: cache.acc, fragment: cache.fragment };
}

/**
 * What the board needs from a Codex session.
 *
 * ⚠️ EVERY FIELD IS null WHEN UNKNOWN, never a default. A model of "unknown"
 * and a context window of 0 would each render as a fact somebody could act on.
 *
 * #5054: ALWAYS reflects the current file (no result-level staleness) -- it folds only the appended
 * bytes since the last read via the per-file cache, and forWorkdir uses a cached head (metaOf) so it no
 * longer re-reads 64 KB of every rollout each call. A result memo was tried and dropped: it made read()
 * up to its TTL stale, which the status callers and their tests rely on NOT being.
 */
function read(dir, home) {
  const found = forWorkdir(dir, home);
  if (!found) return { found: false, because: NO_READING.NO_TRANSCRIPT };
  const fields = readRolloutFields(found.file);
  if (!fields) return { found: false, because: NO_READING.UNREADABLE };

  /* The settled fields are cached; fold the trailing fragment into a COPY for THIS answer, when it is a
     whole line (the old reader accepted a valid unterminated last line). Never into the cached acc. */
  const acc = { ...fields.acc };
  if (fields.fragment && fields.fragment.trim()) {
    let row;
    try { row = JSON.parse(fields.fragment); } catch { row = null; }
    if (row && typeof row === 'object') foldRow(acc, row);
  }

  return {
    found: true,
    file: found.file,
    sessionId: found.meta.session_id || null,
    provider: found.meta.model_provider || null,
    model: acc.model,   // #4416: null until a turn_context names one
    cliVersion: found.meta.cli_version || null,
    contextWindow: acc.contextWindow,
    /* #2257: no longer deliberately null -- the last `token_count` event's
       `last_token_usage.input_tokens` is the measured window occupancy (see foldRow's
       note). Null only when no completed turn has reported usage yet. */
    contextUsed: acc.contextUsed,
    /* #2413: the epoch-ms timestamp of the `token_count` that set contextUsed -- WHEN
       the last real turn completed. The OpenAI liveness overlay uses it as the
       freshness anchor for a witnessed `ok`. Null when no completed turn, or when the
       completing row carried no parseable timestamp. */
    contextUsedAt: acc.contextUsedAt,
    messages: acc.messages,
    lastAt: acc.lastAt,
    lastAgentMessage: acc.lastAgentMessage,
    /* kosmos#9880: when the last turn ended in an error with nothing after it (an ISO time), and a short code for
       it. Both null when the last turn did not fail, or a new one has started. */
    turnFailedAt: acc.turnFailedAt,
    turnFailedCode: acc.turnFailedCode,
  };
}

/* kosmos#9496: did this agent take a message in, and finish a turn after it? Measured on five real Codex agents
   (12-05): the session file records the message as the agent received it (a response_item, role user, its text
   whole), then the agent's words (a response_item, role assistant), then a task_complete when the turn ends. The
   token_count mark is NOT an answer on its own (a turn must also end well after it): Codex writes one after each tool result, and one landed 6 ms BEFORE a message
   sent into a running turn was recorded.
   Review 1 and 2: a turn end counts only when the agent SAID something in that turn after the message, and the turn
   did not fail. Measured on the 35 real session files on one Mac (12-05, Codex 0.149 and 0.169): a turn that fails
   (a wrong key, a refused request) writes a task_complete that carries an `error` (an object there; any value but null
   is taken as one here), 4 of 26 turn ends; a healthy
   one has no such key (and 3 healthy ones had no last_agent_message, so that field is not the test). An interrupted
   turn writes turn_aborted. Words from a turn that was aborted, or that ended in an error, do not count for a later
   turn's end. A later turn that does end well still is an answer. An event_msg of type error or stream_error also
   clears the words: no such row was seen in those files, it is kept only as a guard.
   Review 6: the check's message told the agent there was nothing to reply (it asks for one word now, kosmos#9496's next slice; an agent may still say nothing), so an agent that obeys in silence writes no
   words. A count of what its model sent back (an event_msg token_count whose last_token_usage has output tokens)
   stands in for words: measured, all 22 healthy turn ends had one in the turn and none of the 4 failed ends did.
   Review 7: only a NEW count. Codex writes the last count again without a new reply (9 of the 106 real count rows
   repeat the one before, 3 of them after a user message with no model reply between), so a count is taken only when its
   total_token_usage differs from the count before it in what is read, or when it is the first count of a file read
   from its start. Not measured, and said so: the 4 failed ends were all a FIRST model call failing in a new session
   on 0.149; what a turn writes when a later call fails after a good one (a limit reached mid-turn) is not known, and
   the `error` on its end is the only thing this reader has for it.
   `failedAt`: the turn end after the message that carried an error, while nothing has happened since (no good end,
   no interruption, no new turn). `quietAt` (review 4): the same for a turn that ended with no error and nothing back
   from the agent's model (no words, no count), and `abortedAt` (review 5) for a turn that was interrupted (10 of the 36 real turn ends). None is an
   answer; each is there so the caller's words are true (the turn did end).
   Review 2 and 3: if a NEW turn starts after the message while one is still open, and the part of the file that is
   read holds no turn end this reader knows (no task_complete, no turn_aborted, before the message or after), this
   reader is not seeing turn ends in this file (a Codex that names them otherwise), so it says it found nothing to
   read, which the caller shows as "cannot tell". With one known end anywhere, a start over an open turn is a turn
   that died without writing its end: the agent has the message and has not finished, a missing answer.
   Review 4, kept on purpose and known: in a session with no earlier turn end at all (the first turn after a relaunch),
   a turn that dies and a new one started on the same file read as "cannot tell", not as a missing answer. No real file
   showed a start over an open turn (0 of 36), so both sides of this rule are rare; "cannot tell" is the side that
   claims nothing.
   `needle` is words only that message holds (the check's own id). Returns { found: false } when no session file
   can be read for the folder, when one could not be opened or read and the message was not found, and when this
   reader cannot see turn ends in the file (below); else { found: true, receivedAt, completeAt, failedAt, quietAt, abortedAt }, each an ISO time or null.
   Which file (review 1): the newest session for the folder first, as read() takes; when it does not hold the message,
   the next few for the same folder (a run the agent started in its own folder writes a newer one), ANSWER_FILES at most.
   Only each file's last ANSWER_TAIL bytes are read. An agent that wrote more than that since the message reads as
   not having it: a healthy agent shown as missing, so the caller keeps an answer once it has read one. */
const ANSWER_TAIL = 4 * 1024 * 1024;
const ANSWER_FILES = 5;
const ANSWER_CLOCK_SLACK_MS = 60 * 1000;
function answerIn(file, want, tail) {
  const st = fs.statSync(file);
  const from = Math.max(0, st.size - tail);
  // A read that starts inside a line leaves a piece of one first: it does not parse, so it is no row (no need to drop it,
  // and dropping it would lose a whole row when the read starts exactly on one).
  const text = readBytes(file, from, st.size).toString('utf8');
  let receivedAt = null;
  let completeAt = null;
  let failedAt = null;
  let quietAt = null;
  let abortedAt = null;
  let lastTotal = null;  // the total of the last count row seen, before the message too
  let said = false;      // in the turn now open, since the message: the agent's words, or a count of what its model sent back
  let open = false;      // since the message, or the last turn start, no turn end has been seen
  let overOpen = false;  // a turn started while one was still open
  let knownEnd = false;  // a turn end this reader knows, anywhere in what is read
  const totalOf = (row) => (row && row.type === 'event_msg' && row.payload && row.payload.type === 'token_count' && row.payload.info && row.payload.info.total_token_usage ? JSON.stringify(row.payload.info.total_token_usage) : null);
  const isEnd = (row) => row && row.type === 'event_msg' && row.payload && (row.payload.type === 'task_complete' || row.payload.type === 'turn_aborted');
  for (const line of text.split('\n')) {
    if (receivedAt === null && !line.includes(want)) {
      // Before the message only one thing matters: whether this file shows a turn end at all.
      if (!knownEnd && (line.includes('task_complete') || line.includes('turn_aborted'))) { try { knownEnd = isEnd(JSON.parse(line)); } catch { /* not a row */ } }
      if (line.includes('token_count')) { try { const t = totalOf(JSON.parse(line)); if (t !== null) lastTotal = t; } catch { /* not a row */ } }
      continue;
    }
    if (receivedAt !== null && !(line.includes('task_complete') || line.includes('assistant') || line.includes('token_count') || line.includes('error') || line.includes('task_started') || line.includes('turn_aborted'))) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!row || typeof row !== 'object' || !row.payload || typeof row.timestamp !== 'string' || !Number.isFinite(Date.parse(row.timestamp))) continue;
    const p = row.payload;
    if (receivedAt === null) {
      // The agent's own words can quote the id; only a message it was GIVEN counts.
      if (row.type === 'response_item' && p.type === 'message' && p.role === 'user' && Array.isArray(p.content)
        && p.content.some((c) => c && c.type === 'input_text' && typeof c.text === 'string' && c.text.includes(want))) { receivedAt = row.timestamp; open = true; }
    } else if (row.type === 'response_item' && p.type === 'message' && p.role === 'assistant') { said = true; }
    else if (row.type === 'event_msg' && p.type === 'token_count') {
      const t = totalOf(row);
      if (t !== null) {
        if (p.info.last_token_usage && p.info.last_token_usage.output_tokens > 0 && (lastTotal === null ? from === 0 : t !== lastTotal)) said = true;
        lastTotal = t;
      }
    }
    else if (row.type !== 'event_msg' || typeof p.type !== 'string') { continue; }
    else if (p.type === 'task_complete') {
      knownEnd = true;
      if (said && p.error == null) { completeAt = row.timestamp; failedAt = null; quietAt = null; abortedAt = null; break; }
      failedAt = p.error == null ? null : row.timestamp;
      quietAt = p.error == null ? row.timestamp : null;
      abortedAt = null;
      said = false; open = false;
    } else if (p.type === 'turn_aborted') { knownEnd = true; failedAt = null; quietAt = null; abortedAt = row.timestamp; said = false; open = false; }
    else if (p.type === 'task_started') { if (open) overOpen = true; failedAt = null; quietAt = null; abortedAt = null; said = false; open = true; }
    else if (p.type === 'error' || p.type === 'stream_error') { said = false; }
  }
  return { receivedAt, completeAt, failedAt, quietAt, abortedAt, blind: overOpen && !knownEnd };   // a good end is a known end, so blind is never set beside one
}
function answerTo(dir, home, needle, tail, since) {
  const want = String(needle || '');
  if (!want || !dir) return { found: false };
  const mine = trust.canonicalOnDisk(path.resolve(dir));
  let read = 0;
  let unreadable = false;
  let stale = false;
  for (const file of rollouts(home)) {
    const meta = metaOf(file);
    // Review 5: a session whose head could not be opened or read may be the one that holds the message, so it counts
    // as unreadable too. Review 6: only that. A head that was read and is no session start (an empty file, a first
    // line cut at the head reader's limit) is passed over as before, or one such file would hide every missing answer.
    // Review 7: a session not written since the check began cannot hold its message. It is passed over and not
    // counted, so finished older runs in the same folder neither use up the five nor get read on every poll.
    // The message is known not to be in such a file, which is still "not there" (an agent it never reached).
    // Review 8: asked BEFORE the head is judged, so an old file that cannot be opened hides nothing. Both times are
    // this computer's clock; a minute is allowed for one set back just after the check began.
    let old = false;
    if (since > 0) { try { old = fs.statSync(file).mtimeMs < since - ANSWER_CLOCK_SLACK_MS; } catch { /* the read below says so */ } }
    if (!meta) { if (!old && HEAD_UNREAD.has(file)) unreadable = true; continue; }
    if (!meta.cwd || trust.canonicalOnDisk(meta.cwd) !== mine) continue;
    if (old) { stale = true; continue; }
    let a;
    // Review 4: a session that cannot be read is passed over, and then nothing is claimed about a message not found.
    try { a = answerIn(file, want, tail > 0 ? tail : ANSWER_TAIL); } catch { unreadable = true; read += 1; if (read >= ANSWER_FILES) break; continue; }
    read += 1;
    if (a.receivedAt) return a.blind ? { found: false } : { found: true, receivedAt: a.receivedAt, completeAt: a.completeAt, failedAt: a.failedAt, quietAt: a.quietAt, abortedAt: a.abortedAt };
    if (read >= ANSWER_FILES) break;
  }
  return (read || stale) && !unreadable ? { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null } : { found: false };
}

/* Test seam (#5054): clear the caches so a test reads a rollout fresh from zero. */
function _resetForTests() { ROLLOUT_CACHE.clear(); META_CACHE.clear(); HEAD_UNREAD.clear(); }

module.exports = { read, forWorkdir, rollouts, metaOf, SESSIONS, answerTo, _resetForTests };
