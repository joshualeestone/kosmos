'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10588: a team that cannot be made leaves nothing behind. The team step checks the names (specs with
 * check:true) and only then makes the team's project; before this card the check said yes on a computer with no
 * Claude account, the project was made, and the lead's create refused, so every Create left an empty project.
 * Seen on the served 0.8.54 (four projects for one team). These tests drive the page's order through the real
 * routes: the check, then the project only if the check passed.
 *
 * 🛑 Sandboxed like server.teamseed-4557.test.js (DRY_RUN, fake bins, the catalogue injected). The default
 * account is written and removed by the tests themselves, so each states the computer it runs on.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nothingleft-10588-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;   // kosmos#8378
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = require('./test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin'), 'claude');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-nothingleft10588-claude-' + process.pid + '.json');
fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });
require('./test-support/jobfixture').useJobStore();
const { start, server } = require('./server');
const create = require('./engine/create');
const projects = require('./engine/projects');
const teamseed = require('./engine/teamseed');

const TEAM = {
  key: 'payables', kind: 'business', rank: 1, label: 'Payables Team', blurb: 'One line', purpose: 'Pay suppliers.',
  project: { name: 'Payables', goal: 'Pay suppliers' },
  members: [
    { slot: 'lead', role: 'ops', title: 'Payables Lead', name: 'Jess', reportsTo: null, avatar: { id: 'l', image: null } },
    { slot: 'clerk', role: 'ops', title: 'Invoice Clerk', name: 'Ken', reportsTo: 'lead', avatar: { id: 'c', image: null } },
  ],
};
const CATALOGUE = {
  teams: () => [TEAM],
  team: (k) => (k === TEAM.key ? TEAM : null),
  memberInstructions: (teamKey, slot, names) => 'You are **' + names[slot] + '**.\n',
};
const NAMES = { lead: 'Jess', clerk: 'Ken' };
const ACCOUNT = path.join(HOME, '.claude.json');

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
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function call(method, p, body) {
  const res = await fetch(base + p, {
    method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let json = null; try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
}

/* The page's Create, in its order (web/index.html, the tc-go handler): the name check, then the project only if
   the check passed. Answers what was left on the board. */
async function pressCreate(projectName) {
  const before = projects.readAll().map((p) => p.id);
  const check = await call('POST', `/api/teams/seeded/${TEAM.key}/specs`, { names: NAMES, check: true, provider: 'anthropic' });
  let made = null;
  if (check.status === 200) made = await call('POST', '/api/projects', { name: projectName });
  const after = projects.readAll().map((p) => p.id);
  const folders = fs.existsSync(process.env.AGENT_WORKFORCE_PROJECTS) ? fs.readdirSync(process.env.AGENT_WORKFORCE_PROJECTS) : [];
  return { check, made, added: after.filter((id) => !before.includes(id)), folders };
}

test('no Claude account: the check refuses with the lead\'s own sentence, so no project and no folder is made', async () => {
  try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* not there */ }
  const r = await pressCreate('Payables');
  assert.equal(r.check.status, 400, 'the check must refuse on a computer with no Claude account');
  assert.match(r.check.json.error, /no Claude account signed in on this computer/);
  assert.equal(r.check.json.code, 'account_unusable');
  assert.equal(r.made, null);
  assert.deepEqual(r.added, [], 'no project may be left behind');
  assert.ok(!r.folders.includes('Payables'), 'no project folder may be left behind');
});

test('pressed again, still no account: still nothing, so no "Payables 2" either', async () => {
  try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* not there */ }
  const r = await pressCreate('Payables');
  assert.equal(r.check.status, 400);
  assert.deepEqual(r.added, []);
  assert.deepEqual(projects.readAll().filter((p) => /^payables/i.test(p.id)), []);
});

test('control: with a Claude account the same check passes and the project is made, so the refusal above is the account', async () => {
  fs.writeFileSync(ACCOUNT, JSON.stringify({ oauthAccount: { emailAddress: 'default@example.com' } }));
  try {
    const r = await pressCreate('Payables');
    assert.equal(r.check.status, 200, JSON.stringify(r.check.json));
    assert.ok(Array.isArray(r.check.json.specs) && r.check.json.specs.length === 2);
    assert.equal(r.made && r.made.status, 200, JSON.stringify(r.made && r.made.json));
    assert.deepEqual(r.added, ['payables'], 'the first project takes the plain name, nothing was left by the refusals');
  } finally { try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* best effort */ } }
});

test('a name problem is still the one said, ahead of the account', async () => {
  try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* not there */ }
  const r = await call('POST', `/api/teams/seeded/${TEAM.key}/specs`, { names: { lead: 'Jess', clerk: 'Jess' }, check: true, provider: 'anthropic' });
  assert.equal(r.status, 400);
  assert.doesNotMatch(r.json.error, /Claude account/, 'two members with one name is the refusal a person can act on first');
});

test('the build call (no check) is unchanged: it does not ask, so a lead already made is never stopped here', async () => {
  try { fs.rmSync(ACCOUNT, { force: true }); } catch { /* not there */ }
  const r = await call('POST', `/api/teams/seeded/${TEAM.key}/specs`, { names: NAMES, provider: 'anthropic' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
});
