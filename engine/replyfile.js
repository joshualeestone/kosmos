'use strict';
/**
 * A file an agent attaches to its reply to the person (#6726).
 *
 * Josh, 2026-10-20 09:03, to Mona Lisa: "any chance i can get the file here so i
 * can download it". `kosmos reply` was text only, so a finished file could reach
 * him only as a sentence saying where it was saved.
 *
 * 🔑 THE SAME ATTACHMENT A PERSON'S UPLOAD IS. The file is copied into the
 * attachment store (engine/attachments.js, scope 'agent', owner the agent's own
 * session) and the reply's row carries `attachments.rowFields`, so the page draws
 * the card it already draws for a person's file (pjAttachmentCards, on the agent's
 * row too) and the download is the existing GET /api/attachment/<id>. No new route.
 *
 * 🔑 A COPY, NEVER A PATH. The bytes are read once, here, and stored; the
 * agent's own file is never served. A later edit or delete of the original
 * cannot change what was sent.
 *
 * 🛑 ONLY THE AGENT'S OWN FILES. The card's own limit: a file directly in the
 * agent's Files folder (engine/dmfiles.js filesDir, the one the page lists), or
 * anywhere inside the folder of a project the agent is on. Decided on the REAL
 * path (every link followed), so a link that points out is judged by where it
 * lands. Refused as well, before anything is resolved: a relative path and a `..`
 * segment (said plainly, even when it would land inside). Refused after: anything
 * that is not a regular file (a folder, a device, a FIFO), a hidden name on the
 * way down from the root (a project's `.env` or `.git` is not something the
 * person asked for), a file inside a NESTED project the agent is not on, and a
 * file over the size a conversation carries (attachments.MAX_BYTES, the cap a
 * person's upload has), a file with a second name (a hard link), and a Files folder
 * that is itself a link (its target would become the root). Paths are compared in
 * their ON-DISK spelling (realpathSync.native, as projects.js reads project folders),
 * so a different case or Unicode form cannot slip a file past a nested project.
 * The route attaches only for a sender a token named (server.js /api/reply).
 *
 * ⚠️ THE WEAKEST POINT, stated: the containment check reads the real path, then
 * the file is opened by that path with O_NOFOLLOW and O_NONBLOCK, the given path is
 * resolved again and must still land on the same real path (review r2 finding 7), the
 * file now at that path must be the one the descriptor holds, and the open file must be
 * the one the check saw (device and inode, one name). That refuses a swapped last
 * component, and a single swap of a folder above the file between the check and the
 * open. It does not close a DOUBLE swap (a folder swapped, the file opened, the folder
 * swapped back before the re-reads): Node has no openat walk to hold each folder open.
 * The check is also only as good as the roots it is given: this user's processes can
 * write the projects list and the profiles it reads.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const attachments = require('./attachments');
const dmfiles = require('./dmfiles');
const projects = require('./projects');
const store = require('./store');
/* #7221: how Windows spells a path, read without touching the disk (engine/winpath.js). */
const { isNoFileNamespace, isNamespaceSpelling, isLongDrivePath, isDevicePart, isNetworkSpelling, driveOf, followableLinkTarget, shareOf, asShareSpelling, isPlainShare, isLocalVolumeSpelling, asDrivePath, writtenInside, sameWrittenPath, mayHold } = require('./winpath');
/* #7232: which drive letters are network drives, and their shares, learned without contacting a server. */
const windrives = require('./windrives');

/* #7232: a path written on a drive letter, spelled on the share that letter maps to (Z:\x\y on \\srv\s is \\srv\s\x\y). */
function onShareOf(share, p) {
  return path.win32.join(share, asDrivePath(p).slice(2) || '\\');
}
/* #7232: where `p` is when it is written on ANOTHER computer: { share } (its share spelling, or null when the share of
   its mapped drive is not known, so where it is cannot be named), or null when it may be on this computer, or when the
   drive table is unknown (then everything is as before #7232). A plain \\host\share whose host may be this computer
   (windrives.isThisComputer) is on this computer; so is a mapped drive whose share is on this computer. */
function elsewhereOf(p) {
  if (!windrives.known()) return null;
  if (isNetworkSpelling(p)) {
    if (!shareOf(p)) return null;   // a namespace that names no share: as before
    const unc = asShareSpelling(p);
    return windrives.isThisComputer(windrives.hostOf(unc)) ? null : { share: unc };
  }
  const place = windrives.placeOf(driveOf(p));
  return place && place.remote ? { share: place.share ? onShareOf(place.share, p) : null } : null;
}
/* #7232 review 3 finding 3: whether an agent's recorded folder is on ANOTHER computer, by its spelling or by where the
   links on its way lead (C:\Users\x\work written locally, with C:\Users\x\work or a folder above it a link onto a share
   or a dead mapped drive: its kept paths' stat followed that link and stalled every local attach). Placed as another
   agent's project folder is (otherFolderSkip, lstat and readlink only), and true only when where it leads is NAMED and
   is not this computer; anything else (a local folder, a dead link, a share that cannot be named) is read as before. */
function awayByLinks(spelled) {
  const away = elsewhereOf(spelled);
  if (away) return !!away.share;
  if (isNetworkSpelling(spelled) || !windrives.known()) return false;
  const skipped = otherFolderSkip(spelled, null, true);
  if (!skipped || skipped.kind !== 'share' || !skipped.leadsTo) return false;
  const there = elsewhereOf(skipped.leadsTo);
  return !!(there && there.share);
}

/* The type a stored file is described by, from its extension. The page words the
   card from it (pjFileWord) and the download carries it with nosniff, an attachment
   disposition and a sandbox, so a wrong guess costs only a word on the card. */
const TYPES = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.heic': 'image/heic', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac',
  '.txt': 'text/plain', '.md': 'text/markdown', '.markdown': 'text/markdown', '.csv': 'text/csv', '.log': 'text/plain',
  '.html': 'text/html', '.htm': 'text/html', '.json': 'application/json', '.yaml': 'application/yaml', '.yml': 'application/yaml',
  '.zip': 'application/zip', '.rtf': 'application/rtf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel', '.ppt': 'application/vnd.ms-powerpoint',
  '.pages': 'application/vnd.apple.pages', '.numbers': 'application/vnd.apple.numbers', '.key': 'application/vnd.apple.keynote',
};
function typeOf(name) {
  return TYPES[path.extname(String(name || '')).toLowerCase()] || 'application/octet-stream';
}

const CHANGED = 'that file changed while it was being attached; try again';
const CANNOT_READ = 'that file could not be read';
/* A hard link is the same file under a second name, which may be anywhere on the disk: the name in the
   agent's folder says nothing about where else it lives, so a file with more than one name is refused
   (review r1, finding 3, decided). A copy, not a link, is what the agent sends. */
const HARD_LINK = 'that file has another name somewhere else on this computer (a hard link), so it cannot be attached; attach a copy of it instead';
const NOT_YOURS = 'only a file directly in your Files folder, or inside the folder of a project you are on, can be attached';
/* #7221: the Windows refusals, said as what they are. */
const ON_NETWORK = 'that path is on another computer on the network, or names a device, so it cannot be attached; copy the file into your Files folder and attach it from there';
const DEVICE_NAME = 'that name belongs to a Windows device, not a file, so it cannot be attached';
const STREAM = 'that names a part of a file (an alternate data stream) or a device, not a file, so it cannot be attached';
const TOO_MANY_LINKS = 'that path goes through too many links to follow, so it cannot be attached';
const LONG_FORM = 'write the file\'s path with its drive letter (C:\\...), not in the \\\\?\\ form, to attach it';
const UNREADABLE_LINK = 'that path goes through a link that cannot be followed, so it cannot be attached';
/* A link the walk found listed in its folder but could not lstat: a junction aimed at a share is one (Windows lets a
   junction name only a local volume, so it leads nowhere this computer can read). allowedRoot leaves such a folder of
   another agent unresolved (review 15 finding 1), as it does a link to a share. */
const DEAD_LINK = 'that path goes through a link that leads nowhere this computer can read, so it cannot be attached';
/* Another agent's project folder leads somewhere this cannot place (\Device\..., \\?\GLOBALROOT\..., a stream), so it
   may hold any file and every project file is refused until that row is fixed (review 26 finding 1). Said as what it
   is, so the board's owner can find the row; the Files folder still works. */
const OTHER_FOLDER_UNPLACED = 'another project\'s folder on this computer leads somewhere that cannot be checked, so no project file can be attached until that project\'s folder is fixed; copy the file into your Files folder and attach it from there';

/* The ON-DISK spelling, as projects.js resolveReal reads a project's folder: realpathSync.native,
   never the JS realpathSync, which keeps the caller's case and Unicode form. On a case-insensitive,
   normalization-insensitive disk (APFS by default) the JS one let /X/A/b/f dodge a nested project
   at /X/A/B, and refused a Files folder typed in another case (review r1, finding 1). */
let realpathForTests = null;   // a test's stand-in, to make the second resolution (after the open) answer differently
function realOf(p) {
  if (realpathForTests) return realpathForTests(p);
  return typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(p) : fs.realpathSync(p);
}
/* Review r3 finding 5: only a test may swap how paths resolve. Outside one this throws, so the seam cannot be
   turned on in a running board by anything that can require this module. Gated on store.isTestProcess, the same
   test-process answer store.js gates KOSMOS_ALLOW_REAL_ROOT on. */
function setRealpathForTests(fn) {
  if (!store.isTestProcess(process.env)) {
    throw new Error('setRealpathForTests is for tests only');
  }
  realpathForTests = typeof fn === 'function' ? fn : null;
}
function realOrNull(p) {
  try { return realOf(p); } catch { return null; }
}
function inside(root, real) {
  return real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

/**
 * The agent's Files folder as it is on disk, or null when it is not a plain folder of its own: a
 * Files folder that is a link (or sits under a link) would make the link's target the root, so a
 * Files pointing at ~/.ssh would send the key (review r1, finding 2). Kosmos makes the folder
 * itself, as a real folder beside the agent's instructions, so a link there is never ours.
 */
function filesRoot(sessionName, filesDir = dmfiles.filesDir(sessionName)) {
  if (!filesDir) return null;
  let lst;
  try { lst = fs.lstatSync(filesDir); } catch { return null; }
  if (lst.isSymbolicLink() || !lst.isDirectory()) return null;
  const real = realOrNull(filesDir);
  const parent = realOrNull(path.dirname(filesDir));
  if (!real || !parent || real !== path.join(parent, path.basename(filesDir))) return null;
  return real;
}

const KEPT_FOR_KOSMOS = 'that file is in a folder Kosmos keeps for itself or for its agents (its data, an agent\'s own folder, or .config or .ssh in the home folder), so it cannot be attached from a project';
const WIDE_PROJECT = 'that project\'s folder is the whole home folder, or holds Kosmos\'s own data or every agent\'s folder, so no file can be attached from it';
const HIDDEN_IN_HOME = 'that file is in a hidden folder of the home folder, or is a hidden file there, where settings and keys are kept, so it cannot be attached';
const IN_LIBRARY = 'that file is in the Library folder, where apps keep their data, so it cannot be attached; only iCloud Drive and cloud folders there can be';

/* Review r2 finding 1 (decided): a project is a folder an agent can adopt itself (`kosmos project create "x"
   <existing folder>`), or a person can make one at ~/work, so "a project you are on" alone would reach other
   agents' Files, the board token, the sender tokens and the person's uploads. allowedRoot below decides where a
   file may come from: DIRECTLY in the sender's Files folder, or under the deepest project that holds it, when that
   project is the sender's and the file is not under anything keptRoots lists, not in a hidden folder of home, and
   not in ~/Library outside the places people keep their files. Every comparison is by IDENTITY (review r4
   finding 1), never by how a path is spelled. */
function agentNames(sessionName, roster) {
  const names = new Set([String(sessionName)]);
  for (const c of Array.isArray(roster) ? roster : []) if (c && typeof c.sessionName === 'string' && c.sessionName) names.add(c.sessionName);
  try { for (const k of require('./status').createdKeys()) if (typeof k === 'string' && k) names.add(k); } catch { /* the roster alone */ }
  return names;
}
/* A folder or file by IDENTITY (device and inode), never by spelling (review r4 finding 1). realpathSync.native
   returns /System/Volumes/Data/Users/<me>/... unchanged, and that is the same folder as /Users/<me>/... (a macOS
   firmlink), so every rule here that compared strings could be stepped around by spelling. Null when it cannot
   be read. */
function idOf(p) {
  /* BigInt (#7221): NTFS file ids are 64-bit, and on the Windows box 434 of 2000 fresh files had one past 2^53, where a
     number ino loses its low bits; 19 pairs of DIFFERENT files then shared a dev:ino key. A wrong match here can put a
     file inside a project it is not in, or inside a folder Kosmos keeps. */
  try { const st = fs.statSync(p, { bigint: true }); return st.dev + ':' + st.ino; } catch { return null; }
}
/* The file and every folder above it, nearest first, each with its identity and its own name on disk. */
function chainOf(real) {
  const out = [];
  let cur = real;
  for (;;) {
    out.push({ p: cur, id: idOf(cur), name: path.basename(cur) });
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return out;
}
/* The identities of a folder and every folder above it: "does X contain this folder" is "is X's id in here". */
function aboveIds(p) {
  return new Set(chainOf(p).map((c) => c.id).filter(Boolean));
}

/* The roots the rules below name, each by identity, read once per call (the roots are environment-set, and a
   test or a world switch moves them).
   Kept wholesale: the data root, the legacy data root (AgentWorkforce, review r3 finding 2), the workers root
   (every created agent's folder), ~/.config and ~/.ssh.
   Kept piecemeal (review r4 finding 3, r5 finding 2): an agent whose folder is recorded OUTSIDE the workers root
   is a connected agent, and that folder is its own working folder, often a person's project. Only what Kosmos
   writes there is kept (KOSMOS_WRITES): its Files and Inbox, its launch log (start.log, create.logFile), and its
   brief under every runner's name with the backup instructions.js keeps beside it (<brief>.previous), since a
   runner switch leaves the old name's file behind. Every agent is listed: the sender, the roster the route hands
   in, and every agent created on this computer. With agents false (kosmos#11962) none is: sensitiveForFix judges
   them per file in agentKeptIn, and reads the full list only for a path that carries a kept name. */
const KOSMOS_WRITES = ['Files', 'Inbox', 'start.log'].concat(...['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'].map((b) => [b, b + '.previous']));
function keptRoots(sessionName, roster, { win = false, real = '', agents = true } = {}) {
  const home = process.env.AGENT_WORKFORCE_HOME || os.homedir();
  let legacy = null;
  try { legacy = store.dataRootFor(process.platform, home, process.env, store.LEGACY_APP); } catch { legacy = null; }
  const create = require('./create');
  const workers = create.workersDir();
  const workersId = idOf(workers);
  const named = [store.ROOT, workers, path.join(home, '.config'), path.join(home, '.ssh')];
  if (legacy) named.push(legacy);
  /* One pass over the agents, one folder each, and everything else derived from that folder: review r5 finding 3.
     #7232 B4: the folder is create.workerDir (what instructions.fileFor's dirname always was), not fileFor, which also
     read the agent's launch job (schtasks on a cold cache) for a brief name this never used. On Windows, for a LOCAL
     file, the recorded folder's SPELLING is read first, with no lstat: one on another computer (a share, or a mapped
     drive whose server is not this one) holds no file on this computer, so the agent is passed over without touching
     it. Only when the share is NAMED (review 1 finding 2): one the redirector did not name may be this computer. For a
     file on the network the attach has already reached a server, so every folder is read by identity as before (review
     2 finding 1: two shares of one server can reach one folder, \\nas\data\team and \\nas\team, which no spelling
     compare sees). */
  const fileLocal = win && !isNetworkSpelling(real);
  // kosmos#11962 item 2: agents false leaves the agents out (sensitiveForFix judges them per folder, agentKeptIn).
  for (const name of agents ? agentNames(sessionName, roster) : []) {
    let key;
    try { key = store.safeKey(name); } catch { continue; }
    if (fileLocal) {
      const spelled = create.recordedDirSpelling(key);
      if (spelled && awayByLinks(spelled)) continue;
    }
    let own = null;
    try { own = create.workerDir(key); } catch { own = null; }
    if (typeof own !== 'string' || !own) continue;
    if (workersId && aboveIds(own).has(workersId)) { named.push(own); continue; }   // a created agent: all of it
    for (const f of KOSMOS_WRITES) named.push(path.join(own, f));
  }
  const lib = path.join(home, 'Library');
  return {
    home,
    homeId: idOf(home),
    data: store.ROOT,
    dataId: idOf(store.ROOT),
    workers,
    workersId,
    libraryId: idOf(lib),
    mobileDocsId: idOf(path.join(lib, 'Mobile Documents')),
    cloudStorageId: idOf(path.join(lib, 'CloudStorage')),
    kept: new Set(named.map(idOf).filter(Boolean)),
    keptPaths: named,
  };
}

/* ~/Library is app data (Keychains, Cookies, browser profiles, Messages, Mail), refused except where a person keeps
   their own files, and so where a person's project can live (review r3 finding 2, r4 finding 4): iCloud Drive
   (Mobile Documents/com~apple~CloudDocs), an iCloud app's user-visible Documents (Mobile Documents/<container>/
   Documents, where an Obsidian vault in iCloud lives), and the File Provider clouds in CloudStorage (Dropbox, Google
   Drive, OneDrive). register.js (guardedSpelling) already treats Mobile Documents as a person's place. Any other
   part of a container (com~apple~Notes's own data) stays refused. Matched by identity, with the names below the
   matched folder read from the real path. */
function libraryOpen(chain, k, rootDepth) {
  const at = (id) => (id ? chain.findIndex((c) => c.id === id) : -1);
  if (at(k.cloudStorageId) > 0) return true;
  const md = at(k.mobileDocsId);
  if (md > 0) {
    const container = chain[md - 1];
    if (container.name === 'com~apple~CloudDocs') return true;
    /* Review r5 finding 4: a container's Documents opens only to a project inside that same container (its root at
       the container or below it), so a project at Mobile Documents or ~/Library opens no app's Documents. */
    if (md >= 2 && chain[md - 2].name === 'Documents' && rootDepth <= md - 1) return true;
  }
  return false;
}

function allowedRoot(sessionName, real, roster, given, { filesDir, projectList, win = false, onlyProject = null } = {}) {
  const chain = chainOf(real);
  const filesReal = filesRoot(sessionName, filesDir);
  if (filesReal && chain[1] && chain[1].id && chain[1].id === idOf(filesReal)) return { root: filesReal, files: true };   // files: kosmos#9836's refusal
  let all = projectList;
  if (!Array.isArray(all)) { try { all = projects.readAll(); } catch { all = []; } }
  /* #7221 review 1 finding 3: on Windows, a project folder written as a share (\\host\share, which any agent can
     register with `kosmos project create`) is resolved only when the file itself is on that same share: a share's
     real path cannot be a folder above a local file, nor above a file on another share, and resolving it is the SMB
     contact this guards (review 2 finding 3: a file on a mapped-drive project used to resolve every share-written
     project, other agents' included). */
  const fileShare = win ? shareOf(real) : null;
  /* Where in the file's chain a project folder is (0 the file itself, 1 its folder, ...), by identity, or -1. Each
     folder string is resolved at most once per attach (#7232: de-duplicated within ONE attach only; a verdict is never
     kept across attaches, so a folder made or a link swapped since is always seen). */
  const depthCache = new Map();
  const depthOf = (folder) => {
    if (depthCache.has(folder)) return depthCache.get(folder);
    let root = null;
    try { root = projects.folderState(folder).real; } catch { root = null; }
    const rid = root ? idOf(root) : null;
    const at = rid ? { root, rid, i: chain.findIndex((c, n) => n > 0 && c.id === rid) } : { i: -1 };
    depthCache.set(folder, at);
    return at;
  };
  // kosmos#9242 review 3: a room post counts only that room's own project as the agent's (onlyProject); a reply, every one.
  const listsMe = (p) => (p.agents || []).includes(sessionName) && (!onlyProject || p.id === onlyProject);
  const usable = (p) => p && typeof p.folder === 'string' && p.folder;
  /* #7232 B3: the agent's OWN projects first. None holding the file is a refusal (as it always was: the deepest
     project would then not be the agent's), said before any other agent's folder is touched, so an attach of a file in
     no project of the agent's never walks or resolves the board's other folders. A folder of the agent's own on
     another computer (a share, or a mapped drive whose server is not this one) cannot hold a file on this computer, so
     for a local file it is passed over unresolved; where that cannot be told (the table unknown, the share not named),
     it is resolved as before. */
  let best = null;
  for (const p of all) {
    if (!usable(p) || !listsMe(p)) continue;
    if (win && !fileShare && !isNetworkSpelling(real)) {
      const away = elsewhereOf(p.folder);
      if (away && away.share) continue;
    }
    const at = depthOf(p.folder);
    if (at.i < 0) continue;
    if (!best || at.i < best.depth) best = { root: at.root, rid: at.rid, depth: at.i, mine: true };
  }
  if (!best) return null;
  /* Projects of OTHER agents left unresolved below. A nested project the agent is not on exists to keep its files
     from the outer project's agents, so skipping it must not let the outer project answer instead (review 5 finding
     1): after the loop, a skipped one whose folder may hold the file refuses the attach. */
  const skippedOthers = [];
  for (const p of all) {
    if (!usable(p) || listsMe(p)) continue;
    /* Only ANOTHER agent's project folder is ever left unresolved, and only when it leads to a share. The agent's own
       folders are resolved as on main, a share among them included: the person chose that share (review 11 finding
       2). Another agent's folder written as a share (any agent can register one) is resolved only for a file on that
       same share; one written on a drive is walked first, by lstat and readlink (its \\?\C:\ and \\.\C:\ spellings
       read as the drive path they are), and left unresolved only when the walk says its links lead to a share (review
       3 finding 1). Every other folder, a local link the walk will not follow included, is resolved as on main, so
       identity decides; skipping those let a nested project's files through (review 11 finding 1). A folder written
       as a local volume (\\?\Volume{GUID}\) is walked like a drive path and resolved unless its links lead to a share
       (review 19 finding 1). */
    if (win) {
      const skipped = otherFolderSkip(p.folder, fileShare, !isNetworkSpelling(real));
      if (skipped) { skippedOthers.push(skipped); continue; }
    }
    /* A project of another agent nearer the file than every one of the agent's own is the deepest, and not the agent's:
       refused, as it always was. One at the SAME deepest folder changes nothing (review r7 finding 2): the agent is on
       that folder if ANY project there lists it, so the order projects.json happens to list them in never decides. */
    const at = depthOf(p.folder);
    if (at.i >= 0 && at.i < best.depth) return null;
  }
  const holds = skippedOthers.map((s) => skippedMayHold(s, given, real));
  if (holds.includes('held')) return null;
  if (holds.includes('unplaced')) return { refused: OTHER_FOLDER_UNPLACED };
  const k = keptRoots(sessionName, roster, { win, real });
  /* A project whose folder IS the home folder or CONTAINS it (/Users, /, the Data volume root), or holds the data
     root or the workers root, gives nothing (review r3 finding 3), wherever those roots live and however the folder
     is spelled. Two layers:
     - rootHolds (review r6 finding 1): for each ancestor A of the target's spelling, the target's path below A,
       joined onto the root, lands on the target itself. That is how /System/Volumes/Data holds /Users/<me> (its
       Users/<me> is home) without being any ancestor of home's spelling, and it holds the files outside home there
       too (Users/Shared, private/etc). It replaced the ancestor-id sets, which it covers (A's own id is the case of
       an empty path below A).
     - heldBelowRoot (review r5 finding 1): the target in the file's own chain at or below the root, where both share
       the file's spelling. Kept as a second layer for a spelling whose folder names below the root differ from the
       target's own (rootHolds joins the target's names); no such spelling is known on macOS. */
  const rootHolds = (target, targetId) => {
    if (!target || !targetId) return false;
    for (let a = target; ; a = path.dirname(a)) {
      if (idOf(path.join(best.root, path.relative(a, target))) === targetId) return true;
      if (path.dirname(a) === a) return false;
    }
  };
  const heldBelowRoot = (id) => {
    if (!id) return false;
    const at = chain.findIndex((c) => c.id === id);
    return at >= 0 && at <= best.depth;
  };
  if (rootHolds(k.home, k.homeId) || rootHolds(k.data, k.dataId) || rootHolds(k.workers, k.workersId)
    || heldBelowRoot(k.homeId) || heldBelowRoot(k.dataId) || heldBelowRoot(k.workersId)) return { refused: WIDE_PROJECT };
  if (chain.some((c) => c.id && k.kept.has(c.id))) return { refused: KEPT_FOR_KOSMOS };
  const hidden = hiddenRefusal(given, chain, best.depth, k);
  if (hidden) return { refused: hidden };
  if (k.libraryId && chain.some((c, n) => n > 0 && c.id === k.libraryId) && !libraryOpen(chain, k, best.depth)) return { refused: IN_LIBRARY };
  return { root: best.root };
}

/* Whether allowedRoot leaves ANOTHER agent's project folder unresolved, and if so where its walk says it leads; null
   when the folder is resolved as on main. Left unresolved: a folder written as a share other than the file's; a
   folder whose links lead to a share (or toward one this cannot name); a dead junction; a chain longer than Windows
   follows. `leadsTo` is the share path a link to a plain share names (the rest of the folder's path joined on), so a
   skipped folder is judged by where it goes, never by its own spelling alone (review 16 finding 1). */
function otherFolderSkip(folder, fileShare, fileLocal) {
  /* Only the namespaces on winpath's allow-list hold no files (a pipe, a mailslot, a DOS device: \\.\pipe\..., \\.\COM1):
     such a folder leads nowhere, so it cannot make another agent's attach refuse (reviews 12 and 23). Any other
     namespace that names no share may name a drive (\\?\GLOBALROOT\...), so it stays unknown and fails closed. */
  const holdsNoFiles = (p) => isNetworkSpelling(p) && !shareOf(p) && isNoFileNamespace(p);
  if (isNetworkSpelling(folder)) {
    if (fileShare && shareOf(folder) === fileShare) return null;
    if (holdsNoFiles(folder)) return { folder, kind: 'nowhere', leadsTo: null };
    return { folder, kind: 'share', leadsTo: shareOf(folder) ? asShareSpelling(folder) : null };
  }
  let leadsTo = null;
  let leadsNowhere = false;
  const noteShare = (cur, to, rest) => {
    if (shareOf(to)) leadsTo = asShareSpelling(path.win32.resolve(asShareSpelling(to), ...rest));
    else if (holdsNoFiles(to)) leadsNowhere = true;
    return false;
  };
  /* A folder written as a local volume (\\?\Volume{GUID}\...) is walked too: it is on this computer, but a link below
     its root can still lead to a share (review 19 finding 1), so the volume spelling is accepted where the walk meets
     it and its parts are lstat'd like a drive path's. */
  /* #7232 B1: for a LOCAL file, each path the walk reaches (the folder as written, then where each link leads) is
     placed by the drive table before any of its parts is read (its lstat walk and its realpath were the contact that
     stalled an attach on a dead server): on a mapped drive of another computer it leads to that drive's share, judged
     by where it leads as a link to that share is (null when not named: 'unplaced', fail closed). For a file on the
     network the attach has already reached a server, so the folder is walked and resolved by identity as before
     (review 2 finding 1: two shares of one server can reach one folder, which no spelling compare sees). A letter the
     table calls absent is walked and resolved as before (review 1 finding
     4): the table can be a minute old (subst made since), and a drive root that really is missing fails at once with no
     server to contact, so skipping it saved nothing and could let a nested folder's files through. */
  const onPath = (reached) => {
    if (isLocalVolumeSpelling(reached)) return null;
    const why = winSpellingRefusal(reached, null);
    if (why) return why;
    const place = fileLocal ? windrives.placeOf(driveOf(reached)) : null;
    if (place && place.remote) { leadsTo = place.share ? onShareOf(place.share, reached) : null; return ON_NETWORK; }
    return null;
  };
  const walked = walkLinks(asDrivePath(folder), onPath, 0, noteShare);
  if (walked === ON_NETWORK) return { folder, kind: leadsNowhere ? 'nowhere' : 'share', leadsTo };
  if (walked === DEAD_LINK || walked === TOO_MANY_LINKS) return { folder, kind: 'nowhere', leadsTo: null };
  /* Anything else is resolved as on main, CANNOT_READ included (review 17 finding 3, kept on purpose): lstat refusing
     (EACCES) makes realpath refuse too; readlink fails only for a reparse point Node does not read as a link (a cloud
     placeholder, deduplication, a WSL link), and Win32 does not follow those to another path, so the realpath stays
     on this computer. Leaving such a folder unresolved instead would judge a nested project by spelling alone. */
  return null;
}
/* Whether a project folder of another agent left unresolved may hold the file, erring toward yes. By its own spelling
   first (winpath.mayHold). Then by where it leads: one that leads nowhere holds nothing; one that leads to another
   computer cannot hold a file on this one, and holds a file on a share when the file is under the share it leads to,
   whatever the server is called, or when where it leads cannot be named (review 16 finding 1).
   It answers 'held' when the folder may hold the file, 'unplaced' when it may only because where it leads cannot be
   placed at all, and null when it cannot hold it. allowedRoot says the two refusals differently (review 26 finding 1):
   an agent refused because one project row on the board cannot be placed is told that, not that the file is not in
   a project of its own. */
function skippedMayHold(skipped, given, real) {
  /* A folder written in a namespace that is not a drive, a share or a local volume: mayHold answers yes for it
     whatever the file, so its yes says nothing about the file. */
  const unplaceable = !driveOf(asDrivePath(skipped.folder)) && !shareOf(skipped.folder) && !isLocalVolumeSpelling(skipped.folder);
  if (mayHold(skipped.folder, given, real)) return unplaceable ? 'unplaced' : 'held';
  if (skipped.kind === 'nowhere') return null;
  /* A destination that cannot be named may be anywhere, this computer included, so it may hold any file (review 22
     finding 1: a link to \??\Global\C:\... had been read as "another computer" and a local file let through). */
  if (!skipped.leadsTo) return 'unplaced';
  if (!isNetworkSpelling(real)) return null;
  return mayHold(skipped.leadsTo, real, real) ? 'held' : null;
}

/* #7226: rule 1 below, found by IDENTITY. The spelling test (given starts with home) misses the same folder spelled
   another way: a different case on a case-insensitive Mac volume (/users/<name>/.aws), or home reached through a link.
   So walk the path as given, one component at a time, and find the component that IS home (device and inode, links in
   the prefix followed, as the open will follow them); a dot name in what comes after it is hidden in home. The dot test
   is on the names as given, which is the point of rule 1: the name the file was reached through. No home id, or a
   prefix that cannot be read: nothing found here, and the spelling test above still applies. */
function givenHiddenUnderHome(given, homeId) {
  if (!homeId) return false;
  /* Review 1: only what follows the root (on Windows the drive or the \\server\\share is the root, and splitting the whole
     path walked it twice and matched nothing); a backslash separates only where it is a separator (on a Mac it is part
     of a name); and a "." segment is no name (as path.relative read it before). */
  const root = path.parse(given).root;
  const parts = given.slice(root.length).split(path.sep === '\\' ? /[\\/]/ : /\//).filter((seg) => seg && seg !== '.');
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = path.join(cur, parts[i]);
    if (idOf(cur) === homeId) return parts.slice(i + 1).some((seg) => seg.startsWith('.'));
  }
  return false;
}

/* The three hidden-name rules, in one place, for a PROJECT file only (review r6 finding 2): allowedRoot calls it after
   the Files early return, so an agent's own Files folder that sits under a dot folder (some runners keep their agents
   there) is not refused for it.
   1. The path AS GIVEN (review r5 finding 5), before any link is followed: a hidden name under home, so ~/.aws that is
      a link into a non-hidden dotfiles folder is refused by the name it was reached through. What none of these sees:
      a project rooted at that dotfiles folder, reaching the same file by its real, non-hidden path.
   2. The REAL path under home (review r3 finding 1): a hidden name anywhere between home and the file, whatever the
      project root (~/.aws, ~/.gnupg, ~/.kube, ~/.docker, a dotfile in home itself).
   3. Below the project root: a hidden file, or a file in a hidden folder of the project (.env, .git). */
function hiddenRefusal(given, chain, rootDepth, k) {
  const home = k.home;
  if (given.startsWith(home + path.sep) && path.relative(home, given).split(path.sep).some((seg) => seg.startsWith('.'))) return HIDDEN_IN_HOME;
  if (givenHiddenUnderHome(given, k.homeId)) return HIDDEN_IN_HOME;
  const h = k.homeId ? chain.findIndex((c) => c.id === k.homeId) : -1;
  if (h > 0 && chain.slice(0, h).some((c) => c.name.startsWith('.'))) return HIDDEN_IN_HOME;
  if (chain.slice(0, rootDepth).some((c) => c.name.startsWith('.'))) return 'a hidden file, or a file in a hidden folder, cannot be attached';
  return null;
}

/* #7221: on a Windows board, a path is refused by how it is spelled and where its links point BEFORE the first
   realpath, because resolving is itself the contact. Measured on the Windows box (2026-10-26): realpathSync.native
   on a symlink to \\<unroutable host>\share stalled 21 s on an SMB attempt (the board's event loop with it), while
   lstat and readlink on the same link answered in 0 ms and touch nothing past the link itself. So:
   1. The spelling: a \\ or // start (a share, or the \\?\ and \\.\ device namespaces), a colon past the drive
      (an alternate data stream, or COM1:), a last part that is a DOS device name (NUL, COM1.txt), and a drive
      letter that none of the agent's roots (its Files folder, its projects) is on, since a mapped drive is a share
      under a letter. None of these is a file the agent was asked to hand over, so each is refused without a look.
      One exception, the person's own choice: a plain \\host\share path written inside a project folder of the
      agent's that is itself written as that share (review 3 finding 2), as it attached on main.
   2. The links: each part of the path is lstat'd; a link's target is read (readlink) and followed only when it is a
      drive path or a relative one (an allow-list), part by part. Only then is the path resolved.
   3. The real path, once resolved: a network path or a device name there is refused too (a second guard), except
      for a file written inside one of the agent's own project folders, since a project may live on a share.
   And allowedRoot, which resolves every project folder to judge containment, resolves a folder written as a share
   only for a file on that same share (review 1 finding 3, review 2 finding 3), and walks a folder written on a
   drive by rule 2 first, skipping one whose links leave for a share (review 3 finding 1).
   ⚠️ What this does not close (review 1 finding 3, named): (a) a link swapped to point at a share between a walk
   and the realpath after it (the first one, and readOwn's second, which runs the walk again just before it): the
   realpath may already have made the contact, and for a file written inside one of the agent's project folders the
   open is not refused either (a project's files may be share paths by design); everywhere else the open is
   refused; (b) the OTHER folders an attach resolves to judge containment. #7232 narrowed this: a folder on a
   mapped drive of another computer (engine/windrives.js, the drive table, learned without contacting a server) is
   no longer walked or resolved, nor is an agent's recorded folder there for a local file, and another agent's
   folders are not touched at all unless one of the agent's own projects holds the file. Still open: a letter
   remapped between table refreshes (a remote letter that became local inside the window, up to 120 s when a refresh
   fails, is the one narrow fail-open), a mount the table calls local that is not (WinFsp, cloud drives), the table unknown (all as before),
   the cost on local disks still growing with the number of projects, and the folders Kosmos
   itself made (the Files folder and its parent, each agent's folder, ~/.ssh, ~/.config), which a person or a
   process of this user would have to replace with a link to a share; (c) a share is
   matched by how it is WRITTEN (review 4 finding 2): a project written \\fileserver\x whose real path reads
   \\10.0.0.5\x (or a DFS path, or another name for the server) is not matched to its files, which are then refused,
   where main matched by identity. Write the project folder as Windows resolves it; (d) a link that IS one of the
   agent's project folders is followed onto a share only when the walk reaches it as written: a project written
   C:\work\proj where C:\work is itself a link (to D:\work) is met as D:\work\proj, does not match, and its share
   files are refused, where main attached them (the safe direction; write the project folder as it resolves);
   (e) an AGENT can make the board contact a share it names: register a project at \\host\share (kosmos project
   create), then attach from it, since a share project is the one place a share path is allowed. Project create
   resolves the folder already, so the contact happens there first; refusing it here would close nothing. Closing it
   belongs at project create (#7229). */
/* The agent's roots: `drives`, the letters every root is written on or reaches through its own links, and `folders`, the
   agent's own project folders (on a drive letter, or a plain share). A project may live on a share, written as a
   mapped drive (projects.js opens "a Z:\ record whose realpath is \\server\share") or as \\server\share itself; that
   is the person's own choice of folder, and those files attached on main. So a file written inside one of these
   folders may be on a share: winSpellingRefusal lets a \\host\share spelling through only there (review 3 finding 2),
   and winRealRefusal a share real path only there (review 1 finding 2, narrowed in review 2 finding 2 from the bare
   drive letter, which on a box with Files and projects all on C: let every attach through). The agent's Files folder
   is one of these folders too: a CONNECTED agent's Files sits beside its own working folder, which may be on a
   mapped drive or a share, and those files attached on main (review 17 finding 1). One asymmetry, so a later reader
   does not "fix" it: `ownShareProject`'s link-follow exemption in winLinkRefusal gates on projectFolders, NOT folders,
   because a Files folder that is itself a drive-written link to a share is never legitimate (#7250). */
function agentRoots(sessionName, filesDir, projectList) {
  const drives = new Set();
  const folders = [];          // every folder of the agent's, Files included: rule 1's share exception
  const projectFolders = [];   // the project folders alone: the second guard's exemption (Files has its own)
  const walkFrom = [];
  const addDrivePath = (p) => { drives.add(driveOf(p)); walkFrom.push(asDrivePath(p)); };
  let filesFolder = null;
  if (typeof filesDir === 'string' && driveOf(filesDir)) { addDrivePath(filesDir); filesFolder = filesDir; }
  else if (typeof filesDir === 'string' && shareOf(filesDir)) filesFolder = asShareSpelling(filesDir);
  if (filesFolder) folders.push(filesFolder);
  for (const p of projectList) {
    if (!p || typeof p.folder !== 'string' || !(p.agents || []).includes(sessionName)) continue;
    const d = driveOf(p.folder);
    if (d) addDrivePath(p.folder);
    /* A share written \\?\UNC\host\share is read as \\host\share (review 12 NIT). A local volume written without a
       letter adds nothing here: its files named by a drive path on a drive no other root reaches are refused, the safe
       direction (named in the plan). */
    if (d) projectFolders.push(p.folder);
    else if (shareOf(p.folder)) projectFolders.push(asShareSpelling(p.folder));
  }
  folders.push(...projectFolders);
  /* `cache` is an object every copy of these roots shares (winLinkRefusal works on a copy), so the roots' links are
     walked once per attach, the readOwn recheck included (review 24 finding 1). */
  return { drives, folders, projectFolders, filesFolder, walkFrom, cache: { reached: null } };
}
/* Whether a root is on drive `d`, as written or through its own links. A root written on C: may live on D: through a
   junction or link on its way (C:\Users\me\work -> D:\work), and a path the walk follows onto D: is then judged on D:,
   as it was by identity on main (review 4 finding 1). The roots' links are walked only when the written drives do not
   answer, and once per attach (review 5 finding 2): a file directly in Files never touches a project folder, which may
   be on a mapped drive whose server is down. ⚠️ Named (review 6 finding 2): a path on a drive no root is written on
   (any caller of /api/reply can name Q:\x) does walk the agent's OWN roots, so one of its own projects on a mapped
   drive whose server is down stalls that attach, as any attach of a file in that project already would. */
function rootReaches(roots, d) {
  if (roots.drives.has(d)) return true;
  const cache = roots.cache || (roots.cache = { reached: null });
  if (!cache.reached) {
    cache.reached = new Set();
    for (const f of roots.walkFrom || []) drivesReached(f, cache.reached);
  }
  return cache.reached.has(d);
}
/* Add to `out` the drive `p` is written on and every drive its links lead to, followed as winLinkRefusal follows
   them (lstat and readlink, the allow-list of targets, at most MAX_HOPS links). Stops quietly where the walk would
   refuse or cannot read: a root it cannot walk adds only the drives seen so far. */
function drivesReached(p, out) {
  walkLinks(p, (reached) => {
    const d = driveOf(reached);
    if (!d) return 'not on a drive';   // stops the walk; why is not needed here
    out.add(d);
    /* #7232 B5: a root on a mapped drive of another computer, or on a letter no drive has, is not walked: its letter is
       what it reaches, and lstat'ing its parts is the contact a dead server stalls. Stopping early only ever reaches
       fewer drives, which refuses more. */
    const place = windrives.placeOf(d);
    if (place && (place.absent || place.remote)) return 'not walked';
    return null;
  });
}
function readProjects() {
  let all = [];
  try { all = projects.readAll(); } catch { all = []; }
  return Array.isArray(all) ? all : [];
}
/* Whether `given` is a plain \\host\share path written inside one of the agent's own folders that is itself written as
   a share (a project, or a connected agent's Files): the person's own choice of share (rule 1's one exception). */
function inOwnShareFolder(given, roots) {
  return !!roots && isPlainShare(given) && roots.folders.some((f) => isPlainShare(f) && writtenInside(given, f));
}
/* The refusal for a Windows path by its spelling alone, or null. Called before anything touches the path. `roots`
   is the agent's (agentRoots); null when the path is a project folder being checked, with no owner to compare. */
function winSpellingRefusal(given, roots) {
  const share = isNamespaceSpelling(given) || isNetworkSpelling(given);   // \\..., and an NT \??\UNC\... too (review 21 NIT)
  /* A local drive path written in its long form (\\?\C:\, \\.\C:\, \??\C:\) is refused too, as main never had to: the
     rules below compare spellings (a hidden folder of home, a project folder), and it does not start the way they do.
     It is said as what it is, not as a network path or a stream (review 13 NIT, review 18 NIT). */
  if (roots && (isLongDrivePath(given) || isLocalVolumeSpelling(given))) return LONG_FORM;   // a local volume too (review 24 NIT)
  /* Every \\ or // start is refused (a share, the \\?\ and \\.\ namespaces), but a plain \\host\share path written
     inside one of the agent's own share-written folders. */
  if (share && !inOwnShareFolder(given, roots)) return ON_NETWORK;
  if (given.indexOf(':', 2) >= 0) return STREAM;
  const parts = given.split(/[\\/]+/).filter(Boolean);
  if (parts.length && isDevicePart(parts[parts.length - 1])) return DEVICE_NAME;
  if (roots && !share) {
    const d = driveOf(given);
    if (!d || !rootReaches(roots, d)) return NOT_YOURS;
  }
  return null;
}
/* Why a link target that is not followed is refused. Local only when it names a local volume (an allow-list, as for
   the targets that are followed): anything else is said as "may reach another computer", ON_NETWORK, so allowedRoot
   leaves such another agent's folder unresolved and fails closed. A deny-list of share spellings missed the many ways
   the object manager reaches the share redirector (\??\Global\UNC\..., \??\GLOBALROOT\GLOBAL??\UNC\...,
   \Device\LanmanRedirector\..., WebDAV), whose realpath is the contact (review 14 finding 1). */
function unfollowedLinkRefusal(to) {
  return isLocalVolumeSpelling(String(to)) ? UNREADABLE_LINK : ON_NETWORK;
}
/* Follow the links in `p` by lstat and readlink only, and say why not if any of them leaves for the network, a
   device or a drive outside the roots. Null when the path may be resolved. A chain of more than MAX_HOPS links is
   refused. */
/* More than Windows itself follows (63 reparse points in one resolution): a path the walk gives up on, Windows cannot
   resolve either, so it holds no file and its realpath reaches no other computer (review 16). */
const MAX_HOPS = 64;
/* Reads the folder's names, so it is asked only after an lstat ENOENT (a missing part, usually a mistyped name). The
   name is matched in any case: a junction aimed at a share lstats ENOENT in EVERY case, so an exact match would let
   the same junction typed in another case through to realpath (review 7 finding 1). In a case-sensitive folder the
   cost is a mistyped case refused as an unfollowable link rather than "no file": the safe direction. */
function listed(p) {
  const name = path.win32.basename(p).toLowerCase();
  try { return fs.readdirSync(path.win32.dirname(p)).some((n) => n.toLowerCase() === name); } catch { return false; }
}
function winLinkRefusal(p, roots) {
  /* One link the walk follows that the allow-list would not: one of the agent's own project folders that is itself a
     link to a plain share (C:\x\proj -> \\host\share\proj), the person's choice of folder as a mapped drive is (review
     11 finding 2). The share it names is then treated as one of the agent's project folders for the rest of the walk,
     so the walk goes on down it and still refuses a link further down that leaves for another share (review 12
     finding 1). winRealRefusal later lets the share real path through as a project file. */
  const view = roots ? { ...roots, folders: roots.folders.slice() } : null;
  const ownShareProject = (linkPath, to) => {
    /* #7250: projectFolders, not folders. A share-written PROJECT folder is the person's own choice (a project may
       live on a share), but the Files folder is one Kosmos always makes as a real folder, so a Files folder that is
       itself a drive-written link to a share is never legitimate: filesRoot refuses it anyway. Gating on folders
       (Files included) let that link be followed onto the share, so the walk contacted the share (its lstat, then
       realOf) before that refusal. projectFolders excludes Files, so such a link is refused unresolved (ON_NETWORK),
       with no SMB contact (reviews 25, 26, 28). */
    if (!view || !isPlainShare(to) || !roots.projectFolders.some((f) => !!driveOf(f) && sameWrittenPath(linkPath, f))) return false;
    view.folders.push(to);
    return true;
  };
  return walkLinks(p, (reached) => winSpellingRefusal(reached, view), 0, ownShareProject);
}
/* The one link walk (review 9 finding 2: drivesReached had its own copy). Each path the walk reaches, the given one and
   then each followed link's resolved path, is shown to `onPath` before its parts are read; a sentence from onPath, or
   from the walk itself, stops it and is returned. Null: the walk reached the end with nothing refused. */
function walkLinks(p, onPath, hops = 0, acceptLink = null) {
  if (hops >= MAX_HOPS) return TOO_MANY_LINKS;
  const why = onPath(p);
  if (why) return why;
  const root = path.win32.parse(p).root;
  const parts = p.slice(root.length).split(/[\\/]+/).filter(Boolean);
  let cur = root;
  for (let i = 0; i < parts.length; i++) {
    cur = path.win32.join(cur, parts[i]);
    let lst;
    try { lst = fs.lstatSync(cur); } catch (err) {
      /* ENOENT: missing, or a junction aimed at a share (Windows lets a junction name only a local volume), which
         lstats ENOENT and readlinks EINVAL while its folder lists it as a link (measured 2026-10-26). So the folder is
         asked, a local read: an entry under that name is a link this walk cannot follow, refused rather than handed
         to realpath; no entry is really missing, and the realpath that follows says so. Any other error (EACCES,
         EPERM) is a part that cannot be read, said as that (review 1 finding 4). */
      /* A part missing here ends the walk: the realpath that follows answers ENOENT for it. A part made between this
         walk and that realpath (a link to a share, say) is never walked: the swap window the header names as (a). */
      if (!err || err.code !== 'ENOENT') return CANNOT_READ;
      return listed(cur) ? DEAD_LINK : null;
    }
    if (!lst.isSymbolicLink()) continue;
    let to;
    try { to = fs.readlinkSync(cur); } catch { return CANNOT_READ; }
    const target = followableLinkTarget(to);
    if (target === null) {
      if (!acceptLink || !acceptLink(cur, to, parts.slice(i + 1))) return unfollowedLinkRefusal(to);
      return walkLinks(path.win32.resolve(to, ...parts.slice(i + 1)), onPath, hops + 1, acceptLink);
    }
    const next = path.win32.resolve(path.win32.dirname(cur), target, ...parts.slice(i + 1));
    return walkLinks(next, onPath, hops + 1, acceptLink);
  }
  return null;
}
/* Where the agent's Files folder really is. Read with the real realpath, never the test seam, which stands in for the
   FILE's resolution: the folder's own location is a fact about the agent, not part of the swap a test simulates. */
function filesFolderReal(filesFolder) {
  try { return fs.realpathSync.native(filesFolder); } catch { return ''; }
}
/* The second guard. A share real path is let through for a file written inside one of the agent's project folders,
   and for one written inside its Files folder only when that folder ITSELF resolves to a share (a connected agent
   working on a mapped drive or a share, review 17 finding 1): a Files folder on this computer keeps the guard, so a
   path swapped onto a share between the walk and the realpath is still refused before the open. */
function winRealRefusal(real, given, roots) {
  if (isNetworkSpelling(real)) {
    const inProject = roots.projectFolders.some((f) => writtenInside(given, f));
    const inSharedFiles = !inProject && !!roots.filesFolder && writtenInside(given, roots.filesFolder)
      && isNetworkSpelling(filesFolderReal(roots.filesFolder));
    if (!inProject && !inSharedFiles) return ON_NETWORK;
  }
  if (isDevicePart(path.win32.basename(real))) return DEVICE_NAME;
  return null;
}

/* kosmos#11958: no fix for a file the agent should not be pointed at copying: a dot name anywhere on the path as given
   or on the real one (round 5: a .git, a .password-store, a backup volume's .ssh), a Library folder (a person's own
   outside its clouds, another person's, the computer's), the computer's System, ProgramData or Windows folder, AppData
   on Windows outside Temp, any project's folder, and whatever keptRoots keeps (Kosmos's data, the legacy folder too,
   the agents' folders). Kept places that still get one: the agent's own Files below its top (a subfolder), and, for a
   reply to the person only, a file directly in another agent's Files folder (the card's own case; a room post would
   hand it to the room). Anything that cannot be judged counts as sensitive.
   kosmos#11962: the agents' part of what keptRoots keeps is read in full only for a path carrying a kept name; otherwise
   agentKeptIn judges it per folder. RESIDUAL: a connected agent's kept name linked OUT of its folder to a target of
   another name, attached by the target's own path, gets the fix (it did not on main). */
const SYSTEM_TOPS = new Set(['system', 'programdata', 'windows']);
function sensitiveForFix(sessionName, given, real, roster, win, projectList, { ownFiles = '', onlyProject = null } = {}) {
  try {
    const chain = chainOf(real);
    const k = keptRoots(sessionName, roster, { win, real, agents: false });
    // Round 5 W1: a dot name ANYWHERE, on the path as given (a `.env` that links to a plain file) or on the real one.
    const dotted = (n) => { const t = String(n); return t.startsWith('.') && t !== '.' && t !== '..'; };
    if (chain.some((c) => dotted(c.name)) || given.split(/[\\/]/).some(dotted)) return true;
    if (hiddenRefusal(given, chain, 1, k)) return true;
    // Round 5 W1: any Library but the person's own (judged below), and the computer's own system folders, by name.
    // Round 6 nit: only a Library where macOS keeps one, at the top (/Library) or in a home (Users/<name>/Library).
    const sysLibrary = (n) => chain[n].name === 'Library' && chain[n].id !== k.libraryId
      && (n === chain.length - 2 || (!!chain[n + 2] && chain[n + 2].name === 'Users'));
    if (chain.some((c, n) => n > 0 && sysLibrary(n))) return true;
    /* Round 6 nit: on Windows, any AppData (another person's too). Round 7 BLOCKER: only one NEARER the file than a Temp
       it is in (the person's own, or this process's os.tmpdir()), since every Temp folder is itself inside an AppData. */
    const temps = win ? [idOf(path.join(k.home, 'AppData', 'Local', 'Temp')), idOf(os.tmpdir())].filter(Boolean) : [];
    const cut = win ? chain.findIndex((c) => !!c.id && temps.includes(c.id)) : -1;
    if (win) {
      const below = cut < 0 ? chain : chain.slice(0, cut);
      if (below.some((c) => String(c.name).toLowerCase() === 'appdata')) return true;
    }
    const top = chain.length >= 2 ? chain[chain.length - 2] : null;
    if (top && SYSTEM_TOPS.has(String(top.name).toLowerCase())) return true;
    // Round 4 W: a file in ANY project folder is refused here only because the agent is not on that project (or a nested
    // one it is not on holds it), so a copy would carry it past that guard.
    if (inAnyProject(given, real, win, projectList, k)) return true;
    const within = (id) => !!id && chain.some((c) => c.id === id);
    // Infinity: no project root, so no app's Documents in iCloud counts as open.
    if (within(k.libraryId) && !libraryOpen(chain, k, Infinity)) return true;
    // Round 3 W1: on Windows, AppData is app data as ~/Library is on a Mac, and has no dot to be caught as hidden.
    // By identity, so a home AppData reached through a junction counts too. Round 4 BLOCKER and round 8 nit: except
    // inside the same Temp folders as above, where %TEMP% is, as /tmp gets the fix on a Mac.
    // kosmos#11962 item 3: by position, as the name rule above: refused unless a Temp is NEARER the file than this AppData
    // (a junctioned AppData with TEMP set at or above its target was offered the fix).
    if (win) {
      const appId = idOf(path.join(k.home, 'AppData'));
      const ai = appId ? chain.findIndex((c) => c.id === appId) : -1;
      if (ai >= 0 && (cut < 0 || cut >= ai)) return true;
    }
    let agentKept = agentKeptIn(sessionName, roster, chain, win, real, k.workersId);
    /* Review 3: a kept name an agent links OUT of its folder (a brief linked to a shared repo's CLAUDE.md, a Files on
       another disk) is seen only by the full list, which reads every agent's names. Read it only when the file or a
       folder above it carries one of those names, as given or on the real path (review 4: GEMINI.md linked to a repo's
       instructions.md), so a plain refusal still reads none. */
    const keptName = (n) => KEPT_NAMES.has(String(n).toLowerCase());
    if (chain.some((c) => keptName(c.name)) || given.split(/[\\/]/).some(keptName)) {
      agentKept = new Set([...agentKept, ...keptRoots(sessionName, roster, { win, real }).kept]);
    }
    const keptHere = (id) => !!id && (k.kept.has(id) || agentKept.has(id));
    if (!chain.some((c) => keptHere(c.id))) return false;
    // Round 5 nit: a file in a subfolder of the agent's OWN Files is its own, and the copy only moves it up.
    const ownId = ownFiles ? idOf(ownFiles) : null;
    if (ownId && chain.some((c, n) => n > 1 && c.id === ownId)) return false;
    if (onlyProject) return true;   // Round 5 W2: a colleague's Files file, posted to a room, reaches the room.
    const files = chain[1];
    const agentFiles = !!files && files.name === 'Files' && (keptHere(files.id) || (!!k.workersId && !!chain[3] && chain[3].id === k.workersId));
    return !agentFiles;
  } catch { return true; }
}

/* kosmos#11962 item 2: what keptRoots keeps for the agents, judged against this one file's chain. Only an agent whose
   folder is in the chain has its KOSMOS_WRITES names read, so a plain refusal reads no agent's names. Returns the kept
   ids found in the chain. A kept name that links OUT of the agent's folder is not followed here; sensitiveForFix reads
   the full list for a file whose path carries a kept name. */
const KEPT_NAMES = new Set(KOSMOS_WRITES.map((f) => f.toLowerCase()));
function agentKeptIn(sessionName, roster, chain, win, real, workersId) {
  const found = new Set();
  const create = require('./create');
  const at = new Map();
  chain.forEach((c, n) => { if (c.id && !at.has(c.id)) at.set(c.id, n); });
  const fileLocal = win && !isNetworkSpelling(real);
  for (const name of agentNames(sessionName, roster)) {
    let key;
    try { key = store.safeKey(name); } catch { continue; }
    if (fileLocal) {
      const spelled = create.recordedDirSpelling(key);
      if (spelled && awayByLinks(spelled)) continue;
    }
    let own = null;
    try { own = create.workerDir(key); } catch { own = null; }
    if (typeof own !== 'string' || !own) continue;
    const oid = idOf(own);
    const n = oid ? at.get(oid) : undefined;
    if (n === undefined || n < 1) continue;
    if (workersId && aboveIds(own).has(workersId)) { found.add(oid); continue; }   // a created agent: all of it
    for (const f of KOSMOS_WRITES) {
      const id = idOf(path.join(own, f));
      if (id && at.has(id) && at.get(id) < n) found.add(id);
    }
  }
  return found;
}

/* Whether any project's folder, whoever is on it, holds the file, by spelling only (round 5 W3): advice spends no
   I/O, so a refusal never resolves another agent's folder (#7232 B3), a dead mount or a share. The file is judged
   both as given and by its real path. A project folder spelled through a link elsewhere is missed (a known gap). */
function inAnyProject(given, real, win, projectList, k) {
  let all = projectList;
  if (!Array.isArray(all)) all = projects.readAll();
  const P = win ? path.win32 : path;
  /* Round 6 W2: folder names compare as the file system does, case and Unicode form aside, and macOS's /private
     (where /tmp, /var and /etc really are) is dropped, so a project recorded as /tmp/x still holds /private/tmp/x/f. */
  const norm = (x) => {
    let r = P.resolve(String(x)).normalize('NFC').toLowerCase();
    if (!win && (r === '/private' || r.startsWith('/private/'))) r = r.slice('/private'.length) || '/';
    return r;
  };
  const under = (folder, x) => { const rel = P.relative(folder, x); return !!rel && !rel.startsWith('..') && !P.isAbsolute(rel); };
  const spots = [norm(given), norm(real)];
  /* Round 6 W1: a project at or above home, the data root or the workers root gives nothing (WIDE_PROJECT), so it guards
     nothing a copy could pass, and counting it would take the fix away for every file. */
  const wide = [k && k.home, k && k.data, k && k.workers].filter(Boolean).map(norm);
  for (const p of all) {
    if (!p || typeof p.folder !== 'string' || !p.folder) continue;
    const f = norm(p.folder);
    if (wide.some((w) => w === f || under(f, w))) continue;
    if (spots.some((x) => under(f, x))) return true;
  }
  return false;
}

/* kosmos#11958: what to do about NOT_YOURS, naming the agent's own Files folder. A sentence of its own beside `because`,
   so NOT_YOURS stays one fixed string. No copy command on any platform: a suggested one can write through a link at the
   destination (into ~/.ssh, say), copy a file onto itself, and reads differently in each shell. */
function copyFix(filesDir) {
  return 'To attach it, copy it into your Files folder first (' + filesDir + '), then attach the copy.';
}

/**
 * Copy one of the agent's own files into the attachment store.
 * Returns { ok: true, rec } (rec as attachments.save returns it) or { ok: false, because }, with `fix` beside a
 * NOT_YOURS for a file that resolved and is not in a sensitive place (kosmos#11958).
 */
/* kosmos#9242: `scope` and `owner` say where the copy is kept: the agent's own reply ('agent', its session, the default)
   or a room post ('project', the project's id, where the room's attachments live, so the room draws and serves it as a
   person's upload to that room). Which files may go is decided exactly the same way either way, and the daily total is
   the agent's own in both (the copy keeps `from`, the sending agent). */
function attach(sessionName, given, { roster, platform = process.platform, scope = 'agent', owner = sessionName, onlyProject = null } = {}) {
  if (scope !== 'agent' && scope !== 'project') return { ok: false, because: 'that is not a place a file can be kept' };
  if (typeof given !== 'string' || !given || given.includes('\0')) return { ok: false, because: 'name the file to attach by its path' };
  if (!path.isAbsolute(given)) return { ok: false, because: 'give the full path of the file to attach' };
  if (given.split(/[\\/]/).includes('..')) return { ok: false, because: 'a path with .. in it cannot be attached; give the file\'s own full path' };
  const win = platform === 'win32';
  /* Read once on Windows and handed on: an attach still reads each agent's instructions path once (r5-3), and the
     projects list once (review 1 finding 6). Elsewhere allowedRoot reads both itself, as before. */
  const filesDir = win ? dmfiles.filesDir(sessionName) : undefined;
  const projectList = win ? readProjects() : undefined;
  const roots = win ? agentRoots(sessionName, filesDir, projectList) : null;
  if (win) {
    const why = winLinkRefusal(given, roots);
    if (why) return { ok: false, because: why };
  }
  let real;
  try { real = realOf(given); } catch (err) {
    return { ok: false, because: err && err.code === 'ENOENT' ? 'there is no file at ' + given : CANNOT_READ };
  }
  if (win) {
    const why = winRealRefusal(real, given, roots);
    if (why) return { ok: false, because: why };
  }
  let st;
  /* BigInt, so readOwn compares the open file with this one by its exact id (#7221; see idOf). */
  try { st = fs.statSync(real, { bigint: true }); } catch { return { ok: false, because: CANNOT_READ }; }
  if (st.isDirectory()) return { ok: false, because: 'that is a folder; attach one file at a time' };
  if (!st.isFile()) return { ok: false, because: 'that is not an ordinary file, so it cannot be attached' };
  if (Number(st.nlink) > 1) return { ok: false, because: HARD_LINK };
  const size = Number(st.size);
  const where = allowedRoot(sessionName, real, roster, given, { filesDir, projectList, win, onlyProject });
  /* kosmos#9242 review 3: a room post reaches the room's other agents, not only the person, so a file from another of the
     agent's projects would hand that project's files to members who are not on it. Said plainly when that is the reason. */
  // Review 4: only when another of its projects would really take the file (a root, not a refusal of its own), so a
  // `.env` there is not told it is "another project". RESIDUAL, stated: on Windows another of its projects on an
  // unnamed network folder can make a file in the room's own folder refused as unplaced (the safe direction, as any
  // other agent's such folder already does).
  const elsewhere = !where && onlyProject ? allowedRoot(sessionName, real, roster, given, { filesDir, projectList, win }) : null;
  if (elsewhere && elsewhere.root && !elsewhere.refused) {
    return { ok: false, because: 'that file is in another of your projects, and a message to a project can attach only from your Files folder or that project\'s own folder' };
  }
  if (!where) {
    let own = null;
    try { own = win ? filesDir : dmfiles.filesDir(sessionName); } catch { own = null; }
    // filesRoot: a Files folder that is a link, or not there as a plain folder, is nowhere to send a copy.
    // Round 4 nit: a file the copy would be refused for anyway (empty, over the size cap, or, round 5, over what is
    // left of today's allowance) gets no fix.
    const fits = () => { try { return allowance(sessionName).used + size <= DAILY_BYTES; } catch { return false; } };
    const offer = own && size > 0 && size <= attachments.MAX_BYTES && fits() && filesRoot(sessionName, own)
      && !sensitiveForFix(sessionName, given, real, roster, win, projectList, { ownFiles: own, onlyProject });
    return { ok: false, because: NOT_YOURS, ...(offer ? { fix: copyFix(own) } : {}) };
  }
  if (where.refused) return { ok: false, because: where.refused };
  if (size > attachments.MAX_BYTES) {
    // Review 5: "larger than", not its rounded size, which reads "100 MB" just past a 100 MB cap.
    return { ok: false, because: 'that file is larger than ' + attachments.MAX_WORDS + ', the most a conversation carries; tell them where it is saved instead' };
  }
  if (size === 0) return { ok: false, because: 'there is nothing in that file' };
  const day = allowance(sessionName);
  if (day.used + size > DAILY_BYTES) return { ok: false, because: overWords(day, size, where, real) };
  const name = path.basename(real);   // review r2 finding 5: the file's own name, not a link's (report.pdf -> notes.txt is notes.txt)
  try {
    /* #6734: copied across in chunks into the stored file, never held whole; a refused read leaves nothing stored. */
    const kept = attachments.saveFilled(scope, owner, { name, type: typeOf(name), by: 'agent', ...(scope === 'project' ? { from: sessionName } : {}) }, (out) => readOwn(real, st, given, out, { recheck: win ? () => winLinkRefusal(given, roots) : null }));
    if (!kept.ok) return kept;
    const rec = kept.rec;
    /* kosmos#9016: an agent is told to make it again, rather than handing a person a file that is not whole. */
    if (rec.incomplete === true) { attachments.discardStored(rec); return { ok: false, because: 'that file looks cut short: it is a zip-based file (a spreadsheet, a document, a zip) and its ending could not be found. If it opens for you, save it again as a new file and attach that, or tell them where it is saved instead; otherwise make it again' }; }
    ledgerAdd(sessionName, rec.id, Date.parse(rec.at), rec.size);
    return { ok: true, rec };
  } catch (err) {
    // #6734 review 13: a system error (it has a code) carries a path with the user's name; the agent gets the sentence.
    return { ok: false, because: (err && !err.code && err.message) ? String(err.message) : 'that file could not be kept' };
  }
}

/* O_NONBLOCK: a FIFO swapped in after the stat would otherwise block this open, and with it the
   board's event loop, until a writer came (review r1, finding 4). On a regular file it changes nothing. */
/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. Without them the
   identity checks in readOwn (the given path resolved again to the same real path, the file there and the open
   descriptor the same dev/ino as the checked file, an ordinary file with one name) still refuse a swapped link or
   FIFO on every platform; the kernel flags are a second guard where they exist. */
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const NONBLOCK = fs.constants.O_NONBLOCK;
const OPEN_FLAGS = fs.constants.O_RDONLY | (NOFOLLOW || 0) | (NONBLOCK || 0);

/**
 * The bytes of `real`, which must still be the file `st` described: opened without following a link
 * and without blocking, then checked to be that same ordinary file with one name. One byte past the
 * cap is read, so a file that grew since the stat is refused, not cut.
 * #6734: the bytes are written to the descriptor `out` as they are read, a chunk at a time, so a 100 MB
 * file is never held whole; the caller's store discards them on a refusal.
 * Returns { ok: true, size } or { ok: false, because }.
 */
const COPY_CHUNK = 1024 * 1024;
/* Whether two stats name one file. Exact when both carry BigInt ids (attach and readOwn's own reads do); a caller that
   passes number stats (a test, say) is compared as numbers, as before, with the precision those keep. */
function sameFile(a, b) {
  if (typeof a.ino === 'bigint' && typeof b.ino === 'bigint') return a.dev === b.dev && a.ino === b.ino;
  return Number(a.dev) === Number(b.dev) && Number(a.ino) === Number(b.ino);
}
/* `recheck` (#7221 review 21 finding 2): on Windows, the link walk again, run just before the given path is resolved a
   second time below, so a link swapped onto a share since the first walk is refused before that realpath, not after
   it. The window this leaves is only the walk-to-realpath gap the header names as (a). */
function readOwn(real, st, given, out, { recheck = null } = {}) {
  if (typeof given !== 'string' || !given) return { ok: false, because: CHANGED };   // required (review r6 finding 3)
  let fd = null;
  try {
    fd = fs.openSync(real, OPEN_FLAGS);
    /* Review r2 finding 7 (decided): the given path is resolved again once the file is open, and must still land
       on `real`. With the dev/ino compare below, a folder above the file swapped between the check and the open is
       caught too, not only the last component. */
    /* Once (review r6 finding 3): the descriptor's own facts, used for every check below. BigInt, so the identity
       compares below are exact (#7221; see idOf). */
    const open = fs.fstatSync(fd, { bigint: true });
    const openSize = Number(open.size);
    let again = null;
    if (recheck && recheck()) return { ok: false, because: CHANGED };
    try { again = realOf(given); } catch { again = null; }
    if (again !== real) return { ok: false, because: CHANGED };
    /* Review r3 finding 4: and the file at `real` now must be the one the descriptor holds. This narrows the
       window to a DOUBLE swap (swap a folder, open, swap it back before these reads); it does not close one, since
       Node has no openat walk that would hold each folder open on the way down. */
    let now = null;
    try { now = fs.statSync(real, { bigint: true }); } catch { now = null; }
    if (!now || !sameFile(now, open)) return { ok: false, because: CHANGED };
    if (!open.isFile() || !sameFile(open, st)) return { ok: false, because: CHANGED };
    if (Number(open.nlink) > 1) return { ok: false, because: HARD_LINK };
    const buf = Buffer.allocUnsafe(Math.min(openSize + 1, COPY_CHUNK));
    let n = 0;
    /* Review 2: never past one byte beyond the size measured, as before #6734, so a file that keeps growing costs at
       most that one byte, not a copy up to the cap. */
    const limit = Math.min(openSize, attachments.MAX_BYTES) + 1;
    while (n < limit) {
      const got = fs.readSync(fd, buf, 0, Math.min(buf.length, limit - n), n);
      if (got === 0) break;
      // Review 4: a failed write is the store's failure (a full disk, say), not the file's, and is said so.
      try { for (let w = 0; w < got;) w += fs.writeSync(out, buf, w, got - w); } catch { return { ok: false, because: 'Kosmos could not store a copy of that file' }; }
      n += got;
    }
    /* Exactly the size the descriptor said (review r7 finding 1): more is a file that grew, fewer one that shrank
       between the fstat and the read, which would otherwise be sent cut. */
    if (n > attachments.MAX_BYTES || n !== openSize) return { ok: false, because: CHANGED };
    return { ok: true, size: n };
  } catch {
    return { ok: false, because: CANNOT_READ };
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ }
  }
}

/* Review r1 finding 8 / r2 finding 4 (decided): at most this many bytes of reply attachments per agent in any
   24 hours: far above a day of handing a person what was made for them (#6734: two files at the 100 MB cap; kept
   at 200 MB when the cap rose from 25 MB, since this is a brake on a loop, not a measure of one file).
   ⚠️ A BRAKE AGAINST MISTAKES AND RUNAWAY LOOPS, NOT A SECURITY BOUND. The ledger is seeded from the store's
   records (`by: 'agent'`, never the person's uploads), and the store is writable by every process of this user,
   agents included, so an agent determined to send more can rewrite the records the seed reads. It stops an
   agent that sends the same file in a loop, not one that is trying to get past it.
   The total is kept in memory, per agent key, so no reply walks the store: the store is read once, the first time
   any reply asks (`seed`), and each attach adds to it; `discard` takes an unsent copy back off. */
const DAILY_BYTES = 200 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
let ledger = null;   // key -> Map(id -> { at, size })
function keyOf(sessionName) { try { return store.safeKey(sessionName); } catch { return null; } }
function seed(now = Date.now()) {
  ledger = new Map();
  /* kosmos#9242: an agent's copies on room posts live under 'project' (owner: the project), each keeping `from`, the
     agent; they count against that agent's total too, so a board restart cannot reset it. */
  for (const scope of ['agent', 'project']) {
    const base = path.join(attachments.ROOT, scope);
    let keys = [];
    try { keys = fs.readdirSync(base); } catch { continue; }
    for (const key of keys) {
      let ids = [];
      try { ids = fs.readdirSync(path.join(base, key)); } catch { continue; }
      for (const id of ids) {
        /* Review r6 finding 5: a record folder last changed more than a day ago cannot hold a copy from the last day,
           so the boot read skips it without parsing (a store keeps every upload ever made). */
        try { if (now - fs.statSync(path.join(base, key, id)).mtimeMs >= DAY_MS) continue; } catch { continue; }
        let rec;
        try { rec = JSON.parse(fs.readFileSync(path.join(base, key, id, 'record.json'), 'utf8')); } catch { continue; }
        if (!rec || rec.by !== 'agent' || !Number.isFinite(rec.size)) continue;
        const who = scope === 'agent' ? key : keyOf(rec.from);
        if (!who) continue;
        const at = Date.parse(rec.at);
        if (Number.isFinite(at) && now - at < DAY_MS) entriesFor(who).set(id, { at, size: rec.size });
      }
    }
  }
}
function entriesFor(key) {
  if (!ledger.has(key)) ledger.set(key, new Map());
  return ledger.get(key);
}
function ledgerAdd(sessionName, id, at, size) {
  const key = keyOf(sessionName);
  if (!key) return;
  if (!ledger) seed();
  entriesFor(key).set(id, { at: Number.isFinite(at) ? at : Date.now(), size });
}
/* kosmos#9836: what an agent has attached in the last 24 hours, what is left, and when each copy ages out, so it can
   see the allowance BEFORE a send instead of learning it from a refusal. Keyed as the ledger is (store.safeKey of the
   session name, which is also the agent token store's key: GET /api/attachments/allowance passes the token's key).
   The keys agree because sendertoken names its token file by store.safeKey(session name), the same call keyOf makes.
   One count for the command and the refusal, so the "left" one prints is the one the other enforces.
   `frees`: { at, size } per copy still counted, oldest first; `at` is when it stops counting. */
function allowanceOf(key, now = Date.now()) {
  const frees = [];
  let used = 0;
  if (key) {
    if (!ledger) seed(now);
    const held = ledger.get(key) || new Map();   // a read adds no entry for a key that has none; it drops expired ones, as attach does
    for (const [id, e] of held) {
      if (now - e.at >= DAY_MS) { held.delete(id); continue; }
      used += e.size;
      frees.push({ at: e.at + DAY_MS, size: e.size });
    }
  }
  frees.sort((a, b) => a.at - b.at);
  return { used, left: Math.max(0, DAILY_BYTES - used), limit: DAILY_BYTES, frees, now };
}
function allowance(sessionName, now = Date.now()) { return allowanceOf(keyOf(sessionName), now); }

/** When `size` more bytes would fit: `day.now` if they fit already, otherwise the moment enough older copies have aged
    out. A single file is at most attachments.MAX_BYTES, half the day, so it always fits once everything has aged out. */
function fitsAt(day, size) {
  let used = day.used;
  if (used + size <= day.limit) return day.now;
  for (const f of day.frees) {
    used -= f.size;
    if (used + size <= day.limit) return f.at;
  }
  return day.frees.length ? day.frees[day.frees.length - 1].at : day.now;
}

/* A time on this computer's clock, as HH:MM, "tomorrow" when it is; rounded UP to the minute, so the time said is one
   at which the copy has already stopped counting (17:20:30 is said 17:21, never 17:20). Every time here is within 24
   hours (and a minute, after rounding), so it is today or tomorrow. */
function clockWords(ms, now) {
  const d = new Date(Math.ceil(ms / 60000) * 60000);
  const n = new Date(now);
  const hhmm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? hhmm : hhmm + ' tomorrow';
}

const DAILY_WORDS = attachments.sizeWords(DAILY_BYTES);   // '200 MB', from the brake itself
const EDITIONS = 'Replies and room posts count together, and every file counts in full, a new edition of an earlier file too.';

/** `kosmos attachments` (kosmos#9836): the words both CLIs print, from allowanceOf. */
function allowanceText(day) {
  const w = attachments.sizeWords;
  if (!day.frees.length) return 'Attachments in the last 24 hours: none. You can attach up to ' + DAILY_WORDS + ' a day to your replies and room posts, and all of it is free now.\n' + EDITIONS;
  const first = day.frees[0];
  const last = day.frees[day.frees.length - 1];
  const next = day.frees.length === 1
    ? 'It frees at ' + clockWords(first.at, day.now) + ' (this computer\'s time).'
    : 'Next to free: ' + w(first.size) + ' at ' + clockWords(first.at, day.now) + '; all of it by ' + clockWords(last.at, day.now) + ' (this computer\'s time).';
  return 'Attachments in the last 24 hours: ' + w(day.used) + ' used of ' + DAILY_WORDS + ' a day, ' + w(day.left) + ' left.\n' + next + '\n' + EDITIONS;
}

/* The refusal past the day's allowance (kosmos#9836). It says how much is left, when this file would fit, and a way to
   hand it over that the person can use: they read Kosmos on a laptop or a phone, often through Kosmos+, where a path on
   this computer opens nothing. Whether they can download THIS file from the Files list or its project's page is asked
   of projects.resolveListedFile with the download route's own rules (listed mode), never assumed: a project's page
   lists only a few folders deep, and hides scratch names. Files' own attach root is its top level (allowedRoot), which
   the flat list shows, so maxDepth 0.
   KNOWN GAP (challenge iteration 3): the check is the list's RULES, not its length. The Files list and a project's page
   show the newest files first, up to a cap (AGENT_FILES_MAX_CAP, the project file cap, LIST_MAX_SCAN in a big folder),
   so an old file in a crowded folder passes and may sit past the end of what the page shows. The file being sent is
   usually one just made, at the top. */
function overWords(day, size, where, real) {
  const w = attachments.sizeWords;
  /* Challenge (rebase) iteration 1: both sizes are rounded, so a file just over what is left can read the same size as
     it; then the words say so rather than seem to refuse a file that fits. */
  const leftWords = w(day.left); const sizeWordsNow = w(size);
  const compare = leftWords === sizeWordsNow ? ' is left and this file is just over that' : ' is left and this file is ' + sizeWordsNow;
  const head = 'you have attached ' + w(day.used) + ' to your replies and posts in the last 24 hours, and an agent can attach up to ' + DAILY_WORDS + ' a day, so ' + leftWords + compare
    + '. It fits from ' + clockWords(fitsAt(day, size), day.now) + ' (this computer\'s time; kosmos attachments shows the day). ';
  let listed = false;
  try {
    const rel = path.relative(where.root, real).split(path.sep).join('/');
    listed = projects.resolveListedFile(where.root, rel, 'this folder', { listed: true, act: 'download', ...(where.files ? { maxDepth: 0 } : {}) }).ok === true;
  } catch { listed = false; }
  if (listed && where.files) return head + 'Until then: it is in your Files folder, which they can open from Files on your page in Kosmos wherever they read it, so tell them its name (a long list shows the newest first; if they cannot find it, send it once it fits)';
  if (listed) return head + 'Until then: it is in a project folder whose page lists it, which they can open in Kosmos wherever they read it, so tell them the project and the file\'s name (a long list shows the newest first; if they cannot find it, save a copy in your Files folder)';
  /* Challenge iteration 1: a name the list never shows (a dot-name, an Office ~$ file and the like, projects.isScratchName)
     stays off it wherever a copy goes, so the copy needs another name. */
  if (projects.isScratchName(path.basename(real))) return head + 'Until then: its name keeps it off the list Kosmos shows them, wherever it is saved. Save a copy in your Files folder under a plain name (not starting with a dot or ~$) and tell them that name';
  return head + 'Until then: where it is now, Kosmos does not list it for them, so its path would not help them. Save a copy directly in your Files folder and tell them its name';
}

/** Take back a stored copy whose reply was not kept, so nothing is left that no message carries. */
function discard(rec) {
  if (!rec || typeof rec.dir !== 'string' || !inside(attachments.ROOT, rec.dir)) return;
  try { fs.rmSync(rec.dir, { recursive: true, force: true }); } catch { /* best effort */ }
  // kosmos#9242: a room post's copy is owned by the project; the agent it counts against is `from`.
  const key = keyOf(rec.scope === 'project' ? rec.from : rec.owner);
  if (ledger && key && ledger.has(key)) ledger.get(key).delete(rec.id);
}

/* winSpellingRefusal is exported for engine/replyfile.win32-7221.test.js only; nothing else should call it (review 4
   NIT). The pure path rules it builds on are engine/winpath.js. */
/* Whether `root` holds `target` by identity, however either is spelled (allowedRoot's rootHolds; the firmlink case). */
function holds(root, target, targetId) {
  if (!target || !targetId) return false;
  for (let a = target; ; a = path.dirname(a)) {
    if (idOf(path.join(root, path.relative(a, target))) === targetId) return true;
    if (path.dirname(a) === a) return false;
  }
}
/* kosmos#9488: which project folders may be SEARCHED by name. `names`: every agent known here (created keys alone miss
   connected agents, and on Windows are empty). Returns { at, keep }:
   at(folder) -> { why, id, real, chain }: `why` null when it may be searched, `chain` its folder and all above it, by
     identity. The roots are an attach's (keptRoots), read once per search: refused is one that is, holds or is inside
     Kosmos's own data, the agents' folders, .config or .ssh; the home folder or wider; a hidden folder of home; the
     Library outside a person's clouds. 'away': on another computer, decided by spelling and links before anything is
     resolved.
   keep: the chains of what Kosmos keeps (a connected agent's Files, Inbox and the like, which can be inside a project). */
function searchFolders(names) {
  const win = process.platform === 'win32';
  const k = keptRoots('', (names || []).map((n) => ({ sessionName: n })), { win });
  const held = [k.home, k.data, k.workers, path.join(k.home, '.config'), path.join(k.home, '.ssh')].map((p) => ({ p, id: idOf(p), above: aboveIds(p) })).filter((h) => h.id);
  const keep = k.keptPaths.map(realOrNull).filter(Boolean).map(chainOf);
  const at = (folder) => {
    if (win) {
      if (isNetworkSpelling(folder)) return { why: 'away' };
      const away = elsewhereOf(folder);
      if ((away && away.share) || awayByLinks(folder)) return { why: 'away' };
    }
    let real = null;
    try { real = projects.folderState(folder).real; } catch { real = null; }
    const id = real ? idOf(real) : null;
    if (!id) return { why: 'unread' };
    const chain = chainOf(real);
    const why = () => {
      if (chain.some((c) => c.id && k.kept.has(c.id))) return 'kept';
      if (held.some((h) => h.above.has(id) || holds(real, h.p, h.id))) return 'wide';
      const h = k.homeId ? chain.findIndex((c) => c.id === k.homeId) : -1;
      if (h > 0 && chain.slice(0, h).some((c) => c.name.startsWith('.'))) return 'hidden';
      if (k.libraryId && chain.some((c) => c.id === k.libraryId) && !libraryOpen(chain, k, 0)) return 'library';
      return null;
    };
    return { why: why(), id, real, chain };
  };
  return { at, keep };
}
/* kosmos#9488: an agent's Files to search: filesRoot's, and nothing touched for an agent recorded on another computer. */
function searchFiles(name) {
  if (process.platform === 'win32') {
    let spelled = null;
    try { spelled = require('./create').recordedDirSpelling(store.safeKey(name)); } catch { spelled = null; }
    if (spelled && (isNetworkSpelling(spelled) || awayByLinks(spelled))) return null;
  }
  try { return filesRoot(name); } catch { return null; }
}

module.exports = { overWordsForTests: overWords, attach, discard, searchFolders, searchFiles, typeOf, readOwn, seed, allowance, allowanceOf, allowanceText, fitsAt, clockWords, setRealpathForTests, OPEN_FLAGS, DAILY_BYTES, NOT_YOURS, HARD_LINK, KEPT_FOR_KOSMOS, WIDE_PROJECT, HIDDEN_IN_HOME, IN_LIBRARY, ON_NETWORK, DEVICE_NAME, UNREADABLE_LINK, STREAM, LONG_FORM, TOO_MANY_LINKS, DEAD_LINK, OTHER_FOLDER_UNPLACED,
  winSpellingRefusalForTests: winSpellingRefusal, sensitiveForFixForTests: sensitiveForFix };
