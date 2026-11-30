'use strict';
/**
 * kosmos#9486: which test files a branch runs on this computer before its PR. CI runs the whole suite on every PR, and
 * running it here first, beside sixteen agents, froze the live board. So the local run is four things:
 *   1. the guards in tools/pre-pr-guards.txt (tests that sweep the repository, so any change can redden them);
 *   2. the test files the branch changes;
 *   3. the tests of each engine module or tool it changes: the ones whose file name carries the module's name, or that
 *      require it, when there are at most MAX_REQUIRERS of those (a module half the suite requires is CI's);
 *   4. when it changes web/, the page tests (web*.test.js) that start nothing, except the slow ones (WEB_SLOW).
 *
 *   node tools/pre-pr-tests.js            print the test files, one a line (stderr says why each group was chosen)
 *   node tools/pre-pr-tests.js --shell    print the shell guards and changed shell tests, one a line
 *   node tools/pre-pr-tests.js --parse    print the changed shell scripts, for bash -n
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const GUARDS = path.join(__dirname, 'pre-pr-guards.txt');
const MAX_REQUIRERS = 40;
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
function choose({ changed, tests, guardList, read }) {
  const all = new Set(tests);
  const picked = new Set(guardList.filter((f) => all.has(f)));
  const notes = ['guards: ' + picked.size];
  const own = changed.filter((f) => all.has(f));
  for (const f of own) picked.add(f);
  notes.push('changed test files: ' + own.length);
  for (const file of changed) {
    const name = moduleName(file);
    if (!name) { if (/\.(js|sh|ps1)$|^(install|bin)\//.test(file) && !all.has(file)) notes.push(file + ': left to CI'); continue; }
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byName = new RegExp('(?:^|[.-])' + esc + '(?:[.-]|$)');
    const named = name.length < 5 ? [] : tests.filter((t) => byName.test(path.basename(t)));   // a short name is a word in other tests' names
    const needle = new RegExp('require\\([^)]*[\'"`/]' + esc + '(?:\\.js)?[\'"`]\\)');
    const requirers = file.endsWith('.js') ? tests.filter((t) => needle.test(read(t))) : [];
    const use = requirers.length <= MAX_REQUIRERS ? requirers : [];
    for (const t of [...named, ...use]) picked.add(t);
    notes.push(file + ': ' + new Set([...named, ...use]).size + ' tests' + (use.length === requirers.length ? '' : ' by name; ' + requirers.length + ' more require it and are left to CI'));
  }
  if (changed.some((f) => f.startsWith('web/'))) {
    const pages = tests.filter((t) => /^web[^/]*\.test\.js$/.test(t) && !WEB_SLOW.test(t) && !WEB_STARTS.test(read(t)));
    for (const t of pages) picked.add(t);
    notes.push('web/: ' + pages.length + ' page tests');
  }
  return { files: [...picked].sort(), notes };
}

/** The shell guards, and the tools/test-*.sh the branch changed that test:shell runs (a new one it does not is not run). */
function shellTests(changed, guardList, testShell) {
  const own = changed.filter((f) => /^tools\/test-[^/]+\.sh$/.test(f) && (' ' + testShell + ' ').includes(' ' + f + ' '));
  return [...new Set([...guardList.filter((f) => f.endsWith('.sh')), ...own])];
}

function allTests(root) { return git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.test.js']).split('\0').filter((f) => f && fs.existsSync(path.join(root, f))); }

function main() {
  const guardList = guards(fs.readFileSync(GUARDS, 'utf8'));
  if (process.argv[2] === '--shell') { process.stdout.write(shellTests(changedFiles(ROOT), guardList, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['test:shell']).map((f) => f + '\n').join('')); return; }
  if (process.argv[2] === '--parse') { process.stdout.write(changedFiles(ROOT).filter((f) => f.endsWith('.sh') && fs.existsSync(path.join(ROOT, f))).map((f) => f + '\n').join('')); return; }
  const r = choose({ changed: changedFiles(ROOT), tests: allTests(ROOT), guardList, read: (f) => fs.readFileSync(path.join(ROOT, f), 'utf8') });
  for (const n of r.notes) console.error('pre-pr: ' + n);
  process.stdout.write(r.files.join('\n') + '\n');
}

module.exports = { shellTests, guards, moduleName, choose, changedFiles, allTests, MAX_REQUIRERS };
if (require.main === module) main();
