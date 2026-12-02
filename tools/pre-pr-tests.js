'use strict';
/**
 * kosmos#9486: which test files a branch runs on this computer before its PR. CI runs the whole suite on every PR, and
 * running it here first, beside sixteen agents, froze the live board. So the local run is five things:
 *   1. the guards in tools/pre-pr-guards.txt (tests that sweep the repository, so any change can redden them);
 *   2. the test files the branch changes;
 *   3. the tests of each engine module or tool it changes: the ones whose file name carries the module's name, or that
 *      require it, when there are at most MAX_REQUIRERS of those (a module half the suite requires is CI's);
 *   4. when it changes web/, the page tests (web*.test.js) that start nothing, except the slow ones (WEB_SLOW);
 *   5. kosmos#9657: for a changed file in ANY folder, the tests whose text names it by its whole file name (8+ characters,
 *      with a dot), and also its folder's name when another tracked file has the same name; at most MAX_REQUIRERS for
 *      one file and MAX_READERS in all; for a web/ file, not those that start something or are slow, as in 4.
 * A test a limit or the web/ rule leaves out, and not chosen another way, is NAMED in the notes ("LEFT TO CI"), never
 * dropped silently.
 *
 *   node tools/pre-pr-tests.js            print the test files, one a line (stderr says why each group was chosen)
 *   node tools/pre-pr-tests.js --shell    print the shell guards, one a line
 *   node tools/pre-pr-tests.js --parse    print the changed shell scripts, for bash -n
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const GUARDS = path.join(__dirname, 'pre-pr-guards.txt');
const MAX_REQUIRERS = 40;
const MAX_READERS = 3 * MAX_REQUIRERS;   // kosmos#9657: rule 5's tests in all, so a wide branch is not most of the suite
// Measured 2026-11-30: these took 200 of the 284 seconds of all 479 page tests; without them 456 ran in 82 s.
const WEB_SLOW = /^web\.(org|newlook)/;
const WEB_STARTS = /playwright|chromium|child_process|createServer|require\('\.\/server'\)/;

function git(root, args) { return cp.execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }

/** The guard list: one repository path a line; a # starts a comment. */
function guards(text) { return text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean); }

/** Files the branch differs in from its base, committed or not; a deleted or renamed-away one too, whose tests may break. */
function changedFiles(root) {
  const base = git(root, ['merge-base', 'origin/main', 'HEAD']).trim();
  const out = git(root, ['diff', '--name-only', '-z', '--no-renames', base]) + git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  return [...new Set(out.split('\0').filter(Boolean))];
}

/** A module's name, "feedbacknudge" from engine/feedbacknudge.js, or null for a file outside these three folders. */
function moduleName(file) {
  if (!/^(engine|tools|test-support)\/(?:.*\/)?[^/]+\.(js|sh)$/.test(file) || /\.test\.js$/.test(file)) return null;
  return path.basename(file).replace(/\.(js|sh)$/, '');
}

/** `tests`: every test file's path. `read(path)`: its text. Returns { files, notes }. */
function choose({ changed, tests, guardList, read: readFile, tracked = [] }) {
  const cache = new Map();   // each test file is read once, however many changed files ask
  const read = (t) => { if (!cache.has(t)) cache.set(t, readFile(t)); return cache.get(t); };
  const all = new Set(tests);
  const picked = new Set(guardList.filter((f) => all.has(f)));
  const notes = ['guards: ' + picked.size];
  const own = changed.filter((f) => all.has(f));
  for (const f of own) picked.add(f);
  notes.push('changed test files: ' + own.length);
  const over = new Map();   // kosmos#9657: file -> the tests a limit or the web/ rule left out, listed once all is chosen
  const leave = (file, list) => { if (list.length) over.set(file, new Set([...(over.get(file) || []), ...list])); };
  const sameName = new Map();   // file name -> how many tracked files carry it
  for (const t of new Set([...tracked, ...changed])) sameName.set(path.basename(t), (sameName.get(path.basename(t)) || 0) + 1);
  let readerBudget = MAX_READERS;
  for (const file of changed) {
    const name = moduleName(file);
    let named = []; let requirers = []; let use = [];
    if (name) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const byName = new RegExp('(?:^|[.-])' + esc + '(?:[.-]|$)');
      named = name.length < 5 ? [] : tests.filter((t) => byName.test(path.basename(t)));   // a short name is a word in other tests' names
      const needle = new RegExp('require\\([^)]*[\'"`/]' + esc + '(?:\\.js)?[\'"`]\\)');
      requirers = file.endsWith('.js') ? tests.filter((t) => needle.test(read(t))) : [];
      use = requirers.length <= MAX_REQUIRERS ? requirers : [];
      if (use.length !== requirers.length) leave(file, requirers);
    }
    // kosmos#9657: the tests whose text names the file (they read it, run it or build from it), for any folder.
    const found = readersOf(file, all, tests, read, (sameName.get(path.basename(file)) || 0) > 1);
    const webOk = (t) => !WEB_SLOW.test(t) && !WEB_STARTS.test(read(t));
    const readers = file.startsWith('web/') ? found.filter(webOk) : found;   // a page change starts nothing, as in 4
    leave(file, found.filter((t) => !readers.includes(t)));
    let useReaders = readers.length <= MAX_REQUIRERS ? readers : [];
    if (useReaders.length !== readers.length) leave(file, readers);
    const byOther = new Set([...named, ...use]);   // chosen for this file by name or require(): not charged to the total
    const fresh = useReaders.filter((t) => !picked.has(t) && !byOther.has(t));
    if (fresh.length > readerBudget) { const cut = new Set(fresh.slice(readerBudget)); leave(file, [...cut]); useReaders = useReaders.filter((t) => !cut.has(t)); }
    readerBudget = Math.max(0, readerBudget - fresh.length);
    if (!name && !found.length) { if (!all.has(file) && !file.startsWith('web/') && !file.startsWith('.claude/')) notes.push(file + ': no tests chosen'); continue; }
    const chosen = new Set([...named, ...use, ...useReaders]);
    for (const t of chosen) picked.add(t);
    notes.push(file + ': ' + chosen.size + ' tests' + (use.length === requirers.length ? '' : '; not the ' + requirers.length + ' that require it')
      + (found.length ? '; ' + found.length + ' name the file' + (useReaders.length === found.length ? '' : ', ' + useReaders.length + ' of them chosen') : ''));
  }
  if (changed.some((f) => f.startsWith('web/'))) {
    const pages = tests.filter((t) => /^web[^/]*\.test\.js$/.test(t) && !WEB_SLOW.test(t) && !WEB_STARTS.test(read(t)));
    for (const t of pages) picked.add(t);
    notes.push('web/: ' + pages.length + ' page tests, not the slow ones or those that start something');
  }
  // kosmos#9657: a limit never drops a test silently. Each one it left out, and not chosen another way, is named here.
  for (const [file, list] of over) {
    const left = [...list].filter((t) => !picked.has(t)).sort();
    if (left.length) notes.push(file + ': LEFT TO CI (over a limit, ' + MAX_REQUIRERS + ' a file or ' + MAX_READERS + ' named in all, or a page test that starts something or is slow), ' + left.length + ' tests: ' + left.join(' '));
  }
  return { files: [...picked].sort(), notes };
}

/** kosmos#9657: the tests whose text names a changed file by its file name, "KosmosApp.swift" or "kosmos-report-hook.sh",
 *  as a whole name (not inside a longer one). When `shared` (another tracked or changed file has this name), the test
 *  must name it WITH its folder, as 'native-app', 'main.swift' or native-app/main.swift. Not for a test file still in the tree (it runs
 *  itself; a deleted one is searched for), .claude/, or a name under 8 characters or without a dot. */
function readersOf(file, all, tests, read, shared = false) {
  const base = path.basename(file);
  if (all.has(file) || file.startsWith('.claude/') || base.length < 8 || !base.includes('.')) return [];
  // A following "." ends the name when no word character comes after it ("see KosmosApp.swift." in prose).
  const re = new RegExp('(?:^|[^\\w.-])' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-]|\\.\\w)');
  const dir = path.basename(path.dirname(file));
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const inDir = shared && dir !== '.' ? new RegExp('(?:^|[^\\w.-])' + esc(dir) + '(?:[\'"`]\\s*,\\s*[\'"`]|/)' + esc(base) + '(?![\\w-]|\\.\\w)') : null;
  return tests.filter((t) => re.test(read(t)) && (!inDir || inDir.test(read(t))));
}

function allTests(root) { return git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.test.js']).split('\0').filter((f) => f && fs.existsSync(path.join(root, f))); }

function main() {
  const guardList = guards(fs.readFileSync(GUARDS, 'utf8'));
  if (process.argv[2] === '--shell') { process.stdout.write(guardList.filter((f) => f.endsWith('.sh')).map((f) => f + '\n').join('')); return; }
  if (process.argv[2] === '--parse') { process.stdout.write(changedFiles(ROOT).filter((f) => f.endsWith('.sh') && fs.existsSync(path.join(ROOT, f))).map((f) => f + '\n').join('')); return; }
  const tracked = git(ROOT, ['ls-files', '-z']).split('\0').filter(Boolean);
  const r = choose({ changed: changedFiles(ROOT), tests: allTests(ROOT), guardList, read: (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'), tracked });
  for (const n of r.notes) console.error('pre-pr: ' + n);
  process.stdout.write(r.files.join('\n') + '\n');
}

module.exports = { guards, moduleName, choose, readersOf, changedFiles, allTests, MAX_REQUIRERS, MAX_READERS };
if (require.main === module) main();
