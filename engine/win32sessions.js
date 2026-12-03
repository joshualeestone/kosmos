'use strict';
/**
 * The win32 ownership record: which Claude sessions did KOSMOS create.
 *
 * 🛑 WHY THIS EXISTS, AND WHY IT IS SAFETY-CRITICAL (#570). On a Mac the tmux
 * user option `@kosmos_agent` marks a session Kosmos created, and it dies with
 * the session, so a stranger cannot inherit it. Windows has no tmux and no such
 * per-session option. Meanwhile `claude agents --json` lists EVERY Claude
 * session on the machine -- every `kind: "interactive"` one, INCLUDING the
 * operator's OWN Claude sessions. Without a Kosmos-owned record of which of
 * those Kosmos started, the board would treat the operator's personal sessions
 * as agents it may write to and deliver into. This record is that ownership
 * authority, and it MUST FAIL CLOSED: a session we have no record of is NOT
 * ours, never the other way.
 *
 * 🔑 KEYED ON sessionId, NOT name. The sessionId from `claude agents --json` is
 * a UUID: unique, minted per session, never reused. Keying on it gives the
 * "dies with the session" property the tmux option had -- a new session gets a
 * new id, and a stranger cannot present Kosmos's recorded id -- which a
 * name-keyed record (a stranger opens a session with a Kosmos agent's name)
 * would not. The claim we later EMIT is the name (status.isNamedOurs matches the
 * claim against the pane's name), but the DECISION to emit is keyed on the id.
 *
 * ⚠️ FAIL-SAFE READS. Any read error (missing file, unparseable, permissions)
 * returns an EMPTY record. Empty means nothing is ours, which shows no agents --
 * the safe direction. It never means "trust everything".
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { withFileLock } = require('./filelock');

/* #1443: DERIVED LIVE, not frozen at require. store.ROOT is a getter so a later
   AGENT_WORKFORCE_DATA/AGENT_WORKFORCE_HOME change is honoured; baking DIR/FILE
   into module-level consts at first load would re-lie the sandbox seam, and this
   is the safety-critical ownership record, so it matches the live style
   (chat.js/connect.js) rather than the frozen-const majority. */
function dir() { return path.join(store.ROOT, 'win32-sessions'); }
function file() { return path.join(dir(), 'record.json'); }
/* 0o600 is a POSIX bit and models the Mac path; on native Windows it maps to
   NTFS ACLs, so the real protection here is that the per-user AppData\Roaming
   tree is private by default, not the mode bit. Kept for the Mac path and as a
   floor, same "single local user" trust model as the rest of the store. */
const FILE_MODE = 0o600;

/* How long a write waits for the record's lock before refusing (#2669). The wait
   is synchronous and blocks the caller's whole process, and one caller is a
   supervisor's stdout handler, so it is kept far below filelock's 2s default. A
   holder's critical section is one small read, one small write, a flush and one rename (milliseconds; #5434
   slice 21 added the flush, and a refused rename retries the write+flush up to three times), so
   250ms still outlasts any live holder. So a refusal needs a holder that died
   mid-write, whose lock stays until filelock's 10s staleness rule collects it.
   What each writer does then:
   - a rekey retries for a minute, and heals;
   - a create's first launch is refused into the task log, and the create fails
     with its timeout sentence;
   - a removal ignores it, leaving a stale row that matches nothing live. */
const RECORD_LOCK_WAIT_MS = 250;

/* A session id is a UUID from `claude agents --json`. The charset gate keeps a
   malformed id out of the store key and out of any later shelling; we do not
   invent our own ids, so anything not matching is not one of ours anyway.

   The RESERVED set is a second gate the charset alone does not give: the string
   "__proto__" passes the charset, but `record[id] = {...}` on a plain object is
   a [[Set]] that hits Object.prototype's __proto__ ACCESSOR rather than writing
   an own key -- so the entry vanishes at JSON.stringify (an empty "{}"), and
   record() would return ok:true on a write that did nothing. isOurs stays safe
   either way (hasOwnProperty is false), but "ok:true on a no-op" is a lie a
   caller acts on, so refuse the reserved keys honestly instead. "constructor"
   and "prototype" are included for the same class though only __proto__ is
   actually special under bracket-assignment; a UUID is never any of these, so
   rejecting them costs nothing real. */
const RESERVED_ID = new Set(['__proto__', 'constructor', 'prototype']);
function validId(id) {
  return typeof id === 'string'
    && /^[A-Za-z0-9._-]{1,200}$/.test(id)
    && !RESERVED_ID.has(id);
}

/* A name is valid iff it carries at least one VISIBLE character. .trim() alone is
   too narrow (it strips only JS-whitespace, so an all-zero-width name -- U+200B
   etc, category Cf -- would slip through and render an invisible card). Require one
   char that is neither whitespace (\s, \p{Z}) nor a control/format/other (\p{C}) --
   a real glyph. Exported so the emit path (win32roster) re-checks it against a
   possibly-corrupted store at read time the same way validId is re-checked, rather
   than trusting record()'s write-time gate alone -- one definition, two call sites,
   symmetric with the id gate. */
function validName(name) {
  return typeof name === 'string' && /[^\s\p{Z}\p{C}]/u.test(name);
}

/** The whole record, sessionId -> { name, runner, at }. Empty on any read fault. */
function read() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); }
  catch { return {}; }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  return parsed;
}

/* kosmos#5957: read(), but a record that is there and cannot be read or parsed THROWS instead of reading as "no
   sessions", so the name check refuses rather than passing a stopped agent's name as free. Absent is empty. */
function readStrict() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); }
  catch (e) { if (e && e.code === 'ENOENT') return {}; throw e; }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('the session record is not an object');
  return parsed;
}

/**
 * Read, change and write the record under its lock.
 *
 * 🔑 WHY A LOCK (#2669). Every write is a whole-file read-modify-write, so two
 * writers that interleave each read the old file, and the later rename drops the
 * earlier one's row while both report ok. That was a narrow window while only
 * create and removal wrote. A running supervisor now writes too, whenever a
 * `/clear` gives its agent a new session id, and that can land in the middle of
 * another agent's create. `change` gets the current record and returns the one to
 * write, or null when there is nothing to write.
 *
 * ⚠️ The write is atomic (temp + rename) because the roster reads this on every
 * board tick while it is written, and a torn read that happened to parse is the
 * hazard rename removes. Readers take no lock: a rename is all-or-nothing.
 */
function rewrite(failure, change) {
  const fail = (e) => ({ ok: false, because: failure + ' (' + ((e && e.code) || 'unknown') + ')' });
  try { fs.mkdirSync(dir(), { recursive: true }); } catch (e) { return fail(e); }
  let held;
  try {
    held = withFileLock(file(), () => {
      const next = change(read());
      if (!next) return { ok: true };
      try {
        require('./securewrite').writeSecret(file(), JSON.stringify(next) + '\n', FILE_MODE, { atomicOnly: true });   // #5434 slice 21: flushed before the rename (a unique temp, removed on failure; the folder after on POSIX); exact FILE_MODE
      } catch (e) { return fail(e); }
      return { ok: true };
    }, { busy: failure + ' (the record is busy, ELOCKBUSY)', cannotAccess: failure + ' (we could not lock it)', waitMs: RECORD_LOCK_WAIT_MS });
  } catch (e) { return fail(e); }
  return held.ok ? held.value : { ok: false, because: held.because };
}

/**
 * Mark a session Kosmos created: create's launch, and a running supervisor whose
 * agent's session id changed under it (a `/clear`, #2669). The win32 analog of
 * setting the tmux `@kosmos_agent` option. Never throws at a caller.
 * Returns { ok:true } or { ok:false, because }.
 */
function record(sessionId, meta) {
  if (!validId(sessionId)) return { ok: false, because: 'that is not a session id we can key a record under' };
  const name = meta && typeof meta.name === 'string' ? meta.name : '';
  const runner = meta && typeof meta.runner === 'string' ? meta.runner : '';
  // A name must carry at least one VISIBLE character (see validName), else it emits
  // a degenerate roster row whose session/claim/title are blank-or-invisible and
  // (claim===name) read as ours, with no agent behind it. A real create-side name
  // is never blank, so this only rejects the degenerate case.
  if (!validName(name)) return { ok: false, because: 'a Kosmos-created session must record the name it runs under' };
  return rewrite('we could not write the ownership record', (current) => {
    current[sessionId] = { name, runner, at: new Date().toISOString() };
    return current;
  });
}

/**
 * Drop a session from the record (agent removed / session gone for good). A
 * dead session simply stops appearing in `claude agents --json`, so a stale
 * entry is harmless for the roster (nothing live matches it); forget keeps the
 * file from growing without bound and is the correct step on a real removal.
 */
function forget(sessionId) {
  if (!validId(sessionId)) return { ok: false, because: 'not a session id we hold' };
  return rewrite('we could not update the ownership record', (current) => {
    // hasOwnProperty, not `in`: `in` walks the prototype chain, so `forget("toString")`
    // (a valid, unreserved id that names an Object.prototype member) would see a phantom
    // hit and fall through to a no-op delete + needless rewrite. Match isOurs's discipline.
    if (!Object.prototype.hasOwnProperty.call(current, sessionId)) return null;
    delete current[sessionId];
    return current;
  });
}

/** Does this record row belong to the agent `name`? The ONE test for it, shared by
    the supervisor's live-session check, create's wait for its new row, and the
    prune, so the three can never disagree about which rows are an agent's. */
function rowIsUnder(row, name) {
  return Boolean(row) && row.name === name;
}

/**
 * Drop every row recorded under `name` except the ids in `keepIds` (#2720). A fresh
 * start records a row, and nothing removed the one for the session that ended, so
 * each restart left one more behind. One locked rewrite; rows under any other name
 * are never touched, and a name with nothing to drop writes nothing.
 * Returns { ok:true, removed } or { ok:false, because }.
 */
function pruneName(name, keepIds) {
  if (!validName(name)) return { ok: false, because: 'that is not a name we can prune rows under' };
  const keep = new Set(Array.isArray(keepIds) ? keepIds : []);
  let removed = 0;
  const r = rewrite('we could not prune the ownership record', (current) => {
    removed = 0;
    for (const id of Object.keys(current)) {
      const row = current[id];
      if (rowIsUnder(row, name) && !keep.has(id)) { delete current[id]; removed += 1; }
    }
    return removed ? current : null;
  });
  return r.ok ? { ok: true, removed } : r;
}

/* kosmos#9764: how old a row must be before pruneMissing may drop it: far longer than any create takes. */
const PRUNE_GRACE_MS = 60 * 60 * 1000;

/**
 * kosmos#9764: the board's "does this agent exist" for pruneMissing. An agent is GONE only when it has no profile
 * (ENOENT, with the profiles folder there) and no folder of its own under the workers root (ENOENT, with that root
 * there). A REMOVED agent is not gone by that: it keeps its profile and folder (#2609), and its row is forgotten by
 * the stop that confirms its session ended (win32stop). A row a failed stop left is a session that may still run, so
 * removal is deliberately not a reason here (review 6).
 * A profile is enough to exist, so a connected agent, whose folder is recorded in its profile and may sit on a share,
 * is never stat'ed here (#7232: a share whose server is down is not touched by asking). Any other answer (an
 * unreadable profile, an unseen root, a refused read) throws, which pruneMissing reads as "keep". Injectable.
 */
function existsForPrune(deps) {
  const d = deps || {};
  const stat = d.stat || ((p) => fs.statSync(p));
  const missing = (p) => {
    try { stat(p); return false; } catch (e) {
      if (e && e.code === 'ENOENT') return true;
      throw e;
    }
  };
  /* The workers root and the profiles folder are asked about ONCE per prune (review 4): on a share whose server is
     down every stat is a timeout on the board's thread. A failure is remembered and rethrown, so after the root is
     seen to be down no row stats its own folder either. */
  const once = (fn) => { let done = false, val, err; return () => { if (!done) { done = true; try { val = fn(); } catch (e) { err = e; } } if (err) throw err; return val; }; };
  const rootSeen = once(() => { const st = stat(d.root()); if (!st || !st.isDirectory()) throw new Error('the workers folder is not a folder'); return true; });
  const profilesSeen = once(() => { const st = stat(d.profilesDir()); if (!st || !st.isDirectory()) throw new Error('the profiles folder is not a folder'); return true; });
  return (name) => {
    // A name that could build a path of its own is not judged (review 3): its row is kept.
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/\u0000]/.test(name)) throw new Error('not a name we can judge');
    if (!missing(d.profileAt(name))) return true;
    // A missing profile means something only when the profiles folder itself is there (review 3: a store moved or
    // offline would otherwise read every agent as having none).
    profilesSeen();
    rootSeen();   // throws when the root itself cannot be seen: keep
    return !missing(d.defaultDirFor(name));
  };
}

/* kosmos#9764: existsForPrune wired to this process's store, workers root and removal list: what the board runs. */
function boardExists() {
  return existsForPrune({
    profileAt: (name) => store.profilePath(name),
    profilesDir: () => store.PROFILES,
    root: () => require('./create').workersDir(),
    // The DEFAULT folder, never workerDir: that would stat a recorded folder elsewhere, and fall back here when it
    // could not, reading a share's hiccup as "gone" (review 2).
    defaultDirFor: (name) => path.join(require('./create').workersDir(), String(name)),
  });
}

/**
 * kosmos#9764: drop every row whose agent no longer exists. A confirmed stop forgets its
 * session, and a restart prunes its name (pruneName), but a row whose agent was never
 * this board's (a sandboxed board's agent that reached this store, #9764) stays forever,
 * matching nothing live. `exists(name)` is the board's own answer (boardExists: a profile,
 * or a folder of its own under the workers root). A false "gone" for a LIVE session takes
 * it off the board and lets its supervisor start a second one, which is why exists() keeps
 * every row it cannot judge. A row younger than
 * `graceMs` is kept whatever it says, so a create that has recorded its session before
 * its agent is fully in place is never undone, and a row `exists` cannot answer for
 * (it throws) is kept. One locked rewrite; nothing to drop writes nothing.
 * Returns { ok:true, removed } or { ok:false, because }.
 */
function pruneMissing(exists, opts) {
  if (typeof exists !== 'function') return { ok: false, because: 'no way to tell which agents exist' };
  const o = opts || {};
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  const graceMs = Number.isFinite(o.graceMs) ? o.graceMs : PRUNE_GRACE_MS;
  /* Decided OUTSIDE the record's lock (review 2): exists() reads the disk, and the lock is held for one small read
     and write (RECORD_LOCK_WAIT_MS). Under the lock, only a row still exactly as judged is dropped, so a row a start
     rewrote meanwhile is kept. */
  const drop = new Map();
  for (const [id, row] of Object.entries(read())) {
    const name = row && typeof row.name === 'string' ? row.name : '';
    const at = row && typeof row.at === 'string' ? Date.parse(row.at) : NaN;
    if (!name || !Number.isFinite(at) || now - at < graceMs) continue;
    let here;
    try { here = exists(name) !== false; } catch { here = true; }
    if (!here) drop.set(id, row);
  }
  if (!drop.size) return { ok: true, removed: 0 };
  let removed = 0;
  const r = rewrite('we could not prune the ownership record', (current) => {
    removed = 0;
    for (const [id, was] of drop) {
      const row = Object.prototype.hasOwnProperty.call(current, id) ? current[id] : null;
      if (row && row.name === was.name && row.at === was.at) { delete current[id]; removed += 1; }
    }
    return removed ? current : null;
  });
  return r.ok ? { ok: true, removed } : r;
}

/** Is this exact session one Kosmos created? The fail-closed ownership question. */
function isOurs(sessionId) {
  if (!validId(sessionId)) return false;
  const rec = read();
  return Object.prototype.hasOwnProperty.call(rec, sessionId);
}

module.exports = { get DIR() { return dir(); }, get FILE() { return file(); }, read, readStrict, record, forget, pruneName, pruneMissing, existsForPrune, boardExists /* kosmos#9764 */, PRUNE_GRACE_MS, rowIsUnder, isOurs, validId, validName };
