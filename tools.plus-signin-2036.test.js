'use strict';
// kosmos#2036 / #1591: the first Kosmos+ sign-in record, its gate, and the agent-run procedure,
// driven against a fake board. Temp dirs only; nothing reaches a real board or coordinator.
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const test = require('node:test');
const NO_POSIX_MODES = require('./test-support/skip-on-win32').skipOnWin32('the enrol arm leaves out one assertion on Windows, that tools/plus-signin-fresh.js keeps the seed secret at mode 600 (fs.statSync mode bits), because Windows does not keep POSIX file modes; the rest of that arm runs there, as do this file\'s other arms');   // kosmos#8378
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync, spawn } = require('node:child_process');

const record = require('./tools/lib/plus-signin-record');
const { totp, CLEANUP_FLOOR_MS, throwawayName } = require('./tools/plus-signin-fresh');

const SHA = 'a'.repeat(64);
const VER = '9.9.9';
const BOARD = VER + '@default';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'plus-2036-'));
const passSteps = () => record.STEPS.map((id) => ({ id, result: 'pass' }));
const good = () => ({ version: VER, sha256: SHA, board: BOARD, at: new Date().toISOString(), seed: 's@x', placement: 'INBOX', steps: passSteps(), result: 'pass' });

test('#2036: a record validates only when it names this build, the board that ran it, and every step', () => {
  assert.deepStrictEqual(record.validate(good(), { version: VER, sha256: SHA }), { ok: true });
  assert.strictEqual(record.boardVersion('0.6.97+abcdef123456@world'), '0.6.97', 'a Windows identity');
  const cases = {
    'another sha': Object.assign(good(), { sha256: 'b'.repeat(64) }),
    'another version': Object.assign(good(), { version: '9.9.8' }),
    'made on another build\'s board': Object.assign(good(), { board: '9.9.8@default' }),
    'no board': Object.assign(good(), { board: undefined }),
    'no time': Object.assign(good(), { at: 'never' }),
    'no placement': Object.assign(good(), { placement: 'maybe' }),
    'a missing step': Object.assign(good(), { steps: passSteps().slice(1) }),
    'a step twice': Object.assign(good(), { steps: passSteps().concat([{ id: 'fresh', result: 'pass' }]) }),
    'an unknown step': Object.assign(good(), { steps: passSteps().concat([{ id: 'vibes', result: 'pass' }]) }),
    'pass over a failed step': Object.assign(good(), { steps: passSteps().map((s) => (s.id === 'up' ? { id: 'up', result: 'fail' } : s)) }),
    'a result neither pass nor fail': Object.assign(good(), { result: 'ok' }),
  };
  for (const [why, rec] of Object.entries(cases)) {
    assert.strictEqual(record.validate(rec, { version: VER, sha256: SHA }).ok, false, why + ' validated');
  }
});

function runGate(dir, pointer) {
  return spawnSync('bash', [path.join(__dirname, 'tools', 'plus-signin-verified.sh'), pointer],
    { encoding: 'utf8', env: Object.assign({}, process.env, { KOSMOS_PLUS_VERIFY_DIR: dir }) });
}
function pointerFile(dir) {
  const p = path.join(dir, 'latest-staging.json');
  fs.writeFileSync(p, JSON.stringify({ version: VER, sha256: SHA }));
  return p;
}

test('#2036: the gate answers 2 with no record, 0 on a pass, 1 on a fail or an ambiguous record', () => {
  const dir = tmp();
  const ptr = pointerFile(dir);
  let r = runGate(dir, ptr);
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /no record/);
  record.write(good(), { KOSMOS_PLUS_VERIFY_DIR: dir });
  r = runGate(dir, ptr);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASSED on 9\.9\.9 \(code email in INBOX/);
  const failed = good(); failed.result = 'fail'; failed.steps = passSteps().map((s) => (s.id === 'register' ? { id: 'register', result: 'fail', detail: 'boom' } : s));
  record.write(failed, { KOSMOS_PLUS_VERIFY_DIR: dir });
  r = runGate(dir, ptr);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /FAILED on 9\.9\.9: register \(boom\)/);
  fs.writeFileSync(record.recordPath(SHA, { KOSMOS_PLUS_VERIFY_DIR: dir }), JSON.stringify(Object.assign(good(), { version: '1.0.0' })));
  r = runGate(dir, ptr);
  assert.strictEqual(r.status, 1, 'an ambiguous record did not refuse');
  assert.match(r.stdout, /ambiguous record/);
  fs.rmSync(record.recordPath(SHA, { KOSMOS_PLUS_VERIFY_DIR: dir }));
  record.write(Object.assign(good(), { sha256: 'c'.repeat(64) }), { KOSMOS_PLUS_VERIFY_DIR: dir });
  assert.strictEqual(runGate(dir, ptr).status, 2, 'another build\'s record passed this one');
});

test('#2036: the TOTP matches RFC 6238\'s SHA-1 test vectors', () => {
  assert.strictEqual(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59 * 1000), '287082');
  assert.strictEqual(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1111111109 * 1000), '081804');
});

/* #3986: the budget for a test whose board HANGS one call. Long enough that the runner's other
   calls (its identity check, /api/remote) do not time out under ordinary load (a margin, not a
   guarantee: a 2.5s identity check still fails, loudly, naming the call). At 300ms they did,
   and the runner exited as setup BEFORE reaching the hanging call, with the same code the test
   expects, so only a later assertion noticed. Each such test also asserts the hanging call was
   reached. */
const HANG_MS = 2000;
/* A late answer to the cleanup cancel: after HANG_MS, inside the runner's floor (CLEANUP_FLOOR_MS,
   read from the tool, not copied). Midway between them, so either can move a little and the
   assertion where it is used says when they no longer leave room. */
const LATE_CANCEL_MS = Math.round((HANG_MS + CLEANUP_FLOOR_MS) / 2);
/* The least room either side of LATE_CANCEL_MS that still separates "waited" from "gave up" on a
   loaded machine. */
const LATE_ROOM_MS = 500;
assert.ok(HANG_MS + LATE_ROOM_MS < LATE_CANCEL_MS && LATE_CANCEL_MS + LATE_ROOM_MS < CLEANUP_FLOOR_MS, 'the late answer must land after HANG_MS and inside the floor, with room');
/* A cancel that never answers: longer than any budget the runner could legitimately wait. */
const NEVER_MS = 10 * 60 * 1000;
/* Slack on top of the floor, from the cancel reaching the board to the runner's exit: its
   setup message and process exit, on a loaded machine. */
const BOUND_SLACK_MS = 3000;

/** A fake board: the routes the procedure uses, with switchable behaviour. */
function fakeBoard(opts = {}) {
  const calls = [];
  const state = { enrolled: !!opts.enrolled, on: false, up: false };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null, at: Date.now() });
      const send = (code, j) => { res.writeHead(code, { 'content-type': 'application/json', 'x-kosmos-board': opts.identity || BOARD }); res.end(JSON.stringify(j)); };
      if (req.url === '/') return send(200, {});
      /* kosmos#9018: opts.unenforced is a fully sandboxed board, which checks no token (engine/boardauth.js). */
      if (!opts.unenforced && req.headers['x-kosmos-board-token'] !== 'tok') return send(401, { error: 'no token' });
      if (req.url === '/api/remote') return send(200, { enrolled: state.enrolled, on: state.on, status: { state: state.up ? 'up' : 'off' } });
      if (req.url === '/api/remote/signin-start' && opts.startHangs) return;   // never answers
      if (req.url === '/api/remote/signin-start') return opts.startFails ? send(400, { error: 'coordinator down' }) : send(200, { ok: true, stage: 'code_sent' });
      if (req.url === '/api/remote/signin-cancel' && opts.cancelAnswersAfter) {
        /* #3986: a slow board answers the cleanup late. `answered` says the runner waited for it
           rather than abandoning it on its own clock. */
        const call = calls[calls.length - 1];
        let gone = false;
        res.on('close', () => { if (!res.writableFinished) gone = true; });
        /* unref: a late answer still pending when the test ends must not keep the process alive. */
        setTimeout(() => { if (!gone) { send(200, { ok: true }); call.answered = true; } }, opts.cancelAnswersAfter).unref();
        return undefined;
      }
      if (req.url === '/api/remote/signin-cancel') return send(200, { ok: true });
      if (req.url === '/api/remote/signin-verify') {
        if (opts.verifyHangs) return;   // never answers: the runner's own timeout must end it
        return send(200, { ok: true, stage: opts.stage || 'second', account_address: opts.verifyAddress, second_kind: opts.secondKind });
      }
      if (req.url === '/api/remote/signin-second') return send(200, { ok: true, stage: 'session', account_address: opts.secondAddress });
      if (req.url === '/api/remote/signin-enrol') return send(200, { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', otpauth: 'otpauth://x' });
      if (req.url === '/api/remote/signin-confirm-enrol') return send(200, { ok: true, stage: 'session' });
      if (req.url === '/api/remote/signin-register') {
        if (opts.registerFails) { state.enrolled = true; return send(400, { error: 'register broke half way' }); }   // the files were written
        if (opts.registerCertLimited) return send(400, { error: 'Error: Kosmos+ refused this computer: This address has had too many certificates issued for it recently, so the certificate authority is refusing another one for now. (HTTP 429 on /v1/mac/cert)' });
        if (opts.registerRefusedClean) return send(400, { error: 'finish the code steps first' });   // nothing written
        /* kosmos-relay#988 review 1: the coordinator's words for a name still registered on this account, as the board relays them. */
        if (opts.registerNameHeld) return send(400, { error: 'Error: Kosmos+ refused this computer: The name ' + calls[calls.length - 1].body.name + ' is already in use by a ' + (opts.registerNameHeld === 'Mac' ? 'Mac' : 'computer') + ' on this account, at ' + calls[calls.length - 1].body.name + '.kosmosplus.com. If that is this computer, it is already set up. (HTTP 409 on /v1/signin/register)' });
        if (opts.registerHangs) { state.enrolled = true; return; }   // it finishes on the board, but never answers
        state.enrolled = true; state.on = opts.switchOn !== false; state.up = state.on;
        return send(200, { ok: true, name: 'x' });
      }
      if (req.url === '/api/remote/forget') {
        /* kosmos#6389: Kosmos+ did not answer, so a plain Remove keeps the identity on the board. */
        if (opts.forgetKept && !(calls[calls.length - 1].body && calls[calls.length - 1].body.anyway === true)) {
          return send(200, { ok: false, kept: true, retired: false, because: 'this computer is not removed yet, because your Kosmos+ account could not be reached or did not answer (x)' });
        }
        if (opts.forgetKept) {   // anyway, and Kosmos+ still does not answer: removed from the board only
          state.enrolled = false; state.on = false; state.up = false;
          return send(200, { ok: true, retired: false, because: 'this computer is forgotten here, but your Kosmos+ account could not be updated (x); its address may still show on your account page until you remove it there' });
        }
        const had = state.enrolled;
        state.enrolled = false; state.on = false; state.up = false;
        return send(200, had ? { ok: true, retired: true } : { ok: true, retired: false, because: 'this computer was not set up for Plus, so there was nothing to retire' });
      }
      send(404, {});
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, calls, state, port: server.address().port })));
}
function runner(args, env) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(__dirname, 'tools', 'plus-signin-fresh.js'), ...args], { env: Object.assign({}, process.env, env) });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => resolve({ code, out }));
  });
}
function env(dir) {
  const root = path.join(dir, 'root'); fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'board.token'), 'tok');
  return { KOSMOS_SEED_EMAIL: 'seed+kosmos@example.com', KOSMOS_STORE_ROOT: root, KOSMOS_PLUS_VERIFY_DIR: path.join(dir, 'records'), KOSMOS_SEED_TOTP: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', HOME: dir, USERPROFILE: dir, KOSMOS_PLUS_UP_MS: '300', KOSMOS_PLUS_UP_POLL_MS: '50' };
}
async function both(b, e, ptr, finishArgs) {
  const s = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
  if (s.code !== 0) return s;
  return runner(['finish', '--pointer', ptr, '--port', String(b.port), ...finishArgs], e);
}
const rec = (e) => JSON.parse(fs.readFileSync(record.recordPath(SHA, e), 'utf8'));
const step = (r, id) => r.steps.find((s) => s.id === id);

test('#2036: a first sign-in on the staged board records a pass: enrolled, switched on, up, and the throwaway Mac retired', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard();
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'spam']);
    assert.strictEqual(r.code, 0, r.out);
    const got = rec(e);
    assert.strictEqual(got.result, 'pass');
    assert.strictEqual(got.placement, 'SPAM', 'the inbox placement was not recorded');
    assert.strictEqual(got.board, BOARD);
    assert.strictEqual(got.board_kind, 'installed', 'kosmos#9018: the default kind was not recorded');
    assert.deepStrictEqual(record.validate(got, { version: VER, sha256: SHA }), { ok: true });
    assert.deepStrictEqual(b.calls.find((c) => c.url === '/api/remote/signin-start').body, { email: 'seed+kosmos@example.com' });
    assert.strictEqual(b.calls.find((c) => c.url === '/api/remote/signin-register').body.name, 'kseed-0177ae', 'kosmos-relay#988: a seed with no address registers under its own name, the same on every build');
    assert.strictEqual(b.state.enrolled, false, 'the board was left enrolled');
  } finally { b.server.close(); }
});

test('#2036: a register that leaves the switch off (the #3827 class) fails the run, and the Mac is still retired', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ switchOn: false });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    const got = rec(e);
    assert.strictEqual(step(got, 'enrolled').result, 'pass', 'fixture: the identity was written');
    assert.strictEqual(step(got, 'up').result, 'fail', 'enrolled with the switch off passed');
    assert.match(step(got, 'up').detail, /switch was OFF/);
    assert.strictEqual(step(got, 'forget').result, 'pass');
  } finally { b.server.close(); }
});

test('#6389: a kept forget is followed by forget anyway, so the board is not left registered, and the step still fails', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ forgetKept: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    const forgets = b.calls.filter((c) => c.url === '/api/remote/forget');
    assert.strictEqual(forgets.length, 2, 'a kept forget was not followed up');
    assert.deepStrictEqual(forgets[1].body, { anyway: true }, 'the follow-up was not forget anyway');
    assert.notDeepStrictEqual(forgets[0].body, { anyway: true }, 'the first forget was already anyway');
    assert.strictEqual(b.state.enrolled, false, 'the board was left registered');
    const s = step(rec(e), 'forget');
    assert.strictEqual(s.result, 'fail', 'a retire that never reached Kosmos+ passed');
    assert.match(s.detail, /removed from the board only: check the seed account/);
  } finally { b.server.close(); }
});

test('#2036: a board that is not the staged build is refused, and nothing is recorded', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ identity: '9.9.8@default' });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.strictEqual(r.code, 2);
    assert.match(r.out, /not the staged build 9\.9\.9/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'), 'a code was sent from the wrong build');
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('#2036: a board that already holds a Kosmos+ identity is refused, and an earlier FAIL for this build still stands', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const failed = good(); failed.result = 'fail'; failed.steps = passSteps().map((s) => (s.id === 'up' ? { id: 'up', result: 'fail', detail: 'switch OFF' } : s));
  record.write(failed, e);
  const b = await fakeBoard({ enrolled: true });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.strictEqual(r.code, 2);
    assert.match(r.out, /already holds a Kosmos\+ identity/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'));
    assert.strictEqual(rec(e).result, 'fail', 'a refused attempt deleted the earlier record');
    assert.strictEqual(runGate(e.KOSMOS_PLUS_VERIFY_DIR, ptr).status, 1, 'a second start turned a refusal into a HOLD');
  } finally { b.server.close(); }
});

test('#2036: setup mistakes (no code, no TOTP) record nothing and cancel the half sign-in', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard();
  try {
    let r = await both(b, e, ptr, ['--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /nothing recorded/);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-cancel'), 'the half sign-in was left');
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)), 'a setup mistake was recorded as a build result');
    const e2 = Object.assign({}, e, { KOSMOS_SEED_TOTP: '' });
    r = await both(b, e2, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /KOSMOS_SEED_TOTP is not set/);
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('#2036: a register that fails half way is still followed by forget, so no throwaway Mac is left', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ registerFails: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    const got = rec(e);
    assert.deepStrictEqual(step(got, 'register'), { id: 'register', result: 'fail', detail: 'register broke half way' });
    assert.strictEqual(step(got, 'enrolled').detail, 'not reached');
    assert.ok(b.calls.some((c) => c.url === '/api/remote/forget'), 'a half-registered Mac was left');
    assert.strictEqual(b.state.enrolled, false);
    assert.deepStrictEqual(record.validate(got, { version: VER, sha256: SHA }), { ok: true });
  } finally { b.server.close(); }
});

test('#2036: a seed that owns an address registers to it; a start the coordinator refuses records placement NONE', async () => {
  let dir = tmp(); let e = env(dir); let ptr = pointerFile(dir);
  let b = await fakeBoard({ secondAddress: 'seedhome.kosmosplus.com' });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 0, r.out);
    assert.strictEqual(b.calls.find((c) => c.url === '/api/remote/signin-register').body.name, 'seedhome');
  } finally { b.server.close(); }
  dir = tmp(); e = env(dir); ptr = pointerFile(dir);
  b = await fakeBoard({ startFails: true });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(rec(e).placement, 'NONE', 'a code that was never sent was given a placement');
  } finally { b.server.close(); }
});

test('#2036: the seed\'s first run enrols an authenticator and keeps its secret in a mode-600 file that survives a reboot, never on screen', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ stage: 'enrol_second_factor' });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 0, r.out);
    assert.ok(!r.out.includes('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), 'the authenticator secret was printed');
    const f = (/\/add-secret --migrate (\S+)/.exec(r.out) || [])[1];
    assert.ok(f && f.startsWith(path.join(dir, '.cache', 'claude-handoffs')), 'the secret file is not under ~/.cache/claude-handoffs: ' + f);
    if (!NO_POSIX_MODES) assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);   // kosmos#8378: Windows keeps no POSIX modes
  } finally { b.server.close(); }
});

test('#2036: a sign-in that skips the second step straight to a session is recorded as a fail, never a pass', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ stage: 'session' });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    const got = rec(e);
    assert.deepStrictEqual(step(got, 'second'), { id: 'second', result: 'fail', detail: 'no second step was asked for after the code' });
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-register'), 'it registered without a second step');
  } finally { b.server.close(); }
});

test('#3940: a record that exists but cannot be read refuses (1); among read failures only a MISSING record is 2', () => {
  // exit 2 now lets a promote through (#3940), so an unreadable record, which may be a FAIL, must not.
  const dir = tmp(); const ptr = pointerFile(dir);
  const env0 = { KOSMOS_PLUS_VERIFY_DIR: dir };
  assert.strictEqual(runGate(dir, ptr).status, 2, 'CONTROL: no record at all is "cannot tell"');
  fs.mkdirSync(record.recordPath(SHA, env0));   // a directory where the record file belongs: EISDIR
  const r = runGate(dir, ptr);
  assert.strictEqual(r.status, 1, 'an unreadable record was read as no record: ' + r.stdout);
  assert.match(r.stdout, /exists but cannot be read/);
});

test('#2036: while an attempt is in flight the gate cannot tell (2) over an old pass, but an old FAIL still refuses', () => {
  const dir = tmp(); const ptr = pointerFile(dir);
  const env0 = { KOSMOS_PLUS_VERIFY_DIR: dir };
  record.write(good(), env0);
  fs.writeFileSync(record.recordPath(SHA, env0).replace(/\.json$/, '.progress.json'), '{}');
  let r = runGate(dir, ptr);
  assert.strictEqual(r.status, 2, 'an old pass stood for an attempt in flight: ' + r.stdout);
  assert.match(r.stdout, /in flight/);
  const failed = good(); failed.result = 'fail'; failed.steps = passSteps().map((s) => (s.id === 'up' ? { id: 'up', result: 'fail' } : s));
  record.write(failed, env0);
  r = runGate(dir, ptr);
  assert.strictEqual(r.status, 1, 'an attempt in flight turned a refusal into a "cannot tell"');
});

test('#2036: a board call that times out, or a seed whose second step is a text, is setup: nothing recorded', async () => {
  let dir = tmp(); let e = Object.assign(env(dir), { KOSMOS_PLUS_CALL_MS: String(HANG_MS) }); let ptr = pointerFile(dir);
  let b = await fakeBoard({ verifyHangs: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-verify'), 'the runner stopped before the hanging verify: ' + r.out);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /nothing recorded/);
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)), 'a timeout was recorded as a build failure');
  } finally { b.server.closeAllConnections(); b.server.close(); }
  dir = tmp(); e = env(dir); ptr = pointerFile(dir);
  b = await fakeBoard({ secondKind: 'sms' });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /not an authenticator/);
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('#2036: a register refused before it wrote anything does not claim a throwaway Mac was left', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ registerRefusedClean: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    const got = rec(e);
    assert.strictEqual(step(got, 'register').result, 'fail');
    assert.deepStrictEqual(step(got, 'forget'), { id: 'forget', result: 'pass', detail: 'the register wrote nothing, so there was nothing to retire' });
  } finally { b.server.close(); }
});

test('#2036: a register that times out after finishing on the board is recorded as a fail, and its Mac is forgotten', async () => {
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_PLUS_REGISTER_MS: String(HANG_MS) }); const ptr = pointerFile(dir);
  const b = await fakeBoard({ registerHangs: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-register'), 'the runner stopped before the hanging register: ' + r.out);
    assert.strictEqual(r.code, 1, r.out);
    const got = rec(e);
    assert.strictEqual(step(got, 'register').result, 'fail');
    assert.match(step(got, 'register').detail, /no answer from the board/);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/forget'), 'a register that timed out left its Mac');
    assert.deepStrictEqual(step(got, 'forget'), { id: 'forget', result: 'pass' }, 'forget did not retire a real registration (it failed, or found nothing to retire)');
    assert.strictEqual(b.state.enrolled, false);
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('#2036: a signin-start that times out is setup: the earlier record stands and the half sign-in is cancelled', async () => {
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_PLUS_CALL_MS: String(HANG_MS) }); const ptr = pointerFile(dir);
  record.write(good(), e);
  const b = await fakeBoard({ startHangs: true });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-start'), 'the runner stopped before the hanging start: ' + r.out);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /nothing recorded/);
    assert.strictEqual(rec(e).result, 'pass', 'a slow coordinator replaced the build\'s record with a fail');
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-cancel'), 'the half sign-in was never cancelled: ' + r.out);
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('#3986: the cancel after a step times out (fail()) is not abandoned either', async () => {
  /* The second of the two cancels that follow a timed-out call: verify hangs, fail() cancels. */
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_PLUS_CALL_MS: String(HANG_MS) }); const ptr = pointerFile(dir);
  const b = await fakeBoard({ verifyHangs: true, cancelAnswersAfter: LATE_CANCEL_MS });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-verify'), 'the runner stopped before the hanging verify: ' + r.out);
    const cancel = b.calls.find((c) => c.url === '/api/remote/signin-cancel');
    assert.ok(cancel, 'the half sign-in was never cancelled after the verify timed out: ' + r.out);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /nothing recorded/);
    assert.strictEqual(cancel.answered, true, 'the runner abandoned the cancel before the board answered it');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('#3986: a cleanup cancel that never answers is still bounded (a hung board must not hang the agent)', async () => {
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_PLUS_CALL_MS: String(HANG_MS) }); const ptr = pointerFile(dir);
  record.write(good(), e);
  const b = await fakeBoard({ startHangs: true, cancelAnswersAfter: NEVER_MS });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    const exitedAt = Date.now();
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-start'), 'the runner stopped before the hanging start: ' + r.out);
    const cancel = b.calls.find((c) => c.url === '/api/remote/signin-cancel');
    assert.ok(cancel, 'the half sign-in was never cancelled: ' + r.out);
    assert.strictEqual(r.code, 2, r.out);
    /* Timed from the cancel reaching the board, not from spawn: the earlier calls may legitimately
       take up to HANG_MS each, which is not what this test is about. */
    const waited = exitedAt - cancel.at;
    assert.ok(waited < CLEANUP_FLOOR_MS + BOUND_SLACK_MS, 'the runner waited ' + waited + 'ms after sending a cancel that never answered');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('#3986: the cleanup cancel after a timeout is not abandoned on the same short clock', async () => {
  /* Made deterministic: start times out at HANG_MS, and the board answers the cancel only after
     LATE_CANCEL_MS. On the old shared budget the runner gave up on the cancel; with the cleanup
     floor it waits for the answer. */
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_PLUS_CALL_MS: String(HANG_MS) }); const ptr = pointerFile(dir);
  record.write(good(), e);
  const b = await fakeBoard({ startHangs: true, cancelAnswersAfter: LATE_CANCEL_MS });
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/signin-start'), 'the runner stopped before the hanging start: ' + r.out);
    assert.strictEqual(r.code, 2, r.out);
    const cancel = b.calls.find((c) => c.url === '/api/remote/signin-cancel');
    assert.ok(cancel, 'the half sign-in was never cancelled: ' + r.out);
    assert.strictEqual(cancel.answered, true, 'the runner abandoned the cancel before the board answered it');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('#2036: with no seed address given, start is setup and nothing is sent', async () => {
  const dir = tmp(); const e = Object.assign(env(dir), { KOSMOS_SEED_EMAIL: '' }); const ptr = pointerFile(dir);
  const b = await fakeBoard();
  try {
    const r = await runner(['start', '--pointer', ptr, '--port', String(b.port)], e);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /no seed address/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'));
  } finally { b.server.close(); }
});

/* kosmos#9018: tools/plus-signin-auto.sh drives a FULLY SANDBOXED throwaway board (it can never touch the fleet's
   terminals or launchd), which writes no board.token and checks none. It must be asked for by name, refused on a
   board that has a token, and named in the record. */
function sandboxEnv(dir) {
  const e = env(dir);
  fs.rmSync(path.join(e.KOSMOS_STORE_ROOT, 'board.token'));
  e.KOSMOS_PLUS_VERIFIED_SHA256 = SHA;   // what plus-signin-auto.sh sets after checking the tarball it booted
  return e;
}
const startArgs = (ptr, b, more = []) => ['start', '--pointer', ptr, '--port', String(b.port), ...more];
const finishArgs = (ptr, b, more = []) => ['finish', '--pointer', ptr, '--port', String(b.port), '--code', '123456', '--placement', 'INBOX', ...more];

test('#9018: --board-kind sandboxed drives a token-less board through a pass, and the record says which kind it was', async () => {
  const dir = tmp(); const e = sandboxEnv(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ unenforced: true });
  try {
    let r = await runner(startArgs(ptr, b, ['--board-kind', 'sandboxed']), e);
    assert.strictEqual(r.code, 0, r.out);
    r = await runner(finishArgs(ptr, b, ['--board-kind', 'sandboxed']), e);
    assert.strictEqual(r.code, 0, r.out);
    const got = rec(e);
    assert.strictEqual(got.result, 'pass');
    assert.strictEqual(got.board_kind, 'sandboxed');
    assert.deepStrictEqual(record.validate(got, { version: VER, sha256: SHA }), { ok: true });
  } finally { b.server.close(); }
});

test('#9018: a token-less board without --board-kind sandboxed is refused before any code is sent (the kind is never inferred)', async () => {
  const dir = tmp(); const e = sandboxEnv(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ unenforced: true });
  try {
    const r = await runner(startArgs(ptr, b), e);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /not an enforcing installed board.*--board-kind sandboxed/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'), 'a code was sent');
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('#9018: --board-kind sandboxed on a board that holds a token, or an unknown kind, is refused before any code is sent', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard();
  try {
    let r = await runner(startArgs(ptr, b, ['--board-kind', 'sandboxed']), e);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /holds a board\.token: that board enforces/);
    r = await runner(startArgs(ptr, b, ['--board-kind', 'whatever']), e);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /--board-kind is installed or sandboxed/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'), 'a code was sent');
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('#9018: a sandboxed run with no checked sha256, or another build\'s, is refused before any code is sent', async () => {
  const b = await fakeBoard({ unenforced: true });
  try {
    for (const verified of [undefined, 'b'.repeat(64)]) {
      const dir = tmp(); const e = sandboxEnv(dir); const ptr = pointerFile(dir);
      e.KOSMOS_PLUS_VERIFIED_SHA256 = verified === undefined ? '' : verified;   // '' also stops a parent's value reaching the runner
      const r = await runner(startArgs(ptr, b, ['--board-kind', 'sandboxed']), e);
      assert.strictEqual(r.code, 2, r.out);
      assert.match(r.out, /needs KOSMOS_PLUS_VERIFIED_SHA256 equal to the pointer's sha256/);
      assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
    }
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-start'), 'a code was sent');
  } finally { b.server.close(); }
});

test('kosmos-relay#988 review 1: a seed\'s own test name still registered by an earlier run is setup (nothing recorded), never a FAIL', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  record.write(good(), e);   // an earlier pass for this build
  const b = await fakeBoard({ registerNameHeld: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /this seed's test name kseed-0177ae is still registered on the seed's account/);
    assert.match(r.out, /says nothing about the build: nothing recorded\. Retire kseed-0177ae on the seed's account/);
    assert.ok(b.calls.some((c) => c.url === '/api/remote/forget'), 'the forget did not run');
    assert.strictEqual(rec(e).result, 'pass', 'the earlier record was replaced');
    assert.strictEqual(runGate(e.KOSMOS_PLUS_VERIFY_DIR, ptr).status, 0, 'the earlier pass no longer reads as a pass (a progress file left behind reads as in flight)');
  } finally { b.server.close(); }
  // The coordinator's older wording, "a Mac" (kosmos#4645), is the same answer.
  const dir4 = tmp(); const e4 = env(dir4); const ptr4 = pointerFile(dir4);
  const b4 = await fakeBoard({ registerNameHeld: 'Mac' });
  try {
    const r = await both(b4, e4, ptr4, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /Retire kseed-0177ae on the seed's account/);
  } finally { b4.server.close(); }
  // The setup answer needs THIS run's forget to pass: one whose forget fails is still a FAIL, as for the rate limit.
  const dir3 = tmp(); const e3 = env(dir3); const ptr3 = pointerFile(dir3);
  const b3 = await fakeBoard({ registerNameHeld: true, forgetKept: true });
  try {
    const r = await both(b3, e3, ptr3, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(step(rec(e3), 'forget').result, 'fail');
  } finally { b3.server.close(); }
  // CONTROL: a seed that OWNS its address refused the same way is still a FAIL: its name is not a throwaway.
  const dir2 = tmp(); const e2 = env(dir2); const ptr2 = pointerFile(dir2);
  const b2 = await fakeBoard({ registerNameHeld: true, verifyAddress: 'seedhome.kosmosplus.com' });
  try {
    const r = await both(b2, e2, ptr2, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(step(rec(e2), 'register').result, 'fail');
  } finally { b2.server.close(); }
});

test('#9018: a register the certificate authority rate-limits is setup (nothing recorded, an earlier record stands), after the forget', async () => {
  const dir = tmp(); const e = env(dir); const ptr = pointerFile(dir);
  record.write(good(), e);   // an earlier pass for this build
  const b = await fakeBoard({ registerCertLimited: true });
  try {
    const r = await both(b, e, ptr, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /certificate authority limit, which says nothing about the build/);
    assert.match(r.out, /this tool cannot tell which/, 'kosmos#9993 review 2: the domain-wide limit is not sent to another seed as if it would pass');
    assert.ok(b.calls.some((c) => c.url === '/api/remote/forget'), 'the forget did not run');
    assert.strictEqual(rec(e).result, 'pass', 'the earlier record was replaced');
    assert.strictEqual(runGate(e.KOSMOS_PLUS_VERIFY_DIR, ptr).status, 0, 'the earlier pass no longer reads as a pass (a progress file left behind reads as in flight)');
  } finally { b.server.close(); }
  // A rate-limited register whose forget did NOT pass is still a FAIL: a Mac may be left registered.
  const dir3 = tmp(); const e3 = env(dir3); const ptr3 = pointerFile(dir3);
  const b3 = await fakeBoard({ registerCertLimited: true, forgetKept: true });
  try {
    const r = await both(b3, e3, ptr3, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(step(rec(e3), 'forget').result, 'fail');
  } finally { b3.server.close(); }
  // CONTROL: any other register refusal is still a FAIL.
  const dir2 = tmp(); const e2 = env(dir2); const ptr2 = pointerFile(dir2);
  const b2 = await fakeBoard({ registerRefusedClean: true });
  try {
    const r = await both(b2, e2, ptr2, ['--code', '123456', '--placement', 'INBOX']);
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(step(rec(e2), 'register').result, 'fail');
  } finally { b2.server.close(); }
});

test('#9018: a finish given another kind than its start is setup: nothing recorded', async () => {
  const dir = tmp(); const e = sandboxEnv(dir); const ptr = pointerFile(dir);
  const b = await fakeBoard({ unenforced: true });
  try {
    let r = await runner(startArgs(ptr, b, ['--board-kind', 'sandboxed']), e);
    assert.strictEqual(r.code, 0, r.out);
    fs.writeFileSync(path.join(e.KOSMOS_STORE_ROOT, 'board.token'), 'tok');   // the same root, now an installed board
    r = await runner(finishArgs(ptr, b), e);
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /`start` drove a sandboxed board/);
    assert.ok(!b.calls.some((c) => c.url === '/api/remote/signin-verify'), 'the code was used');
    assert.ok(!fs.existsSync(record.recordPath(SHA, e)));
  } finally { b.server.close(); }
});

test('kosmos-relay#988: a seed with no address gets ONE throwaway name for every build, and two seeds never collide (kosmos#9993)', () => {
  // Measured 12-04: one shared kseed-<sha8> per build meant a second seed's run, inside the coordinator's day-long
  // hold on another account's retired name, was refused "409: that name is taken".
  // kosmos-relay#988: a new name per build took one of the 50 certificates a week the whole domain shares with customers;
  // one name per seed is a renewal on every run after its first.
  const a = throwawayName(SHA, 'seed+kosmos@example.com');
  assert.strictEqual(a, 'kseed-0177ae', 'the name is pinned: a change moves every no-address seed onto new names');
  assert.notStrictEqual(throwawayName(SHA, 'other+kosmos@example.com'), a, 'two seeds of one build share a name');
  assert.strictEqual(throwawayName(SHA, '  Seed+Kosmos@Example.COM '), a, 'case or spaces in the seed changed its name');
  assert.strictEqual(throwawayName('b'.repeat(64), 'seed+kosmos@example.com'), a, 'a new build moved the seed onto a new name, which takes one of the domain-wide 50');
  // The coordinator's name rule (valid_name): 3 to 32 of lowercase letters, digits and hyphens. The length is fixed by
  // construction (12); what could break the rule is a character, so these seeds and shas vary every input.
  for (const [sha, s] of [['0123456789abcdef'.repeat(4), 'seed+kosmos@example.com'], ['fedcba9876543210'.repeat(4), 'x@y'],
    [SHA, 'A.Very.Long+Tag.Name@some-long-domain.example.com']]) {
    const n = throwawayName(sha, s);
    assert.match(n, /^[a-z0-9-]{3,32}$/, n + ' breaks the coordinator name rule');
  }
});
