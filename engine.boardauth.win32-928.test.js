'use strict';
require('./test-support/tmpscope');
/* relay#928: the token check on Windows. engine/boardauth.js tokenEnforced() checks the board token on every Windows
   board, a fully sandboxed one included; only the Windows test runners' sentence (TEST_TOKEN_OFF) turns it off there,
   and only on a fully sandboxed board. Off Windows the rule is enforced() as before.

   The name carries "win32" so tools/windows-tests.js selects it: the boot arm below runs only on a Windows host. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const boardauth = require('./engine/boardauth');
const { stopBoard } = require('./test-support/board-child');
const { removeTree } = require('./test-support/remove-tree');

const FULL = {
  AGENT_WORKFORCE_DATA: 'S/data',
  AGENT_WORKFORCE_PROJECTS: 'S/projects',
  AGENT_WORKFORCE_WORKERS: 'S/workers',
  AGENT_WORKFORCE_LAUNCH: 'S/launch',
  AGENT_WORKFORCE_TMUX_BIN: 'S/tmux',
};
const OFF = { [boardauth.TEST_TOKEN_OFF]: '1' };

test('relay#928: a fully sandboxed board checks the token on Windows, and only the test runners\' sentence turns it off', () => {
  // The case this card is about: a Windows throwaway set up exactly as the sandbox guard asks.
  assert.equal(boardauth.tokenEnforced(FULL, 'win32'), true, 'a fully sandboxed Windows board must check the token');
  // A real board, on every platform.
  for (const p of ['win32', 'darwin', 'linux']) assert.equal(boardauth.tokenEnforced({}, p), true, 'a real board checks it on ' + p);
  // Off Windows the rule is unchanged: a fully sandboxed fixture does not check it (CONTROL: the same env as the first line).
  for (const p of ['darwin', 'linux']) assert.equal(boardauth.tokenEnforced(FULL, p), false, 'unchanged on ' + p);
  // The runners' sentence: off on a fully sandboxed Windows board, and nowhere else.
  assert.equal(boardauth.tokenEnforced({ ...FULL, ...OFF }, 'win32'), false, 'the test runners turn it off on Windows');
  assert.equal(boardauth.tokenEnforced(OFF, 'win32'), true, 'a real board never reads the sentence');
  const half = { ...FULL, ...OFF };
  delete half.AGENT_WORKFORCE_TMUX_BIN;
  assert.equal(boardauth.tokenEnforced(half, 'win32'), true, 'a board not fully sandboxed never reads it');
  for (const v of ['0', 'true', 'yes', '']) {
    assert.equal(boardauth.tokenEnforced({ ...FULL, [boardauth.TEST_TOKEN_OFF]: v }, 'win32'), true, 'only "1" counts: ' + JSON.stringify(v));
  }
  // enforced() still means "a real board" on every platform: server.js keys the real-board-only steps on it.
  assert.equal(boardauth.enforced(FULL), false);
  assert.equal(boardauth.enforced({}), true);
});

test('relay#928: server.js decides the token check with tokenEnforced on its own platform, and the real-board steps with enforced', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const realBoard = boardauth\.enforced\(LAUNCH_ENV_OVERRIDES\);/);
  assert.match(src, /boardAuthState\.on = boardauth\.tokenEnforced\(LAUNCH_ENV_OVERRIDES, process\.platform\);/);
  assert.doesNotMatch(src, /boardAuthState\.on = boardauth\.enforced\(/, 'the token check must not go back to enforced()');
  // The three start-up steps that belong to a real board only stay on realBoard, so a Windows throwaway that now checks
  // the token does not also take a real board's steps.
  assert.match(src, /removal\.reapplyAtBoardStart\(\{ enforcing: realBoard \}\)/);
  assert.match(src, /made owner-only \(a real board only, as above\)\.\s+if \(realBoard\) \{/);
  assert.match(src, /rootacl\.protectDataRoots\(\{ enforced: realBoard,/);
});

test('relay#928: every Windows test runner sets the sentence', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const name = boardauth.TEST_TOKEN_OFF;
  assert.equal(name, 'AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS', 'server.js only captures AGENT_WORKFORCE_* names into LAUNCH_ENV_OVERRIDES');
  assert.match(read('tools/windows-tests.js'), new RegExp("process\\.env\\." + name + " = '1';"));
  assert.match(read('tools/windows-rest.js'), new RegExp(name + ": '1',"));
  assert.match(read('tools/run-tests.sh'), new RegExp('^export ' + name + '=1', 'm'));
  for (const y of ['windows.yml', 'windows-rootacl-8439.yml']) {
    assert.match(read(path.join('.github', 'workflows', y)), new RegExp('^  ' + name + ": '1'", 'm'), y);
  }
});

test('relay#928: a Windows-run test that builds its board environment by hand passes the sentence', () => {
  // Round 2 found two such files the runners' sentence never reached (asbrow-4405, guide-on-connect-3660). A board started
  // with a hand-built env (no spread of process.env) gets only what the file writes, so the file must write the sentence.
  const wt = require('./tools/windows-tests.js');
  const flat = (s) => s.replace(/\n/g, ' ');
  const handBuilt = [];
  for (const f of wt.selectTree(__dirname)) {
    const p = path.isAbsolute(f) ? f : path.join(__dirname, f);
    let t;
    try { t = fs.readFileSync(p, 'utf8'); } catch { continue; }
    const startsBoard = /spawn\w*\([^)]*server\.js/.test(flat(t)) || /\[[^\]]*server\.js'\)?\]/.test(t);
    if (!startsBoard || !/AGENT_WORKFORCE_TMUX_BIN\s*:/.test(t)) continue;
    if (/\.\.\.process\.env|\.\.\.env\b|Object\.assign\(\{\}, process\.env/.test(t)) continue;
    handBuilt.push([path.relative(__dirname, p).split(path.sep).join('/'), new RegExp(boardauth.TEST_TOKEN_OFF + "\\s*:\\s*'1'").test(t)]);
  }
  // The scanner's own control: the two files round 2 found must be among what it sees (if one is refactored to spread
  // process.env, take it off this list).
  for (const known of ['server.asbrow-4405.test.js', 'server.guide-on-connect-3660.test.js']) {
    assert.ok(handBuilt.some(([f]) => f === known), 'the scan no longer sees ' + known + ': ' + JSON.stringify(handBuilt));
  }
  const missing = handBuilt.filter(([, has]) => !has).map(([f]) => f);
  assert.deepEqual(missing, [], 'these Windows-run tests start a sandboxed board with a hand-built env and no ' + boardauth.TEST_TOKEN_OFF);
});

/* The boot arm: a real Windows board, fully sandboxed, started WITHOUT the sentence (as a person's throwaway is). A
   tokenless call to an agent route is refused; the same call with the board's own token gets past the check (404: no
   such agent). Then the CONTROL: the same board shape WITH the sentence answers the tokenless call past the check. */
async function boot(sb, extra) {
  const env = { ...process.env };
  delete env[boardauth.TEST_TOKEN_OFF];
  for (const d of ['data', 'projects', 'workers', 'launch', 'home']) fs.mkdirSync(path.join(sb, d), { recursive: true });
  const child = spawn(process.execPath, [...require('./test-support/faketmux-win').childArgs(), path.join(__dirname, 'server.js')], {
    cwd: sb,
    env: {
      ...env,
      ...extra,
      PORT: '0',
      AGENT_WORKFORCE_HOME: path.join(sb, 'home'),
      AGENT_WORKFORCE_DATA: path.join(sb, 'data'),
      AGENT_WORKFORCE_PROJECTS: path.join(sb, 'projects'),
      AGENT_WORKFORCE_WORKERS: path.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sb, 'launch'),
      AGENT_WORKFORCE_DRY_RUN: '1',
      AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_CLAUDE_BIN: path.join(sb, 'no-claude', 'claude.exe'),
      AGENT_WORKFORCE_CREATED_URL: 'http://127.0.0.1:9/api/created',
      AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback',
      AGENT_WORKFORCE_COMMUNITY_URL: 'http://127.0.0.1:9/',
      NODE_TEST_CONTEXT: process.env.NODE_TEST_CONTEXT || 'child-v8',
      KOSMOS_NO_OPEN: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { out += c; });
  const upAt = Date.now();
  while (!/Kosmos on http/.test(out)) {
    if (child.exitCode !== null) throw new Error('the board exited:\n' + out.slice(-2000));
    if (Date.now() - upAt > 30000) { await stopBoard(child); throw new Error('the board did not report startup in time:\n' + out.slice(-2000)); }
    await new Promise((r) => setTimeout(r, 50));
  }
  const port = (out.match(/Kosmos on http:\/\/[^:\s]+:(\d+)/) || [])[1];
  assert.ok(port, 'no port in the startup line: ' + out.slice(-500));
  return { child, port, log: () => out };
}
const compact = (port, headers = {}) => fetch('http://127.0.0.1:' + port + '/api/agent/zz928nobody/compact', {
  method: 'POST', headers, signal: AbortSignal.timeout(10000),
}).then((r) => r.status);
const REFUSED = [401, 403];
/* #10269: on Windows a file in the sandbox can stay locked for a moment after the board has stopped (a process it
   started, or a virus scan), and a bare rmSync then throws EPERM. Run 47708886819 went red on exactly that, after every
   assertion had passed. So the removal goes through removeTree (test-support/remove-tree.js: about 7 s of retries on the
   codes Windows gives for this hold, which rmSync's own maxRetries does not retry on every Node 26). Past those it stays
   red, as remove-tree's rule says. On a failed boot the cleanup's own error is dropped, so the boot's error is the one
   reported. */
function cleanupAfterBootFailed(sb) { try { removeTree(sb); } catch { /* the boot's error matters more; tmpscope sweeps at exit */ } }

test('relay#928 (Windows): a fully sandboxed throwaway refuses a tokenless call, and takes its own token', { skip: process.platform !== 'win32' }, async () => {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'wintoken-928-'));
  let b;
  try { b = await boot(sb, {}); } catch (e) { cleanupAfterBootFailed(sb); throw e; }
  try {
    const bare = await compact(b.port);
    assert.ok(REFUSED.includes(bare), 'a tokenless compact must be refused, got ' + bare + '\n' + b.log().slice(-1500));
    // Read the file as a person's throwaway caller would: the board writes it into its own data folder.
    const tokenPath = path.join(sb, 'data', 'Kosmos', boardauth.TOKEN_FILE);   // store.ROOT = AGENT_WORKFORCE_DATA + 'Kosmos'
    assert.ok(fs.existsSync(tokenPath), 'the board wrote its token into its data folder');
    const token = fs.readFileSync(tokenPath, 'utf8').trim();
    assert.ok(token, 'the token file is not empty');
    const withToken = await compact(b.port, { [boardauth.HEADER_NAME]: token });
    assert.equal(withToken, 404, 'with the board token the call passes the check and meets "no such agent"');
  } finally {
    assert.ok(await stopBoard(b.child), 'the board stopped');
    removeTree(sb);
  }
});

test('relay#928 (Windows) CONTROL: the same board with the test runners\' sentence answers a tokenless call', { skip: process.platform !== 'win32' }, async () => {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'wintoken-928c-'));
  let b;
  try { b = await boot(sb, OFF); } catch (e) { cleanupAfterBootFailed(sb); throw e; }
  try {
    const bare = await compact(b.port);
    assert.equal(bare, 404, 'with the sentence the tokenless call passes the check and meets "no such agent"');
  } finally {
    assert.ok(await stopBoard(b.child), 'the board stopped');
    removeTree(sb);
  }
});
