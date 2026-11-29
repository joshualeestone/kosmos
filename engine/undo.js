'use strict';

/**
 * #5153 slice 4: undo a closed task's file changes (the recommended call on the card, 2026-10-03; Josh can override).
 *
 * 🔑 KOSMOS'S OWN COPY, TAKEN JUST BEFORE AN EDIT. While the switch is on, the report hook asks the board to keep a
 * copy of a file just before a Kosmos agent's Claude session edits it (keep()). A closed task's undo puts each file the
 * agent edited during the task back to the copy kept before its first edit in that task. Claude Code's own rewind
 * backups were measured and rejected: undocumented, and each is a file at some turn of the conversation, not "before
 * this edit".
 *
 * 🛑 WHAT IT NEVER DOES (review 1 found the first version could write through a link: never again)
 *   - delete a file: one the agent created is MOVED into Kosmos's own folder;
 *   - write through a link, into a folder, or where the file's folder now resolves somewhere else: the file must still
 *     be a plain file (or absent) in the same real folder, and the copy is written beside it then renamed into place;
 *   - overwrite without saving the current version first;
 *   - touch a file changed or deleted after the task closed, or one with no copy;
 *   - keep copies of anything but a Kosmos agent's own sessions (never the person's own Claude sessions);
 *   - act on its own: plan() lists, the person chooses, apply() redoes the plan and does only what is chosen and safe;
 *   - copy, restore or move a file the token-only guard protects (#4491: board.token, sender tokens, the token-only list,
 *     the worlds registry, account settings, a token-only agent's .claude, undo's own stores): 'credential' at keep,
 *     'protected' at plan and apply, and 'cannot-check' when that set cannot be worked out.
 * A file whose history the copies cannot vouch for is marked, not offered as "before this task": the switch turned on
 * after the agent began, the same agent's other task overlapping, another agent's edit meanwhile.
 *
 * STORAGE (review 1): copies are content-addressed blobs (one per distinct content) plus one index line per keep, all
 * under store.ROOT/undo, folders 0700 and files 0600. Turning the switch off deletes them; a sweep drops what is older
 * than KEEP_DAYS at board start and at most daily. A file over MAX_BYTES gets no copy.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const taskchat = require('./taskchat');
const { flushOrThrow, syncDir } = require('./securewrite');

/* #5434 slice 13: flush a file this module just wrote by path (a copy, a kept version) before anything relies on it,
   so a crash cannot leave it at full length but zero-filled (#5431). Throws on a real flush failure; "cannot flush"
   on this file system is not one (securewrite.flushOrThrow). */
function flushPath(p) {
  /* Read-write where allowed, so Windows can flush (FlushFileBuffers needs write access); read-only where the file's
     mode forbids writing (a person's 0444 file, copied with its mode), since POSIX fsync works on a read-only fd. */
  let fd;
  try { fd = fs.openSync(p, 'r+'); }
  catch (e) { if (!e || (e.code !== 'EACCES' && e.code !== 'EPERM')) throw e; fd = fs.openSync(p, 'r'); }
  let pending = null;
  try { flushOrThrow(fd); } catch (e) { pending = e; throw e; }
  finally { try { fs.closeSync(fd); } catch (e) { if (!pending) throw e; } }
}

const MAX_BYTES = 5 * 1024 * 1024;
const KEEP_DAYS = 30;
const CHANGED_SLACK_MS = 2000;   // a write in the same moment as the close is the agent's own last edit
const SESSIONS_TTL_MS = 60 * 1000;

const dir = () => path.join(store.ROOT, 'undo');
const switchFile = () => path.join(store.ROOT, 'undo.json');
const blobsDir = () => path.join(dir(), 'blobs');
const indexFile = () => path.join(dir(), 'index.jsonl');
/* What an undo saved or moved aside lives OUTSIDE dir(): turning the switch off or the sweep never touches it (review 2:
   it held the person's files, and "nothing is deleted" has to stay true). */
const savedRoot = () => path.join(store.ROOT, 'undo-saved');
const mkdirPrivate = (d) => { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); try { fs.chmodSync(d, 0o700); } catch { /* best effort */ } };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** The switch: { on, ok, since }. No file is OFF; a file that cannot be read is OFF with ok false. */
function read() {
  let raw;
  try { raw = fs.readFileSync(switchFile(), 'utf8'); } catch (err) { return { on: false, ok: !err || err.code === 'ENOENT', since: null }; }
  try { const v = JSON.parse(raw); return { on: v && v.on === true, ok: true, since: v && v.on === true && typeof v.since === 'string' ? v.since : null }; }
  catch { return { on: false, ok: false, since: null }; }
}
/* Turning it on records when (a hold that began earlier has no copies from before it); turning it off deletes every
   copy kept, so "off" means nothing of the person's files is held. */
function setOn(on, now = Date.now()) {
  fs.mkdirSync(store.ROOT, { recursive: true });
  const was = read();
  const since = on === true ? (was.on && was.since ? was.since : new Date(now).toISOString()) : null;
  // #5434 slice 22: flushed before the rename (store.saveFlushed), so a crash cannot leave the switch zero-filled,
  // which would read as off and stop keeping copies without anyone choosing that.
  store.saveFlushed(switchFile(), JSON.stringify({ on: on === true, ...(since ? { since } : {}) }));
  if (on !== true) { try { fs.rmSync(dir(), { recursive: true, force: true }); } catch { /* the sweep tries again */ } }
  return read();
}

/* ---- whose session is this: only a Kosmos agent's own Claude sessions get copies ---- */
let sessionsCache = { at: 0, byAgent: new Map(), folders: new Map() };
function agentSessions(now = Date.now()) {
  if (sessionsCache.at && now - sessionsCache.at < SESSIONS_TTL_MS) return sessionsCache;
  const byAgent = new Map();
  const folders = new Map();
  try {
    const known = require('./register').known();
    const create = require('./create');
    const { canonicalOnDisk } = require('./trust');
    const { configRoots } = require('./status');
    for (const name of known.ok ? known.names : []) {
      let folder;
      try { folder = canonicalOnDisk(create.workerDir(name)); } catch { continue; }
      folders.set(name, folder);
      const ids = new Set();
      const flats = [...new Set([folder, create.workerDir(name)].map((p) => String(p).replace(/[^A-Za-z0-9]/g, '-')))];
      for (const root of configRoots()) for (const flat of flats) {
        let names = [];
        try { names = fs.readdirSync(path.join(root, 'projects', flat)); } catch { continue; }
        for (const n of names) if (n.endsWith('.jsonl')) ids.add(n.slice(0, -6));
      }
      byAgent.set(name, ids);
    }
  } catch { /* nobody known: nothing is kept */ }
  sessionsCache = { at: now, byAgent, folders };
  return sessionsCache;
}
function ownerOf(cwd, session, now) {
  const { byAgent, folders } = agentSessions(now);
  const { canonicalOnDisk } = require('./trust');
  let canon = '';
  try { canon = cwd ? canonicalOnDisk(cwd) : ''; } catch { canon = ''; }
  for (const [name, ids] of byAgent) if (session && ids.has(session)) return name;
  /* By folder too: an agent's session whose transcript is not on disk yet. A person running Claude by hand IN an
     agent's own folder is taken for that agent (review 3: noted, copies stay private and local). */
  for (const [name, folder] of folders) if (canon && canon === folder) return name;
  return null;
}
/* The agent a hook's cwd and session belong to, or null. A session that started after the last look (an agent just
   restarted) is looked for again, at most every 5 s. */
function agentFor(cwd, session, now = Date.now()) {
  let who = ownerOf(String(cwd || ''), String(session || ''), now);
  if (!who && now - sessionsCache.at > 5000) { sessionsCache.at = 0; who = ownerOf(String(cwd || ''), String(session || ''), now); }
  return who;
}
/* Whether `who` is the agent a token-only caller (server.js agentTokenOnlyCaller) may act for: its exact name, or its
   store key for an older token that carries only the key. No `onlyFor` (a board-token caller): not narrowed. */
function ownedBy(onlyFor, who) {
  if (!onlyFor || typeof onlyFor !== 'object') return true;
  try { return onlyFor.byKey ? require('./store').safeKey(who) === onlyFor.key : who === onlyFor.name; } catch { return false; }
}
/* kosmos#8320: the agent a keep call's OWN agent token names, as the writer of the file, or null. The Codex, Gemini,
   Grok and Antigravity bridges send their token on every keep call, but their session ids are not Claude transcript
   ids, so agentFor finds them only in their own folder, never in a project's. `caller` is server.js
   agentTokenCaller's answer ({ name, key, twins, byKey }). Only a name Kosmos has a profile for is taken: the token's
   own name, or its key while no second name holds tokens under that key (the key alone then says which agent). */
function tokenWriter(caller) {
  if (!caller || typeof caller !== 'object') return null;
  let names = [];
  try { const known = require('./register').known(); names = known.ok ? known.names : []; } catch { return null; }
  const want = [caller.name];
  if (!caller.twins) want.push(caller.key);
  for (const n of want) if (typeof n === 'string' && n && names.includes(n)) return n;
  return null;
}
let lastSweep = 0;
function resetForTests() {
  setCache = { at: 0, key: '', set: null }; sessionsCache = { at: 0, byAgent: new Map(), folders: new Map() }; lastSweep = 0; }

/* ---- the index: one line per copy kept ---- */
function readIndex() {
  let raw = '';
  try { raw = fs.readFileSync(indexFile(), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const r = JSON.parse(line);
      const at = Date.parse(r && r.at);
      if (r && typeof r.path === 'string' && typeof r.id === 'string' && Number.isFinite(at)) out.push({ ...r, atMs: at });
    } catch { /* a torn line is skipped */ }
  }
  return out;
}

/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. keep's lstat link refusal
   before the open, and credentialVerdict's identity check on the OPENED file (device and inode against every credential
   file), refuse a swapped link or another file on every platform; the kernel flags are a second guard where they
   exist (O_NOFOLLOW closes the swap between that lstat and the open). */
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const NONBLOCK = fs.constants.O_NONBLOCK;

/* #4491 (post-rebase review): the board reads (keep) and writes (restore) files for an agent, so it must refuse what
   the token-only guard protects (setup-assistant.boardCredentialPaths): a copy of a credential would hand it to an
   agent whose shell cannot read it, and a restore of a guarded file could roll the guard back. 'protected' by name
   (board.token and its temp names, any case), by place (inside a protected folder, judged on the REAL folder, so a
   link with another name does not get past; a registry temp or lock name, or an account home's settings file, made
   later), or by identity on disk (the same device and inode as a protected file: a hard link under another name).
   'unknown' when the protected set cannot be worked out: the caller says it could not check (never "protected", which
   would mislabel ordinary files). Otherwise null. Case is ignored in comparisons (macOS and Windows disks ignore it; on
   Linux that refuses a name differing only in case). A drive reporting inode 0 gets name and place checks only.
   `cred` is the set worked out once by a caller that checks many paths (plan, apply). */
/* #9435 (#7229's class): an NTFS file id is 64-bit and a number stat keeps 53 bits, so two different files can share a
   number st.ino on Windows, and an ordinary file was refused as a credential (CI run 46315910287). `x` is a bigint stat;
   `st` is bigint from this module's callers. A number `st` (no caller passes one today) is compared exactly as before
   this fix, number to number: imprecise, but a collision refuses rather than copies. A bigint stat reads an id with bit
   63 set as NEGATIVE while a number stat reads it unsigned (test-support/colliding-ino.js), hence asUintN (review 1). */
function sameFileId(st, x) {
  if (typeof st.ino === 'bigint') return st.dev === x.dev && st.ino === x.ino;
  return Number(BigInt.asUintN(64, x.dev)) === st.dev && Number(BigInt.asUintN(64, x.ino)) === st.ino;
}
function credentialVerdict(abs, st, cred) {
  try {
    if (/^\.?board\.token(\..*)?$/i.test(path.basename(abs))) return 'protected';
    let c = cred;
    if (!c) { c = cachedSet(); if (!c) return 'unknown'; }
    const realOf = (q) => { try { return fs.realpathSync.native(q); } catch { return null; } };
    const lc = (q) => String(q).toLowerCase();
    const parentReal = realOf(path.dirname(abs));
    const real = parentReal ? path.join(parentReal, path.basename(abs)) : abs;
    const base = path.basename(abs);
    const same = (a, b) => a !== null && b !== null && lc(a) === lc(b);
    if (c.regDir && c.regBase && lc(base).startsWith(lc('.' + c.regBase + '.')) && (same(parentReal, realOf(c.regDir)) || same(path.dirname(abs), c.regDir))) return 'protected';
    if (/^settings(\.local)?\.json$/i.test(base) && /^\.claude(-.*)?$/i.test(path.basename(path.dirname(real)))
      && (same(realOf(path.dirname(path.dirname(real))), realOf(c.home)) || same(path.dirname(path.dirname(abs)), c.home))) return 'protected';
    const files = c.files.slice();
    const inside = (d) => { const dr = realOf(d) || d; return [[real, dr], [abs, d]].some(([x, y]) => lc(x) === lc(y) || lc(x).startsWith(lc(y) + path.sep)); };
    for (const d of (c.placeOnly || [])) if (inside(d)) return 'protected';
    for (const d of c.dirs) {
      if (inside(d)) return 'protected';
      /* Its FILES join the identity list (a hard link under another name); folders cannot be hard links (review 8). */
      try { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (!e.isDirectory()) files.push(path.join(d, e.name)); } catch { /* no such folder */ }
    }
    for (const f of files) {
      if (lc(abs) === lc(f) || lc(real) === lc(f) || lc(real) === lc(realOf(f) || f)) return 'protected';
      if (st && st.ino) { try { const x = fs.statSync(f, { bigint: true }); if (x.ino && sameFileId(st, x)) return 'protected'; } catch { /* absent */ } }
    }
    return null;
  } catch { return 'unknown'; }
}
/* #4491 reviews 5 and 6: at the write, the target's folder must still be the one recorded (or, with none recorded, the
   folder it is named by) and the target must not be protected: a folder swapped for a link into a guarded folder since
   plan() would otherwise land the file there. Throws with the reason the person sees: 'protected', 'cannot-check', or
   'moved'. apply calls it before anything is written and again right before the rename; what is left is the window
   between the last check and the rename itself (named in the plan). */
function folderStillSafe(target, rec, protectedSet) {
  let dirNow = '';
  try { dirNow = fs.realpathSync(path.dirname(target)); } catch { dirNow = ''; }
  const verdict = protectedSet ? credentialVerdict(path.join(dirNow || path.dirname(target), path.basename(target)), null, protectedSet) : 'unknown';
  if (verdict) throw Object.assign(new Error('refused at the write'), { undoWhy: verdict === 'unknown' ? 'cannot-check' : 'protected' });
  const expected = rec && rec.dirReal ? rec.dirReal : path.dirname(target);
  if (!dirNow || dirNow !== expected) throw Object.assign(new Error('the folder changed before the write'), { undoWhy: 'moved' });
}
let beforeWrite = () => {};
function _setBeforeWriteForTests(f) { beforeWrite = typeof f === 'function' ? f : () => {}; }

let cannotCheckNow = false;   // the last keep's state, so the log says when it starts AND when it ends
function isCredential(abs, st, cred) { return credentialVerdict(abs, st, cred) !== null; }
/* Worked out once for a caller that checks many paths; null when it cannot be (each check then says 'unknown'). */
function credentialSet() { try { return require('./setup-assistant').boardCredentialPaths(); } catch { return null; } }
/* Review 12: keep runs before every agent edit, so the set is reused for SET_TTL_MS rather than worked out each time.
   The set's file and folder lists can be up to 2 s old (a world store or sender token made in that window is caught
   only by name until then); a change to the token-only list itself is seen at once (it is the cache key, with its
   path), up to a disk that keeps times only to the second. A failure is never cached. */
const SET_TTL_MS = 2000;
let setCache = { at: 0, key: '', set: null };
function cachedSet() {
  const now = Date.now();
  // The token-only list decides which folders are protected: any change to it (or it breaking) is seen at once.
  let listFile = '';
  try { listFile = require('./sendertoken').tokenOnlyFile(); } catch { listFile = ''; }
  let key = listFile + '|absent';
  try { const st = fs.statSync(listFile, { bigint: true }); key = listFile + '|' + st.size + ':' + st.mtimeNs + ':' + st.ino; } catch { /* absent */ }   // #9435: exact id
  if (setCache.set && setCache.key === key && now - setCache.at < SET_TTL_MS) return setCache.set;
  const set = credentialSet();
  setCache = set ? { at: now, key, set } : { at: 0, key: '', set: null };
  return set;
}

/**
 * Keep a copy of `file` as it is now, just before an edit. Never throws. { kept, because? }. A missing file is
 * recorded as not existing (an undo then moves the created file aside). Not kept: switch off, a path that is not
 * absolute or carries control characters, a session or folder that is not a Kosmos agent's, a link, a folder, a file
 * over MAX_BYTES, a file the token-only guard protects ('credential'), and anything while that set cannot be worked
 * out ('cannot-check').
 */
function keep(file, { cwd = '', session = '', now = Date.now(), onlyFor = null } = {}) {
  try {
    const sw = read();
    if (!sw.on) return { kept: false, because: 'off' };
    if (typeof file !== 'string' || !path.isAbsolute(file) || /[\x00-\x1f\x7f]/.test(file)) return { kept: false, because: 'not-absolute' };
    const who = agentFor(cwd, session, now);
    if (!who) return { kept: false, because: 'not-an-agent' };
    if (!ownedBy(onlyFor, who)) return { kept: false, because: 'not-yours' };
    const abs = path.resolve(file);
    /* #4491 review: ONE open, without following a final link, and every check and the read on that open file, so the
       path cannot be swapped (for a link or another file) between the check and the read. */
    let fd = null;
    let st = null;
    /* A link or anything but a plain file is refused BEFORE it is opened (opening a device can do something). */
    try {
      const l = fs.lstatSync(abs);
      if (l.isSymbolicLink()) return { kept: false, because: 'link' };
      if (!l.isFile()) return { kept: false, because: 'not-a-file' };
    } catch { /* absent: the open says so */ }
    try { fd = fs.openSync(abs, fs.constants.O_RDONLY | (NOFOLLOW || 0) | (NONBLOCK || 0)); }
    catch (err) {
      if (err.code === 'ELOOP' || err.code === 'EMLINK') return { kept: false, because: 'link' };
      if (err.code !== 'ENOENT') return { kept: false, because: 'unreadable' };
    }
    try {
      if (fd !== null) st = fs.fstatSync(fd);
      /* #9435: an exact id; a failed exact stat reads as could-not-check, as a failure inside the verdict does (review 1). */
      let verdict;
      try { verdict = credentialVerdict(abs, fd !== null ? fs.fstatSync(fd, { bigint: true }) : null); } catch { verdict = 'unknown'; }
      /* Review 6: a failure here stops every undo copy, so the log says when it starts and when it ends. */
      if ((verdict === 'unknown') !== cannotCheckNow) {
        cannotCheckNow = verdict === 'unknown';
        console.error(cannotCheckNow
          ? 'undo: Kosmos could not work out which files it must not copy (a protected-file list or folder could not be read), so no undo copies are kept until it can'
          : 'undo: Kosmos can check again which files it must not copy; undo copies are being kept again');
      }
      if (verdict) return { kept: false, because: verdict === 'unknown' ? 'cannot-check' : 'credential' };
      if (st && !st.isFile()) return { kept: false, because: 'not-a-file' };
      if (st && st.size > MAX_BYTES) return { kept: false, because: 'too-large' };
      return keepOpen(abs, fd, st, { cwd, session, now, who });
    } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
  } catch {
    return { kept: false, because: 'failed' };
  }
}

/* The rest of keep, on the file keep opened (fd null: the file does not exist yet). */
function keepOpen(abs, fd, st, { cwd, session, now, who }) {
  try {
    let dirReal = '';
    try { dirReal = fs.realpathSync(path.dirname(abs)); } catch { dirReal = ''; }
    mkdirPrivate(blobsDir());
    let hash = null;
    if (st) {
      const buf = fs.readFileSync(fd);   // the file checked above, never the path again
      hash = sha(buf);
      const blob = path.join(blobsDir(), hash);
      /* #5434 slice 13: the kept copy is flushed before it is renamed into place, and a copy already there is trusted
         only if it still hashes to its name. Before, existence was enough, so a copy a crash had left zero-filled was
         never rewritten: Undo would skip that file forever (it checks the hash before restoring, never restores
         zeros), and the person's version kept here was lost. */
      // A copy that cannot be READ (other than missing) is trusted as before, not rewritten: on Windows a transient lock
      // would make the rewrite's rename fail and the keep report failed (review 2). Only a missing or WRONG copy is rewritten.
      let good = false;
      try { good = sha(fs.readFileSync(blob)) === hash; } catch (e) { good = !(e && e.code === 'ENOENT'); }
      if (!good) {
        /* A temp of its own (review 1): two keeps of the same content no longer share `<hash>.tmp`, where the second
           one's rename failed and its keep went unrecorded. It still ends in `.tmp`, so sweep collects a dead one. */
        const btmp = blob + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
        try {
          const bfd = fs.openSync(btmp, 'wx', 0o600);
          let pending = null;
          try { fs.writeFileSync(bfd, buf); flushOrThrow(bfd); } catch (e) { pending = e; throw e; }
          finally { try { fs.closeSync(bfd); } catch (e) { if (!pending) throw e; } }
          fs.renameSync(btmp, blob);
        } catch (e) { try { fs.unlinkSync(btmp); } catch { /* not made */ } throw e; }
        syncDir(blobsDir());
      }
    }
    const rec = { id: String(now).padStart(14, '0') + '-' + crypto.randomBytes(4).toString('hex'), path: abs, existed: Boolean(st),
      hash, at: new Date(now).toISOString(), agent: who, cwd: String(cwd || ''), session: String(session || ''),
      mode: st ? st.mode & 0o7777 : null, dirReal, mtimeMs: st ? st.mtimeMs : null };
    /* A torn last line (a crash mid-append) must not swallow this one too (review 2). */
    let lead = '';
    try { const fd = fs.openSync(indexFile(), 'r'); const size = fs.fstatSync(fd).size; const b = Buffer.alloc(1);
      if (size) { fs.readSync(fd, b, 0, 1, size - 1); if (b[0] !== 10) lead = '\n'; } fs.closeSync(fd); } catch { /* no index yet */ }
    fs.appendFileSync(indexFile(), lead + JSON.stringify(rec) + '\n', { mode: 0o600 });
    maybeSweep(now);
    return { kept: true };
  } catch {
    return { kept: false, because: 'failed' };
  }
}

/* Drop copies older than KEEP_DAYS and the blobs nothing references any more. At board start and at most daily. */
function maybeSweep(now) { if (now - lastSweep > 86400000) sweep(now); }
function sweep(now = Date.now()) {
  lastSweep = now;
  try {
    const cutoff = now - KEEP_DAYS * 86400000;
    const all = readIndex();
    const live = all.filter((r) => r.atMs >= cutoff);
    if (live.length !== all.length) {
      // #5434 slice 22: flushed before the rename, exact 0600: a zero-filled index would lose every kept copy's record,
      // so Undo could restore nothing, and the next sweep would delete every blob as unreferenced.
      require('./securewrite').writeSecret(indexFile(), live.map(({ atMs, ...r }) => JSON.stringify(r)).join('\n') + (live.length ? '\n' : ''), 0o600, { atomicOnly: true });
    }
    /* #5434 slice 22: when the index yields no record, "nothing is kept" is only true if the file is really empty or
       absent. Two other states looked identical and deleted every kept copy as unreferenced (review 1 sharpened both):
       - the index CANNOT BE READ (EACCES, EIO, a directory in its place): its records are intact and will read again,
         so every copy is still restorable. Never collect then.
       - the index has content but no parsable record (zero-filled by a crash): those records are gone, so Undo can no
         longer restore those copies; they are kept until the first sweep after the next record is appended (sweeps run
         at board start and at most daily, so up to about a day), a window for recovery by hand, not a promise. Holding them forever would keep files nothing can restore.
       Dead `.tmp` blobs (a keep that died) are reaped either way. */
    let holdKept = false;
    if (!all.length) {
      let raw = '';
      try { raw = fs.readFileSync(indexFile(), 'utf8'); } catch (e) { if (!e || e.code !== 'ENOENT') holdKept = true; }
      if (raw.replace(/\s/g, '')) holdKept = true;
    }
    const used = new Set(live.map((r) => r.hash).filter(Boolean));
    for (const n of fs.existsSync(blobsDir()) ? fs.readdirSync(blobsDir()) : []) {
      const f = path.join(blobsDir(), n);
      let stale = !holdKept && !used.has(n) && !n.endsWith('.tmp');
      if (n.endsWith('.tmp')) { try { stale = now - fs.statSync(f).mtimeMs > 3600000; } catch { stale = false; } }   // a keep that died
      if (stale) { try { fs.rmSync(f, { force: true }); } catch { /* next sweep */ } }
    }
  } catch { /* the next sweep */ }
}

/* Every other task's holds for these agents: an edit inside one of them belongs to that task too. */
function otherHolds(agents, projectId, number) {
  const out = new Map(agents.map((a) => [a, []]));
  const receipt = require('./receipt');
  let all = [];
  try { all = require('./projects').readAll() || []; } catch { return out; }
  for (const proj of all) {
    for (const t of (proj && proj.tasks) || []) {
      if (proj.id === projectId && t.number === number) continue;
      const closed = Date.parse(receipt.closedAtOf(t));
      const holds = receipt.holdsFrom(taskchat.read(proj.id, t.number), Number.isFinite(closed) ? closed : Date.now());
      for (const a of agents) if (holds[a]) out.get(a).push(...holds[a]);
    }
  }
  return out;
}

/* #9435: the exact (bigint) lstat of `p` for credentialVerdict's identity check, when `had` says something is there. */
function exactLstat(p, had) {
  if (!had) return null;
  try { return fs.lstatSync(p, { bigint: true }); } catch { return null; }
}
/* What the file at `p` is now, for safety: 'file', 'missing', or 'other' (a link, a folder, anything else). */
function nowIs(p) {
  try { const st = fs.lstatSync(p); return st.isFile() ? { kind: 'file', st } : { kind: 'other', st }; }
  catch (err) { return { kind: err && err.code === 'ENOENT' ? 'missing' : 'other', st: null }; }
}

const CHOOSABLE = new Set(['shared', 'other-task', 'incomplete']);

/**
 * What undoing task `task` of project `projectId` would do, file by file: { ready, because?, files: [{ path, agent,
 * action: 'restore'|'move-aside', copyId, ok, why? }] }. `ok` false says why: not choosable ('not-a-file', 'moved',
 * 'gone', 'changed-since', 'copy-missing'), or choosable with care (CHOOSABLE). Reading only.
 */
function plan(projectId, task, { now = Date.now(), cred } = {}) {
  const protectedSet = cred !== undefined ? cred : credentialSet();   // once per plan, not per file
  const receipt = require('./receipt');
  const closedIso = receipt.closedAtOf(task);
  const closedAt = Date.parse(closedIso);
  if (!Number.isFinite(closedAt)) return { ready: false, because: 'open', files: [] };
  /* #7367: while the projects file cannot be read, task conversations keep every row (fails open), a deleted
     same-numbered task's edits included, so no undo is planned from them (apply plans through here too). The page hides
     the undo for a plan that is not ready, as for an open task; it comes back when the file reads. */
  if (!require('./projectborn').snapshot().ok) return { ready: false, because: 'stamps-unknown', files: [] };
  const holds = receipt.holdsFrom(taskchat.read(projectId, task.number), closedAt);
  // Checked again after the read, as receipt.js does: the stamps can go unknown between the two (a passing read error).
  if (!require('./projectborn').snapshot().ok) return { ready: false, because: 'stamps-unknown', files: [] };
  const holders = Object.keys(holds);
  if (!holders.length) return { ready: true, closedAt: closedIso, files: [] };
  const index = readIndex();
  const since = Date.parse(read().since);
  const others = otherHolds(holders, projectId, task.number);
  const inside = (spans, t) => spans.some((h) => t >= h.from && t <= h.to);
  const first = new Map();   // path -> { who, rec }: the copy before the agent's FIRST edit in its holds
  for (const rec of index) {
    if (!holders.includes(rec.agent) || !inside(holds[rec.agent], rec.atMs)) continue;
    const cur = first.get(rec.path);
    if (!cur || rec.atMs < cur.rec.atMs) first.set(rec.path, { who: rec.agent, rec });
  }
  const span = Object.values(holds).flat();
  const from = Math.min(...span.map((h) => h.from));
  const files = [];
  for (const [p, { who, rec }] of [...first.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    /* `shown`: the path inside the agent's folder, as the receipt shows it; a file outside it keeps its full path, so a
       short path never hides where a file is (Mona Lisa's design review). */
    let shown = p;
    try {
      const { canonicalOnDisk } = require('./trust');
      const folder = canonicalOnDisk(require('./create').workerDir(who));
      const rel = path.relative(folder, p);
      if (rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) shown = rel;
    } catch { shown = p; }
    const entry = { path: p, shown, agent: who, action: rec.existed ? 'restore' : 'move-aside', copyId: rec.id, at: rec.at, ok: true };
    const hold0 = Math.min(...holds[who].map((h) => h.from));
    const cur = nowIs(p);
    let dirReal = '';
    try { dirReal = fs.realpathSync(path.dirname(p)); } catch { dirReal = ''; }
    const flag = (why) => { if (entry.ok) { entry.ok = false; entry.why = why; } };
    // #4491 review: a credential or a Claude settings file is never restored or moved, whatever its record says.
    const verdict = protectedSet ? credentialVerdict(p, exactLstat(p, cur.st), protectedSet) : 'unknown';
    if (verdict) flag(verdict === 'unknown' ? 'cannot-check' : 'protected');
    else if (cur.kind === 'other') flag('not-a-file');
    /* No folder recorded (the file was created in a folder that did not exist yet): its folder must still be exactly
       the path it was named by, not a link to somewhere else (review 2). */
    else if (rec.dirReal ? (dirReal && dirReal !== rec.dirReal) : (dirReal && dirReal !== path.dirname(p))) flag('moved');
    else if (cur.kind === 'missing') flag('gone');   // created and since removed, or deleted after: never brought back
    else if (cur.st.mtimeMs > closedAt + CHANGED_SLACK_MS) flag('changed-since');
    else if (rec.existed && !fs.existsSync(path.join(blobsDir(), rec.hash || '-'))) flag('copy-missing');
    else if (index.some((r) => r.path === p && r.atMs >= from && r.atMs <= closedAt && !holders.includes(r.agent))) flag('shared');
    else if (index.some((r) => r.path === p && r.agent === who && inside(holds[who], r.atMs) && inside(others.get(who) || [], r.atMs))) flag('other-task');
    /* The first copy may not be from before the agent's first edit (review 2): the switch went on after the agent began,
       the file had already changed inside the hold when its first copy was made (a late or missed keep, a command's
       change), or the hold is older than the copies kept. */
    else if (!Number.isFinite(since) || since > hold0 || (rec.existed && Number.isFinite(rec.mtimeMs) && rec.mtimeMs > hold0)
      || hold0 < now - KEEP_DAYS * 86400000) flag('incomplete');
    files.push(entry);
  }
  return { ready: true, closedAt: closedIso, savedRoot: savedRoot(), files };   // savedRoot: where a moved file goes, said on the page
}

/* Move a file aside, across volumes too (review 2: rename fails between disks): copy, check it arrived whole, then
   remove the original. If anything differs the original stays where it was. */
function moveAside(from, to) {
  try { fs.renameSync(from, to); return; } catch (err) { if (!err || err.code !== 'EXDEV') throw err; }
  try { fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); }
  catch (err) { if (err && err.code !== 'EEXIST') { try { fs.unlinkSync(to); } catch { /* not made */ } } throw err; }   // no half copy left behind (review 3), never someone else's file (review 4)
  if (sha(fs.readFileSync(from)) !== sha(fs.readFileSync(to))) { try { fs.unlinkSync(to); } catch { /* left */ } throw new Error('copy differs'); }
  /* #5434 slice 13: the copy is flushed before the original is deleted, or a crash could leave the only copy as zeros. */
  try { flushPath(to); syncDir(path.dirname(to)); syncDir(path.dirname(path.dirname(to))); }   // and the new folder's own entry (review 1)
  catch (err) { try { fs.unlinkSync(to); } catch { /* left */ } throw err; }
  fs.unlinkSync(from);
}

/**
 * Undo the chosen files of a closed task. Redoes the plan and acts only on chosen files that are ok, or choosable with
 * care and chosen. Each file's current version is saved first; the copy is written beside the file and renamed into
 * place (never through a link). Returns { done, skipped: [{ path, why }], savedIn }.
 */
function apply(projectId, task, paths, { now = Date.now() } = {}) {
  if (!read().on) return { done: [], skipped: [], because: 'off' };
  const protectedSet = credentialSet();   // once per undo, not per file
  const p = plan(projectId, task, { now, cred: protectedSet });
  if (!p.ready) return { done: [], skipped: [], because: p.because };
  const chosen = new Set(Array.isArray(paths) ? paths : []);
  const byId = new Map(readIndex().map((r) => [r.id, r]));
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');   // one folder per undo
  const savedIn = path.join(savedRoot(), stamp);
  const done = [];
  const skipped = [];
  for (const f of p.files) {
    if (!chosen.has(f.path)) continue;
    if (!f.ok && !CHOOSABLE.has(f.why)) { skipped.push({ path: f.path, why: f.why }); continue; }
    let atWrite = null;
    try { atWrite = fs.lstatSync(f.path, { bigint: true }); } catch { atWrite = null; }   // #9435: exact id
    const verdictNow = protectedSet ? credentialVerdict(f.path, atWrite, protectedSet) : 'unknown';   // again, with its identity now
    if (verdictNow) { skipped.push({ path: f.path, why: verdictNow === 'unknown' ? 'cannot-check' : 'protected' }); continue; }
    const rec = byId.get(f.copyId);
    const cur = nowIs(f.path);
    if (!rec || cur.kind === 'other') { skipped.push({ path: f.path, why: 'not-a-file' }); continue; }
    try {
      beforeWrite(f.path, 'start');                        // tests only: change the world at exactly this point
      folderStillSafe(f.path, rec, protectedSet);          // before anything is written or saved aside (review 6)
      mkdirPrivate(savedIn);
      const keepAs = path.join(savedIn, sha(Buffer.from(f.path)).slice(0, 16) + '-' + path.basename(f.path));
      if (f.action === 'move-aside') {
        if (cur.kind !== 'file') { skipped.push({ path: f.path, why: 'gone' }); continue; }
        beforeWrite(f.path, 'move');                       // tests only
        folderStillSafe(f.path, rec, protectedSet);       // again right before the move (review 19), as restore does
        moveAside(f.path, keepAs);                         // the created file, moved aside: never deleted
      } else {
        /* The kept copy must still be what was kept, and the current version must be saved whole, before anything is
           written (review 3). */
        const blobPath = path.join(blobsDir(), rec.hash);
        if (sha(fs.readFileSync(blobPath)) !== rec.hash) { skipped.push({ path: f.path, why: 'copy-missing' }); continue; }
        if (cur.kind === 'file') {
          fs.copyFileSync(f.path, keepAs, fs.constants.COPYFILE_EXCL);   // the current version, saved first; never over another save
          if (sha(fs.readFileSync(f.path)) !== sha(fs.readFileSync(keepAs))) throw new Error('save differs');
          // #5434 slice 13: on disk before the file it saves is replaced, its entry in this undo's new folder and that
          // folder's entry in the saved root too (review 1: the bytes alone can survive a crash with no name to find them).
          flushPath(keepAs);
          syncDir(savedIn);
          syncDir(path.dirname(savedIn));
        }
        const tmp = path.join(path.dirname(f.path), '.kosmos-undo-' + crypto.randomBytes(6).toString('hex'));
        /* The temp's REAL place, taken before it is written: a folder swapped afterwards must not stop it being
           removed from where it really is (review 7). */
        let tmpReal = tmp;
        try { tmpReal = path.join(fs.realpathSync(path.dirname(tmp)), path.basename(tmp)); } catch { tmpReal = tmp; }
        try {
          fs.copyFileSync(blobPath, tmp, fs.constants.COPYFILE_EXCL);
          /* #5434 slice 13: flushed before the rename makes it the person's file, so a crash cannot leave their file
             at full length but zero-filled (#5431); the folder after it. A failed flush is caught below: the temp is
             removed and their file is left as it was. Before the chmod, while the temp is still writable. */
          flushPath(tmp);
          if (rec.mode != null) { try { fs.chmodSync(tmp, rec.mode); } catch { /* the content is what matters */ } }
          beforeWrite(f.path, 'rename');                   // tests only
          folderStillSafe(f.path, rec, protectedSet);       // again right before the rename (review 6)
          fs.renameSync(tmp, f.path);                      // replaces the entry itself: never writes through a link
          syncDir(path.dirname(f.path));
        } catch (err) {
          try { fs.unlinkSync(tmpReal); } catch { /* not made */ }   // never leave the old content beside the file (review 2)
          throw err;
        }
      }
      fs.writeFileSync(keepAs + '.json', JSON.stringify({ path: f.path, action: f.action, project: projectId, task: task.number }), { mode: 0o600 });
      done.push(f.path);
    } catch (err) {
      skipped.push({ path: f.path, why: (err && err.undoWhy) || 'failed' });
    }
  }
  if (done.length) taskchat.record(projectId, task.number, { kind: 'undone', files: done.length });
  return { done, skipped, savedIn: done.length ? savedIn : null };
}

module.exports = {
  isCredential, credentialVerdict, _setBeforeWriteForTests, read, setOn, keep, agentFor, ownedBy, tokenWriter, plan, apply, sweep, resetForTests, moveAside, MAX_BYTES, KEEP_DAYS, CHOOSABLE };
