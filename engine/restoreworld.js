'use strict';

/**
 * kosmos#5536 (E0.7, restore) slice 4b: the Kosmos a snapshot is restored into, and the restored agents LISTED, never
 * registered. Design: #5536 comment 6407859949; the enable path measured on comment 6408905798.
 *
 * A snapshot holds files only (engine/backuptick.js rootsFor: workers, projects, projects kept elsewhere, agent folders
 * kept elsewhere, transcripts), never Kosmos's own store. So a restore brings back no agent records, schedules or
 * memberships, and nothing here makes any: an agent comes back as a folder, stopped, until the person enables it on the
 * review screen (slice 4c), one at a time, through create.installJob. That call STARTS the agent (measured: enable then
 * bootstrap), which is why nothing in this module calls it.
 *
 *   prepareRestoreWorld   makes "Restored: <member>, <date> (<tag>)" with worlds.createWorld (#7181: <tag> from the
 *                         member's id), and a private, empty folder
 *                         inside it for engine/restoresink.js (createWorld pre-makes store, projects and workers, and
 *                         the sink needs an empty root)
 *   finishRestoreWorld    after a restore that succeeded and whose sink is closed: moves the restored `workers` and
 *                         `projects` into the world's own (a rename within the world folder, so one volume
 *                         unless something is mounted inside it, which then shows as a failed move)
 *   listRestoredAgents    the agent folders the review screen offers, each with why it cannot be enabled if it cannot,
 *                         and the files in it that run or load something when the agent starts
 *   isRestoredWorld       whether a world is one prepare made; the Mac supervisor asks it before an agent starts
 *                         and then hands the pane git's hooks and fsmonitor off (4c-1; Windows launch is Homer's)
 *
 * ⚠️ NOT REQUIRED BY worlds.js, and create.js only lazily, for the same reason as engine/worldimport.js: create freezes
 * store.ROOT at require.
 *
 * ⚠️ EVERY CALL IS SYNCHRONOUS. A listing can read up to MAX_BRIEF_TOTAL of briefs and thousands of entries, and run
 * git on project configs for about 22 s; a finish on Windows can wait seconds per rename. The 4c caller runs these off
 * the board's event loop, or one large restore stalls every other request: listRestoredAgentsInChild does it for a
 * listing, in a child process (not a worker thread, which shares this process's store root).
 */

const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('./store');
const worlds = require('./worlds');
const { TEMP_PREFIX } = require('./restoresink');

const RESTORE_DIR = 'restored';                  // inside the world folder; what was not moved stays here, and is shown
/* Inside the restore folder, one per finish run: `held-back-<random>`, made new each time, so a snapshot cannot
   supply it in advance (its root names are chosen by whoever made the backup). */
const HELD_PREFIX = 'held-back-';
/* In the world folder, which a snapshot never writes: what each finish run held back (so a rerun still names it), and
   the lock one finish holds while it runs. */
const HELD_RECORD = 'restore-held-back.json';
const FINISH_LOCK = 'restore-finishing';
/* Also in the world folder: the mark that this world was made by a restore. Agents started in it later must run git
   with hooks and fsmonitor off (projects keep their own .git), and isRestoredWorld is how any start path asks. */
const RESTORED_MARK = 'restored-world.json';
const MOVED = ['workers', 'projects'];           // the roots that become the world's own
const MAX_NAME_TRIES = 9;
const MAX_MEMBER_CHARS = 60;
const MAX_LISTED = 1000;
const BRIEFS = ['CLAUDE.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md'];
const MAX_BRIEF_BYTES = 512 * 1024;
const MAX_ENTRIES_READ = 4 * MAX_LISTED;          // entries read from any one folder; past it the listing says `more`
const MAX_BRIEF_TOTAL = 32 * 1024 * 1024;         // brief bytes read across one listing (one brief may run past it)
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);   // Windows: a scanner holding a just-written file
/* What in a folder a provider may read or run when it starts there: every dot-entry at its top (settings, hooks,
   skills, MCP servers, an environment file, any provider's own folder, git) except HARMLESS, and these plain names. */
const PLAIN_AT_START = ['CLAUDE.local.md', 'opencode.json', 'opencode.jsonc', 'node_modules'];   // compared folded, as APFS and NTFS open them
/* A git folder's config (core.fsmonitor, core.hooksPath) runs commands when git runs there, which a provider does as
   soon as an agent starts. So an agent folder holding one is not offered, and one in the workers folder blocks all. */
const GIT = '.git';
const HARMLESS = new Set(['.DS_Store']);   // Finder's own metadata, which no provider reads
/* Git also reads a folder as a repository with no .git at all: HEAD with objects and refs (a bare layout, accepted by
   default), or HEAD with a commondir file naming where they are. A top-level HEAD is therefore treated as git. */
const BARE = 'HEAD (git can read a folder holding it as a repository)';
const CUT = '(the folder holds more entries than were checked)';
const UNREADABLE = '(the folder could not be read)';
const GIT_WHY = 'git runs its settings here (hooks, fsmonitor) when an agent uses git in this folder';
/* Git settings that run nothing when git reads them, matched against git's own key names (section and name lowercased,
   a subsection as `*`). A repository's settings are read by git itself (gitSettingsOf); every key NOT here is named on
   the screen before Enable, since 4c-1 switches off only hooks and fsmonitor, and a filter, a textconv, a pager, an
   sshCommand, a credential helper or an include runs or loads something the moment the agent's git reaches it. Listing
   too much is the safe direction: an unknown key is shown, never passed. */
const GIT_PLAIN_KEYS = new Set([
  'core.repositoryformatversion', 'core.filemode', 'core.bare', 'core.logallrefupdates',
  'core.autocrlf', 'core.eol', 'core.safecrlf', 'core.quotepath',
  'core.abbrev', 'core.compression', 'core.checkstat', 'core.trustctime', 'core.untrackedcache', 'core.splitindex',
  'core.commitgraph', 'core.multipackindex', 'core.sparsecheckout', 'core.sparsecheckoutcone', 'core.longpaths',
  'core.whitespace',   // not protectNTFS, protectHFS, symlinks, ignoreCase or precomposeUnicode: they guard checkout paths
  'remote.*.url', 'remote.*.fetch', 'remote.*.push', 'remote.*.tagopt', 'remote.*.prune', 'remote.*.mirror',
  'branch.*.remote', 'branch.*.merge', 'branch.*.rebase', 'branch.*.pushremote', 'branch.*.vscode-merge-base',
  'user.name', 'user.email', 'pull.rebase', 'pull.ff', 'push.default', 'push.autosetupremote', 'fetch.prune',
  'init.defaultbranch', 'merge.ff', 'merge.conflictstyle', 'rebase.autostash', 'rebase.autosquash', 'rerere.enabled',
  'extensions.objectformat', 'extensions.worktreeconfig', 'extensions.preciousobjects', 'gc.auto', 'index.version',
  'feature.manyfiles', 'submodule.*.url', 'submodule.*.active', 'lfs.repositoryformatversion',
]);
const GIT_CONFIGS = ['config', 'config.worktree'];   // in a git folder; the second is read when extensions.worktreeConfig is set
const MAX_GIT_CONFIG_BYTES = 1024 * 1024;   // a hand-kept config is a few KB; past this it is named, not read
const MAX_GIT_KEYS_SHOWN = 20;   // per config file; past it one line says how many more
/* Keys git is known to act on (git's key, as plainKeyOf gives it). They are shown before any other unlisted key, so
   decoys cannot push one past the cap. Only an order: a key missing here is still shown, just not first. */
const GIT_RUNNER_KEY = new RegExp('^(core\\.(sshcommand|pager|editor|fsmonitor|hookspath|askpass|worktree|gitproxy|alternaterefscommand)$'
  + '|pager\\.|alias\\.|filter\\.|diff\\.external$|diff\\.\\*\\.(textconv|command)$|merge\\.\\*\\.driver$|credential|include'
  + '|url\\.\\*\\.(push)?insteadof$|submodule\\.\\*\\.update$|remote\\.\\*\\.(uploadpack|receivepack|vcs|proxy)$|gpg\\.|sequence\\.editor$'
  + '|protocol\\.|difftool\\.|mergetool\\.|browser\\.|web\\.browser$|man\\.|trailer\\.|http\\.|uploadpack\\.|receive\\.)');
const GIT_READ_MS = 2000;   // one read takes a few ms; a git that hangs costs at most this
const MAX_GIT_READ_TOTAL_MS = 20000;   // across one listing: MAX_GIT_READS at GIT_READ_MS each would be 13 minutes
const MAX_GIT_READS = 400;   // git config runs per listing: up to four per project, across a thousand projects, took 10 s
const MAX_SUBSECTION_CHARS = 30;   // shown of a key's subsection
const MAX_KEY_PART_CHARS = 40;   // shown of its section and of its name, which git takes at any length
/* Characters that draw nothing or only alter the one before, beside the classes cleanText drops: braille blank,
   Hangul and Khmer fillers, Mongolian and other variation selectors, the object replacement character. */
const BLANKS = new RegExp(`[${[0x2800, 0x3164, 0xffa0, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180c, 0x180d, 0x034f, 0xfffc, ...Array.from({ length: 16 }, (_, i) => 0xfe00 + i), ...Array.from({ length: 240 }, (_, i) => 0xe0100 + i)].map((c) => String.fromCodePoint(c)).join('')}]`, 'gu');

/* Attacker-written text made safe to show: control, format, bidi, private-use and blank characters dropped, at most
   two combining marks per character, spaces collapsed, cut at `max` code points; `fallback` when nothing visible is
   left. */
function cleanText(text, max, fallback) {
  const s = String(text == null ? '' : text).normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}\p{Cn}]/gu, '')
    .replace(BLANKS, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ').trim();
  const cut = Array.from(s).slice(0, max).join('').trim();
  return cut || fallback;
}
const cleanMember = (member) => cleanText(member, MAX_MEMBER_CHARS, 'a member');

function dayOf(now) {
  const d = new Date(Number.isFinite(now) ? now : Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* kosmos#7181: the world's id comes from its name through store.safeKey, which keeps only [a-z0-9_-]. Members whose
   names reduce to the same id (a name only in a non-Latin script, or two that differ only in punctuation) shared one
   pool of nine names a day, so one member's restores could use up another's. With the member's id (the restore
   request's `member`, which 4c has from the verified release) the name carries a short tag of it, hex, which safeKey
   keeps, so each member's names are their own. The pool is per (name as reduced, tag): the same member under a
   changed name starts a new nine, which is fine for a tidiness cap and is not abuse protection. The tag is twelve hex
   (48 bits) of a hash, not the id: members whose names all reduce alike (every name with nothing safeKey keeps, no
   Latin letter, digit, - or _, reduces to the same id) share one tag space, and at 48 bits two of them colliding needs millions of such members on one board (six hex, 24 bits,
   reached 1% at about 580). The id is hashed byte for byte, so 4c passes it in one canonical form: another spelling of
   the same id is a new tag, a new pool (earlier worlds are not orphaned; nothing looks them up by name). The tag is
   only shown, never trusted, and a guessable member id can be confirmed from it (the prefix is public; the member's
   name is in the title already, so this adds little). The hash covers the member id alone, not its org: member ids are
   assumed unique across the orgs one board restores from (restorerun keys a run on org and member), so a board that
   restored members of two orgs with the same id would give them one tag and one pool. Two members' names can differ
   only in the tag at the end, which a narrow world switcher may cut off; 4c shows the full name (a title) where it
   lists them. */
const MEMBER_TAG_HEX = 12;
function memberTag(memberId) {
  if (typeof memberId !== 'string' || !memberId) return '';
  return crypto.createHash('sha256').update('kosmos-restored-world:' + memberId).digest('hex').slice(0, MEMBER_TAG_HEX);
}
/* kosmos#8710: what a Kosmos made by this path is called, by its kind. A fixed set, never a caller's text. */
const KIND_WORDS = { restore: 'Restored', handover: 'Handed over' };
function worldName(member, now, attempt = 1, memberId, kind) {
  const base = `${Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind] : KIND_WORDS.restore}: ${cleanMember(member)}, ${dayOf(now)}`;
  const tag = memberTag(memberId);
  if (tag) return attempt > 1 ? `${base} (${tag}, ${attempt})` : `${base} (${tag})`;
  return attempt > 1 ? `${base} (${attempt})` : base;
}

// An unreadable registry reads as no ids taken: createWorld then fails on the real clash and the restore says it
// could not be made, rather than trying names it cannot check (the safe outcome).
function takenIds(base) {
  try { return new Set(worlds.readRegistry(base).worlds.map((w) => w.id)); } catch { return new Set(); }
}

/* The world's registry row is there and not hidden: a hidden Kosmos is off the list and cannot be switched to, so
   nothing is moved into it or offered from it. */
function onTheList(base, id) {
  try { return worlds.readRegistry(base).worlds.some((w) => w.id === id && !w.hiddenAt); } catch { return false; }
}

/* opts: { member, memberId?, now?, kind?, createWorld?, hideWorld? } (the two world calls injectable for tests). kind:
   'handover' (kosmos#8710) names it "Handed over: ..."; anything else, or none, "Restored: ...". member is the
   person's shown name, never the release's member id; memberId is the restore request's member (kosmos#7181), which
   goes only here: pass it, so this member's names are not shared with another's.
   { ok: true, world, dir, restoreDir } or { ok: false, because }.
   ⚠️ 4c builds opts by hand ({ member, memberId, now }), never by forwarding a request's object: createWorld and hideWorld
   replace the calls whose freshness and hide-again guarantees this function gives. */
function prepareRestoreWorld(base, opts = {}) {
  const create = opts.createWorld || worlds.createWorld;
  const hide = opts.hideWorld || worlds.hideWorld;
  if (typeof base !== 'string' || !path.isAbsolute(base)) return { ok: false, because: 'the restore was asked without a place for its Kosmos' };
  // kosmos#7181: an id given but not a usable one is a caller's mistake, not "no id". Falling back to the shared,
  // untagged names would hide it behind wording that still reads right.
  if (opts.memberId !== undefined && (typeof opts.memberId !== 'string' || !opts.memberId)) return { ok: false, because: 'the restore was asked with a member id Kosmos could not use' };
  let world = null, leftovers = 0;
  for (let n = 1; n <= MAX_NAME_TRIES && !world; n++) {
    const name = worldName(opts.member, opts.now, n, opts.memberId, opts.kind);
    try { world = create(base, name); } catch (e) {
      // Taken (a hidden Kosmos keeps its id too): try the next name. Anything else is a failure.
      if (takenIds(base).has(store.safeKey(name))) continue;
      if (e && e.code === 'EWORLDLOCK') return { ok: false, because: 'another change to your Kosmos list is under way, so try again in a moment' };
      return { ok: false, because: 'the Kosmos for the restore could not be made' };
    }
    // createWorld reuses a world folder already on disk (its mkdirs are recursive). One left behind keeps its files
    // under the hidden row and is never handed to this restore: only a world whose folders are all new and empty is.
    if (!freshWorld(worlds.worldBaseDir(base, world))) {
      // Set aside before the next name is tried: left on the list, its unreviewed folders would be one switch away.
      try { hide(base, world.id); } catch {
        return { ok: false, because: `a Kosmos folder already on this computer under that name could not be set aside, so "${world.name}" is on your list holding files from before this restore; hide it before you open it` };
      }
      world = null;
      leftovers += 1;
    }
  }
  if (!world && leftovers) return { ok: false, because: `Kosmos folders already on this computer took ${leftovers} of the ${MAX_NAME_TRIES} names tried, so no restored Kosmos could be made today` };
  // Only "for this member" when the names are this member's own under this name (kosmos#7181); without the id they are
  // shared by name.
  if (!world) return { ok: false, because: `there are already ${MAX_NAME_TRIES} restored Kosmoses ${memberTag(opts.memberId) ? 'for this member' : 'under names that read the same to Kosmos'} today; hide one and try again` };
  const dir = worlds.worldBaseDir(base, world);
  const restoreDir = path.join(dir, RESTORE_DIR);
  try {
    fs.writeFileSync(path.join(dir, RESTORED_MARK), JSON.stringify({ restoredAt: new Date(Number.isFinite(opts.now) ? opts.now : Date.now()).toISOString() }), { mode: 0o600, flag: 'wx' });
    fs.mkdirSync(restoreDir, { mode: 0o700 });   // not recursive: it must be new, and the sink refuses a non-empty root
  } catch {
    let hidden = true;
    try { hide(base, world.id); } catch { hidden = false; }
    return { ok: false, because: hidden ? 'the folder for the restore could not be made, so the new Kosmos was hidden again'
      : `the folder for the restore could not be made, and the new, empty Kosmos "${world.name}" could not be hidden again` };
  }
  return { ok: true, world, dir, restoreDir };
}

function freshWorld(dir) {
  const leaves = [store.APP, 'projects', 'workers'];
  if (!realDir(dir)) return false;
  try {
    if (!fs.readdirSync(dir).every((n) => leaves.includes(n))) return false;
    return leaves.every((leaf) => realDir(path.join(dir, leaf)) && fs.readdirSync(path.join(dir, leaf)).length === 0);
  } catch { return false; }
}

function realDir(p) {
  try { const st = fs.lstatSync(p); return st.isDirectory() ? st : null; } catch { return null; }
}

/* The world folder for `world` under an absolute `base`, or null. */
function worldDirOf(base, world) {
  if (typeof base !== 'string' || !path.isAbsolute(base)) return null;
  try { return worlds.worldBaseDir(base, world); } catch { return null; }
}

function renameRetrying(src, dst) {
  for (let attempt = 1; ; attempt++) {
    try { fs.renameSync(src, dst); return; } catch (e) {
      if (process.platform !== 'win32' || !RENAME_RETRY_CODES.has(e && e.code) || attempt >= 8) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * attempt);
    }
  }
}

/* Whether `world` was made by prepareRestoreWorld: the mark it writes in the world folder, which a snapshot never
   writes. What an agent start path checks before starting an agent in that world (git hooks and fsmonitor off).
   Fails closed: only a world folder or a mark that is certainly absent (ENOENT, ENOTDIR) reads as not Restored.
   A folder swapped for a link or a file, a mark of any kind, and any other error (EACCES, EMFILE, ELOOP) read as
   Restored, so agents there start with hooks off. A world it cannot place at all (no world, a relative base, an
   unsafe id) cannot be vouched for either, so it reads as Restored too. The default world is never one: prepare
   cannot make it, and it has no folder of its own to hold a mark. */
const certainlyAbsent = (e) => !!(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'));
/* The opposite direction, for the two gates that move files into a world or offer agents from it: the mark is
   CERTAINLY there, in a real world folder. Any doubt reads as no, so an ordinary world is never treated as restored.
   ⚠️ Never the start gate: there doubt must read as Restored (hooks off), which is isRestoredWorld. Not exported. */
function markCertainlyPresent(base, world) {
  const dir = worldDirOf(base, world);
  if (!dir || !realDir(dir)) return false;
  try { return fs.lstatSync(path.join(dir, RESTORED_MARK)).isFile(); } catch { return false; }
}
function isRestoredWorld(base, world) {
  if (world && world.id === worlds.DEFAULT_ID) return false;
  const dir = worldDirOf(base, world);
  if (!dir) return true;
  let st;
  try { st = fs.lstatSync(dir); } catch (e) { return !certainlyAbsent(e); }
  if (!st.isDirectory()) return true;
  try { fs.lstatSync(path.join(dir, RESTORED_MARK)); return true; } catch (e) { return !certainlyAbsent(e); }
}

/* After a restore that SUCCEEDED, and after its sink is closed. opts: { base, world, restoreDir, result } where
   `result` is engine/restorerun.js runRestore's answer, which must be ok.
   { ok, moved: [name], kept: [label], heldBack: [label], failedFiles, fetchProblems, because? }, the same shape on
   every path. `failedFiles` counts the files runRestore listed as failed (it answers ok with some failed, since one
   damaged file does not fail the rest), and `fetchProblems` carries its reasons why some were not fetched.
   Only plain-named folders at the top of each root become the world's: everything else there (dot-entries, HEAD,
   node_modules, files, links) is held back in `restored/held-back-<random>/<root>/` and named in `heldBack`, because
   the top of workers or projects is above every agent and project the person makes in this world later, where
   nothing reviews it.
   Every check runs before anything moves, so a refusal moves nothing; a failure part way says what moved, and
   finishing again carries on. */
function finishRestoreWorld(opts = {}) {
  const { base, world, restoreDir } = opts;
  let moved = [], failedFiles = 0, fetchProblems = [];
  let board = null;   // kosmos#10517: what became of the rooms and direct messages, when the snapshot had them
  const dir = worldDirOf(base, world);
  const answer = (ok, because) => {
    const recorded = recordedHeld(dir);
    return Object.assign({ ok, moved, kept: keptIn(restoreDir, base, world).filter((n) => !recorded.includes(n)),
      heldBack: heldIn(restoreDir, recorded), failedFiles, fetchProblems }, board ? { board } : {}, because ? { because } : {});
  };
  // Reads failedFiles and fetchProblems as they stand, so a refusal after they are counted reports them.
  let refuse = (because) => ({ ok: false, moved: [], kept: [], heldBack: [], failedFiles, fetchProblems, because });
  if (!dir || !realDir(dir)) return refuse('the restore did not name its Kosmos');
  if (!opts.result || opts.result.ok !== true) return refuse('the restore did not succeed, so its files stay where it can continue');
  if (!onTheList(base, world.id)) return refuse('this is not a Kosmos on your list, so nothing is moved into it');
  // Only into a world prepare made: its mark is what tells every agent start path there to start git with hooks off.
  if (!markCertainlyPresent(base, world)) return refuse('this Kosmos was not made for a restore, so nothing is moved into it');
  const inner = opts.result.result;
  const notListed = inner && Number.isSafeInteger(inner.failedNotListed) && inner.failedNotListed > 0 ? inner.failedNotListed : 0;
  failedFiles = (inner && Array.isArray(inner.failed) ? inner.failed.length : 0) + notListed;
  // Why files were not fetched (a grant refused part way, files under an earlier key), for the screen beside the count.
  const problems = (Array.isArray(opts.result.fetchProblems) ? opts.result.fetchProblems : []).filter((x) => typeof x === 'string');
  fetchProblems = problems.slice(0, 20).map((x) => cleanText(x, 300, '')).filter(Boolean);
  if (problems.length > 20) fetchProblems.push('(more not listed)');
  if (restoreDir !== path.join(dir, RESTORE_DIR) || !realDir(restoreDir)) return refuse('the restore folder is not the one made for this Kosmos');
  // From here the folders are known, so a refusal says what an earlier finish already held back, counted and moved.
  refuse = (because) => answer(false, because);
  const lock = takeFinishLock(dir);
  if (lock.busy) return refuse('a finish of this restore is already under way (a finish that stopped frees it within ten minutes)');
  if (!lock.release) return refuse(`the new Kosmos's folder could not be locked for the finish (${lock.code})`);
  try { return finishLocked(lock.beat); } finally { lock.release(); }
  function finishLocked(beat) {
    // A stopped restore keeps its record, an open sink holds its lock, and a crashed one leaves its temp folder: any of
    // the sink's own entries means the restore is not finished, and it continues in this folder (slice 3). The record
    // and the lock both start with TEMP_PREFIX, so the one prefix check covers all three.
    let names;
    try { names = fs.readdirSync(restoreDir); } catch { names = null; }
    if (!names) return refuse('the restore folder could not be read');
    if (names.some((n) => n.toLowerCase().startsWith(TEMP_PREFIX))) {   // folded, as the sink reserves them
      return refuse('this restore has not finished, so its files stay where it can continue');
    }
    const roots = worlds.envOverridesFor(base, world);
    const target = { workers: roots.AGENT_WORKFORCE_WORKERS, projects: roots.AGENT_WORKFORCE_PROJECTS };
    const plan = [];
    for (const name of MOVED) {
      const src = path.join(restoreDir, name);
      let st = null;
      try { st = fs.lstatSync(src); } catch (e) {
        if (e && e.code === 'ENOENT') continue;   // a snapshot without projects has nothing to move
        return refuse(`the restored ${name} could not be checked`);
      }
      if (!st.isDirectory()) return refuse(`the restored ${name} is not a folder`);
      const dst = target[name];
      if (!realDir(dst)) return refuse(`the new Kosmos has no ${name} folder to receive it`);
      let inside;
      try { inside = fs.readdirSync(dst).filter((n) => !HARMLESS.has(n)); } catch { inside = null; }   // Finder's own file does not count
      if (!inside || inside.length) return refuse(`the new Kosmos already has files in its ${name} folder (something was made in it before the restore finished)`);
      let top;
      try { top = fs.readdirSync(src); } catch { return refuse(`the restored ${name} could not be read`); }
      const reserved = reservedIds(src);
      const hold = top.filter((n) => !plainFolder(src, n, reserved));
      plan.push({ name, src, dst, hold });
    }
    // Between the checks and the renames only this user's own processes can change these folders (the sink assumes the
    // same: the restore folder is private to the person). The held-back folder is made new (mkdir, not recursive), so a
    // name already there fails rather than being reused.
    const heldName = path.join(restoreDir, HELD_PREFIX + crypto.randomBytes(6).toString('hex'));
    let heldMade = false;
    for (const { name, src, dst, hold } of plan) {
      beat();
      try {
        if (hold.length && !heldMade) {
          // Recorded before the folder is made, so no held-back folder of this run is ever unrecorded (a later run
          // would list it as kept); heldIn lists only what is actually in it.
          recordHeld(dir, path.basename(heldName));
          try { fs.mkdirSync(heldName, { mode: 0o700 }); } catch (e) {   // new: refuses one already there
            unrecordHeld(dir, path.basename(heldName));   // never leave the record naming a folder this run did not make
            throw e;
          }
          heldMade = true;
        }
        if (hold.length) fs.mkdirSync(path.join(heldName, name), { mode: 0o700 });
        // A beat per entry: on Windows each rename can retry for seconds, and a long hold list must not outlive the lock.
        for (const n of hold) { beat(); renameRetrying(path.join(src, n), path.join(heldName, name, n)); }
      } catch (e) {
        const code = e && typeof e.code === 'string' ? ` (${e.code})` : '';
        return answer(false, `the top of the restored ${name} could not be set aside${code}; finishing again carries on`);
      }
      try {
        if (!realDir(dst)) throw Object.assign(new Error('the target changed'), { code: 'ECHANGED' });
        for (const n of HARMLESS) { try { fs.unlinkSync(path.join(dst, n)); } catch { /* absent */ } }
        fs.rmdirSync(dst);
        beat();
        renameRetrying(src, dst);
        moved.push(name);
      } catch (e) {
        let back = 'ok';
        let there = true;
        try { fs.lstatSync(dst); } catch { there = false; }
        if (!there) { try { fs.mkdirSync(dst); } catch { back = 'failed'; } } else if (!realDir(dst)) back = 'other';
        const code = e && typeof e.code === 'string' ? ` (${e.code})` : '';
        const after = back === 'failed' ? `, and its empty ${name} folder could not be put back`
          : back === 'other' ? `, and something other than a folder is now where its ${name} folder was` : '';
        return answer(false, `the restored ${name} could not be moved into the new Kosmos${code}${after}`);
      }
    }
    // kosmos#10517: the rooms and direct messages, into the new Kosmos's own data folder, for a caller that restores a
    // whole board (opts.board: the personal restore). A handover's pack is one agent's work for a successor, so its
    // receiver never takes rooms from it (review 1): any `board` in it stays in the restore folder, shown as kept.
    // After workers and projects, so each room's folder can be pointed at its restored copy. A problem here never
    // undoes what moved above, and `board` says what became of the rooms.
    if (opts.board === true) {
      beat();
      board = finishBoard(restoreDir, path.join(roots.AGENT_WORKFORCE_DATA || '', store.APP), target.projects, beat, dir);
    }
    return answer(true);
  }
}

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/* kosmos#11281: a Kosmos whose rooms and settings came back is set up. It opened on "Welcome to Kosmos", over all of
   it, because the record that setup is finished (engine/firstrun.js) is the old computer's and is never in a backup. So
   the restore writes this Kosmos's own, in the form firstrun.complete() does. Last, so one that stopped part way has
   none. Not with one half missing: the welcome makes the "Getting started" room, and asks who the person is, and a
   backup can hold rooms without settings (its words name them on separate lines). Best effort: without it the person
   sees the welcome, as before. */
function setUp(dataDir) {
  try {
    const rooms = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects.json'), 'utf8'));
    if (!Array.isArray(rooms) || !rooms.length) return;
    if (!['settings.json', 'you.json'].some((n) => fs.existsSync(path.join(dataDir, n)))) return;
    const flag = path.join(dataDir, 'first-run.json');
    try { fs.lstatSync(flag); return; } catch (e) { if (!certainlyAbsent(e)) return; }
    store.saveFlushed(flag, `${JSON.stringify({ completedAt: new Date().toISOString() }, null, 2)}\n`);
  } catch { /* the welcome shows */ }
}

/* kosmos#10517: moves the restored `board` files into the new Kosmos's data folder (dataDir), each only if its path is
   on engine/backupboard.js's allowlist, checked here again because a snapshot's paths are chosen by whoever made it: a
   planted board.token stays in the restore folder, shown as kept, and is never written where the board reads it. Never
   over a file already there, and not at all into a data folder that already has rooms (the person used this Kosmos
   before the restore finished). A finish that stopped part way carries on when run again: BOARD_BEGUN in the world
   folder (markerDir) says the rooms there are this restore's own, so only files already there are passed over
   (review 1). Links are never followed. projects.json is rewritten first so each room's folder is its restored copy
   or one that says it is missing (backupboard.repointProjects). Returns { restored, left, roomsRepointed?,
   roomsMissingFolder?, because? }, or null when the snapshot had no rooms. Never throws. */
const BOARD_BEGUN = 'restore-board-begun';
function finishBoard(restoreDir, dataDir, projectsDir, beat = () => {}, markerDir = null) {
  const bb = require('./backupboard');
  const src = path.join(restoreDir, bb.ROOT_NAME);
  let st;
  try { st = fs.lstatSync(src); } catch { return null; }
  if (!st.isDirectory()) return { restored: 0, left: 1, because: 'the restored rooms are not a folder' };
  if (!dataDir || !path.isAbsolute(dataDir) || !realDir(dataDir)) return { restored: 0, left: 0, because: 'the new Kosmos has no data folder to receive its rooms' };
  // Folded: on a case-insensitive volume `Chats` is the folder `chats` (review 1).
  // Not the origin: the new Kosmos's own backup writes one, and it holds no rooms (review 2).
  const tops = new Set([...bb.FILES.filter((n) => n !== bb.ORIGIN), ...bb.FOLDERS.map((f) => f.split('/')[0])].map((n) => n.toLowerCase()));
  const begun = markerDir ? path.join(markerDir, BOARD_BEGUN) : null;
  let carryOn = false;
  try { carryOn = !!begun && fs.lstatSync(begun).isFile(); } catch { carryOn = false; }
  let already;
  try { already = fs.readdirSync(dataDir).filter((n) => tops.has(n.toLowerCase())); } catch { already = null; }
  if (!already) return { restored: 0, left: 0, because: 'the new Kosmos\'s data folder could not be read' };
  if (already.length && !carryOn) return { restored: 0, left: 0, because: 'the new Kosmos already has rooms of its own, so the restored ones were not put over them' };
  if (begun && !carryOn) {
    // A marker whose bytes do not matter: made new, empty (an open that refuses one already there, not a store write).
    try { fs.closeSync(fs.openSync(begun, 'wx', 0o600)); } catch { return { restored: 0, left: 0, because: 'the new Kosmos\'s folder could not be marked for its rooms' }; }
  }
  let restored = 0, left = 0;
  const files = [];
  const walk = (d, rel, depth) => {
    if (depth > 16) return;
    let names;
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r, depth + 1);
      else if (e.isFile()) files.push(r);
    }
  };
  walk(src, '', 0);
  // Where the projects folder was on the computer backed up (backupboard.writeOrigin): it describes that computer, and
  // the new Kosmos's next backup writes its own, so it is never moved. It is removed after the moves (review 2), so a
  // finish that stops before then reads it again.
  let origin = null;
  if (files.includes(bb.ORIGIN)) {
    try { const o = JSON.parse(fs.readFileSync(path.join(src, bb.ORIGIN), 'utf8')); if (o && typeof o === 'object') origin = o; } catch { /* none */ }
    files.splice(files.indexOf(bb.ORIGIN), 1);
  }
  // The rooms' list first, and straight into the data folder with its folders pointed home: the copy in the restore
  // folder is never rewritten, so a rerun points it home again from the same text (review 2). A list that cannot be
  // read stops the rooms here, before any post moves: posts with no room to show them in are not a restore (review 2).
  let roomsRepointed, roomsMissingFolder, because;
  const ended = (r) => { if (begun) { try { fs.unlinkSync(begun); } catch { /* gone */ } } return r; };
  if (files.includes('projects.json')) {
    files.splice(files.indexOf('projects.json'), 1);
    let got = null;
    try { got = bb.repointProjects(fs.readFileSync(path.join(src, 'projects.json'), 'utf8'), { projectsDir, origin }); } catch { got = null; }
    if (!got) return ended({ restored: 0, left: files.length + 1, because: 'the list of rooms in this backup could not be read, so no room was restored' });
    roomsRepointed = got.moved; roomsMissingFolder = got.missing;
    const to = path.join(dataDir, 'projects.json');
    let there = true;
    try { fs.lstatSync(to); } catch { there = false; }
    if (there) left++;   // a rerun after it landed: the one already there is this restore's own
    else {
      try {
        store.saveFlushed(to, got.text);   // flushed temp, then rename, as projects.writeAll saves it
        restored++;
      } catch { return ended({ restored, left: files.length + 1, because: 'the list of rooms could not be written into the new Kosmos, so no room was restored' }); }
    }
    try { fs.unlinkSync(path.join(src, 'projects.json')); } catch { /* shown as kept */ }
  } else {
    let landed = false;
    try { landed = fs.lstatSync(path.join(dataDir, 'projects.json')).isFile(); } catch { landed = false; }
    if (!landed) {
      // No list of rooms in this backup (a snapshot can skip one being rewritten, review 3): the rooms' posts, chats and
      // files stay in the restore folder, shown as kept, and only the direct messages come back.
      const held = files.filter((rel) => !bb.directOnly(rel));
      left += held.length;
      // In place, one element per push: a spread into splice() throws RangeError past about 120,000 (kosmos#12106).
      const direct = files.filter((rel) => bb.directOnly(rel));
      files.length = 0;
      for (const rel of direct) files.push(rel);
      if (held.length) because = 'this backup holds no list of rooms, so only the direct messages' + (files.some((rel) => bb.isSettings(rel)) ? ' and settings were' : ' were') + ' restored';
    }
  }
  const restoredHere = new Set();
  for (const rel of files) {
    beat();
    if (!bb.allowed(rel)) { left++; continue; }
    const to = path.join(dataDir, ...rel.split('/'));
    try {
      // The deepest folder already there must be inside dataDir BEFORE any is made (review 4): a link there would
      // otherwise have folders made outside it, before the check below refused.
      let have = path.dirname(to);
      while (have !== dataDir && have.length > dataDir.length) { try { fs.lstatSync(have); break; } catch { have = path.dirname(have); } }
      if (!inside(fs.realpathSync(have), fs.realpathSync(dataDir)) && fs.realpathSync(have) !== fs.realpathSync(dataDir)) { left++; continue; }
      fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
      // Each folder on the way must be a real folder inside dataDir, not a link out of it.
      if (!inside(fs.realpathSync(path.dirname(to)), fs.realpathSync(dataDir))) { left++; continue; }
      let there = true;
      try { fs.lstatSync(to); } catch { there = false; }
      // Slice 2 (review 2): one picture of the person at a time. you.js reads whichever picture.* it lists first, so a
      // restored one never goes beside one the new Kosmos already has.
      if (!there && rel.startsWith('you-avatar/')) {
        try { there = fs.readdirSync(path.join(dataDir, 'you-avatar')).some((n) => n.startsWith('picture.') && !restoredHere.has('you-avatar/' + n)); } catch { /* none */ }
      }
      if (there) { left++; continue; }
      if (rel === 'settings.json') {
        // Slice 2: only the person's own choices (bb.SETTINGS_KEYS), so this computer's state (its onboarding flag, the
        // diagnostics switch) is the new computer's own.
        let s = null;
        try { s = JSON.parse(fs.readFileSync(path.join(src, 'settings.json'), 'utf8')); } catch { s = null; }
        if (!s || typeof s !== 'object' || Array.isArray(s)) { left++; continue; }
        const kept = {};
        for (const k of bb.SETTINGS_KEYS) if (Object.prototype.hasOwnProperty.call(s, k)) kept[k] = s[k];
        store.saveFlushed(to, JSON.stringify(kept, null, 2));
        try { fs.unlinkSync(path.join(src, 'settings.json')); } catch { /* shown as kept */ }
      } else renameRetrying(path.join(src, ...rel.split('/')), to);
      restoredHere.add(rel);
      restored++;
    } catch { left++; }
  }
  try { fs.unlinkSync(path.join(src, bb.ORIGIN)); } catch { /* none */ }   // last: it describes the old computer
  // Ended (review 3): only a finish that stopped part way (a crash) carries on. A finish asked again after this one
  // returned meets a Kosmos with rooms of its own, which may by then be in use, and is refused.
  // What is left (refused names, a file that could not move) stays in the restore folder, shown as kept; the empty
  // folders the moves left behind go.
  const prune = (d) => {
    let names;
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) if (e.isDirectory()) prune(path.join(d, e.name));
    try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch { /* kept */ }
  };
  prune(src);
  setUp(dataDir);
  return ended(Object.assign({ restored, left }, roomsRepointed !== undefined ? { roomsRepointed, roomsMissingFolder } : {}, because ? { because } : {}));
}

/* One finish at a time per world: a lock folder holding the owner's pid, made whole in a temporary folder and renamed
   into place, so a lock never exists without its pid (a rename onto a lock holding its pid fails; onto an empty folder,
   which no finish leaves, it replaces it on POSIX). A lock is stale when its
   process is gone, when it is older than FINISH_LOCK_STALE_MS (a recycled pid can look alive), or when it has no
   readable pid and is older than FINISH_LOCK_PIDLESS_MS (left by a crash of an older writer); a stale lock is renamed
   aside first, so only one taker wins. Returns { release } when taken, { busy: true } when a live finish holds it, or
   { code } when it cannot be made. release removes the lock if it held this process's pid when read (a takeover in
   between needs the ten-minute stale rule, so it is not guarded further). */
const FINISH_LOCK_STALE_MS = 10 * 60 * 1000;
const FINISH_LOCK_PIDLESS_MS = 30 * 1000;
function takeFinishLock(dir) {
  const at = path.join(dir, FINISH_LOCK);
  const mine = String(process.pid);
  // Ownership is a token, not the pid: two finishes on worker threads of one board share a pid. The pid file stays
  // what the stale check reads.
  const token = crypto.randomBytes(12).toString('hex');
  for (let tries = 0; tries < 2; tries++) {
    const tmp = `${at}.new-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.mkdirSync(tmp, { mode: 0o700 });
      fs.writeFileSync(path.join(tmp, 'owner'), token, { mode: 0o600 });
      fs.writeFileSync(path.join(tmp, 'pid'), mine, { mode: 0o600 });
    } catch (e) {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
      return { code: (e && e.code) || 'EUNKNOWN' };
    }
    try {
      // A plain rename first: a held lock answers busy at once. Only when no lock is there is a refusal retried, for
      // a Windows scanner holding the pid file just written.
      try { fs.renameSync(tmp, at); } catch (first) {
        let held = true;
        try { fs.lstatSync(at); } catch { held = false; }
        if (held) throw first;
        renameRetrying(tmp, at);
      }
      sweepLeftovers(dir);
      const ours = () => { try { return fs.readFileSync(path.join(at, 'owner'), 'utf8') === token; } catch { return false; } };
      return {
        release: () => { try { if (ours()) fs.rmSync(at, { recursive: true, force: true }); } catch { /* gone */ } },
        // Called between roots: a live finish keeps its lock young, so the ten-minute rule never takes it over.
        beat: () => { try { if (ours()) { const t = new Date(); fs.utimesSync(at, t, t); } } catch { /* best effort */ } },
      };
    } catch (e) {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
      let exists = true;
      try { fs.lstatSync(at); } catch { exists = false; }
      if (!exists) return { code: (e && e.code) || 'EUNKNOWN' };
    }
    let pid = NaN, age = 0;
    try { age = Date.now() - fs.lstatSync(at).mtimeMs; } catch { continue; }   // gone meanwhile: try again
    try { pid = Number(fs.readFileSync(path.join(at, 'pid'), 'utf8')); } catch { /* no pid */ }
    const hasPid = Number.isSafeInteger(pid) && pid > 0;
    const live = hasPid ? pidAlive(pid) && age < FINISH_LOCK_STALE_MS : age < FINISH_LOCK_PIDLESS_MS;
    if (live) return { busy: true };
    const aside = `${at}.stale-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try { fs.renameSync(at, aside); } catch { return { busy: true }; }   // another taker won the rename
    // What was moved must be the lock judged stale: another taker may have put a fresh one there in between.
    let movedPid = NaN;
    try { movedPid = Number(fs.readFileSync(path.join(aside, 'pid'), 'utf8')); } catch { /* no pid */ }
    if (!(movedPid === pid || (Number.isNaN(movedPid) && Number.isNaN(pid)))) {
      // If a third taker filled the place meanwhile, the put-back fails and two finishes can overlap: a residual
      // that needs three finishes of one world within the same instant.
      try { fs.renameSync(aside, at); } catch { /* the new owner's lock stays aside */ }
      return { busy: true };
    }
    try { fs.rmSync(aside, { recursive: true, force: true }); } catch { /* aside, harmless */ }
  }
  return { busy: true };
}
/* Temporary lock and record files left by a crash, older than the stale line, are removed when a lock is taken. */
function sweepLeftovers(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (!n.startsWith(`${FINISH_LOCK}.`) && !n.startsWith(`${HELD_RECORD}.`)) continue;
    try {
      if (Date.now() - fs.lstatSync(path.join(dir, n)).mtimeMs > FINISH_LOCK_STALE_MS) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
    } catch { /* best effort */ }
  }
}
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

/* A plain-named folder at the top of a root: what becomes the world's. Not a dot-entry, not HEAD (git), not
   node_modules (npm resolves packages up the tree, so npx in any agent folder below would run its scripts), not a
   file, not a link. */
const NOT_PLAIN = ['HEAD', 'node_modules'];
/* Dot-names git or a provider opens at start. Asked by exact name too, since some filesystems (HFS+ ignores
   zero-width characters) open a name that does not start with a dot as one of these. */
const START_DOT = [GIT, '.claude', '.mcp.json', '.envrc', '.codex', '.gemini', '.opencode'];
/* The file identities the reserved names open in `parent`, asked once per root: the filesystem may fold names further
   than toLowerCase does, so an entry that IS one of these is held back too. */
function reservedIds(parent) {
  const ids = new Set();
  for (const x of [...NOT_PLAIN, ...START_DOT]) {
    try { const o = fs.lstatSync(path.join(parent, x), { bigint: true }); ids.add(`${o.dev}:${o.ino}`); } catch { /* absent */ }
  }
  return ids;
}
function plainFolder(parent, n, reserved) {
  if (n.startsWith('.') || NOT_PLAIN.some((x) => x.toLowerCase() === n.toLowerCase())) return false;
  let st;
  try { st = fs.lstatSync(path.join(parent, n), { bigint: true }); } catch { return false; }
  if (!st.isDirectory() || st.isSymbolicLink()) return false;
  // With no file identity to compare (an inode of 0), only the names above decide.
  if (st.ino === 0n) return true;
  return !reserved.has(`${st.dev}:${st.ino}`);
}

/* The held-back folders finish runs made, from the record in the world folder (a snapshot cannot write there, so a
   lookalike folder it supplies in the restore folder is never named). */
function recordedHeld(dir) {
  let rec;
  try { rec = JSON.parse(fs.readFileSync(path.join(dir, HELD_RECORD), 'utf8')); } catch { return []; }
  const re = new RegExp(`^${HELD_PREFIX}[0-9a-f]{12}$`);
  return Array.isArray(rec && rec.folders) ? rec.folders.filter((f) => typeof f === 'string' && re.test(f)) : [];
}
function recordHeld(dir, folder) {
  const folders = [...new Set([...recordedHeld(dir), folder])];
  const file = path.join(dir, HELD_RECORD);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ folders }), { mode: 0o600 });
  renameRetrying(tmp, file);
}

function unrecordHeld(dir, folder) {
  const folders = recordedHeld(dir).filter((f) => f !== folder);
  const file = path.join(dir, HELD_RECORD);
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify({ folders }), { mode: 0o600 }); renameRetrying(tmp, file); } catch { /* best effort */ }
}

/* What the finish runs held back, as `<root>/<label>`, for the screen. */
function heldIn(restoreDir, folders) {
  const out = [];
  for (const folder of folders) {
    for (const name of MOVED) {
      const listed = namesIn(path.join(restoreDir, folder, name), MAX_LISTED);
      if (!listed) continue;
      for (const n of listed.names) out.push(`${name}/${labelOf(n)}`);
      if (listed.cut) out.push(`${name}/(more not listed)`);
      if (out.length >= MAX_LISTED) return out;
    }
  }
  return out;
}

function keptIn(restoreDir, base, world) {
  const dir = worldDirOf(base, world);
  if (!dir || restoreDir !== path.join(dir, RESTORE_DIR)) return [];
  const listed = namesIn(restoreDir, MAX_LISTED);
  if (!listed) return [];
  const out = listed.names.map((n) => cleanText(n, MAX_MEMBER_CHARS, '(a name that cannot be shown)'));
  if (listed.cut) out.push('(more not listed)');
  return out;
}

/* The briefs in a folder, in BRIEFS order: `plain` are files (read), `linked` are links (never opened, but a provider
   would follow them, so they are named). */
function briefsIn(folder) {
  const plain = [], linked = [];
  for (const b of BRIEFS) {
    let st;
    try { st = fs.lstatSync(path.join(folder, b)); } catch { continue; }
    if (st.isFile()) plain.push(b);
    else if (st.isSymbolicLink()) linked.push(b);
  }
  return { plain, linked };
}

/* The first MAX_BRIEF_BYTES + 1 bytes of a file found plain by lstat, refused if what opened is not that same file. */
function readBrief(file) {
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile()) throw new Error('not a plain file any more');   // a FIFO would block the open
  if (before.ino === 0n) throw new Error('this filesystem gives no file identity to compare');
  const fd = fs.openSync(file, 'r');
  try {
    const now = fs.fstatSync(fd, { bigint: true });
    if (!now.isFile() || now.ino !== before.ino || now.dev !== before.dev) throw new Error('changed while opening');
    const buf = Buffer.alloc(MAX_BRIEF_BYTES + 1);
    return buf.subarray(0, fs.readSync(fd, buf, 0, MAX_BRIEF_BYTES + 1, 0));
  } finally { fs.closeSync(fd); }
}

/* Up to `limit` entry names of a folder, sorted, and whether more were left unread; null if it cannot be read. */
function namesIn(folder, limit) {
  let dir;
  try { dir = fs.opendirSync(folder); } catch { return null; }
  const names = [];
  let cut = false;
  try {
    for (let e = dir.readSync(); e !== null; e = dir.readSync()) {
      if (names.length >= limit) { cut = true; break; }
      names.push(e.name);
    }
  } catch { return null; } finally { try { dir.closeSync(); } catch { /* read already */ } }
  return { names: names.sort(), cut };
}

/* What makes git treat `folder` itself as a repository: a .git entry, or a HEAD. Asked by lstat on exact names, so the
   filesystem's own case and normalisation rules decide, as they do for git. This is the check that counts; the
   name comparisons elsewhere only add to it. */
function gitIn(folder) {
  const has = (n) => { try { fs.lstatSync(path.join(folder, n)); return true; } catch { return false; } };
  const out = [];
  if (has(GIT)) out.push(GIT);
  if (has('HEAD')) out.push(BARE);
  return out;
}
const isGit = (runs) => runs.some((r) => r === BARE || r.toLowerCase() === GIT);

/* The keys in one config file that GIT_PLAIN_KEYS does not name, as `<shown> sets <key>` lines, or one line saying it
   could not be checked. Read by git itself, never by a parser here (a partial parser fails open): --file with no
   --includes follows no include, none of the caller's GIT_* variables but GIT_EXEC_PATH is passed, no system or global
   config is read, and git runs from the system's temporary folder, looking for no repository above it. A missing or broken git reads as not checked. */
function gitSettingsOf(file, shown, budget) {
  let st;
  try { st = fs.lstatSync(file); } catch (e) { return isAbsent(e) ? [] : [`${shown} (its git settings could not be checked)`]; }
  if (st.isSymbolicLink()) return [`${shown} is a link, so its git settings were not checked`];
  if (!st.isFile()) return [`${shown} is not a file, so its git settings were not checked`];
  if (st.size > MAX_GIT_CONFIG_BYTES) return [`${shown} is too large to check its git settings`];
  if (budget.gitReads <= 0 || Date.now() >= budget.gitUntil) return [`${shown} (its git settings were not checked: the listing has checked as many as it may)`];
  budget.gitReads -= 1;
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k) || /^GIT_EXEC_PATH$/i.test(k)) env[k] = v;   // a relocated git needs its own
  // git compares the ceiling without resolving links, and macOS's temporary folder sits behind /var -> /private/var.
  let tmp;
  try { tmp = fs.realpathSync(os.tmpdir()); } catch { tmp = os.tmpdir(); }
  // '/dev/null', not os.devNull: Git for Windows maps that spelling to NUL itself, and with os.devNull (\\.\nul) every
  // read on the Windows CI runner said "could not be checked". On macOS and Linux the two are the same path.
  // A working folder of ours (engine/privatedir.js), with the ceiling at its parent, so git looks for a repository
  // nowhere but this empty folder.
  const cwd = require('./privatedir').ownedDir(path.join(tmp, 'kosmos-git-read'));
  if (!cwd) return [`${shown} (its git settings could not be checked)`];
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: tmp });
  // Twice the file's size; long subsections over many short keys can list more than that, and then it is not checked.
  const r = childProcess.spawnSync('git', ['config', '--file', file, '--no-includes', '--null', '--name-only', '--list'],
    { cwd, env, encoding: 'utf8', timeout: GIT_READ_MS, maxBuffer: 2 * MAX_GIT_CONFIG_BYTES, windowsHide: true });
  if (r.error || r.status !== 0) return [`${shown} (its git settings could not be checked)`];
  const keys = [...new Set(r.stdout.split('\0').filter(Boolean))].filter((k) => !GIT_PLAIN_KEYS.has(plainKeyOf(k)));
  const runner = (k) => GIT_RUNNER_KEY.test(plainKeyOf(k));
  keys.sort((a, b) => Number(runner(b)) - Number(runner(a)));   // stable: file order within each group
  const out = keys.slice(0, MAX_GIT_KEYS_SHOWN).map((k) => `${shown} sets ${keyLabelOf(k)}`);
  // Past the cap the sections are still named, so twenty harmless keys first cannot hide a core.sshCommand.
  const rest = [...new Set(keys.slice(MAX_GIT_KEYS_SHOWN).map((k) => k.slice(0, k.indexOf('.')).toLowerCase()))];
  const sections = rest.slice(0, MAX_GIT_KEYS_SHOWN).map((x) => cleanText(x, MAX_KEY_PART_CHARS, '(a name that cannot be shown)'));
  if (rest.length > MAX_GIT_KEYS_SHOWN) sections.push('others');
  const more = keys.length - MAX_GIT_KEYS_SHOWN;
  // Not named is not harmless: an unlisted key can still run a program, and the line says so.
  if (more > 0) out.push(`${shown} sets ${more} more git ${more === 1 ? 'setting' : 'settings'} (in ${sections.join(', ')}), not named here, which may run a program`);
  return out;
}
/* A key as shown: its section, subsection and name each cleaned and cut on its own, so a long subsection cannot push
   the name off the line and no part makes the line unbounded. */
function keyLabelOf(key) {
  const first = key.indexOf('.'), last = key.lastIndexOf('.');
  const part = (x, max) => cleanText(x, max, '(a name that cannot be shown)');
  if (first === last) return `${part(key.slice(0, first), MAX_KEY_PART_CHARS)}.${part(key.slice(last + 1), MAX_KEY_PART_CHARS)}`;
  return `${part(key.slice(0, first), MAX_KEY_PART_CHARS)}.${part(key.slice(first + 1, last), MAX_SUBSECTION_CHARS)}.${part(key.slice(last + 1), MAX_KEY_PART_CHARS)}`;
}
/* git's key `section.sub.name` (section and name lowercased by git, the subsection as written) as `section.*.name`. */
function plainKeyOf(key) {
  const first = key.indexOf('.'), last = key.lastIndexOf('.');
  return first === last ? key.toLowerCase() : `${key.slice(0, first)}.*.${key.slice(last + 1)}`.toLowerCase();
}
/* The git settings a repository in `folder` holds that run or load something (gitSettingsOf), for the screen to show
   before Enable. A .git that is a file or a link names a folder elsewhere, and a commondir moves the settings, so both
   read as not checked rather than as none. */
function gitSettingsIn(folder, runs, budget) {
  const out = [];
  const dirs = [];
  if (runs.some((r) => r.toLowerCase() === GIT)) {
    let st = null;
    try { st = fs.lstatSync(path.join(folder, GIT)); } catch (e) { if (!isAbsent(e)) out.push(`${GIT} (its git settings could not be checked)`); }
    if (st && st.isDirectory()) dirs.push([path.join(folder, GIT), GIT]);
    else if (st) out.push(`${GIT} is ${st.isSymbolicLink() ? 'a link' : 'not a folder'}, so its git settings were not checked`);
  }
  if (runs.includes(BARE)) dirs.push([folder, '']);
  for (const [dir, shown] of dirs) {
    const at = (n) => (shown ? `${shown}/${n}` : n);
    // Present, absent, or unknown when the folder cannot be searched; unknown says so rather than guessing either way.
    const there = (n) => { try { fs.lstatSync(path.join(dir, n)); return true; } catch (e) { return isAbsent(e) ? false : null; } };
    const unknown = (n) => `${at(n)} (could not be checked)`;
    const common = there('commondir');
    if (common) out.push(`${at('commondir')} moves its git settings elsewhere, so they were not checked`);
    else if (common === null) out.push(unknown('commondir'));
    for (const c of GIT_CONFIGS) out.push(...gitSettingsOf(path.join(dir, c), at(c), budget));
    // Submodules and linked worktrees keep configs of their own, which git reads when an agent works in them.
    for (const n of ['modules', 'worktrees']) {
      const t = there(n);
      if (t) out.push(`${at(n)} holds more git settings, which were not checked`);
      else if (t === null) out.push(unknown(n));
    }
  }
  return out;
}
/* Only a missing entry is absent. A folder that cannot be searched (EACCES) may hold a config git reads later. */
const isAbsent = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';

/* What in a folder runs or loads something when a provider starts there: its dot-entries and PLAIN_AT_START names (a
   link counts, unopened), a git repository in either form, linked briefs, briefs that are not plain UTF-8 text, and
   `@` imports in any brief. `budget.left` is the brief bytes the whole listing may still read, `budget.gitReads` the git config runs, `budget.gitUntil` when they stop. */
function runsIn(folder, budget, gitSettings = false) {
  const listed = namesIn(folder, MAX_ENTRIES_READ);
  if (!listed) { const g = gitIn(folder); return [UNREADABLE, ...g, ...(gitSettings ? gitSettingsIn(folder, g, budget) : [])]; }   // git still finds what lstat can see
  const out = [];
  for (const n of listed.names.filter((x) => x.startsWith('.') && !HARMLESS.has(x))) out.push(labelOf(n));
  // The start-time dot-names asked by exact name, for a spelling the filesystem opens as one of them.
  for (const x of START_DOT) {
    if (x === GIT || out.some((r) => r.toLowerCase() === x)) continue;   // git is asked by gitIn below
    try { fs.lstatSync(path.join(folder, x)); out.push(x); } catch { /* absent */ }
  }
  if (listed.cut) out.push(CUT);
  // Folded: on a case-insensitive filesystem a listed .GIT is the .git gitIn finds, and one folder gets one row.
  for (const g of gitIn(folder)) if (!out.some((r) => r.toLowerCase() === g.toLowerCase())) out.push(g);
  const folded = new Set(listed.names.map((x) => x.toLowerCase()));
  // Folded names, and the exact name asked of the filesystem, which may fold further than toLowerCase.
  for (const n of PLAIN_AT_START) {
    let there = folded.has(n.toLowerCase());
    if (!there) { try { fs.lstatSync(path.join(folder, n)); there = true; } catch { /* absent */ } }
    if (there) out.push(n);
  }
  const briefs = briefsIn(folder);
  for (const b of briefs.linked) out.push(`${b} is a link`);
  for (const brief of briefs.plain) {
    if (budget.left <= 0) { out.push(`${brief} (not checked: the listing has read as much as it may)`); continue; }
    let bytes;
    try { bytes = readBrief(path.join(folder, brief)); } catch { out.push(`${brief} (could not be read)`); continue; }
    budget.left -= bytes.length;
    const head = bytes.subarray(0, MAX_BRIEF_BYTES);
    // UTF-16 (a byte-order mark, or NUL bytes) cannot be checked as text here; a provider may still read it.
    if (head.includes(0) || (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) out.push(`${brief} (not plain text, so not checked)`);
    // An @ that starts a word, after a space, a line start or punctuation; not inside an address (a@b) or a word.
    // Or any @ before a path (/, ./, ../, ~/) whatever comes before it, since providers differ on what may precede one.
    // No m flag is needed: a line start inside the text is a newline, which the first class already accepts.
    else if (/(^|[^\p{L}\p{N}_@.])@[^\s@]|@(\.{1,2}\/|~\/|\/)/u.test(head.toString('utf8'))) out.push(`${brief} imports`);
    if (bytes.length > MAX_BRIEF_BYTES) out.push(`${brief} (too large to check in full)`);
  }
  if (gitSettings) out.push(...gitSettingsIn(folder, out, budget));
  return out;
}

const labelOf = (name) => cleanText(name, MAX_MEMBER_CHARS, '(a name that cannot be shown)');

/* opts: { base, world, restoreDir, nameOk? }.
   { agents: [{ folder, label, from, name, dir, brief, runs, because }], shared: [{ where, label, runs }], more }.
   `folder` is the name on disk, as written by whoever made the backup; `label` is it made safe to show (two folders
   can share a label, so the screen tells rows apart by `folder`). `because` null means the screen may offer to enable
   it (create.installJob on that name, under this world's roots); otherwise it is the plain reason it cannot be.
   `runs` lists what would run or load at start, including each git setting a repository there holds that runs or
   loads something (`.git/config sets core.pager`; gitSettingsIn). `shared` is what every agent below it would read:
   entries at the top of the workers and projects folders other than plain-named folders, and each project with
   something in its `runs`.
   Contract for the screen (slice 4c): show `label`, never `folder` or `dir` (both carry the raw name); leave out a
   folder that already has a profile in this world (it was enabled before); show `runs` and `shared`; enable an agent whose
   `runs` is not empty, or while `shared` is not empty, only after the person acknowledges them, since a hook or an MCP
   server there runs the moment the agent starts; and enable nothing while `more` is true, since the list is then cut
   short. An empty `runs` means only that nothing at the folder's top was flagged, not that the agent is safe: 4a's
   review list is what shows every file. Labels can look alike (homoglyphs), so rows are told apart by `folder`. A
   git repository (a .git, or HEAD, objects and refs) in a project or at the top of projects is shared, not refused
   (projects are usually repositories; one at the top reaches every project without its own); one in an agent folder
   or at the top of workers refuses. Projects keep their own .git (restoring a repository whole is the point), so an
   agent made in this world later meets it without this review: start agents in a Restored world with git's hooks
   and fsmonitor switched off (4c); isRestoredWorld is the check every start path makes. Pass the release's member
   id to prepareRestoreWorld as memberId (#7181), or members whose names reduce to one id share nine names a day. Agents kept elsewhere sit
   under the restore folder, whose top a snapshot chooses, so never run git or open a terminal there; they are listed
   only when opts.restoreDir names that folder (pass it, or they are left out without a `more`). A backup can
   force `more` with enough empty folders, and this call has no paging: until 4c adds one (an offset here), such a
   restore cannot be enabled, and the screen says so rather than offering part of a list. Keep the person out of a
   Restored world until its finish has run: an agent or project made there first fills the folders finish needs
   empty. An empty `runs` also says nothing about
   files a shell hook (direnv, mise) would run on entering a folder, nor about a repository in a project's subfolders
   or a .gitattributes, neither of whose git settings are checked: the screen says both in words before Enable.
   Nothing is registered, started or written.
   A world not on the list (no registry row, hidden, or its folder swapped for a link) answers with no rows and a
   `because`, so a refusal cannot read as an empty restore.
   opts.maxListed lowers MAX_LISTED and opts.briefTotal lowers MAX_BRIEF_TOTAL and opts.gitReads MAX_GIT_READS and opts.gitMs MAX_GIT_READ_TOTAL_MS (tests). */
function listRestoredAgents(opts = {}) {
  // create.js freezes store.ROOT when first required, so 4c's caller sets the store root before its first listing.
  const nameOk = opts.nameOk || ((n) => require('./create').NAME_RE.test(n));
  const worldDir = worldDirOf(opts.base, opts.world);
  const listable = worldDir && realDir(worldDir) && onTheList(opts.base, opts.world.id);
  if (!listable) return { agents: [], shared: [], more: false, because: 'this is not a Kosmos on your list, so nothing in it is offered' };
  // An ordinary world's own agents are not restored ones: only a world prepare made is listed.
  if (!markCertainlyPresent(opts.base, opts.world)) return { agents: [], shared: [], more: false, because: 'this Kosmos was not made for a restore, so nothing in it is offered' };
  const roots = worlds.envOverridesFor(opts.base, opts.world);
  const budget = { left: Number.isSafeInteger(opts.briefTotal) && opts.briefTotal >= 0 ? Math.min(opts.briefTotal, MAX_BRIEF_TOTAL) : MAX_BRIEF_TOTAL,
    gitReads: Number.isSafeInteger(opts.gitReads) && opts.gitReads >= 0 ? Math.min(opts.gitReads, MAX_GIT_READS) : MAX_GIT_READS,
    gitUntil: Date.now() + (Number.isSafeInteger(opts.gitMs) && opts.gitMs >= 0 ? Math.min(opts.gitMs, MAX_GIT_READ_TOTAL_MS) : MAX_GIT_READ_TOTAL_MS) };
  const cap = Number.isSafeInteger(opts.maxListed) && opts.maxListed > 0 ? Math.min(opts.maxListed, MAX_LISTED) : MAX_LISTED;
  const agents = [], shared = [];
  let more = false;
  const full = () => { if (agents.length + shared.length >= cap) { more = true; return true; } return false; };
  const entriesOf = (parent) => {
    if (!parent || !realDir(parent)) return [];
    const listed = namesIn(parent, MAX_ENTRIES_READ);
    if (!listed) { more = true; return []; }   // a folder that cannot be read leaves the list incomplete
    if (listed.cut) more = true;
    return listed.names;
  };
  const isTopFolder = (parent, n) => {
    if (n.startsWith('.')) return false;
    try { const st = fs.lstatSync(path.join(parent, n)); return st.isDirectory() || st.isSymbolicLink(); } catch { return false; }
  };
  // Asked before any capped loop, so no number of entries can hide it.
  const workersGit = roots.AGENT_WORKFORCE_WORKERS && realDir(roots.AGENT_WORKFORCE_WORKERS) ? gitIn(roots.AGENT_WORKFORCE_WORKERS) : [];
  const workersNames = entriesOf(roots.AGENT_WORKFORCE_WORKERS);
  const gitAbove = workersGit.length > 0 || workersNames.some((n) => n.toLowerCase() === GIT);
  // What the top of workers holds is read by every agent below it (briefs walked up to, start-time files, git).
  const workersTop = roots.AGENT_WORKFORCE_WORKERS && realDir(roots.AGENT_WORKFORCE_WORKERS) ? runsIn(roots.AGENT_WORKFORCE_WORKERS, budget) : [];
  if (workersTop.includes(CUT)) more = true;
  if (isGit(workersTop)) workersTop.push(GIT_WHY);
  if (workersTop.length) shared.push({ where: 'workers', label: '(the workers folder itself)', runs: workersTop });
  const scan = (parent, from, names) => {
    for (const folder of names) {
      if (full()) return;
      const at = path.join(parent, folder);
      const label = labelOf(folder);
      if (from === 'workers' && !isTopFolder(parent, folder)) {
        if (folder.startsWith('.')) continue;   // named in the "(the workers folder itself)" row
        shared.push({ where: 'workers', label, runs: [] });
        continue;
      }
      let st;
      try { st = fs.lstatSync(at); } catch { continue; }
      if (st.isSymbolicLink()) { agents.push({ folder, label, from, name: null, dir: at, brief: null, runs: [], because: 'it is a link to somewhere else, so it was not opened' }); continue; }
      if (!st.isDirectory()) continue;
      const runs = runsIn(at, budget);
      const brief = briefsIn(at).plain[0] || null;
      let because = null, name = null;
      if (from === 'elsewhere') because = 'its folder was kept outside the workers folder, so it cannot be started from where it is';
      else if (!nameOk(folder)) because = 'its folder name cannot be used to start it here';
      else name = folder;
      if (!because && !brief) because = 'it has no instructions file, so it may not be an agent';
      // NTFS aliases of .git (a trailing dot or space, an 8.3 short name) are refused by restoresink.js plainSegments
      // for anything the restore wrote; gitIn's lstat answers for what else is there.
      if (!because && isGit(runs)) because = 'it holds a git folder, whose settings can run commands as soon as it starts';
      if (!because && runs.includes(UNREADABLE)) because = 'its folder could not be read, so what it loads at start could not be seen';
      if (runs.includes(CUT)) {
        more = true;
        if (!because) because = 'it holds more entries than were checked, so what it loads at start could not all be seen';
      }
      agents.push({ folder, label, from, name, dir: at, brief, runs, because });
    }
  };
  const pr = roots.AGENT_WORKFORCE_PROJECTS;
  const projectsTop = pr && realDir(pr) ? runsIn(pr, budget, true) : [];
  if (projectsTop.includes(CUT)) more = true;
  if (isGit(projectsTop)) projectsTop.push(GIT_WHY);
  if (projectsTop.length) shared.push({ where: 'projects', label: '(the projects folder itself)', runs: projectsTop });
  scan(roots.AGENT_WORKFORCE_WORKERS, 'workers', workersNames);
  if (opts.restoreDir === path.join(worldDir, RESTORE_DIR) && realDir(opts.restoreDir)) {
    const agentsDir = path.join(opts.restoreDir, 'agents');
    scan(agentsDir, 'elsewhere', entriesOf(agentsDir));
  }
  for (const n of entriesOf(pr)) {
    if (full() || n.startsWith('.')) continue;   // dot-entries are named in the "(the projects folder itself)" row
    if (!isTopFolder(pr, n)) { shared.push({ where: 'projects', label: labelOf(n), runs: [] }); continue; }
    const runs = realDir(path.join(pr, n)) ? runsIn(path.join(pr, n), budget, true) : ['it is a link'];
    if (runs.includes(CUT)) more = true;
    if (isGit(runs)) runs.push(GIT_WHY);
    if (runs.length) shared.push({ where: 'projects', label: labelOf(n), runs });
  }
  if (gitAbove) {   // folded: APFS and NTFS read .GIT as .git
    for (const a of agents) if (!a.because) a.because = 'the restored workers folder holds a git folder, whose settings can run commands for every agent in it';
  }
  return { agents, shared, more };
}

/* A listing's bound in the child, and what it may print: git's 22 s (20 s of reads plus one 2 s read past it) and
   32 MB of briefs together come to about 25 s, so a minute is room to spare. 1,000 rows of labels and `runs` lines fit well inside 32 MB.
   Past either, the child is killed and the listing reads as failed, never as empty. */
const LIST_CHILD_TIMEOUT_MS = 60 * 1000;
const LIST_CHILD_STDOUT_MAX = 32 * 1024 * 1024;
const LIST_FAILED = 'the restored agents could not be listed, so nothing in this Kosmos is offered yet';
const listing = new Map();   // one listing per world at a time: key -> the answer in flight
const listChildren = new Set();
let listingsStopped = false;   // between stopListings and startListings: the board is stopping, so no new child starts

/* listRestoredAgents for `world`, run in a child process (engine/restoreworld-child.js) with that world's folders in
   its environment, so the board's event loop never waits on it and create.js there takes the Restored world's store
   root. Resolves to listRestoredAgents's own answer; any failure (the child timing out, printing too much, or saying
   something that is not a listing) resolves to no rows, `more`, and a `because`, as does a refusal from
   listRestoredAgents itself (which in-process answers `more: false`). A consumer refuses on `because`, which every
   refusal carries; `more` alone does not tell a refusal from a cut list.
   One listing per world at a time: a second ask while one runs gets the same answer (one object: do not change it).
   stopListings ends them all and refuses every ask until startListings (the board calls them as it stops and starts,
   so no child outlives a board). A refusal from listRestoredAgents itself is given the same shape (more: true).
   The child reports its own store root, and a listing from any root but the Restored world's is refused: the env is
   what keeps create.js there off the board's store, so it is checked, not assumed. opts: { base, world, restoreDir? }.
   deps: { execFile, env } (tests; env is the board's own, process.env by default). */
function listRestoredAgentsInChild(opts = {}, deps = {}) {
  const failed = (because) => Object.freeze({ agents: Object.freeze([]), shared: Object.freeze([]), more: true, because });
  const world = opts.world;
  if (world && world.id === worlds.DEFAULT_ID) return Promise.resolve(failed('this Kosmos was not made for a restore, so nothing in it is offered'));
  if (!world || typeof world.id !== 'string' || typeof opts.base !== 'string' || !path.isAbsolute(opts.base)) return Promise.resolve(failed(LIST_FAILED));
  if (listingsStopped) return Promise.resolve(failed(LIST_FAILED));
  const key = JSON.stringify([path.resolve(opts.base), world.id, opts.restoreDir ? path.resolve(opts.restoreDir) : '']);
  if (listing.has(key)) return listing.get(key);
  let env;
  try {
    // That world's environment as worlds.applyWorldEnv builds it, marker included, from the pre-world roots and the
    // SAME base the listing reads, so the child's store root, anything it starts, and the folders it lists are one
    // world's. (applyAgentWorldEnv would derive the base from the env, which can differ from opts.base.)
    env = worlds.preWorldEnv(deps.env || process.env);
    if (!worlds.applyWorldEnv(env, opts.base, { id: world.id }).AGENT_WORKFORCE_DATA) return Promise.resolve(failed(LIST_FAILED));
  } catch { return Promise.resolve(failed(LIST_FAILED)); }
  const execFile = deps.execFile || childProcess.execFile;
  const args = [path.join(__dirname, 'restoreworld-child.js'), 'list', opts.base, world.id].concat(opts.restoreDir ? [opts.restoreDir] : []);
  let settled = false;
  let mine = null;   // this ask's own entry: a killed child calling back late must not remove a newer ask's
  const answer = new Promise((resolve) => {
    let child = null;
    const done = (l) => { settled = true; if (child) listChildren.delete(child); if (mine && listing.get(key) === mine) listing.delete(key); resolve(l); };
    try {
      child = execFile(process.execPath, args, { env, timeout: LIST_CHILD_TIMEOUT_MS, maxBuffer: LIST_CHILD_STDOUT_MAX, windowsHide: true }, (err, stdout) => {
        if (err) return done(failed(LIST_FAILED));
        let j;
        try { j = JSON.parse(String(stdout).trim().split('\n').pop()); } catch { return done(failed(LIST_FAILED)); }
        if (j && j.ok === false && typeof j.because === 'string') return done(failed(j.because));
        let want;
        try { want = path.resolve(worlds.worldStoreRoot(opts.base, world)); } catch { want = null; }
        const l = j && j.ok === true && want && typeof j.root === 'string' && path.resolve(j.root) === want ? j.listing : null;
        const shaped = l && Array.isArray(l.agents) && Array.isArray(l.shared) && typeof l.more === 'boolean'
          && (l.because === undefined || typeof l.because === 'string')
          && l.agents.concat(l.shared).every((row) => row !== null && typeof row === 'object' && !Array.isArray(row));
        if (!shaped) return done(failed(LIST_FAILED));
        // The listing's own refusal (a world not on the list, or not made for a restore) in the refusal shape too, so
        // a screen keying on `more` never reads it as an empty restore.
        if (typeof l.because === 'string') return done(failed(l.because));
        for (const row of l.agents.concat(l.shared)) { if (Array.isArray(row.runs)) Object.freeze(row.runs); Object.freeze(row); }
        Object.freeze(l.agents); Object.freeze(l.shared);
        done(Object.freeze(l));   // shared by every ask for this world while it ran, so nobody's change reaches another
      });
      if (child && !settled) listChildren.add(child);
    } catch { done(failed(LIST_FAILED)); }
  });
  mine = answer;
  if (!settled) listing.set(key, answer);   // an answer given at once (a spawn that threw) holds no place
  return answer;
}
function startListings() { listingsStopped = false; }   // the board is starting: listings may run again
/* The board is stopping: ends every listing child still running (each answers a refusal through its own callback) and
   refuses every later ask, so no child outlives the board. */
function stopListings() {
  listingsStopped = true;
  for (const c of listChildren) { try { c.kill(); } catch { /* gone */ } }
  listChildren.clear();
  listing.clear();   // an ask after the stop is refused above, never handed a killed child's answer
}

module.exports = { memberTag, prepareRestoreWorld, finishRestoreWorld, finishBoard, listRestoredAgents, listRestoredAgentsInChild, startListings, stopListings, isRestoredWorld, worldName,
  RESTORE_DIR, RESTORED_MARK, BRIEFS, LIST_CHILD_TIMEOUT_MS };
