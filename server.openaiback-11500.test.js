'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11500: an OpenAI account its agents still use, after `codex logout`, comes back in unlistedAccounts as signed
 * out (#5948), and POST /api/accounts/openai/subscription/start now signs in again to THAT folder: the route asks the
 * same walk as GET /api/accounts and hands the driver `reauthSignedOut` only for a folder the walk shows as signed out.
 * The driver is stubbed (engine/openaiaccounts.signedout-reauth-11500.test.js drives the real one).
 *
 *   node --test server.openaiback-11500.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-openaiback-11500-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
const HOME = process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(HOME, '.claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
require('./test-support/faketmux-win').serveOnWindows();

const jobfix = require('./test-support/jobfixture');
const store = require('./engine/store');
const create = require('./engine/create');
const runners = require('./engine/runners');
const openai = require('./engine/openaiaccounts');
const { start, server } = require('./server');

const realResolveBin = runners.resolveBin;
const realStart = openai.startChatgptLogin;
let lastStartArgs = null;
let base;
test.before(async () => {
  runners.resolveBin = (p) => ({ present: true, bin: `/mock/${p}` });
  openai.startChatgptLogin = (a) => { lastStartArgs = a; return { ok: true, sessionId: 'sess-1', mode: 'browser' }; };
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  runners.resolveBin = realResolveBin;
  openai.startChatgptLogin = realStart;
  try { server.close(); } catch { /* best effort */ }
});
test.beforeEach(() => { lastStartArgs = null; });

const post = async (p, obj) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  return { status: r.status, body: await r.json() };
};
const signIn = (dir) => post('/api/accounts/openai/subscription/start', { mode: 'browser', reauthDir: dir });

/** A codex agent whose launch file names `configDir` as its account folder. */
function agentOn(name, configDir) {
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  store.writeProfile(name, { role: 'writer' });
  const file = jobfix.jobPath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, jobfix.jobFor(name, '/mock/codex', '/bin/tmux', null, configDir, 'codex'));
  assert.equal(path.resolve(create.readJob(name).configDir), path.resolve(configDir), 'CONTROL: the agent must name the folder');
}
function idToken(email) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64({ email })}.`;
}
/** An OpenAI folder as `codex logout` leaves it, or signed in when `email` is given. */
function codexFolder(name, email = null) {
  const dir = path.join(HOME, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.toml'), 'model = "gpt-5"\n');
  if (email) fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken(email) } }));
  return dir;
}
const rowsFor = async (dir) => ((await (await fetch(base + '/api/accounts')).json()).unlistedAccounts || []).filter((r) => r.dir === dir);

test('a signed-out folder an agent names is listed as signed out, and its sign-in goes to that folder', async () => {
  const dir = codexFolder('.codex-ada');
  agentOn('ada', dir);
  const rows = await rowsFor(dir);
  assert.equal(rows.length, 1, 'the account comes back in unlistedAccounts');
  assert.equal(rows[0].provider, 'openai');
  assert.equal(rows[0].signedOut, true);
  const r = await signIn(dir);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(lastStartArgs.reauthSignedOut, true, 'the driver is told the folder is signed out');
  assert.equal(path.resolve(lastStartArgs.reauthDir), dir, 'and is handed that same folder');
});

test('CONTROL: a signed-out folder no agent names is not offered, so the driver refuses it as before', async () => {
  const dir = codexFolder('.codex-nobody');
  assert.equal((await rowsFor(dir)).length, 0, 'no row: nothing uses it');
  const r = await signIn(dir);
  assert.equal(r.status, 200);
  assert.equal(lastStartArgs.reauthSignedOut, false, 'not marked signed out, so reauthTarget asks for an identity it lacks');
});

test('CONTROL: a folder that is signed in takes the ordinary sign-in again', async () => {
  const dir = codexFolder('.codex-bo', 'bo@example.com');
  agentOn('bo', dir);
  assert.equal((await rowsFor(dir)).length, 0, 'a listed account is not in unlistedAccounts');
  const r = await signIn(dir);
  assert.equal(r.status, 200);
  assert.equal(lastStartArgs.reauthSignedOut, false);
  assert.equal(lastStartArgs.reauthDir, dir);
});

test('a new sign-in (no reauthDir) is never a signed-out reauth', async () => {
  const r = await post('/api/accounts/openai/subscription/start', { mode: 'browser' });
  assert.equal(r.status, 200);
  assert.equal(lastStartArgs.reauthDir, undefined);
  assert.equal(lastStartArgs.reauthSignedOut, false);
});

test('the row tells the person to sign in again, as the Claude row does', async () => {
  const dir = codexFolder('.codex-cy');
  agentOn('cy', dir);
  const [row] = await rowsFor(dir);
  assert.ok(row, 'setup: the row must be there');
  assert.match(row.connection.because, /To fix it, sign in again to this account in Settings > AI Models\.$/);
});

test('CONTROL: a folder the OpenAI list never looks in is not called signed out, and its sign-in is not offered', async () => {
  for (const dir of [mk('elsewhere/.codex-far'), path.join(HOME, 'my-codex')]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.toml'), 'model = "gpt-5"\n');
    agentOn('far' + path.basename(dir).replace(/[^a-z]/g, ''), dir);
    const rows = await rowsFor(dir);
    assert.equal(rows.length, 1, 'setup: the walk still reports the folder an agent names: ' + dir);
    assert.equal(rows[0].signedOut, false, 'not signed out: signing in there could not bring it back: ' + dir);
    assert.equal(rows[0].outside, true, dir);
    const r = await signIn(dir);
    assert.equal(r.status, 200);
    assert.equal(lastStartArgs.reauthSignedOut, false, dir);
  }
});

test('a folder its agents name through a link to the home is signed in to under the home\'s own spelling', async () => {
  const link = path.join(SANDBOX, 'homelink');
  try { fs.symlinkSync(HOME, link, 'dir'); } catch (e) { if (process.platform === 'win32') return; throw e; }
  fs.mkdirSync(path.join(HOME, '.codex-sym'), { recursive: true });
  const named = path.join(link, '.codex-sym');
  agentOn('sym', named);
  const r = await signIn(named);
  assert.equal(r.status, 200);
  assert.equal(lastStartArgs.reauthSignedOut, true, 'the walk finds it under the home');
  assert.equal(lastStartArgs.reauthDir, path.join(HOME, '.codex-sym'), 'and the driver is handed the home\'s spelling, which it accepts');
});
