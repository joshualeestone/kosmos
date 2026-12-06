'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9837: what a project's members reach, in `kosmos project show`. A person asked a room for work in a tool no
   member was connected to; nobody could take it, and nothing said so, because no member could see what the others
   reach. These tests pin the three things that list must hold: names only, "connected" never "working", and the two
   things that really differ by member (the person's own app plugins, and what a member found working). */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'roomconn-9837-'));
process.env.AGENT_WORKFORCE_DATA = path.join(DIR, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(DIR, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(DIR, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const rc = require('./roomconnections');
const v = require('./projectview');
const projects = require('./projects');
const fleet = require('../test-support/fleet');

test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
/* Real rows: fleet's cards through projects.describe, never a hand-built row (fixture-discipline). */
const BOARD = fleet.install([fleet.agent('mira', { state: 'idle' }), fleet.agent('noor', { state: 'idle' }), fleet.agent('odo', { state: 'idle' })]);
test.after(() => BOARD.restore());
const RAW = { id: 'shop', name: 'Shop', folder: '/p/shop', agents: ['mira', 'noor', 'odo'], tasks: [] };
const SECRET_FOLDER = '/Users/someone/.claude-work-account';
const REACH = {
  mira: { reaches: true, reason: 'reaches', loads: [] },
  noor: { reaches: false, reason: 'separate-account-folder', folder: SECRET_FOLDER, missing: ['plugin-secret-id'], loads: ['tickets', 'crm@acme'] },
  odo: { reaches: false, reason: 'codex-isolated-runtime' },
};
const HELD = [
  { name: 'GitHub', route: '/api/github', how: 'sign-in', held: true },
  { name: 'Vercel', route: '/api/vercel', how: 'sign-in', held: false },
  { name: 'Brave Search', route: '/api/brave', how: 'token', held: null },
  { name: 'Notion', route: '/api/notion', how: 'token', held: true },
];
const FOUND = [
  { key: 'trello', name: 'Trello', kind: 'kosmos', actions: [{ action: 'read a board', outcome: 'works', by: 'noor' }], notWorking: 0 },
  { key: 'jira', name: 'Jira', kind: 'kosmos', actions: [{ action: 'read', outcome: 'failed', by: 'noor' }], notWorking: 1 },
  { key: 'figma', name: 'Figma', kind: 'kosmos', actions: [{ action: 'read', outcome: 'works', by: 'mira' }], notWorking: 0 },
];
const overview = (connections) => v.overviewOf(projects.describe(RAW, BOARD.agents, [RAW]), BOARD.agents, {
  folderOf: (n) => path.join(DIR, 'none-' + n), readBrief: () => ({ goal: null, done: null, found: false }),
  ...(connections ? { connections } : {}),
});
const SOURCES = { held: HELD, found: FOUND, reachOf: (name) => REACH[name] || null };
const byName = (o, name) => o.members.find((m) => m.name === name || String(m.name).toLowerCase() === name);

test('kosmos#9837: the computer\'s connections are the stored ones only, by name', () => {
  assert.deepEqual(rc.computerConnections(HELD), { connected: ['GitHub', 'Notion'], unsure: ['Brave Search'] });
  // Review 1: a sign-in service whose tool shows no sign-in is NOT known to be absent. It is named apart, and a
  // row that is known absent (held false) is in neither list.
  assert.deepEqual(rc.computerConnections([{ name: 'GitHub', held: null }, { name: 'Vercel', held: false }]), { connected: [], unsure: ['GitHub'] });
  assert.equal(rc.computerConnections(null), null, 'a list that could not be read is unknown, not empty');
  assert.deepEqual(rc.computerConnections([{ name: 'GitHub', held: true }, { name: 'github', held: true }]).connected, ['GitHub'], 'one name once');
});

test('kosmos#9837 review 1: "none connected" is never said of a service only a live check could answer for', () => {
  const lines = v.renderShow({ project: overview({ held: [{ name: 'GitHub', held: null }, { name: 'Vercel', held: null }], found: [], reachOf: () => null }) });
  assert.equal(lines.includes('  On this computer, for every member: none connected; Kosmos cannot tell without asking the service: GitHub, Vercel'), true, lines.join('\n'));
  // CONTROL: with nothing unsure, the plain sentence stands alone.
  const plain = v.renderShow({ project: overview({ held: [{ name: 'Vercel', held: false }], found: [], reachOf: () => null }) });
  assert.equal(plain.includes('  On this computer, for every member: none connected'), true);
});

test('kosmos#9837 review 1: no sentence says "its own Claude account"; a Codex or vendor agent is never called one', () => {
  // What the board really answers for a Codex agent when the person's Codex app has nothing: no-evidence.
  const codexNothing = { reaches: null, reason: 'no-evidence' };
  const lines = rc.renderLines({ connections: { computer: [] }, members: [
    { name: 'Odo', connections: rc.memberConnections('odo', codexNothing, []) },
    { name: 'Vee', connections: rc.memberConnections('vee', { reaches: false, reason: 'separate-account-folder', folder: '/vendor' }, []) },
    { name: 'Gem', connections: rc.memberConnections('gem', { reaches: null, reason: 'not-applicable' }, []) },
  ] });
  assert.equal(lines.some((l) => /Claude account/.test(l)), false, lines.join('\n'));
  assert.equal(lines.includes('  Odo: nothing the person\'s own app has is missing for it'), true, lines.join('\n'));
  assert.equal(lines.includes('  Vee: the person\'s own app plugins and connectors do NOT reach it (it runs on a separate account)'), true);
  assert.equal(lines.includes('  Gem: it runs on another AI, which does not load the person\'s Claude or Codex plugins'), true);
});

test('kosmos#9837 review 1 (the card\'s check): the member whose Claude folder loads a connector is named for it, by name', () => {
  // Exactly one member loads "tickets": the list names that member for it, and nobody else.
  const lines = v.renderShow({ project: overview(SOURCES) });
  const withIt = lines.filter((l) => /tickets/.test(l));
  assert.equal(withIt.length, 1, lines.join('\n'));
  assert.match(withIt[0], /^ {2}noor: .*; its Claude folder loads: crm@acme, tickets; it has found working: Trello$/i);
  assert.match(lines.find((l) => /^ {2}mira:/i.test(l)), /; its Claude folder loads no plugin or MCP server; /);
  // CONTROL: a room where no member loads it names nobody for it, and a member Kosmos cannot read says nothing of it.
  const none = v.renderShow({ project: overview({ held: [], found: [], reachOf: (n) => (n === 'odo' ? REACH.odo : { reaches: true, reason: 'reaches', loads: [] }) }) });
  assert.equal(none.some((l) => /tickets/.test(l)), false);
  assert.equal(/loads/.test(none.find((l) => /^ {2}odo:/i.test(l))), false, 'a Codex member was given a list Kosmos cannot read');
  assert.match(none.slice(-3).join(' '), /Not listed: a connector added only in the person's claude\.ai account .* ask in the room who has it before saying nobody does\./);
});

test('kosmos#9837 review 1: a word this module does not know reads as not known, and never throws', () => {
  for (const word of ['__proto__', 'constructor', 'toString', 'brand-new']) {
    const lines = rc.renderLines({ connections: { computer: [] }, members: [{ name: 'X', connections: { plugins: word, found: [] } }] });
    assert.equal(lines.includes('  X: whether the person\'s own app plugins reach it is not known'), true, word + ': ' + lines.join(' | '));
  }
});

test('kosmos#9837 review 1: found working is every action that member recorded, and an outside service says so', () => {
  const found = [
    { key: 'gh', name: 'GitHub', kind: 'kosmos', actions: [{ action: 'list issues', outcome: 'works', by: 'noor' }, { action: 'create release', outcome: 'needs-scope', by: 'noor' }] },
    { key: 'gh2', name: 'GitHub', kind: 'other', actions: [{ action: 'read', outcome: 'works', by: 'mira' }, { action: 'write', outcome: 'failed', by: 'noor' }] },
  ];
  assert.deepEqual(rc.foundBy('noor', found), [], 'one action noor found not working takes the service off its list');
  assert.deepEqual(rc.foundBy('mira', found), ['GitHub (outside Kosmos)'], 'another member\'s failure does not count against mira, and the plugin is not Kosmos\'s own GitHub');
});

test('kosmos#9837: a member\'s plugin reach is one of five words, and carries no folder and no plugin id', () => {
  assert.deepEqual(rc.pluginsWord(REACH.mira), { plugins: 'yes' });
  assert.deepEqual(rc.pluginsWord(REACH.noor), { plugins: 'no', why: 'account' });
  assert.deepEqual(Object.keys(rc.memberConnections('noor', REACH.noor, [])).sort(), ['found', 'loads', 'plugins', 'why'], 'a member carries only these');
  assert.deepEqual(rc.pluginsWord(REACH.odo), { plugins: 'no', why: 'codex' });
  assert.deepEqual(rc.pluginsWord({ reaches: null, reason: 'not-applicable' }), { plugins: 'na' });
  assert.deepEqual(rc.pluginsWord({ reaches: null, reason: 'no-evidence' }), { plugins: 'same' });
  for (const unknown of [null, undefined, 'x', {}, { reaches: null, reason: 'unknown' }, { reaches: false, reason: 'something-new' }]) {
    assert.deepEqual(rc.pluginsWord(unknown), { plugins: 'unknown' });
  }
});

test('kosmos#9837: "found working" is what THAT member found, and only what works', () => {
  assert.deepEqual(rc.foundBy('noor', FOUND), ['Trello'], 'Jira failed for noor, Figma was found by someone else');
  assert.deepEqual(rc.foundBy('mira', FOUND), ['Figma']);
  assert.deepEqual(rc.foundBy('odo', FOUND), []);
  assert.deepEqual(rc.foundBy('noor', null), []);
});

test('kosmos#9837: the overview carries the list only when the sources are handed in', () => {
  const without = overview(null);
  assert.equal('connections' in without, false, 'CONTROL: no sources, no connections');
  assert.equal(without.members.every((m) => !('connections' in m)), true);
  const o = overview(SOURCES);
  assert.deepEqual(o.connections, { computer: ['GitHub', 'Notion'], unsure: ['Brave Search'] });
  assert.deepEqual(byName(o, 'mira').connections, { plugins: 'yes', loads: [], found: ['Figma'] });
  assert.deepEqual(byName(o, 'noor').connections, { plugins: 'no', why: 'account', loads: ['crm@acme', 'tickets'], found: ['Trello'] });
  assert.deepEqual(byName(o, 'odo').connections, { plugins: 'no', why: 'codex', found: [] });
});

test('kosmos#9837: nothing but names leaves: no account folder, no plugin id, no route, in the payload or the lines', () => {
  const o = overview(SOURCES);
  const lines = v.renderShow({ project: o }).join('\n');
  for (const text of [JSON.stringify(o), lines]) {
    assert.equal(text.includes(SECRET_FOLDER), false, 'the account folder left');
    assert.equal(text.includes('plugin-secret-id'), false, 'the list of what is missing left');
    assert.equal(text.includes('/api/notion'), false, 'a route left');
  }
  // CONTROL: the sources really held them, so the assertions above could have failed.
  assert.equal(JSON.stringify(SOURCES.reachOf('noor')).includes(SECRET_FOLDER), true);
});

test('kosmos#9837: project show says who reaches what, says "connected" and never "working" of a stored key', () => {
  const lines = v.renderShow({ project: overview(SOURCES) });
  const at = lines.findIndex((l) => /^Connections \(names only/.test(l));
  assert.notEqual(at, -1, 'no Connections section');
  const section = lines.slice(at);
  assert.match(section[0], /"connected" means a sign-in or key is stored, not that Kosmos checked it still works/);
  assert.equal(section[1], '  On this computer, for every member: GitHub, Notion; Kosmos cannot tell without asking the service: Brave Search');
  assert.match(section.find((l) => /^ {2}mira:/i.test(l)), /reach it; its Claude folder loads no plugin or MCP server; it has found working: Figma$/);
  assert.match(section.find((l) => /^ {2}noor:/i.test(l)), /do NOT reach it \(it runs on a separate account\); its Claude folder loads: crm@acme, tickets; it has found working: Trello$/);
  assert.match(section.find((l) => /^ {2}odo:/i.test(l)), /do NOT reach it \(Codex keeps them out\)$/);
  assert.match(section[section.length - 1], /connections are added under Settings, Connections; a plugin or connector, in the person's own Claude or Codex app\.$/);
  // The only "working" in the section is what a member itself found working.
  assert.equal(section.filter((l) => /working/.test(l)).every((l) => /it has found working: /.test(l)), true);
});

test('kosmos#9837: an older board sends no connections, and project show prints nothing about them', () => {
  const lines = v.renderShow({ project: overview(null) });
  assert.equal(lines.some((l) => /Connections/.test(l)), false);
  assert.deepEqual(rc.renderLines(null), []);
  assert.deepEqual(rc.renderLines({ members: [] }), []);
});

test('kosmos#9837: nobody connected, and a list that could not be read, each say so plainly', () => {
  const none = v.renderShow({ project: overview({ held: [], found: [], reachOf: () => null }) });
  assert.equal(none.includes('  On this computer, for every member: none connected'), true);
  assert.match(none.find((l) => /^ {2}mira:/i.test(l)), /is not known$/);
  const unread = v.renderShow({ project: overview({ held: null, found: [], reachOf: () => { throw new Error('boom'); } }) });
  assert.equal(unread.includes('  On this computer, for every member: Kosmos could not read them just now'), true);
  assert.match(unread.find((l) => /^ {2}noor:/i.test(l)), /is not known$/, 'a reach read that throws is unknown, and the view still comes');
});

test('kosmos#9837: a name is one safe line', () => {
  assert.equal(rc.nameOf('No\ntion\u2028 X'), 'No tion X');
  assert.equal(rc.nameOf('a'.repeat(200)).length, rc.MAX_NAME);
  assert.equal(rc.nameOf(42), '');
  const lines = rc.renderLines({ connections: { computer: ['Evil\nMembers (9):'] }, members: [] });
  assert.equal(lines.every((l) => !/\n/.test(l)), true);
});

test('kosmos#9837: a member\'s project instructions say to use that list, and name no connection of this computer', () => {
  const P = [{ id: 'shop', name: 'Shop', folder: '/p/shop', agents: ['mira'], tasks: [] }];
  const flat = projects.blockBody(P, 'mira').replace(/\s+/g, ' ');   // pins the words, not where they wrap
  assert.ok(flat.includes('When a request in a room needs an outside tool, run'));
  assert.ok(/project show <project-id>`: it names what is connected on this computer and what each member loads\. Hand the request to a member listed with the tool, by name in the room\./.test(flat));
  assert.ok(flat.includes('If it is listed for nobody and nobody has asked yet, ask the room who has it; if nobody does, say so.'));
  // The block carries knowledge, never this computer's state: none of the stored connections is named in it.
  for (const c of HELD) assert.equal(flat.includes(c.name), false, c.name + ' is named in the instructions');
  // CONTROL: a block with no member does not carry it, as the other member rules.
  assert.equal(projects.blockBody(P, '').includes('needs an outside tool'), false);
});

test('kosmos#9837 review 2: only a plain name is shown; a path, a URL with a password or a token is counted, never shown', () => {
  const SECRETS = ['/Users/someone/secret/plugin', 'https://user:pw@host/mcp?key=sk-abc', 'sk-live_abc=', 'a' + '\\' + 'b', '..', '-x', '[object Object]', 'a'.repeat(61)];
  const reach = { reaches: true, reason: 'reaches', loads: [...SECRETS, { id: 'x' }, 7, 'ok@market', 'tickets', 'Tickets', 'my server.v2+x'] };
  const mc = rc.memberConnections('mira', reach, []);
  assert.deepEqual(mc.loads, ['my server.v2+x', 'ok@market', 'tickets']);
  assert.equal(mc.loadsMore, SECRETS.length + 3, 'each entry that is not a plain name is counted, and the second spelling of tickets once');
  const o = overview({ held: [], found: [], reachOf: (n) => (n === 'mira' ? reach : null) });
  const lines = v.renderShow({ project: o });
  const all = JSON.stringify(o) + lines.join('\n');
  for (const sct of ['/Users/someone', 'user:pw', 'sk-abc', 'sk-live', 'object Object']) assert.equal(all.includes(sct), false, sct + ' left');
  assert.match(lines.find((l) => /^ {2}mira:/i.test(l)), /; its Claude folder loads: my server\.v2\+x, ok@market, tickets, and 11 more Kosmos does not name here$/);
  // A payload from another board is filtered again on the way to the lines.
  const foreign = rc.renderLines({ connections: { computer: [] }, members: [{ name: 'X', connections: { plugins: 'yes', loads: ['/etc/passwd', 'fine'], found: [] } }] });
  assert.equal(foreign.join('\n').includes('/etc/passwd'), false);
  // CONTROL: a folder whose only entries cannot be named is not "loads no plugin".
  const only = rc.renderLines({ connections: { computer: [] }, members: [{ name: 'X', connections: rc.memberConnections('x', { reaches: true, loads: ['/a/b'] }, []) }] });
  assert.equal(only.includes('  X: the plugins and connectors the person added in their own Claude or Codex app reach it; its Claude folder loads 1 that Kosmos does not name here'), true, only.join(' | '));
});

test('kosmos#9837 review 2: more names than the cap are counted, not dropped in silence', () => {
  const many = Array.from({ length: 45 }, (_, i) => 'srv' + String(i).padStart(2, '0')).concat('zzneeded');
  const p = rc.plainNames(many);
  assert.equal(p.names.length, rc.MAX_NAMES);
  assert.equal(p.more, 6);
  assert.equal(p.names.includes('zzneeded'), false, 'CONTROL: the cap really cut it, so the count is what tells the reader');
});

test('kosmos#9837 review 2: a long outside service keeps its whole "(outside Kosmos)" mark on the line', () => {
  const long = 'A'.repeat(80);
  const found = [{ key: 'l', name: long, kind: 'other', actions: [{ action: 'read', outcome: 'works', by: 'mira' }] }];
  assert.deepEqual(rc.foundBy('mira', found), [long + ' (outside Kosmos)']);
  const lines = rc.renderLines({ connections: { computer: [] }, members: [{ name: 'Mira', connections: rc.memberConnections('mira', null, found) }] });
  assert.match(lines.find((l) => /^ {2}Mira:/.test(l)), /it has found working: A{80} \(outside Kosmos\)$/);
});

test('kosmos#9837 review 3: a name the diagnostics redactor would change is counted, never shown', () => {
  const TOKENS = ['ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8', 'bob.smith@acme.com'];
  const p = rc.plainNames([...TOKENS, 'crm@acme', 'db.internal.acme.com', 'tickets']);
  for (const t of TOKENS) assert.equal(p.names.includes(t), false, t + ' was shown');
  assert.deepEqual(p.names, ['crm@acme', 'db.internal.acme.com', 'tickets'], 'CONTROL: a plugin id and a host name are still shown');
  assert.equal(p.more, TOKENS.length);
  // CONTROL: the redactor is what refused them: with one that changes nothing, the same tokens pass the character test.
  const open = rc.plainNames(TOKENS, { redactText: (x) => x });
  assert.equal(open.names.length, TOKENS.length);
  // A redactor that cannot be used shows no name at all.
  assert.deepEqual(rc.plainNames(['tickets'], null), { names: [], more: 1 });
  assert.deepEqual(rc.plainNames(['tickets'], { redactText: () => { throw new Error('boom'); } }), { names: [], more: 1 });
});

test('kosmos#9837 review 3: a second spelling of one name is counted once more; an exact repeat is not', () => {
  assert.deepEqual(rc.plainNames(['tickets', 'Tickets', 'tickets', ' tickets ']), { names: ['tickets'], more: 1 });
});
