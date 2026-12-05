'use strict';
// kosmos#9929: the board-renders promote gate. The record (tools/lib/board-render-record.js), the judgement the
// browser driver hands it (tools/board-render-check.js judge), the one-command runner (tools/board-render-auto.sh)
// on a FAKE tarball with a FAKE checker, and the gate (tools/board-render-verified.sh). No browser starts here: the
// browser half was run by hand on the real 0.8.46 staging build (pass) and on a copy with a syntax error in the
// page script (fail), recorded on the card.
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const test = require('node:test');
const SKIP_RELEASE_HOST = require('./test-support/skip-on-win32').skipOnWin32('it runs tools/board-render-auto.sh, a Mac release gate, against a Mac bundle; the gate runs on the release Mac, never on Windows');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const record = require('./tools/lib/board-render-record');
const { judge, unmeasured, IGNORED_FAILURES } = require('./tools/board-render-check');

const AUTO = path.join(__dirname, 'tools', 'board-render-auto.sh');
const GATE = path.join(__dirname, 'tools', 'board-render-verified.sh');
const SPEC = path.join(__dirname, 'tools', 'lib', 'board-render-record.js');
const VER = '9.9.9';
const SHA = 'a'.repeat(64);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'render-9929-'));

const passing = () => ({ version: VER, sha256: SHA, board: VER + '@default', at: new Date().toISOString(), browser: 'chromium 1',
  steps: record.STEPS.map((id) => ({ id, result: 'pass' })), result: 'pass' });
const goodObs = () => ({ pageStatus: 200, coverHidden: true, errors: [], badRequests: [], action: { clicked: true, routeStatus: 200, movedOn: true }, control: { coverShown: true } });
const stepOf = (steps, id) => steps.find((s) => s.id === id);

test('the record: a passing record for this pointer validates', () => {
  assert.deepStrictEqual(record.validate(passing(), { version: VER, sha256: SHA }), { ok: true });
});

test('the record: each way a record can fail to describe this build is refused, by name', () => {
  const cases = [
    [(r) => { r.sha256 = 'b'.repeat(64); }, /names sha256/],
    [(r) => { r.version = '9.9.8'; }, /names version/],
    [(r) => { r.board = '9.9.8@default'; }, /made on a board reporting/],
    [(r) => { r.at = 'yesterday'; }, /no time/],
    [(r) => { r.steps.pop(); }, /missing step\(s\): control/],
    [(r) => { r.steps.push({ id: 'fresh', result: 'pass' }); }, /twice/],
    [(r) => { r.steps[0].id = 'paint'; }, /unknown step/],
    [(r) => { r.steps[1].result = 'maybe'; }, /no pass\/fail/],
    [(r) => { r.steps[1].result = 'fail'; }, /says pass but a step failed/],
    [(r) => { r.result = 'ok'; }, /result is/],
  ];
  for (const [mut, why] of cases) {
    const r = passing(); mut(r);
    const v = record.validate(r, { version: VER, sha256: SHA });
    assert.strictEqual(v.ok, false, 'accepted: ' + why);
    assert.match(v.why, why);
  }
});

test('the record lives beside the sign-in record, one file per sha', () => {
  const env = { KOSMOS_PLUS_VERIFY_DIR: '/x/y' };
  assert.strictEqual(record.recordPath(SHA, env), path.join('/x/y', 'board-render-' + SHA + '.json'));
  assert.throws(() => record.recordPath('nope', env), /not a sha256/);
});

function check(dir, version = VER, sha = SHA) {
  return spawnSync(process.execPath, [SPEC, 'check', version, sha], { env: Object.assign({}, process.env, { KOSMOS_PLUS_VERIFY_DIR: dir }), encoding: 'utf8' });
}

test('the check CLI: pass 0, a failed step 1 naming it, no record 2, an unreadable or non-JSON record 1', () => {
  const dir = tmp();
  let r = check(dir);
  assert.strictEqual(r.status, 2, r.stdout); assert.match(r.stdout, /no record for/);
  record.write(passing(), { KOSMOS_PLUS_VERIFY_DIR: dir });
  r = check(dir);
  assert.strictEqual(r.status, 0, r.stdout); assert.match(r.stdout, /its page ran \(chromium 1,/);
  const failed = passing(); failed.steps[1] = { id: 'rendered', result: 'fail', detail: 'the cover stayed' }; failed.result = 'fail';
  record.write(failed, { KOSMOS_PLUS_VERIFY_DIR: dir });
  r = check(dir);
  assert.strictEqual(r.status, 1, r.stdout); assert.match(r.stdout, /did NOT render.*rendered \(the cover stayed\)/);
  fs.writeFileSync(record.recordPath(SHA, { KOSMOS_PLUS_VERIFY_DIR: dir }), '{not json');
  r = check(dir);
  assert.strictEqual(r.status, 1, r.stdout); assert.match(r.stdout, /not JSON - refusing/);
  fs.rmSync(record.recordPath(SHA, { KOSMOS_PLUS_VERIFY_DIR: dir }));
  fs.mkdirSync(record.recordPath(SHA, { KOSMOS_PLUS_VERIFY_DIR: dir }));
  r = check(dir);
  assert.strictEqual(r.status, 1, r.stdout); assert.match(r.stdout, /exists but cannot be read/);
  assert.strictEqual(spawnSync(process.execPath, [SPEC, 'check', VER, 'short'], { encoding: 'utf8' }).status, 2);
});

test('the judgement: everything the driver saw going right passes every step', () => {
  const steps = judge(goodObs());
  assert.deepStrictEqual(steps.map((s) => s.id), record.STEPS);
  assert.ok(steps.every((s) => s.result === 'pass'), JSON.stringify(steps));
});

test('the judgement: each thing going wrong fails its own step, with a reason', () => {
  const cases = [
    [(o) => { o.pageStatus = 500; }, 'fresh', /HTTP 500/],
    [(o) => { o.pageStatus = null; }, 'fresh', /answered nothing/],
    [(o) => { o.coverHidden = false; }, 'rendered', /never hid #boot-cover/],
    [(o) => { o.errors = ["Unexpected token '('"]; }, 'rendered', /page errors: Unexpected token/],
    [(o) => { o.badRequests = ['GET /app.js HTTP 404']; }, 'rendered', /failed same-origin requests: GET \/app.js HTTP 404/],
    [(o) => { o.action = { clicked: false, why: 'no Next' }; }, 'action', /no Next/],
    [(o) => { o.action.routeStatus = 403; }, 'action', /\/api\/accounts and got HTTP 403/],
    [(o) => { o.action.routeStatus = null; }, 'action', /no request after the click/],
    [(o) => { o.action.movedOn = false; }, 'action', /stayed on its first pane/],
    [(o) => { o.action.errors = ['boom']; }, 'action', /page errors after the click: boom/],
    [(o) => { o.action.badRequests = ['GET /api/accounts HTTP 500']; }, 'action', /failed same-origin requests after the click/],
    [(o) => { o.control.coverShown = false; }, 'control', /cannot tell a running page from a static one/],
    [(o) => { o.control = { why: 'the page did not load with JavaScript off' }; }, 'control', /did not load with JavaScript off/],
  ];
  for (const [mut, id, why] of cases) {
    const o = goodObs(); mut(o);
    const steps = judge(o);
    const s = stepOf(steps, id);
    assert.strictEqual(s.result, 'fail', id + ' passed: ' + why);
    assert.match(s.detail, why);
    const others = steps.filter((x) => x.id !== id && !(id === 'fresh' && x.id === 'rendered'));
    assert.ok(others.every((x) => x.result === 'pass'), 'another step failed too: ' + JSON.stringify(steps));
  }
});

test('not measured is not a fail: no answer, a stale checker on a page that ran, or a control that never loaded', () => {
  assert.strictEqual(unmeasured(goodObs()), null);
  let o = goodObs(); o.pageStatus = null; o.errors = ['navigation: timeout'];
  assert.match(unmeasured(o), /never answered \(navigation: timeout\)/);
  o = goodObs(); o.action = { unmeasured: 'the first-run showed no #fr-next' };
  assert.match(unmeasured(o), /showed no #fr-next; this checker may not know/);
  o = goodObs(); o.control = { unmeasured: 'the page did not load with JavaScript off' };
  assert.match(unmeasured(o), /did not load with JavaScript off/);
  // A page that did NOT run is a measured failure even though there was then no Next to click: the #9929 class.
  o = goodObs(); o.coverHidden = false; o.errors = ["Unexpected token '('"]; o.action = { unmeasured: 'the first-run showed no #fr-next' };
  assert.strictEqual(unmeasured(o), null);
  assert.strictEqual(stepOf(judge(o), 'rendered').result, 'fail');
  // A 2xx page whose requests failed is measured too.
  o = goodObs(); o.badRequests = ['GET /app.js HTTP 404']; o.action = { unmeasured: 'the first-run showed no #fr-next' };
  assert.strictEqual(unmeasured(o), null);
});

test('an abandoned request is not a failure; a refused connection is', () => {
  assert.ok(IGNORED_FAILURES.test('net::ERR_ABORTED'));
  assert.ok(!IGNORED_FAILURES.test('net::ERR_CONNECTION_REFUSED'));
  assert.ok(!IGNORED_FAILURES.test('net::ERR_FILE_NOT_FOUND'));
});

/* ---- the runner, on a fake tarball, with a fake checker ---- */
const FAKE_SERVER = `
const http = require('node:http');
http.createServer((req, res) => { res.writeHead(200, { 'x-kosmos-board': process.env.FAKE_ID || '${VER}@default', 'content-type': 'text/html' }); res.end('<div id="boot-cover"></div>'); })
  .listen(Number(process.env.PORT), '127.0.0.1');
`;
function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}
function portAnswers(port) {
  return new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(true); }); c.on('error', () => resolve(false)); });
}
function world(opts = {}) {
  const dir = tmp();
  const src = path.join(dir, 'src');
  fs.mkdirSync(path.join(src, 'app'), { recursive: true }); fs.mkdirSync(path.join(src, 'runtime', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(src, 'app', 'server.js'), FAKE_SERVER);
  fs.writeFileSync(path.join(src, 'runtime', 'bin', 'node'), '#!/bin/sh\nexec "' + process.execPath + '" "$@"\n', { mode: 0o755 });
  const tgz = path.join(dir, 'k.tgz');
  assert.strictEqual(spawnSync('tar', ['-czf', tgz, '-C', src, 'app', 'runtime']).status, 0);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(tgz)).digest('hex');
  const pointer = path.join(dir, 'latest-staging.json');
  fs.writeFileSync(pointer, JSON.stringify({ version: VER, sha256: opts.pointerSha || sha, artifact: 'k.tgz' }));
  const calls = path.join(dir, 'checker.calls');
  const checker = path.join(dir, 'checker.js');
  /* Records what it was handed and whether the board answered it, then exits as told. */
  fs.writeFileSync(checker, `
const fs = require('node:fs'); const http = require('node:http');
const a = process.argv.slice(2); const url = a[a.indexOf('--url') + 1];
http.get(url, (r) => { fs.writeFileSync(${JSON.stringify(calls)}, JSON.stringify({ argv: a, status: r.statusCode })); r.resume(); process.exit(Number(process.env.FAKE_CHECK_RC || 0)); })
  .on('error', (e) => { fs.writeFileSync(${JSON.stringify(calls)}, JSON.stringify({ argv: a, error: e.message })); process.exit(2); });
`);
  const scratch = path.join(dir, 'tmp'); fs.mkdirSync(scratch);
  const env = Object.assign({}, process.env, { TMPDIR: scratch + '/', KOSMOS_RENDER_CHECK_JS: checker, KOSMOS_RENDER_BOARD_UP_S: '20',
    KOSMOS_PLUS_VERIFY_DIR: path.join(dir, 'records') });
  return { dir, pointer, tgz, sha, calls, scratch, env };
}
function run(w, args, extra = {}) {
  return new Promise((resolve) => {
    const c = spawn('bash', [AUTO, ...args], { env: Object.assign({}, w.env, extra) });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => resolve({ code, out }));
  });
}
const leftovers = (w) => fs.readdirSync(w.scratch).filter((n) => n.startsWith('krendergate.'));

test('the runner boots the pointer\'s own tarball, hands the checker that board, and tears it all down', { skip: SKIP_RELEASE_HOST }, async () => {
  const w = world();
  const port = await freePort();
  const r = await run(w, ['--pointer', w.pointer, '--tarball', w.tgz, '--port', String(port)]);
  assert.strictEqual(r.code, 0, r.out);
  const got = JSON.parse(fs.readFileSync(w.calls, 'utf8'));
  assert.strictEqual(got.status, 200, 'the checker could not reach the board: ' + JSON.stringify(got));
  assert.deepStrictEqual(got.argv, ['--url', 'http://127.0.0.1:' + port + '/', '--pointer', w.pointer, '--board', VER + '@default']);
  assert.match(r.out, /throwaway board up on :\d+ as 9\.9\.9@default/);
  assert.strictEqual(await portAnswers(port), false, 'the board outlived the run');
  assert.deepStrictEqual(leftovers(w), [], 'the work folder was left behind');
});

test('the runner returns the checker\'s verdict: a fail is 1, and the board is still torn down', { skip: SKIP_RELEASE_HOST }, async () => {
  const w = world();
  const port = await freePort();
  const r = await run(w, ['--pointer', w.pointer, '--tarball', w.tgz, '--port', String(port)], { FAKE_CHECK_RC: '1' });
  assert.strictEqual(r.code, 1, r.out);
  assert.strictEqual(await portAnswers(port), false);
  assert.deepStrictEqual(leftovers(w), []);
});

test('a tarball that is not the pointer\'s is refused before anything boots, and the checker never runs', { skip: SKIP_RELEASE_HOST }, async () => {
  const w = world({ pointerSha: 'c'.repeat(64) });
  const port = await freePort();
  const r = await run(w, ['--pointer', w.pointer, '--tarball', w.tgz, '--port', String(port)]);
  assert.strictEqual(r.code, 2, r.out);
  assert.match(r.out, /not the pointer's .*nothing was booted/);
  assert.strictEqual(fs.existsSync(w.calls), false, 'the checker ran');
  assert.deepStrictEqual(leftovers(w), []);
});

test('a port something else answers is refused before anything boots', { skip: SKIP_RELEASE_HOST }, async () => {
  const w = world();
  const s = net.createServer(); await new Promise((res) => s.listen(0, '127.0.0.1', res));
  try {
    const r = await run(w, ['--pointer', w.pointer, '--tarball', w.tgz, '--port', String(s.address().port)]);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /already answers on port/);
    assert.strictEqual(fs.existsSync(w.calls), false);
  } finally { s.close(); }
});

/* ---- the gate script ---- */
test('the gate reads the record for the pointer it is handed: 0, 1, 2, and 2 for a pointer it cannot read', { skip: SKIP_RELEASE_HOST }, () => {
  const dir = tmp();
  const ptr = path.join(dir, 'latest-staging.json');
  fs.writeFileSync(ptr, JSON.stringify({ version: VER, sha256: SHA, artifact: 'k.tgz' }));
  const env = Object.assign({}, process.env, { KOSMOS_PLUS_VERIFY_DIR: path.join(dir, 'records') });
  const gate = (p) => spawnSync('bash', [GATE, p], { env, encoding: 'utf8' });
  assert.strictEqual(gate(ptr).status, 2);
  record.write(passing(), { KOSMOS_PLUS_VERIFY_DIR: path.join(dir, 'records') });
  assert.strictEqual(gate(ptr).status, 0);
  const f = passing(); f.steps[3] = { id: 'control', result: 'fail' }; f.result = 'fail';
  record.write(f, { KOSMOS_PLUS_VERIFY_DIR: path.join(dir, 'records') });
  assert.strictEqual(gate(ptr).status, 1);
  assert.strictEqual(gate(path.join(dir, 'nope.json')).status, 2);
  fs.writeFileSync(ptr, JSON.stringify({ version: VER, sha256: 'xyz' }));
  const r = gate(ptr);
  assert.strictEqual(r.status, 2); assert.match(r.stdout, /names no sha256/);
});
