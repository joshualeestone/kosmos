'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11188: an agent that came with a marketplace team carries it on its card, running or stopped, and as a member
   of a project, from the real producer (test-support/fleet). */
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-status-teamlook-11188-')));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const teamseed = require('./teamseed');
const projects = require('./projects');
const status = require('./status');
const fleet = require('../test-support/fleet');
test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });


const CAT = { teams: () => [], team: (k) => (k === 'support-inbox' ? { key: k, label: 'Support Inbox Team' } : null) };
const WANT = { key: 'support-inbox', label: 'Support Inbox Team', look: null };
test.before(() => teamseed.setCatalogue(CAT));
test.after(() => teamseed.setCatalogue(null));

test('a running agent: the team on its card and on its project membership; one made alone has null', () => {
  fleet.install([fleet.agent('derek', { state: 'idle', displayName: 'Derek' }), fleet.agent('dana', { state: 'idle', displayName: 'Dana' })]);
  store.writeProfile('derek', { fromTeam: 'support-inbox' });
  store.writeProfile('dana', { displayName: 'Dana' });
  const cards = status.snapshot().agents;
  const of = (n) => cards.find((c) => c.sessionName === n) || {};
  assert.deepEqual(of('derek').team, WANT);
  assert.equal(of('dana').team, null);
  const p = projects.create({ name: 'Inbox', agents: ['derek', 'dana'], roster: cards });
  const members = projects.list(cards).find((x) => x.id === p.id).agents;
  assert.deepEqual(members.map((m) => [m.sessionName, m.team]), [['derek', WANT], ['dana', null]]);
});

test('a project member whose card is not tied to the agent of that name shows no team', () => {
  fleet.install([fleet.agent('derek', { state: 'idle', displayName: 'Derek' })]);
  store.writeProfile('derek', { fromTeam: 'support-inbox' });
  const card = status.snapshot().agents.find((c) => c.sessionName === 'derek');
  const p = projects.create({ name: 'Tie', agents: ['derek'], roster: [card] });
  const teamOn = (c) => projects.list([c]).find((x) => x.id === p.id).agents[0].team;
  assert.deepEqual(teamOn(card), WANT, 'control: the same card, tied');
  assert.equal(teamOn({ ...card, isNamedOurs: false }), null);
});

test('a stopped agent keeps its team', (t) => {
  store.writeProfile('ghost', { fromTeam: 'support-inbox', displayName: 'Ghost' });
  status.setCreatedSource(() => ['ghost']);
  t.after(() => status.setCreatedSource(null));
  const g = status.snapshot().agents.find((c) => c.sessionName === 'ghost');
  assert.ok(g, 'fixture: the stopped agent is not on the board');
  assert.deepEqual(g.team, WANT);
});
