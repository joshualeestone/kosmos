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
/* kosmos#10594: the real create these arms compare with asks who is already running (status.paneRoster) before it
   makes anything. Here that listing is fake-tmux.sh, which Windows cannot run by its shebang line, so the create refused
   early there ("we could not check which agents are already running") and four arms were skipped. On Windows the
   listing is the pane-source seam instead, answering the same empty roster fake-tmux gives here (no agent running), the
   way the other create tests drive their Windows arm (engine/create.apostrophe-8784.test.js). The job itself goes to
   jobfixture's stand-in Task Scheduler (useJobStore above), so no real task is made. */
if (process.platform === 'win32') require('./status').setPaneSource(() => '');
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
      /* Meta is offered only where musestatus enables it (a Mac, or Windows with its switch); elsewhere the create's
         provider stretch refuses it as a provider this computer does not offer. Either way the check says what the
         create says (CI's Linux and Windows runners, PR #10593). */
      if (require('./musestatus').enabled(process.platform)) assert.match(r.because, /Muse Code is not on this computer/);
      else assert.equal(r.because, 'pick a provider from the list');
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

/* Every file and folder in the sandbox (the workers, the jobs, the data store, events, the home), with its size and
   modified time, so any write a check makes shows as a difference. */
function snapshot(dir = SANDBOX, out = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const st = fs.lstatSync(p);
    out.set(p, `${e.isDirectory() ? 'd' : 'f'}:${st.size}:${st.mtimeMs}`);
    if (e.isDirectory()) snapshot(p, out);
  }
  out.set(dir, `d:${fs.lstatSync(dir).mtimeMs}`);
  return out;
}

test('the check writes nothing anywhere: the whole sandbox is the same after refusing and passing checks', async () => {
  signIn();   // written before the snapshot, so the account file is part of the before
  try {
    const before = snapshot();
    assert.ok(before.size > 5, 'the snapshot read the sandbox');
    const refusals = [];
    await withBin('AGENT_WORKFORCE_MUSE_BIN', MISSING, async () => { refusals.push(await create.teamCanStart({ provider: 'meta' })); });
    await withBin('AGENT_WORKFORCE_CLAUDE_BIN', MISSING, async () => { refusals.push(await create.teamCanStart({ provider: 'anthropic' })); });
    refusals.push(await create.teamCanStart({ provider: 'no-such-vendor' }));
    assert.ok(refusals.every((r) => r.ok === false), 'each of these is a refusal: ' + JSON.stringify(refusals));
    assert.deepEqual(await create.teamCanStart({ provider: 'anthropic' }), { ok: true });
    const after = snapshot();
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter((k) => before.get(k) !== after.get(k));
    assert.deepEqual(changed, [], 'a check wrote these');
  } finally { signOut(); }
});

test('control for the snapshot: a real create in the same sandbox does show as a difference', async () => {
  signIn();
  try {
    const before = snapshot();
    assert.equal(await leadCreate('anthropic'), null);
    const after = snapshot();
    assert.ok([...after.keys()].some((k) => before.get(k) !== after.get(k)), 'the snapshot cannot see a write');
  } finally { signOut(); }
});

test('a refusal that is not the account carries no account code', async () => {
  signIn();
  try {
    await withBin('AGENT_WORKFORCE_MUSE_BIN', MISSING, async () => {
      const r = await create.teamCanStart({ provider: 'meta' });
      assert.equal(r.ok, false);
      assert.equal(r.code, undefined);
    });
  } finally { signOut(); }
});

test('a request cannot ask for a probe: the marker is a symbol, which JSON cannot carry', () => {
  signIn();
  try {
    const out = create.createAgent({ name: 'jsonprobe', role: 'pm', provider: 'anthropic', probe: 'teamCanStart', tmuxBin: FAKE_TMUX });
    assert.notEqual(out.probed, true);
    assert.equal(out.outcome, create.OUTCOME.CREATED, JSON.stringify(out.because));
  } finally { signOut(); }
});
