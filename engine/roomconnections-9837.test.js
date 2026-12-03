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
  mira: { reaches: true, reason: 'reaches' },
  noor: { reaches: false, reason: 'separate-account-folder', folder: SECRET_FOLDER, missing: ['plugin-secret-id'] },
  odo: { reaches: false, reason: 'codex-isolated-runtime' },
};
const HELD = [
  { name: 'GitHub', route: '/api/github', how: 'sign-in', held: true },
  { name: 'Vercel', route: '/api/vercel', how: 'sign-in', held: false },
  { name: 'Brave Search', route: '/api/brave', how: 'token', held: null },
  { name: 'Notion', route: '/api/notion', how: 'token', held: true },
];
const FOUND = [
  { key: 'trello', name: 'Trello', kind: 'other', actions: [{ action: 'read a board', outcome: 'works', by: 'noor' }], notWorking: 0 },
  { key: 'jira', name: 'Jira', kind: 'other', actions: [{ action: 'read', outcome: 'failed', by: 'noor' }], notWorking: 1 },
  { key: 'figma', name: 'Figma', kind: 'other', actions: [{ action: 'read', outcome: 'works', by: 'mira' }], notWorking: 0 },
];
const overview = (connections) => v.overviewOf(projects.describe(RAW, BOARD.agents, [RAW]), BOARD.agents, {
  folderOf: (n) => path.join(DIR, 'none-' + n), readBrief: () => ({ goal: null, done: null, found: false }),
  ...(connections ? { connections } : {}),
});
const SOURCES = { held: HELD, found: FOUND, reachOf: (name) => REACH[name] || null };
const byName = (o, name) => o.members.find((m) => m.name === name || String(m.name).toLowerCase() === name);

test('kosmos#9837: the computer\'s connections are the stored ones only, by name', () => {
  assert.deepEqual(rc.computerConnections(HELD), ['GitHub', 'Notion']);
  // CONTROL: stored and "only a live check could say" are not the same, and neither is listed as connected.
  assert.deepEqual(rc.computerConnections([{ name: 'Exa', held: null }, { name: 'Vercel', held: false }]), []);
  assert.equal(rc.computerConnections(null), null, 'a list that could not be read is unknown, not empty');
  assert.deepEqual(rc.computerConnections([{ name: 'GitHub', held: true }, { name: 'github', held: true }]), ['GitHub'], 'one name once');
});

test('kosmos#9837: a member\'s plugin reach is one of five words, and carries no folder and no plugin id', () => {
  assert.deepEqual(rc.pluginsWord(REACH.mira), { plugins: 'yes' });
  assert.deepEqual(rc.pluginsWord(REACH.noor), { plugins: 'no', why: 'account' });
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
  assert.deepEqual(o.connections, { computer: ['GitHub', 'Notion'] });
  assert.deepEqual(byName(o, 'mira').connections, { plugins: 'yes', found: ['Figma'] });
  assert.deepEqual(byName(o, 'noor').connections, { plugins: 'no', why: 'account', found: ['Trello'] });
  assert.deepEqual(byName(o, 'odo').connections, { plugins: 'no', why: 'codex', found: [] });
});

test('kosmos#9837: nothing but names leaves: no account folder, no plugin id, no route, in the payload or the lines', () => {
  const o = overview(SOURCES);
  const lines = v.renderShow({ project: o }).join('\n');
  for (const text of [JSON.stringify(o), lines]) {
    assert.equal(text.includes(SECRET_FOLDER), false, 'the account folder left');
    assert.equal(text.includes('plugin-secret-id'), false, 'a plugin id left');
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
  assert.equal(section[1], '  On this computer, for every member: GitHub, Notion');
  assert.match(section.find((l) => /^ {2}mira:/i.test(l)), /reach it; it has found working: Figma$/);
  assert.match(section.find((l) => /^ {2}noor:/i.test(l)), /do NOT reach it \(it runs on its own Claude account\); it has found working: Trello$/);
  assert.match(section.find((l) => /^ {2}odo:/i.test(l)), /do NOT reach it \(Codex keeps them out\)$/);
  assert.match(section[section.length - 1], /nobody here reaches: say so in the room, and that it is added under Settings, Connections\.$/);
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
  assert.ok(/project show <project-id>`: it lists what each member reaches\. Hand the request to a member who reaches it, by name in the room\./.test(flat));
  assert.ok(flat.includes('If nobody does, say so there, and that your person can add it under Settings, Connections.'));
  // The block carries knowledge, never this computer's state: none of the stored connections is named in it.
  for (const c of HELD) assert.equal(flat.includes(c.name), false, c.name + ' is named in the instructions');
  // CONTROL: a block with no member does not carry it, as the other member rules.
  assert.equal(projects.blockBody(P, '').includes('needs an outside tool'), false);
});
