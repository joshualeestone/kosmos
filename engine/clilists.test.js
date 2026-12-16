'use strict';
process.env.TZ = 'UTC';   // kosmos#8288: the times in these lines are this computer's, and these fixtures are UTC
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const { agentLines, roleLines, teamLines, rosterRow } = require('./clilists');

test('#7748: the agent list says each agent, its role, and the word on its card', () => {
  const r = agentLines([
    { name: 'Ada', role: 'Researcher', state: 'Idle' },
    { name: 'Roo', role: null, state: 'Not running' },
    { name: 'Di', role: 'Writer' },
  ]);
  assert.deepEqual(r, { code: 0, lines: ['Ada  Researcher  Idle', 'Roo  no role recorded  Not running', 'Di  Writer  state not known'] });
});

const T = '2026-11-09T08:12:00.000Z';

test('kosmos#8288: an agent in an app-only state gets an indented line under its row; one in none gets nothing', () => {
  const r = agentLines([
    { name: 'Ada', role: 'R', state: 'Idle', unsentSince: T },
    { name: 'Roo', role: 'R', state: 'Idle' },
    { name: 'Di', role: 'R', state: 'Working', oneStepSince: T },
    { name: 'Lu', role: 'R', state: 'Idle', noMessageSince: T, restartsLately: 4 },
  ]);
  assert.deepEqual(r, { code: 0, lines: [
    'Ada  R  Idle',
    '  text unsent in its input box since 2026-11-09 08:12',
    'Roo  R  Idle',
    'Di  R  Working',
    '  no activity on its current step since 2026-11-09 08:12, with messages waiting behind it',
    'Lu  R  Idle',
    '  no message seen to reach it since 2026-11-09 08:12',
    '  restarted 4 times in the last half hour, stopping within minutes each time',
  ] });
});

test('kosmos#8288: unsent text is said for an idle card only, as the page says it', () => {
  assert.equal(rosterRow({ name: 'A', state: 'working', unsentInput: { since: T } }).unsentSince, undefined);
  assert.equal(rosterRow({ name: 'B', state: 'idle', unsentInput: { since: T } }).unsentSince, T);
});

test('kosmos#8288: the time on a line is this computer\'s, not UTC', () => {
  process.env.TZ = 'America/Chicago';
  try {
    assert.equal(agentLines([{ name: 'Ada', state: 'Idle', unsentSince: T }]).lines[1], '  text unsent in its input box since 2026-11-09 02:12');
  } finally { process.env.TZ = 'UTC'; }
});

test('kosmos#8288: the rules in rosterRow are still the ones the page reads for the same fields', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'web', 'index.html'), 'utf8');
  for (const rule of [
    "a.state === 'idle' && a.unsentInput",
    "a.deliveryStall.lastWhy === 'turn'",
    "typeof a.deliveryStall.words === 'string'",
    'a.crashLoop.looping === true',
    "a.state === 'working' && a.oneStep",   // kosmos#8304
    'Number.isFinite(Date.parse(a.oneStep.since))',   // kosmos#8304: the page's half that rosterRow copies
  ]) assert.ok(page.includes(rule), 'the page no longer reads: ' + rule + '; rosterRow in engine/clilists.js copies it');
});

test('kosmos#8288: a time that cannot be read says so rather than printing NaN', () => {
  const lines = agentLines([{ name: 'Ada', state: 'Idle', unsentSince: 'not a time' }]).lines;
  assert.equal(lines[1], '  text unsent in its input box since a time Kosmos could not read');
});

test('kosmos#8288: the roster row carries when, and never the words in the box', () => {
  const secret = 'my private note in the box';
  const row = rosterRow({ name: 'Ada', state: 'idle', cardWord: 'Idle', role: 'R', unsentInput: { since: T, text: secret }, composerText: secret });
  assert.deepEqual(row, { name: 'Ada', role: 'R', state: 'Idle', model: 'No model recorded', unsentSince: T });
  assert.doesNotMatch(JSON.stringify(row), /private note/);
});

test('kosmos#8288: the roster row follows the card: which stall, a crash loop, and nothing for a healthy agent', () => {
  assert.deepEqual(rosterRow({ name: 'H', cardWord: 'Idle', unsentInput: null, deliveryStall: null, crashLoop: null }), { name: 'H', role: null, state: 'Idle', model: 'No model recorded' });
  assert.equal(rosterRow({ name: 'A', deliveryStall: { since: T, lastWhy: 'turn', count: 2 } }).oneStepSince, T);
  const words = rosterRow({ name: 'B', deliveryStall: { since: T, words: 'it may be busy' } });
  assert.equal(words.noMessageSince, T);
  assert.equal(words.oneStepSince, undefined);
  assert.equal(rosterRow({ name: 'C', deliveryStall: { since: T } }).noMessageSince, undefined, 'the page shows nothing without its words');
  assert.equal(rosterRow({ name: 'D', crashLoop: { looping: true, count: 5 } }).restartsLately, 5);
  assert.equal(rosterRow({ name: 'E', crashLoop: { looping: false, count: 5 } }).restartsLately, undefined);
  assert.deepEqual(rosterRow({ name: 'F', profile: { role: 'From profile' }, role: 'parsed' }).role, 'From profile');
});

test('#7748: a partial list says so, and an empty partial list does not say there are none', () => {
  const some = agentLines([{ name: 'Ada', state: 'Idle' }], true).lines;
  assert.equal(some.length, 2);
  assert.match(some[1], /may be incomplete/);
  const none = agentLines([], true).lines;
  assert.equal(none.length, 1);
  assert.doesNotMatch(none[0], /no agents/);
  assert.match(none[0], /may be incomplete/);
});

test('#7748: no agents is said, and a bad row is skipped', () => {
  assert.deepEqual(agentLines([]).lines, ['There are no agents on this board yet.']);
  assert.deepEqual(agentLines(null).lines, ['There are no agents on this board yet.']);
  assert.deepEqual(agentLines([null, { role: 'x' }, { name: 'Ada', state: 'Idle' }]).lines, ['Ada  no role recorded  Idle']);
});

const ROLES = [
  { key: 'pm', label: 'Project Manager', group: 'Core' },
  { key: 'email', label: 'Email Assistant', group: 'Core' },
  { key: 'orders', label: 'Orders and Returns Specialist', group: 'Ecommerce' },
  { key: 'own', label: 'Describe it yourself' },
];

test('#7748: the roles come under their groups, a role with none under Other', () => {
  assert.deepEqual(roleLines(ROLES).lines, ['Core:', '  pm  Project Manager', '  email  Email Assistant', '', 'Ecommerce:', '  orders  Orders and Returns Specialist', '', 'Other:', '  own  Describe it yourself']);
});

test('#7748: a word narrows by key, label or group, in any case', () => {
  assert.deepEqual(roleLines(ROLES, 'EMAIL').lines, ['Core:', '  email  Email Assistant']);
  assert.deepEqual(roleLines(ROLES, 'returns').lines, ['Ecommerce:', '  orders  Orders and Returns Specialist']);
  assert.equal(roleLines(ROLES, 'ecommerce').lines.length, 2);
  assert.equal(roleLines(ROLES, 'email').code, 0);
});

test('#7748: no roles at all is said', () => {
  assert.deepEqual(roleLines([]), { lines: ['Kosmos has no roles to list right now.'], code: 0 });
});

test('#7748: a word that matches nothing says so and exits 1', () => {
  const r = roleLines(ROLES, 'zebra');
  assert.equal(r.code, 1);
  assert.match(r.lines[0], /No role matches "zebra"/);
});

test('kosmos#8304: a working agent on one tool call for minutes (#8286) gets its own line, with the time and the tool', () => {
  const row = rosterRow({ name: 'Ada', state: 'working', cardWord: 'Working', role: 'R', oneStep: { tool: 'Bash', since: T } });
  assert.deepEqual(row, { name: 'Ada', role: 'R', state: 'Working', model: 'No model recorded', longStepSince: T, longStepTool: 'Bash' });
  process.env.TZ = 'America/Chicago';
  try {
    assert.deepEqual(agentLines([row]).lines, ['Ada  R  Working  No model recorded', '  on one step since 2026-11-09 02:12: Bash']);
  } finally { process.env.TZ = 'UTC'; }
});

test('kosmos#8304: a working card only (as the page), and only a plain tool name travels', () => {
  assert.equal(rosterRow({ name: 'Ada', state: 'idle', oneStep: { tool: 'Bash', since: T } }).longStepSince, undefined, 'not on an idle card');
  assert.equal(rosterRow({ name: 'Ada', state: 'needs_you', oneStep: { tool: 'Bash', since: T } }).longStepSince, undefined);
  const odd = rosterRow({ name: 'Ada', state: 'working', oneStep: { tool: 'rm -rf "x"; echo', since: T } });
  assert.equal(odd.longStepSince, T, 'the time still travels');
  assert.equal(odd.longStepTool, undefined, 'a name that is not plain does not');
  process.env.TZ = 'America/Chicago';
  try {
    assert.equal(agentLines([odd]).lines[1], '  on one step since 2026-11-09 02:12', 'and the line names no tool rather than an empty or odd one');
  } finally { process.env.TZ = 'UTC'; }
  assert.equal(rosterRow({ name: 'Ada', state: 'working', oneStep: { tool: 'Bash', since: 'not a time' } }).longStepSince, undefined, 'a time the page would not show');
  assert.equal(rosterRow({ name: 'Ada', state: 'working', oneStep: { tool: 'Bash', since: 'Mon, 09 Nov 2026 08:12:00 GMT' } }).longStepSince, T, 're-emitted as ISO, not passed through');
  assert.deepEqual(agentLines([{ name: 'Ada', role: 'R', state: 'Working', longStepSince: T, longStepTool: 'x; rm' }]).lines.length, 2);
  assert.doesNotMatch(agentLines([{ name: 'Ada', role: 'R', state: 'Working', longStepSince: T, longStepTool: 'x; rm' }]).lines[1], /rm/, 'the printer checks the name again');
});

test('kosmos#8304: kept apart from the Windows turn stall (#7368), which has its own words and field', () => {
  const both = rosterRow({ name: 'Ada', state: 'working', oneStep: { tool: 'Bash', since: T }, deliveryStall: { since: T, lastWhy: 'turn', count: 2 } });
  assert.equal(both.oneStepSince, T);
  assert.equal(both.longStepSince, T);
  const lines = agentLines([both]).lines;
  assert.equal(lines.filter((l) => /no activity on its current step/.test(l)).length, 1);
  assert.equal(lines.filter((l) => /^  on one step since /.test(l)).length, 1);
});

test('kosmos#7977: a "Can\'t tell" row says which of the three shapes it is, from the card alone', () => {
  const ct = "Can't tell";
  assert.equal(rosterRow({ name: 'A', cardWord: ct, isNamedOurs: true, paneless: true }).cantTell, 'no-window');
  assert.equal(rosterRow({ name: 'B', cardWord: ct, isNamedOurs: true, running: false, jobRunningUnseen: true }).cantTell, 'unseen');
  assert.equal(rosterRow({ name: 'C', cardWord: ct, isNamedOurs: true, state: 'unknown' }).cantTell, 'unread');
  // CONTROL: any other word carries none of it, even on a paneless card with a report.
  const idle = rosterRow({ name: 'D', cardWord: 'Idle', isNamedOurs: true, paneless: true }, { state: 'idle', at: T });
  assert.deepEqual(Object.keys(idle).sort(), ['model', 'name', 'role', 'state']);
  // Review 1: a stranger's session that shares a name is not the agent: no shape, no report.
  const stranger = rosterRow({ name: 'E', cardWord: ct, isNamedOurs: false, state: 'unknown' }, { state: 'working', at: T });
  assert.deepEqual(Object.keys(stranger).sort(), ['model', 'name', 'role', 'state']);
  assert.deepEqual(Object.keys(rosterRow({ name: 'F', cardWord: ct, state: 'unknown' }, { state: 'working', at: T })).sort(), ['model', 'name', 'role', 'state'], 'a card that does not say it is ours got a shape');
});

test('kosmos#7977: the word is the board\'s own, and every self-report state travels while no other does', () => {
  const { STATE_COPY } = require('./cardlabel');
  const { STATES } = require('./selfreport');
  assert.equal(STATE_COPY.unknown, "Can't tell", 'the card word changed; the fixtures above name it');
  for (const st of STATES) {
    assert.equal(rosterRow({ name: 'A', cardWord: STATE_COPY.unknown, isNamedOurs: true }, { state: st, at: T }).lastReportState, st, st + ' did not travel');
  }
  assert.equal(rosterRow({ name: 'A', cardWord: STATE_COPY.unknown, isNamedOurs: true }, { state: 'rate_limited', at: T }).lastReportState, undefined);
  // Review 2: and no state beyond selfreport's own: the printed list is pinned equal, not just a superset.
  const src = require('node:fs').readFileSync(require.resolve('./clilists'), 'utf8');
  const listed = JSON.parse(src.match(/const REPORT_STATES = new Set\((\[[^\]]*\])\)/)[1].replace(/'/g, '"'));
  assert.deepEqual(listed, [...STATES]);
});

test('kosmos#7977: the last report travels as a state and a time only, and "never reported" is its own fact', () => {
  const ct = "Can't tell";
  const ours = { name: 'A', cardWord: ct, isNamedOurs: true, paneless: true };
  const r = rosterRow(ours, { state: 'working', at: T, final: 'SECRET words', because: 'x' });
  assert.deepEqual(r, { name: 'A', role: null, state: ct, model: 'No model recorded: set it in AI Settings', cantTell: 'no-window', lastReportState: 'working', lastReportAt: T });
  assert.deepEqual(Object.keys(rosterRow(ours, { state: 'nonsense', at: T })).sort(), ['cantTell', 'model', 'name', 'role', 'state'], 'an unknown state travelled');
  assert.deepEqual(Object.keys(rosterRow(ours, { state: 'idle', at: 'not a time' })).sort(), ['cantTell', 'model', 'name', 'role', 'state'], 'an unreadable time travelled');
  assert.equal(rosterRow(ours, { never: true }).neverReported, true);
  assert.equal(rosterRow(ours, null).neverReported, undefined, 'no record read is not "never reported"');
  assert.equal(rosterRow(ours, { found: false }).neverReported, undefined, 'a raw unread record is not "never reported"');
});

test('kosmos#7977: the list prints the shape and the last report under a "Can\'t tell" row', () => {
  const ct = "Can't tell";
  const r = agentLines([
    { name: 'Elif', role: 'R', state: ct, cantTell: 'no-window', lastReportState: 'needs_you', lastReportAt: T },
    { name: 'Theo', role: 'R', state: ct, cantTell: 'unseen', neverReported: true },
    { name: 'Vivi', role: 'R', state: ct, cantTell: 'unread' },
    { name: 'Ada', role: 'R', state: 'Idle' },
  ]);
  assert.deepEqual(r, { code: 0, lines: [
    'Elif  R  ' + ct,
    '  no window on this computer to read: Kosmos knows it only from its own reports',
    '  last report: needs you at 2026-11-09 08:12',
    'Theo  R  ' + ct,
    '  its job is running, but not anywhere Kosmos can see it',
    '  it has never reported to this board',
    'Vivi  R  ' + ct,
    '  Kosmos reaches it on this computer but cannot tell what it is doing now',
    'Ada  R  Idle',
  ] });
});

/* kosmos#11022: `kosmos agent teams`. The rows as GET /api/teams/seeded?modules=1 sends them (engine/teamseed.js list):
   already in the catalogue's order, modules last. */
const TEAMS = [
  { key: 'accounts-payable', label: 'Accounts Payable Team', blurb: 'Pays the bills on time.', kind: 'business', rank: 1, count: 3,
    group: 'Finance', workflow: { promise: 'Bills paid', featured: true, questions: 3 }, plus: true },
  { key: 'launch-crew', label: 'Launch Crew', blurb: 'Ships a product launch.', kind: 'business', rank: 2, count: 4 },
  { key: 'family-budget', label: 'Family Budget Team', blurb: 'Keeps the household on budget.', kind: 'personal', rank: 1, count: 2, group: 'Home' },
  { key: 'csv-cleaner', label: 'CSV Cleaner', blurb: 'Tidies a spreadsheet export.', kind: 'module', rank: 1, count: 1, module: true,
    workflow: { promise: 'Clean data', featured: false, questions: 1 }, plus: true },
];

test('#11022: each team under its heading, with its count, its tags and its blurb; modules last', () => {
  assert.deepEqual(teamLines(TEAMS), { code: 0, lines: [
    'Finance:',
    '  accounts-payable  Accounts Payable Team  (3 agents, workflow included, Kosmos+)',
    '      Pays the bills on time.',
    '',
    'Business:',
    '  launch-crew  Launch Crew  (4 agents)',
    '      Ships a product launch.',
    '',
    'Home:',
    '  family-budget  Family Budget Team  (2 agents)',
    '      Keeps the household on budget.',
    '',
    'Modules:',
    '  csv-cleaner  CSV Cleaner  (1 agent, workflow included, Kosmos+)',
    '      Tidies a spreadsheet export.',
  ] });
});

test('#11022: a word narrows by key, label, heading or blurb, in any case', () => {
  assert.deepEqual(teamLines(TEAMS, 'PAYABLE').lines.slice(0, 2), ['Finance:', '  accounts-payable  Accounts Payable Team  (3 agents, workflow included, Kosmos+)']);
  assert.deepEqual(teamLines(TEAMS, 'household').lines, ['Home:', '  family-budget  Family Budget Team  (2 agents)', '      Keeps the household on budget.']);
  assert.deepEqual(teamLines(TEAMS, 'modules').lines[0], 'Modules:');
  assert.equal(teamLines(TEAMS, 'business').lines[0], 'Business:');   // a kind heading matches too
  assert.equal(teamLines(TEAMS, 'launch').code, 0);
});

test('#11022: a word that matches nothing says so and exits 1; no teams at all is said', () => {
  assert.deepEqual(teamLines(TEAMS, 'zebra'), { lines: ['No team matches "zebra". kosmos agent teams lists them all.'], code: 1 });
  assert.deepEqual(teamLines([]), { lines: ['Kosmos has no ready-made teams to list right now.'], code: 0 });
  assert.deepEqual(teamLines(null).code, 0);
});

test('#11022: words from the catalogue stay on one line each, and a row without a key is skipped', () => {
  const r = teamLines([{ key: 'odd', label: 'Two\nlines', blurb: 'A\tblurb\u001b[2J', kind: 'business', count: 2, group: 'Ops\rTeam' }, { label: 'no key' }]);
  assert.deepEqual(r.lines, ['Ops Team:', '  odd  Two lines  (2 agents)', '      A blurb [2J']);
});

test('#11022: no count, no blurb and an unknown kind are left out rather than guessed', () => {
  assert.deepEqual(teamLines([{ key: 'x', label: 'X', kind: 'galactic' }]).lines, ['Other teams:', '  x  X']);
});

test('#11022: the rows the route really sends read as intended (teamseed.list on a catalogue, not a hand fixture)', () => {
  const teamseed = require('./teamseed');
  const member = (slot, reportsTo) => ({ slot, role: 'ops', title: 'T', name: 'N', focus: 'F', reportsTo });
  const cat = {
    teams: () => [
      { key: 'ap', label: 'AP Team', blurb: 'Pays bills.', kind: 'business', rank: 1, group: 'Finance', members: [member('lead', null), member('clerk', 'lead')],
        workflow: { promise: 'Bills paid', setup: [{ key: 'bank', ask: 'Which bank?' }] } },
      { key: 'trip', label: 'Trip Planner', blurb: 'Plans a trip.', kind: 'personal', rank: 1, members: [member('lead', null)] },
    ],
    groupLooks: () => ({}),
  };
  const r = teamseed.list(cat, { modules: true });
  assert.equal(r.ok, true);
  const lines = teamLines(r.teams).lines;
  assert.equal(lines[0], 'Finance:');
  assert.match(lines[1], /^ {2}ap {2}AP Team {2}\(2 agents, workflow included, Kosmos\+\)$/);
  assert.equal(lines[2], '      Pays bills.');
  assert.deepEqual(lines.slice(3), ['', 'Personal and family:', '  trip  Trip Planner  (1 agent)', '      Plans a trip.']);
});

test('kosmos#11295: a switched-off swarm says it is paused under its row, whatever its card\'s word; nobody else does', () => {
  const card = (swarm, more = {}) => ({ name: 'Ada', role: 'R', state: 'idle', cardWord: 'Idle', isNamedOurs: true, swarm, ...more });
  const said = (c) => agentLines([rosterRow(c)]).lines.slice(1);
  assert.deepEqual(said(card({ active: false, pausedBecause: 'limit' })),
    ['  paused, so a direct message to it is refused: it reached today\'s token limit and starts again tomorrow, or when the person sets it to Active in Swarm Settings']);
  assert.deepEqual(said(card({ active: false, pausedBecause: 'stopped' })), ['  paused, so a direct message to it is refused: it was stopped, until the person sets it to Active in Swarm Settings']);
  assert.deepEqual(said(card({ active: false, pausedBecause: 'person' })), ['  paused, so a direct message to it is refused: until the person sets it to Active in Swarm Settings']);
  // A reason this build does not know, or none, is still a pause: msg refuses it all the same.
  for (const because of [null, undefined, 'constructor', 'later-reason']) {
    assert.equal(rosterRow(card({ active: false, pausedBecause: because })).paused, 'person', String(because));
  }
  // CONTROLS: an active swarm, an ordinary agent, a stranger's session that shares the name, and one that is not running.
  for (const c of [card({ active: true, pausedBecause: null }), card(null), card({ active: false, pausedBecause: 'limit' }, { isNamedOurs: false }),
    card({ active: false, pausedBecause: 'limit' }, { running: false, cardWord: 'Stopped' })]) {
    assert.equal(rosterRow(c).paused, undefined);
    assert.deepEqual(said(c), []);
  }
  // A word off the wire that is not one of ours prints nothing.
  assert.deepEqual(agentLines([{ name: 'Ada', state: 'Idle', paused: 'toString' }]).lines.length, 1);
});
