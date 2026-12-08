'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10414, driven through the real routes: a prebuilt team with a workflow comes with Kosmos+.
 * - the list marks it (the team's own plus) so the tile needs no detail read;
 * - its detail read says whether THIS computer has Kosmos+, and why not;
 * - THE lock: its specs route answers 403 with the reason for a computer without Kosmos+, before any spec is built;
 * - the free team builds on both, and the subscriber builds the workflow team (the control that the same gate opens).
 * Kosmos+ is the board's own remote.kosmosPlus(): the test swaps engine/remote's functions, which engine/plusteam.js
 * reads at each call. Every root is sandboxed, the same fixture discipline as server.teamseed-4557.test.js.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plusteam-10414-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;   // kosmos#8378: os.homedir() reads USERPROFILE on Windows, not HOME
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = require('./test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin'), 'claude');   // kosmos#9262: runnable on Windows too
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-plusteam10414-claude-' + process.pid + '.json');
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'default@example.com' } }));
fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
/* kosmos#9262: on Windows, fake tmux's reads served in process and jobfixture's stand-in Task Scheduler, so a create
   registers its task in the sandbox (the launch folder is made everywhere; the other two do nothing off Windows).
   After every variable above: serveOnWindows loads engine/chat, which reads AGENT_WORKFORCE_DRY_RUN once, at load. */
require('./test-support/faketmux-win').serveOnWindows();
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });
require('./test-support/jobfixture').useJobStore();
const { start, server } = require('./server');
const create = require('./engine/create');
const teamseed = require('./engine/teamseed');
const remote = require('./engine/remote');
const plusteam = require('./engine/plusteam');

const BODY = (who, slot) => 'You are **' + who + '**, the ' + slot + ' on this team.\n\n## Who you are\nA careful colleague.\n';
const member = (slot, name, reportsTo) => ({ slot, role: 'copy', title: slot + ' title', name, reportsTo, avatar: { id: slot, image: null } });
const FREE = { key: 'marketing', kind: 'business', rank: 1, label: 'Marketing Team', blurb: 'One line', purpose: 'Grow it.',
  members: [member('lead', 'Maya', null), member('content', 'Leo', 'lead')] };
const PAID = { key: 'payables', kind: 'business', rank: 2, label: 'Accounts Payable', blurb: 'One line', purpose: 'Pay bills.',
  workflow: { promise: 'Bills paid on time', setup: [{ key: 'erp', ask: 'Which accounting system?' }] },
  members: [member('lead', 'Ada', null), member('clerk', 'Bo', 'lead')] };
const TEAMS = [FREE, PAID];
const CATALOGUE = {
  teams: () => TEAMS,
  team: (k) => TEAMS.find((t) => t.key === k) || null,
  memberInstructions: (teamKey, slot, names) => BODY(names[slot], slot),
};

const saved = {};
function plus(o) {
  for (const k of ['enrolled', 'kosmosPlus', 'read', 'refreshStandingIfStale']) if (!(k in saved)) saved[k] = remote[k];
  remote.enrolled = () => o.enrolled;
  remote.kosmosPlus = () => o.plus;
  remote.read = () => ({ ok: true, standing: o.standing });
  remote.refreshStandingIfStale = async () => {};
}
const SUBSCRIBER = { enrolled: true, plus: true, standing: 'good' };
const NOT_A_MEMBER = { enrolled: true, plus: false, standing: 'lapsed' };
const SIGNED_OUT = { enrolled: false, plus: false, standing: '' };

let base;
test.before(async () => {
  create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok' }));
  teamseed.setCatalogue(CATALOGUE);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
  create.setClaudeProbe(null);
  teamseed.setCatalogue(null);
  Object.assign(remote, saved);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function call(method, p, body) {
  const res = await fetch(base + p, {
    method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let json = null; try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
}
const specs = (key, names) => call('POST', '/api/teams/seeded/' + key + '/specs', { names });

test('#10414: the list marks the workflow team for the tile, and only it', async () => {
  plus(NOT_A_MEMBER);
  const r = await call('GET', '/api/teams/seeded');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const by = Object.fromEntries(r.json.teams.map((t) => [t.key, t]));
  assert.equal(by.payables.plus, true);
  assert.equal(by.marketing.plus, undefined, 'CONTROL: the free team carries no mark');
});

test('#10414: a workflow block this board cannot read still marks and locks its team, never frees it', async () => {
  const BROKEN = { ...PAID, key: 'oversize', workflow: { promise: 'Too many questions', setup: Array.from({ length: 61 }, (_, i) => ({ key: 'q' + i, ask: 'Question ' + i + '?' })) } };
  TEAMS.push(BROKEN);
  try {
    plus(NOT_A_MEMBER);
    const l = await call('GET', '/api/teams/seeded');
    const t = l.json.teams.find((x) => x.key === 'oversize');
    assert.equal(t.workflow, undefined, 'the board cannot read the block (over its question limit)');
    assert.equal(t.plus, true, 'yet the tile still says Kosmos+');
    const s = await specs('oversize', { lead: 'Ada', clerk: 'Bo' });
    assert.equal(s.status, 403, 'and the lock holds');
  } finally { TEAMS.pop(); }
});

test('#10414: the detail read says whether this computer may add it; the free team says nothing', async () => {
  plus(NOT_A_MEMBER);
  const no = await call('GET', '/api/teams/seeded/payables');
  assert.equal(no.status, 200, JSON.stringify(no.json));
  assert.deepEqual(no.json.plus, { required: true, have: false, reason: 'not-plus', because: plusteam.NOT_PLUS });
  plus(SUBSCRIBER);
  const yes = await call('GET', '/api/teams/seeded/payables');
  assert.deepEqual(yes.json.plus, { required: true, have: true }, 'CONTROL: the same read opens for a subscriber');
  const free = await call('GET', '/api/teams/seeded/marketing');
  assert.equal(free.status, 200);
  assert.equal(free.json.plus, undefined);
});

test('#10414: THE LOCK. Without Kosmos+ the specs route refuses the workflow team with the reason, and builds nothing', async () => {
  for (const [who, reason, because] of [[NOT_A_MEMBER, 'not-plus', plusteam.NOT_PLUS], [SIGNED_OUT, 'signed-out', plusteam.SIGNED_OUT]]) {
    plus(who);
    const r = await specs('payables', { lead: 'Ada', clerk: 'Bo' });
    assert.equal(r.status, 403, reason + ': ' + JSON.stringify(r.json));
    assert.equal(r.json.reason, reason);
    assert.equal(r.json.error, because);
    assert.equal(r.json.specs, undefined, 'no member spec left the board');
  }
  plus({ enrolled: true, plus: false, standing: '' });
  const unknown = await specs('payables', { lead: 'Ada', clerk: 'Bo' });
  assert.equal(unknown.status, 403, 'a standing never read is a no, never a yes');
  assert.equal(unknown.json.reason, 'cannot-tell');
});

test('#10414 CONTROL: a subscriber builds the workflow team through the same route', async () => {
  plus(SUBSCRIBER);
  const r = await specs('payables', { lead: 'Ada', clerk: 'Bo' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.specs.length, 2);
});

/* #10414 with #10405 (review of the rebase onto #10459): a refused call that carries setup answers and a project
   writes no answers file, because the lock answers before the answers are checked or kept. CONTROL: the same call from
   a subscriber writes the file, so the absence above is not a test that cannot see one. */
test('#10414: the lock refuses before any setup answer is kept (CONTROL: the same call from a subscriber keeps them)', async () => {
  const projects = require('./engine/projects');
  const p = await call('POST', '/api/projects', { name: 'Payables 10414' });
  const projectId = (p.json && (p.json.project ? p.json.project.id : p.json.id));
  assert.ok(projectId, 'CONTROL: the project was made: ' + JSON.stringify(p.json));
  const file = path.join(projects.readAll().find((x) => x.id === projectId).folder, 'setup-answers-payables.md');
  const body = { names: { lead: 'Ada', clerk: 'Bo' }, project: projectId, setup: { erp: 'Xero' } };
  plus(NOT_A_MEMBER);
  const no = await call('POST', '/api/teams/seeded/payables/specs', body);
  assert.equal(no.status, 403, JSON.stringify(no.json));
  assert.equal(no.json.reason, 'not-plus');
  assert.equal(fs.existsSync(file), false, 'a refused call keeps no answers');
  plus(SUBSCRIBER);
  const yes = await call('POST', '/api/teams/seeded/payables/specs', body);
  assert.equal(yes.status, 200, JSON.stringify(yes.json));
  assert.match(fs.readFileSync(file, 'utf8'), /^- erp: Xero$/m, 'CONTROL: the same call from a subscriber keeps them');
});

test('#10414: the free team builds for everyone, signed in or not', async () => {
  for (const who of [SIGNED_OUT, NOT_A_MEMBER, SUBSCRIBER]) {
    plus(who);
    const r = await specs('marketing', { lead: 'Maya', content: 'Leo' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.specs.length, 2);
  }
});

/* kosmos#10432 (review, blind round 1): a module (the marketplace's single agent) is locked at the SAME route, before
   any answer is kept: the earlier tests only called plusteam.forTeam directly, so a route refactor could have freed it
   unseen. CONTROL: the same call from a subscriber makes it and keeps its answers. */
test('#10432: THE LOCK holds for a module at the specs route, before any setup answer is kept (CONTROL: a subscriber)', async () => {
  const projects = require('./engine/projects');
  const MOD = { key: 'tidy-up', rank: 1, label: 'Tidy Up', blurb: 'Tidies an export', purpose: 'Messy in, tidy out',
    project: { name: 'Tidy exports', goal: 'Every export tidied' },
    agent: { slot: 'module', title: 'Data Tidier', name: 'Matilda', focus: ['One export at a time'] },
    workflow: { promise: 'A tidy copy', setup: [{ key: 'fmt', ask: 'Which date format?' }] } };
  teamseed.setCatalogue({ ...CATALOGUE, modules: () => [MOD], moduleEntry: (k) => (k === MOD.key ? MOD : null),
    rawModule: (k) => (k === MOD.key ? MOD : null), moduleInstructions: (k, name) => 'You are **' + name + '**, a tidy-up helper.\n' });
  try {
    const p = await call('POST', '/api/projects', { name: 'Tidy 10432' });
    const projectId = (p.json && (p.json.project ? p.json.project.id : p.json.id));
    assert.ok(projectId, 'CONTROL: the project was made: ' + JSON.stringify(p.json));
    const file = path.join(projects.readAll().find((x) => x.id === projectId).folder, 'setup-answers-tidy-up.md');
    const body = { names: { module: 'Matilda' }, project: projectId, setup: { fmt: '2026-03-12' } };
    plus(NOT_A_MEMBER);
    const no = await call('POST', '/api/teams/seeded/tidy-up/specs', body);
    assert.equal(no.status, 403, JSON.stringify(no.json));
    assert.equal(no.json.reason, 'not-plus');
    assert.equal(no.json.error, plusteam.forModule(plusteam.NOT_PLUS));
    assert.equal(no.json.specs, undefined, 'no spec left the board');
    assert.equal(fs.existsSync(file), false, 'a refused call keeps no answers');
    plus(SUBSCRIBER);
    const yes = await call('POST', '/api/teams/seeded/tidy-up/specs', body);
    assert.equal(yes.status, 200, JSON.stringify(yes.json));
    assert.equal(yes.json.specs.length, 1, 'one agent');
    assert.match(fs.readFileSync(file, 'utf8'), /^- fmt: 2026-03-12$/m, 'CONTROL: the same call from a subscriber keeps them');
  } finally { teamseed.setCatalogue(CATALOGUE); }
});
