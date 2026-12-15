'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9374: an agent started on a person's own older Codex (npm or Homebrew) before Kosmos's pinned Codex was
 * installed beside it is restarted, at its next idle point, onto the pin, but ONLY when its model is one that older
 * Codex refuses (gpt-6-astra on 0.149.1, measured). An agent on a model the older Codex runs (gpt-5.6-sol, the control),
 * on the provider's default, on the managed Codex, or on a Codex whose version cannot be read is left alone: a restart
 * starts the conversation over.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/* Sandbox every root before any require (CLAUDE.md rule 2). */
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runnerrestart-9374-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
// create.setRunnerBin is exercised against a real launch job, so its roots are sandboxed too (create.compat-7206's set).
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(SANDBOX, 'launch', 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
for (const d of ['home', 'workers', 'launch', 'data']) fs.mkdirSync(path.join(SANDBOX, d), { recursive: true });
const test = require('node:test');
test.after(() => { require('../test-support/remove-tree').removeTree(SANDBOX); });
const assert = require('node:assert/strict');
const rr = require('./runnerrestart');
const runners = require('./runners');

const DIR = path.join(path.sep, 'k', 'runners', 'openai');
const MANAGED = path.join(DIR, 'codex');
const NPM = '/opt/homebrew/bin/codex';
const NATIVE = '/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex';

const fleet = require('../test-support/fleet');
const codex = (name, state) => fleet.agent(name, { state, runner: 'codex', command: 'node', screen: state === 'idle' ? '› Ask Codex to do anything' : undefined });
function cards(specs) {
  const f = fleet.install(specs);
  try { return f.agents; } finally { fleet.restore(); }
}
const pick = (list, n) => { const c = list.find((a) => String(a.sessionName).startsWith(n)); assert.ok(c, `the fleet has no card for ${n}`); return c; };
const IDLE = cards([codex('alpha', 'idle'), codex('beta', 'idle')]);
const ALPHA = pick(IDLE, 'alpha'); const BETA = pick(IDLE, 'beta');
const ALPHA_BUSY = pick(cards([codex('alpha', 'working')]), 'alpha');
const idle = (c) => require('./agentnudge').nudgeableCard(c);

/** Panes and a process table. Each agent: { card, bin: 'npm' | 'managed' | <path>, shell, pid } (the npm launcher
    starts the native codex as its child, as /opt/homebrew/bin/codex does). */
function world(agents, base = 2000) {
  const panes = new Map(); const procs = new Map();
  let pid = base;
  for (const a of agents) {
    const lead = pid++;
    panes.set(a.card.target || a.card.session, lead);
    let runs = lead;
    if (a.bin === 'managed') procs.set(lead, { ppid: 1, ageSec: 3600, command: `${MANAGED} --dangerously-bypass-approvals-and-sandbox` });
    else if (!a.bin || a.bin === 'npm') {
      procs.set(lead, { ppid: 1, ageSec: 3600, command: `node ${NPM} --dangerously-bypass-approvals-and-sandbox` });
      runs = pid++;
      procs.set(runs, { ppid: lead, ageSec: 3600, command: `${NATIVE} --dangerously-bypass-approvals-and-sandbox` });
    } else procs.set(lead, { ppid: 1, ageSec: 3600, command: `${a.bin} --dangerously-bypass-approvals-and-sandbox` });
    if (a.shell) procs.set(pid++, { ppid: runs, ageSec: 5, command: '/bin/zsh -c make test' });
    if (a.server) procs.set(pid++, { ppid: runs, ageSec: 3000, command: '/usr/local/bin/node /tools/some-mcp-server.js' });
  }
  return { panes, procs };
}

function opts(over = {}) {
  const restarted = []; const repointed = [];
  const models = over.models || { [ALPHA.sessionName]: 'gpt-6-astra' };
  const w = world(over.agents || [{ card: ALPHA }]);
  const o = Object.assign({
    roster: () => [ALPHA],
    isIdle: idle,
    seenIdle: new Set(),
    tried: new Map(),
    allowed: () => true,
    pinned: () => ({ dir: DIR, version: '0.169.0', bin: MANAGED }),
    repoint: (s, bin) => { repointed.push([s, bin, restarted.length]); return { ok: true }; },
    modelOf: (s) => (Object.prototype.hasOwnProperty.call(models, s) ? models[s] : null),
    versionOf: (bin) => (bin === NPM ? '0.149.1' : null),
    canRun: runners.codexCanRun,
    panes: () => w.panes,
    procs: () => w.procs,
    reread: async () => ({ panes: w.panes, procs: w.procs }),
    // As remove.restartAsync: beforeSteps runs after its checks, and a refusal from it is the answer.
    restart: async (s, ro) => { const stop = ro && ro.beforeSteps ? ro.beforeSteps() : null; if (stop) return stop; restarted.push(s); return { outcome: 'restarted' }; },
    RESTARTED: 'restarted',
  }, over);
  return { o, restarted, repointed };
}
async function twice(o) { await rr.legacyPassOnce(o); return rr.legacyPassOnce(o); }

test('an agent on gpt-6-astra running a person\'s Codex 0.149.1 is pointed at the pinned Codex, then restarted at its second idle pass, once', async () => {
  const { o, restarted, repointed } = opts();
  assert.deepEqual(await rr.legacyPassOnce(o), [{ session: ALPHA.sessionName, act: 'not-idle' }]);
  assert.deepEqual(restarted, []);
  assert.deepEqual(await rr.legacyPassOnce(o), [{ session: ALPHA.sessionName, act: 'restarted', because: null }]);
  assert.deepEqual(restarted, [ALPHA.sessionName]);
  assert.deepEqual(repointed, [[ALPHA.sessionName, MANAGED, 0]], 'the job is pointed at the pin BEFORE the restart');
  assert.deepEqual(await rr.legacyPassOnce(o), [{ session: ALPHA.sessionName, act: 'tried' }]);
  assert.equal(restarted.length, 1);
});

test('CONTROL: the same agent on gpt-5.6-sol, a model 0.149.1 runs, is left alone', async () => {
  const { o, restarted } = opts({ models: { [ALPHA.sessionName]: 'gpt-5.6-sol' } });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'runs-model' }]);
  assert.deepEqual(restarted, []);
});

test('the provider\'s default model (no model on the job) is left alone', async () => {
  const { o, restarted } = opts({ models: {} });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'runs-model' }]);
  assert.deepEqual(restarted, []);
});

test('only the stuck agent of two is restarted', async () => {
  const { o, restarted } = opts({
    roster: () => [ALPHA, BETA],
    agents: [{ card: ALPHA }, { card: BETA }],
    models: { [ALPHA.sessionName]: 'gpt-5.6-sol', [BETA.sessionName]: 'gpt-6-astra' },
  });
  const acts = await twice(o);
  assert.deepEqual(acts, [{ session: ALPHA.sessionName, act: 'runs-model' }, { session: BETA.sessionName, act: 'restarted', because: null }]);
  assert.deepEqual(restarted, [BETA.sessionName]);
});

test('an agent on the managed Codex is not this pass\'s (the upgrade sweep owns it)', async () => {
  const { o, restarted } = opts({ agents: [{ card: ALPHA, bin: 'managed' }], versionOf: () => '0.149.1' });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'no-other-codex' }]);
  assert.deepEqual(restarted, []);
});

test('a bare `codex` on the command line is never read for a version (it would resolve against the board\'s folder)', async () => {
  const asked = [];
  const { o, restarted } = opts({ agents: [{ card: ALPHA, bin: 'codex' }], versionOf: (b) => { asked.push(b); return '0.149.1'; } });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'unreadable' }]);
  assert.deepEqual(asked, []);
  assert.deepEqual(restarted, []);
});

test('an agent that cannot be stuck is never read for a version, and a new-enough Codex never reads pin-too-old', async () => {
  const asked = [];
  const a = opts({ models: { [ALPHA.sessionName]: 'gpt-5.6-sol' }, versionOf: (b) => { asked.push(b); return null; } });
  assert.deepEqual(await twice(a.o), [{ session: ALPHA.sessionName, act: 'runs-model' }]);
  assert.deepEqual(asked, [], 'an unlisted model needs no version');
  const b = opts({ versionOf: () => '0.170.0', pinned: () => ({ dir: DIR, version: '0.150.0', bin: MANAGED }) });
  assert.deepEqual(await twice(b.o), [{ session: ALPHA.sessionName, act: 'runs-model' }]);
});

test('a Codex whose version cannot be read is left alone, and said', async () => {
  const { o, restarted } = opts({ versionOf: () => null });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'unreadable' }]);
  assert.deepEqual(restarted, []);
});

test('a pin that cannot run the model either restarts nobody', async () => {
  const { o, restarted } = opts({ pinned: () => ({ dir: DIR, version: '0.150.0', bin: MANAGED }) });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'pin-too-old' }]);
  assert.deepEqual(restarted, []);
});

test('no pinned Codex in place: the pass does nothing', async () => {
  for (const pinned of [() => null, () => ({ dir: DIR, version: null, bin: MANAGED }), () => ({ dir: [], version: '0.169.0', bin: MANAGED }), () => ({ dir: DIR, version: '0.169.0', bin: '' }), () => { throw new Error('x'); }]) {
    const { o, restarted } = opts({ pinned });
    assert.deepEqual(await twice(o), []);
    assert.deepEqual(restarted, []);
  }
});

test('a shell job under the native codex holds the restart; a long-lived non-shell child does not', async () => {
  const a = opts({ agents: [{ card: ALPHA, shell: true }] });
  assert.deepEqual(await twice(a.o), [{ session: ALPHA.sessionName, act: 'has-job' }]);
  assert.deepEqual(a.restarted, []);
  const b = opts({ agents: [{ card: ALPHA, server: true }] });
  assert.deepEqual(await twice(b.o), [{ session: ALPHA.sessionName, act: 'restarted', because: null }]);
});

test('a card gone busy on the fresh read, live execution off, a move holding it, or a changed process each hold it', async () => {
  let n = 0;
  const busy = opts({ roster: () => (n++ < 2 ? [ALPHA] : [ALPHA_BUSY]) });
  // pass 1 reads the roster once (not idle yet); pass 2 reads it for the pass, then fresh: busy.
  assert.deepEqual(await twice(busy.o), [{ session: ALPHA.sessionName, act: 'not-idle' }]);
  assert.deepEqual(busy.restarted, []);
  const off = opts({ allowed: () => false });
  assert.deepEqual(await twice(off.o), []);
  assert.deepEqual(off.restarted, []);
  const held = opts({ heldByMove: () => true });
  assert.deepEqual(await twice(held.o), [{ session: ALPHA.sessionName, act: 'held-by-move' }]);
  assert.deepEqual(held.restarted, []);
  const other = world([{ card: ALPHA }], 7000);   // a new Codex process in the pane since the first read
  const changed = opts({ reread: async () => ({ panes: other.panes, procs: other.procs }) });
  assert.deepEqual(await twice(changed.o), [{ session: ALPHA.sessionName, act: 'changed' }]);
  assert.deepEqual(changed.restarted, []);
});

test('a restart that never ran beforeSteps is not counted as moving the agent', async () => {
  const { o, restarted } = opts({ restart: async (s) => { restarted.push(s); return { outcome: 'restarted' }; } });
  const acts = await twice(o);
  assert.equal(acts[0].act, 'refused');
  assert.ok([...o.tried.values()].every((n) => n < rr.MAX_TRIES), 'tried again later');
});

test('a restart refused before beforeSteps ran (busy, being deleted) spends no try', async () => {
  const { o, restarted } = opts({ restart: async () => ({ outcome: 'refused', because: 'busy' }) });
  await rr.legacyPassOnce(o);
  for (let i = 0; i < rr.MAX_TRIES + 2; i += 1) assert.equal((await rr.legacyPassOnce(o))[0].act, 'refused');
  assert.deepEqual([...o.tried.values()], [0]);
  assert.deepEqual(restarted, []);
});

test('a move that starts holding the agent during the reread stops the rewrite and the restart', async () => {
  let asks = 0;
  const { o, restarted, repointed } = opts({ heldByMove: () => { asks += 1; return asks > 2; } });   // free at both passes' checks, held at the write
  const acts = await twice(o);
  assert.deepEqual(acts, [{ session: ALPHA.sessionName, act: 'refused', because: 'an account move holds it now' }]);
  assert.deepEqual(repointed, []);
  assert.deepEqual(restarted, []);
});

test('a shell job that starts under the same Codex during the reread holds the restart', async () => {
  const w = world([{ card: ALPHA }]);
  const later = world([{ card: ALPHA, shell: true }]);   // same pids, plus a shell under the native codex
  const { o, restarted } = opts({ panes: () => w.panes, procs: () => w.procs, reread: async () => ({ panes: later.panes, procs: later.procs }) });
  assert.deepEqual(await twice(o), [{ session: ALPHA.sessionName, act: 'changed' }]);
  assert.deepEqual(restarted, []);
});

test('a launch job that cannot be pointed at the pin is not restarted (the restart would bring back the same Codex)', async () => {
  for (const repoint of [() => ({ ok: false, because: 'no job' }), () => { throw new Error('boom'); }, undefined]) {
    const { o, restarted } = opts({ repoint });
    const acts = await twice(o);
    assert.equal(acts[0].act, 'refused');
    assert.ok(acts[0].because, 'the refusal says why');
    assert.deepEqual(restarted, []);
  }
});

test('the two sweeps keep their own tries: this pass records its tries under its own key', async () => {
  const { o } = opts();
  await twice(o);
  assert.ok([...o.tried.keys()].every((k) => k.startsWith('old-codex\t')), [...o.tried.keys()].join(','));
});

test('a refused restart is tried again up to MAX_TRIES, then left', async () => {
  const { o, restarted } = opts({ restart: async (s, ro) => { ro.beforeSteps(); restarted.push(s); return { outcome: 'partial', because: 'nope' }; } });
  await rr.legacyPassOnce(o);
  for (let i = 0; i < rr.MAX_TRIES; i += 1) assert.equal((await rr.legacyPassOnce(o))[0].act, 'refused');
  assert.equal((await rr.legacyPassOnce(o))[0].act, 'tried');
  assert.equal(restarted.length, rr.MAX_TRIES);
  const { o: o2 } = opts({ restart: async (s, ro) => { ro.beforeSteps(); return { outcome: 'partial', because: 'nope' }; } });
  await rr.legacyPassOnce(o2);
  assert.equal((await rr.legacyPassOnce(o2))[0].because, 'nope; its launch job now names the pinned Codex');
});

test('every model CODEX_MODEL_MIN lists runs on the pinned Codex (a pin moved below a minimum would strand its agents)', () => {
  for (const plat of ['darwin', 'linux', 'win32']) {
    const pin = runners.manifestFor('openai', plat, 'arm64') || runners.manifestFor('openai', plat, 'x64');
    assert.ok(pin && pin.version, `no pin for ${plat}`);
    for (const m of runners.CODEX_MODEL_MIN) assert.equal(runners.codexCanRun(pin.version, m.prefix), true, `${plat} pin ${pin.version} vs ${m.prefix} >= ${m.min}`);
  }
  assert.equal(runners.codexCanRun('0.149.1', runners.CODEX_MODEL_MIN[0].prefix), false, 'CONTROL: the check can fail');
});

test('codexProgram reads codex itself and a JS launcher running codex, nothing else', () => {
  assert.equal(rr.codexProgram(`node ${NPM} --x`), NPM);
  assert.equal(rr.codexProgram('/usr/local/bin/node /usr/local/lib/node_modules/@openai/codex/bin/codex.js'), '/usr/local/lib/node_modules/@openai/codex/bin/codex.js');
  assert.equal(rr.codexProgram(`${NATIVE} --x`), NATIVE);
  assert.equal(rr.codexProgram('/bin/zsh -c codex'), null);
  assert.equal(rr.codexProgram('node /tools/server.js codex'), null);
  assert.equal(rr.codexProgram('/usr/bin/codexx'), null);
  assert.equal(rr.codexProgram(''), null);
});

test('runners.codexCanRun: only a listed model on a version below its minimum is refused', () => {
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-6-astra'), false);
  assert.equal(runners.codexCanRun('0.168.9', 'GPT-6-astra'), false);
  assert.equal(runners.codexCanRun('0.169.0', 'gpt-6-astra'), true);
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-6'), false);
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-5.6-sol'), true);
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-60'), true);
  assert.equal(runners.codexCanRun(null, 'gpt-6-astra'), true);
  assert.equal(runners.codexCanRun('0.149.1', null), true);
  assert.equal(runners.codexCanRun('garbage', 'gpt-6-astra'), true);
});

test('kosmos#11130: gpt-6.3-astra needs the same Codex as gpt-6-astra, as measured on 2026-12-14', () => {
  // 0.149.1 refused gpt-6.3-astra on the ChatGPT sign-in (model_not_found, model_not_in_accessible_catalog) and the
  // pinned 0.169.0 answered with it, so a 6.3 agent on an older Codex is restarted onto the pin, as a gpt-6-astra one
  // is. It matches by the `gpt-6.` form.
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-6.3-astra'), false);
  assert.equal(runners.codexCanRun('0.169.0', 'gpt-6.3-astra'), true);
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-6.3-astra-healthcare'), false);
  // CONTROL: a model outside the gpt-6 family on the same old Codex is not refused.
  assert.equal(runners.codexCanRun('0.149.1', 'gpt-5.6-terra'), true);
});

/* The tick end to end: a fake runners with the managed Codex freshly installed beside a person's (no upgrade stamp, so
   the #8598 pass is not ready), the REAL codexCanRun and the REAL legacyCodexVersion reading a person's npm package. */
function npmTree(version) {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'npm-'));
  const pkg = path.join(root, 'lib', 'node_modules', '@openai', 'codex');
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version }));
  fs.writeFileSync(path.join(pkg, 'bin', 'codex.js'), '#!/usr/bin/env node\n');
  fs.mkdirSync(path.join(root, 'bin'));
  fs.symlinkSync(path.join('..', 'lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), path.join(root, 'bin', 'codex'));
  return path.join(root, 'bin', 'codex');
}
function fakeRunners(over = {}) {
  const managedRoot = path.join(SANDBOX, 'managed');
  return Object.assign({
    resolveBin: () => ({ bin: path.join(managedRoot, 'openai', 'codex'), present: true, managed: true, stale: false }),
    upgradeStamp: () => null,
    installedVersion: () => '0.169.0',
    managedRoot: () => managedRoot,
    installing: () => false,
    legacyCodexVersion: runners.legacyCodexVersion,
    codexCanRun: runners.codexCanRun,
  }, over);
}
test('kosmos#9421: pinnedState answers only an absolute managed Codex, so the sweep never points a job at a relative one', () => {
  assert.equal(rr.pinnedState(fakeRunners({ resolveBin: () => ({ bin: 'codex', present: true, managed: true, stale: false }) })), null);
  const ok = rr.pinnedState(fakeRunners());
  assert.ok(ok && path.isAbsolute(ok.bin) && ok.version === '0.169.0', 'CONTROL: an absolute managed Codex is answered');
});
function tickWith(model, launcher, over = {}) {
  const restarted = []; const lines = [];
  const managedCodex = path.join(SANDBOX, 'managed', 'openai', 'codex');
  const lead = 4100; const nat = 4101;
  const [sess, pane] = [ALPHA.target.slice(0, ALPHA.target.lastIndexOf(':')), ALPHA.target.slice(ALPHA.target.lastIndexOf(':') + 1)];
  const pt = `${sess}\t${pane}\t${lead}\n`;
  const ps = launcher === 'managed'
    ? `${lead} 1 01:00:00 ${managedCodex} --x\n`
    : `${lead} 1 01:00:00 node ${launcher} --x\n${nat} ${lead} 01:00:00 ${NATIVE} --x\n`;
  const tick = rr.makeTick(Object.assign({
    run: async (cmd) => (cmd === 'ps' ? ps : pt),
    roster: () => [ALPHA],
    isIdle: idle,
    modelOf: () => (model ? { id: model, isDefault: false } : null),   // create.plannedModelOf: a Codex job with no model is null
    runners: fakeRunners(),
    removal: { restartAsync: async (s, cause, ro) => { const stop = ro && ro.beforeSteps ? ro.beforeSteps() : null; if (stop) return stop; restarted.push(s); return { outcome: 'restarted' }; }, heldByMove: () => false, OUTCOME: { RESTARTED: 'restarted' } },
    setRunnerBin: () => ({ outcome: 'created', because: null }),
    allowed: () => true,
    platform: 'darwin',
    tmuxBin: 'tmux',
    write: (l) => lines.push(l),
    warn: (l) => lines.push(l),
  }, over));
  return { tick, restarted, lines };
}

test('the tick: a first install beside a person\'s Codex 0.149.1 restarts the gpt-6-astra agent, and logs it', async () => {
  const t = tickWith('gpt-6-astra', npmTree('0.149.1'));
  await t.tick();
  await t.tick();
  assert.deepEqual(t.restarted, [ALPHA.sessionName]);
  assert.ok(t.lines.some((l) => l.includes(`${ALPHA.sessionName} old-codex restarted`)), t.lines.join(''));
});

test('the tick CONTROLS: gpt-5.6-sol, the default model, a person\'s Codex already new enough, the managed Codex, win32, a stale pin', async () => {
  const cases = [
    tickWith('gpt-5.6-sol', npmTree('0.149.1')),
    tickWith(null, npmTree('0.149.1')),
    tickWith('gpt-6-astra', npmTree('0.170.0')),
    tickWith('gpt-6-astra', 'managed'),
    tickWith('gpt-6-astra', npmTree('0.149.1'), { platform: 'win32' }),
    tickWith('gpt-6-astra', npmTree('0.149.1'), { runners: fakeRunners({ resolveBin: () => ({ bin: NPM, present: true, managed: false, stale: true }) }) }),
    tickWith('gpt-6-astra', npmTree('0.149.1'), { runners: fakeRunners({ installing: () => true }) }),
  ];
  for (const [i, t] of cases.entries()) {
    await t.tick(); await t.tick();
    assert.deepEqual(t.restarted, [], `case ${i}`);
  }
});

test('the tick spends ONE restart across both passes: an upgrade-sweep restart leaves the old-Codex agent for a later tick', async () => {
  const restarted = [];
  const managedCodex = path.join(SANDBOX, 'managed', 'openai', 'codex');
  const npm = npmTree('0.149.1');
  const split = (t) => [t.slice(0, t.lastIndexOf(':')), t.slice(t.lastIndexOf(':') + 1)];
  const [sa, pa] = split(ALPHA.target); const [sb, pb] = split(BETA.target);
  const pt = `${sa}\t${pa}\t5100\n${sb}\t${pb}\t5200\n`;
  // BETA: the managed Codex, started an hour ago, before a swap ten minutes ago (the #8598 case). ALPHA: a person's npm Codex.
  const ps = `5100 1 01:00:00 node ${npm} --x\n5101 5100 01:00:00 ${NATIVE} --x\n5200 1 01:00:00 ${managedCodex} --x\n`;
  const tick = rr.makeTick({
    run: async (cmd) => (cmd === 'ps' ? ps : pt),
    roster: () => [ALPHA, BETA],
    isIdle: idle,
    modelOf: () => ({ id: 'gpt-6-astra', isDefault: false }),
    runners: fakeRunners({ upgradeStamp: () => ({ from: '0.149.1', to: '0.169.0', at: Date.now() - 10 * 60 * 1000 }) }),
    removal: { restartAsync: async (s, cause, ro) => { const stop = ro && ro.beforeSteps ? ro.beforeSteps() : null; if (stop) return stop; restarted.push(s); return { outcome: 'restarted' }; }, heldByMove: () => false, OUTCOME: { RESTARTED: 'restarted' } },
    setRunnerBin: () => ({ outcome: 'created', because: null }),
    allowed: () => true, platform: 'darwin', tmuxBin: 'tmux', write: () => {}, warn: () => {},
  });
  await tick();
  await tick();
  assert.deepEqual(restarted, [BETA.sessionName]);
  await tick();
  assert.deepEqual(restarted, [BETA.sessionName, ALPHA.sessionName]);
});

/* What the restarted agent RUNS: the board's job, written by the real create.setRunnerBin. A restart reloads that job,
   and bin/agent-supervisor.sh runs the program it names, so this is the program the agent comes back on. */
const create = require('./create');
const jobfix = require('../test-support/jobfixture');
const TMUX_BIN = path.join(SANDBOX, 'tmux');
fs.writeFileSync(TMUX_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
function codexJob(name, bin, model, runner = 'codex') {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, bin, TMUX_BIN, model, path.join(SANDBOX, 'home', '.codex-work'), runner), 'utf8');
}

test('create.setRunnerBin points a Codex job at another program and keeps its model and account', { skip: process.platform === 'win32' }, () => {
  const n = 'rr9374-move';
  codexJob(n, NPM, 'gpt-6-astra');
  const before = create.readJob(n);
  assert.equal(before.claude, NPM, 'CONTROL: the fixture names the person\'s Codex');
  const r = create.setRunnerBin(n, MANAGED, { platform: process.platform });
  assert.equal(r.outcome, 'created', r.because);
  const after = create.readJob(n);
  assert.equal(after.claude, MANAGED);
  assert.equal(after.model, before.model);
  assert.equal(after.configDir, before.configDir);
  assert.equal(after.runner, 'codex');
  assert.equal(after.tmux, before.tmux);
  assert.equal(create.setRunnerBin(n, MANAGED, { platform: process.platform }).unchanged, true);
});

test('create.setRunnerBin refuses a relative path and a job that does not run Codex, writing nothing', { skip: process.platform === 'win32' }, () => {
  const n = 'rr9374-rel';
  codexJob(n, NPM, 'gpt-6-astra');
  assert.equal(create.setRunnerBin(n, 'codex', { platform: process.platform }).outcome, 'refused');
  assert.equal(create.readJob(n).claude, NPM);
  const c = 'rr9374-claude';
  codexJob(c, NPM, null, 'claude');
  assert.equal(create.setRunnerBin(c, MANAGED, { platform: process.platform }).outcome, 'refused');
  assert.equal(create.readJob(c).claude, NPM);
  assert.equal(create.setRunnerBin('rr9374-nobody', MANAGED, { platform: process.platform }).outcome, 'refused');
});

test('the tick end to end: the restarted agent\'s launch job names the pinned Codex', { skip: process.platform === 'win32' }, async () => {
  const name = String(ALPHA.sessionName);
  codexJob(name, NPM, 'gpt-6-astra');
  const t = tickWith('gpt-6-astra', npmTree('0.149.1'), {
    setRunnerBin: (s, bin) => create.setRunnerBin(s, bin, { platform: process.platform }),
    removal: { restartAsync: async (s, cause, ro) => { const stop = ro.beforeSteps(); if (stop) return stop; t.restarted.push([s, create.readJob(s).claude]); return { outcome: 'restarted' }; }, heldByMove: () => false, OUTCOME: { RESTARTED: 'restarted' } },
  });
  await t.tick(); await t.tick();
  const pinned = path.join(SANDBOX, 'managed', 'openai', 'codex');
  assert.deepEqual(t.restarted, [[name, pinned]], 'at the restart, the job already names the pinned Codex');
});

/* remove.restartAsync's beforeSteps: run once the restart is allowed, never for an agent it refuses. Dry run, and the
   async command seam answers nothing real. */
const remove = require('./remove');
test('remove.restartAsync runs beforeSteps after its checks, and a refusal from it is the answer', async () => {
  remove.setDryRun(true);
  try {
    let ran = 0;
    const stop = { outcome: 'refused', steps: [], because: 'stopped by beforeSteps' };
    const r = await remove.restartAsync('rr9374-bs', 'restart', { beforeSteps: () => { ran += 1; return stop; } });
    assert.equal(ran, 1);
    assert.equal(r, stop);
    // CONTROL: a null answer lets the restart go on (dry run), and it is not the stop.
    let ran2 = 0;
    const r2 = await remove.restartAsync('rr9374-bs', 'restart', { beforeSteps: () => { ran2 += 1; return null; } });
    assert.equal(ran2, 1);
    assert.notEqual(r2, stop);
    // An agent already restarting is refused BEFORE beforeSteps: nothing is rewritten for it.
    let release;
    remove.setAsyncRunner(() => new Promise((res) => { release = () => res({ ok: true, stdout: '' }); }));
    const first = remove.restartAsync('rr9374-busy', 'restart');
    let ran3 = 0;
    const busy = await remove.restartAsync('rr9374-busy', 'restart', { beforeSteps: () => { ran3 += 1; return null; } });
    assert.equal(busy.outcome, 'refused', JSON.stringify(busy));
    assert.equal(ran3, 0);
    if (release) release();
    remove.setAsyncRunner(null);
    await Promise.race([first, new Promise((res) => setTimeout(res, 2000))]);
  } finally { remove.setAsyncRunner(null); }   // dry run stays on: this file is its own process
});

test('the tick logs a stuck agent it cannot help once an hour, not every minute', async () => {
  const t = tickWith('gpt-6-astra', npmTree('0.149.1'), { runners: fakeRunners({ legacyCodexVersion: () => null }) });
  for (let i = 0; i < 3; i += 1) await t.tick();
  const said = t.lines.filter((l) => l.includes('old-codex unreadable'));
  assert.equal(said.length, 1, t.lines.join(''));
  assert.deepEqual(t.restarted, []);
  const p = tickWith('gpt-6-astra', npmTree('0.149.1'), { runners: fakeRunners({ installedVersion: () => '0.150.0' }) });
  for (let i = 0; i < 3; i += 1) await p.tick();
  assert.equal(p.lines.filter((l) => l.includes('old-codex pin-too-old')).length, 1, p.lines.join(''));
});
