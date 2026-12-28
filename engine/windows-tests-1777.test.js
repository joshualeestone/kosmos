'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1777: the selection and the verdict of tools/windows-tests.js, the script the `windows` CI
 * job runs on a real Windows runner. Its runs are Windows-only; what it RUNS and how it JUDGES
 * are plain logic, tested here on any platform.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const w = require('../tools/windows-tests');

const ROOT = path.join(__dirname, '..');

test('selection: win32 test files in engine/ and at the root, plus ALSO, and nothing else', () => {
  const got = w.selectFiles(
    ['win32board.test.js', 'runners.win32-codex.test.js', 'store.test.js', 'store.js', 'win32board.js', 'status.test.js'],
    ['web.win32-update-offer.test.js', 'web.status.test.js', 'win32notes.md', 'store.test.js',
      'tools.windows-kosmos-cli-570.test.js', 'tools.win-open-board-2007.test.js', 'tools.build-windows-570.test.js', 'tools.winding.test.js'],
  );
  assert.deepEqual(got, [
    'engine/runners.win32-codex.test.js', 'engine/store.test.js', 'engine/win32board.test.js',
    'tools.win-open-board-2007.test.js', 'tools.windows-kosmos-cli-570.test.js', 'web.win32-update-offer.test.js',
  ]);
});

test('kosmos#9286: a file is selected by what it says about Windows, unless an exclusion names it', () => {
  const texts = {
    'engine/branches.test.js': "if (process.platform === 'win32') return;",
    'engine/skips.test.js': "test('x', skipOnWin32('posix modes'), () => {});",
    'engine/nofollow.test.js': 'if (fs.constants.O_NOFOLLOW === undefined) {}',
    'engine/fixture.test.js': "const { fakeJobs } = require('../test-support/jobfixture');",
    'server.faketmux.test.js': "require('./test-support/faketmux-win');",
    'server.stub.test.js': "const { writeRunnerStub } = require('./test-support/runnerstub.js');",
    'cli.scope.test.js': "require('./test-support/tmpscope-outside-home');",
    'engine/plain.test.js': "require('../test-support/tmpscope');",
    'engine/lookalike.test.js': "require('../test-support/jobfixtures-old');",
    'engine/lookalike2.test.js': "require('../test-support/runnerstub-old');",
    'engine/joined.test.js': "path.join(ROOT, 'test-support', 'faketmux-win');",
    'engine/excluded.test.js': "if (process.platform === 'win32') return;",
  };
  const saved = w.HOST_BRANCH_EXCLUDED['engine/excluded.test.js'];
  w.HOST_BRANCH_EXCLUDED['engine/excluded.test.js'] = 'planted for this test';
  try {
    const engine = Object.keys(texts).filter((f) => f.startsWith('engine/')).map((f) => f.slice(7));
    const root = Object.keys(texts).filter((f) => !f.startsWith('engine/'));
    const got = w.selectFiles(engine, root, (rel) => texts[rel]);
    assert.deepEqual(got, ['cli.scope.test.js', 'engine/branches.test.js', 'engine/fixture.test.js', 'engine/joined.test.js', 'engine/nofollow.test.js',
      'engine/skips.test.js', 'server.faketmux.test.js', 'server.stub.test.js']);
    // Without a reader only names count, as before #9286.
    assert.deepEqual(w.selectFiles(engine, root), []);
  } finally {
    if (saved === undefined) delete w.HOST_BRANCH_EXCLUDED['engine/excluded.test.js']; else w.HOST_BRANCH_EXCLUDED['engine/excluded.test.js'] = saved;
  }
});

test('kosmos#9286: the ALSO lines that are the only thing selecting their file stay listed', () => {
  // These files carry no Windows signal the content rule reads (measured 2026-11-28), so their ALSO / ALSO_ROOT line is
  // all that runs them on Windows; removing one as "redundant" would drop the file silently. A file that gains a signal
  // can leave this list.
  const onlyByLine = ['engine/trust-lock-3088.test.js', 'engine/kosmos-report-hook.lost-9422.test.js', 'engine/receipt-5153.test.js', 'engine/usageagy-5158.test.js', 'engine/loginexpiry-why-9107.test.js',
    'engine/attachments-stream-6734.test.js', 'engine/tunnelcommand-8378.test.js', 'engine/platform.test.js', 'engine/store.test.js',
    'engine/windows-coupling-audit-1732.test.js', 'engine/state.fsync-5434.test.js', 'engine/chat.fsync-5434.test.js',
    'engine/switches.fsync-5434.test.js', 'engine/create.claude-probe-1916.test.js', 'engine/delete-leftover.offthread-7835.test.js',
    'engine/dmfiles.test.js', 'engine/openaiaccounts.test.js', 'engine/feedback-note-8896.test.js', 'engine.live-execution-1598.test.js',
    'bridges.board-proof-1765.test.js', 'test-support.remove-tree.test.js', 'engine.reachable.test.js', 'tools.run-tests-chunks-7257.test.js',
    'cli.version-4892.test.js', 'cli.feedback-note-8896.test.js',
    'engine/undo.ino-9435.test.js',   // kosmos#9753
    'engine/kosmos-report-hook.exit-8014.test.js',   // kosmos#9976
    'engine/kosmos-report-hook.backon-10422.test.js',   // kosmos#10422
    'engine/communityread-repliesnew-11932.test.js',   // kosmos#11932
    'engine/communityread-answered-11610.test.js', 'engine/community-11170.test.js',   // kosmos#11658
    // kosmos#8378: the last four
    'engine/autobalance-scoped-8862.test.js', 'engine/automove-default-8846.test.js', 'engine/backupstate-7746.test.js', 'tools.browser-checks-home-3675.test.js'];
  const selected = new Set(w.selectTree(ROOT));
  for (const f of onlyByLine) {
    if (w.speaksWindows(fs.readFileSync(path.join(ROOT, f), 'utf8'))) continue;   // it gained a signal: the rule selects it now
    assert.ok(selected.has(f), `${f} has no Windows signal, so its ALSO / ALSO_ROOT line is what runs it on Windows; keep the line`);
  }
});

test('kosmos#9286: the shards run every selected file exactly once, and a bad shard is refused', () => {
  const files = w.selectTree(ROOT);
  for (const n of [1, 2, 4, 7]) {
    const seen = [];
    for (let k = 1; k <= n; k += 1) seen.push(...w.shardFiles(files, w.parseShard(`${k}/${n}`)));
    assert.deepEqual(seen.sort(), [...files].sort(), `the ${n} shards do not cover the selection once each`);
  }
  assert.equal(w.parseShard(undefined), null);
  assert.equal(w.parseShard(''), null);
  assert.deepEqual(w.shardFiles(files, null), files);
  for (const bad of ['0/4', '5/4', '1/0', '4', '1/4 ', 'a/b', '-1/4']) assert.ok(w.parseShard(bad).error, `${bad} is accepted`);
  // A KNOWN_RED entry for a file another shard runs is not this shard's "not run".
  assert.deepEqual(w.forFiles({ 'a.test.js': 1, 'b.test.js': 2 }, ['b.test.js']), { 'b.test.js': 2 });
});

/* kosmos#9562: the split is by time, from tools/windows-test-times.json. A stale table must cost minutes, never a
   file: whatever the table holds (nothing, part of the selection, files that no longer exist), every selected file
   runs exactly once, and one it does not know lands on the lightest shard and is named. */
test('kosmos#9562: whatever the time table says, the shards run every selected file exactly once', () => {
  const files = w.selectTree(ROOT);
  const half = Object.fromEntries(files.filter((_, i) => i % 2 === 0).map((f, i) => [f, (i * 7) % 300]));
  const [f0, f1, f2, f3] = files;
  const bad = { ...half, [f0]: 'slow', [f1]: -50, [f2]: null, [f3]: Number.NaN };
  const tables = { real: w.loadTimes(), empty: {}, half, gone: { ...half, 'no/such-file.test.js': 9999 }, bad };
  for (const [name, times] of Object.entries(tables)) {
    for (const n of [1, 2, 4, 7]) {
      const seen = [];
      for (let k = 1; k <= n; k += 1) seen.push(...w.shardFiles(files, w.parseShard(`${k}/${n}`), times));
      assert.deepEqual(seen.sort(), [...files].sort(), `table "${name}": the ${n} shards do not cover the selection once each`);
    }
  }
  assert.deepEqual(w.loadTimes(path.join(ROOT, 'no-such-times.json')), {}, 'a missing table must read as empty, not throw');
  // A name listed twice runs twice in all, once per listing, never once per shard.
  const twice = [1, 2].flatMap((k) => w.shardFiles(['a.test.js', 'a.test.js', 'b.test.js'], w.parseShard(`${k}/2`), {}));
  assert.deepEqual(twice.sort(), ['a.test.js', 'a.test.js', 'b.test.js']);
});

test('kosmos#9562: a file the table does not know runs on the lightest shard and is named', () => {
  const times = { 'a.test.js': 100, 'b.test.js': 100, 'c.test.js': 100, 'd.test.js': 10 };
  const files = ['a.test.js', 'b.test.js', 'c.test.js', 'd.test.js', 'new.test.js'];
  const shards = [1, 2, 3, 4].map((k) => w.shardFiles(files, w.parseShard(`${k}/4`), times));
  const withNew = shards.findIndex((s) => s.includes('new.test.js'));
  assert.deepEqual(shards[withNew], ['d.test.js', 'new.test.js'], 'the unknown file did not go to the lightest shard (the one with d, 10 s)');
  assert.deepEqual(w.untimed(files, times), ['new.test.js']);
  assert.deepEqual(w.untimed(['a.test.js'], times), []);
});

/* kosmos#9753: a file is selected partly by what its text says (speaksWindows), so editing a test can drop it off the
   Windows job with no red anywhere: undo.ino-9435 lost its only Windows signal when a skip was removed, and stopped
   running on Windows. The time table is a snapshot of the files the job ran when it was last rebuilt, so this catches
   a file that left the job since then (a rebuild after the drop would forget it; the ALSO pins above are the lasting
   guard for files with no signal). If a file is meant to leave the job, delete its key from
   tools/windows-test-times.json in the same change. */
test('kosmos#9753: every file the time table measured on Windows, and that still exists, is still selected', () => {
  const selected = new Set(w.selectTree(ROOT));
  const times = w.loadTimes();
  const named = Object.keys(times);
  assert.ok(named.length > selected.size * 0.8, `the time table names only ${named.length} of ${selected.size} selected files; the check would see little`);
  const left = named.filter((f) => fs.existsSync(path.join(ROOT, f)) && !selected.has(f));
  assert.deepEqual(left, [], 'these files ran on Windows before and are no longer selected (put each back, or delete its time-table key if it is meant to leave)');
});

test('kosmos#9562: on the real table the shards are balanced by time, no two further apart than the longest file', () => {
  const files = w.selectTree(ROOT);
  const times = w.loadTimes();
  const known = files.filter((f) => Object.prototype.hasOwnProperty.call(times, f));
  assert.ok(known.length > files.length * 0.8, `the time table knows only ${known.length} of ${files.length} selected files; rebuild it with tools/windows-test-times.js`);
  const longest = Math.max(...known.map((f) => times[f]));
  const sums = [1, 2, 3, 4].map((k) => w.shardFiles(known, w.parseShard(`${k}/4`), times).reduce((s, f) => s + times[f], 0));
  assert.ok(Math.max(...sums) - Math.min(...sums) <= longest, `shard seconds ${sums.join(', ')} differ by more than the longest file (${longest} s)`);
});

test('selection on the real tree: named files are in, and the count has not shrunk', () => {
  const got = w.selectTree(ROOT);
  // 99 when this was written (#1777). A narrowed rule or a mass rename shows here; a new file
  // raises the count and needs nothing. A single file renamed out of the rule does not; the
  // host-branch test below catches the ones that matter.
  assert.ok(got.length >= 99, `only ${got.length} files selected`);
  // 848 after kosmos#9286 selected by content (rebased on #9336). A reader that stopped reading the files (selection by
  // name only) falls back to 389 (measured) and shows here; the loose check below catches a narrower rule file by file.
  assert.ok(got.length >= 840, `only ${got.length} files selected; is the tree still read for its Windows signal?`);
  for (const f of [
    'engine/win32apply.test.js', 'engine/runners.win32-codex.test.js', 'engine/win32board.test.js',
    'engine/runners.win-runnable-2270.test.js', 'engine/windows-coupling-audit-1732.test.js',
    'engine.connect-win32-install-570.test.js', 'web.win32-update-offer.test.js',
    'tools.windows-kosmos-cli-570.test.js', 'tools.win-installer-native.test.js',
  ]) assert.ok(got.includes(f), `${f} is not selected`);
  for (const n of w.ALSO) assert.ok(fs.existsSync(path.join(__dirname, n)), `ALSO names ${n}, which is not in engine/`);
  for (const n of w.ALSO_ROOT) assert.ok(got.includes(n), `ALSO_ROOT names ${n}, which is not selected`);
});

test('the selection agrees with this test\'s own copy of the Windows rule, and an exclusion or skip entry says why', () => {
  const selected = new Set(w.selectTree(ROOT));
  const all = [
    ...fs.readdirSync(__dirname).filter((n) => n.endsWith('.test.js')).map((n) => 'engine/' + n),
    ...fs.readdirSync(ROOT).filter((n) => n.endsWith('.test.js')),
  ];
  // kosmos#9286: this test keeps its OWN copy of the patterns (the same as the script's HOST_BRANCH and WINDOWS_FIXTURE
  // today), so a rule narrowed in tools/windows-tests.js alone leaves files out and fails this. A change made to both
  // copies at once is not caught here. Three ways a test says "this host is
  // Windows": comparing process.platform with 'win32', testing for the flag Windows lacks (O_NOFOLLOW is undefined
  // there; #1761), or calling skipOnWin32 (test-support/skip-on-win32.js, #8378). And the Windows fixtures #8378
  // built, by a require path or by path.join parts. Other indirect signals (a hardcoded POSIX path, path.sep,
  // skipOnWin32 imported under another name) are not caught; ALSO names those.
  const hostBranch = /process\.platform\s*[!=]==?\s*['"]win32['"]|['"]win32['"]\s*[!=]==?\s*process\.platform|O_NOFOLLOW\s*[!=]==?\s*undefined|\bskipOnWin32\(/;
  const fixture = /test-support(\/|['"],\s*['"])(faketmux-win|jobfixture|runnerstub|tmpscope-outside-home)(?![\w-])/;
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const loose = all.filter((f) => !selected.has(f) && !w.HOST_BRANCH_EXCLUDED[f] && (hostBranch.test(read(f)) || fixture.test(read(f))));
  assert.deepEqual(loose, [], 'these speak about Windows and nothing runs them there: fix the selection in tools/windows-tests.js, or add each to HOST_BRANCH_EXCLUDED with its card');
  // CONTROL: the patterns above find the files the script selects by text, so an empty `loose` is not a blind check.
  assert.ok(all.filter((f) => selected.has(f) && fixture.test(read(f))).length >= 50, 'this test\'s fixture pattern finds almost nothing');
  for (const [f, why] of Object.entries(w.HOST_BRANCH_EXCLUDED)) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `HOST_BRANCH_EXCLUDED names ${f}, which does not exist`);
    assert.ok(!selected.has(f), `${f} is both selected and excluded`);
    assert.ok(why.length > 10, `${f} needs a reason`);
    // kosmos#9286: an exclusion is for a file that cannot run on Windows, and that is a defect or a decision with a
    // card. A file whose tests all skip there goes in ALL_SKIP_OK instead; one with a few reds, in KNOWN_RED.
    assert.match(why, /#\d+/, `${f}: its HOST_BRANCH_EXCLUDED entry names no card`);
  }
  /* kosmos#8378: a file whose skip is skipOnWin32 says its reason twice, there and in its entry; the entry must carry
     the file's own reason, so the two cannot drift apart. Since kosmos#9286 those entries are mostly ALL_SKIP_OK's. */
  for (const [table, entries] of [['HOST_BRANCH_EXCLUDED', w.HOST_BRANCH_EXCLUDED], ['ALL_SKIP_OK', w.ALL_SKIP_OK]]) {
    for (const [f, why] of Object.entries(entries)) {
      const text = read(f);
      const calls = [...text.matchAll(/\bskipOnWin32\(/g)].length;
      const said = [...text.matchAll(/\bskipOnWin32\('((?:\\.|[^'\\])*)'\)/g)].map((x) => x[1].replace(/\\(.)/g, '$1'));
      for (const r of said) assert.ok(why.includes(r), `${f}: its ${table} entry does not carry the reason its skipOnWin32 gives`);
      if (why.includes('its only win32 branch is skipOnWin32')) {
        // The entry's claim, checked: every call has a literal reason it carries, and no other host branch is in the file.
        assert.ok(calls >= 1 && said.length === calls, `${f}: its ${table} entry says skipOnWin32, but a call there has no single-quoted reason this check can read`);
        assert.ok(!hostBranch.test(text.replace(/\bskipOnWin32\(/g, '')), `${f}: its ${table} entry says skipOnWin32 is its only win32 branch, but it has another`);
      }
    }
  }
});

test('failing test names are read from the spec reporter, without the file-level line', () => {
  const out = [
    '✔ fine (1.2ms)',
    '✖ engine\\win32x.test.js (300039.76ms)',
    '✖ the first one (3.1198ms)',
    '  ✖ a nested one (0.5ms)',
    '✖ failing tests:',
    '✖ the first one (3.1198ms)',
    '  AssertionError [ERR_ASSERTION]: nope',
  ].join('\n');
  assert.deepEqual(w.failingTests(out, 'engine/win32x.test.js'), ['the first one', 'a nested one']);
});

test('#4301: failure detail is node\'s failing-tests section, so a test timeout shows its reason', () => {
  const out = [
    '✔ fine (1.2ms)',
    '✖ slow one (30012ms)',
    '✖ failing tests:',
    '',
    'test at engine\\win32apply.test.js:2331:1',
    '✖ slow one (30012ms)',
    '  \'test timed out after 30000ms\'',
    '    at async Test.run (node:internal/test_runner/test:1402:25)',
    '    at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {',
    '    at new Promise (<anonymous>)',
    '    at async Promise.all (index 0)',
    'test at engine\\win32apply.test.js:2990:1',
    '✖ other (1ms)',
    '  AssertionError [ERR_ASSERTION]: nope',
  ].join('\r\n');
  const got = w.failureDetail(out);
  assert.ok(got.some((l) => /test timed out after 30000ms/.test(l)), 'the timeout reason is shown: ' + JSON.stringify(got));
  assert.ok(got.some((l) => /AssertionError: nope|AssertionError \[ERR_ASSERTION\]: nope/.test(l)));
  assert.ok(!got.some((l) => /^\s+at /.test(l)), 'stack frames are dropped');
  assert.ok(!got.some((l) => /fine/.test(l)), 'passing tests are not repeated');
  assert.equal(got.filter((l) => /^\s*test at /.test(l)).length, 2, 'both failing tests are shown (the slot count is pinned by the twelve-entry case below)');
  const crashed = w.failureDetail('boot\nTypeError: x is not a function\n    at foo');
  assert.ok(crashed.some((l) => /TypeError: x is not a function/.test(l)), 'a crash with no section shows its tail');
});

test('#4301: detail is capped per failing test, says what it left out, and puts unexpected reds first', () => {
  const entry = (name, n) => ['test at engine\\x.test.js:1:1', '✖ ' + name + ' (5ms)', ...Array.from({ length: n }, (_, i) => '  diff line ' + i)];
  const out = ['✖ failing tests:', ...entry('known one', 40), ...entry('new one', 3), '  at least 3 agents'].join('\n');
  const got = w.failureDetail(out, ['known one']);
  const newAt = got.findIndex((l) => /new one/.test(l)); const knownAt = got.findIndex((l) => /known one/.test(l));
  assert.ok(newAt >= 0 && knownAt > newAt, 'the unexpected red comes first: ' + JSON.stringify(got.slice(0, 6)));
  assert.ok(got.includes('  at least 3 agents'), 'a message line starting "at" is not taken for a stack frame');
  assert.ok(got.some((l) => /more line\(s\) of this test's detail not shown/.test(l)), 'a long entry says it was cut');
  assert.ok(got.filter((l) => /diff line/.test(l)).length < 40, 'the long entry is capped');
  const many = ['✖ failing tests:', '', ...Array.from({ length: 12 }, (_, i) => entry('t' + i, 1)).flat()].join('\n');
  const manyGot = w.failureDetail(many);
  assert.ok(manyGot.some((l) => /2 more failing test\(s\) not shown/.test(l)));
  assert.equal(manyGot.filter((l) => /^\s*test at /.test(l)).length, 10, 'ten entries shown; a leading blank line takes no slot');
});

test('a real test whose title ends in .test.js is still read as failing', () => {
  const out = [
    '✖ engine/win32x.test.js (12ms)',
    '✖ loads config.test.js (1.5ms)',
  ].join('\n');
  assert.deepEqual(w.failingTests(out, 'engine/win32x.test.js'), ['loads config.test.js']);
});

const KNOWN = { 'engine/a.test.js': { card: '#1', tests: ['t1', 't2'] } };

test('verdict: exactly the listed tests failing is known red', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: ['t1', 't2'] }], KNOWN);
  assert.deepEqual(v.known, [{ file: 'engine/a.test.js', card: '#1' }]);
  assert.deepEqual(v.failed, []); assert.deepEqual(v.stale, []);
});

test('verdict: a NEW failing test inside a listed file is a new red, not hidden by the listing', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: ['t1', 't2', 'safety arm'] }], KNOWN);
  assert.equal(v.failed.length, 1);
  assert.match(v.failed[0].why, /safety arm/);
});

test('verdict: a listed file that hangs or is killed is a new red', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: [], killed: true }], KNOWN);
  assert.equal(v.failed.length, 1);
  assert.match(v.failed[0].why, /killed/);
});

test('verdict: a listed file that fails with no test named is a new red', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: [] }], KNOWN);
  assert.equal(v.failed.length, 1);
});

test('verdict: a listed test that passes now is stale, even while its sibling still fails', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: ['t1'] }], KNOWN);
  assert.equal(v.stale.length, 1);
  assert.match(v.stale[0].why, /t2/);
});

test('verdict: a listed file that passes, or was not run, is stale', () => {
  assert.equal(w.judge([{ file: 'engine/a.test.js', ok: true, tests: 2, skipped: 0 }], KNOWN).stale.length, 1);
  assert.match(w.judge([{ file: 'engine/b.test.js', ok: true, tests: 1, skipped: 0 }], KNOWN).stale[0].why, /not run/);
});

test('verdict: a file whose every test skipped is a new red unless ALL_SKIP_OK names it', () => {
  const allSkipped = { file: 'engine/e.test.js', ok: true, tests: 3, skipped: 3 };
  assert.match(w.judge([allSkipped], {}, {}).failed[0].why, /every one of its 3 tests skipped/);
  assert.deepEqual(w.judge([allSkipped], {}, { 'engine/e.test.js': 'needs a login' }).failed, []);
  assert.deepEqual(w.judge([{ ...allSkipped, skipped: 2 }], {}, {}).failed, [], 'a partial skip is counted, not judged');
  const runsNow = w.judge([{ ...allSkipped, skipped: 1 }], {}, { 'engine/e.test.js': 'needs a login' });
  assert.equal(runsNow.stale.length, 1, 'an ALL_SKIP_OK file whose tests run now is stale');
});

test('kosmos#8368: off CI, an ALL_SKIP_OK file whose tests run and pass is "ran here", not stale; on CI it is still stale', () => {
  const runs = { file: 'engine/e.test.js', ok: true, tests: 3, skipped: 1 };
  const SKIP = { 'engine/e.test.js': 'needs a login' };
  const box = w.judge([runs], {}, SKIP, {}, { ciRules: false });
  assert.deepEqual(box.stale, [], 'a box that has what the file needs runs it: not a stale entry');
  assert.deepEqual(box.ranHere, [{ file: 'engine/e.test.js', ran: 2 }]);
  assert.equal(w.judge([runs], {}, SKIP, {}, { ciRules: true }).stale.length, 1, 'on CI it is still stale');
  assert.equal(w.judge([runs], {}, SKIP).stale.length, 1, 'the default is the CI rule');
  assert.equal(w.judge([{ ...runs, ok: false, failing: ['x'] }], {}, SKIP, {}, { ciRules: false }).failed.length, 1, 'a failure off CI is still a red');
});

test('verdict: a pass whose test count could not be read is a new red, not a silent pass', () => {
  const v = w.judge([{ file: 'engine/z.test.js', ok: true, tests: null, skipped: 0 }], {}, {}, {});
  assert.match(v.failed[0].why, /test count could not be read/);
  assert.deepEqual(w.judge([{ file: 'engine/z.test.js', ok: true, tests: 4, skipped: 0 }], {}, {}, {}).failed, []);
});

test('verdict: a listed file that could not be run is a new red naming the error', () => {
  const v = w.judge([{ file: 'engine/a.test.js', ok: false, failing: ['t1', 't2'], error: 'ENOBUFS' }], KNOWN);
  assert.match(v.failed[0].why, /ENOBUFS/);
  assert.deepEqual(v.known, []);
});

test('a stale entry blocks main always, and a PR only when it touches that file or the script', () => {
  const st = { file: 'engine/a.test.js' };
  assert.equal(w.staleBlocks(st, null), true, 'main (no PR diff) is strict');
  assert.equal(w.staleBlocks(st, ['server.js']), false, 'someone else\'s PR is not failed for it');
  assert.equal(w.staleBlocks(st, ['engine/a.test.js']), true);
  assert.equal(w.staleBlocks(st, ['tools/windows-tests.js']), true);
});

test('FLAKY: a listed flaky test failing is not judged, and a file failing only on it is a pass', () => {
  const flaky = { 'engine/f.test.js': { card: '#7', tests: ['timing'] } };
  const onlyFlaky = w.judge([{ file: 'engine/f.test.js', ok: false, failing: ['timing'] }], {}, {}, flaky);
  assert.deepEqual(onlyFlaky.failed, []); assert.deepEqual(onlyFlaky.stale, []);
  const more = w.judge([{ file: 'engine/f.test.js', ok: false, failing: ['timing', 'real'] }], {}, {}, flaky);
  assert.equal(more.failed.length, 1, 'a real failure beside the flaky one is still a new red');
  const killed = w.judge([{ file: 'engine/f.test.js', ok: false, failing: ['timing'], killed: true }], {}, {}, flaky);
  assert.equal(killed.failed.length, 1, 'a kill is never excused as flaky');
  const withKnown = w.judge([{ file: 'engine/a.test.js', ok: false, failing: ['t1', 't2', 'timing'] }], KNOWN, {},
    { 'engine/a.test.js': { card: '#7', tests: ['timing'] } });
  assert.deepEqual(withKnown.failed, []); assert.equal(withKnown.known.length, 1);
});

test('every FLAKY entry names a selected file, a card and tests in that file', () => {
  const selected = new Set(w.selectTree(ROOT));
  for (const [file, entry] of Object.entries(w.FLAKY)) {
    assert.ok(selected.has(file), `${file} is FLAKY but not selected`);
    assert.match(entry.card, /^#\d+$/);
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of entry.tests) assert.ok(src.includes(name) || src.includes(name.replace(/'/g, "\\'")), `${file} has no test named "${name}"`);
  }
});

test('every ALL_SKIP_OK entry is a selected file with a reason', () => {
  const selected = new Set(w.selectTree(ROOT));
  for (const [f, why] of Object.entries(w.ALL_SKIP_OK)) {
    assert.ok(selected.has(f), `${f} is in ALL_SKIP_OK but not selected`);
    assert.ok(why.length > 10, `${f} needs a reason`);
  }
});

test('verdict: an unlisted failure, and a file the budget did not reach, are new reds', () => {
  const v = w.judge([
    { file: 'engine/c.test.js', ok: false, failing: ['x'] },
    { file: 'engine/d.test.js', ok: false, notRun: true },
    { file: 'engine/a.test.js', ok: false, failing: ['t1', 't2'] },
  ], KNOWN);
  assert.deepEqual(v.failed.map((f) => f.file), ['engine/c.test.js', 'engine/d.test.js']);
});

test('every KNOWN_RED entry names a selected file, a card and at least one test in that file', () => {
  const selected = new Set(w.selectTree(ROOT));
  for (const [file, entry] of Object.entries(w.KNOWN_RED)) {
    assert.ok(selected.has(file), `${file} is listed as known red but is not a selected file`);
    assert.match(entry.card, /^#\d+$/, `${file} must name its card as #N`);
    assert.ok(entry.tests.length > 0, `${file} must name the tests expected to fail`);
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of entry.tests) {
      const bare = name.replace(/'/g, "\\'");
      assert.ok(src.includes(name) || src.includes(bare), `${file} has no test named "${name}"`);
    }
  }
});

test('the workflow runs this script on Windows, on PRs and pushes to main, and can go red', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'windows.yml'), 'utf8');
  assert.match(wf, /runs-on: windows-latest/);
  assert.match(wf, /run: node tools\/windows-tests\.js/);
  assert.match(wf, /^ {2}pull_request:/m);
  assert.match(wf, /branches: \["main"\]/);
  assert.doesNotMatch(wf, /continue-on-error/, 'a job that cannot fail is not a check');
  assert.match(wf, /WINDOWS_TESTS_PR_BASE: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/);
  assert.match(wf, /fetch-depth: 0/, 'the PR diff needs the base commit');
  // kosmos#9286: one job per shard. The matrix and the k/n the script reads must agree, or a shard's files never run
  // (fewer jobs than n) or a job is refused (more jobs than n).
  const shards = wf.match(/^ {8}shard: \[([\d, ]+)\]$/m);
  assert.ok(shards, 'the workflow has no shard matrix');
  const ks = shards[1].split(',').map((x) => Number(x.trim()));
  const n = Number((wf.match(/WINDOWS_TESTS_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/m) || [])[1]);
  assert.ok(n >= 1, 'the job does not hand the script its shard as k/n');
  assert.deepEqual(ks, Array.from({ length: n }, (_, i) => i + 1), `the matrix must list shards 1 to ${n}`);
  assert.match(wf, /fail-fast: false/, 'one red shard must not cancel the others');
  // The repository's "CI must be green" rule (kosmos#6328) requires a check named exactly `windows`. The shard jobs
  // carry other names, so a job with id `windows` and no name of its own must report all of them, and fail unless
  // every shard passed (a failed, cancelled or skipped shard).
  assert.ok(/^ {2}windows:$/m.test(wf), 'no job named windows: the required check would never report');
  const agg = wf.slice(wf.search(/^ {2}windows:$/m));
  assert.match(agg, /^ {4}needs: shard$/m);
  assert.match(agg, /^ {4}if: always\(\)$/m, 'without always() a failed shard SKIPS it, and a skipped required check reads as passed');
  assert.match(agg, /test "\$\{\{ needs\.shard\.result \}\}" = success/);
  assert.doesNotMatch(agg, /^ {4}name:/m, 'a name of its own would rename the required check');
  assert.match(wf, /^ {4}name: windows shard \$\{\{ matrix\.shard \}\}$/m, 'a shard job named windows would collide with the required check');
  // The shard job's own timeout, read from its block (the jobs section up to the `windows` job), not the first in the file.
  const shardJob = wf.slice(wf.search(/^ {2}shard:$/m), wf.search(/^ {2}windows:$/m));
  assert.ok(/^ {2}shard:$/m.test(wf) && shardJob.length > 0, 'no shard job before the windows job');
  const minutes = Number(shardJob.match(/^ {4}timeout-minutes: (\d+)$/m)[1]);
  // timeout-minutes also covers checkout (full history) and setup-node, before the script's clock
  // starts; 5 minutes is allowed for them.
  const SETUP_ALLOWANCE_MS = 5 * 60000;
  assert.ok(minutes * 60000 >= w.START_BUDGET_MS + w.PER_FILE_TIMEOUT_MS + SETUP_ALLOWANCE_MS,
    'the job could be cancelled mid-file before the script prints its verdict');
});
