'use strict';
/* kosmos#9486: tools/pre-pr-tests.js chooses the guards, the changed tests, and the tests of each changed module. */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { guards, moduleName, choose, readersOf, MAX_REQUIRERS, MAX_READERS } = require('./tools/pre-pr-tests');

const LIST = guards(fs.readFileSync(path.join(__dirname, 'tools', 'pre-pr-guards.txt'), 'utf8'));

test('#9486: every guard on the list exists (a renamed guard would silently stop running before PRs)', () => {
  assert.ok(LIST.length >= 30, 'CONTROL: the list was read: ' + LIST.length);
  assert.deepEqual(LIST.filter((f) => !fs.existsSync(path.join(__dirname, f))), []);
  assert.equal(new Set(LIST).size, LIST.length, 'a guard is listed twice');
});

test('#9486: the guards, the changed tests and a changed module\'s tests are chosen; another module\'s are not', () => {
  const text = { 'guard.test.js': '', 'cli.feedback-show.test.js': '', 'engine/feedbackless.test.js': '', 'engine/x.test.js': "require('./feedback')", 'engine/y.test.js': "require('./other')", 'z.test.js': '' };
  const r = choose({ changed: ['engine/feedback.js', 'z.test.js', 'gone.test.js', 'server.js'], tests: Object.keys(text), guardList: ['guard.test.js', 'tools/a.sh'], read: (f) => text[f] });
  assert.deepEqual(r.files, ['cli.feedback-show.test.js', 'engine/x.test.js', 'guard.test.js', 'z.test.js']);
});

test('#9486: a module more than the limit of tests require is left to CI, and the notes say so', () => {
  const tests = Array.from({ length: MAX_REQUIRERS + 1 }, (_, i) => 't' + i + '.test.js');
  const r = choose({ changed: ['engine/store.js'], tests: [...tests, 'engine/store.test.js'], guardList: [], read: () => "require('./engine/store')" });
  assert.deepEqual(r.files, ['engine/store.test.js']);
  assert.match(r.notes.join('\n'), /engine\/store\.js: 1 tests; not the 42 that require it/);
  const few = choose({ changed: ['engine/store.js'], tests: tests.slice(0, MAX_REQUIRERS), guardList: [], read: () => "require('./engine/store')" });
  assert.equal(few.files.length, MAX_REQUIRERS, 'CONTROL: at the limit they run');
});

test('#9486: a web/ change runs the page tests that start nothing, not the slow ones; no web/ change runs none', () => {
  const text = { 'web.a.test.js': '', 'web.org-lanes.test.js': '', 'web.boots.test.js': "require('node:child_process')", 'engine/web.test.js': '' };
  const go = (changed) => choose({ changed, tests: Object.keys(text), guardList: [], read: (f) => text[f] }).files;
  assert.deepEqual(go(['web/index.html']), ['web.a.test.js']);
  assert.deepEqual(go(['server.js']), []);
});

test('#9486: a hyphenated module finds its tests by name; a file with no rule is said to have no tests chosen', () => {
  const tests = ['tools.run-tests-only.test.js', 'tools.run-testsuite.test.js', 'engine/kosmos-report-hook.test.js'];
  const r = choose({ changed: ['tools/run-tests.sh', 'engine/kosmos-report-hook.js', 'server.js', 'install/kosmos', 'package.json', '.claude/plans/x.md', 'web/index.html'], tests, guardList: [], read: () => '' });
  assert.deepEqual(r.files, ['engine/kosmos-report-hook.test.js', 'tools.run-tests-only.test.js']);
  assert.deepEqual(r.notes.filter((n) => /: no tests chosen$/.test(n)), ['server.js: no tests chosen', 'install/kosmos: no tests chosen', 'package.json: no tests chosen']);
});

test('#9486: a short module name is matched by require only, and a path.join require counts', () => {
  const text = { 'web.pty.test.js': '', 'a.test.js': "require('./engine/pty')", 'b.test.js': "require(path.join(__dirname, 'engine', 'pty.js'))", 'c.test.js': "require('./engine/emptypty')" };
  assert.deepEqual(choose({ changed: ['engine/pty.js'], tests: Object.keys(text), guardList: [], read: (f) => text[f] }).files, ['a.test.js', 'b.test.js']);
});

/* The runner itself, on a throwaway repo of stubs: what each red does to its exit code. */
test('#9486: pre-pr.sh passes only when the tests, the shell guards, the parse and both gates pass', { skip: process.platform === 'win32' && 'a bash script' }, () => {
  const run = (over) => {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'prepr-9486-'));
    const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
    const files = {
      'tools/pre-pr-tests.js': "console.log({ '--shell': 'tools/g.sh\\ntools/h.sh', '--parse': 'tools/p.sh' }[process.argv[2]] || 'a.test.js')",
      'tools/run-tests.sh': 'echo "RAN $* token=${KOSMOS_AGENT_TOKEN:-none}"', 'tools/g.sh': 'cat >/dev/null', 'tools/h.sh': 'echo', 'tools/p.sh': 'echo',
      'tools/queued-heavy.sh': 'echo "QUEUED $KOSMOS_QUEUE_CLASS $1"; shift; exec "$@"',
      'tools/lib/browser-check-gate.sh': 'kosmos_browser_check_gate() { true; }', 'tools/lib/browser-check-surface-gate.sh': 'kosmos_browser_check_surface_gate() { true; }', ...over };
    for (const [f, t] of Object.entries(files)) put(f, t + '\n');
    fs.copyFileSync(path.join(__dirname, 'tools', 'pre-pr.sh'), path.join(root, 'tools', 'pre-pr.sh'));
    const r = cp.spawnSync('bash', [path.join(root, 'tools', 'pre-pr.sh')], { encoding: 'utf8', timeout: 60000, env: { ...process.env, KOSMOS_QUEUE_CLASS: 'light', KOSMOS_AGENT_TOKEN: 'f00d' } });
    if (typeof r.status !== 'number') throw new Error('no exit code: ' + r.stderr);
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const ok = run({});
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /QUEUED heavy pre-pr/);
  assert.match(ok.out, /RAN --only a\.test\.js token=none/);
  assert.match(ok.out, /pre-pr: PASSED what it runs \(1 test files and the gates\)/);
  for (const [f, text] of [['tools/run-tests.sh', 'exit 1'], ['tools/g.sh', 'exit 1'], ['tools/h.sh', 'exit 1'], ['tools/p.sh', 'if'], ['tools/lib/browser-check-gate.sh', 'kosmos_browser_check_gate() { false; }'], ['tools/lib/browser-check-surface-gate.sh', 'kosmos_browser_check_surface_gate() { false; }']]) {
    const r = run({ [f]: text });
    assert.equal(r.code, 1, f + ': ' + r.out);
    assert.doesNotMatch(r.out, /PASSED/, f);
  }
  assert.equal(run({ 'tools/pre-pr-tests.js': '' }).code, 2, 'no test chosen');
  assert.equal(run({ 'tools/pre-pr-tests.js': 'process.exit(3)' }).code, 2, 'the chooser failed');
});

test('#9486: moduleName is an engine, tools or test-support module, and nothing else', () => {
  assert.equal(moduleName('engine/feedback.js'), 'feedback');
  assert.equal(moduleName('tools/windows/kosmos-cli.js'), 'kosmos-cli');
  for (const f of ['engine/feedback.test.js', 'server.js', 'docs/engine/feedback.md']) assert.equal(moduleName(f), null, f);
});

test('#9486: the real list for this checkout is non-empty, and test:pre-pr runs the script', () => {
  if (cp.spawnSync('git', ['-C', __dirname, 'rev-parse', '--verify', '--quiet', 'origin/main']).status === 0) {
    const out = cp.execFileSync(process.execPath, [path.join(__dirname, 'tools', 'pre-pr-tests.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
    assert.ok(out.length >= LIST.filter((f) => f.endsWith('.test.js')).length, String(out.length));
  }
  assert.equal(require('./package.json').scripts['test:pre-pr'], 'bash tools/pre-pr.sh');
});

/* kosmos#9657: a test that READS a changed file (an iPhone source, an install script) is chosen for it, from any folder,
   and a limit names every test it leaves to CI. Two CI rounds were lost on 12-01 to exactly these two files. */
test('#9657: a test naming a changed file outside engine/tools is chosen; a longer name containing it is not', () => {
  const text = { 'ios.fresh.test.js': "read('KosmosApp.swift')", 'hook.test.js': "path.join(ROOT, 'install', 'kosmos-report-hook.sh')",
    'other.test.js': "read('OtherKosmosApp.swift'); read('KosmosApp.swiftx')", 'none.test.js': '' };
  const r = choose({ changed: ['ios/Kosmos/KosmosApp.swift', 'install/kosmos-report-hook.sh'], tests: Object.keys(text), guardList: [], read: (f) => text[f] });
  assert.deepEqual(r.files, ['hook.test.js', 'ios.fresh.test.js']);
  assert.deepEqual(r.notes.filter((n) => /no tests chosen/.test(n)), [], 'CONTROL: neither file is "no tests chosen" any more');
  assert.match(r.notes.join('\n'), /ios\/Kosmos\/KosmosApp\.swift: 1 tests; 1 name the file/);
  const before = choose({ changed: ['ios/Kosmos/KosmosApp.swift'], tests: ['other.test.js', 'none.test.js'], guardList: [], read: (f) => text[f] });
  assert.deepEqual(before.notes.filter((n) => /no tests chosen/.test(n)), ['ios/Kosmos/KosmosApp.swift: no tests chosen'], 'CONTROL: with no test naming it, it still says so');
});

test('#9657: a short or dotless file name is not matched by text (it is a word in too many tests)', () => {
  const text = { 'a.test.js': "'main.go' 'Makefile' 'x.sh'" };
  for (const f of ['main.go', 'Makefile', 'tools/x.sh']) assert.deepEqual(readersOf(f, new Set(['a.test.js']), ['a.test.js'], (t) => text[t]), [], f);
  assert.deepEqual(readersOf('ios/Kosmos/abcd.efg', new Set(['a.test.js']), ['a.test.js'], () => "'abcd.efg'"), ['a.test.js'], 'CONTROL: 8 characters with a dot is matched');
  assert.deepEqual(readersOf('ios/Kosmos/abc.efg', new Set(['a.test.js']), ['a.test.js'], () => "'abc.efg'"), [], '7 characters is not');
});

test('#9657: over the limit, the tests that name a file are left to CI AND each is named in the notes', () => {
  const many = Array.from({ length: MAX_REQUIRERS + 1 }, (_, i) => 'n' + String(i).padStart(2, '0') + '.test.js');
  const r = choose({ changed: ['server.js'], tests: many, guardList: [], read: () => "spawn('server.js')" });
  assert.deepEqual(r.files, []);
  const left = r.notes.find((n) => /LEFT TO CI/.test(n));
  assert.ok(left, r.notes.join('\n'));
  assert.match(left, new RegExp('^server\\.js: LEFT TO CI \\(over a limit, ' + MAX_REQUIRERS + ' a file or ' + MAX_READERS + ' named in all, or a page test that starts something or is slow\\), ' + many.length + ' tests: '));
  for (const t of many) assert.ok(left.split(' ').includes(t), t + ' is named');
  const at = choose({ changed: ['server.js'], tests: many.slice(0, MAX_REQUIRERS), guardList: [], read: () => "spawn('server.js')" });
  assert.equal(at.files.length, MAX_REQUIRERS, 'CONTROL: at the limit they run');
  assert.ok(!at.notes.some((n) => /LEFT TO CI/.test(n)), 'CONTROL: and nothing is said to be left');
});

test('#9657: the require() limit names what it leaves too, but not a test chosen another way', () => {
  const tests = Array.from({ length: MAX_REQUIRERS + 1 }, (_, i) => 't' + i + '.test.js');
  const r = choose({ changed: ['engine/store.js'], tests: [...tests, 'engine/store.test.js'], guardList: [], read: () => "require('./engine/store')" });
  const left = r.notes.find((n) => /LEFT TO CI/.test(n)) || '';
  assert.match(left, new RegExp('^engine/store\\.js: LEFT TO CI .*, ' + tests.length + ' tests: '));
  assert.ok(!left.includes('engine/store.test.js'), 'it ran by name, so it is not left');
});

test('#9657: on this repository, the two files behind the 12-01 reds choose the tests that went red', () => {
  const ROOT = __dirname;
  const { allTests } = require('./tools/pre-pr-tests');
  const tracked = cp.execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const tests = allTests(ROOT);
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const [file, red] of [['ios/Kosmos/KosmosApp.swift', 'ios.fresh-install-9471.test.js'], ['install/kosmos-report-hook.sh', 'report-hook-shapeguard-9001.test.js']]) {
    assert.ok(tests.includes(red), 'CONTROL: ' + red + ' exists');
    assert.ok(choose({ changed: [file], tests, guardList: [], read, tracked }).files.includes(red), file + ' chooses ' + red);
  }
});

test('#9657 review 1: a web/ file does not run the tests that name it but start something or are slow; they are named as left', () => {
  const text = { 'web.a.test.js': '', 'web.reads.test.js': "read('whats-new.json')", 'server.boots.test.js': "require('./server'); 'whats-new.json'",
    'web.org-x.test.js': "'whats-new.json'", 'cli.reads.test.js': "fs.readFileSync('web/whats-new.json')" };
  const r = choose({ changed: ['web/whats-new.json'], tests: Object.keys(text), guardList: [], read: (f) => text[f] });
  assert.deepEqual(r.files, ['cli.reads.test.js', 'web.a.test.js', 'web.reads.test.js']);
  const left = r.notes.find((n) => /LEFT TO CI/.test(n)) || '';
  assert.match(left, /^web\/whats-new\.json: LEFT TO CI .*, 2 tests: server\.boots\.test\.js web\.org-x\.test\.js$/);
  const other = choose({ changed: ['install/whats-new.json'], tests: Object.keys(text), guardList: [], read: (f) => text[f] });
  assert.ok(other.files.includes('server.boots.test.js'), 'CONTROL: outside web/ a test that names the file runs even if it starts something');
});

test('#9657 review 1: a module over both limits gets ONE left line, without repeats; each test file is read once', () => {
  const tests = Array.from({ length: MAX_REQUIRERS + 1 }, (_, i) => 'r' + String(i).padStart(2, '0') + '.test.js');
  const reads = new Map();
  const r = choose({ changed: ['engine/storage.js', 'engine/storage2.js'], tests, guardList: [], read: (t) => { reads.set(t, (reads.get(t) || 0) + 1); return "require('./engine/storage'); 'storage.js'"; } });
  const lines = r.notes.filter((n) => /^engine\/storage\.js: LEFT TO CI/.test(n));
  assert.equal(lines.length, 1, r.notes.join('\n'));
  assert.equal(lines[0].split(': ').pop().split(' ').length, tests.length, 'each test once');
  assert.deepEqual([...new Set(reads.values())], [1], 'read once each, though two changed files asked');
});

test('#9657 review 1: a name that ends a sentence still counts; a longer name that only starts with it does not', () => {
  const r = (txt) => readersOf('ios/Kosmos/KosmosApp.swift', new Set(['a.test.js']), ['a.test.js'], () => txt);
  assert.deepEqual(r('// see KosmosApp.swift.'), ['a.test.js']);
  assert.deepEqual(r("read('KosmosApp.swift')"), ['a.test.js']);
  for (const t of ["'KosmosApp.swift.bak'", "'KosmosApp.swiftx'", "'KosmosApp.swift-old'", "'MyKosmosApp.swift'"]) assert.deepEqual(r(t), [], t);
});

test('#9657 review 3: when another tracked file has the same name, a test must also name the folder', () => {
  const text = { 'room.test.js': "path.join('ios', 'LogicTests', 'room', 'main.swift')", 'chat.test.js': "path.join('ios', 'LogicTests', 'chat', 'main.swift')" };
  const go = (tracked) => choose({ changed: ['ios/LogicTests/room/main.swift'], tests: Object.keys(text), guardList: [], read: (f) => text[f], tracked }).files;
  assert.deepEqual(go(['ios/LogicTests/room/main.swift', 'ios/LogicTests/chat/main.swift']), ['room.test.js']);
  assert.deepEqual(go(['ios/LogicTests/room/main.swift']), ['chat.test.js', 'room.test.js'], 'CONTROL: a name only one file has needs no folder');
});

test('#9657 review 3: rule 5 runs at most MAX_READERS tests in all, and names the rest as left', () => {
  const per = MAX_REQUIRERS;   // each changed file is named by exactly the limit, so no file is over on its own
  const n = Math.ceil(MAX_READERS / per) + 1;
  const changed = Array.from({ length: n }, (_, i) => 'install/file' + i + '-long.sh');
  const tests = []; const text = {};
  changed.forEach((c, i) => { for (let j = 0; j < per; j++) { const t = 'f' + i + 't' + String(j).padStart(2, '0') + '.test.js'; tests.push(t); text[t] = "'" + path.basename(c) + "'"; } });
  const r = choose({ changed, tests, guardList: [], read: (f) => text[f] });
  assert.equal(r.files.length, MAX_READERS);
  const named = r.notes.filter((x) => /LEFT TO CI/.test(x)).flatMap((x) => x.split(' tests: ')[1].split(' '));
  assert.equal(named.length, tests.length - MAX_READERS, 'every test over the total is named');
  assert.deepEqual([...new Set([...named, ...r.files])].sort(), [...tests].sort(), 'chosen plus named is every test');
});

test('#9657 review 4: a NEW file sharing a tracked file name needs its folder named too', () => {
  const text = { 'room.test.js': "path.join('room', 'main.swift')", 'chat.test.js': "path.join('chat', 'main.swift')" };
  const r = choose({ changed: ['ios/LogicTests/chat/main.swift'], tests: Object.keys(text), guardList: [], read: (f) => text[f], tracked: ['ios/LogicTests/room/main.swift'] });
  assert.deepEqual(r.files, ['chat.test.js']);
});

test('#9657 review 5: the folder must sit next to the file name; the word alone elsewhere does not count', () => {
  const text = { 'slash.test.js': "readFileSync('native-app/main.swift')", 'join.test.js': "path.join(R, 'native-app', 'main.swift')",
    'apart.test.js': "'native-app' is the app; path.join(R, 'native-se', 'main.swift')" };
  const r = choose({ changed: ['native-app/main.swift'], tests: Object.keys(text), guardList: [], read: (f) => text[f], tracked: ['native-app/main.swift', 'native-se/main.swift'] });
  assert.deepEqual(r.files, ['join.test.js', 'slash.test.js']);
});

test('#9657 review 5: a test chosen by name or require() is not charged to the MAX_READERS total', () => {
  // File A's own test (chosen by name) also names "alpha-store.js". Then files B0..B2 are each named by MAX_REQUIRERS tests,
  // MAX_READERS in all. Every one must run: A's name-chosen test cost the total nothing.
  const text = { 'engine/alpha-store.test.js': "'alpha-store.js'" };
  const per = MAX_READERS / MAX_REQUIRERS;
  const changed = ['engine/alpha-store.js'];
  for (let b = 0; b < per; b++) { changed.push('install/beta-' + b + '.sh'); for (let i = 0; i < MAX_REQUIRERS; i++) text['b' + b + 't' + String(i).padStart(2, '0') + '.test.js'] = "'beta-" + b + ".sh'"; }
  const r = choose({ changed, tests: Object.keys(text), guardList: [], read: (f) => text[f] });
  assert.equal(r.files.length, MAX_READERS + 1, r.notes.join('\n').slice(0, 400));
  assert.ok(!r.notes.some((n) => /LEFT TO CI/.test(n)), 'nothing left');
});
