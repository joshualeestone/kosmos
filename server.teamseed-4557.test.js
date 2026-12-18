'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4557, driven through the real routes: the seeded-team reads, and the specs they return made into real
 * agents through the real POST /api/agents, in order, the way the page will make them.
 *
 * What this proves end to end, beyond engine/teamseed.test.js:
 * - a report's `reportsTo` lands on its profile as the lead's machine name, even for a renamed lead
 *   with a space in it, and the board's org chart can resolve it (the lead exists by that name);
 * - the project id rides every spec, and /api/agents' own attach puts every member on the project;
 * - the specs route is read-only: it creates nothing.
 *
 * 🛑 Every root the create path writes to is sandboxed, with DRY_RUN and fake bins, the same fixture
 * discipline as server.team-route-1279.test.js. The catalogue is a fixture in the shape agreed with
 * #4555 on the card, injected through teamseed.setCatalogue, so this does not depend on the seed.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamseed-4557-'));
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
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-teamseed4557-claude-' + process.pid + '.json');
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
const projects = require('./engine/projects');
const teamseed = require('./engine/teamseed');

const BODY = (who, slot) => 'You are **' + who + '**, the ' + slot + ' on this team.\n\n## Who you are\nA careful colleague.\n';
const CATALOGUE = {
  teams: () => [TEAM],
  team: (k) => (k === TEAM.key ? TEAM : null),
  memberInstructions: (teamKey, slot, names) => BODY(names[slot], slot),
};
const TEAM = {
  key: 'marketing', kind: 'business', rank: 1, label: 'Marketing Team', blurb: 'One line', purpose: 'Grow it.',
  project: { name: 'Marketing', goal: 'Grow it' },
  members: [
    { slot: 'lead', role: 'marketing', title: 'Chief Marketing Officer', name: 'Maya', reportsTo: null, avatar: { id: 'l', image: null } },
    { slot: 'content', role: 'copy', title: 'Content Writer', name: 'Leo', reportsTo: 'lead', avatar: { id: 'c', image: null } },
    { slot: 'social', role: 'social', title: 'Social Media Manager', name: 'Ana', reportsTo: 'lead', avatar: { id: 's', image: null } },
  ],
};

let base;
test.before(async () => {
  create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok' }));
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

test('a catalogue that throws: all three routes answer 503 with a sentence, not a 500', async () => {
  teamseed.setCatalogue({ teams() { throw new Error('bad build'); }, team() { throw new Error('bad build'); } });
  const quiet = console.error; console.error = () => {};
  try {
    for (const [m, p, b] of [['GET', '/api/teams/seeded'], ['GET', '/api/teams/seeded/marketing'], ['POST', '/api/teams/seeded/marketing/specs', { names: {} }]]) {
      const r = await call(m, p, b);
      assert.equal(r.status, 503, p);
      assert.equal(r.json.error, teamseed.BROKEN, p);
    }
  } finally { console.error = quiet; teamseed.setCatalogue(CATALOGUE); }
});

test('not installed: all three routes answer 503 with a sentence, and nothing crashes', async () => {
  teamseed.setCatalogue(false);
  try {
    for (const [m, p, b] of [['GET', '/api/teams/seeded'], ['GET', '/api/teams/seeded/marketing'], ['POST', '/api/teams/seeded/marketing/specs', { names: {} }]]) {
      const r = await call(m, p, b);
      assert.equal(r.status, 503, p);
      assert.equal(r.json.error, teamseed.NOT_INSTALLED, p);
    }
  } finally { teamseed.setCatalogue(CATALOGUE); }
});

test('#4632: opening the Team screen downloads first, then reads: list and detail wait for the refresh, specs does not ask', async () => {
  let loaded = false;
  let asked = 0;
  // A catalogue that holds nothing until its refresh has finished, a tick later.
  teamseed.setCatalogue({
    ...CATALOGUE,
    status: () => ({ loaded }),
    refresh: () => new Promise((done) => setTimeout(() => { asked += 1; loaded = true; done(); }, 20)),
  });
  try {
    const l = await call('GET', '/api/teams/seeded');
    assert.equal(asked, 1, 'the list asked for the download');
    assert.equal(l.status, 200, 'and answered from what the download brought, not from before it: ' + JSON.stringify(l.json));
    assert.equal(l.json.teams.length, 1);
    loaded = false;
    const d = await call('GET', '/api/teams/seeded/marketing');
    assert.equal(asked, 2, 'opening one team asked too');
    assert.equal(d.status, 200, JSON.stringify(d.json));
    const s = await call('POST', '/api/teams/seeded/marketing/specs', { names: { lead: 'Maya', content: 'Leo', social: 'Ana' } });
    assert.equal(asked, 2, 'building the specs does not download');
    assert.equal(s.status, 200, JSON.stringify(s.json));
  } finally { teamseed.setCatalogue(CATALOGUE); }
});

test('#4632 not downloaded (offline): all three routes answer 503 with the sentence, never "no such team"', async () => {
  teamseed.setCatalogue({ ...CATALOGUE, status: () => ({ loaded: false }), refresh: async () => {} });
  try {
    for (const [m, p, b] of [['GET', '/api/teams/seeded'], ['GET', '/api/teams/seeded/marketing'], ['POST', '/api/teams/seeded/marketing/specs', { names: {} }]]) {
      const r = await call(m, p, b);
      assert.equal(r.status, 503, p);
      assert.equal(r.json.error, teamseed.NOT_DOWNLOADED, p);
    }
  } finally { teamseed.setCatalogue(CATALOGUE); }
});

test('review 23: a project whose folder is already a project is refused with a code the Team step acts on', async () => {
  const first = await call('POST', '/api/projects', { name: 'Taken 4557' });
  assert.ok(first.status === 200 || first.status === 201, JSON.stringify(first.json));
  const second = await call('POST', '/api/projects', { name: 'Taken 4557' });
  assert.equal(second.status, 400, JSON.stringify(second.json));
  assert.equal(second.json.code, 'folder_taken', JSON.stringify(second.json));
  const other = await call('POST', '/api/projects', { name: '' });
  assert.equal(other.status, 400);
  assert.equal(other.json.code, undefined, 'control: another refusal carries no code');
});

test('#11188: a project made from a team answers with the team; one made without has none; a bad key is refused', async () => {
  teamseed.setCatalogue(CATALOGUE);
  const a = await call('POST', '/api/projects', { name: 'Look 11188', fromTeam: 'marketing' });
  assert.ok(a.status === 200 || a.status === 201, JSON.stringify(a.json));
  await call('POST', '/api/projects', { name: 'Plain 11188' });
  const bad = await call('POST', '/api/projects', { name: 'Bad 11188', fromTeam: '../x' });
  assert.equal(bad.status, 400, JSON.stringify(bad.json));
  const rows = (await call('GET', '/api/projects')).json.projects;
  const of = (n) => rows.find((p) => p.name === n);
  assert.deepEqual(of('Look 11188').team, { key: 'marketing', label: 'Marketing Team', look: null });
  assert.equal(of('Plain 11188').team, null);
  assert.equal(of('Bad 11188'), undefined);
});

test('list and detail read the catalogue; an unknown team is a 404', async () => {
  teamseed.setCatalogue(CATALOGUE);
  const l = await call('GET', '/api/teams/seeded');
  assert.equal(l.status, 200);
  assert.deepEqual(l.json.teams, [{ key: 'marketing', label: 'Marketing Team', blurb: 'One line', kind: 'business', rank: 1, count: 3 }]);
  const d = await call('GET', '/api/teams/seeded/marketing');
  assert.equal(d.status, 200);
  assert.deepEqual(d.json.members.map((m) => m.slot), ['lead', 'content', 'social']);
  assert.equal((await call('GET', '/api/teams/seeded/nope')).status, 404);
  assert.equal((await call('POST', '/api/teams/seeded/nope/specs', { names: {} })).status, 404);
});

/* kosmos#10432: the catalogue's modules reach the list only when the marketplace asks (?modules=1); the Team step's
   dropdown asks without it and gets the teams alone, as before. */
test('#10432: ?modules=1 adds the modules after the teams; without it the list is the teams alone', async () => {
  const MOD = { key: 'tidy-up', rank: 1, label: 'Tidy Up', blurb: 'Tidies an export', purpose: 'p', project: { name: 'Tidy', goal: 'g' },
    agent: { slot: 'module', title: 'Data Tidier', name: 'Matilda', focus: [] }, workflow: { promise: 'Tidy copies', setup: [] } };
  teamseed.setCatalogue({ ...CATALOGUE, modules: () => [MOD], moduleEntry: (k) => (k === MOD.key ? MOD : null) });
  try {
    const plain = await call('GET', '/api/teams/seeded');
    assert.equal(plain.status, 200);
    assert.deepEqual(plain.json.teams.map((t) => t.key), ['marketing']);
    const asked = await call('GET', '/api/teams/seeded?modules=1');
    assert.equal(asked.status, 200);
    assert.deepEqual(asked.json.teams.map((t) => t.key + ':' + t.kind), ['marketing:business', 'tidy-up:module']);
    assert.equal(asked.json.teams[1].plus, true, 'a module comes with Kosmos+');
  } finally { teamseed.setCatalogue(CATALOGUE); }
});

test('#11194: the list marks a team whose icon this computer holds, and no other', async () => {
  const held = { ...TEAM, key: 'month-end-close', label: 'Month-End Close Team' };
  teamseed.setCatalogue({ ...CATALOGUE, teams: () => [held, TEAM] });
  try {
    const r = await fetch(base + '/api/teams/seeded');
    const { teams } = await r.json();
    assert.deepEqual(teams.map((t) => [t.key, t.picture]), [['marketing', undefined], ['month-end-close', true]]);
    const icon = await fetch(base + '/market-art/month-end-close-icon.webp');
    await icon.arrayBuffer();
    assert.equal(icon.headers.get('content-type'), 'image/webp', 'and the marked one is served');
  } finally { teamseed.setCatalogue(CATALOGUE); }
});

test('specs refuses a bad name with a 400 and creates nothing', async () => {
  teamseed.setCatalogue(CATALOGUE);
  const before = create.createdCount();
  const r = await call('POST', '/api/teams/seeded/marketing/specs', { names: { lead: 'Maya', content: 'Maya', social: 'Ana' } });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /same name/);
  assert.equal(create.createdCount(), before);
});

test('check: true refuses a name whose agent folder already exists here; without it the same names build', async () => {
  teamseed.setCatalogue(CATALOGUE);
  fs.mkdirSync(create.workerDir('taken-one'), { recursive: true });
  const names = { lead: 'Taken One', content: 'Free Two', social: 'Free Three' };
  const refused = await call('POST', '/api/teams/seeded/marketing/specs', { names, check: true });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.error, 'there is already an agent called Taken One on this computer; give the Chief Marketing Officer another name. If you were making this team a moment ago, those agents are already on your board');
  const unchecked = await call('POST', '/api/teams/seeded/marketing/specs', { names });
  assert.equal(unchecked.status, 200);
});

test('the specs, made in order through the real POST /api/agents, give a team: reports to the lead, all on the project', async () => {
  teamseed.setCatalogue(CATALOGUE);
  const p = await call('POST', '/api/projects', { name: 'Marketing 4557' });
  assert.ok(p.status === 200 || p.status === 201, 'project made: ' + p.status + ' ' + JSON.stringify(p.json));
  const projectId = (p.json && (p.json.project ? p.json.project.id : p.json.id));
  assert.ok(projectId, 'the project has an id: ' + JSON.stringify(p.json));

  const before = create.createdCount();
  const names = { lead: 'Maya Okafor', content: 'Leo Brand', social: 'Ana Reyes' };
  const s = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.equal(create.createdCount(), before, 'the specs route itself creates nothing');
  assert.deepEqual(s.json.specs.map((x) => x.slot), ['lead', 'content', 'social']);

  /* ⚠️ The profile write that stores reportsTo is skipped under DRY_RUN (create.js, `if (!DRY_RUN)`), and
     running creation for real would start launchd jobs. create.test.js already proves createAgent stores
     reportsTo. What only this test can prove is the JOIN: every report is handed, by the real route, the
     machine name the lead ACTUALLY got. So createAgent is watched, not replaced. */
  const handed = [];
  const real = create.createAgent;
  create.createAgent = (opts) => { handed.push({ name: opts.name, reportsTo: opts.reportsTo, fromTeam: opts.fromTeam }); return real(opts); };
  const made = [];
  try {
    for (const { spec } of s.json.specs) {
      const r = await call('POST', '/api/agents', spec);
      assert.equal(r.json && r.json.outcome, 'created', spec.name + ': ' + JSON.stringify(r.json));
      made.push(r.json.name);
    }
  } finally { create.createAgent = real; }
  assert.deepEqual(made, ['maya-okafor', 'leo-brand', 'ana-reyes']);
  assert.equal(handed.length, 3, 'the route reached createAgent once per member: ' + JSON.stringify(handed));
  assert.ok(!handed[0].reportsTo, 'the lead reports to no one');
  assert.deepEqual(handed.map((h) => h.fromTeam), ['marketing', 'marketing', 'marketing'], 'kosmos#11188: every member is handed the team it came with');
  for (const h of handed.slice(1)) assert.equal(h.reportsTo, made[0], h.name + ' is handed the lead\'s actual machine name');
  const proj = projects.readAll().find((x) => x.id === projectId);
  assert.deepEqual([...proj.agents].sort(), ['ana-reyes', 'leo-brand', 'maya-okafor']);
});

/* kosmos#10405, through the real route: a workflow team's answers are checked, the lead's brief carries them, and
   its answers file (setup-answers-<team>.md) lands in the project folder only on the making call (never on the name check), once. The answer
   to the page carries only the team and its specs. */
test('#10405: setup answers through the specs route: the check writes nothing, the making call writes the file once', async () => {
  const GUIDED = { ...TEAM, workflow: { promise: 'Your bills paid.', setup: [{ key: 'ledger', ask: 'Which system do you use?', choices: ['Xero', 'Other'] }] } };
  teamseed.setCatalogue({ ...CATALOGUE, teams: () => [GUIDED], team: (k) => (k === GUIDED.key ? GUIDED : null) });
  /* A team with a workflow comes with Kosmos+ (kosmos#10414, engine/plusteam.js), so this computer is made a subscriber
     for this test, the way server.plusteam-10414.test.js does it: through engine/remote's own functions. Without
     #10414 on the branch the swap changes nothing. */
  const remote = require('./engine/remote');
  const saved = { enrolled: remote.enrolled, kosmosPlus: remote.kosmosPlus, read: remote.read };
  remote.enrolled = () => true;
  remote.kosmosPlus = () => true;
  remote.read = () => ({ ok: true, standing: 'good' });
  try {
    const p = await call('POST', '/api/projects', { name: 'Bills 10405' });
    const projectId = (p.json && (p.json.project ? p.json.project.id : p.json.id));
    assert.ok(projectId, 'CONTROL: the project was made: ' + JSON.stringify(p.json));
    const folder = projects.readAll().find((x) => x.id === projectId).folder;
    const file = path.join(folder, 'setup-answers-marketing.md');
    const names = { lead: 'Rae Lind', content: 'Cal Moss', social: 'Ivy Holt' };

    const bad = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, setup: { ledger: 'Sage' } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /must be one of its choices/);

    const check = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, check: true, setup: { ledger: 'Xero' } });
    assert.equal(check.status, 200, JSON.stringify(check.json));
    assert.equal(fs.existsSync(file), false, 'the name check writes nothing');

    const make = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, setup: { ledger: 'Xero' } });
    assert.equal(make.status, 200, JSON.stringify(make.json));
    assert.deepEqual(Object.keys(make.json).sort(), ['specs', 'team']);
    assert.match(make.json.specs[0].spec.teamInstructions, /## Your setup[\s\S]*ledger \(Which system do you use\?\): Xero/);
    assert.match(make.json.specs[0].spec.teamInstructions, /A copy is kept in setup-answers-marketing\.md/, 'CONTROL: no file yet, so it is a copy');
    const retry = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, setup: { ledger: 'Xero' } });
    assert.deepEqual(retry.json, make.json, 'a plain retry finds its own file and is answered exactly as before');
    assert.match(fs.readFileSync(file, 'utf8'), /^- ledger: Xero$/m);

    fs.writeFileSync(file, '- ledger: Other\n');
    const again = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, setup: { ledger: 'Xero' } });
    assert.equal(again.status, 200);
    assert.equal(fs.readFileSync(file, 'utf8'), '- ledger: Other\n', 'a retry never writes over the file');
    assert.match(again.json.specs[0].spec.teamInstructions, /setup-answers-marketing\.md was already in your project folder/, 'and the brief says the file is older');
    const recheck = await call('POST', '/api/teams/seeded/marketing/specs', { names, project: projectId, check: true, setup: { ledger: 'Xero' } });
    assert.doesNotMatch(recheck.json.specs[0].spec.teamInstructions, /already in your project folder/, 'the name check looks at no folder');
  } finally { teamseed.setCatalogue(CATALOGUE); Object.assign(remote, saved); }
});

/* #4632, through the REAL engine/catalogue.js: nothing held, the list read downloads the published
   files (served here, verified against the shipped PUBLIC_KEY with their own signature), and the three
   routes then answer from them. The fixtures above stand in for the catalogue everywhere else in this
   file, and a fixture to an agreed shape hid a defect on this card once already (iteration 14). Last in
   the file: it stores a catalogue in the sandbox and merges its roles. */
test('#4632 through the real catalogue: nothing held, the list downloads it, and a real team builds', async () => {
  const http = require('node:http');
  const catalogue = require('./engine/catalogue');
  const published = path.join(__dirname, 'test-support', 'catalogue-published');
  const hits = [];
  const files = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\//, ''));
    hits.push(name);
    if (name !== 'catalogue.json' && name !== 'catalogue.json.sig') { res.writeHead(404); res.end(); return; }
    res.writeHead(200); res.end(fs.readFileSync(path.join(published, name)));
  });
  await new Promise((done) => files.listen(0, '127.0.0.1', done));
  const before = process.env.KOSMOS_CATALOGUE_BASE;
  process.env.KOSMOS_CATALOGUE_BASE = `http://127.0.0.1:${files.address().port}/`;
  catalogue.useKeyForTest(null);   // the shipped key, and forget anything read before
  teamseed.setCatalogue(null);     // the real module
  try {
    assert.equal(catalogue.status().loaded, false, 'control: this sandbox holds no catalogue');
    const s0 = await call('POST', '/api/teams/seeded/marketing/specs', { names: {} });
    assert.equal(s0.status, 503, 'specs does not download: with nothing held it says so');
    assert.equal(hits.length, 0, 'and asked the network for nothing');
    const l = await call('GET', '/api/teams/seeded');
    assert.equal(l.status, 200, JSON.stringify(l.json));
    assert.ok(hits.includes('catalogue.json') && hits.includes('catalogue.json.sig'), 'the list read downloaded both files: ' + hits.join());
    assert.ok(l.json.teams.length >= 1, 'and lists the published teams');
    assert.equal(catalogue.status().loaded, true);
    const key = l.json.teams[0].key;
    const d = await call('GET', '/api/teams/seeded/' + key);
    assert.equal(d.status, 200, JSON.stringify(d.json));
    assert.equal(d.json.members.filter((m) => m.reportsTo === null).length, 1, 'one lead');
    const names = {};
    for (const m of d.json.members) names[m.slot] = m.name;
    const s = await call('POST', '/api/teams/seeded/' + key + '/specs', { names });
    assert.equal(s.status, 200, JSON.stringify(s.json));
    assert.equal(s.json.specs.length, d.json.members.length);
    for (const x of s.json.specs) assert.ok(typeof x.spec.teamInstructions === 'string' && x.spec.teamInstructions.length > 0, x.slot + ' has its team section');
    // A row from another version of the team is refused as such.
    const c = await call('POST', '/api/teams/seeded/' + key + '/specs', { names: { ...names, 'no-such-seat': 'Zed' } });
    assert.equal(c.status, 400);
    assert.equal(c.json.error, teamseed.CHANGED);
  } finally {
    if (before === undefined) delete process.env.KOSMOS_CATALOGUE_BASE; else process.env.KOSMOS_CATALOGUE_BASE = before;
    teamseed.setCatalogue(CATALOGUE);
    await new Promise((done) => files.close(done));
  }
});

/* #4719/#4935: the specs route carries the team's one provider, account and model to every member (the engine test calls
   specs() directly, so dropping the two fields at the route would pass it). */
test('#4719/#4935: the specs route passes the provider, account and model through to every member', async () => {
  const names = { names: { lead: 'Maya', content: 'Leo', social: 'Ana' } };
  teamseed.setCatalogue({ ...CATALOGUE, status: () => ({ loaded: true }) });
  try {
  const s = await call('POST', '/api/teams/seeded/marketing/specs', { ...names, provider: 'openai', account: 'acct-7', model: 'gpt-5' });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.ok(s.json.specs.length > 0, JSON.stringify(s.json));
  for (const spec of s.json.specs) {
    assert.equal(spec.spec.provider, 'openai', JSON.stringify(spec));
    assert.equal(spec.spec.account, 'acct-7', JSON.stringify(spec));
    assert.equal(spec.spec.model, 'gpt-5', JSON.stringify(spec));   // #4935: and the team's one model
  }
  // CONTROL: without them, no member carries a provider or an account (Claude, as the single form sends it).
  const plain = await call('POST', '/api/teams/seeded/marketing/specs', names);
  assert.equal(plain.status, 200, JSON.stringify(plain.json));
  for (const spec of plain.json.specs) assert.ok(!('provider' in spec.spec) && !('account' in spec.spec) && !('model' in spec.spec), JSON.stringify(spec));
  } finally { teamseed.setCatalogue(CATALOGUE); }
});
