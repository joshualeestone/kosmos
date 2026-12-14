'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10432: the marketplace's modules on the board (shape decided on #10431). A module is one agent carrying one
 * written skill, published under the catalogue's top-level `modules` list.
 * - engine/catalogue.js reads the list, checks each entry and leaves a malformed one out alone, and builds the agent's
 *   instruction file: the skill with its name filled in, the running record every role gets, the messaging block;
 * - engine/teamseed.js lists a module after the teams, opens it, and builds it as ONE agent whose skill is its whole
 *   instructions (never a brief layered into a role), with setup answers worded for an agent added on its own;
 * - engine/plusteam.js locks it like a workflow team, a module this board cannot read included.
 * The catalogue is the published fixture plus modules, signed with a test key into a sandboxed data root.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-modules-10432-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../test-support/catalogue-fixture');
const catalogue = require('./catalogue');
const teamseed = require('./teamseed');
const plusteam = require('./plusteam');
const roles = require('./roles');
const messages = require('./messages');
const marketplaceswitch = require('./marketplaceswitch');
marketplaceswitch.setOn(true);   // modules, like workflow teams, are held back while the marketplace switch is off

const BASE = JSON.parse(fs.readFileSync(fixture.FIXTURE, 'utf8'));
const SKILL = ['You are **{{NAME}}**, a tidy-up helper.', '', 'You tidy one export at a time and list every change.', '', '## What you never do', '', '- Change the original.'];
function mod(over) {
  return {
    key: 'tidy-up', rank: 1, label: 'Tidy Up', blurb: 'Tidies an export', purpose: 'Messy in, tidy out',
    project: { name: 'Tidy exports', goal: 'Every export tidied, every change listed' },
    agent: { slot: 'module', title: 'Data Tidier', name: 'Matilda', focus: ['Tidies one export at a time'],
      avatar: { image: 'avatars/module-tidy-up.webp', imageSha256: 'a'.repeat(64), presentation: 'woman' } },
    skill: { label: 'Tidy Up', blurb: 'Tidies an export', firstAction: 'Give me one export.', instructions: SKILL },
    workflow: { promise: 'A tidy copy of every export', setup: [
      { key: 'date-format', ask: 'Which date format?', choices: ['2026-03-12', '12/03/2026'], default: '2026-03-12' },
      { key: 'folder', ask: 'Which folder?', optional: true }] },
    ...over,
  };
}
/** Store BASE plus `modules` (or with no modules key when undefined) as the board's signed catalogue. */
function hold(modules) {
  const c = { ...BASE, ...(modules === undefined ? {} : { modules }) };
  fixture.storeSigned(JSON.stringify(c, null, 1), catalogue.MIN_SERIAL);
  teamseed.setCatalogue(null);
}
const quiet = (fn) => { const e = console.error; console.error = () => {}; try { return fn(); } finally { console.error = e; } };

test('#10432: a catalogue without modules lists none, and its roles and teams read exactly as before (CONTROL: with modules, the same)', () => {
  hold(undefined);
  assert.deepEqual(catalogue.modules(), []);
  const teamsBefore = catalogue.teams();
  const rolesBefore = catalogue.rawRoles();
  hold([mod({})]);
  assert.equal(catalogue.modules().length, 1, 'CONTROL: the module is read');
  assert.deepEqual(catalogue.teams(), teamsBefore, 'teams are untouched by a modules list');
  assert.deepEqual(catalogue.rawRoles(), rolesBefore, 'roles are untouched by a modules list');
});

test('#10432: each malformed module is left out alone, never the catalogue; a repeated key is left out in every copy (CONTROL: the good ones by rank)', () => {
  const bad = [
    mod({ key: 'Bad Key' }), mod({ key: 'no-rank', rank: 1.5 }), mod({ key: 'no-project', project: null }),
    mod({ key: 'no-agent', agent: { slot: 'lead', title: 'x', name: 'y', focus: [] } }),
    mod({ key: 'no-skill', skill: { label: 'x', blurb: 'y', firstAction: 'z', instructions: [] } }),
    mod({ key: 'no-setup', workflow: undefined }),
    mod({ key: 'marker', skill: { label: 'x', blurb: 'y', firstAction: 'z', instructions: ['<!-- kosmos:x -->'] } }),
    mod({ key: 'template', skill: { label: 'x', blurb: 'y', firstAction: 'z', instructions: ['{{OTHER}}'] } }),
    mod({ key: 'too-long', skill: { label: 'x', blurb: 'y', firstAction: 'z', instructions: ['a'.repeat(128 * 1024 + 1)] } }),
  ];
  hold([mod({ key: 'second', rank: 2 }), ...bad, mod({ key: 'first', rank: 1 }), mod({ key: 'twice', rank: 3 }), mod({ key: 'twice', rank: 4, label: 'Dup' })]);
  const got = quiet(() => catalogue.modules());
  assert.deepEqual(got.map((m) => m.key), ['first', 'second'], 'neither copy of a key published twice is kept');
  assert.ok(catalogue.status().loaded, 'the catalogue itself was taken');
  for (const m of bad) assert.ok(catalogue.moduleProblem(m), 'refused: ' + m.key);
  assert.equal(catalogue.moduleProblem(mod({})), null, 'CONTROL: the well formed module passes');
});

test('#10432: the agent\'s instruction file is the skill with its name filled in, then the running record and the messaging block', () => {
  hold([mod({})]);
  const text = catalogue.moduleInstructions('tidy-up', 'Matilda');
  const skill = SKILL.join('\n').split('{{NAME}}').join('Matilda');
  assert.ok(text.startsWith(skill), 'the skill comes first, exactly');
  assert.ok(!text.includes('{{NAME}}'));
  assert.ok(text.includes(roles.SUMMARY_RHYTHM.trim()), 'the running record every role gets');
  assert.ok(text.includes(messages.START) && text.includes(messages.END), 'the messaging block');
  assert.equal(catalogue.moduleInstructions('no-such', 'Matilda'), null);
});

test('#10432: asked for modules (the marketplace), the list shows each after every team, as one agent that comes with Kosmos+ (CONTROL: teams unchanged)', () => {
  hold(undefined);
  const before = teamseed.list(undefined, { modules: true });
  hold([mod({})]);
  assert.deepEqual(teamseed.list(), before, 'not asked (the Team step dropdown): teams alone, exactly as before');
  const r = teamseed.list(undefined, { modules: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.teams.slice(0, before.teams.length), before.teams, 'the teams, in their order, are what they were');
  const last = r.teams[r.teams.length - 1];
  assert.deepEqual(last, { key: 'tidy-up', label: 'Tidy Up', blurb: 'Tidies an export', kind: 'module', rank: 1, count: 1, module: true,
    workflow: { promise: 'A tidy copy of every export', featured: false, questions: 2 }, plus: true });
});

test('#9738: a module carries its own look onto its tile; a malformed or missing one gives none (CONTROL: no look, as before)', () => {
  const tile = () => teamseed.list(undefined, { modules: true }).teams.find((t) => t.key === 'tidy-up');
  hold([mod({ look: { icon: 'book', colour: 'purple' } })]);
  assert.deepEqual(tile().look, { icon: 'book', colour: 'purple' }, 'the module\'s own look reaches its tile');
  hold([mod({ look: { icon: 'book', colour: 'purple', extra: 'x' } })]);
  assert.deepEqual(tile().look, { icon: 'book', colour: 'purple' }, 'only icon and colour are copied');
  for (const bad of [{ icon: 'book' }, { icon: 'Book!', colour: 'purple' }, { icon: 'book', colour: 7 }, ['book', 'purple'], 'book', null,
    { icon: 'b'.repeat(41), colour: 'purple' }]) {
    hold([mod({ look: bad })]);
    const t = tile();
    assert.ok(t, 'a malformed look (no marker in it) never drops the module: ' + JSON.stringify(bad));
    assert.equal('look' in t, false, 'a malformed look gives the tile none: ' + JSON.stringify(bad));
  }
  hold([mod({})]);
  assert.equal('look' in tile(), false, 'CONTROL: a module with no look has none, as before');
  // a look holding a template or comment marker falls under the catalogue's whole-entry marker rule: the module is left
  // out, as it is for a marker anywhere else in its entry (the safe direction; review 1)
  hold([mod({ look: { icon: '{{x}}', colour: 'red' } })]);
  assert.equal(tile(), undefined, 'a marker in the look leaves the module out, like a marker anywhere in it');
  hold([mod({ look: { icon: 'book', colour: '<!-- x -->' } })]);
  assert.equal(tile(), undefined, 'the same for a marker in the colour');
});

test('#10432: a module whose key is a team\'s is left out, so a key always means one thing', () => {
  const teamKey = BASE.teams[0].key;
  hold([mod({ key: teamKey })]);
  assert.equal(teamseed.list(undefined, { modules: true }).teams.filter((t) => t.key === teamKey).length, 1);
  assert.notEqual(teamseed.detail(teamKey).team.module, true, 'the key opens the team');
});

test('#10432: a module opens as one member, reporting to nobody, with its questions', () => {
  hold([mod({})]);
  const d = teamseed.detail('tidy-up');
  assert.equal(d.ok, true);
  assert.equal(d.team.module, true);
  assert.equal(d.team.lead, 'module');
  assert.deepEqual(d.team.project, { name: 'Tidy exports', goal: 'Every export tidied, every change listed' });
  assert.equal(d.team.workflow.setup.length, 2);
  assert.deepEqual(d.members, [{ slot: 'module', title: 'Data Tidier', role: 'ops', name: 'Matilda', reportsTo: null, portrait: true, presentation: 'woman', focus: ['Tidies one export at a time'] }]);
});

test('#10432: a module builds as ONE agent whose skill is its whole instructions; its role is the catalogue\'s when this board has it, else ops', () => {
  hold([mod({}), mod({ key: 'with-role', rank: 2, agent: { ...mod({}).agent, role: 'data' } }), mod({ key: 'odd-role', rank: 3, agent: { ...mod({}).agent, role: 'no-such-role' } })]);
  const deps = { taken: () => false, removed: () => false };
  const r = teamseed.specs({ team: 'tidy-up', names: { module: 'Matilda' }, project: 'p1' }, undefined, deps);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.module, true);
  assert.equal(r.specs.length, 1);
  const s = r.specs[0].spec;
  assert.equal(s.instructions, catalogue.moduleInstructions('tidy-up', 'Matilda'));
  assert.equal(s.teamInstructions, undefined, 'never layered into a role\'s text');
  assert.equal(s.role, 'ops');
  assert.equal(s.label, 'Data Tidier');
  assert.equal(s.reportsTo, null);
  assert.deepEqual(s.projects, ['p1']);
  assert.equal(teamseed.specs({ team: 'with-role', names: { module: 'Matilda' } }, undefined, deps).specs[0].spec.role, 'data');
  assert.equal(teamseed.specs({ team: 'odd-role', names: { module: 'Matilda' } }, undefined, deps).specs[0].spec.role, 'ops');
  const unnamed = teamseed.specs({ team: 'tidy-up', names: { module: '' } }, undefined, deps);
  assert.equal(unnamed.ok, false, 'a name is still required');
});

test('#10432: setup answers reach the module\'s agent, worded for an agent added on its own (CONTROL: a bad answer is refused)', () => {
  hold([mod({})]);
  const deps = { taken: () => false, removed: () => false };
  const bad = teamseed.specs({ team: 'tidy-up', names: { module: 'Matilda' }, project: 'p1', setup: { 'date-format': 'never' } }, undefined, deps);
  assert.equal(bad.ok, false);
  const r = teamseed.specs({ team: 'tidy-up', names: { module: 'Matilda' }, project: 'p1', setup: { 'date-format': '2026-03-12' } }, undefined, deps);
  assert.equal(r.ok, true, JSON.stringify(r));
  const ins = r.specs[0].spec.instructions;
  assert.match(ins, /## Your setup/);
  assert.match(ins, /before you were added/);
  assert.doesNotMatch(ins, /your team was made/);
  assert.match(ins, /- date-format \(Which date format\?\): 2026-03-12/);
  assert.equal(r.setup.file, 'setup-answers-tidy-up.md');
  assert.match(r.setup.text, /when this agent was added/);
  assert.doesNotMatch(r.setup.text, /team's lead/);
});

test('#10432: a module comes with Kosmos+, a module this board cannot read included; the words name a module', () => {
  hold([mod({}), mod({ key: 'unreadable', rank: 2, project: null })]);
  const no = { enrolled: () => true, kosmosPlus: () => false, read: () => ({ ok: true, standing: 'lapsed' }), refreshStandingIfStale: async () => {} };
  const yes = { enrolled: () => true, kosmosPlus: () => true, read: () => ({ ok: true, standing: 'good' }), refreshStandingIfStale: async () => {} };
  const cat = teamseed.catalogue();
  const p = plusteam.forTeam('tidy-up', cat, { remote: no });
  assert.equal(p.required, true);
  assert.equal(p.have, false);
  assert.match(p.because, /^This module comes with Kosmos\+/);
  assert.doesNotMatch(p.because, /this team/i, 'it says module where the team wording said this team');
  assert.deepEqual(plusteam.forTeam('tidy-up', cat, { remote: yes }), { required: true, have: true }, 'CONTROL: a subscriber may add it');
  const u = quiet(() => plusteam.forTeam('unreadable', cat, { remote: no }));
  assert.equal(u.required, true, 'a module the board cannot read still locks, never reads as free');
  assert.equal(plusteam.forTeam('no-such-module', cat, { remote: no }), null);
});

/* Review of the rebase (blind round 1): with a key published twice, the lock read the first copy (no setup, so free)
   while specs built the second (with a setup), so a computer without Kosmos+ made a locked module. Now neither copy is
   made, and the lock reads the copy that carries a setup. CONTROL: the same module published once is locked and, for
   a subscriber, made. */
test('#10432: a key published twice is never made, and its lock reads the copy with a setup (CONTROL: published once)', () => {
  const no = { enrolled: () => true, kosmosPlus: () => false, read: () => ({ ok: true, standing: 'lapsed' }), refreshStandingIfStale: async () => {} };
  const deps = { taken: () => false, removed: () => false };
  const names = { module: 'Matilda' };
  hold([mod({ key: 'x', rank: 1, workflow: undefined }), mod({ key: 'x', rank: 2 })]);
  const cat = teamseed.catalogue();
  const lock = quiet(() => plusteam.forTeam('x', cat, { remote: no }));
  assert.ok(lock && lock.required === true, 'the lock reads the copy that carries a setup: ' + JSON.stringify(lock));
  const built = quiet(() => teamseed.specs({ team: 'x', names }, undefined, deps));
  assert.equal(built.ok, false, 'and neither copy is made: ' + JSON.stringify(built));
  hold([mod({ key: 'x', rank: 2 })]);
  const once = teamseed.catalogue();
  assert.equal(plusteam.forTeam('x', once, { remote: no }).required, true, 'CONTROL: published once, it locks');
  assert.equal(teamseed.specs({ team: 'x', names }, undefined, deps).ok, true, 'CONTROL: published once, specs builds it');
});

test('#10432: the setup rewording never touches the person\'s answers (CONTROL: Kosmos\'s own sentence is reworded)', () => {
  hold([mod({ workflow: { promise: 'p', setup: [{ key: 'note', ask: 'Anything else?' }] } })]);
  const deps = { taken: () => false, removed: () => false };
  const said = 'I set this up before your team was made, once your team is working';
  const r = teamseed.specs({ team: 'tidy-up', names: { module: 'Matilda' }, project: 'p1', setup: { note: said } }, undefined, deps);
  assert.equal(r.ok, true, JSON.stringify(r));
  const ins = r.specs[0].spec.instructions;
  assert.ok(ins.includes('- note (Anything else?): ' + said), 'the answer is kept word for word');
  assert.match(ins, /answered these before you were added/, 'CONTROL: the fixed sentence is reworded');
});

test('#10432: with the marketplace switch off, the board lists, opens and locks no module (CONTROL: on, the same module is there)', () => {
  hold([mod({})]);
  marketplaceswitch.setOn(false);
  try {
    assert.deepEqual(catalogue.modules(), []);
    assert.equal(catalogue.rawModule('tidy-up'), null);
    assert.equal(catalogue.moduleEntry('tidy-up'), null);
    const l = teamseed.list(undefined, { modules: true });
    assert.ok(l.ok, JSON.stringify(l));
    assert.equal(l.teams.some((x) => x.key === 'tidy-up'), false, 'not listed for the marketplace either');
  } finally { marketplaceswitch.setOn(true); }
  assert.equal(catalogue.modules().length, 1, 'CONTROL: with the switch on it is read');
});

test('#10432: a module whose setup questions are malformed is left out, the rule a team\'s goes through (CONTROL: well formed)', () => {
  for (const workflow of [{}, { promise: 'p', setup: [] }, { promise: 'p', setup: [{ key: 'Bad Key', ask: 'x?' }] }]) {
    assert.equal(catalogue.moduleProblem(mod({ workflow })), 'its setup is malformed', JSON.stringify(workflow));
  }
  assert.equal(catalogue.moduleProblem(mod({})), null, 'CONTROL');
});

test('#10432: a module\'s lock sentence reads for a module', () => {
  const t = plusteam.forModule(plusteam.NOT_PLUS);
  assert.equal(t, 'This module comes with Kosmos+. Many other modules and teams here are free to add.');
});

/* A fetcher of the test's own that only says it was reached, so these lookups mean the same thing on every runner: the
   no-download guard reads NODE_TEST_CONTEXT and KOSMOS_CATALOGUE_BASE, which CI's suite sets differently (PR #10489 run
   48068511666 went past it to a real fetch). force skips a failure remembered from an earlier test. */
const REACHED = { force: true, fetcher: async () => { throw new Error('reached the download step'); } };

test('#10432: a team member in the slot "module" is looked up as the team\'s, never as a module (CONTROL: a module key still is)', async () => {
  const team = BASE.teams[0];
  const withSlot = { ...team, members: team.members.map((m, i) => (i === team.members.length - 1 ? { ...m, slot: 'module' } : m)) };
  const c = { ...BASE, teams: [withSlot, ...BASE.teams.slice(1)], modules: [mod({})] };
  fixture.storeSigned(JSON.stringify(c, null, 1), catalogue.MIN_SERIAL);
  teamseed.setCatalogue(null);
  const r = await catalogue.portrait(team.key, 'module');
  assert.doesNotMatch(String(r.because), /there is no module called/, 'the team\'s member was looked up: ' + JSON.stringify(r));
  const m = await catalogue.portrait('tidy-up', 'module', REACHED);
  assert.match(String(m.because), /reached the download step/, 'CONTROL: the module still is');
});

/* Review, blind round 3: prunePortraits kept only team portraits, so downloading one module's portrait deleted every
   other module's from disk. CONTROL: a file the catalogue does not name is still pruned, so the keep is not "prune nothing". */
test('#10432: downloading one module\'s portrait keeps every other module\'s (CONTROL: an unnamed file is still pruned)', async () => {
  const crypto = require('node:crypto');
  const webp = (seed) => {
    const payload = Buffer.from('portrait ' + seed + ' ');
    const head = Buffer.alloc(16);
    head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(8 + payload.length, 4); head.write('WEBP', 8, 'latin1'); head.write('VP8L', 12, 'latin1');
    return Buffer.concat([head, payload]);
  };
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const A = webp('module a'); const B = webp('module b');
  const av = (key, b) => ({ image: 'avatars/module-' + key + '.webp', imageSha256: sha(b), presentation: 'woman' });
  hold([mod({ key: 'mod-a', rank: 1, agent: { ...mod({}).agent, avatar: av('mod-a', A) } }),
    mod({ key: 'mod-b', rank: 2, agent: { ...mod({}).agent, avatar: av('mod-b', B) } })]);
  fs.mkdirSync(path.dirname(catalogue.portraitFile(sha(B))), { recursive: true });
  fs.writeFileSync(catalogue.portraitFile(sha(B)), B);
  const stray = catalogue.portraitFile('f'.repeat(64));
  fs.writeFileSync(stray, webp('stray'));
  const r = await catalogue.portrait('mod-a', 'module', { fetcher: async () => new Response(A, { status: 200 }) });
  assert.equal(r.ok, true, JSON.stringify(r.because));
  assert.equal(fs.existsSync(catalogue.portraitFile(sha(A))), true, 'the downloaded one is kept');
  assert.equal(fs.existsSync(catalogue.portraitFile(sha(B))), true, 'the other module\'s portrait is still on disk');
  assert.equal(fs.existsSync(stray), false, 'CONTROL: a file the catalogue does not name is pruned');
});

test('#10432: a module\'s portrait is looked up by its key and the slot "module"', async () => {
  hold([mod({})]);
  const r = await catalogue.portrait('tidy-up', 'module', REACHED);
  assert.equal(r.ok, false);
  assert.match(String(r.because), /reached the download step/, 'the module and its portrait were found');
  const missing = await catalogue.portrait('no-such', 'module');
  assert.match(missing.because, /there is no module called/);
});
