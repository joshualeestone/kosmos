'use strict';
/**
 * #7206 slice 1b: a claude agent on a vendor account (~/.kosmos-deepseek-<label>) runs on that vendor. The provider is
 * read from the agent's launch job (create.jobProvider / agentProvider), the way a Qwen agent's is on codex, so every
 * reader that names an agent's provider says DeepSeek, never Anthropic. Seeded the way qwen-review2-5977 seeds jobs.
 *
 *   node --test engine/create.compat-7206.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378: the macOS-arm compatible-endpoint tests
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const jobfix = require('../test-support/jobfixture');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-create-compat-7206-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'), nodePath.join(SANDBOX, 'launch')]) {
  fs.mkdirSync(d, { recursive: true });
}
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
for (const b of [CLAUDE_BIN, TMUX_BIN]) fs.writeFileSync(b, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
// The sandbox claude is THE claude, as qwen-review2-5977 does for codex: Repair must not depend on this machine's.
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;

const create = require('./create');
const compat = require('./anthropiccompat');

function claudeAgent(name, configDir) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, configDir, 'claude'), 'utf8');
  return name;
}
const DS_HOME = nodePath.join(HOME, '.kosmos-deepseek-work');
compat.storeAccount(DS_HOME, { vendor: 'deepseek', model: 'deepseek-chat', key: 'sk-deepseek-0123456789abcdef' });
const CLAUDE_HOME = nodePath.join(HOME, '.claude-work');
fs.mkdirSync(CLAUDE_HOME, { recursive: true });
const DS = claudeAgent('c7206-ds', DS_HOME);
const BR_HOME = nodePath.join(HOME, '.kosmos-bedrock-work');   // #9760 piece 1b
compat.storeAccount(BR_HOME, { vendor: 'bedrock', model: 'us.anthropic.claude-sonnet-5-5', profile: 'acme', region: 'us-east-1' });
const BR = claudeAgent('c7206-br', BR_HOME);
const CL = claudeAgent('c7206-claude', CLAUDE_HOME);

test('the provider map: a vendor runs on claude and is named by the vendor', () => {
  assert.equal(create.providerRunner('deepseek'), 'claude');
  assert.equal(create.providerLabel('deepseek'), 'DeepSeek');
  assert.equal(create.providerLabel('anthropic'), 'Anthropic', 'CONTROL');
  assert.equal(create.providerLabel('constructor'), 'Anthropic', 'an inherited name is not a vendor');
});

test('the org rollup sends a DeepSeek agent as deepseek, never as anthropic or as no provider', () => {
  const rollup = require('./orgrollup');
  const src = rollup.defaultSources();
  assert.equal(rollup.KNOWN_PROVIDERS.has('deepseek'), true);
  assert.equal(src.providerOf('claude', DS), 'deepseek', 'a DeepSeek agent went to the coordinator as something else');
  assert.equal(src.providerOf('claude', CL), 'anthropic', 'CONTROL: a Claude agent beside it');
});

test('a DeepSeek model id reads DeepSeek, not Deepseek (status.modelDisplayName)', () => {
  const status = require('./status');
  assert.equal(status.modelDisplayName('deepseek-chat'), 'DeepSeek Chat');
  assert.equal(status.modelDisplayName('deepseek-reasoner'), 'DeepSeek Reasoner');
  assert.match(String(status.modelDisplayName('qwen-coder')), /^Qwen /, 'CONTROL: the same table names Qwen');
});

test('the org rollup sends a stopped DeepSeek agent whose job was lost as deepseek, from its profile', () => {
  const rollup = require('./orgrollup');
  const src = rollup.defaultSources();
  const store = require('./store');
  const jobless = (name, provider) => {
    fs.mkdirSync(create.workerDir(name), { recursive: true });
    store.writeProfile(name, { provider });
    assert.equal(fs.existsSync(jobfix.jobPath(name)), false, 'PRE-CONTROL: ' + name + ' has a job');
    return name;
  };
  const ds = jobless('c7206-ds-nojob', 'deepseek');
  assert.equal(src.recordedRunner(ds), 'claude', 'PRE-CONTROL: the profile names a claude provider');
  assert.equal(src.providerOf('claude', ds), 'deepseek', 'a jobless DeepSeek agent went as a guess');
  assert.equal(src.providerOf('claude', jobless('c7206-cl-nojob', 'anthropic')), 'anthropic', 'CONTROL: a jobless Claude agent');
  assert.equal(src.providerOf('codex', jobless('c7206-qw-nojob', 'alibaba')), 'alibaba', 'CONTROL: the Qwen arm this mirrors');
});

test('jobProvider: a claude job on a vendor folder is that vendor; a Claude folder and a codex job are unchanged', () => {
  assert.equal(create.jobProvider({ runner: 'claude', configDir: DS_HOME }), 'deepseek');
  // A vendor folder whose account file went missing is still the vendor's (it fails closed at launch).
  assert.equal(create.jobProvider({ runner: 'claude', configDir: nodePath.join(HOME, '.kosmos-deepseek-gone') }), 'deepseek');
  assert.equal(create.jobProvider({ runner: 'claude', configDir: CLAUDE_HOME }), 'anthropic', 'CONTROL');
  assert.equal(create.jobProvider({ runner: 'claude' }), 'anthropic', 'the default account');
  assert.equal(create.jobProvider({ runner: 'codex', configDir: DS_HOME }), 'openai', 'only a claude job reads a vendor folder');
});

test('agentProvider reads a claude agent\'s job: DeepSeek for the vendor agent, Anthropic otherwise', () => {
  assert.equal(create.agentProvider(DS, 'claude'), 'deepseek');
  assert.equal(create.claudeJobProvider(DS), 'deepseek');
  assert.equal(create.agentProvider(CL, 'claude'), 'anthropic', 'CONTROL');
  assert.equal(create.agentProvider('c7206-nobody', 'claude'), 'anthropic', 'no job: the runner answers');
  assert.equal(create.claudeJobProvider('c7206-nobody'), null);
});

test('the project view names a DeepSeek member DeepSeek, never Claude', () => {
  const pv = require('./projectview');
  const familyOf = pv.familyOf || (pv._test && pv._test.familyOf);
  if (!familyOf) return;   // not exported: the provider itself is pinned above
  assert.equal(familyOf('claude', DS), 'DeepSeek');
  assert.equal(familyOf('claude', CL), 'Claude', 'CONTROL');
});

/* ---- switching an agent onto a vendor (setProvider), and Repair ---------------------------------------------- */
const store = require('./store');
const BINS = { claudeBin: CLAUDE_BIN, tmuxBin: TMUX_BIN };
function born(name, configDir, provider) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, configDir || null, 'claude'), 'utf8');
  store.writeProfile(name, { provider });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), '# brief\n', 'utf8');
  return name;
}
function withSwitch(on, fn) { return require('../test-support/compat-switch').withSwitch(on, fn); }   // the marker in store.ROOT

test('switch OFF (the default): a switch to DeepSeek is refused and changes nothing', () => {
  const name = born('c7206-off', null, 'anthropic');
  const before = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  const sw = withSwitch(false, () => create.setProvider(name, 'deepseek', { ...BINS, accountDir: DS_HOME, platform: 'darwin' }));
  assert.equal(sw.outcome, 'refused');
  assert.equal(sw.because, 'DeepSeek is not available in Kosmos yet');
  assert.equal(fs.readFileSync(jobfix.jobPath(name), 'utf8'), before, 'the job changed');
  assert.equal(store.readProfile(name).provider, 'anthropic');
});

test('switch ON: claude -> DeepSeek runs on the named account, records it for Repair; DeepSeek -> DeepSeek is refused', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, () => {
  const name = born('c7206-on', null, 'anthropic');
  const sw = withSwitch(true, () => create.setProvider(name, 'deepseek', { ...BINS, accountDir: DS_HOME, pickedByPerson: true, platform: 'darwin' }));
  assert.equal(sw.outcome, 'created', sw.because);
  const job = create.readJob(name);
  assert.equal(job.runner, 'claude');
  assert.equal(job.configDir, DS_HOME, 'the vendor account folder is the agent\'s CLAUDE_CONFIG_DIR');
  assert.equal(create.jobProvider(job), 'deepseek');
  const prof = store.readProfile(name);
  assert.equal(prof.provider, 'deepseek');
  assert.equal(prof.vendorAccount, DS_HOME, 'Repair would rebuild it without its account');
  const again = withSwitch(true, () => create.setProvider(name, 'deepseek', { ...BINS, accountDir: DS_HOME, platform: 'darwin' }));
  assert.equal(again.outcome, 'refused');
  assert.match(again.because, /already runs on DeepSeek/);
});

test('switch ON: a switch to DeepSeek needs a known, usable account; never Windows; refusals change nothing', () => {
  const name = born('c7206-refuse', null, 'anthropic');
  const before = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  withSwitch(true, () => {
    const none = create.setProvider(name, 'deepseek', { ...BINS, platform: 'darwin' });
    assert.match(none.because, /pick which DeepSeek account/);
    const unknown = create.setProvider(name, 'deepseek', { ...BINS, accountDir: nodePath.join(HOME, '.kosmos-deepseek-nope'), platform: 'darwin' });
    assert.equal(unknown.outcome, 'refused');
    const claudeDir = create.setProvider(name, 'deepseek', { ...BINS, accountDir: CLAUDE_HOME, platform: 'darwin' });
    assert.equal(claudeDir.outcome, 'refused', 'a Claude folder was taken as a DeepSeek account');
    const win = create.setProvider(name, 'deepseek', { ...BINS, accountDir: DS_HOME, platform: 'win32' });
    assert.equal(win.because, 'DeepSeek is not available in Kosmos yet', 'Windows, whose launch does not point at a vendor');
  });
  assert.equal(fs.readFileSync(jobfix.jobPath(name), 'utf8'), before, 'a refusal changed the job');
});

test('a DeepSeek agent\'s model is its account\'s: a model change is refused', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, () => {
  const name = born('c7206-model', DS_HOME, 'deepseek');
  const r = create.setModel(name, 'claude-opus-5', { ...BINS, platform: 'darwin' });
  assert.equal(r.outcome, 'refused');
  assert.match(r.because, /is on DeepSeek, which runs the model its DeepSeek account names/);
});

test('Repair rebuilds a lost DeepSeek job on its recorded account, and refuses one whose account it does not know', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, () => {
  const register = require('./register');
  create.setRunner(() => ({ ok: true, stdout: '' })); create.setDryRun(false);
  require('../test-support/compat-switch').set(true);
  try {
    for (const [n, prof] of [['c7206-rep-known', { provider: 'deepseek', vendorAccount: DS_HOME }], ['c7206-rep-unknown', { provider: 'deepseek' }]]) {
      fs.mkdirSync(create.workerDir(n), { recursive: true });
      fs.writeFileSync(nodePath.join(create.workerDir(n), 'CLAUDE.md'), '# brief\n');
      store.writeProfile(n, prof);
      require('./liveness').seen(n);
    }
    const out = register.repair({ platform: 'darwin' });
    const k = (out.results || []).find((x) => x.name === 'c7206-rep-known');
    const u = (out.results || []).find((x) => x.name === 'c7206-rep-unknown');
    assert.ok(k && u, 'repair did not see both: ' + JSON.stringify(out));
    const job = create.readJob('c7206-rep-known');
    assert.ok(job, 'repair wrote no job: ' + JSON.stringify(k));
    assert.equal(job.runner, 'claude');
    assert.equal(job.configDir, DS_HOME, 'rebuilt without its account, it would be a Claude agent on the default account');
    assert.equal(u.ok, false);
    assert.match(String(u.because), /runs on DeepSeek and Kosmos does not know which DeepSeek account/);
    assert.equal(create.readJob('c7206-rep-unknown'), null, 'an agent with no recorded account was rebuilt anyway');
  } finally {
    create.setRunner(null);
    require('../test-support/compat-switch').set(false);
  }
});

test('1b review 1: with the switch OFF, Repair does not rebuild a DeepSeek agent (it would launch with the key)', () => {
  const register = require('./register');
  create.setRunner(() => ({ ok: true, stdout: '' })); create.setDryRun(false);
  try {
    const n = 'c7206-rep-off';
    fs.mkdirSync(create.workerDir(n), { recursive: true });
    fs.writeFileSync(nodePath.join(create.workerDir(n), 'CLAUDE.md'), '# brief\n');
    store.writeProfile(n, { provider: 'deepseek', vendorAccount: DS_HOME });
    require('./liveness').seen(n);
    const out = withSwitch(false, () => register.repair({ platform: 'darwin' }));
    const r = (out.results || []).find((x) => x.name === n);
    assert.ok(r, 'repair did not see it: ' + JSON.stringify(out));
    assert.equal(r.ok, false);
    assert.match(String(r.because), /DeepSeek is not available in Kosmos yet/);
    assert.equal(create.readJob(n), null, 'a DeepSeek agent was rebuilt with the switch off');
  } finally { create.setRunner(null); }
});

test('1b review 1: an account move keeps the provider: DeepSeek between DeepSeek accounts only, never Claude onto one', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, () => {
  const DS2 = nodePath.join(HOME, '.kosmos-deepseek-two');
  compat.storeAccount(DS2, { vendor: 'deepseek', model: 'deepseek-reasoner', key: 'sk-deepseek-second-0123456789' });
  const ds = born('c7206-move-ds', DS_HOME, 'deepseek');
  store.writeProfile(ds, { provider: 'deepseek', vendorAccount: DS_HOME });
  const cl = born('c7206-move-cl', null, 'anthropic');
  withSwitch(true, () => {
    const moved = create.setAccount(ds, DS2, { ...BINS, platform: 'darwin' });
    assert.equal(moved.outcome, 'created', moved.because);
    assert.equal(create.readJob(ds).configDir, DS2);
    assert.equal(store.readProfile(ds).vendorAccount, DS2, 'Repair would rebuild it on the old account');
    const toClaude = create.setAccount(ds, CLAUDE_HOME, { ...BINS, platform: 'darwin' });
    assert.equal(toClaude.outcome, 'refused');
    assert.match(toClaude.because, /runs on DeepSeek; to move it to another provider, switch its provider/);
    const toDefault = create.setAccount(ds, '', { ...BINS, platform: 'darwin' });
    assert.equal(toDefault.outcome, 'refused', 'the default (Claude) account is another provider too');
    const claudeOnto = create.setAccount(cl, DS2, { ...BINS, platform: 'darwin' });
    assert.equal(claudeOnto.outcome, 'refused');
    assert.match(claudeOnto.because, /runs on Claude; to move it to DeepSeek, switch its provider/);
  });
  assert.equal(create.readJob(ds).configDir, DS2, 'a refused move changed the job');
  const off = withSwitch(false, () => create.setAccount(ds, DS_HOME, { ...BINS, platform: 'darwin' }));
  assert.equal(off.because, 'DeepSeek is not available in Kosmos yet', 'a move between DeepSeek accounts with the switch off');
});

/* Real cards from the board's own snapshot (fixture-discipline: no card is built by hand), for the agents above,
   whose launch jobs are real; the pane source is test-support/fleet's. */
function cardsFor(states) {
  const fleet = require('../test-support/fleet');
  const board = fleet.install(Object.entries(states).map(([sn, [state, displayName]]) => fleet.agent(sn, { state, runner: 'claude', displayName })));
  try {
    const agents = require('./status').snapshot().agents;
    return Object.fromEntries(Object.keys(states).map((sn) => [sn, agents.find((c) => c && c.sessionName === sn)]));
  } finally { board.restore(); }
}

test('#9760 piece 1b: an AWS Bedrock agent\'s refused sign-in names AWS and its AWS profile on this computer, never a key or a Kosmos sign-in', () => {
  const { accountProblemOf } = require('./accountproblem');
  const failing = cardsFor({ [BR]: ['auth_failed', 'Bea'], [DS]: ['auth_failed', 'Dee'] });
  assert.ok(failing[BR] && failing[DS], 'PRE-CONTROL: the board gave no card for the agents');
  const auth = accountProblemOf(failing[BR]);
  assert.equal(auth.provider, 'AWS Bedrock');
  assert.match(auth.text, /Bea cannot reach AWS Bedrock with its AWS profile/);
  assert.match(auth.text, /aws sso login/);
  assert.doesNotMatch(auth.text, /key|Sign in again|Claude/, auth.text);
  // CONTROL: DeepSeek on the same arm still names its key.
  assert.match(accountProblemOf(failing[DS]).text, /Dee's DeepSeek key is no longer accepted/);
  // At a limit: AWS has no credits to add, so the card says AWS is limiting it; DeepSeek's still says credits.
  const limited = cardsFor({ [BR]: ['rate_limited', 'Bea'], [DS]: ['rate_limited', 'Dee'] });
  const lim = accountProblemOf(limited[BR]);
  assert.ok(lim, 'a limited Bedrock agent gave no problem');
  assert.equal(lim.provider, 'AWS Bedrock');
  assert.match(lim.text, /AWS is limiting it/);
  assert.doesNotMatch(lim.text, /credits/, lim.text);
  assert.match(accountProblemOf(limited[DS]).text, /DeepSeek usage limit/, 'CONTROL: DeepSeek keeps its own limit words');
  assert.doesNotMatch(accountProblemOf(limited[DS]).text, /AWS/, 'CONTROL: DeepSeek was given the AWS words');
});

test('#9760 piece 1b: a Bedrock inference-profile id reads as its Claude model; anything else after the prefix is not named Claude', () => {
  const status = require('./status');
  assert.equal(status.modelDisplayName('us.anthropic.claude-sonnet-5-5'), 'Claude Sonnet 5.5');
  assert.equal(status.modelDisplayName('eu.anthropic.claude-opus-5-5'), 'Claude Opus 5.5');
  assert.equal(status.modelDisplayName('us.anthropic.claude-sonnet-5-5-v1:0'), 'Claude Sonnet 5.5', 'the -v1:0 version suffix');
  assert.equal(status.modelDisplayName('global.anthropic.claude-haiku-5-5'), status.modelDisplayName('claude-haiku-5-5'));
  assert.doesNotMatch(status.modelDisplayName('us.anthropic.titan-x'), /Claude/, 'a non-Claude id behind the prefix was named Claude');
});

test('#9760: a Bedrock inference-profile id has its Claude model\'s memory size, so the agent\'s memory is not Unknown', () => {
  const status = require('./status');
  const plain = status.limitFor('claude-sonnet-5-5');
  assert.ok(plain && plain.limit > 0, 'CONTROL: the plain Claude id has a memory size');
  assert.deepEqual(status.limitFor('us.anthropic.claude-sonnet-5-5'), plain);
  assert.deepEqual(status.limitFor('eu.anthropic.claude-sonnet-5-5-v1:0'), plain, 'the -v1:0 version suffix');
  assert.deepEqual(status.limitFor('us.anthropic.claude-haiku-5-5'), status.limitFor('claude-haiku-5-5'));
  assert.equal(status.limitFor('us.anthropic.titan-x'), null, 'a non-Claude id behind the prefix was given a Claude size');
});

test('a DeepSeek agent\'s problems name DeepSeek and its key, never a Claude sign-in; a Claude agent is unchanged', () => {
  const { accountProblemOf } = require('./accountproblem');
  const failing = cardsFor({ [DS]: ['auth_failed', 'Dee'], [CL]: ['auth_failed', 'Cee'] });
  const limited = cardsFor({ [DS]: ['rate_limited', 'Dee'] });
  assert.ok(failing[DS] && failing[CL] && limited[DS], 'PRE-CONTROL: the board gave no card for the agents');
  const auth = accountProblemOf(failing[DS]);
  assert.equal(auth.provider, 'DeepSeek');
  assert.match(auth.text, /Dee's DeepSeek key is no longer accepted/);
  assert.doesNotMatch(auth.text, /Claude|Sign in again/);
  const limit = accountProblemOf(limited[DS]);
  assert.match(limit.text, /DeepSeek usage limit/);
  assert.doesNotMatch(limit.summary, /Claude/);
  // CONTROL: a Claude agent still reads as Claude.
  const claudeAuth = accountProblemOf(failing[CL]);
  assert.equal(claudeAuth.provider, 'Claude');
  assert.match(claudeAuth.text, /Claude sign-in has stopped working/);
});

test('the setup guide masks a DeepSeek account\'s key by value', () => {
  const held = require('./knownsecrets').collect({ home: HOME });
  assert.ok(held.includes('sk-deepseek-0123456789abcdef'), 'the DeepSeek key is not among the known secrets');
});

test('1b review 2: a switch onto Qwen still writes its codex trust entry; a switch onto DeepSeek writes no codex config', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, (t) => {
  // The Qwen account block runs only out of dry-run (earlier tests' setRunner(null) turns dry-run back on).
  create.setRunner(() => ({ ok: true, stdout: '' })); create.setDryRun(false);
  t.after(() => create.setRunner(null));
  const qwen = require('./qwenaccounts');
  const qdir = nodePath.join(HOME, qwen.DIR_PREFIX + 'trust7206');
  qwen.storeEndpoint(qdir, { baseUrl: 'http://localhost:11434/v1', model: 'kosmos-qwen2.5-7b-16k:latest', contextWindow: 16384 });
  const toQwen = born('c7206-trust-qwen', null, 'anthropic');
  const codexBin = nodePath.join(BIN, 'codex');
  fs.writeFileSync(codexBin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const q = create.setProvider(toQwen, 'alibaba', { ...BINS, codexBin, accountDir: qdir, platform: 'darwin' });
  assert.equal(q.outcome, 'created', q.because);
  const qcfg = nodePath.join(qdir, 'config.toml');
  assert.ok(fs.existsSync(qcfg) && fs.readFileSync(qcfg, 'utf8').includes(fs.realpathSync(create.workerDir(toQwen)))   /* the trust file holds the real path (/private/var) */, 'the Qwen switch lost its codex trust entry');

  const DS3 = nodePath.join(HOME, '.kosmos-deepseek-trust');
  compat.storeAccount(DS3, { vendor: 'deepseek', model: 'deepseek-chat', key: 'sk-deepseek-trust-0123456789' });
  const toDs = born('c7206-trust-ds', null, 'anthropic');
  const d = withSwitch(true, () => create.setProvider(toDs, 'deepseek', { ...BINS, accountDir: DS3, platform: 'darwin' }));
  assert.equal(d.outcome, 'created', d.because);
  assert.equal(fs.existsSync(nodePath.join(DS3, 'config.toml')), false, 'a codex config was written into a DeepSeek (Claude Code) folder');
});

test('#7206 2a review 5: under DeepSeek\'s switch, a switch to GLM is refused in GLM\'s name and changes nothing; GLM\'s own switch is the control', { skip: skipOnWin32('Kosmos refuses DeepSeek, GLM and Qwen agents on Windows (checked in this file), so it drives the macOS arm on purpose (platform darwin), which reads its job from the plist and judges its runners by the POSIX check; on a Windows host the job fixture keeps a Scheduled Task and the runner stubs are Windows ones, so that arm finds neither') }, (t) => {
  /* Out of dry-run, as the file's other late tests: earlier tests' setRunner(null) turns it back on, and in dry-run the
     account step is skipped, so the control would prove nothing (review 7 found it). */
  create.setRunner(() => ({ ok: true, stdout: '' })); create.setDryRun(false);
  t.after(() => create.setRunner(null));
  const sw = require('../test-support/compat-switch');
  const GLM_HOME = nodePath.join(HOME, '.kosmos-glm-work');
  compat.storeAccount(GLM_HOME, { vendor: 'glm', model: 'glm-5.3', key: 'zai-create-key-0123456789' });
  const name = born('c7206-glmoff', null, 'anthropic');
  const before = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  try {
    const off = withSwitch(true, () => create.setProvider(name, 'glm', { ...BINS, accountDir: GLM_HOME, platform: 'darwin' }));
    assert.deepEqual([off.outcome, off.because], ['refused', 'Z.ai GLM is not available in Kosmos yet'], 'GLM was taken under DeepSeek\'s switch');
    assert.equal(fs.readFileSync(jobfix.jobPath(name), 'utf8'), before, 'the job changed');
    sw.setVendor('glm', true);
    const on = create.setProvider(name, 'glm', { ...BINS, accountDir: GLM_HOME, pickedByPerson: true, platform: 'darwin' });
    /* CONTROL (review 7): with its own switch on, the switch is made, onto the GLM account. */
    assert.equal(on.outcome, 'created', 'CONTROL: GLM was not switched to with its own switch on: ' + on.because);
    const job = create.readJob(name);
    assert.deepEqual([job.runner, job.configDir, create.jobProvider(job)], ['claude', GLM_HOME, 'glm'], 'CONTROL: the job does not run on the GLM account');
  } finally { sw.setVendor('glm', false); }
});
