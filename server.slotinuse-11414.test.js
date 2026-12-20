'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11414: an OpenAI or Claude account added without a name takes the first free work folder, and an existing
 * folder with no sign-in counts as free (a cancelled add leaves that shape). `codex logout` and `claude auth logout`
 * leave it too, with the account's agents still naming the folder, so a new account there would run them. The add must
 * skip such a folder; one nobody uses is still reused. The #11412 rule, on the two other providers.
 *
 *   node --test server.slotinuse-11414.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-slotinuse-11414-')));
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
const openaiAccounts = require('./engine/openaiaccounts');
const runners = require('./engine/runners');
const { start, server } = require('./server');
const { eventually } = require('./test-support/eventually');

/* A stand-in codex. With --with-api-key it stores the key it is given, as codex does; a sign-in marks the folder it
   was given, prints its address and waits until it is cancelled. */
const FAKE_CODEX = path.join(SANDBOX, 'fake-codex.sh');
fs.writeFileSync(FAKE_CODEX, `#!/bin/bash
if [ "$2" = "--with-api-key" ]; then printf '{"auth_mode":"apikey","OPENAI_API_KEY":"%s"}' "$(cat)" > "$CODEX_HOME/auth.json"; exit 0; fi
touch "$CODEX_HOME/signin-here"
echo "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"
exec sleep 30
`, { mode: 0o755 });
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('the stand-in codex is a shell script, which Windows cannot run by name');

const realResolveBin = runners.resolveBin;
let base;
test.before(async () => {
  runners.resolveBin = (p) => ({ present: true, bin: p === 'openai' ? FAKE_CODEX : `/mock/${p}` });
  openaiAccounts.setFetcher(async () => ({ status: 200, body: { data: [] } }));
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

/** What the provider's own sign-out leaves in an account's folder (measured on the card). */
function signedOut(provider, n) {
  const dir = path.join(HOME, `.${provider}-work${n}`);
  fs.mkdirSync(dir, { recursive: true });
  if (provider === 'claude') {
    fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });
    fs.symlinkSync(path.join(HOME, '.claude', 'projects'), path.join(dir, 'projects'));
    fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true }));
  } else fs.writeFileSync(path.join(dir, 'history.jsonl'), 'kept');
  return dir;
}

/* Folder 1 is the signed-out account its agent names, folder 2 one nobody names: the add must pass the first and take
   the second. An agent of another provider on folder 2 does not hold it. */
function folders(provider, runner, tag) {
  const used = signedOut(provider, 1);
  const free = signedOut(provider, 2);
  agentOn(`${tag}-agent`, runner, used);
  agentOn(`${tag}-elsewhere`, runner === 'codex' ? 'grok' : 'codex', free);
  return { used, free, clean: () => { for (const d of [used, free]) fs.rmSync(d, { recursive: true, force: true }); } };
}

test('#11414 an OpenAI key added without a name skips a signed-out folder an agent names', { skip: SKIP_FAKE_RUNNER }, async () => {
  const f = folders('codex', 'codex', 'key-11414');
  try {
    const r = await post('/api/accounts/openai', { key: 'sk-madeup-11414-0000000000000000' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(fs.existsSync(path.join(f.used, 'auth.json')), false, 'the new key landed on the agent\'s folder');
    assert.equal(r.body.account.dir, f.free, 'a folder nobody uses was not reused');
  } finally { f.clean(); }
});

test('#11414 an OpenAI key added WITH the signed-out account\'s own name still goes back to its folder', { skip: SKIP_FAKE_RUNNER }, async () => {
  const used = signedOut('codex', 1);
  agentOn('named-11414', 'codex', used);
  try {
    const r = await post('/api/accounts/openai', { key: 'sk-madeup-11414-1111111111111111', label: 'work1' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.account.dir, used);
    assert.equal(fs.readFileSync(path.join(used, 'history.jsonl'), 'utf8'), 'kept');
  } finally { fs.rmSync(used, { recursive: true, force: true }); }
});

/* Real board cards (test-support/fleet), never hand-built ones (fixture-discipline.test.js). signedOutRows reads only a
   card's sessionName and name. */
function cards(...names) {
  const fleet = require('./test-support/fleet');
  const b = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })));
  try { return b.agents.filter((c) => names.includes(c.sessionName)); } finally { b.restore(); }
}
const reEsc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('#11414 the advice for two agents names the move once, on each agent\'s page', () => {
  const used = signedOut('grok', 1);   // kosmos#11500: a signed-out OpenAI account is signed in to again instead
  agentOn('advice-two-a-11414', 'grok', used); agentOn('advice-two-b-11414', 'grok', used);
  try {
    const row = require('./engine/signedoutaccounts').signedOutRows(cards('advice-two-a-11414', 'advice-two-b-11414'),
      { openai: [], google: [], xai: [] }, create.readJob, () => null)[0];
    assert.match(row.connection.because, /To fix it, move them to another account, in AI Settings on each agent’s page\. You can add one in Settings > AI Models\.$/);
  } finally { fs.rmSync(used, { recursive: true, force: true }); }
});

/* The advice is the move, so the move is run for each provider the advice is given for. */
for (const [runner, provider, mod] of [['codex', 'openai', null], ['gemini', 'google', './engine/geminiaccounts'], ['grok', 'xai', './engine/grokaccounts']]) {
  test(`#11414 the advice on a signed-out ${runner} account works: its agent moves to another account`, () => {
    const name = `advice-${runner}-11414`;
    const used = signedOut(runner, 1);
    const other = path.join(HOME, `.${runner}-work9`);   // its agent stays on it, so not a folder another test needs free
    agentOn(name, runner, used);
    try {
      const [mine] = cards(name);
      assert.ok(mine && mine.name, 'setup: the fleet gave no card with a name for ' + name);
      const row = require('./engine/signedoutaccounts').signedOutRows([mine],
        { openai: [], google: [], xai: [] }, create.readJob, () => null)[0];
      assert.equal(row.provider, provider);
      assert.match(row.connection.because, provider === 'openai'   // kosmos#11500: its row in AI Models signs it in again
        ? /To fix it, sign in again to this account in Settings > AI Models\.$/
        : new RegExp('To fix it, move ' + reEsc(mine.name) + ' to another account, in AI Settings on its page\\. You can add one in Settings > AI Models\\.$'));
      if (mod) require(mod).storeKey(other, 'madeup-11414-000000000000000000');
      else { fs.mkdirSync(other, { recursive: true }); fs.writeFileSync(path.join(other, 'auth.json'), '{"auth_mode":"apikey","OPENAI_API_KEY":"sk-madeup"}'); }
      const moved = create.setAccount(name, other);
      assert.notEqual(moved.outcome, create.OUTCOME.REFUSED, JSON.stringify(moved));
      assert.equal(path.resolve(create.readJob(name).configDir), path.resolve(other));
    } finally { for (const d of [used, other]) fs.rmSync(d, { recursive: true, force: true }); }
  });
}

test('#11414 an OpenAI sign-in without a name skips a signed-out folder an agent names', { skip: SKIP_FAKE_RUNNER }, async () => {
  const f = folders('codex', 'codex', 'signin-11414');
  const r = await post('/api/accounts/openai/subscription/start', { mode: 'browser' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    const marked = () => [f.used, f.free].filter((d) => fs.existsSync(path.join(d, 'signin-here')));
    assert.deepEqual(await eventually(marked, (m) => m.length > 0, { timeoutMs: 5000, stepMs: 20 }), [f.free], 'the sign-in is not on the folder nobody uses');
  } finally {
    await post('/api/accounts/openai/subscription/cancel', { sessionId: r.body.sessionId });
    f.clean();
  }
});

test('#11414 another Claude account skips a signed-out folder an agent names', async () => {
  const f = folders('claude', 'claude', 'claude-11414');
  try {
    const r = await post('/api/connect/start', { another: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.configDir, f.free, 'the new account took the wrong folder');
  } finally {
    await post('/api/connect/cancel', {});
    connect.resetForTests();
    f.clean();
  }
});

test('#11414 when an agent\'s launch file cannot be read, a nameless add takes a new folder, never an existing one', { skip: SKIP_FAKE_RUNNER }, async () => {
  // Folder 2 is the one that counts: no agent of this provider names it, so only the unread agent can hold it.
  const f = { codex: [1, 2].map((n) => signedOut('codex', n)), claude: [1, 2].map((n) => signedOut('claude', n)) };
  const made = [];
  const realRead = create.readJob;
  create.readJob = (n, ...rest) => { if (n === 'unread-11414') throw new Error('EACCES'); return realRead(n, ...rest); };
  store.writeProfile('unread-11414', { role: 'writer' });
  try {
    const key = await post('/api/accounts/openai', { key: 'sk-madeup-11414-2222222222222222' });
    assert.equal(key.status, 200, JSON.stringify(key.body));
    made.push(key.body.account.dir);
    assert.ok(!f.codex.includes(key.body.account.dir), key.body.account.dir);
    const claude = await post('/api/connect/start', { another: true });
    assert.equal(claude.status, 200, JSON.stringify(claude.body));
    made.push(claude.body.configDir);
    assert.ok(!f.claude.includes(claude.body.configDir), claude.body.configDir);
  } finally {
    create.readJob = realRead;
    fs.rmSync(path.join(store.PROFILES, store.profileFileName('unread-11414')), { force: true });
    await post('/api/connect/cancel', {});
    connect.resetForTests();
    for (const d of [...f.codex, ...f.claude, ...made]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('#11414 nextWorkDir asks inUse only about an existing folder it would hand out', () => {
  for (const [mod, provider] of [[openaiAccounts, 'codex'], [accounts, 'claude']]) {
    const pick = (inUse) => (provider === 'codex' ? mod.nextWorkDir(undefined, inUse) : mod.nextWorkDir(inUse));
    const dir = signedOut(provider, 1);
    const asked = [];
    assert.equal(pick((d) => { asked.push(d); return true; }).label, 'work2', provider);
    assert.deepEqual(asked, [dir], provider);
    assert.equal(pick(() => false).dir, dir, provider + ' CONTROL: a folder not in use is reused');
    assert.equal(pick().dir, dir, provider + ' CONTROL: no question asked, as before');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
