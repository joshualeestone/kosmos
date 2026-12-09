'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10588: create.teamCanStart, asked by the team step's name check before the team's project is made. It
 * refuses what the lead's own create would refuse, in the same words: an account that cannot be used, and a
 * runner this computer does not have. The route test (server.team-nothing-left-10588.test.js) runs under DRY_RUN,
 * where the runner is never looked for, so the runner arm is proved here with DRY_RUN off. Each refusal is held
 * against the lead's real create on the same computer, so the two cannot drift apart.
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
const leadCreate = async (name) => {
  const gate = await create.accountConnectable({ provider: 'anthropic' });
  if (!gate.ok) return gate.because;
  // The lead's create on the same computer: the same Claude Code the check read, and a fake tmux (never the real one).
  const out = create.createAgent({ name, role: 'pm', provider: 'anthropic', claudeBin: process.env.AGENT_WORKFORCE_CLAUDE_BIN,
    tmuxBin: path.join(__dirname, '..', 'test-support', 'fake-tmux.sh'), codexBin: '/nonexistent-codex' });
  return out.outcome === create.OUTCOME.REFUSED ? out.because : null;
};

test('no Claude account: refused, with the sentence the lead\'s create gives', async () => {
  signOut(); process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB;
  const r = await create.teamCanStart({ provider: 'anthropic' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'account_unusable');
  assert.equal(r.because, await leadCreate('nolead'));
});

test('an account but no Claude Code: refused, with the sentence the lead\'s create gives', async () => {
  signIn(); process.env.AGENT_WORKFORCE_CLAUDE_BIN = MISSING;
  try {
    const r = await create.teamCanStart({ provider: 'anthropic' });
    assert.equal(r.ok, false);
    assert.match(r.because, /could not find Claude Code on this computer/);
    const lead = await leadCreate('nocode');
    assert.ok(lead && lead.startsWith(r.because.replace(/\.$/, '')), `the lead's create said: ${lead}`);
  } finally { process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB; signOut(); }
});

test('control: an account and Claude Code: yes, and the lead\'s create is not refused either', async () => {
  signIn(); process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB;
  try {
    assert.deepEqual(await create.teamCanStart({ provider: 'anthropic' }), { ok: true });
    assert.equal(await leadCreate('canstart'), null);
  } finally { signOut(); }
});

test('a provider create does not know, and Meta (no program looked for), are not refused here', async () => {
  signIn(); process.env.AGENT_WORKFORCE_CLAUDE_BIN = MISSING;
  try {
    assert.deepEqual(await create.teamCanStart({ provider: 'no-such-vendor' }), { ok: true });
    assert.deepEqual(await create.teamCanStart({ provider: 'meta' }), { ok: true });
  } finally { process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB; signOut(); }
});
