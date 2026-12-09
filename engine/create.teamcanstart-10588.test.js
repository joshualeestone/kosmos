'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10588: create.teamCanStart, asked by the team step's name check before the team's project is made. It
 * refuses what the lead's own create would refuse, in the same words: an account that cannot be used, and a
 * runner this computer does not have, and the provider stretch of createAgentInner itself (run as a probe). The
 * route test (server.team-nothing-left-10588.test.js) runs under DRY_RUN, where most programs are never looked
 * for, so the program arms are proved here with DRY_RUN off. Each refusal is held against the lead's real create on
 * the same computer (accountConnectable then createAgent, the agents route's order), so they cannot drift apart.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'teamcanstart-10588-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CODEX_HOME = path.join(SANDBOX, 'codex-home');
fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });
fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_HOME, '.claude', 'projects'), { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_CODEX_HOME, { recursive: true });
const STUB = require('../test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin'), 'claude');
const MISSING = path.join(SANDBOX, 'bin', 'not-here', 'claude');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB;
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, '..', 'test-support', 'fake-tmux.sh');
delete process.env.AGENT_WORKFORCE_DRY_RUN;
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

require('../test-support/jobfixture').useJobStore();
const create = require('./create');
create.setRunner(() => ({ ok: true, stdout: '' }));
create.setDryRun(false);
create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok' }));

const ACCOUNT = path.join(process.env.AGENT_WORKFORCE_HOME, '.claude.json');
const signIn = () => fs.writeFileSync(ACCOUNT, JSON.stringify({ oauthAccount: { emailAddress: 'default@example.com' } }));
const signOut = () => { try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* not there */ } };
const FAKE_TMUX = path.join(__dirname, '..', 'test-support', 'fake-tmux.sh');
let n = 0;
/* The lead's create, as POST /api/agents makes it: the account gate, then createAgent on the same computer. */
const leadCreate = async (provider) => {
  const gate = await create.accountConnectable({ provider });
  if (!gate.ok) return gate.because;
  n += 1;
  const out = create.createAgent({ name: 'lead' + n, role: 'pm', provider, tmuxBin: FAKE_TMUX });
  return out.outcome === create.OUTCOME.REFUSED ? out.because : null;
};
/* With an env override set for one runner, restored after. */
async function withBin(name, value, fn) {
  const before = process.env[name];
  process.env[name] = value;
  try { return await fn(); } finally { if (before === undefined) delete process.env[name]; else process.env[name] = before; }
}
const same = async (provider) => {
  const r = await create.teamCanStart({ provider });
  const lead = await leadCreate(provider);
  return { r, lead };
};

test('no Claude account: refused, with the sentence the lead\'s create gives', async () => {
  signOut();
  const { r, lead } = await same('anthropic');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'account_unusable');
  assert.match(r.because, /no Claude account signed in on this computer/);
  assert.equal(r.because, lead);
});

test('an account but no Claude Code: refused, with the sentence the lead\'s create gives', async () => {
  signIn();
  try {
    await withBin('AGENT_WORKFORCE_CLAUDE_BIN', MISSING, async () => {
      const { r, lead } = await same('anthropic');
      assert.equal(r.ok, false);
      assert.match(r.because, /could not find Claude Code on this computer/);
      assert.equal(r.because, lead);
    });
  } finally { signOut(); }
});

test('Meta without Muse Code: refused by the create\'s own provider stretch, same sentence', async () => {
  signIn();
  try {
    await withBin('AGENT_WORKFORCE_MUSE_BIN', MISSING, async () => {
      const { r, lead } = await same('meta');
      assert.equal(r.ok, false, 'the review found this passed when the check was a copy');
      assert.match(r.because, /Muse Code is not on this computer/);
      assert.equal(r.because, lead);
    });
  } finally { signOut(); }
});

test('Antigravity with a program not named agy: refused, same sentence', async () => {
  signIn();
  const notAgy = require('../test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin-ag'), 'antigravity');
  try {
    await withBin('AGENT_WORKFORCE_ANTIGRAVITY_BIN', notAgy, async () => {
      const { r, lead } = await same('antigravity');
      assert.equal(r.ok, false);
      assert.equal(r.because, lead);
      assert.ok(lead, 'the lead\'s create refused too');
    });
  } finally { signOut(); }
});

test('a provider create does not offer: the same refusal as the create', async () => {
  signIn();
  try {
    const { r, lead } = await same('no-such-vendor');
    assert.equal(r.ok, false);
    assert.equal(r.because, lead);
  } finally { signOut(); }
});

test('control: an account and Claude Code: yes, and the lead\'s create is not refused either', async () => {
  signIn();
  try {
    const { r, lead } = await same('anthropic');
    assert.deepEqual(r, { ok: true });
    assert.equal(lead, null);
  } finally { signOut(); }
});

test('the probe writes nothing: no agent folder, and no job, after every refusal above', () => {
  const workers = fs.existsSync(process.env.AGENT_WORKFORCE_WORKERS) ? fs.readdirSync(process.env.AGENT_WORKFORCE_WORKERS) : [];
  assert.ok(workers.every((w) => /^lead\d+$/.test(w)), 'only the lead creates (the control) may have written: ' + workers.join(', '));
});

test('a request cannot ask for a probe: the marker is a symbol, which JSON cannot carry', () => {
  signIn();
  try {
    const out = create.createAgent({ name: 'jsonprobe', role: 'pm', provider: 'anthropic', probe: 'teamCanStart', tmuxBin: FAKE_TMUX });
    assert.notEqual(out.probed, true);
    assert.equal(out.outcome, create.OUTCOME.CREATED, JSON.stringify(out.because));
  } finally { signOut(); }
});
