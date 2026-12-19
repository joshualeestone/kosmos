'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11422: a Claude account its agents still use, after `claude auth logout`, was in no list, and signing in to it
 * again was refused. It now comes back in unlistedAccounts with its agents, and can be signed in to in its own folder.
 *
 *   node --test server.claudeback-11422.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-claudeback-11422-')));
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
const accounts = require('./engine/accounts');
const connect = require('./engine/connect');
const runners = require('./engine/runners');
const { start, server } = require('./server');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
// accounts.prepareDir links the history with a plain symlink, which needs elevation on Windows; the arms that set a folder up skip there.
const NEEDS_SYMLINK = skipOnWin32('accounts.prepareDir links the shared history with a plain symlink, which needs elevation on the Windows runner');

const realResolveBin = runners.resolveBin;
let base;
test.before(async () => {
  runners.resolveBin = (p) => ({ present: true, bin: `/mock/${p}` });
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  runners.resolveBin = realResolveBin;
  try { server.close(); } catch { /* best effort */ }
});

const post = async (p, obj) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  return { status: r.status, body: await r.json() };
};

/** An agent of `runner` whose launch file names `configDir` as its account folder. */
function agentOn(name, runner, configDir) {
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  store.writeProfile(name, { role: 'writer' });
  const file = jobfix.jobPath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, jobfix.jobFor(name, `/mock/${runner}`, '/bin/tmux', null, configDir, runner));
  assert.equal(path.resolve(create.readJob(name).configDir), path.resolve(configDir), 'CONTROL: the agent must name the folder');
}

const CLEAN = [];
test.afterEach(() => { connect.resetForTests(); for (const d of CLEAN.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

/** A Claude account folder holding what `claude auth logout` leaves (measured on #11414), or `config` instead. */
function claudeFolder(name, config = { hasCompletedOnboarding: true }, home = HOME) {
  const dir = path.join(home, name);
  fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(path.join(HOME, '.claude', 'projects'), path.join(dir, 'projects'), 'junction');   // a junction needs no elevation on Windows
  fs.writeFileSync(path.join(dir, '.claude.json'), typeof config === 'string' ? config : JSON.stringify(config));
  CLEAN.push(dir);
  return dir;
}
const rowsFor = async (dir) => ((await (await fetch(base + '/api/accounts')).json()).unlistedAccounts || []).filter((r) => r.dir === dir);
const signIn = (dir) => post('/api/connect/start', { accountDir: dir, reauth: true });

test('#11422 a signed-out Claude account an agent uses is listed apart with its agents, and can be signed in to', async () => {
  const dir = claudeFolder('.claude-work1');
  agentOn('back-one', 'claude', dir);
  agentOn('back-two', 'claude', dir);
  const [row] = await rowsFor(dir);
  assert.ok(row, 'the account is in no list');
  assert.deepEqual([row.provider, row.label, row.signedOut, row.connection.badge], ['anthropic', 'work1', true, 'signed_out']);
  assert.deepEqual(row.sessions.slice().sort(), ['back-one', 'back-two']);
  assert.match(row.connection.because, /To fix it, sign in again to this account in Settings > AI Models\.$/);
  const r = await signIn(dir);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.configDir, dir, 'the sign-in is not in the account\'s own folder');
});

test('#11422 CONTROL: signed in again, it is an ordinary account and no longer listed apart', async () => {
  const dir = claudeFolder('.claude-work2', { oauthAccount: { emailAddress: 'a@example.com' } });
  agentOn('back-in', 'claude', dir);
  assert.deepEqual(await rowsFor(dir), []);
  assert.ok(accounts.list().some((a) => a.dir === dir));
});

test('#11422 a folder offered Sign in again is one the account list takes back once the sign-in lands', async () => {
  const dir = claudeFolder('.claude-work8');
  agentOn('back-eight', 'claude', dir);
  agentOn('back-eight-codex', 'codex', path.join(HOME, '.codex-work8'));   // another provider's agent beside it
  assert.equal((await rowsFor(dir)).length, 1, 'CONTROL: signed out, it is offered');
  assert.equal((await signIn(dir)).status, 200);
  assert.ok(!accounts.list().some((a) => a.dir === dir), 'CONTROL: not on the list before the sign-in finishes');
  // What a finished sign-in leaves in the folder.
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, oauthAccount: { emailAddress: 'b@example.com' } }));
  assert.ok(accounts.list().some((a) => a.dir === dir), 'the folder offered a sign-in is not one the list looks in');
  assert.deepEqual(await rowsFor(dir), []);
});

test('#11422 a signed-out folder no agent uses is not listed, and is still refused', async () => {
  const dir = claudeFolder('.claude-work3');
  assert.deepEqual(await rowsFor(dir), []);
  const r = await signIn(dir);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'we do not know that account on this computer');
});

test('#11422 the folder is found however the page spells it, and signed in to under its agents\' own spelling', async () => {
  const dir = claudeFolder('.claude-work11');
  agentOn('back-eleven', 'claude', dir);
  const alias = path.join(mk('spelled'), 'work11');
  fs.symlinkSync(dir, alias, 'junction');
  CLEAN.push(path.dirname(alias));
  const r = await signIn(alias);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.configDir, dir, 'the sign-in is not in the folder its agents name');
});

test('#11422 a walk that could not read every agent does not call a folder unknown', async () => {
  const dir = claudeFolder('.claude-work9');
  agentOn('back-nine', 'claude', path.join(HOME, '.claude-work10'));
  const real = create.readJob;
  create.readJob = (n) => { if (n === 'back-nine') throw new Error('unreadable'); return real(n); };
  let r;
  let elsewhere;
  try { r = await signIn(dir); elsewhere = await signIn(mk('not-an-account')); } finally { create.readJob = real; }
  assert.equal(r.status, 503, JSON.stringify(r.body));
  assert.equal(elsewhere.status, 400, 'a folder the list never looks in is unknown however the walk went');
  assert.match(r.body.error, /could not check every account/);
  const control = await signIn(dir);
  assert.equal(control.status, 400, 'CONTROL: with every agent read, a folder no agent uses is unknown');
});

test('#11422 a settings file that cannot be read is never said to be signed out, nor signed in to', async () => {
  const dir = claudeFolder('.claude-work4', '{ half');
  agentOn('back-torn', 'claude', dir);
  const [row] = await rowsFor(dir);
  assert.deepEqual([row.signedOut, row.connection.badge], [false, 'unlisted']);
  assert.equal((await signIn(dir)).status, 400);
});

test('#11422 a folder Kosmos does not look in is not offered a sign-in that would not bring it back', async () => {
  const dir = claudeFolder('.claude-work5', undefined, mk('elsewhere'));
  agentOn('back-outside', 'claude', dir);
  const [row] = await rowsFor(dir);
  assert.match(row.connection.because, /its folder, which is not one Kosmos looks in, and /);
  assert.deepEqual([row.signedOut, row.connection.badge], [false, 'unlisted']);
  assert.equal((await signIn(dir)).status, 400);
});

test('#11422 an account folder that is gone is set up again, sharing this computer\'s history, before the sign-in', { skip: NEEDS_SYMLINK }, async () => {
  const dir = claudeFolder('.claude-work6');
  agentOn('back-gone', 'claude', dir);
  fs.rmSync(dir, { recursive: true, force: true });
  const r = await signIn(dir);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(accounts.sharesMemory(dir, false), true);
});

test('#11422 a folder that lost only its link to the history gets it back before the sign-in', { skip: NEEDS_SYMLINK }, async () => {
  const dir = claudeFolder('.claude-work7');
  agentOn('back-nolink', 'claude', dir);
  fs.rmSync(path.join(dir, 'projects'));
  const r = await signIn(dir);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(accounts.sharesMemory(dir, false), true);
});

test('#11422 a folder named in a way Kosmos would not name one is set up itself, never the account its name resembles', { skip: NEEDS_SYMLINK }, async () => {
  const other = claudeFolder('.claude-my-work', { oauthAccount: { emailAddress: 'other@example.com' } });
  const dir = claudeFolder('.claude-my_work');
  agentOn('back-oddname', 'claude', dir);
  fs.rmSync(dir, { recursive: true, force: true });
  const before = fs.readdirSync(other).sort();
  const r = await signIn(dir);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.configDir, dir);
  assert.equal(accounts.sharesMemory(dir, false), true);
  assert.deepEqual(fs.readdirSync(other).sort(), before, 'another account\'s folder was written to');
});

test('#11422 a vendor account run through Claude Code is not a signed-out Claude account', async () => {
  const dir = claudeFolder('.claude-deepseek-x');
  const compat = require('./engine/anthropiccompat');
  const real = compat.isCompatHome;
  agentOn('back-vendor', 'claude', dir);
  assert.equal((await rowsFor(dir)).length, 1, 'CONTROL: without the vendor answer it is a row');
  compat.isCompatHome = (d) => d === dir || real(d);
  try { assert.deepEqual(await rowsFor(dir), []); } finally { compat.isCompatHome = real; }
});
