'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9465: the nightly Windows run of the files the Windows job does not select, and the card it writes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');

const rest = require('./tools/windows-rest.js');
const card = require('./tools/windows-rest-card.js');
const wt = require('./tools/windows-tests.js');

test('#9465: the files are exactly the ones the Windows job does not select, and the two together are every test file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9465-'));
  fs.mkdirSync(path.join(root, 'engine'));
  fs.mkdirSync(path.join(root, 'tools'));
  for (const [f, text] of [['a.test.js', 'x'], ['engine/b.test.js', 'x'], ['engine/c.win32-1.test.js', 'x'], ['engine/notatest.js', 'x'], ['d.test.js', "skipOnWin32('r')"]]) fs.writeFileSync(path.join(root, f), text);
  // Two plain files are unselected; the win32 name and the skipOnWin32 text are the Windows job's.
  assert.deepEqual(rest.restFiles(root), ['a.test.js', 'engine/b.test.js']);

  const here = rest.restFiles(__dirname);
  const selected = new Set(wt.selectTree(__dirname).map((f) => f.split('\\').join('/')));
  assert.ok(here.length > 500, `only ${here.length}`);
  assert.deepEqual(here.filter((f) => selected.has(f)), []);
  const every = [...fs.readdirSync(__dirname), ...fs.readdirSync(path.join(__dirname, 'engine')).map((f) => 'engine/' + f)].filter((f) => f.endsWith('.test.js'));
  assert.deepEqual(every.filter((f) => !selected.has(f) && !here.includes(f) && !wt.HOST_BRANCH_EXCLUDED[f]), []);
});

test('#9465: a run is green only with exit 0 and node\'s test summary; a kill is named', () => {
  const ok = { status: 0, stdout: 'ℹ tests 3\r\nℹ pass 3\r\n', stderr: '' };
  assert.deepEqual(rest.read(ok, 'a.test.js'), { ok: true, allSkip: false });
  assert.equal(rest.read({ ...ok, stdout: 'ℹ tests 2\nℹ skipped 2\n' }, 'a.test.js').allSkip, true);
  assert.equal(rest.read({ ...ok, stdout: 'ℹ tests 0\n' }, 'a.test.js').ok, false);
  assert.equal(rest.read({ ...ok, stdout: 'hello' }, 'a.test.js').why, 'no test summary');
  assert.equal(rest.read({ ...ok, status: 1 }, 'a.test.js').why, 'exit 1');
  assert.equal(rest.read({ status: null, error: { code: 'ETIMEDOUT' }, stdout: '', stderr: '' }, 'a.test.js').why, 'ETIMEDOUT');
});

test('#9465: red twice is red, red once is flaky, and a red file is tried again only after the rest', () => {
  const order = [];
  const { red, flaky, ran } = rest.runAll(['a', 'b', 'c'], (f, attempt) => {
    order.push(f + attempt);
    if (f === 'a') return { ok: false, why: 'exit 1', failing: ['t'] };
    return { ok: !(f === 'b' && attempt === 1), why: 'exit 1' };
  });
  assert.deepEqual(order, ['a1', 'b1', 'c1', 'a2', 'b2']);
  assert.deepEqual(red, [{ file: 'a', why: 'exit 1', failing: ['t'] }]);
  assert.deepEqual(flaky, ['b']);
  assert.equal(ran, 3);
});

test('#9465: over the budget nothing more starts: the rest are red as not run, and a red is not tried again', () => {
  let started = 0;
  const out = rest.runAll(['a', 'b', 'c'], () => { started += 1; return { ok: false, why: 'exit 1' }; }, () => started >= 2);
  assert.equal(started, 2);
  assert.equal(out.ran, 2);
  assert.deepEqual(out.red.map((r) => [r.file, r.why]), [['c', 'not run'], ['a', 'exit 1, not tried again'], ['b', 'exit 1, not tried again']]);
});

test('#9465: each file runs with the suite\'s own isolation from live services', () => {
  const sh = fs.readFileSync(path.join(__dirname, 'tools', 'run-tests.sh'), 'utf8');
  for (const [k, v] of Object.entries(rest.ISOLATION)) assert.ok(sh.includes(`export ${k}=${v}`), `${k}=${v} is not what run-tests.sh sets`);
  const dead = [...sh.matchAll(/^export ([A-Z_]+)=http:\/\/127\.0\.0\.1:9\//gm)].map((m) => m[1]);
  assert.ok(dead.length >= 5, 'CONTROL: the dead addresses were found');
  assert.deepEqual(dead.filter((k) => !(k in rest.ISOLATION)), [], 'a dead address run-tests.sh sets is missing here');
  const guards = [...sh.matchAll(/--require "\$REPO\/test-support\/([\w-]+\.js)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(guards)].sort(), [...rest.GUARDS].sort());
});

test('#9465: off Windows it refuses, and it takes no arguments', { skip: skipOnWin32('on Windows it does not refuse, it would run the whole list') }, () => {
  for (const args of [[], ['--help']]) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-rest.js'), ...args], { encoding: 'utf8', env: { ...process.env, WINDOWS_TESTS_HERE: '' }, timeout: 30000 });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /^windows-rest: nothing was run/);
    assert.doesNotMatch(r.stdout, /windows-tests\.js/);
  }
});

const shardOf = (k, n, red = [], flaky = []) => ({ shard: k, shards: n, ran: 10, red, flaky });
const A = { file: 'engine/a.test.js', why: 'exit 1', failing: ['one `tick`'] };

test('#9465: a missing, unreadable or empty shard is red, never green', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9465-r-'));
  fs.mkdirSync(path.join(dir, 'windows-rest-1'));
  fs.writeFileSync(path.join(dir, 'windows-rest-1', 'windows-rest-1.json'), JSON.stringify(shardOf(1, 3)));
  fs.writeFileSync(path.join(dir, 'windows-rest-2.json'), '{ cut');
  fs.writeFileSync(path.join(dir, 'windows-rest-3.json'), JSON.stringify({ ...shardOf(3, 3), ran: 0 }));
  const v = card.verdict(card.readResults(dir), 3);
  assert.deepEqual(v.red, ['shard 2 of 3', 'shard 3 of 3']);
  assert.equal(v.ran, 10);
  assert.deepEqual(card.verdict(card.readResults(path.join(dir, 'absent')), 1).red, ['shard 1 of 1']);
  assert.deepEqual(card.verdict([{ ...shardOf(1, 1, [A]), ran: 0 }], 1).red, [A.file], 'a shard that reached nothing still names what it did not run');
  assert.deepEqual(card.verdict([{ ...shardOf(1, 1), red: [null] }], 1).red, ['shard 1 of 1'], 'a cut entry');
  assert.deepEqual(card.verdict([shardOf(1, 2), shardOf(2, 2)], 2).red, [], 'CONTROL: all in and none red is green');
  for (const jobs of ['failure', 'cancelled', 'skipped']) assert.deepEqual(card.verdict([shardOf(1, 1)], 1, jobs).red, ['the shard jobs'], jobs);
});

const BOT = 'github-actions[bot]';
/* A fake gh: `open` is the open cards as [number, author], `texts` the body and comments of the first. */
function fakeGh(open, texts = []) {
  const calls = [];
  const gh = (args, input) => {
    calls.push({ args, input });
    if (args[0] !== 'api') return '';
    const p = args.find((a) => a.startsWith('repos/'));
    const rows = /issues\?/.test(p) ? open.map(([n, who, title]) => [who, [n, title || 'x']])
      : (/comments/.test(p) ? texts.slice(1) : texts.slice(0, 1)).map((t) => (Array.isArray(t) ? t : [BOT, t]));
    return rows.map((r) => JSON.stringify(r)).join('\n');
  };
  return { gh, calls, writes: () => calls.filter((c) => c.args[0] !== 'api') };
}
const CTX = { repo: 'o/r', ref: 'main', sha: 'abc', url: 'https://run' };
const redV = card.verdict([shardOf(1, 1, [A], ['b.test.js'])], 1);
const greenV = card.verdict([shardOf(1, 1)], 1);

test('#9465: red with no card files one, with the files on a line the next night can read', () => {
  const f = fakeGh([]);
  assert.equal(card.report(redV, f.gh, CTX).did, 'filed');
  const made = f.writes().find((c) => c.args[1] === 'create' && c.args[0] === 'issue');
  assert.ok(made.args.includes(card.LABEL));
  assert.deepEqual(card.lastRed([made.input]), ['engine/a.test.js']);
  assert.match(made.input, /https:\/\/run/);
  assert.match(made.input, /second try: b\.test\.js/);
  assert.match(made.input, /`one 'tick'`/, 'a backtick in a test name does not break the line');
});

test('#9465: red with a card comments on it and names what is new', () => {
  const same = fakeGh([['7', 'github-actions[bot]']], ['x\n' + card.MARK + 'engine/a.test.js | z.test.js']);
  assert.deepEqual(card.report(redV, same.gh, CTX), { did: 'commented', cards: ['7'] });
  assert.match(same.writes()[0].input, /NEW since the last red report: none/);
  const unchanged = fakeGh([['7', BOT]], [card.MARK + A.file]);
  card.report(redV, unchanged.gh, CTX);
  assert.match(unchanged.writes()[0].input, /The same files as the last report/);
  assert.doesNotMatch(unchanged.writes()[0].input, /one 'tick'/);
  assert.match(same.writes()[0].input, /one 'tick'/, 'CONTROL: a changed set lists its details');
  const fresh = fakeGh([['7', 'github-actions[bot]']], [card.MARK + 'engine/a.test.js', card.MARK + 'z.test.js']);
  card.report(redV, fresh.gh, CTX);
  assert.match(fresh.writes()[0].input, /NEW since the last red report: engine\/a\.test\.js/, 'the LATEST report decides');
  const planted = fakeGh([['7', BOT]], [card.MARK + 'z.test.js', ['github-actions-fan', card.MARK + 'engine/a.test.js']]);
  card.report(redV, planted.gh, CTX);
  assert.match(planted.writes()[0].input, /NEW since the last red report: engine\/a\.test\.js/, 'only the job\'s own reports are read');
});

test('#9465: green closes the job\'s own card, and leaves one a person opened', () => {
  const f = fakeGh([['7', 'github-actions[bot]'], ['8', 'someone']]);
  assert.deepEqual(card.report(greenV, f.gh, CTX), { did: 'closed', cards: ['7'] });
  assert.deepEqual(f.writes().filter((c) => c.args[1] === 'close').map((c) => c.args[2]), ['7']);
  assert.deepEqual(f.writes().map((c) => c.args[1]), ['close', 'comment'], 'closed before it says closed');
  const rerun = fakeGh([['7', BOT]]);
  assert.equal(card.report(greenV, rerun.gh, { ...CTX, attempt: 2 }).did, 'noted');
  assert.equal(rerun.writes().some((c) => c.args[1] === 'close'), false, 'a re-run never closes');
  const none = fakeGh([]);
  assert.equal(card.report(greenV, none.gh, CTX).did, 'nothing');
  assert.equal(none.writes().length, 0);
});

test('#9465: a branch other than main has its own card and never touches main\'s', () => {
  const f = fakeGh([]);
  card.report(redV, f.gh, { ...CTX, ref: 'trial' });
  assert.ok(f.calls[0].args.some((a) => a.includes(`labels=${card.LABEL}-trial&`)));
  const made = f.writes().find((c) => c.args[0] === 'issue');
  assert.ok(made.args.includes(card.LABEL + '-trial') && !made.args.includes(card.LABEL));
  assert.match(made.input, /not green on trial at abc/);
  const title = made.args[made.args.indexOf('--title') + 1];
  const both = fakeGh([['8', BOT, title.replace('trial)', 'other)')], ['9', BOT, title]]);
  assert.deepEqual(card.report(greenV, both.gh, { ...CTX, ref: 'trial' }), { did: 'closed', cards: ['9'] }, 'another branch\'s trial card is left alone');
});

test('#9465: a night where everything is red still fits in a GitHub body, and the next night can read it', () => {
  const many = Array.from({ length: 1600 }, (_, i) => ({ file: `engine/${'x'.repeat(60)}-${i}.test.js`, why: 'exit 1', failing: ['n'.repeat(400), 'm'.repeat(400)] }));
  const v = card.verdict([shardOf(1, 1, many, many.map((m) => m.file))], 1);
  for (const previous of [undefined, []]) {
    const text = card.body(v, { ...CTX, previous });
    assert.ok(text.length < 60000, `${text.length}`);
    assert.equal(card.lastRed([text]).length, 200);
  }
});

test('#9465: a re-run says so, and the card job refuses to run without the shard jobs\' result', () => {
  assert.match(card.body(redV, { ...CTX, attempt: 2 }), /a re-run, attempt 2/);
  assert.doesNotMatch(card.body(redV, CTX), /re-run/);
  const env = { ...process.env, WINDOWS_REST_SHARDS: '1', WINDOWS_REST_DIR: os.tmpdir() };
  delete env.WINDOWS_REST_JOBS;
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-rest-card.js')], { encoding: 'utf8', env, timeout: 30000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
});

test('#9465: a read is retried, and a comment or a new card is not', () => {
  const tries = {};
  const gh = card.retrying((args) => { const k = args.slice(0, 2).join(' '); tries[k] = (tries[k] || 0) + 1; throw new Error('x'); }, () => {});
  for (const a of [['api', 'p'], ['label', 'create'], ['issue', 'close'], ['issue', 'comment'], ['issue', 'create']]) assert.throws(() => gh(a));
  assert.deepEqual(tries, { 'api p': 3, 'label create': 3, 'issue close': 3, 'issue comment': 1, 'issue create': 1 });
});

test('#9465: the workflow runs as many shards as it tells the runner and the card about', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'windows-rest.yml'), 'utf8');
  const list = y.match(/shard: \[([\d, ]+)\]/)[1].split(',').map(Number);
  const n = Number(y.match(/WINDOWS_TESTS_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)/)[1]);
  assert.deepEqual(list, Array.from({ length: n }, (_, i) => i + 1));
  assert.equal(Number(y.match(/WINDOWS_REST_SHARDS: '(\d+)'/)[1]), n);
  // What keeps a red night from being silent.
  for (const line of ['fail-fast: false', "if: always() && (github.event_name == 'schedule' || inputs.report)", 'WINDOWS_REST_JOBS: ${{ needs.rest.result }}', 'continue-on-error: true']) assert.ok(y.includes(line), line);
  assert.match(y, /upload-artifact@v4\r?\n\s+if: always\(\)/);
  assert.doesNotMatch(y, /pull_request:/);
});
