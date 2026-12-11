'use strict';
/**
 * `Kosmos.exe --uninstall`, the half that is already a fact in the engine
 * (win32-installer-native, installer audit W-27a).
 *
 * 🛑 WHY THIS IS NODE AND NOT THE LAUNCHER. Deleting the folder was the only "uninstall" a
 * Windows user had, and it left `Kosmos\board` and every `Kosmos\agent-*` task firing at each
 * sign-in, plus both data folders. Removing those needs the task names, the schtasks seam, the
 * anchor's folder, the store's folder, every Kosmos's project and working folders and the board's
 * identity probe, and every one of them is already derived once, in win32job, win32board,
 * win32anchor, store, worlds and win32handoff. A C# copy in the launcher would be a second
 * derivation of each (convention 5). So the launcher asks the questions and shows the answer, and
 * this module does the removing.
 *
 * 🔑 IN ORDER, EACH STEP WITH ITS OWN RESULT, NOTHING SILENTLY SKIPPED:
 *   1. ask the board's port who answers, on every address a board of this user could be on
 *      (win32handoff.probeBoardOnEveryAddress, the identity probe). A Kosmos
 *      board its logon task did NOT start (a double-clicked Kosmos.exe, say) is out of reach of
 *      every task command, and could re-register tasks and re-create folders behind the removal,
 *      so NOTHING is changed and the person is told to close Kosmos first;
 *   2. read every task in Task Scheduler's Kosmos folder from the machine's whole task list
 *      (win32job.kosmosFolderTasks, locale-independent);
 *   3. switch the board's task off and end the board. If a board was answering, wait for it to
 *      stop; one that still answers means no agent task is removed and no folder deleted, and the
 *      board task's switch is put back the way it was read;
 *   4. every agent task, of every Kosmos: disable, end, remove (win32job, by the world its own
 *      path names);
 *   5. a task in the folder that is neither is LEFT, and named, never guessed at;
 *   6. remove the board's task;
 *   7. read the whole task list AGAIN. Only a list that shows no Kosmos task at all, and a port
 *      where no Kosmos board answers, lets a folder go. Success is never inferred from what
 *      schtasks printed, which is translated;
 *   8. %LOCALAPPDATA%\Kosmos (the anchor's folder) goes only when it is exactly the plain
 *      `<LOCALAPPDATA>\Kosmos`, is neither the data folder nor overlaps it, and is not inside a
 *      projects or working folder;
 *   9. on the second yes, %APPDATA%\Kosmos (the store) is emptied EXCEPT every Kosmos's projects
 *      and working folders, which are kept with the folders above them, and each is named. When
 *      the list of Kosmoses cannot be read, or a kept folder IS the store or holds it, the store is
 *      not touched at all.
 * Every refusal and failure comes back as a sentence naming what was left behind.
 *
 * ⚠️ GATED TWICE (convention 3). `uninstall()` refuses without `liveExecutionAllowed`, and the
 * CLI below is a dry run unless `--yes`, which only the launcher passes, after the person
 * confirmed (engine/win32update.js's S2 CLI shape). Under both, win32job and win32board refuse
 * schtasks from any test process.
 *
 * The launcher's CLI:
 *     node app\engine\win32uninstall.js --uninstall --port <n> [--delete-data] [--root <bundle>] [--report <file>] [--yes]
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const launchidentity = require('./launchidentity');
const liveExec = require('./live-execution');
const store = require('./store');
const win32anchor = require('./win32anchor');
const win32board = require('./win32board');
const win32job = require('./win32job');
const worlds = require('./worlds');

/* How a folder delete waits for the processes the task ends just ended to let go of their files.
   `/End` to node exiting measured about 2s (engine/win32orphan.js); an agent's own tree or a virus
   scanner can hold a handle a little longer. removeFolderWithRetries tries again itself (fs.rmSync's
   own maxRetries did not, measured): 20 tries 500ms apart is 10s. The wait for an ended board to stop
   answering is the same budget, polled at
   the same interval, because it is the same process leaving. */
const FOLDER_DELETE_TRIES = 20;
const FOLDER_DELETE_WAIT_MS = 500;
const BOARD_GONE_WAIT_MS = FOLDER_DELETE_TRIES * FOLDER_DELETE_WAIT_MS;
/* Round 6, finding 1: that wait is also bounded by the clock, and one look can take up to
   win32handoff.EVERY_ADDRESS_LOOK_WORST_MS (a bind host name to resolve, a connect, an answer). So the clock
   bound allows at least BOARD_GONE_MIN_LOOKS whole looks with their waits, and is never less than
   BOARD_GONE_WAIT_MS. Looks that come back at once (every address refusing) still end on the count bound,
   after about BOARD_GONE_WAIT_MS. */
const BOARD_GONE_MIN_LOOKS = 2;
const BOARD_GONE_CLOCK_MS = Math.max(BOARD_GONE_WAIT_MS, BOARD_GONE_MIN_LOOKS * (require('./win32handoff').EVERY_ADDRESS_LOOK_WORST_MS + FOLDER_DELETE_WAIT_MS));

/* How many paths that would not delete are named one by one before the rest are counted. Enough
   for a person to act on the usual one or two locked files; a long list says the same thing. */
const MAX_NAMED_LEFTOVERS = 10;

/* Round 3, finding 3: once the folders went, how long before one last look for a Kosmos task or a board.
   It catches a board that registers its task, or comes up, within 3s of the folders going. A board that
   reaches its registration later is not seen (the plan's known limits). The value is from
   engine/win32handoff.js's measured ~2s from a board's boot to its hand-off, where it registers. */
const REREGISTER_SETTLE_MS = 3000;
const RESTART_THEN_REMOVE_AGAIN = 'Restart your computer, then remove Kosmos again.';

const REFUSED_WITHOUT_CONFIRM = 'Kosmos was not removed, because the removal was not confirmed';
const KOSMOS_STILL_OPEN = 'Kosmos is still open. Close Kosmos, then remove it again.';
/* #5999: what a person does about entries Kosmos could not take out of the file named by `where`. Removing Kosmos again
   is the fix (the launcher keeps its Remove entry while anything is left); editing by hand is not advised: on Windows
   only the argument line names kosmos-report-hook, and deleting that line alone leaves a broken entry (round 3). */
const CLAUDE_UNTIL = 'Claude Code may show an error each time it uses a tool';
const GEMINI_UNTIL = 'Gemini CLI may show a hook error while it runs';   // kosmos#8361: Gemini's leftover is not measured
const hooksByHand = (where, runner) => 'Close any other program that may be using ' + where + ', then remove Kosmos again. Until then '
  + (runner && runner.both ? CLAUDE_UNTIL + ', and ' + GEMINI_UNTIL : runner && runner.app ? GEMINI_UNTIL : CLAUDE_UNTIL);
const STARTUP_UNREADABLE = 'Kosmos could not check whether it starts when you sign in. Nothing was removed. Try again in a minute.';
const STARTUP_WOULD_NOT_SWITCH_OFF = 'Kosmos could not switch off the job that starts it when you sign in, so nothing was removed. Try again in a minute';

const USAGE = 'usage: node engine/win32uninstall.js --uninstall --port <n> [--delete-data] [--root <folder>] [--report <file>] [--yes]';

function firstLine(value) {
  return String((value && value.message) || value || 'no detail').trim().split(/\r?\n/)[0];
}

/** One line of a report can never become two. */
function oneLine(sentence) {
  return String(sentence).replace(/\s*\r?\n\s*/g, ' ');
}

/**
 * What one path in the Kosmos folder is. The board by its one name, an agent by win32job's
 * prefix with its key parsed by launchidentity (so another Kosmos's agent is reached in its own
 * world), and anything else is not ours to guess at.
 */
function classifyTask(taskPath) {
  const at = String(taskPath);
  if (at.toLowerCase() === win32board.TASK_NAME.toLowerCase()) return { kind: 'board', path: at };
  /* #2988: the board's watchdog is Kosmos's own, removed with the board (win32board.remove). */
  if (at.toLowerCase() === win32board.WATCHDOG_TASK_NAME.toLowerCase()) return { kind: 'board-watchdog', path: at };
  if (at.startsWith(win32job.TASK_PREFIX)) {
    const parsed = launchidentity.parseKey(at.slice(win32job.TASK_PREFIX.length));
    if (parsed.name) return { kind: 'agent', path: at, name: parsed.name, worldId: parsed.worldId };
  }
  return { kind: 'other', path: at };
}

/* kosmos#10188: a sandboxed process names agents' tasks in KosmosSandbox\ (win32job.taskPrefix), while the tasks this
   uninstall found are the person's Kosmos\ ones; acting on them by name would reach the sandbox's own folder instead
   (a "removed" for a task never touched, or the sandbox's own agent of that name). So it leaves them, and says why. */
function agentsLeftBySandbox() {
  return win32job.taskPrefix() === win32job.TASK_PREFIX ? null
    : 'this runs in a sandbox, whose agents live in another Task Scheduler folder, so it leaves the person\'s agents alone';
}

/* Switches off, ends and removes each agent task uninstall found, recording why one was not removed in `said` (path ->
   sentence). In a sandbox it touches none of them (agentsLeftBySandbox) and records that reason instead. */
function removeAgentTasks(tasks, said) {
  const sandboxNote = agentsLeftBySandbox();
  for (const task of tasks.filter((t) => t.kind === 'agent')) {
    if (sandboxNote) { said.set(task.path.toLowerCase(), sandboxNote); continue; }
    win32job.disable(task.name, task.worldId);
    win32job.end(task.name, task.worldId);
    const removed = win32job.remove(task.name, task.worldId);
    if (!removed.ok) said.set(task.path.toLowerCase(), removed.because);
  }
}

/* kosmos#10190: ends and removes every TEST-AGENT task (KosmosSandbox\agent-<leaf>, win32job.isSandboxAgentTask) in
   the folder throwaway (test) boards register their agents in (kosmos#10188); anything else there is named in a note
   and left alone, as uninstall's first read found them (kosmosFolderTasks' sandboxPaths). Returns what it
   tried, for reportSandboxLeftovers to confirm against the read after. Only the product does this: in any sandboxed
   process (guardBoot not null, the fail-closed one included) it touches nothing and reports nothing, as it would
   reach another live test's agents. */
function removeSandboxLeftovers(found, notes) {
  if (win32job.guardBoot() !== null || !found || !found.known) return [];
  const paths = found.sandboxPaths || [];
  /* Review 3: a task there that is not a test agent's is named in a note and left alone. Reported as left it would
     keep every removal unfinished, and a second removal would refuse it the same way. */
  const strange = paths.filter((at) => !win32job.isSandboxAgentTask(at));
  if (strange.length && notes) {
    notes.push('Task Scheduler\'s KosmosSandbox folder holds ' + (strange.length === 1 ? 'a task' : 'tasks') + ' Kosmos does not recognise ('
      + strange.join(', ') + '), so it left ' + (strange.length === 1 ? 'it' : 'them') + ' in place.');
  }
  return paths.filter((at) => win32job.isSandboxAgentTask(at)).map((at) => {
    const r = win32job.removeSandboxTask(at);
    return { path: at, because: r.ok ? null : r.because };
  });
}

/* kosmos#10190: whether each one went is READ, as for the person's tasks: gone from the read after is removed. One
   still there is a note with how to delete it by hand, never `left` (review 4): these are not the person's agents,
   so they neither hold the person's folders back nor keep the person's removal unfinished. */
function reportSandboxLeftovers(tried, after, done, notes) {
  if (!tried.length) return;
  if (!after || !after.known) {
    notes.push('Kosmos tried to remove startup jobs a Kosmos test left behind (' + tried.map((t) => t.path).join(', ')
      + ') but could not read Task Scheduler again to check. If they are still there, delete them in Task Scheduler (Task Scheduler Library, then KosmosSandbox).');
    return;
  }
  const remaining = new Set((after.sandboxPaths || []).map((at) => at.toLowerCase()));
  for (const t of tried) {
    if (!remaining.has(t.path.toLowerCase())) done.push('removed a startup job a Kosmos test left behind (' + t.path + ')');
    else notes.push('A startup job a Kosmos test left behind (' + t.path + ') is still in Task Scheduler' + (t.because ? ' (' + t.because + ')' : '')
      + '. Delete it in Task Scheduler (Task Scheduler Library, then KosmosSandbox).');
  }
}

function agentLabel(task) {
  const inWorld = launchidentity.isDefaultWorld(task.worldId) ? '' : ' in the Kosmos "' + task.worldId + '"';
  return 'the startup job for the agent "' + task.name + '"' + inWorld + ' (' + task.path + ')';
}

/** What a Kosmos task is called in the report, by its kind. */
function taskLabel(task) {
  if (task.kind === 'agent') return agentLabel(task);
  if (task.kind === 'board') return 'the startup job for the Kosmos board (' + task.path + ')';
  if (task.kind === 'board-watchdog') return 'the job that starts the Kosmos board again if it stops (' + task.path + ')';
  return 'a task named ' + task.path + ' in Task Scheduler\'s Kosmos folder';
}

/** Case-insensitive on Windows, where paths are; exact elsewhere. For names, not the disk. */
function isSameOrInside(child, parent, platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const fold = (s) => (platform === 'win32' ? s.toLowerCase() : s);
  const c = fold(p.resolve(String(child))).replace(/[\\/]+$/, '');
  const r = fold(p.resolve(String(parent))).replace(/[\\/]+$/, '');
  if (!r) return false;
  return c === r || c.startsWith(r + p.sep);
}

/**
 * A folder as the disk names it, for comparing two folders: its real path when it exists
 * (`realpathSync.native` expands an 8.3 short name and resolves a junction), otherwise its
 * resolved spelling; always with one kind of separator, without a trailing one, and lower-cased,
 * because Windows paths are not case-sensitive.
 */
function onDisk(dir) {
  let at;
  try { at = fs.realpathSync.native(dir); } catch { at = path.resolve(String(dir)); }
  return at.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
}
/** Is `child` the same folder as `parent`, or inside it? */
function onDiskInside(child, parent) {
  const c = onDisk(child);
  const r = onDisk(parent);
  return c === r || c.startsWith(r + '/');
}

/**
 * Why this folder must not be deleted, or null. The folder must be the one Kosmos derives
 * (`leaf`), and it must not hold the person's user folder or the Kosmos folder this removal is
 * running from. (The projects and working folders are handled by what is kept, keptRoots.)
 */
function folderRefusal(dir, g) {
  const p = g.platform === 'win32' ? path.win32 : path.posix;
  if (!dir || !p.isAbsolute(dir)) return 'we could not work out where it is';
  if (p.basename(dir).toLowerCase() !== String(g.leaf).toLowerCase()) return 'it is not a folder named ' + g.leaf;
  if (g.home && isSameOrInside(g.home, dir, g.platform)) return 'your user folder is inside it';
  if (g.bundleRoot && isSameOrInside(g.bundleRoot, dir, g.platform)) return 'Kosmos is running from inside it (' + g.bundleRoot + ')';
  return null;
}

/* The errors Windows gives while another process still holds a file in the folder (a node.exe that
   /End has not finished ending, an editor): worth trying again. Anything else is final at once. */
const FOLDER_DELETE_RETRY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 🛑 THE RETRIES ARE HERE, NOT IN fs.rmSync (round 3, finding 4, measured). With a file in the folder held
 * open without sharing, `fs.rmSync`'s own `maxRetries` gave up at once: EPERM on the folder after 4ms
 * (Node 26, this box). So each try is one plain rmSync, and a held folder is tried FOLDER_DELETE_TRIES
 * times, FOLDER_DELETE_WAIT_MS apart, before its error is reported.
 */
function removeFolderWithRetries(dir, wait) {
  const pause = typeof wait === 'function' ? wait : sleepSync;
  for (let attempt = 1; ; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (e) {
      if (attempt >= FOLDER_DELETE_TRIES || !FOLDER_DELETE_RETRY_CODES.has(e && e.code)) throw e;
      pause(FOLDER_DELETE_WAIT_MS);
    }
  }
}

/* A junction or symbolic link goes as a link: the folder it points at is never entered. */
function removeLink(at) {
  try { fs.rmdirSync(at); } catch { fs.unlinkSync(at); }
}

function isLink(at) {
  try { return fs.lstatSync(at).isSymbolicLink(); } catch { return false; }
}

/**
 * Every Kosmos's projects folder and agents' working folder: what the second yes must never take.
 *
 * 🛑 ROUND 1, FINDING 1. A named Kosmos keeps its projects and workers INSIDE the data root
 * (`<data>\worlds\<id>\projects`, `...\workers`), so guarding only the default projects folder let
 * "also delete chats and settings" delete a named Kosmos's work. The roots here come from the ONE
 * derivation, `worlds.envOverridesFor`, for every Kosmos the registry names AND every world folder
 * on disk the registry no longer names (its work is still somebody's), plus the default Kosmos's
 * own roots (`projects.projectsRoot`, `store.workersRootFor`).
 *
 * ⚠️ FAIL CLOSED. `worlds.readRegistry` quietly falls back to the default Kosmos when the file is
 * unreadable, which is right for a board and wrong here: a registry that exists but cannot be
 * read, or names a Kosmos it drops, or a world FOLDER whose name is not a safe id, means we do not
 * know what is somebody's work, and nothing in the data folder is deleted. A plain FILE in the
 * worlds folder (Explorer's `desktop.ini`, say) is nobody's Kosmos and is not a reason to stop
 * (round 2, finding 6).
 *
 * Returns `{known: true, roots: [{dir, sentence}]}` or `{known: false, because}`.
 */
function keptRoots(o) {
  const base = o.dataDir;
  const file = worlds.registryPath(base);
  let namedIds = null;
  if (fs.existsSync(file)) {
    let obj;
    try { obj = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      return { known: false, because: 'the list of your Kosmoses (' + file + ') could not be read (' + firstLine(e) + ')' };
    }
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.worlds)) {
      return { known: false, because: 'the list of your Kosmoses (' + file + ') is not in a shape Kosmos can read' };
    }
    namedIds = obj.worlds.map((w) => (w && typeof w.id === 'string' ? w.id : null));
  }
  const listed = worlds.listWorlds(base);
  if (namedIds && namedIds.some((id) => id === null || !listed.some((w) => w.id === id))) {
    return { known: false, because: 'the list of your Kosmoses (' + file + ') names a Kosmos Kosmos cannot read safely' };
  }
  const candidates = listed.slice();
  const worldsFolder = path.dirname(worlds.worldBaseDir(base, { id: 'kosmos' }));
  try {
    for (const entry of fs.readdirSync(worldsFolder, { withFileTypes: true })) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (candidates.some((w) => w.id === entry.name)) continue;
      candidates.push({ id: entry.name, name: entry.name });
    }
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return { known: false, because: 'the folder of your Kosmoses (' + worldsFolder + ') could not be read (' + firstLine(e) + ')' };
  }
  const roots = [];
  for (const world of candidates) {
    let overrides;
    try { overrides = worlds.envOverridesFor(base, world); } catch (e) {
      return { known: false, because: 'a Kosmos folder in ' + worldsFolder + ' has a name Kosmos cannot use safely (' + world.id + ')' };
    }
    const isDefault = world.id === worlds.DEFAULT_ID;
    const projects = isDefault ? o.projectsRoot : overrides.AGENT_WORKFORCE_PROJECTS;
    const workers = isDefault ? store.workersRootFor(o.env, o.home, 'win32') : overrides.AGENT_WORKFORCE_WORKERS;
    const whose = isDefault ? '' : ' for the Kosmos "' + (world.name || world.id) + '"';
    roots.push({ dir: projects, sentence: 'Your projects' + whose + ' were kept in ' + projects + '.' });
    roots.push({ dir: workers, sentence: 'Your agents\' working folders' + whose + ' were kept in ' + workers + '.' });
  }
  return { known: true, roots };
}

/**
 * Delete everything in `dir` except `keep` (folders, or files: #8377 keeps an unfinished Gemini record), keeping each kept one's parents. Links are
 * removed as links, or kept when they lead to a kept folder; they are never followed. Returns EVERY
 * path that could not be deleted (round 2, finding 7: one failure used to stop every folder above
 * it being tidied, unreported).
 */
function deleteAllExcept(dir, keep, rm) {
  const kept = keep.map(onDisk);
  const holdsKept = (at) => { const d = onDisk(at); return kept.some((k) => k === d || k.startsWith(d + '/')); };
  const failures = [];
  const walk = (folder) => {
    let names;
    try { names = fs.readdirSync(folder); } catch (e) { failures.push(folder + ' (' + firstLine(e) + ')'); return true; }
    let staysHere = false;
    for (const name of names) {
      const at = path.join(folder, name);
      let st;
      try { st = fs.lstatSync(at); } catch { continue; }
      if (holdsKept(at) && (st.isSymbolicLink() || kept.includes(onDisk(at)))) { staysHere = true; continue; }
      if (st.isSymbolicLink()) {
        try { removeLink(at); } catch (e) { failures.push(at + ' (' + firstLine(e) + ')'); staysHere = true; }
        continue;
      }
      if (st.isDirectory() && holdsKept(at)) {
        if (walk(at)) { staysHere = true; continue; }
        try { fs.rmdirSync(at); } catch (e) { failures.push(at + ' (' + firstLine(e) + ')'); staysHere = true; }
        continue;
      }
      try { rm(at); } catch (e) { failures.push(at + ' (' + firstLine(e) + ')'); staysHere = true; continue; }
      if (fs.existsSync(at)) { failures.push(at + ' (it was still there after deleting it)'); staysHere = true; }
    }
    return staysHere;
  };
  if (!walk(dir)) {
    try { fs.rmdirSync(dir); } catch (e) { failures.push(dir + ' (' + firstLine(e) + ')'); }
  }
  return failures;
}

/** Every leftover, named up to MAX_NAMED_LEFTOVERS and counted after that. */
function leftoverList(failures) {
  const named = failures.slice(0, MAX_NAMED_LEFTOVERS).join('; ');
  const more = failures.length - MAX_NAMED_LEFTOVERS;
  return more > 0 ? named + '; and ' + more + ' more' : named;
}

/* #5999: the Claude settings files Kosmos's report hooks may be in: the default account's (as the board wires it,
   engine/accounts.js wireDefaultHooks, and trust.defaultAgentSettings's override) and every ~/.claude-* account's
   (accounts.prepare). A folder that is not an account is still looked in: a hook of ours there errors the same. */
function claudeSettingsFiles(home, env) {
  const files = [env.AGENT_WORKFORCE_CLAUDE_SETTINGS || path.join(home, '.claude', 'settings.json')];
  try {
    for (const d of fs.readdirSync(home).sort()) if (d.startsWith('.claude-')) files.push(path.join(home, d, 'settings.json'));
  } catch { /* no home listing: the default file alone */ }
  return [...new Set(files)];
}

/* kosmos#8361: the Gemini settings files Kosmos writes its report hooks into: the default agent home's (create.js
   defaultAgentGeminiHome), every named account's, whose CLI storage home is the .gemini folder inside
   ~/.gemini-<label> (geminiaccounts.js), and each key home under the data folder (win32keyed.js defaultKeyHome), which
   stays when the data is kept. A hook left there names this install's node.exe, which the person deletes next, so Gemini
   cannot run it. */
function geminiSettingsFiles(home, env) {
  const files = [path.join(env.AGENT_WORKFORCE_GEMINI_HOME || path.join(home, '.gemini'), 'settings.json')];
  try {
    for (const d of fs.readdirSync(home).sort()) if (d.startsWith('.gemini-')) files.push(path.join(home, d, '.gemini', 'settings.json'));
  } catch { /* no home listing: the default file alone */ }
  try {
    const keyHomes = path.join(store.dataRootFor('win32', home, env), 'gemini-key-home');
    for (const d of fs.readdirSync(keyHomes).sort()) files.push(path.join(keyHomes, d, '.gemini', 'settings.json'));
  } catch { /* no key homes */ }
  return [...new Set(files)];
}

/* kosmos#8361: the named Codex homes Kosmos's sign-in makes (~/.codex-<label>), the only ones the Codex hook
   (codexhooks.js, #8348) is ever written into; never the person's own ~/.codex. */
function codexHomes(home) {
  try { return fs.readdirSync(home).sort().filter((d) => d.startsWith('.codex-')).map((d) => path.join(home, d)); } catch { return []; }
}

/* #5999: take THIS install's report hooks out of every Claude settings file (kosmos#8361: and every Gemini one, and the Codex hook in each ~/.codex-<label>, below). Left in, each one points at a script in
   the folder the person deletes next, and Claude Code reports an error on every tool call from then on. Only entries
   that are ours AND point inside `bundleRoot` go, plus ours that point at a script that is already gone (an added
   account keeps the folder Kosmos ran from when it was added), through reporthook.unwireInstall, under the #3088 lock
   the writers take. A file that cannot be read, locked or saved is named, never rewritten wrong. */
function unwireHooks(bundleRoot, home, env, gone, done, left, notes) {
  const reporthook = require('./reporthook');
  const filelock = require('./filelock');
  /* Every spelling of the folder the hook paths could carry: as given (made absolute), as Node records __dirname (the
     JS realpath, which is how the board built the hook path) and as Windows resolves it (realpath.native); a junction
     or a short 8.3 name can make those differ. */
  // A Windows-absolute folder is used as given (path.resolve off Windows would glue it onto the current folder).
  const given = /^([A-Za-z]:[\\/]|\\\\)/.test(bundleRoot) ? bundleRoot : path.resolve(bundleRoot);
  const roots = [given];
  for (const real of [fs.realpathSync, fs.realpathSync.native]) {
    try { const r = real(given); if (!roots.includes(r)) roots.push(r); } catch { /* the given path is enough */ }
  }
  for (const file of claudeSettingsFiles(home, env)) {
    try { unwireOne(file, roots, gone, filelock, reporthook, done, left, notes); }
    catch { left.push('Kosmos\'s entries in Claude Code\'s settings (' + file + '), which could not be checked. ' + hooksByHand('that file') + '.'); }
    try { unwireStatusLineOne(file, roots, gone, filelock, done, left, notes); }
    catch { notes.push('Claude Code\'s settings file ' + file + ' could not be checked for Kosmos\'s status line. If it has a "statusLine" entry naming kosmos-statusline.js, delete that entry.'); }
  }
  // kosmos#8361: Gemini's, by the same rules: only this install's entries, or ones whose script or node.exe is provably gone.
  const gemini = { marker: require('./geminisettings').MARKER, app: 'Gemini CLI', programToo: true };
  for (const file of geminiSettingsFiles(home, env)) {
    try { unwireOne(file, roots, gone, filelock, reporthook, done, left, notes, gemini); }
    catch { left.push('Kosmos\'s entries in Gemini CLI\'s settings (' + file + '), which could not be checked. ' + hooksByHand('that file', gemini) + '.'); }
  }
  // kosmos#8361: the Codex hook (#8348), only ever written into a named account's ~/.codex-<label>, never ~/.codex.
  for (const codexHome of codexHomes(home)) {
    let r;
    try { r = require('./codexhooks').unwireInstall(codexHome, roots, { gone, platform: 'win32' }); }
    catch { r = { ours: false, changed: false, unreadable: true, because: 'Kosmos\'s check of it failed' }; }   // review 5: not known to be ours
    if (r.changed) done.push('took Kosmos\'s file-edit hook out of Codex\'s settings (' + codexHome + ')' + (r.recordRemoved ? ', with its trust entry' : ''));
    // Review 8, as unwireOne: a busy lock is a leftover a retry can finish; one a retry cannot clear is a note.
    else if (r.ours && r.stuck) notes.push('Codex\'s settings in ' + codexHome + ' still have Kosmos\'s file-edit hook, which Kosmos could not take out ('
      + (r.because || 'the file did not change') + '). Delete hooks.json in that folder; Codex runs fine without it.');
    else if (r.ours) left.push('Kosmos\'s file-edit hook in Codex\'s settings (' + codexHome + '), which could not be taken out ('
      + (r.because || 'the file did not change') + '). Close the other program and remove Kosmos again, or delete hooks.json in that folder; Codex runs fine without it.');
    // Review 4: a hooks.json Kosmos could not read may be the person's own, so the advice is conditional.
    else if (r.unreadable) notes.push('Codex\'s hooks.json in ' + codexHome + ' could not be checked (' + r.because
      + '). If it names codex-report-bridge.js, it is Kosmos\'s and can be deleted; otherwise it is yours, leave it.');
  }
}

/* kosmos#8377: every record of the Gemini settings Kosmos filled in. create.js writes one under the data folder of the
   Kosmos the agent was made in, and a named Kosmos's board runs with its own data folder (worlds.envOverridesFor), so
   each named Kosmos has its own, while the values went into the person's one ~/.gemini. Leniently listed: a Kosmos
   whose id cannot name a folder safely is skipped (no board can have made one), and with --delete-data keptRoots
   refuses and names it. Throws only if the data folder itself cannot be found, which steps 8-9 also name. */
function geminiWroteRecords(home, env) {
  const gs = require('./geminisettings');
  const base = store.dataRootFor('win32', home, env);
  const recs = [path.join(base, gs.WROTE_FILE)];
  const add = (world) => {
    try {
      const r = path.join(store.dataRootFor('win32', home, Object.assign({}, env, worlds.envOverridesFor(base, world))), gs.WROTE_FILE);
      if (!recs.includes(r)) recs.push(r);
    } catch { /* not a Kosmos this can name safely */ }
  };
  try { for (const w of worlds.listWorlds(base)) add(w); } catch { /* no readable list: the folders below still count */ }
  try {
    const folder = path.dirname(worlds.worldBaseDir(base, { id: 'kosmos' }));
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) if (e.isDirectory() || e.isSymbolicLink()) add({ id: e.name });   // a junction too, as keptRoots counts it
  } catch { /* no named Kosmos */ }
  return recs;
}
/* kosmos#8377: put back the Gemini settings Kosmos filled in for a Gemini agent (the record #8376 writes, gemini-wrote.json in
   a data folder), as setup.sh's gemini_settings_undo does on a Mac and Linux. Only values still exactly as Kosmos set them
   go back; one the person changed since is kept and said. No record: nothing to do. The record's path is passed in so the report wording can be tested off Windows, where a win32 data path is not
   absolute. Everything undoWrites could not finish is a NOTE, never LEFT, as setup.sh's gemini_settings_undo says it
   on the Mac: its `left` mixes a settings file that is not JSON (no retry fixes it, so LEFT would fail every rerun
   for good) with a save that raced a running gemini, and a busy record lock is the same call. A record that still
   holds anything stays on disk (the caller keeps it out of the --delete-data deletion), so "the list is in" is true. */
/* filelock's default reasons speak as "we" and of writers; the person reads this one. */
function plainBecause(because) {
  if (!because) return 'it did not finish';
  if (/exclusive access|locked by another writer/.test(because)) return 'another program was using the list of what Kosmos filled in';
  return because;
}
const GEMINI_FOLDERS = 'your Gemini settings files (the settings.json in each .gemini folder)';
function undoGeminiWrites(rec, done, notes) {
  const gs = require('./geminisettings');
  /* Every Kosmos records the person's one ~/.gemini file separately, so two records can produce the same line. */
  const note = (line) => { if (!notes.includes(line)) notes.push(line); };
  if (!fs.existsSync(rec)) return;   // as undoWrites reads it: a link to nothing holds no list
  const r = gs.undoWrites(rec);
  const where = '; the list of what Kosmos filled in is in ' + rec;
  if (!r || r.done !== true) {
    note('The Gemini settings Kosmos filled in were not put back (' + plainBecause(r && r.because) + '), so they may still be in ' + GEMINI_FOLDERS + where + '.');
    return;
  }
  for (const f of r.restored || []) { const line = 'put back the Gemini settings Kosmos had filled in, in ' + f; if (!done.includes(line)) done.push(line); }
  for (const k of r.kept || []) note(k.key + ' in ' + k.file + ' was changed after Kosmos set it, so it was left as it is.');
  for (const f of r.left || []) note(f + ' could not be finished (it could not be read or saved, or it changed while this ran), so the Gemini settings Kosmos filled in are still in it' + where + '.');
}

/* kosmos#6213: Kosmos's status line, which Windows now wires too, comes out of the same files, under the same lock.
   Left in, Claude Code runs the deleted node.exe on every status line refresh. */
function unwireStatusLineOne(file, roots, gone, filelock, done, left, notes) {
  try { fs.lstatSync(file); } catch { return; }
  const allowance = require('./allowance');
  const opts = { gone };
  const BUSY = 'another program was writing it';
  const locked = filelock.withFileLock(file, () => allowance.unwireStatusLine(file, roots, opts),
    { busy: BUSY, cannotAccess: 'its folder would not let Kosmos lock it' });
  const r = locked && locked.ok === true ? locked.value
    : { ours: allowance.unwireStatusLine(file, roots, { ...opts, dryRun: true }).ours, changed: false, because: (locked && locked.because) || 'it could not be locked', busy: !!locked && locked.because === BUSY };
  const byHand = ' Delete its "statusLine" entry, the one naming kosmos-statusline.js.';
  if (r.changed) done.push('took Kosmos\'s status line out of Claude Code\'s settings (' + file + ')');
  // As unwireOne: a busy file is unfinished work a retry can finish; a file Kosmos cannot use is a note.
  else if (r.ours && r.busy) left.push('Kosmos\'s status line in Claude Code\'s settings (' + file + '), which could not be taken out (' + r.because + ').' + byHand);
  else if (r.ours) notes.push('Claude Code\'s settings file ' + file + ' still has Kosmos\'s status line (' + (r.because || 'it did not change') + ').' + byHand);
}

/* One settings file of unwireHooks. A retry can fix a busy lock or a failed save (left: the removal is not finished);
   it cannot fix a file Kosmos cannot use or a folder that refuses the lock (a note: the removal still finishes). */
function unwireOne(file, roots, gone, filelock, reporthook, done, left, notes, runner) {
  const who = (runner && runner.app) || 'Claude Code';
  const marker = (runner && runner.marker) || reporthook.MARKER;
  try { fs.lstatSync(file); } catch { return; }   // no file: nothing of ours to take out, and nothing to lock
  const BUSY = 'another program was writing it';
  const locked = filelock.withFileLock(file, () => reporthook.unwireInstall(file, roots, { gone, marker, programToo: !!(runner && runner.programToo) }),
    { busy: BUSY, cannotAccess: 'its folder would not let Kosmos lock it' });
  let r;
  if (locked && locked.ok === true) r = locked.value;
  else {
    // Not locked, so not touched. A read-only look says whether there was anything of ours to take out.
    const look = reporthook.unwireInstall(file, roots, { gone, dryRun: true, marker, programToo: !!(runner && runner.programToo) });
    const because = (locked && locked.because) || 'it could not be locked';
    r = { ours: look.ours, changed: false, unreadable: look.unreadable, because: look.unreadable ? look.because : because, stuck: because !== BUSY };
  }
  if (r.changed) {
    done.push('took Kosmos\'s entries out of ' + who + '\'s settings (' + file + ')'
      + (r.dead ? ', including entries left by an earlier Kosmos folder' : ''));
  } else if (r.ours && (r.unreadable || r.stuck)) {
    notes.push(who + '\'s settings file ' + file + ' still has Kosmos\'s entries, which Kosmos could not take out ('
      + r.because + '). Once that is fixed, delete each whole entry in the file that names ' + marker + '.');
  } else if (r.ours) {
    left.push('Kosmos\'s entries in ' + who + '\'s settings (' + file + '), which could not be taken out ('
      + (r.because || 'the file did not change') + '). ' + hooksByHand('that file', runner) + '.');
  }
}

/**
 * Is a Kosmos board open on the port, and did its logon task start it?
 *   `{answering: false}`                          no board: every address refused, or only a page that is not Kosmos
 *   `{answering: true, byTask: true|false|null}`  a Kosmos board answered; byTask says whether its task started it
 *   `{answering: true, byTask: false, unanswered}` no answer, only a timeout or a failed look (`unanswered` is
 *                                                  the outcome): a board that may be open. The first look reads
 *                                                  the board task on that (stopForUnansweredFirstLook): a task
 *                                                  that reads running goes on to be switched off, ended and
 *                                                  waited for; every later look counts it as still open.
 * A probe that cannot run is a failed look.
 */
async function boardOnPort(port, o) {
  const handoff = require('./win32handoff');
  /* Round 4, finding 1: every address a board of this user could be on, not 127.0.0.1 alone. */
  const probe = typeof o.probe === 'function' ? o.probe : (p) => handoff.probeBoardOnEveryAddress(p, o.env || process.env, undefined, o.lookup);
  let answer;
  try { answer = await probe(port); } catch { return { answering: true, byTask: false, unanswered: handoff.PROBE_OUTCOMES.ERROR }; }
  /* Round 3, finding 1: only a refused connection proves nobody is there. A board that did not answer
     in time, or a look that failed, may be a busy Kosmos board, the very one this must not run under.
     win32handoff.boardMayBeOpen is the one reading of that, shared with the move. `unanswered` says why,
     for the first look (round 4, finding 3). */
  if (!answer || !answer.answering) {
    if (!handoff.boardMayBeOpen(answer)) return { answering: false };
    return { answering: true, byTask: false, unanswered: (answer && answer.outcome) || handoff.PROBE_OUTCOMES.ERROR };
  }
  /* Something that is not a Kosmos board (no identity, no started-by-task word) cannot register a
     task or re-create a folder; only a Kosmos board stops the removal. */
  if (!answer.identity && typeof answer.startedByTask !== 'boolean') return { answering: false };
  if (typeof answer.startedByTask === 'boolean') return { answering: true, byTask: answer.startedByTask };
  /* A board older than the started-by-task word: Task Scheduler's own running state, true or unknown. */
  let running = null;
  try { running = win32board.status().running; } catch { running = null; }
  return { answering: true, byTask: running === true ? true : null };
}

function sleeperFor(o) {
  return typeof o.sleep === 'function' ? o.sleep : (ms) => new Promise((r) => setTimeout(r, ms));
}

/* Waits through answers AND timeouts: a board that stops answering in time is not a board that went.
   Round 7, finding 2: it stops once BOARD_GONE_WAIT_MS has passed by the clock and at least
   BOARD_GONE_MIN_LOOKS looks were made, or on the count bound, and never later than BOARD_GONE_CLOCK_MS. So
   quick looks end it near BOARD_GONE_WAIT_MS, as before round 6, and the slowest looks still get two whole
   looks. */
async function waitForBoardToGo(port, o) {
  const sleep = sleeperFor(o);
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const started = now();
  for (let waited = 0, looks = 1; ; waited += FOLDER_DELETE_WAIT_MS, looks += 1) {
    if (!(await boardOnPort(port, o)).answering) return true;
    const elapsed = now() - started;
    if (waited >= BOARD_GONE_WAIT_MS) return false;
    if (elapsed >= BOARD_GONE_WAIT_MS && looks >= BOARD_GONE_MIN_LOOKS) return false;
    if (elapsed >= BOARD_GONE_CLOCK_MS) return false;
    await sleep(FOLDER_DELETE_WAIT_MS);
  }
}

const TURN_SWITCH_BACK_ON = 'Turn "Start Kosmos when I sign in to Windows" back on in Settings';
const SWITCHED_BACK_ON = 'Its startup job was switched back on, as it was.';

/**
 * Round 3, finding 2: the board task was switched off for the removal. When the removal leaves that task
 * behind, it goes back to the position it was read in: on only if it was on. Returns the words to add to
 * the leftover's sentence when it could not be put back ('' otherwise).
 */
function putBoardSwitchBack(boardSwitch, notes) {
  if (!boardSwitch || boardSwitch.enabled !== true) return '';
  const back = win32board.enable();
  if (back.ok) { notes.push(SWITCHED_BACK_ON); return ''; }
  return '. It is switched off now (' + back.because + '). ' + TURN_SWITCH_BACK_ON;
}

/**
 * Round 4, finding 3: the first look got no answer, only a timeout or a failed look. Returns the stop, or
 * null to go on as with the task's own board.
 *   - the board task reads RUNNING: the usual busy board its task started. Go on to switch it off, end it
 *     and wait for it, which stops with the switch put back if it does not go;
 *   - the task cannot be read: round 3's stop, "Kosmos is still open";
 *   - the task is not proven running, and the look timed out, or its connection was not made in time
 *     (round 6, finding 1): something that may be a hand-started board, "Kosmos is still open";
 *   - the task is not proven running, and the look failed, or a bind host address gave an HTTP answer without a
 *     Kosmos identity (`unidentified`, round 7, finding 1): win32handoff.cannotTellIfOpenSentence, which
 *     names another program only when the task is known not to be registered (round 5, finding 5). A
 *     connection that was reset is NOT taken as "not Kosmos", because a board mid-restart resets
 *     connections too.
 */
function stopForUnansweredFirstLook(outcome, port) {
  const handoff = require('./win32handoff');
  let task = null;
  try { task = win32board.status(); } catch { task = null; }
  if (!task || !task.known) return stillOpen();
  if (task.running === true) return null;
  if (outcome === handoff.PROBE_OUTCOMES.TIMED_OUT || outcome === handoff.PROBE_OUTCOMES.CONNECT_TIMED_OUT) return stillOpen();
  return stoppedUnchanged(handoff.cannotTellIfOpenSentence(port, task) + ' ' + RESTART_THEN_REMOVE_AGAIN);
}

/* A stop before anything was changed, saying why. */
function stoppedUnchanged(sentence) {
  return { ok: false, refused: true, done: [], left: [oneLine(sentence)], notes: [] };
}

function stillOpen(extraLeft, notes) {
  return { ok: false, refused: true, stillOpen: true, done: [], left: [KOSMOS_STILL_OPEN].concat(extraLeft || []).map(oneLine), notes: (notes || []).map(oneLine) };
}

/* #6391: how long to wait for the connector to retire this PC at the coordinator before the key is
   deleted. Matches engine/remote.js's own retire bound (RETIRE_TIMEOUT_MS = 60s, retireHere()),
   which runs the IDENTICAL `retire --coordinator --state-dir` verb: a shorter bound would kill the
   retire mid-flight on a slow or first-connect link, delete the key anyway, and strand the address
   on the account -- the exact failure #6391 exists to prevent. Best-effort still: the uninstall
   must not hang forever, but the ceiling is generous, not 8s. Overridable by the same env seam
   remote.js honours (AGENT_WORKFORCE_RETIRE_TIMEOUT_MS), resolved at the call site where env is in
   scope. (The Mac uninstall, install/setup.sh #793, runs retire with no explicit timeout at all.) */
const RETIRE_TIMEOUT_MS = 60 * 1000;
/* A ceiling on the AGENT_WORKFORCE_RETIRE_TIMEOUT_MS override: spawnSync blocks the uninstall
   synchronously for the timeout, and the Windows launcher waits on the helper with no deadline of
   its own (NoHelperTimeout = 0), so an absurd operator-set value would hang the uninstall UI. 5 min
   is far above any real retire yet bounds a pathological value. (remote.js similarly caps its
   retireTimeoutMs, against its register bound.) */
const RETIRE_TIMEOUT_MAX_MS = 5 * 60 * 1000;

/* #6391: the Plus coordinator default and the Windows connector filename, kept as THIS file's own
   constants on purpose. Convention 5 (one derivation of a fact) is honoured not by requiring
   engine/remote.js at runtime -- that module registers process 'exit' and SIGTERM/SIGINT handlers
   at load (remote.js ~852/864), which a short-lived uninstaller should not inherit -- but by
   PINNING: win32uninstall.retire-6391.test.js asserts each equals remote.js's own
   (DEFAULT_COORDINATOR / connectorFile('win32')), so a change there fails a test here. Same value as
   the Mac sibling (install/setup.sh #793). */
const DEFAULT_COORDINATOR = 'https://login.kosmosplus.com';
const CONNECTOR_EXE = 'kosmos-tunnel.exe';
/* `<app>\bin\<connector>`, from this engine dir's parent (this file is `app\engine\win32uninstall.js`,
   so `path.dirname(__dirname)` is `app`), the same `__dirname`-relative layout remote.js's own
   `bundledConnector()` uses, so a layout that broke this would already break the board's connector. */
function defaultTunnelBin() { return path.join(path.dirname(__dirname), 'bin', CONNECTOR_EXE); }

/**
 * #6391: tell the Plus coordinator this computer is going away, WHILE its key can still sign the
 * retire. The key lives in `<dataDir>\remote` (`mac_id` + `mac_key`, the pair engine/remote.js's
 * `holdsKey()` reads); deleting the data folder takes it, after which the address stays on the
 * account and only the account page (its one-day `recently_online` rule) or a signed-in phone can
 * remove it. So, like the Mac uninstall (install/setup.sh, "RETIRE THIS MAC ... #793"), run the
 * connector's `retire` verb first, best-effort with a generous timeout (RETIRE_TIMEOUT_MS; see its
 * note); the caller says the outcome either way. The CALLER resolves the connector path and passes
 * it as `tunnelBin` (so there is one derivation of it there, not a second here): the
 * `AGENT_WORKFORCE_TUNNEL_BIN` override remote.js documents, else `<app>\bin\` + the per-platform
 * filename from remote.js's own `connectorFile()` (#583, #4597). An empty/missing `tunnelBin` is
 * treated as "no connector" -> could-not-tell. The bundle the connector lives in is never deleted
 * from here. `windowsHide`: the board that spawns this runs as a hidden task, so a console child
 * would flash a black window (#4597). No `shell`: argv goes straight to CreateProcess, unparsed.
 *
 * Returns `{told: boolean}` and NEVER throws: a retire we could not even attempt (no connector, a
 * spawn error) is just "could not be told", the same as a timeout or a non-zero exit. Seams
 * (`existsSync` / `spawnSync`) are for tests; `tunnelBin` is caller-resolved, required.
 *
 * @param {object} o  { remoteDir, coordinator, tunnelBin, existsSync?, spawnSync?, timeoutMs? }
 */
function retirePc(o) {
  const exists = o.existsSync || fs.existsSync;
  const run = o.spawnSync || require('node:child_process').spawnSync;
  const tunnelBin = o.tunnelBin;
  if (!tunnelBin || !exists(tunnelBin)) return { told: false };   // no connector to ask with: cannot tell
  let r;
  try {
    // Argument ORDER mirrors engine/remote.js's retireHere() exactly (--coordinator then
    // --state-dir); the flags are order-independent, but matching keeps the two call sites
    // literally the same verb rather than merely equivalent.
    // stdio 'ignore' (the Mac script discards the connector's output too, setup.sh >/dev/null):
    // we read only the exit status, and capturing would risk an ENOBUFS error on a chatty connector
    // overflowing the default 1 MB buffer, which would read as a false "could not be told".
    // kosmos#8378: started as remote.js starts the connector (engine/tunnelcommand.js): a .js stand-in runs through
    // node, since Windows cannot run a script by its shebang line; a real connector binary is run as given.
    const cmd = require('./tunnelcommand').tunnelCommand(tunnelBin, ['retire', '--coordinator', o.coordinator, '--state-dir', o.remoteDir]);
    r = run(cmd.file, cmd.args,
      { timeout: o.timeoutMs || RETIRE_TIMEOUT_MS, windowsHide: true, stdio: 'ignore' });
  } catch { return { told: false }; }   // spawn itself threw
  // Timed out (r.error ETIMEDOUT + r.signal), killed, or a non-zero exit: all "could not be told".
  if (!r || r.error || r.signal || r.status !== 0) return { told: false };
  return { told: true };
}

/**
 * Remove Kosmos from this computer, except the folder it runs from and every Kosmos's projects and
 * agents' working folders.
 *
 * @param {object} opts
 *   port                  the board's port, as the launcher derives it; without one nothing is removed
 *   deleteData            also empty the store (the person said yes to the second question)
 *   bundleRoot            the Kosmos folder running this, which is never deleted from here
 *   liveExecutionAllowed  () => boolean; without it this refuses and changes nothing
 *   platform, env, home, projectsRoot, removeFolder, probe, sleep, pathGone   seams, with real defaults
 *                         (pathGone: whether a hook's script is certainly not on disk, #5999)
 *   retirePc, coordinator, tunnelBin, spawnRetire, existsSync   #6391 Plus-retire seams, all with
 *                         real defaults: retirePc (the retire fn; default the module retirePc),
 *                         coordinator/tunnelBin (resolved from env with the documented defaults when
 *                         absent), spawnRetire/existsSync (passed through to retirePc as its
 *                         spawnSync/existsSync seams). Tests inject these; production passes none.
 * @returns {Promise<{ok: boolean, refused?: boolean, stillOpen?: boolean, done: string[], left: string[], notes: string[]}>}
 *   `left` names everything still on the computer that the removal was meant to take away.
 */
async function uninstall(opts) {
  const o = opts || {};
  const allowed = typeof o.liveExecutionAllowed === 'function' ? o.liveExecutionAllowed() : liveExec.liveExecutionAllowed();
  if (!allowed) return { ok: false, refused: true, done: [], left: [REFUSED_WITHOUT_CONFIRM], notes: [] };
  const platform = o.platform || process.platform;
  if (platform !== 'win32') {
    return { ok: false, refused: true, done: [], left: ['Kosmos removes itself this way only on Windows'], notes: [] };
  }
  const port = Number(o.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return { ok: false, refused: true, done: [], left: ['Kosmos was not removed, because it could not tell which port Kosmos uses, so it could not check whether Kosmos is still open'], notes: [] };
  }
  const env = worlds.preWorldEnv(o.env || process.env);
  const home = o.home || env.AGENT_WORKFORCE_HOME || os.homedir();
  const rm = typeof o.removeFolder === 'function' ? o.removeFolder : removeFolderWithRetries;
  const projectsRoot = o.projectsRoot || require('./projects').projectsRoot();
  const done = [];
  const left = [];
  const notes = [];

  /* 1: a Kosmos board no task command can stop means nothing is changed at all. */
  const firstLook = await boardOnPort(port, o);
  if (firstLook.unanswered) {
    const stop = stopForUnansweredFirstLook(firstLook.unanswered, port);
    if (stop) return stop;
  } else if (firstLook.answering && firstLook.byTask !== true) {
    return stillOpen();
  }

  /* 2-7: the tasks. Commands are issued in order; whether each is gone is READ afterwards. */
  let everyTaskGone = false;
  const before = win32job.kosmosFolderTasks();
  if (!before.known) {
    left.push('the startup jobs in Task Scheduler\'s Kosmos folder, which we could not read (' + before.because + ')');
  } else {
    const tasks = before.paths.map(classifyTask);
    const board = tasks.find((t) => t.kind === 'board');
    const watchdog = tasks.find((t) => t.kind === 'board-watchdog');
    const said = new Map();
    let boardSwitch = null;
    if (board) {
      /* Round 3, finding 2: fail closed BEFORE changing anything. A switch that cannot be read could
         not be put back if the removal stops, and a task that will not switch off keeps bringing the
         board back behind the removal. */
      try { boardSwitch = win32board.status(); } catch { boardSwitch = null; }
      if (!boardSwitch || !boardSwitch.known || !boardSwitch.registered) return stoppedUnchanged(STARTUP_UNREADABLE);
      const switchedOff = win32board.disable();
      if (!switchedOff.ok) return stoppedUnchanged(STARTUP_WOULD_NOT_SWITCH_OFF + ' (' + switchedOff.because + ').');
      win32board.end();
    }
    if (firstLook.answering && !(await waitForBoardToGo(port, o))) {
      /* The board that answered did not go. Nothing else is touched, and the one thing this changed,
         the board task's switch, goes back to the position it was read in. */
      if (board && boardSwitch && boardSwitch.known && boardSwitch.enabled === true) {
        const back = win32board.enable();
        if (!back.ok) return stillOpen(['the startup job for the Kosmos board, which is switched off now (' + back.because + '). ' + TURN_SWITCH_BACK_ON]);
        return stillOpen([], [SWITCHED_BACK_ON]);
      }
      return stillOpen();
    }
    removeAgentTasks(tasks, said);
    let boardRemoval = null;
    if (board) {
      /* #2988: remove() takes the watchdog first, then the board. */
      boardRemoval = win32board.remove({ platform, env, home });
      if (!boardRemoval.ok && boardRemoval.boardRemoved !== true) said.set(board.path.toLowerCase(), boardRemoval.because);
      if (watchdog && boardRemoval.watchdog && !boardRemoval.watchdog.ok) said.set(watchdog.path.toLowerCase(), boardRemoval.watchdog.because);
    } else if (watchdog) {
      /* A watchdog with no board task (the person deleted the board's) goes on its own. */
      const gone = win32board.removeWatchdog();
      if (!gone.ok) said.set(watchdog.path.toLowerCase(), gone.because);
    }
    /* kosmos#10190: test agents a crashed throwaway board left in KosmosSandbox\ go too, confirmed by the same read. */
    const sandboxTried = removeSandboxLeftovers(before, notes);
    const after = win32job.kosmosFolderTasks();
    if (!after.known) {
      left.push('the startup jobs in Task Scheduler\'s Kosmos folder, which we could not read again to see they were gone (' + after.because + ')');
      /* Round 4, finding 2: a board job Windows would not remove is still there, switched off by this
         removal, even though the list cannot show it. Its switch goes back as it was read. */
      if (board && !boardRemoval.ok && boardRemoval.boardRemoved !== true) {
        left.push('the startup job for the Kosmos board (' + board.path + '), which Windows would not remove (' + boardRemoval.because + ')'
          + putBoardSwitchBack(boardSwitch, notes));
      }
      /* #2988: a watchdog Windows would not remove is named too; with the board task switched off it starts nothing. */
      const watchdogLeft = watchdog && said.get(watchdog.path.toLowerCase());
      if (watchdogLeft) left.push(taskLabel(watchdog) + ', which Windows would not remove (' + watchdogLeft + ')');
    } else {
      const remaining = new Set(after.paths.map((p) => p.toLowerCase()));
      for (const task of tasks) {
        if (task.kind === 'other' || remaining.has(task.path.toLowerCase())) continue;
        done.push('removed ' + taskLabel(task));
      }
      for (const task of after.paths.map(classifyTask)) {
        const why = said.get(task.path.toLowerCase());
        if (task.kind === 'other') {
          left.push('a task named ' + task.path + ' in Task Scheduler\'s Kosmos folder, which Kosmos does not recognise, so it was left in place. '
            + 'Remove it in Task Scheduler (Task Scheduler Library, then Kosmos) and remove Kosmos again');
        } else {
          left.push(taskLabel(task)
            + ', which is still in Task Scheduler' + (why ? ' (' + why + ')' : '')
            + (task.kind === 'board' ? putBoardSwitchBack(boardSwitch, notes) : ''));
        }
      }
      everyTaskGone = after.paths.length === 0;
    }
    reportSandboxLeftovers(sandboxTried, after, done, notes);   // after the person's own tasks (review 3)
  }

  /* A board that started while the tasks went (or answers now for any reason) keeps every folder. */
  let boardGone = true;
  if (everyTaskGone && (await boardOnPort(port, o)).answering) {
    boardGone = false;
    left.push(KOSMOS_STILL_OPEN);
  }

  /* #5999: Claude Code's settings, once no board and no agent can wire the hooks back (both do, at start). Before the
     folder goes, while the launcher still knows it: the person deletes it next. */
  let geminiRecordsKept = [];   // kosmos#8377: records still holding something, kept out of the --delete-data deletion
  if (everyTaskGone && boardGone) {
    const gone = typeof o.pathGone === 'function' ? o.pathGone : require('./reporthook').goneOnDisk;
    /* The launcher always passes --root, so no root is only a hand-run CLI: said as a note, not left, which would keep
       the removal unfinished for good (round 1). */
    if (o.bundleRoot) {
      // Round 2: nothing in this step may stop the removal before the folders and the report.
      try { unwireHooks(o.bundleRoot, home, env, gone, done, left, notes); }
      catch { left.push('Kosmos\'s entries in Claude Code\'s and Gemini CLI\'s settings, which could not be checked. ' + hooksByHand('the settings.json files in your .claude and .gemini folders', { both: true }) + '. Also delete hooks.json in each .codex-<name> folder in your home folder if it names codex-report-bridge.js.'); }
    }
    else notes.push('Kosmos\'s entries in Claude Code\'s and Gemini CLI\'s settings were not checked, because Kosmos could not tell which folder it was installed in. ' + hooksByHand('the settings.json files in your .claude and .gemini folders', { both: true }) + '. Also delete hooks.json in each .codex-<name> folder in your home folder if it names codex-report-bridge.js.');
    // kosmos#8377: and the Gemini settings Kosmos filled in (#8376's record), before the data folder holding the record goes.
    let recs = [];
    try { recs = geminiWroteRecords(home, env); } catch { /* no data folder: steps 8-9 name it, and there is no record to read */ }
    for (const rec of recs) {
      try { undoGeminiWrites(rec, done, notes); }
      catch { notes.push('The Gemini settings Kosmos filled in could not be checked, so they may still be in ' + GEMINI_FOLDERS + '; the list of what Kosmos filled in is in ' + rec + '.'); }
    }
    geminiRecordsKept = recs.filter((rec) => { try { return fs.existsSync(rec); } catch { return false; } });
  }

  /* 8-9: the folders, only once nothing registered, and no board, still needs them. */
  let runtimeDir = null;
  let plainRuntimeDir = null;
  let dataDir = null;
  try {
    runtimeDir = path.win32.dirname(win32anchor.anchorDir('win32', home, env));
    plainRuntimeDir = path.win32.dirname(win32anchor.anchorDir('win32', home, { LOCALAPPDATA: env.LOCALAPPDATA }));
  } catch (e) { left.push('Kosmos\'s runtime folder in AppData\\Local, which we could not find (' + firstLine(e) + ')'); }
  try { dataDir = store.dataRootFor('win32', home, env); } catch (e) {
    if (o.deleteData) left.push('your agents\' chats and settings in AppData\\Roaming, which we could not find (' + firstLine(e) + ')');
  }
  const guards = { platform, home, bundleRoot: o.bundleRoot || null };
  const kept = dataDir ? keptRoots({ dataDir, env, home, projectsRoot }) : { known: false, because: 'we could not find your data folder' };
  const keptDirs = kept.known ? kept.roots.map((r) => r.dir) : [];
  const defaultRoots = [projectsRoot, store.workersRootFor(env, home, 'win32')];
  /* A kept folder that IS this folder, or holds it (round 2, finding 5). */
  const keptHolding = (dir, roots) => roots.find((k) => onDiskInside(dir, k));

  if (runtimeDir) {
    const label = 'Kosmos\'s runtime folder';
    const guardDirs = kept.known ? keptDirs : defaultRoots;
    let refusal = null;
    if (!everyTaskGone) refusal = 'Kosmos startup jobs are still registered and need it';
    else if (!boardGone) refusal = 'Kosmos is still open';
    else if (onDisk(runtimeDir) !== onDisk(plainRuntimeDir)) refusal = 'it is not the usual ' + plainRuntimeDir + ', so Kosmos cannot be sure nothing else lives there';
    else if (dataDir && (onDiskInside(runtimeDir, dataDir) || onDiskInside(dataDir, runtimeDir))) refusal = 'your agents\' chats and settings are in the same place (' + dataDir + ')';
    else if (isLink(runtimeDir)) refusal = 'it is a link to another folder';
    else if (keptHolding(runtimeDir, guardDirs)) refusal = 'it is inside your projects or working folders (' + keptHolding(runtimeDir, guardDirs) + ')';
    else if (guardDirs.some((k) => onDiskInside(k, runtimeDir))) refusal = 'some of your projects or working folders are inside it';
    else refusal = folderRefusal(runtimeDir, { ...guards, leaf: win32anchor.APP });
    if (refusal) {
      left.push(label + ' (' + runtimeDir + '), kept because ' + refusal);
    } else if (!fs.existsSync(runtimeDir)) {
      done.push(label + ' (' + runtimeDir + ') was already gone');
    } else {
      try { rm(runtimeDir); } catch (e) { left.push(label + ' (' + runtimeDir + '), which could not be deleted (' + firstLine(e) + '), so some of it may be left'); }
      if (fs.existsSync(runtimeDir)) {
        if (!left.some((l) => l.startsWith(label + ' (' + runtimeDir))) left.push(label + ' (' + runtimeDir + '), which was still there after deleting it');
      } else {
        done.push('deleted ' + label + ' (' + runtimeDir + ')');
      }
    }
  }

  if (dataDir) {
    const label = 'your agents\' chats and settings';
    if (!o.deleteData) {
      notes.push('Your agents\' chats and settings were kept in ' + dataDir + '.');
    } else {
      let refusal = null;
      if (!everyTaskGone) refusal = 'Kosmos startup jobs are still registered and their agents use them';
      else if (!boardGone) refusal = 'Kosmos is still open';
      else if (!kept.known) refusal = kept.because;
      else if (isLink(dataDir)) refusal = 'it is a link to another folder';
      else if (keptHolding(dataDir, keptDirs)) refusal = 'it is one of your projects or working folders, or inside one (' + keptHolding(dataDir, keptDirs) + ')';
      else refusal = folderRefusal(dataDir, { ...guards, leaf: store.APP });
      if (refusal) {
        left.push(label + ' (' + dataDir + '), kept because ' + refusal);
      } else if (!fs.existsSync(dataDir)) {
        done.push(label + ' (' + dataDir + ') were already gone');
      } else {
        /* #6391: deleteAllExcept is about to take the Plus key with the rest of the data. Retire this
           computer at the coordinator FIRST, while the key can still sign it, and only when a key is
           actually here: the `mac_id` + `mac_key` pair, as remote.js's holdsKey() tests (deliberately
           the stricter pair, not the Mac uninstall's `mac_key`-alone guard at setup.sh #793), so a
           computer that was never paired to Kosmos+ says nothing.
           The key dir is remote.js's STATE_DIR(): AGENT_WORKFORCE_TUNNEL_STATE if set (honoured, like
           the other three tunnel env seams below), else the default `<dataDir>\remote` (the case on
           every installed Windows PC). We retire a key ONLY when it is within the delete scope -- the
           state dir sits inside dataDir and is not one of the kept project/working roots -- so it is a
           key this uninstall is actually about to delete. A state dir OUTSIDE dataDir is not deleted
           here, so it is not stranded and must not be retired (retiring a surviving key would let a
           later board re-register it). Best-effort; the outcome is said either way, as the Mac does. */
        const stateDir = env.AGENT_WORKFORCE_TUNNEL_STATE || path.join(dataDir, 'remote');
        /* "In the delete scope" uses onDiskInside (realpathSync.native), the SAME on-disk comparison
           keptHolding and deleteAllExcept use -- not a textual one -- so a junction or 8.3 short-name
           state dir is judged by where it REALLY resolves, matching exactly what the delete will and
           will not remove. (A junction pointing outside dataDir thus resolves outside and is not
           retired; its target is not deleted here either, so not stranded.) */
        const keyInDeleteScope = onDiskInside(stateDir, dataDir) && !keptHolding(stateDir, keptDirs);
        const hadKey = keyInDeleteScope && ['mac_id', 'mac_key'].every((f) => fs.existsSync(path.join(stateDir, f)));
        if (hadKey) {
          const retire = o.retirePc || retirePc;
          /* Coordinator + connector: the env overrides remote.js documents (honoured here, where the
             uninstall's env seam is in scope), else this file's own pinned defaults (see their note:
             pinned to remote.js's values by a test, so there is no runtime dependency on that
             side-effectful module). */
          const coordinator = o.coordinator || env.AGENT_WORKFORCE_TUNNEL_COORDINATOR || DEFAULT_COORDINATOR;
          const tunnelBin = o.tunnelBin || env.AGENT_WORKFORCE_TUNNEL_BIN || defaultTunnelBin();
          /* Retire timeout: the SAME env seam remote.js honours (AGENT_WORKFORCE_RETIRE_TIMEOUT_MS),
             else the generous RETIRE_TIMEOUT_MS default, and capped at RETIRE_TIMEOUT_MAX_MS so an
             absurd operator value cannot hang the uninstall (see that const's note). */
          const envTimeout = Number(env.AGENT_WORKFORCE_RETIRE_TIMEOUT_MS);
          const timeoutMs = Number.isFinite(envTimeout) && envTimeout > 0 ? Math.min(envTimeout, RETIRE_TIMEOUT_MAX_MS) : undefined;
          // `|| {}`: the module retirePc always returns {told}, but this guards the call site from a
          // misbehaving injected o.retirePc returning undefined, so the uninstall can never throw here.
          const told = (retire({ remoteDir: stateDir, coordinator, tunnelBin, timeoutMs, existsSync: o.existsSync, spawnSync: o.spawnRetire }) || {}).told === true;
          if (told) done.push('told the Kosmos+ service this computer is going away, so its Kosmos+ address is retired');   // kosmos#10720: no promise about when the name is free again
          /* "could not confirm", not "could not tell": a non-zero exit can also be the coordinator
             saying it is ALREADY retired, so do not assert it is still listed -- only that we could
             not confirm, and what to do if it is. (#6391, iter-5 review.) */
          else notes.push('Kosmos could not confirm with the Kosmos+ service that this computer was removed; its Kosmos+ address may still show on your account page, and if it does you can remove it there.');
        }
        /* Accepted edge of retire-before-delete: if deleteAllExcept then partly fails and the key
           survives in a locked `remote\`, the PC is retired yet its key is still on disk. That is
           strictly better than the old delete-without-retiring, and the surviving data is already
           named in `left` (keeping the uninstall entry so the person removes Kosmos again). */
        const failures = deleteAllExcept(dataDir, keptDirs.concat(geminiRecordsKept), rm);
        if (failures.length) left.push(label + ' in ' + dataDir + ', ' + failures.length + ' of which could not be deleted: ' + leftoverList(failures));
        else done.push('deleted ' + label + ' (' + dataDir + '), keeping your projects and working folders' + (geminiRecordsKept.length ? ', and the list of Gemini settings Kosmos could not put back yet' : ''));
      }
    }
  }
  if (kept.known) {
    for (const root of kept.roots) if (fs.existsSync(root.dir)) notes.push(root.sentence);
  }

  /* Round 3, finding 3: a board that was still starting as the removal began can register its task
     again, or come up, just after everything went. So once everything went, wait REREGISTER_SETTLE_MS
     and look once more. Anything found is named, and the result is not ok, so the launcher keeps the
     Start menu entry and the Apps entry for removing Kosmos again. */
  if (everyTaskGone && boardGone) {
    await sleeperFor(o)(REREGISTER_SETTLE_MS);
    const later = win32job.kosmosFolderTasks();
    if (!later.known) {
      left.push('the startup jobs in Task Scheduler\'s Kosmos folder, which we could not read a last time to see nothing came back (' + later.because + ')');
    } else {
      for (const task of later.paths.map(classifyTask)) {
        left.push(taskLabel(task) + ', which was registered again while Kosmos was being removed. Remove Kosmos again');
      }
    }
    if ((await boardOnPort(port, o)).answering) left.push(KOSMOS_STILL_OPEN);
  }

  return { ok: left.length === 0, done: done.map(oneLine), left: left.map(oneLine), notes: notes.map(oneLine) };
}

/** The report the launcher reads: one tagged sentence per line. */
function reportText(result) {
  return [
    ...(result.done || []).map((s) => 'DONE ' + oneLine(s)),
    ...(result.left || []).map((s) => 'LEFT ' + oneLine(s)),
    ...(result.notes || []).map((s) => 'NOTE ' + oneLine(s)),
  ].join('\r\n') + '\r\n';
}

function parseCliArgs(argv) {
  const a = { uninstall: false, deleteData: false, yes: false, root: null, report: null, port: null, unknown: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--uninstall') a.uninstall = true;
    else if (arg === '--delete-data') a.deleteData = true;
    else if (arg === '--yes') a.yes = true;
    else if (arg === '--root' || arg === '--report' || arg === '--port') { a[arg.slice(2)] = argv[i + 1] || null; i += 1; }
    else a.unknown = arg;
  }
  return a;
}

/**
 * `--yes` is the launcher's word that the person confirmed, and it stands in for
 * allowLiveExecution(), which only server.js's real start may call. Without it this prints what
 * it would remove and exits 2, having changed nothing.
 */
async function cliMain(argv, deps) {
  const d = deps || {};
  const out = typeof d.write === 'function' ? d.write : (s) => process.stdout.write(s);
  const a = parseCliArgs(argv);
  if (!a.uninstall || a.unknown) { out(USAGE + '\n'); return 64; }
  if (!a.yes) {
    const env = worlds.preWorldEnv(process.env);
    const home = env.AGENT_WORKFORCE_HOME || os.homedir();
    let runtimeDir = null;
    let dataDir = null;
    try { runtimeDir = path.win32.dirname(win32anchor.anchorDir('win32', home, env)); } catch { runtimeDir = null; }
    try { dataDir = store.dataRootFor('win32', home, env); } catch { dataDir = null; }
    out(JSON.stringify({
      dryRun: true,
      wouldRemove: ['every task in Task Scheduler\'s Kosmos folder', runtimeDir].concat(a.deleteData ? [dataDir + ', except every Kosmos\'s projects and working folders'] : []),
      wouldKeep: (a.deleteData ? [] : [dataDir]).concat([a.root || 'the Kosmos folder this runs from', 'every Kosmos\'s projects and agents\' working folders']),
      because: 'nothing was changed: add --yes to remove Kosmos',
    }, null, 2) + '\n');
    return 2;
  }
  const result = await (d.uninstall || uninstall)({ deleteData: a.deleteData, bundleRoot: a.root, port: a.port, liveExecutionAllowed: () => true });
  if (a.report) {
    try {
      fs.writeFileSync(a.report, reportText(result), 'utf8');
    } catch (e) {
      out('could not write the report to ' + a.report + ': ' + firstLine(e) + '\n');
      return 1;
    }
  }
  out(JSON.stringify(result, null, 2) + '\n');
  return result.ok ? 0 : 1;
}

module.exports = {
  _undoGeminiWrites: undoGeminiWrites, _geminiWroteRecords: geminiWroteRecords, _deleteAllExcept: deleteAllExcept,   // kosmos#8377, for its test
  uninstall, cliMain, classifyTask, agentsLeftBySandbox, removeAgentTasks /* kosmos#10188 */, removeSandboxLeftovers, reportSandboxLeftovers /* kosmos#10190 */, folderRefusal, keptRoots, reportText, retirePc, defaultTunnelBin,
  FOLDER_DELETE_TRIES, FOLDER_DELETE_WAIT_MS, BOARD_GONE_WAIT_MS, BOARD_GONE_CLOCK_MS, MAX_NAMED_LEFTOVERS, REREGISTER_SETTLE_MS, RETIRE_TIMEOUT_MS, RETIRE_TIMEOUT_MAX_MS,
  DEFAULT_COORDINATOR, CONNECTOR_EXE,
  KOSMOS_STILL_OPEN, STARTUP_UNREADABLE, STARTUP_WOULD_NOT_SWITCH_OFF,
};

/* Guarded on being the main module: requiring this file must never remove anything. */
if (require.main === module) {
  cliMain(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { process.stderr.write(String((e && e.stack) || e) + '\n'); process.exitCode = 1; },
  );
}
