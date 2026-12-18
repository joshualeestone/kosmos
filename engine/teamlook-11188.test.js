'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11188: a project and an agent made from a marketplace team keep the team's key, and the board answers with the
   team's name and look read from the catalogue at that moment. Hermetic: a sandboxed data root and an injected catalogue. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamlook-11188-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const teamseed = require('./teamseed');
const projects = require('./projects');

const TEAM = { key: 'month-end-close', kind: 'business', rank: 1, label: 'Month-End Close Team', blurb: 'b', group: 'Finance',
  members: [{ slot: 'lead', role: 'ea', title: 'Close Lead', name: 'Alessandra', reportsTo: null, focus: [], avatar: {} }] };
const MOD = { key: 'csv-cleaner', rank: 1, label: 'CSV Cleaner', blurb: 'b', purpose: 'p', look: { icon: 'table', colour: 'teal' },
  project: { name: 'CSV', goal: 'g' }, agent: { slot: 'module', title: 'Cleaner', name: 'Matilda', focus: [] } };
const CAT = { teams: () => [TEAM], team: (k) => (k === TEAM.key ? TEAM : null), groupLooks: () => ({ Finance: { icon: 'ledger', colour: 'indigo' } }),
  moduleEntry: (k) => (k === MOD.key ? MOD : null) };

test.before(() => teamseed.setCatalogue(CAT));
test.after(() => teamseed.setCatalogue(null));

test('a stored key answers with the name and look the catalogue has now; a module says it is one', () => {
  assert.deepEqual(teamseed.teamOfKey('month-end-close'), { key: 'month-end-close', label: 'Month-End Close Team', look: { icon: 'ledger', colour: 'indigo' } });
  assert.deepEqual(teamseed.teamOfKey('csv-cleaner'), { key: 'csv-cleaner', label: 'CSV Cleaner', look: { icon: 'table', colour: 'teal' }, module: true });
});

test('no key is no team; a key this board cannot look up keeps the key alone, and nothing throws', () => {
  for (const v of [undefined, null, '', 7, {}, 'Not A Key', '../x']) assert.equal(teamseed.teamOfKey(v), null, String(v));
  const alone = { key: 'gone-team', label: null, look: null };
  assert.deepEqual(teamseed.teamOfKey('gone-team'), alone);
  assert.deepEqual(teamseed.teamOfKey('gone-team', null), alone, 'no catalogue at all');
  assert.deepEqual(teamseed.teamOfKey('gone-team', { team() { throw new Error('bad build'); } }), alone);
});

test('a project made from a team keeps it, after a fresh read too; one made by hand has none, whatever its name', () => {
  const a = projects.create({ name: 'Books', fromTeam: 'month-end-close' });
  const b = projects.create({ name: 'Month-End Close' });
  const row = (id) => projects.list(null).find((p) => p.id === id);
  assert.equal(row(a.id).team.label, 'Month-End Close Team');
  assert.equal(row(b.id).team, null);
  assert.equal(Object.prototype.hasOwnProperty.call(projects.readAll().find((p) => p.id === b.id), 'fromTeam'), false);
  projects.edit(a.id, { name: 'Our books' });
  assert.equal(row(a.id).team.key, 'month-end-close', 'a rename keeps the team');
});

test('a team that is not a key is refused before a folder is made', () => {
  const before = projects.readAll().length;
  for (const bad of [7, {}, 'Two Words', '../../etc']) assert.throws(() => projects.create({ name: 'Refused 11188', fromTeam: bad }), /not one Kosmos knows/);
  assert.equal(projects.readAll().length, before);
  assert.equal(fs.existsSync(path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'Refused 11188')), false);
});

test('the board asks on every poll, so the answer is kept a while, and a swapped catalogue is read at once', () => {
  let reads = 0;
  const counting = { ...CAT, team: (k) => { reads += 1; return CAT.team(k); } };
  teamseed.setCatalogue(counting);
  try {
    teamseed.teamOfKey('month-end-close');
    teamseed.teamOfKey('month-end-close');
    assert.equal(reads, 1, 'the second ask is answered from what was kept');
    const got = teamseed.teamOfKey('month-end-close');
    got.label = 'changed'; got.look.icon = 'changed';
    assert.equal(teamseed.teamOfKey('month-end-close').label, 'Month-End Close Team', 'a caller changing its copy changes nothing kept');
    assert.equal(teamseed.teamOfKey('month-end-close').look.icon, 'ledger');
    const RENAMED = { ...TEAM, label: 'Close Team' };
    teamseed.setCatalogue({ ...CAT, team: (k) => (k === TEAM.key ? RENAMED : null) });
    assert.equal(teamseed.teamOfKey('month-end-close').label, 'Close Team', 'a new catalogue is read at once');
    reads = 0;
    teamseed.teamOfKey('month-end-close', counting);
    teamseed.teamOfKey('month-end-close', counting);
    assert.equal(reads, 2, 'a catalogue handed in is always read: only the real one is kept');
    let ready = false;
    teamseed.setCatalogue({ ...CAT, team: (k) => (ready && k === TEAM.key ? TEAM : null) });
    assert.equal(teamseed.teamOfKey('month-end-close').label, null, 'not downloaded yet');
    ready = true;
    assert.equal(teamseed.teamOfKey('month-end-close').label, 'Month-End Close Team', 'a "not found" is not kept: the download is seen on the next ask');
  } finally { teamseed.setCatalogue(CAT); }
});
