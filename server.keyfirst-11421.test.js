'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11421: a new OpenAI key's account used to be listed while OpenAI was still being asked about the key, so an
 * agent could be moved to it, and a refused key then deleted the folder under that agent. Through the real routes: no
 * account to move to until OpenAI has answered.
 *
 *   node --test server.keyfirst-11421.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-keyfirst-11421-')));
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
const openaiAccounts = require('./engine/openaiaccounts');
const runners = require('./engine/runners');
const { start, server } = require('./server');

/* A stand-in codex: it stores the key it is given, as codex does. */
const FAKE_CODEX = path.join(SANDBOX, 'fake-codex.sh');
fs.writeFileSync(FAKE_CODEX, `#!/bin/bash
printf '{"auth_mode":"apikey","OPENAI_API_KEY":"%s"}' "$(cat)" > "$CODEX_HOME/auth.json"
`, { mode: 0o755 });
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('the stand-in codex is a shell script, which Windows cannot run by name');

const realResolveBin = runners.resolveBin;
let base;
test.before(async () => {
  runners.resolveBin = (p) => ({ present: true, bin: p === 'openai' ? FAKE_CODEX : `/mock/${p}` });
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  runners.resolveBin = realResolveBin;
  openaiAccounts.setFetcher(null);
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

test('#11421 no agent can be moved to a new OpenAI account before its key is accepted', { skip: SKIP_FAKE_RUNNER }, async () => {
  const old = path.join(HOME, '.codex-old');
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-madeup-11421-old-00000000' }));
  agentOn('mover-11421', 'codex', old);
  const dir = path.join(HOME, '.codex-work1');
  const move = () => post('/api/agents/account', { names: ['mover-11421'], dir, provider: 'openai' });
  let answer;
  const asked = new Promise((r) => { openaiAccounts.setFetcher(() => { r(); return new Promise((done) => { answer = done; }); }); });
  const adding = post('/api/accounts/openai', { key: 'sk-madeup-11421-bad-00000000' });
  await asked;
  const early = await move();
  answer({ status: 401, body: { error: { code: 'invalid_api_key' } } });
  const r = await adding;
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(r.body.error, 'OpenAI did not accept this key');
  assert.equal(early.body.agents[0].outcome, 'refused', 'the move was accepted: ' + JSON.stringify(early.body));
  assert.equal(path.resolve(create.readJob('mover-11421').configDir), old, 'the agent was moved off its account');
  assert.equal(fs.existsSync(dir), false, 'a refused key left a folder');

  openaiAccounts.setFetcher(async () => ({ status: 200, body: { data: [] } }));
  const good = await post('/api/accounts/openai', { key: 'sk-madeup-11421-good-0000000' });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  assert.equal(good.body.account.dir, dir);
  const late = await move();
  assert.notEqual(late.body.agents[0].outcome, 'refused', 'CONTROL: once the key is accepted the same move is taken: ' + JSON.stringify(late.body));
});
