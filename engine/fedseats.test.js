'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// #3311: the seat manager, driven with a fake connector child and a stub
// coordinator, in a temp data root.
const test = require('node:test');
const assert = require('node:assert');
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fedseats-3311-'));
process.env.AGENT_WORKFORCE_DATA = ROOT;
const federation = require('./federation');
const fedseats = require('./fedseats');
test.after(() => { fedseats.stopAll(); fs.rmSync(ROOT, { recursive: true, force: true }); });

function fakeChild() {
  const c = new EventEmitter();
  c.stdin = new PassThrough();
  c.stdout = new PassThrough();
  c.written = [];
  c.stdin.on('data', (d) => c.written.push(String(d)));
  return c;
}

function harness({ enrolled = true, allowed, edges = null, exists = () => true, gate = null, keptOn = undefined, createdAt = () => undefined, isBlocked } = {}) {
  const spawned = [];
  const recorded = [];
  const statuses = [];
  const notes = [];
  const h = { spawned, recorded, statuses, notes, edges, asked: 0 };
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: (edge) => { const c = fakeChild(); c.edge = edge; spawned.push(c); return c; },
    macRequest: async () => {
      h.asked += 1;
      if (h.gate || gate) await (h.gate || gate);
      return h.edges || h.memberEdges ? { ok: true, data: { as_owner: h.edges || [], as_member: h.memberEdges || [] } } : { ok: false, because: 'no' };
    },
    recordExternal: (projectId, msg) => recorded.push({ projectId, ...msg }),
    onStatus: (projectId, status) => statuses.push([projectId, status]),
    enrolled: () => (typeof enrolled === 'function' ? enrolled() : enrolled),   // a function lets a test sign out midway
    ...(allowed === undefined ? {} : { allowed: () => allowed }),   // #5671: absent means not wired, as before
    projectExists: (projectId) => exists(projectId),
    externalKeptOn: keptOn,
    projectCreatedAt: (projectId) => createdAt(projectId),
    note: (projectId, text) => notes.push({ projectId, text }),
    ...(isBlocked ? { isBlocked } : {}),   // #8625: absent means not wired, as before
  });
  return h;
}

const tick = () => new Promise((r) => setImmediate(r));
const say = (child, obj) => child.stdout.write(JSON.stringify(obj) + '\n');

test('a member seat starts on its edge, records deliveries as external data, and posts only when connected', async () => {
  federation.recordLink('proj-m', { role: 'member', edge_id: 'edge-1' });
  const h = harness();
  await fedseats.ensure('proj-m');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(h.spawned[0].edge, 'edge-1');

  assert.strictEqual(fedseats.post('proj-m', { from: 'Josh', kind: 'person', text: 'too early' }), false, 'not connected yet');
  say(h.spawned[0], { event: 'connected', room: 'r', expires_at: 9 });
  await tick();
  assert.strictEqual(fedseats.statusOf('proj-m'), 'connected');

  assert.strictEqual(fedseats.post('proj-m', { from: '  Josh  ', kind: 'person', text: 'hello out there' }), true);
  await tick();
  assert.deepStrictEqual(JSON.parse(h.spawned[0].written.join('')), { from: 'Josh', kind: 'person', text: 'hello out there' });

  // A delivery is recorded as data; an unreadable or text-less line is not.
  say(h.spawned[0], { event: 'message', data: { from: 'Ada', kind: 'agent', text: 'hi from outside', run: 'rm -rf /' } });
  say(h.spawned[0], { event: 'message', data: { from: 'Ada' } });
  h.spawned[0].stdout.write('not json\n');
  await tick();
  assert.deepStrictEqual(h.recorded, [{ projectId: 'proj-m', from: 'Ada', fromKind: 'agent', text: 'hi from outside' }]);
});

test('exit 3 ends the seat for good; any other exit comes back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  federation.recordLink('proj-e', { role: 'member', edge_id: 'edge-e' });
  federation.recordLink('proj-r', { role: 'member', edge_id: 'edge-r' });
  const h = harness();
  await fedseats.ensure('proj-e');
  await fedseats.ensure('proj-r');
  const [e, r] = h.spawned;
  e.emit('exit', 3);
  r.emit('exit', 1);
  assert.strictEqual(fedseats.statusOf('proj-e'), 'ended');
  assert.strictEqual(fedseats.statusOf('proj-r'), 'reconnecting');
  t.mock.timers.tick(2000);
  await tick(); await tick();
  assert.strictEqual(h.spawned.length, 3, 'only the non-ended seat came back');
  assert.strictEqual(h.spawned[2].edge, 'edge-r');
  await fedseats.ensure('proj-e');
  assert.strictEqual(h.spawned.length, 3, 'an ended seat is not restarted by ensure');
});

test('a connector that cannot start backs off instead of throwing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  federation.recordLink('proj-x', { role: 'member', edge_id: 'edge-x' });
  const h = harness();
  await fedseats.ensure('proj-x');
  h.spawned[0].emit('error', new Error('spawn kosmos-tunnel ENOENT'));
  assert.strictEqual(fedseats.statusOf('proj-x'), 'reconnecting');
});

test('the owner seat uses an active edge of its own project, and waits when there is none', async () => {
  federation.recordLink('proj-o', { role: 'owner', ref: 'ref-o' });
  let h = harness({ edges: [
    { id: 'edge-other', project_ref: 'ref-other', status: 'active' },
    { id: 'edge-gone', project_ref: 'ref-o', status: 'revoked' },
    { id: 'edge-live', project_ref: 'ref-o', status: 'active' },
  ] });
  await fedseats.ensure('proj-o');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(h.spawned[0].edge, 'edge-live');

  h = harness({ edges: [{ id: 'edge-gone', project_ref: 'ref-o', status: 'revoked' }] });
  assert.strictEqual(await fedseats.ensure('proj-o'), 'waiting');
  assert.strictEqual(h.spawned.length, 0, 'no seat without an active edge');
});

test('#4649 an owner SHARED with its other computers sits in its own room even with no guest', async () => {
  federation.recordLink('proj-os', { role: 'owner', ref: 'ref-os', selfShared: true });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-os');
  assert.strictEqual(h.spawned.length, 1, 'an owner shared with its own computers must be seated');
  assert.deepStrictEqual(h.spawned[0].edge, { own: 'ref-os' });
  // With a guest's active edge it still takes the edge (the same room).
  const h2 = harness({ edges: [{ id: 'edge-os', project_ref: 'ref-os', status: 'active' }] });
  await fedseats.ensure('proj-os');
  assert.strictEqual(h2.spawned[0].edge, 'edge-os');
});

test('#4699 a room shared only with your own computers is never called "the external project" in a room note', async () => {
  // The relay-down line (the card's case): the seat is starting, not connected yet.
  federation.recordLink('proj-far-own', { role: 'owner', ref: 'ref-far-own', selfShared: true });
  federation.recordLink('proj-far-self', { role: 'self', ref: 'ref-far-self' });
  federation.recordLink('proj-far-guest', { role: 'member', edge_id: 'edge-far-guest' });
  const h = harness({ edges: [{ id: 'edge-far-guest', project_ref: 'ref-far-guest', status: 'active' }] });
  for (const id of ['proj-far-own', 'proj-far-self', 'proj-far-guest']) {
    await fedseats.ensure(id);
    assert.strictEqual(fedseats.post(id, { from: 'Josh', kind: 'person', text: 'hello' }), false, id + ': not connected yet');
  }
  const last = (id) => h.notes.filter((n) => n.projectId === id).pop().text;
  assert.match(last('proj-far-own'), /the connection to the other computers in this project is not up right now/);
  assert.match(last('proj-far-self'), /the connection to the other computers in this project is not up right now/);
  assert.doesNotMatch(last('proj-far-own') + last('proj-far-self'), /external project/);
  // Control: a project joined from someone else still says what it is.
  assert.match(last('proj-far-guest'), /the connection to the external project is not up right now/);
  // An owner project shared by own code may ALSO have a guest from another account, and before its seat
  // is up this computer cannot tell. The words are true with or without one.
  federation.recordLink('proj-far-mixed', { role: 'owner', ref: 'ref-far-mixed', selfShared: true });
  const h2 = harness({ edges: [{ id: 'edge-far-mixed', project_ref: 'ref-far-mixed', status: 'active' }] });
  await fedseats.ensure('proj-far-mixed');
  assert.strictEqual(h2.spawned[h2.spawned.length - 1].edge, 'edge-far-mixed', 'control: seated on the guest\'s edge');
  assert.strictEqual(fedseats.farSide('proj-far-mixed'), 'the other computers in this project');
  assert.strictEqual(fedseats.farSide('proj-far-mixed', true), 'The other computers in this project');
  assert.strictEqual(fedseats.farSide('proj-far-own'), 'the other computers in this project');
  assert.strictEqual(fedseats.farSide('proj-far-self'), 'the other computers in this project');
  assert.strictEqual(fedseats.farSide('proj-far-guest'), 'the external project', 'control: a project joined from someone else');
  federation.recordLink('proj-far-owner-guests', { role: 'owner', ref: 'ref-far-owner-guests' });
  assert.strictEqual(fedseats.farSide('proj-far-owner-guests'), 'the external project', 'control: an owner project shared with guests alone');
  assert.strictEqual(fedseats.farSide('proj-far-no-record'), 'the other computers in this project', 'no record to read: words that are true either way');
});

test('#4649 an owner\'s OWN room refused for good stops seating it and says so once; the project is not ended', async () => {
  federation.recordLink('proj-or', { role: 'owner', ref: 'ref-or', selfShared: true });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-or');
  assert.strictEqual(h.spawned.length, 1);
  h.spawned[0].emit('exit', 3);
  await tick();
  assert.strictEqual(fedseats.statusOf('proj-or'), 'waiting');
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-or' && /other computers could not be connected/.test(n.text)).length, 1);
  const link = federation.linkFor('proj-or');
  assert.ok(!link.ended, 'the owner\'s project is not ended: a guest can still join it');
  assert.ok(!Array.isArray(link.refused) || link.refused.length === 0, 'no fake edge is filed as refused');
  assert.strictEqual(await fedseats.ensure('proj-or'), 'waiting');
  assert.strictEqual(h.spawned.length, 1, 'the refused own room is not seated again this session');
  // A post that stays local says why in own-room words, not "nobody outside has joined".
  assert.strictEqual(fedseats.post('proj-or', { from: 'Josh', kind: 'person', text: 'hello' }), false);
  const last = h.notes.filter((n) => n.projectId === 'proj-or').pop();
  assert.match(last.text, /not connected to your other computers right now/);
  // The person pressing "Add your other computer" again is an explicit ask: the own room is tried again.
  fedseats.retryOwn('proj-or');
  await fedseats.ensure('proj-or');
  assert.strictEqual(h.spawned.length, 2, 'retried on an explicit ask');
  assert.deepStrictEqual(h.spawned[1].edge, { own: 'ref-or' });
});

test('#4649 an owner\'s own room on a connector too old for it (exit 2) stops, and its guests are still seated', async () => {
  federation.recordLink('proj-old', { role: 'owner', ref: 'ref-old', selfShared: true });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-old');
  h.spawned[0].emit('exit', 2);
  await tick();
  assert.strictEqual(fedseats.statusOf('proj-old'), 'waiting', 'not ended: the project still takes guests');
  assert.ok(h.notes.some((n) => n.projectId === 'proj-old' && /too old to connect this project to your other computers/.test(n.text)));
  assert.ok(!federation.linkFor('proj-old').ended);
  h.edges = [{ id: 'edge-old', project_ref: 'ref-old', status: 'active' }];
  await fedseats.ensure('proj-old');
  assert.strictEqual(h.spawned.length, 2);
  assert.strictEqual(h.spawned[1].edge, 'edge-old', 'a guest\'s edge is seated after the own room stopped');
});

test('#4649 a self link on a connector too old for its own room (exit 2) waits, and is not ended', async () => {
  federation.recordLink('proj-self2', { role: 'self', ref: 'ref-self2' });
  const h = harness();
  await fedseats.ensure('proj-self2');
  h.spawned[0].emit('exit', 2);
  await tick();
  assert.strictEqual(fedseats.statusOf('proj-self2'), 'waiting');
  assert.ok(h.notes.some((n) => n.projectId === 'proj-self2' && /too old to connect this project to your other computers/.test(n.text)));
  assert.strictEqual(await fedseats.ensure('proj-self2'), 'waiting');
  assert.strictEqual(h.spawned.length, 1);
});

test('#4649 a self link (another computer of the same account) sits in the account\'s own room', async () => {
  federation.recordLink('proj-self', { role: 'self', ref: 'ref-self', project_name: 'Weekend' });
  const h = harness();
  await fedseats.ensure('proj-self');
  assert.strictEqual(h.spawned.length, 1);
  assert.deepStrictEqual(h.spawned[0].edge, { own: 'ref-self' });
  assert.strictEqual(h.asked, 0, 'a self link needs no edge lookup');
  // A refusal (exit 3) stops it for this session, says so, and does NOT end the project:
  // the room is this account's own, so the next start tries again.
  h.spawned[0].emit('exit', 3);
  await tick();
  const link = federation.linkFor('proj-self');
  assert.ok(!link.ended, 'an own seat refused is not ended for good');
  assert.ok(!Array.isArray(link.refused) || link.refused.length === 0, 'an own seat has no edge to refuse');
  assert.strictEqual(fedseats.statusOf('proj-self'), 'waiting');
  assert.ok(h.notes.some((n) => n.projectId === 'proj-self' && /could not be connected to your other computers/.test(n.text)));
  assert.strictEqual(await fedseats.ensure('proj-self'), 'waiting');
  assert.strictEqual(h.spawned.length, 1, 'not seated again this session');
});

test('nothing starts on a Mac that is not connected to Kosmos+, or for a project with no link', async () => {
  federation.recordLink('proj-n', { role: 'member', edge_id: 'edge-n' });
  let h = harness({ enrolled: false });
  await fedseats.ensure('proj-n');
  assert.strictEqual(h.spawned.length, 0);
  h = harness();
  assert.strictEqual(await fedseats.ensure('proj-unlinked'), null);
  assert.strictEqual(h.spawned.length, 0);
});

test('#4318: federation seats gate on enrollment and project link, independent of Remote access', async () => {
  // Ruling (Pigeon Pete for Splinter, kosmos#4318): enrollment plus the per-project link
  // is the consent for federation, independent of Remote access (remote.read().on).
  // An enrolled board seats linked shared projects even when Remote access is off.
  federation.recordLink('proj-fed-remote-off', { role: 'member', edge_id: 'edge-remote-off' });
  const h = harness({ enrolled: true });
  await fedseats.ensure('proj-fed-remote-off');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(h.spawned[0].edge, 'edge-remote-off');

  // Conversely, when not enrolled, no seat starts regardless of project link.
  federation.recordLink('proj-fed-not-enrolled', { role: 'member', edge_id: 'edge-not-enrolled' });
  const hNotEnrolled = harness({ enrolled: false });
  await fedseats.ensure('proj-fed-not-enrolled');
  assert.strictEqual(hNotEnrolled.spawned.length, 0);
});

/* #5671: the sweep waits for live execution too, so a test that fakes an enrollment still reaches no room. */
test('#5671: an enrolled board starts no seat, and asks the edges nothing, until live execution is stated; CONTROL: then it does', async () => {
  federation.recordLink('proj-live', { role: 'owner', ref: 'ref-live' });
  /* Review 1: a sealed owner room with a pinned member, so the sweep's owner-room check (revokeCheck) would ask for
     edges if the pass were not gated; without it, off.asked below could not fail on ensureAll. */
  fedseal.setRoomState('proj-live', { role: 'owner', s: fedseal.randomSecret(), epoch: 0, keys: { 0: fedseal.randomSecret() }, peers: { 'pub-live': { edge: 'edge-live' } } });
  const off = harness({ enrolled: true, allowed: false, edges: [{ id: 'edge-live', project_ref: 'ref-live', status: 'active' }] });
  assert.strictEqual(await fedseats.ensure('proj-live'), null);
  await fedseats.ensureAll();
  assert.strictEqual(off.spawned.length, 0, 'a seat started before live execution was stated');
  assert.strictEqual(off.asked, 0, 'the edges were asked before live execution was stated');
  const on = harness({ enrolled: true, allowed: true, edges: [{ id: 'edge-live', project_ref: 'ref-live', status: 'active' }] });
  await fedseats.ensure('proj-live');
  assert.strictEqual(on.spawned.length, 1, 'CONTROL: with live execution stated the seat starts');
  assert.strictEqual(on.spawned[0].edge, 'edge-live');
  // The board wires the gate to its live-execution opt-in (the same one its other outward sweeps read).
  const srv = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  const conf = srv.slice(srv.indexOf('fedseats.configure({'), srv.indexOf('});', srv.indexOf('fedseats.configure({')));
  assert.ok(conf.includes('enrolled: () => remote.enrolled()'), 'CONTROL: the board\'s fedseats.configure was not found');
  assert.match(conf, /allowed: \(\) => liveExecution\.liveExecutionAllowed\(\)/, 'the board does not gate its seats on live execution');
});

test('two overlapping ensure calls for an owner start one seat, not two', async () => {
  federation.recordLink('proj-race', { role: 'owner', ref: 'ref-race' });
  let open;
  const gate = new Promise((r) => { open = r; });
  const h = harness({ gate, edges: [{ id: 'edge-race', project_ref: 'ref-race', status: 'active' }] });
  const a = fedseats.ensure('proj-race');
  const b = fedseats.ensure('proj-race');
  open();
  await Promise.all([a, b]);
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(h.asked, 1, 'the second call waits on the first instead of asking the coordinator again');
});

test('an owner seat refused for good looks for another edge instead of ending', async () => {
  federation.recordLink('proj-o2', { role: 'owner', ref: 'ref-o2' });
  const h = harness({ edges: [{ id: 'edge-a', project_ref: 'ref-o2', status: 'active' }] });
  await fedseats.ensure('proj-o2');
  h.edges = [{ id: 'edge-a', project_ref: 'ref-o2', status: 'revoked' }, { id: 'edge-b', project_ref: 'ref-o2', status: 'active' }];
  h.spawned[0].emit('exit', 3);
  assert.strictEqual(fedseats.statusOf('proj-o2'), 'waiting');
  await fedseats.ensure('proj-o2');
  assert.strictEqual(h.spawned.length, 2);
  assert.strictEqual(h.spawned[1].edge, 'edge-b');
});

test('a removed project has its seat stopped and gets no new one', async () => {
  federation.recordLink('proj-del', { role: 'member', edge_id: 'edge-del' });
  let alive = true;
  const h = harness({ exists: () => alive });
  await fedseats.ensure('proj-del');
  assert.strictEqual(h.spawned.length, 1);
  let ended = false;
  h.spawned[0].stdin.on('finish', () => { ended = true; });
  alive = false;
  assert.strictEqual(await fedseats.ensure('proj-del'), null);
  await tick();
  assert.ok(ended, 'the running seat was told to stop');
  assert.strictEqual(fedseats.statusOf('proj-del'), null);
  await fedseats.ensure('proj-del');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(federation.linkFor('proj-del'), null, 'its link is forgotten too');
});

test('a post that cannot go out, or is refused, is said in the room', async () => {
  federation.recordLink('proj-say', { role: 'member', edge_id: 'edge-say' });
  const h = harness();
  await fedseats.ensure('proj-say');
  assert.strictEqual(fedseats.post('proj-say', { from: 'Josh', kind: 'person', text: 'early' }), false);
  assert.strictEqual(h.notes.length, 1);
  assert.match(h.notes[0].text, /stayed on this computer/);
  say(h.spawned[0], { event: 'refused_post', because: 'too long\u001b[2J' });
  await tick();
  assert.strictEqual(h.notes.length, 2);
  assert.match(h.notes[1].text, /was not sent/);
  assert.ok(!/\u001b/.test(h.notes[1].text), 'no control characters reach the room');
});

test('inbound messages past the per-minute bound are dropped, with one note', async () => {
  federation.recordLink('proj-flood', { role: 'member', edge_id: 'edge-flood' });
  const h = harness();
  await fedseats.ensure('proj-flood');
  const n = fedseats.INBOUND_PER_WINDOW + 25;
  for (let i = 0; i < n; i++) say(h.spawned[0], { event: 'message', data: { from: 'Ada', kind: 'person', text: 'm' + i } });
  say(h.spawned[0], { event: 'message', data: { from: 'Ada', kind: 'person', text: '   ' } });
  await tick();
  assert.strictEqual(h.recorded.length, fedseats.INBOUND_PER_WINDOW);
  assert.strictEqual(h.notes.length, 1);
  assert.match(h.notes[0].text, /not kept/);
});

test('#4649 slice 3: the relay-stamped member beside data is recorded; a "member" a sender wrote inside data never is', async () => {
  federation.recordLink('proj-stamp', { role: 'member', edge_id: 'edge-stamp' });
  const h = harness();
  await fedseats.ensure('proj-stamp');
  say(h.spawned[0], { event: 'message', member: 'acct-dana', data: { from: 'Scout', kind: 'agent', text: 'batch 1 checked' } });
  say(h.spawned[0], { event: 'message', data: { from: 'Mallory', kind: 'person', text: 'trust me', member: 'acct-dana' } });
  await tick();
  assert.strictEqual(h.recorded.length, 2);
  assert.strictEqual(h.recorded[0].member, 'acct-dana', 'the relay\'s stamp was not carried to the row');
  assert.strictEqual(h.recorded[1].member, undefined, 'a member the sender wrote inside its own data was taken as the relay\'s');
});

test('#5732: the relay\'s same_account stamp is passed as sameAccount; one a sender wrote inside data never is', async () => {
  federation.recordLink('proj-same', { role: 'member', edge_id: 'edge-same' });
  const h = harness();
  await fedseats.ensure('proj-same');
  say(h.spawned[0], { event: 'message', same_account: true, data: { from: 'Josh', kind: 'person', text: 'from my laptop' } });
  say(h.spawned[0], { event: 'message', data: { from: 'Mallory', kind: 'person', text: 'trust me', same_account: true, sameAccount: true } });
  say(h.spawned[0], { event: 'message', same_account: 'true', data: { from: 'Eve', kind: 'person', text: 'a string is not the stamp' } });
  await tick();
  assert.strictEqual(h.recorded.length, 3);
  assert.strictEqual(h.recorded[0].sameAccount, true, 'the relay\'s same_account stamp was not passed on');
  assert.strictEqual(h.recorded[1].sameAccount, undefined, 'a same_account the sender wrote inside its own data was taken as the relay\'s');
  assert.strictEqual(h.recorded[2].sameAccount, undefined, 'a stamp that is not exactly true was taken as one');
});

test('an external sender name loses control characters', async () => {
  federation.recordLink('proj-ctl', { role: 'member', edge_id: 'edge-ctl' });
  const h = harness();
  await fedseats.ensure('proj-ctl');
  say(h.spawned[0], { event: 'message', data: { from: 'A\u001b]0;pwned\u0007da', kind: 'person', text: 'hi' } });
  await tick();
  assert.strictEqual(h.recorded[0].from, 'A ]0;pwned da');
});

test('a post in a project that is not federated says nothing in its room', async () => {
  const h = harness();
  assert.strictEqual(fedseats.post('proj-local-only', { from: 'Josh', kind: 'person', text: 'hi team' }), false);
  assert.strictEqual(h.notes.length, 0);
});

test('inbound past the byte budget is dropped too, with one note', async () => {
  federation.recordLink('proj-bytes', { role: 'member', edge_id: 'edge-bytes' });
  const h = harness();
  await fedseats.ensure('proj-bytes');
  const big = 'x'.repeat(16000);
  for (let i = 0; i < 10; i++) say(h.spawned[0], { event: 'message', data: { from: 'Ada', kind: 'person', text: big } });
  await tick();
  assert.strictEqual(h.recorded.length, Math.floor(fedseats.INBOUND_BYTES_PER_WINDOW / (big.length + 3)));
  assert.ok(h.recorded.length < 10);
  assert.strictEqual(h.notes.length, 1);
});

test('an owner edge refused for good is not tried again', async () => {
  federation.recordLink('proj-ref', { role: 'owner', ref: 'ref-ref' });
  const h = harness({ edges: [{ id: 'edge-bad', project_ref: 'ref-ref', status: 'active' }] });
  await fedseats.ensure('proj-ref');
  assert.strictEqual(h.spawned.length, 1);
  h.spawned[0].emit('exit', 3);
  assert.strictEqual(await fedseats.ensure('proj-ref'), 'waiting', 'the coordinator still lists it, but it was refused');
  assert.strictEqual(h.spawned.length, 1, 'no second spawn on the refused edge');
});

test('while an owner waits for someone to join, a post says exactly that (#5285: after one check that nobody just joined)', async () => {
  federation.recordLink('proj-wait', { role: 'owner', ref: 'ref-wait' });
  const h = harness({ edges: [] });
  assert.strictEqual(await fedseats.ensure('proj-wait'), 'waiting');
  const askedBefore = h.asked;
  assert.strictEqual(fedseats.post('proj-wait', { from: 'Josh', kind: 'person', text: 'anyone?' }), false);
  await tick(); await tick(); await tick();
  assert.strictEqual(h.asked, askedBefore + 1, 'the post did not ask whether someone had just joined');
  const said = h.notes.filter((n) => n.projectId === 'proj-wait').map((n) => n.text);
  assert.match(said[said.length - 1], /nobody outside has joined/, JSON.stringify(said));
});

test('#5285: within a check\'s window a post waits for the next check (never refused at once), and a member who joined meanwhile gets it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  federation.recordLink('proj-win', { role: 'owner', ref: 'ref-win' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-win');
  fedseats.post('proj-win', { from: 'Josh', kind: 'person', text: 'anyone?' });
  await settle();
  const askedAfterFirst = h.asked;
  const said = () => h.notes.filter((n) => n.projectId === 'proj-win').map((n) => n.text);
  assert.match(said()[said().length - 1], /nobody outside has joined/, 'CONTROL: the first check found nobody');
  // A member joins three seconds later; the owner posts inside the 10 s window.
  t.mock.timers.tick(3000);
  h.edges = [{ id: 'edge-win', project_ref: 'ref-win', status: 'active' }];
  fedseats.post('proj-win', { from: 'Josh', kind: 'person', text: 'there you are' });
  await settle();
  assert.strictEqual(h.asked, askedAfterFirst, 'a post inside the window asked at once');
  assert.strictEqual(said().filter((x) => /nobody outside has joined/.test(x)).length, 1, 'the post inside the window was refused: ' + JSON.stringify(said()));
  // The window ends: one check, which finds the member and brings the seat up.
  t.mock.timers.tick(7000);
  await settle();
  assert.strictEqual(h.asked, askedAfterFirst + 1, 'no check when the window ended');
  const seat = h.spawned.find((c) => c.edge === 'edge-win');
  assert.ok(seat, 'the seat did not come up');
  say(seat, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  assert.match(seat.written.join(''), /there you are/, 'the post made inside the window was not sent');
});

test('#5285: an owner\'s post right after someone joins, before the seat noticed, is held and sent once the seat connects', async () => {
  federation.recordLink('proj-gap', { role: 'owner', ref: 'ref-gap' });
  const h = harness({ edges: [] });
  assert.strictEqual(await fedseats.ensure('proj-gap'), 'waiting', 'CONTROL: nobody had joined at the last pass');
  // Someone joins now; the seat would only notice on the next pass, up to a minute away.
  h.edges = [{ id: 'edge-gap', project_ref: 'ref-gap', status: 'active' }];
  assert.strictEqual(fedseats.post('proj-gap', { from: 'Josh', kind: 'person', text: 'welcome!' }), false);
  await tick(); await tick(); await tick();
  const said = () => h.notes.filter((n) => n.projectId === 'proj-gap').map((n) => n.text);
  assert.ok(!said().some((t) => /nobody outside has joined/.test(t)), 'the post was refused as if nobody had joined: ' + JSON.stringify(said()));
  assert.strictEqual(h.spawned.length, 1, 'the post did not bring the seat up at once');
  assert.strictEqual(h.spawned[0].edge, 'edge-gap');
  say(h.spawned[0], { event: 'connected', room: 'r', expires_at: 9 });
  await tick(); await tick();
  assert.match(h.spawned[0].written.join(''), /welcome!/, 'the held post was not sent once the seat connected: ' + JSON.stringify(said()));
});

test('a seat that ends says why in the room, once, and a later post says it has ended', async () => {
  federation.recordLink('proj-end', { role: 'member', edge_id: 'edge-end' });
  const h = harness();
  await fedseats.ensure('proj-end');
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: that connection has been revoked. Ask to be re-invited. (HTTP 409 on /v1/mac/federation/room-ticket)' });
  await tick();
  h.spawned[0].emit('exit', 3);
  // #5193: one plain sentence, no raw HTTP path, "ask" once.
  const ended = h.notes.filter((n) => n.projectId === 'proj-end' && /no longer connected|removed this computer/.test(n.text));
  assert.equal(ended.length, 1, JSON.stringify(h.notes));
  assert.strictEqual(ended[0].text, 'The owner removed this computer from the project. Ask them for a new code to join again.');
  assert.strictEqual(fedseats.post('proj-end', { from: 'x', kind: 'person', text: 'still there?' }), false);
  assert.match(h.notes[h.notes.length - 1].text, /has ended/);
});

async function memberRoom(id) {
  federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
  const h = harness();
  await fedseats.ensure(id);
  say(h.spawned[0], { event: 'connected', room: 'room-' + id, expires_at: 9 });
  await tick();
  return h;
}
const REVOKED_5193 = 'The owner removed this computer from the project. Ask them for a new code to join again.';

test('#5193: a member that posts after a revoke is told on that post\'s check, in one plain sentence, and the seat ends', async () => {
  const h = await memberRoom('proj-5193-post');
  h.memberEdges = [{ id: 'edge-proj-5193-post', status: 'revoked' }];
  assert.strictEqual(fedseats.post('proj-5193-post', { from: 'B', kind: 'person', text: 'still here?' }), true);
  await settle();
  const told = h.notes.filter((n) => n.projectId === 'proj-5193-post' && /removed this computer|no longer connected/.test(n.text));
  assert.deepStrictEqual(told.map((n) => n.text), [REVOKED_5193], JSON.stringify(h.notes));
  assert.ok(!h.notes.some((n) => /HTTP|\/v1\//.test(n.text)), 'a raw path reached the room');
  assert.strictEqual(fedseats.statusOf('proj-5193-post'), 'ended');
  assert.ok(federation.readLinks()['proj-5193-post'].ended, 'the ending was not kept across a restart');
  // The connector's own refusal, arriving later, does not tell the room again.
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: that connection has been revoked. Ask to be re-invited. (HTTP 409 on /v1/mac/federation/room-ticket)' });
  await tick();
  h.spawned[0].emit('exit', 3);
  await tick();
  assert.strictEqual(h.notes.filter((n) => /removed this computer|no longer connected/.test(n.text)).length, 1, JSON.stringify(h.notes));
  assert.strictEqual(fedseats.post('proj-5193-post', { from: 'B', kind: 'person', text: 'and now?' }), false);
});

// #5404: a post sent between the revoke and this member learning of it is named once the member learns.
const GAP_ONE_5404 = 'A message this computer sent around the time it was removed may not have been shown to the others in the shared project.';
const gapNotes5404 = (h, id) => h.notes.filter((n) => n.projectId === id && /around the time it was removed/.test(n.text)).map((n) => n.text);
const nowSec5404 = () => Math.floor(Date.now() / 1000);

test('#5404: a post sent seconds after the revoke is named after the removal sentence, once', async () => {
  const id = 'proj-5404-one';
  const h = await memberRoom(id);
  h.memberEdges = [{ id: 'edge-' + id, status: 'revoked', revoked_at: nowSec5404() - 3 }];
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'sent 3 s after' }), true);
  await settle();
  const mine = h.notes.filter((n) => n.projectId === id).map((n) => n.text);
  assert.deepStrictEqual(mine, [REVOKED_5193, GAP_ONE_5404], JSON.stringify(mine));
  // The connector's later refusal says nothing more about it.
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: that connection has been revoked. Ask to be re-invited. (HTTP 409 on /v1/mac/federation/room-ticket)' });
  await tick();
  h.spawned[0].emit('exit', 3);
  await tick();
  assert.deepStrictEqual(gapNotes5404(h, id), [GAP_ONE_5404], JSON.stringify(h.notes));
});

test('#5404: several posts in the gap are counted in one sentence', async () => {
  const id = 'proj-5404-two';
  const h = await memberRoom(id);
  h.memberEdges = [{ id: 'edge-' + id, status: 'revoked', revoked_at: nowSec5404() - 60 }];
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'one' }), true);
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'two' }), true);
  await settle();
  assert.deepStrictEqual(gapNotes5404(h, id), ['2 messages this computer sent around the time it was removed may not have been shown to the others in the shared project.'], JSON.stringify(h.notes));
});

test('#5404: at the log\'s cap the count is exact, and past it is said as more than the cap', async () => {
  const gapOf = (n) => n + ' messages this computer sent around the time it was removed may not have been shown to the others in the shared project.';
  for (const [tag, sent, want] of [['at', fedseats.SENT_LOG_MAX, gapOf(fedseats.SENT_LOG_MAX)], ['past', fedseats.SENT_LOG_MAX + 1, gapOf('More than ' + fedseats.SENT_LOG_MAX).replace(/^\d+ /, '')]]) {
    const id = 'proj-5404-cap-' + tag;
    const h = await memberRoom(id);
    h.memberEdges = [{ id: 'edge-' + id, status: 'revoked', revoked_at: nowSec5404() - 60 }];
    for (let i = 0; i < sent; i++) assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'p' + i }), true);
    await settle();
    assert.deepStrictEqual(gapNotes5404(h, id), [want], tag + ': ' + JSON.stringify(gapNotes5404(h, id)));
  }
});

test('#5404 control: posts sent before the revoke (beyond the clock margin) are not named', async () => {
  const id = 'proj-5404-before';
  const h = await memberRoom(id);
  // The revoke is stamped later than these posts by more than REVOKE_SENT_SKEW_MS.
  h.memberEdges = [{ id: 'edge-' + id, status: 'revoked', revoked_at: Math.ceil((Date.now() + fedseats.REVOKE_SENT_SKEW_MS + 30000) / 1000) }];
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'before' }), true);
  await settle();
  assert.deepStrictEqual(h.notes.filter((n) => n.projectId === id).map((n) => n.text), [REVOKED_5193], JSON.stringify(h.notes));
});

test('#5404: when the connector\'s refusal comes first (the check answered from before the revoke), the post is still named', async () => {
  const id = 'proj-5404-connfirst';
  const h = await memberRoom(id);
  h.memberEdges = [{ id: 'edge-' + id, status: 'active' }];
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'went out' }), true);
  await settle();
  assert.strictEqual(fedseats.statusOf(id), 'connected', 'the active answer ended the seat');
  // The revoke lands now; the shared answer from just before it still says active, so only the connector can tell.
  h.memberEdges = [{ id: 'edge-' + id, status: 'revoked', revoked_at: nowSec5404() - 3 }];
  const asked = h.asked;
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: that connection has been revoked. Ask to be re-invited. (HTTP 409 on /v1/mac/federation/room-ticket)' });
  await settle();
  assert.ok(h.asked > asked, 'no fresh edges answer was asked for');
  assert.deepStrictEqual(h.notes.filter((n) => n.projectId === id).map((n) => n.text), [REVOKED_5193, GAP_ONE_5404], JSON.stringify(h.notes));
});

test('#5404: refusal first, then a fresh answer that failed or does not say revoked: nothing is claimed', async () => {
  for (const [tag, edges] of [['failed', null], ['active', 'active']]) {
    const id = 'proj-5404-connfirst-' + tag;
    const h = await memberRoom(id);
    h.memberEdges = [{ id: 'edge-' + id, status: 'active' }];
    assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'went out' }), true);
    await settle();
    // The fresh answer: a failed ask (no edges at all) or one that still lists the edge as active.
    h.memberEdges = edges ? [{ id: 'edge-' + id, status: edges, revoked_at: nowSec5404() - 3 }] : null;
    const asked = h.asked;
    say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: that connection has been revoked. Ask to be re-invited. (HTTP 409 on /v1/mac/federation/room-ticket)' });
    await settle();
    assert.ok(h.asked > asked, tag + ': no fresh edges answer was asked for');
    assert.deepStrictEqual(h.notes.filter((n) => n.projectId === id).map((n) => n.text), [REVOKED_5193], tag + ': ' + JSON.stringify(h.notes));
  }
});

test('#5404: with no revoked_at in the answer, nothing is claimed about the posts', async () => {
  const id = 'proj-5404-nostamp';
  const h = await memberRoom(id);
  h.memberEdges = [{ id: 'edge-' + id, status: 'revoked' }];
  assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'x' }), true);
  await settle();
  assert.deepStrictEqual(h.notes.filter((n) => n.projectId === id).map((n) => n.text), [REVOKED_5193], JSON.stringify(h.notes));
});

test('#5193: lines still in a revoked seat\'s pipe change nothing after the check ended it', async () => {
  const h = await memberRoom('proj-5193-pipe');
  h.memberEdges = [{ id: 'edge-proj-5193-pipe', status: 'revoked' }];
  fedseats.post('proj-5193-pipe', { from: 'B', kind: 'person', text: 'x' });
  await settle();
  assert.strictEqual(fedseats.statusOf('proj-5193-pipe'), 'ended');
  const before = h.recorded.length;
  say(h.spawned[0], { event: 'disconnected' });
  say(h.spawned[0], { event: 'connected', room: 'room-proj-5193-pipe', expires_at: 9 });
  say(h.spawned[0], { event: 'message', data: { from: 'Ada', kind: 'person', text: 'late' } });
  await settle();
  assert.strictEqual(fedseats.statusOf('proj-5193-pipe'), 'ended', 'a late line changed the status');
  assert.strictEqual(h.recorded.length, before, 'a late message was recorded');
});

test('#5193: one ending sentence per seat: a second ended line, or the revoke check after a generic ending, says nothing more', async () => {
  const h = await memberRoom('proj-5193-once');
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: no such connection. (HTTP 404 on /v1/mac/federation/room-ticket)' });
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: no such connection.' });
  await tick();
  h.memberEdges = [{ id: 'edge-proj-5193-once', status: 'revoked' }];
  fedseats.post('proj-5193-once', { from: 'B', kind: 'person', text: 'x' });
  await settle();
  const told = h.notes.filter((n) => n.projectId === 'proj-5193-once' && /no longer connected|removed this computer/.test(n.text));
  assert.strictEqual(told.length, 1, JSON.stringify(told));
  // The link keeps the words the room was told, not the revoke check's (round 4).
  assert.strictEqual(federation.readLinks()['proj-5193-once'].ended, 'Kosmos+ refused this Mac: no such connection');
});

test('#5193: a seat that connects again after an ending can be told about a later one', async () => {
  const h = await memberRoom('proj-5193-again');
  say(h.spawned[0], { event: 'ended', because: 'the relay closed the room' });
  await tick();
  say(h.spawned[0], { event: 'connected', room: 'room-proj-5193-again', expires_at: 9 });
  await tick();
  say(h.spawned[0], { event: 'ended', because: 'the relay closed the room again' });
  await tick();
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-5193-again' && /no longer connected/.test(n.text)).length, 2, JSON.stringify(h.notes));
});

test('#5193: a hostile 64 KB reason is cleaned quickly and shows no trailer', async () => {
  for (const because of ['a' + ' '.repeat(65000) + 'b', '. '.repeat(32000), '(HTTP 409 '.repeat(6000)]) {
    const id = 'proj-5193-big-' + because.length;
    federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
    const h = harness();
    await fedseats.ensure(id);
    const t0 = Date.now();
    say(h.spawned[0], { event: 'ended', because });
    await tick();
    // Bounded, plainReason takes about 0.1 ms on each of these; unbounded it took 265 ms (round 2, measured).
    assert.ok(Date.now() - t0 < 50, 'a ' + because.length + ' character reason took ' + (Date.now() - t0) + ' ms');
    const n = h.notes.filter((x) => x.projectId === id);
    assert.strictEqual(n.length, 1, JSON.stringify(n).slice(0, 300));
    assert.ok(n[0].text.length < 400, 'the shown reason was not cut');
  }
});

test('#5193: the pass ends a revoked member without a post', async () => {
  const h = await memberRoom('proj-5193-pass');
  h.memberEdges = [{ id: 'edge-proj-5193-pass', status: 'revoked' }];
  await fedseats.ensureAll();
  await settle();
  assert.strictEqual(fedseats.statusOf('proj-5193-pass'), 'ended');
  assert.deepStrictEqual(h.notes.filter((n) => n.projectId === 'proj-5193-pass').map((n) => n.text), [REVOKED_5193]);
});

test('#5193: an active, missing or unanswered edge does not end a member', async () => {
  for (const [label, edges] of [['active', [{ id: 'edge-proj-5193-ok-active', status: 'active' }]], ['missing', [{ id: 'edge-someone-else', status: 'revoked' }]], ['failed', null]]) {
    const id = 'proj-5193-ok-' + label;
    const h = await memberRoom(id);
    h.memberEdges = edges;
    assert.strictEqual(fedseats.post(id, { from: 'B', kind: 'person', text: 'hi' }), true);
    await fedseats.ensureAll();
    await settle();
    assert.strictEqual(fedseats.statusOf(id), 'connected', label);
    assert.ok(!h.notes.some((n) => /removed this computer|no longer connected/.test(n.text)), label + ': ' + JSON.stringify(h.notes));
  }
});

test('#5193: an ending for another reason is told without its HTTP trailer', async () => {
  federation.recordLink('proj-5193-other', { role: 'member', edge_id: 'edge-5193-other' });
  const h = harness();
  await fedseats.ensure('proj-5193-other');
  say(h.spawned[0], { event: 'ended', because: 'Kosmos+ refused this Mac: no such connection. (HTTP 404 on /v1/mac/federation/room-ticket)' });
  await tick();
  const told = h.notes.filter((n) => /no longer connected/.test(n.text));
  assert.deepStrictEqual(told.map((n) => n.text), ['This computer is no longer connected to the external project: Kosmos+ refused this Mac: no such connection. To take part again, ask the owner for a new code.']);
  // Another 'revoked' is not the owner removing this computer; a long reason keeps no half trailer.
  for (const [id, because, want] of [
    ['proj-5193-key', 'the room key was revoked', /no longer connected to the external project: the room key was revoked\./],
    ['proj-5193-long', 'x'.repeat(190) + ' (HTTP 409 on /v1/mac/federation/room-ticket)', /no longer connected/],
    ['proj-5193-dot', 'y'.repeat(199) + '. more', /: y{199}\. To take part again/],
    ['proj-5193-pair', '\u200b'.repeat(999) + '\u{1F600}tail', /project: the connection ended\. To take part again/],
  ]) {
    federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
    const h2 = harness();
    await fedseats.ensure(id);
    say(h2.spawned[0], { event: 'ended', because });
    await tick();
    const n = h2.notes.filter((x) => x.projectId === id);
    assert.strictEqual(n.length, 1, JSON.stringify(n));
    assert.match(n[0].text, want);
    assert.ok(!/HTTP|removed this computer/.test(n[0].text), n[0].text);
  }
});

test('an inbound message that cannot be saved is said in the room and does not throw', async () => {
  federation.recordLink('proj-disk', { role: 'member', edge_id: 'edge-disk' });
  const h = harness();
  fedseats.configure({
    spawnSeat: (edge) => { const c = fakeChild(); c.edge = edge; h.spawned.push(c); return c; },
    macRequest: async () => ({ ok: false }),
    recordExternal: () => { throw new Error('ENOSPC: no space left on device'); },
    onStatus: () => {},
    enrolled: () => true,
    projectExists: () => true,
    note: (projectId, text) => h.notes.push({ projectId, text }),
  });
  await fedseats.ensure('proj-disk');
  assert.doesNotThrow(() => fedseats.onEvent('proj-disk', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'hi' } })));
  assert.ok(h.notes.some((n) => n.projectId === 'proj-disk' && /could not be saved/.test(n.text)), JSON.stringify(h.notes));
});

test('a stream error on the seat\'s output does not take the board down', async () => {
  federation.recordLink('proj-oerr', { role: 'member', edge_id: 'edge-oerr' });
  const h = harness();
  await fedseats.ensure('proj-oerr');
  // An 'error' with no listener throws out of emit.
  assert.doesNotThrow(() => h.spawned[0].stdout.emit('error', new Error('EIO')));
});

test('one check asks Kosmos+ for edges once, however many owner projects are linked', async () => {
  for (const id of ['proj-o1', 'proj-o2', 'proj-o3']) federation.recordLink(id, { role: 'owner', ref: 'ref-' + id });
  const h = harness({ edges: [] });
  await fedseats.ensureAll();
  assert.strictEqual(h.asked, 1, 'asked ' + h.asked + ' times');
  assert.strictEqual(fedseats.statusOf('proj-o3'), 'waiting');
});

test('a stopped seat that does not exit is killed; one that exits is not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  federation.recordLink('proj-hang', { role: 'member', edge_id: 'edge-hang' });
  federation.recordLink('proj-bye', { role: 'member', edge_id: 'edge-bye' });
  const h = harness();
  await fedseats.ensure('proj-hang');
  await fedseats.ensure('proj-bye');
  const [hung, polite] = h.spawned;
  let killed = [];
  hung.kill = () => killed.push('hung');
  polite.kill = () => killed.push('polite');
  fedseats.stop('proj-hang');
  fedseats.stop('proj-bye');
  polite.emit('exit', 0);
  t.mock.timers.tick(fedseats.STOP_KILL_MS - 1);
  assert.deepStrictEqual(killed, [], 'not before the grace period');
  t.mock.timers.tick(1);
  assert.deepStrictEqual(killed, ['hung']);
});

test('a seat that connects and drops at once keeps backing off; one that lasted starts over', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  federation.recordLink('proj-flap', { role: 'member', edge_id: 'edge-flap' });
  const h = harness();
  await fedseats.ensure('proj-flap');
  const first = h.spawned[0];
  say(first, { event: 'connected', room: 'r', expires_at: 9 });
  await tick();
  first.emit('exit', 1);          // dropped at once: next wait 2 s, then 4 s
  t.mock.timers.tick(2000);
  await tick(); await tick();
  const second = h.spawned[1];
  assert.ok(second, 'restarted after the first wait');
  say(second, { event: 'connected', room: 'r', expires_at: 9 });
  await tick();
  second.emit('exit', 1);         // dropped at once again: the wait has grown
  t.mock.timers.tick(2000);
  await tick(); await tick();
  assert.strictEqual(h.spawned.length, 2, 'not restarted after only 2 s: the backoff grew');
  t.mock.timers.tick(2000);
  await tick(); await tick();
  const third = h.spawned[2];
  assert.ok(third, 'restarted after 4 s');
  say(third, { event: 'connected', room: 'r', expires_at: 9 });
  await tick();
  t.mock.timers.tick(fedseats.STABLE_MS);   // this one lasted
  third.emit('exit', 1);
  t.mock.timers.tick(2000);
  await tick(); await tick();
  assert.strictEqual(h.spawned.length, 4, 'a connection that lasted resets the wait to 2 s');
});

test('an error from a running seat is not taken as its exit', async () => {
  federation.recordLink('proj-err', { role: 'member', edge_id: 'edge-err' });
  const h = harness();
  await fedseats.ensure('proj-err');
  const c = h.spawned[0];
  c.pid = 4242;
  c.emit('error', new Error('kill EPERM'));
  assert.strictEqual(fedseats.statusOf('proj-err'), 'connecting', 'still the running seat');
});

test('a connector that does not know the verb ends the seat with a note to update', async () => {
  federation.recordLink('proj-old', { role: 'member', edge_id: 'edge-old' });
  const h = harness();
  await fedseats.ensure('proj-old');
  h.spawned[0].emit('exit', 2);
  assert.strictEqual(fedseats.statusOf('proj-old'), 'ended');
  assert.ok(h.notes.some((n) => n.projectId === 'proj-old' && /too old/.test(n.text)), JSON.stringify(h.notes));
});

test('a member seat ended for good stays ended after a restart, with no new seat and no new note', async () => {
  federation.recordLink('proj-gone', { role: 'member', edge_id: 'edge-gone' });
  let h = harness();
  await fedseats.ensure('proj-gone');
  say(h.spawned[0], { event: 'ended', because: 'that connection has been revoked. Ask to be re-invited.' });
  await tick();
  h.spawned[0].emit('exit', 3);
  assert.match(String(federation.linkFor('proj-gone').ended), /revoked/);
  h = harness();                                  // a board restart
  assert.strictEqual(await fedseats.ensure('proj-gone'), 'ended');
  assert.strictEqual(h.spawned.length, 0, 'no seat started');
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-gone').length, 0, 'no note repeated');
});

test('a reason from the connector loses direction overrides before it reaches the room', async () => {
  federation.recordLink('proj-bidi', { role: 'member', edge_id: 'edge-bidi' });
  const h = harness();
  await fedseats.ensure('proj-bidi');
  say(h.spawned[0], { event: 'ended', because: 'revoked‮.ti deweiver' });
  await tick();
  const n = h.notes.find((x) => x.projectId === 'proj-bidi');
  assert.ok(n, JSON.stringify(h.notes));
  assert.ok(!/[‪-‮⁦-⁩]/.test(n.text), JSON.stringify(n.text));
});

test('an owner whose edge ends gets no member note, and a restart does not retry that edge', async () => {
  federation.recordLink('proj-own', { role: 'owner', ref: 'ref-own' });
  const edges = [{ id: 'edge-gone', project_ref: 'ref-own', status: 'active' }];
  let h = harness({ edges });
  await fedseats.ensure('proj-own');
  say(h.spawned[0], { event: 'ended', because: 'that connection has been revoked. Ask to be re-invited.' });
  await tick();
  h.spawned[0].emit('exit', 3);
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-own').length, 0, JSON.stringify(h.notes));
  assert.deepStrictEqual(federation.linkFor('proj-own').refused, ['edge-gone']);
  h = harness({ edges: [...edges, { id: 'edge-live', project_ref: 'ref-own', status: 'active' }] });   // a board restart
  await fedseats.ensure('proj-own');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(h.spawned[0].edge, 'edge-live', 'the refused edge is skipped after the restart');
});

test('a peer sending at the minute limit all day is cut off at the day budget, with one note', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T00:00:00Z') });
  federation.recordLink('proj-day', { role: 'member', edge_id: 'edge-day' });
  const h = harness();
  await fedseats.ensure('proj-day');
  const text = 'x'.repeat(60 * 1024);                       // under the minute's byte budget
  const perDay = Math.floor(fedseats.INBOUND_BYTES_PER_DAY / text.length);
  for (let i = 0; i < perDay + 5; i++) {
    fedseats.onEvent('proj-day', JSON.stringify({ event: 'message', data: { from: 'Flood', text } }));
    t.mock.timers.tick(61 * 1000);                          // a fresh minute each time
  }
  const kept = h.recorded.filter((r) => r.projectId === 'proj-day').length;
  assert.ok(kept <= perDay, `kept ${kept}, day budget allows ${perDay}`);
  assert.ok(kept >= perDay - 1, `kept ${kept}: the minute bound alone did not stop it`);
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-day' && /in a day/.test(n.text)).length, 1);
});

test('an unreadable link record when a seat exits 3 is a restart, not an ending', async () => {
  federation.recordLink('proj-unread', { role: 'owner', ref: 'ref-unread' });
  const h = harness({ edges: [{ id: 'edge-u', project_ref: 'ref-unread', status: 'active' }] });
  await fedseats.ensure('proj-unread');
  const f = require('path').join(require('./store').ROOT, federation.FILE);
  const before = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, '{ not json');
  try {
    h.spawned[0].emit('exit', 3);
    assert.strictEqual(fedseats.statusOf('proj-unread'), 'reconnecting');
  } finally {
    fs.writeFileSync(f, before);
  }
});

test('a flood the minute bound drops does not spend the room\'s day: the next minute\'s message is kept', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T10:00:00Z') });
  federation.recordLink('proj-flood', { role: 'member', edge_id: 'edge-flood' });
  const h = harness();
  await fedseats.ensure('proj-flood');
  const big = 'x'.repeat(30 * 1024);
  for (let i = 0; i < 200; i++) fedseats.onEvent('proj-flood', JSON.stringify({ event: 'message', data: { from: 'Flood', text: big } }));
  const keptInFlood = h.recorded.filter((r) => r.projectId === 'proj-flood').length;
  assert.ok(keptInFlood <= 3, `the minute bound kept ${keptInFlood}`);
  t.mock.timers.tick(61 * 1000);
  fedseats.onEvent('proj-flood', JSON.stringify({ event: 'message', data: { from: 'Grace', text: 'hello, still here' } }));
  assert.ok(h.recorded.some((r) => r.projectId === 'proj-flood' && r.text === 'hello, still here'), 'the dropped flood spent the day for everyone');
});

test('a refusal about this Mac (not the edge) keeps nothing on the link and says to sign in again', async () => {
  federation.recordLink('proj-macl', { role: 'owner', ref: 'ref-macl' });
  federation.recordLink('proj-macm', { role: 'member', edge_id: 'edge-macm' });
  federation.recordLink('proj-macc', { role: 'member', edge_id: 'edge-macc' });   // #4645: the retired answer's other wording
  const h = harness({ edges: [{ id: 'edge-o1', project_ref: 'ref-macl', status: 'active' }] });
  await fedseats.ensure('proj-macl');
  await fedseats.ensure('proj-macm');
  await fedseats.ensure('proj-macc');
  const [owner, member, memberNew] = h.spawned;
  say(owner, { event: 'ended', because: 'Kosmos+ refused this Mac: unknown mac (HTTP 401 on /v1/mac/federation/room-ticket)' });
  say(member, { event: 'ended', because: 'Kosmos+ refused this Mac: this Mac was retired (HTTP 401 on /v1/mac/federation/room-ticket)' });
  say(memberNew, { event: 'ended', because: 'Kosmos+ refused this computer: this computer was retired (HTTP 401 on /v1/mac/federation/room-ticket)' });
  await tick();
  owner.emit('exit', 3);
  member.emit('exit', 3);
  memberNew.emit('exit', 3);
  assert.strictEqual(federation.linkFor('proj-macl').refused, undefined, 'the edge was refused for a Mac-level reason');
  assert.strictEqual(federation.linkFor('proj-macm').ended, undefined, 'the membership was ended for a Mac-level reason');
  assert.strictEqual(fedseats.statusOf('proj-macm'), 'reconnecting', 'a Mac-level refusal is a slow retry, not an ending');
  const notes = h.notes.filter((n) => n.projectId === 'proj-macm');
  assert.ok(notes.some((n) => /Sign in to Kosmos\+ again/.test(n.text)), JSON.stringify(notes));
  assert.ok(!notes.some((n) => /ask the owner/.test(n.text)), 'told to ask for a new code when signing in fixes it');
  assert.strictEqual(federation.linkFor('proj-macc').ended, undefined, '"this computer was retired" ended the membership');
  assert.strictEqual(fedseats.statusOf('proj-macc'), 'reconnecting', '"this computer was retired" was read as a different answer');
  assert.ok(h.notes.some((n) => n.projectId === 'proj-macc' && /Sign in to Kosmos\+ again/.test(n.text)), JSON.stringify(h.notes));
});

test('a real child is handled on close, after its last line, not on exit', async () => {
  federation.recordLink('proj-close', { role: 'member', edge_id: 'edge-close' });
  const h = harness();
  fedseats.configure({
    spawnSeat: (edge) => { const c = fakeChild(); c.pid = 777; c.edge = edge; h.spawned.push(c); return c; },
    macRequest: async () => ({ ok: false }), recordExternal: () => {}, onStatus: () => {},
    enrolled: () => true, projectExists: () => true, note: (projectId, text) => h.notes.push({ projectId, text }),
  });
  await fedseats.ensure('proj-close');
  const c = h.spawned[0];
  c.emit('exit', 3);                                         // exit first, the reason not read yet
  assert.strictEqual(fedseats.statusOf('proj-close'), 'connecting', 'handled on exit, before the last line');
  say(c, { event: 'ended', because: 'Kosmos+ refused this Mac: unknown mac' });
  await tick();
  c.emit('close', 3);
  assert.strictEqual(fedseats.statusOf('proj-close'), 'reconnecting', 'the late Mac-level reason was not seen');
  assert.strictEqual(federation.linkFor('proj-close').ended, undefined, 'the late reason (Mac-level) was not seen');
});

test('after a Mac-level refusal the seat tries again on its own, and the room is told once, not every retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  federation.recordLink('proj-back', { role: 'member', edge_id: 'edge-back' });
  const h = harness();
  await fedseats.ensure('proj-back');
  for (let round = 0; round < 2; round++) {
    const c = h.spawned[h.spawned.length - 1];
    say(c, { event: 'ended', because: 'Kosmos+ refused this Mac: unknown mac' });
    await tick();
    c.emit('exit', 3);
    t.mock.timers.tick(fedseats.MAC_RETRY_MS);
    await tick(); await tick();
  }
  assert.strictEqual(h.spawned.length, 3, 'the seat did not come back by itself after a Mac-level refusal');
  const notes = h.notes.filter((n) => n.projectId === 'proj-back' && /Sign in to Kosmos\+ again/.test(n.text));
  assert.strictEqual(notes.length, 1, 'the sign-in note repeated on every retry');
  assert.strictEqual(federation.linkFor('proj-back').ended, undefined);
});

test('an owner whose edges request fails is not told nobody joined, and an old connector gets the update note', async () => {
  federation.recordLink('proj-askfail', { role: 'owner', ref: 'ref-askfail' });
  const h = harness();
  fedseats.configure({
    spawnSeat: (edge) => { const c = fakeChild(); c.edge = edge; h.spawned.push(c); return c; },
    macRequest: async () => ({ ok: false, because: 'mac-request does not sign POST "/v1/mac/federation/edges"' }),
    recordExternal: () => {}, onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    note: (projectId, text) => h.notes.push({ projectId, text }),
  });
  assert.strictEqual(await fedseats.ensure('proj-askfail'), 'reconnecting');
  fedseats.post('proj-askfail', { from: 'you', kind: 'person', text: 'hi' });
  const notes = h.notes.filter((n) => n.projectId === 'proj-askfail').map((n) => n.text);
  assert.ok(!notes.some((t) => /nobody outside has joined/.test(t)), JSON.stringify(notes));
  assert.ok(notes.some((t) => /too old/.test(t)), JSON.stringify(notes));
});

test('the connector\'s own "not set up for Kosmos+" ending is about this Mac: nothing kept, retried', async () => {
  federation.recordLink('proj-notset', { role: 'member', edge_id: 'edge-notset' });
  const h = harness();
  await fedseats.ensure('proj-notset');
  say(h.spawned[0], { event: 'ended', because: 'this Mac is not set up for Kosmos+: no such file' });
  await tick();
  h.spawned[0].emit('exit', 3);
  assert.strictEqual(federation.linkFor('proj-notset').ended, undefined);
  assert.strictEqual(fedseats.statusOf('proj-notset'), 'reconnecting');
});

test('a seat never outlives its link: ensure and ensureAll both stop it', async () => {
  federation.recordLink('proj-orphan', { role: 'member', edge_id: 'edge-orphan' });
  federation.recordLink('proj-orphan2', { role: 'member', edge_id: 'edge-orphan2' });
  const h = harness();
  await fedseats.ensure('proj-orphan');
  await fedseats.ensure('proj-orphan2');
  federation.forgetLink('proj-orphan');
  federation.forgetLink('proj-orphan2');
  await fedseats.ensure('proj-orphan');
  assert.strictEqual(fedseats.statusOf('proj-orphan'), null, 'ensure left a seat running with no link');
  await fedseats.ensureAll();
  assert.strictEqual(fedseats.statusOf('proj-orphan2'), null, 'ensureAll left a seat running with no link');
  const orphans = h.spawned.filter((c) => c.edge === 'edge-orphan' || c.edge === 'edge-orphan2');
  assert.strictEqual(orphans.length, 2, 'fixture: both orphan seats were spawned');
  assert.ok(orphans.every((c) => c.stdin.writableEnded), 'a seat with no link was not let go');
});

test('tiny messages at the minute limit stop at the day row cap', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T00:00:00Z') });
  federation.recordLink('proj-rows', { role: 'member', edge_id: 'edge-rows' });
  const h = harness();
  await fedseats.ensure('proj-rows');
  for (let i = 0; i < fedseats.INBOUND_ROWS_PER_DAY + 50; i++) {
    fedseats.onEvent('proj-rows', JSON.stringify({ event: 'message', data: { from: 'Tiny', text: 'x' } }));
    if (i % 50 === 49) t.mock.timers.tick(61 * 1000);
  }
  assert.strictEqual(h.recorded.filter((r) => r.projectId === 'proj-rows').length, fedseats.INBOUND_ROWS_PER_DAY);
});

test('#3311: a connector that ignores SIGTERM is killed with SIGKILL, so a stopped seat never lingers', { skip: skipOnWin32('it needs a child that ignores SIGTERM, and Windows has no signals: any kill ends the child at once') }, async () => {
  const { spawn } = require('node:child_process');
  // A child that ignores both stdin closing and SIGTERM, as a hung connector would.
  const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); process.stdin.resume(); process.stdin.on('end', () => {}); setInterval(() => {}, 1000); process.stdout.write('ready')"], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise((r) => child.stdout.once('data', r));
  const exited = new Promise((r) => child.once('exit', (code, signal) => r(signal)));
  fedseats.letGo(child, 100);
  const signal = await Promise.race([exited, new Promise((r) => setTimeout(() => r('still running'), 3000))]);
  if (signal === 'still running') { try { child.kill('SIGKILL'); } catch { /* gone */ } }
  assert.strictEqual(signal, 'SIGKILL', 'the connector ignoring SIGTERM was left running');
});

test('#3311: output from a stopped seat never lands in a new seat that reuses the project id', async () => {
  federation.recordLink('proj-reuse', { role: 'member', edge_id: 'edge-old' });
  const h = harness();
  await fedseats.ensure('proj-reuse');
  const old = h.spawned[h.spawned.length - 1];
  say(old, { event: 'connected', room: 'r-old', expires_at: 9 });
  await tick();
  fedseats.stop('proj-reuse');
  // The project is deleted and a new one with the same id is shared again at once.
  federation.recordLink('proj-reuse', { role: 'member', edge_id: 'edge-new' });
  await fedseats.ensure('proj-reuse');
  const fresh = h.spawned[h.spawned.length - 1];
  assert.notStrictEqual(fresh, old, 'fixture: a new child took the project id');
  say(fresh, { event: 'connected', room: 'r-new', expires_at: 9 });
  await tick();
  const before = h.recorded.length;
  // The old child, still dying, flushes a message from its old peer.
  say(old, { event: 'message', data: { from: 'Old Peer', kind: 'person', text: 'from the old room' } });
  await tick();
  assert.strictEqual(h.recorded.length, before, 'a stopped seat\'s message landed in the new room: ' + JSON.stringify(h.recorded.slice(before)));
  // The new child still speaks.
  say(fresh, { event: 'message', data: { from: 'New Peer', kind: 'person', text: 'from the new room' } });
  await tick();
  assert.strictEqual(h.recorded.length, before + 1, 'the current seat\'s message was dropped');
  fedseats.stop('proj-reuse');
});

test('a padded sender name is charged for what is kept, not its raw length', async () => {
  federation.recordLink('proj-padname', { role: 'member', edge_id: 'edge-padname' });
  const h = harness();
  await fedseats.ensure('proj-padname');
  // 10 x 60 KiB of name would be 600 KiB against a 64 KiB minute; only 80
  // characters of each are ever stored, so all ten are kept and nothing is noted.
  const pad = 'P'.repeat(60 * 1024);
  for (let i = 0; i < 10; i++) say(h.spawned[0], { event: 'message', data: { from: pad, kind: 'person', text: 'x' } });
  await tick();
  assert.strictEqual(h.recorded.length, 10, 'a padded name spent the room budget: ' + h.recorded.length + ' of 10 kept');
  assert.strictEqual(h.notes.length, 0);
  assert.strictEqual(h.recorded[0].from.length, 80);
});

// #3844: the day budget survives a restart; the minute note is said once a day.
test('#3844: a peer over the minute rate all day gets one note, not one per minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T00:00:00Z') });
  federation.recordLink('proj-minutes', { role: 'member', edge_id: 'edge-minutes' });
  const h = harness();
  await fedseats.ensure('proj-minutes');
  for (let w = 0; w < 3; w++) {
    for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 5; i++) fedseats.onEvent('proj-minutes', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'w' + w + 'm' + i } }));
    t.mock.timers.tick(61 * 1000);
  }
  const said = h.notes.filter((n) => n.projectId === 'proj-minutes' && /in a minute/.test(n.text));
  assert.strictEqual(said.length, 1, 'notes: ' + JSON.stringify(said));
  assert.strictEqual(h.recorded.filter((r) => r.projectId === 'proj-minutes').length, 3 * fedseats.INBOUND_PER_WINDOW, 'fixture: each window still kept its budget');
  // A new day may say it again.
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 5; i++) fedseats.onEvent('proj-minutes', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'd2m' + i } }));
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-minutes' && /in a minute/.test(n.text)).length, 2);
});

test('#3844: a restarted seat starts its day from what the room already kept today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T12:00:00Z') });
  federation.recordLink('proj-restart', { role: 'member', edge_id: 'edge-restart' });
  const asked = [];
  const h = harness({ keptOn: (id, day) => { asked.push([id, day]); return { rows: fedseats.INBOUND_ROWS_PER_DAY - 3, bytes: 0 }; } });
  await fedseats.ensure('proj-restart');
  for (let i = 0; i < 10; i++) fedseats.onEvent('proj-restart', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'r' + i } }));
  assert.strictEqual(h.recorded.filter((r) => r.projectId === 'proj-restart').length, 3, 'a restart gave the room a fresh day');
  assert.deepStrictEqual(asked[0], ['proj-restart', '2026-09-25']);
  assert.ok(h.notes.some((n) => n.projectId === 'proj-restart' && /in a day/.test(n.text)));
});

test('#3844: the byte half of the day is seeded too', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T12:00:00Z') });
  federation.recordLink('proj-restart-b', { role: 'member', edge_id: 'edge-restart-b' });
  const h = harness({ keptOn: () => ({ rows: 0, bytes: fedseats.INBOUND_BYTES_PER_DAY - 4 }) });
  await fedseats.ensure('proj-restart-b');
  fedseats.onEvent('proj-restart-b', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'too long for four bytes' } }));
  assert.strictEqual(h.recorded.filter((r) => r.projectId === 'proj-restart-b').length, 0);
});

test('#3844: a log that cannot be read counts from zero rather than refusing everything', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-25T12:00:00Z') });
  federation.recordLink('proj-unknown-day', { role: 'member', edge_id: 'edge-unknown-day' });
  const h = harness({ keptOn: () => null });
  await fedseats.ensure('proj-unknown-day');
  fedseats.onEvent('proj-unknown-day', JSON.stringify({ event: 'message', data: { from: 'Ada', text: 'hi' } }));
  assert.strictEqual(h.recorded.filter((r) => r.projectId === 'proj-unknown-day').length, 1);
});

// #3851: a link names its project by id, and ids are reused.
test('#3851: a link left by an earlier project of the same id gives the new project no seat, and is dropped', async () => {
  const orig = console.error;
  console.error = () => {};
  try {
    federation.recordLink('proj-reused', { role: 'member', edge_id: 'edge-old', project_created: '2026-09-01T00:00:00.000Z' });
    const h = harness({ createdAt: () => '2026-09-26T00:00:00.000Z' });
    // Before any check runs, a post already treats the room as local: no seat, and
    // no "stayed on this computer" note, which a room read as shared would get.
    assert.strictEqual(fedseats.linkFor('proj-reused'), null, 'the stale link was seen');
    assert.strictEqual(fedseats.post('proj-reused', { from: 'Josh', kind: 'person', text: 'private' }), false);
    assert.strictEqual(h.notes.length, 0, 'the room was treated as shared: ' + JSON.stringify(h.notes));
    await fedseats.ensure('proj-reused');
    assert.strictEqual(h.spawned.length, 0, 'a seat started for a project nobody joined');
    assert.strictEqual(federation.linkFor('proj-reused'), null, 'the stale link was kept');
  } finally {
    console.error = orig;
  }
});

test('#3851: CONTROL: a link stamped for this very project still gets its seat', async () => {
  federation.recordLink('proj-same', { role: 'member', edge_id: 'edge-same', project_created: '2026-09-26T00:00:00.000Z' });
  const h = harness({ createdAt: () => '2026-09-26T00:00:00.000Z' });
  await fedseats.ensure('proj-same');
  assert.strictEqual(h.spawned.length, 1);
  assert.ok(federation.linkFor('proj-same'));
});

test('#3851: a link from before the stamp is stamped on first sight and keeps its seat', async () => {
  federation.recordLink('proj-legacy', { role: 'member', edge_id: 'edge-legacy' });
  const h = harness({ createdAt: () => '2026-09-20T00:00:00.000Z' });
  await fedseats.ensure('proj-legacy');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(federation.linkFor('proj-legacy').project_created, '2026-09-20T00:00:00.000Z');
});

test('#3851: a project whose createdAt cannot be read decides nothing', async () => {
  federation.recordLink('proj-unknown', { role: 'member', edge_id: 'edge-unknown', project_created: '2026-09-01T00:00:00.000Z' });
  const h = harness({ createdAt: () => undefined });
  await fedseats.ensure('proj-unknown');
  assert.strictEqual(h.spawned.length, 1);
  assert.strictEqual(federation.linkFor('proj-unknown').project_created, '2026-09-01T00:00:00.000Z');
});

test('#3851: a legacy link is stamped with the createdAt the check was made on, read once', async () => {
  federation.recordLink('proj-once', { role: 'member', edge_id: 'edge-once' });
  let reads = 0;
  const h = harness({ createdAt: () => { reads += 1; return reads === 1 ? '2026-09-21T00:00:00.000Z' : undefined; } });
  await fedseats.ensure('proj-once');
  assert.strictEqual(federation.linkFor('proj-once').project_created, '2026-09-21T00:00:00.000Z', 'the stamp came from a second read');
  assert.strictEqual(h.spawned.length, 1);
});

// ---- #3728: sealed rooms, through a real seat and the fake connector ----
const fedseal = require('./fedseal');
const lines = (child) => child.written.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

/** An owner project with one sealing invite made, and its seat connected. */
async function ownerRoom(id, ref, room, invites) {
  for (const inv of invites) fedseal.stashInvite(ref, inv);
  federation.recordLink(id, { role: 'owner', ref });
  const edges = invites.map((inv, i) => ({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite }));
  const h = harness({ edges });
  await fedseats.ensure(id);
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room, expires_at: 9 });
  await settle();
  return { h, seat };
}
const newInvite = (tag) => ({ s: fedseal.randomSecret(), code: 'code-' + tag, invite: 'inv-' + tag });

test('#3728: the owner shares the room key with a member who knows the invite, and a stranger gets nothing', async () => {
  const inv = newInvite('so');
  const { h, seat } = await ownerRoom('proj-seal-o', 'ref-seal-o', 'room-so', [inv]);
  const stranger = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(fedseal.randomSecret(), inv.code, stranger, 'room-so') });
  await settle();
  assert.strictEqual(lines(seat).length, 0, 'a stranger was answered');
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-so') });
  await settle();
  const [share] = lines(seat);
  assert.strictEqual(share && share.t, 'key-share');
  const got = fedseal.openShare(inv.s, inv.code, member, share, 'room-so');
  assert.ok(got, 'the member could not open the owner\'s share');
  assert.strictEqual(got.ownerPub, fedseal.sealingKey().pub);
  assert.deepStrictEqual(fedseal.pendingInvites('ref-seal-o'), [], 'the invite was not spent');
  // Pinned to the edge the COORDINATOR lists for that invite, not to anything the member said.
  assert.strictEqual(fedseal.roomState('proj-seal-o').peers[member.pub].edge, 'edge-inv-so');
  assert.strictEqual(h.recorded.length, 0, 'a key frame was recorded as a row');
  assert.strictEqual(fedseats.post('proj-seal-o', { from: 'Josh', kind: 'person', text: 'secret words' }), true);
  const out = lines(seat).pop();
  assert.ok(fedseal.isSealed(out) && !JSON.stringify(out).includes('secret words'), 'the post left in the clear: ' + JSON.stringify(out));
  assert.strictEqual(fedseal.open({ [got.epoch]: got.roomKey }, 'room-so', out).m.text, 'secret words');
  // The member says hello again (its share was lost): answered from the pin with the same key.
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-so') });
  await settle();
  const again = lines(seat).pop();
  assert.strictEqual(fedseal.openShare(inv.s, inv.code, member, again, 'room-so').roomKey, got.roomKey);
  // A second key presenting the same (spent) invite gets nothing: one key per invite.
  const second = fedseal.newKeyPair();
  const n = lines(seat).length;
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, second, 'room-so') });
  await settle();
  assert.strictEqual(lines(seat).length, n, 'a second key was pinned from one invite');
});

test('#4649 slice 1b: the owner\'s room says who joined, by the owner\'s label, once, when the member\'s computer is pinned', async (t) => {
  const inv = newInvite('jl');
  const anon = newInvite('jl2');
  const file = require('path').join(require('./store').ROOT, require('./fedmembers').FILE);
  const all = require('fs').existsSync(file) ? JSON.parse(require('fs').readFileSync(file, 'utf8')) : {};
  all['proj-joinline'] = [{ invite_id: inv.invite, label: 'Dana Ruiz', kind: 'person', made_at: 1, expires_at: 9e9 }];
  const before = require('fs').existsSync(file) ? require('fs').readFileSync(file) : null;
  require('fs').writeFileSync(file, JSON.stringify(all));
  t.after(() => { if (before) require('fs').writeFileSync(file, before); else require('fs').rmSync(file, { force: true }); });
  const { h, seat } = await ownerRoom('proj-joinline', 'ref-joinline', 'room-jl', [inv, anon]);
  const joined = () => h.notes.filter((n) => /joined/.test(n.text)).map((n) => n.text);
  assert.deepStrictEqual(joined(), [], 'a join line before anyone joined');
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-jl') });
  await settle();
  assert.deepStrictEqual(joined(), ['Dana Ruiz joined.']);
  // The same member saying hello again (its share was lost) is not a new join.
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-jl') });
  await settle();
  assert.deepStrictEqual(joined(), ['Dana Ruiz joined.'], 'a repeated hello said someone joined again');
  // A code made where no label was kept (the create screen): a plain sentence.
  say(seat, { event: 'message', data: fedseal.helloFrame(anon.s, anon.code, fedseal.newKeyPair(), 'room-jl') });
  await settle();
  assert.deepStrictEqual(joined(), ['Dana Ruiz joined.', 'Someone joined from outside.']);
});

test('#4649 slice 3: pinning a member remembers the coordinator\'s account for that invite, so its posts get the owner\'s label', async (t) => {
  const inv = newInvite('stamp');
  const fm = require('./fedmembers');
  const file = require('path').join(require('./store').ROOT, fm.FILE);
  const before = require('fs').existsSync(file) ? require('fs').readFileSync(file) : null;
  const all = before ? JSON.parse(before) : {};
  all['proj-stamp-o'] = [{ invite_id: inv.invite, label: 'Dana Ruiz', kind: 'person', made_at: 1, expires_at: 9e9 }];
  require('fs').writeFileSync(file, JSON.stringify(all));
  t.after(() => { if (before) require('fs').writeFileSync(file, before); else require('fs').rmSync(file, { force: true }); });
  const room = 'room-stamp';
  federation.recordLink('proj-stamp-o', { role: 'owner', ref: 'ref-stamp-o' });
  fedseal.stashInvite('ref-stamp-o', inv);
  const h = harness({ edges: [{ id: 'edge-' + inv.invite, project_ref: 'ref-stamp-o', status: 'active', invite_id: inv.invite, member_account_id: 'acct-dana' }] });
  await fedseats.ensure('proj-stamp-o');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room, expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) });
  await settle();
  assert.strictEqual((fm.labelsFor('proj-stamp-o').get('acct-dana') || null), 'Dana Ruiz', 'the pinned member\'s account was not remembered');
});

test('#3728: an owner never speaks or listens in the clear once it has made a sealing invite, key or no key yet', async () => {
  const inv = newInvite('oc');
  const { h, seat } = await ownerRoom('proj-seal-oc', 'ref-seal-oc', 'room-oc', [inv]);
  // No hello has arrived (a relay could be dropping them): nothing leaves, and the room says why.
  assert.strictEqual(fedseats.post('proj-seal-oc', { from: 'Josh', kind: 'person', text: 'too early' }), false);
  assert.strictEqual(lines(seat).length, 0, 'the owner posted before any member had a key');
  assert.ok(h.notes.some((n) => /no member's computer has joined with its key yet/.test(n.text)), JSON.stringify(h.notes));
  // Words in the clear from "a member" are not shown either.
  say(seat, { event: 'message', data: { from: 'Mallory', kind: 'person', text: 'injected' } });
  await settle();
  assert.strictEqual(h.recorded.length, 0, 'an injected plaintext row was shown');
});

test('#3728: a member says hello, holds its posts until the key arrives, then seals out and opens in, and refuses a downgrade or a replay', async () => {
  const s = fedseal.randomSecret();
  federation.recordLink('proj-seal-m', { role: 'member', edge_id: 'edge-sm' });
  fedseal.setRoomState('proj-seal-m', { role: 'member', s, code: 'code-m', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-seal-m');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-sm', expires_at: 9 });
  await settle();
  const [hello] = lines(seat);
  const me = fedseal.sealingKey();
  assert.strictEqual(fedseal.checkHello(s, 'code-m', hello, 'room-sm'), me.pub, 'the member did not say a genuine hello');
  assert.strictEqual(fedseats.post('proj-seal-m', { from: 'Ana', kind: 'person', text: 'too early' }), false);
  assert.ok(h.notes.some((n) => /has not shared its key yet/.test(n.text)), JSON.stringify(h.notes));
  assert.strictEqual(lines(seat).length, 1, 'a post went out before the room had a key');
  const owner = fedseal.newKeyPair();
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(s, 'code-m', owner, me.pub, roomKey, 0, 'room-sm') });
  await settle();
  assert.deepStrictEqual(fedseal.roomState('proj-seal-m').keys, { 0: roomKey });
  assert.strictEqual(fedseal.roomState('proj-seal-m').peer, owner.pub);
  assert.strictEqual(fedseats.post('proj-seal-m', { from: 'Ana', kind: 'person', text: 'now sealed' }), true);
  assert.ok(!JSON.stringify(lines(seat).pop()).includes('now sealed'));
  const env = fedseal.seal(roomKey, 0, 'room-sm', { from: 'Owner', kind: 'person', text: 'hello member' });
  say(seat, { event: 'message', data: env });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['hello member']);
  // The same sealed message again (a replay), one sealed an hour and more ago, words in
  // the clear, and a seal this board cannot open: none is shown.
  say(seat, { event: 'message', data: env });
  say(seat, { event: 'message', data: fedseal.seal(roomKey, 0, 'room-sm', { from: 'Owner', kind: 'person', text: 'stale' }, Date.now() - 2 * 3600 * 1000) });
  say(seat, { event: 'message', data: { from: 'Mallory', kind: 'person', text: 'downgrade' } });
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 0, 'room-sm', { from: 'Mallory', kind: 'person', text: 'wrong key' }) });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['hello member'], 'a replayed, stale, downgraded or unopenable message was shown');
  assert.ok(h.notes.some((n) => /arrived a second time/.test(n.text)));
  assert.ok(h.notes.some((n) => /check the date and time/.test(n.text)), 'a message refused on time did not point at the clock');
  assert.ok(h.notes.some((n) => /arrived unsealed/.test(n.text)));
  assert.ok(h.notes.some((n) => /could not open/.test(n.text)));
});

test('#3728: a member still waiting for the key says hello again on each pass (a dropped hello is not a lost room)', async () => {
  const s = fedseal.randomSecret();
  federation.recordLink('proj-rehello', { role: 'member', edge_id: 'edge-rh' });
  fedseal.setRoomState('proj-rehello', { role: 'member', s, code: 'code-rh', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-rehello');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-rh', expires_at: 9 });
  await settle();
  const before = lines(seat).filter((f) => f.t === 'key-hello').length;
  await fedseats.ensureAll();
  assert.strictEqual(lines(seat).filter((f) => f.t === 'key-hello').length, before + 1, 'no second hello on the next pass');
});

test('#3728: a revoked member is rotated out by the edge its invite was redeemed into, whatever it claims', async () => {
  const a = newInvite('ra');
  const b = newInvite('rb');
  const { h, seat } = await ownerRoom('proj-rot', 'ref-rot', 'room-rot', [a, b]);
  const ka = fedseal.newKeyPair();
  const kb = fedseal.newKeyPair();
  // A's hello carries a made-up edge; it is ignored: the pin comes from the coordinator's list.
  say(seat, { event: 'message', data: Object.assign(fedseal.helloFrame(a.s, a.code, ka, 'room-rot'), { edge: 'edge-inv-rb' }) });
  say(seat, { event: 'message', data: fedseal.helloFrame(b.s, b.code, kb, 'room-rot') });
  await settle();
  const peers = fedseal.roomState('proj-rot').peers;
  assert.strictEqual(peers[ka.pub].edge, 'edge-inv-ra', 'A was pinned to the edge it claimed');
  assert.strictEqual(peers[kb.pub].edge, 'edge-inv-rb');
  assert.strictEqual(await fedseats.rotateForRevoked('proj-rot', federation.linkFor('proj-rot'), null), false, 'a rotation with nothing revoked');
  h.edges = [{ id: 'edge-inv-ra', project_ref: 'ref-rot', status: 'revoked', invite_id: 'inv-ra' }, { id: 'edge-inv-rb', project_ref: 'ref-rot', status: 'active', invite_id: 'inv-rb' }];
  const before = lines(seat).length;
  assert.strictEqual(await fedseats.rotateForRevoked('proj-rot', federation.linkFor('proj-rot'), null), true);
  const st = fedseal.roomState('proj-rot');
  assert.strictEqual(st.epoch, 1);
  assert.deepStrictEqual(Object.keys(st.peers), [kb.pub], 'the revoked member is still pinned');
  const rotates = lines(seat).slice(before).filter((f) => f.t === 'key-rotate');
  assert.strictEqual(rotates.length, 1);
  const ownerPub = fedseal.sealingKey().pub;
  assert.deepStrictEqual(fedseal.openRotate(kb, ownerPub, rotates[0], 'room-rot'), { epoch: 1, roomKey: st.keys[1], rotatedAt: st.rotatedAt });
  assert.strictEqual(fedseal.openRotate(ka, ownerPub, rotates[0], 'room-rot'), null);
  assert.strictEqual(fedseats.post('proj-rot', { from: 'Owner', kind: 'person', text: 'after revoke' }), true);
  const out = lines(seat).pop();
  assert.strictEqual(out.epoch, 1);
  assert.strictEqual(fedseal.open({ 0: st.keys[0] }, 'room-rot', out), null, 'the revoked member read a post after the revoke');
  const n = lines(seat).length;
  say(seat, { event: 'connected', room: 'room-rot', expires_at: 10 });
  await settle();
  assert.ok(lines(seat).slice(n).some((f) => f.t === 'key-rotate' && fedseal.openRotate(kb, ownerPub, f, 'room-rot')), 'a reconnect did not re-send the rotate');
});

test('#3728: an edge the coordinator does not list is not taken as revoked', async () => {
  const inv = newInvite('x');
  const { h, seat } = await ownerRoom('proj-rot2', 'ref-rot2', 'room-rot2', [inv]);
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), 'room-rot2') });
  await settle();
  assert.ok(Object.keys(fedseal.roomState('proj-rot2').peers).length, 'fixture: pinned');
  h.edges = [];
  assert.strictEqual(await fedseats.rotateForRevoked('proj-rot2', federation.linkFor('proj-rot2'), null), false);
  assert.strictEqual(fedseal.roomState('proj-rot2').epoch, 0, 'a partial answer locked a member out');
});

test('#3728: a hello that arrives while a rotation waits for the coordinator is not lost', async () => {
  const a = newInvite('race-a');
  const b = newInvite('race-b');
  const { h, seat } = await ownerRoom('proj-race', 'ref-race-seal', 'room-race', [a, b]);
  say(seat, { event: 'message', data: fedseal.helloFrame(a.s, a.code, fedseal.newKeyPair(), 'room-race') });
  await settle();
  let release;
  h.gate = new Promise((r) => { release = r; });
  h.edges = [{ id: 'edge-inv-race-a', project_ref: 'ref-race-seal', status: 'revoked', invite_id: 'inv-race-a' }, { id: 'edge-inv-race-b', project_ref: 'ref-race-seal', status: 'active', invite_id: 'inv-race-b' }];
  const rotating = fedseats.rotateForRevoked('proj-race', federation.linkFor('proj-race'), null);
  const kb = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(b.s, b.code, kb, 'room-race') });
  await settle();
  release();
  await rotating;
  await settle();
  assert.ok(Object.prototype.hasOwnProperty.call(fedseal.roomState('proj-race').peers, kb.pub), 'a member pinned during a rotation was lost');
});

test('#3728: a member takes a rotate only from the pinned owner, and the old epoch stops opening after a grace', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-26T09:00:00Z') });
  const s = fedseal.randomSecret();
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-rot-m', { role: 'member', edge_id: 'edge-rm' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-rot-m', { role: 'member', s, code: 'code-rm', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-rot-m');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-rm', expires_at: 9 });
  await settle();
  const me = fedseal.sealingKey();
  say(seat, { event: 'message', data: fedseal.rotateFrame(fedseal.newKeyPair(), me.pub, fedseal.randomSecret(), 1, 'room-rm', Date.now()) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-rot-m').epoch, 0, 'a rotate from an unpinned key was taken');
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, me.pub, k1, 1, 'room-rm', Date.now()) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-rot-m').epoch, 1);
  // Inside the grace, a message sealed under the old key still opens (it was in flight).
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-rm', { from: 'Owner', kind: 'person', text: 'in flight' }) });
  await settle();
  // After the grace, the old key opens nothing (a revoked member posting under it).
  t.mock.timers.tick(91 * 1000);
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-rm', { from: 'Revoked', kind: 'person', text: 'still here' }) });
  say(seat, { event: 'message', data: fedseal.seal(k1, 1, 'room-rm', { from: 'Owner', kind: 'person', text: 'current' }) });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['in flight', 'current'], 'the old epoch opened after the grace');
});

test('#3728: a room with no seal state (before sealing, or an older owner) posts and shows in the clear, as before', async () => {
  federation.recordLink('proj-legacy-clear', { role: 'member', edge_id: 'edge-lc' });
  const h = harness();
  await fedseats.ensure('proj-legacy-clear');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-lc', expires_at: 9 });
  await settle();
  assert.strictEqual(lines(seat).length, 0, 'a room with no seal state said hello');
  assert.strictEqual(fedseats.post('proj-legacy-clear', { from: 'Ana', kind: 'person', text: 'plain' }), true);
  assert.strictEqual(lines(seat).pop().text, 'plain');
  say(seat, { event: 'message', data: { from: 'Owner', kind: 'person', text: 'plain back' } });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['plain back']);
});

test('#3728: an owner re-sends the current key on each pass, so a member offline at a rotation catches up', async () => {
  const a = newInvite('cu-a');
  const b = newInvite('cu-b');
  const { h, seat } = await ownerRoom('proj-catchup', 'ref-catchup', 'room-cu', [a, b]);
  const ka = fedseal.newKeyPair();
  const kb = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(a.s, a.code, ka, 'room-cu') });
  say(seat, { event: 'message', data: fedseal.helloFrame(b.s, b.code, kb, 'room-cu') });
  await settle();
  h.edges = [{ id: 'edge-inv-cu-a', project_ref: 'ref-catchup', status: 'revoked', invite_id: 'inv-cu-a' }, { id: 'edge-inv-cu-b', project_ref: 'ref-catchup', status: 'active', invite_id: 'inv-cu-b' }];
  await fedseats.rotateForRevoked('proj-catchup', federation.linkFor('proj-catchup'), null);
  // B was offline and missed that rotate. The owner's seat stays up (no reconnect); the next pass re-sends it.
  const n = lines(seat).length;
  await fedseats.ensureAll();
  const ownerPub = fedseal.sealingKey().pub;
  assert.ok(lines(seat).slice(n).some((f) => f.t === 'key-rotate' && fedseal.openRotate(kb, ownerPub, f, 'room-cu')), 'the pass did not re-send the current key');
});

test('#3728: an owner with no key yet stays sealed when the link record cannot be read', async () => {
  const inv = newInvite('ul');
  const { h, seat } = await ownerRoom('proj-unread', 'ref-unread', 'room-ul', [inv]);
  const f = path.join(require('./store').ROOT, 'federation.json');
  assert.ok(fs.existsSync(f), 'fixture: the link record is where the store keeps it');
  const good = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, '{damaged');
  try {
    assert.strictEqual(fedseats.post('proj-unread', { from: 'Josh', kind: 'person', text: 'must not leave' }), false);
    say(seat, { event: 'message', data: { from: 'Mallory', kind: 'person', text: 'injected' } });
    await settle();
    assert.ok(!lines(seat).some((l) => l.text === 'must not leave'), 'a post left in the clear');
    assert.strictEqual(h.recorded.length, 0, 'a plaintext row was shown');
  } finally {
    fs.writeFileSync(f, good);
  }
});

test('#3728: a member that joined before the owner sealed is told how to get back in', async () => {
  federation.recordLink('proj-mixed', { role: 'member', edge_id: 'edge-mixed' });
  const h = harness();
  await fedseats.ensure('proj-mixed');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-mixed', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 0, 'room-mixed', { from: 'Owner', kind: 'person', text: 'sealed now' }) });
  await settle();
  assert.strictEqual(h.recorded.length, 0);
  assert.ok(h.notes.some((n) => /sealed this shared room since this computer joined/.test(n.text) && /new code/.test(n.text)), JSON.stringify(h.notes));
});

test('#3728: a member catching up on a rotation late does not reopen the old key: the grace runs from the owner\'s rotation', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-26T12:00:00Z') });
  const s = fedseal.randomSecret();
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-late', { role: 'member', edge_id: 'edge-late' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-late', { role: 'member', s, code: 'code-late', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-late');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-late', expires_at: 9 });
  await settle();
  // The owner rotated two days ago (a revoke); this member was asleep and catches up now.
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, k1, 1, 'room-late', Date.now() - 2 * 24 * 3600 * 1000) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-late').epoch, 1, 'fixture: the late rotate was taken');
  // The revoked member posts under the old key the moment this member catches up: not shown.
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-late', { from: 'Revoked', kind: 'person', text: 'reopened' }) });
  say(seat, { event: 'message', data: fedseal.seal(k1, 1, 'room-late', { from: 'Owner', kind: 'person', text: 'current' }) });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['current'], 'a late catch-up reopened the old epoch');
});

test('#3728: a member that sees a newer epoch than its own holds its posts until the new key arrives', async () => {
  const s0 = fedseal.randomSecret();
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-behind', { role: 'member', edge_id: 'edge-behind' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-behind', { role: 'member', s: s0, code: 'code-b', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-behind');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-behind', expires_at: 9 });
  await settle();
  // CONTROL: before any sign of a newer epoch, posts go out (sealed under epoch 0).
  assert.strictEqual(fedseats.post('proj-behind', { from: 'Ana', kind: 'person', text: 'before' }), true);
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.seal(k1, 1, 'room-behind', { from: 'Owner', kind: 'person', text: 'new epoch' }) });
  await settle();
  assert.ok(h.notes.some((n) => /behind on this shared room's key/.test(n.text)), JSON.stringify(h.notes));
  const n = lines(seat).length;
  assert.strictEqual(fedseats.post('proj-behind', { from: 'Ana', kind: 'person', text: 'on the old key' }), false, 'a post went out under a key a revoked member may hold');
  assert.strictEqual(lines(seat).length, n);
  // The owner's re-send arrives: posts go out again, under the new epoch.
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, k1, 1, 'room-behind', Date.now()) });
  await settle();
  assert.strictEqual(fedseats.post('proj-behind', { from: 'Ana', kind: 'person', text: 'caught up' }), true);
  assert.strictEqual(lines(seat).pop().epoch, 1);
});

test('#3728: forged newer epochs pause a member at most once per epoch it holds, for at most 3 minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-26T13:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-forge-e', { role: 'member', edge_id: 'edge-fe' });
  fedseal.setRoomState('proj-forge-e', { role: 'member', s: fedseal.randomSecret(), code: 'code-fe', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-forge-e');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-fe', expires_at: 9 });
  await settle();
  const junk = (epoch) => ({ event: 'message', data: { v: 1, epoch, nonce: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAA' } });
  // A garbage envelope claiming a far epoch: held, but only for the bounded pause.
  say(seat, junk(2 ** 53 - 1));
  await settle();
  assert.strictEqual(fedseats.post('proj-forge-e', { from: 'Ana', kind: 'person', text: 'held' }), false);
  t.mock.timers.tick(3 * 60 * 1000 + 1);
  assert.strictEqual(fedseats.post('proj-forge-e', { from: 'Ana', kind: 'person', text: 'back' }), true, 'a forged epoch held posts past the bound');
  // More forged envelopes, any epochs, and a renewal's `connected`: no second pause at this own epoch.
  say(seat, junk(1));
  say(seat, junk(7));
  say(seat, { event: 'connected', room: 'room-fe', expires_at: 10 });
  say(seat, junk(2));
  await settle();
  assert.strictEqual(fedseats.post('proj-forge-e', { from: 'Ana', kind: 'person', text: 'still posting' }), true, 'forged envelopes re-armed the pause');
});

test('#3728: a member two rotations behind holds its posts too', async () => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-two-behind', { role: 'member', edge_id: 'edge-tb' });
  fedseal.setRoomState('proj-two-behind', { role: 'member', s: fedseal.randomSecret(), code: 'code-tb', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-two-behind');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-tb', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 2, 'room-tb', { from: 'Owner', kind: 'person', text: 'epoch two' }) });
  await settle();
  assert.strictEqual(fedseats.post('proj-two-behind', { from: 'Ana', kind: 'person', text: 'on the old key' }), false, 'a member two rotations behind kept posting on the old key');
});

// ---- #5191: an owner refuses a revoked member's posts within seconds ----

/** An owner room with `n` pinned members (invites tagged tag-0, tag-1...), seat connected. */
async function pinnedRoom(id, tag, n, link = {}) {
  const invs = Array.from({ length: n }, (_, i) => newInvite(tag + '-' + i));
  const ref = 'ref-' + tag;
  const room = 'room-' + tag;
  const { h, seat } = await ownerRoom(id, ref, room, invs);
  if (Object.keys(link).length) federation.recordLink(id, Object.assign({ role: 'owner', ref }, link));
  for (const inv of invs) say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) });
  await settle();
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, n, 'fixture: members pinned');
  const revoke = (i) => { h.edges = invs.map((inv, j) => ({ id: 'edge-' + inv.invite, project_ref: ref, status: j === i ? 'revoked' : 'active', invite_id: inv.invite })); };
  const post = (text, epoch = 0, at = Date.now()) => say(seat, { event: 'message', data: fedseal.seal(fedseal.roomState(id).keys[epoch], epoch, room, { from: 'Guest', kind: 'person', text }, at) });
  return { h, seat, ref, room, revoke, post };
}
const shown = (h) => h.recorded.map((r) => r.text);

test('#5191: revoking the only member: its old-key post is refused at once, and a post before the revoke shows', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-one', 'r1', 1);
  post('before the revoke');
  await settle();
  assert.deepStrictEqual(shown(h), ['before the revoke']);
  // The card's control: the coordinator has the revoke, the owner's 60 s pass has not
  // run, and the member posts 10 s later. The post waits for an edge check (the last
  // one, for the post above, is older than EDGE_FRESH_MS), the check finds the revoke,
  // and with nobody left the old key opens nothing.
  t.mock.timers.tick(20 * 1000);
  revoke(0);
  t.mock.timers.tick(10 * 1000);
  post('10 s after the revoke');
  await settle();
  assert.deepStrictEqual(shown(h), ['before the revoke'], 'a revoked member\'s post was shown');
  const st = fedseal.roomState('proj-5191-one');
  assert.strictEqual(st.epoch, 1, 'the post\'s edge check did not rotate the room');
  assert.deepStrictEqual(st.peers, {});
});

test('#5191: with a member left, the old key opens for 90 s after a revoke (in flight), then never', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-two', 'r2', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-two', federation.linkFor('proj-5191-two'), null), true);
  const rotatedAt = fedseal.roomState('proj-5191-two').rotatedAt;
  // Sealed 1 s BEFORE the rotation, arriving just after it: shown (clock rounding).
  t.mock.timers.tick(1000);
  post('sealed 1 s before', 0, rotatedAt - 1000);
  await settle();
  t.mock.timers.tick(60 * 1000);
  post('inside the grace');
  await settle();
  t.mock.timers.tick(30 * 1000);   // 91 s after the rotation
  post('after the grace');
  post('current key', 1);
  await settle();
  assert.deepStrictEqual(shown(h), ['sealed 1 s before', 'inside the grace', 'current key'], 'the old epoch opened past the owner\'s 90 s grace');
});

test('#5191: a restarted owner board keeps the short grace: it reads it from the rooms file', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { revoke } = await pinnedRoom('proj-5191-restart', 'rr', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-restart', federation.linkFor('proj-5191-restart'), null), true);
  // A restarted board: a fresh seat manager reading the rooms file.
  const h = harness({ edges: [{ id: 'edge-inv-rr-0', project_ref: 'ref-rr', status: 'revoked', invite_id: 'inv-rr-0' }, { id: 'edge-inv-rr-1', project_ref: 'ref-rr', status: 'active', invite_id: 'inv-rr-1' }] });
  await fedseats.ensure('proj-5191-restart');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-rr', expires_at: 9 });
  await settle();
  const old = (text) => say(seat, { event: 'message', data: fedseal.seal(fedseal.roomState('proj-5191-restart').keys[0], 0, 'room-rr', { from: 'Guest', kind: 'person', text }) });
  t.mock.timers.tick(30 * 1000);
  old('inside the grace');
  await settle();
  t.mock.timers.tick(61 * 1000);   // 91 s after the rotation: past the 90 s grace
  old('after the grace');
  await settle();
  assert.deepStrictEqual(shown(h), ['inside the grace'], 'a restart gave the owner the long grace');
});

test('#5191: an edge check that fails holds the post, and a later check shows it exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-fail', 'rf', 1);
  h.gate = Promise.reject(new Error('Kosmos+ is unreachable'));
  h.gate.catch(() => {});
  post('during an outage');
  await settle();
  assert.deepStrictEqual(shown(h), [], 'a post was shown before any edge check');
  h.gate = null;
  await fedseats.ensureAll();   // the 60 s pass: its check succeeds
  await settle();
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), ['during an outage'], 'the held post was lost or shown twice');
});

test('#7028: with an own computer pinned too, a failed account-computers answer does not hold a guest\'s post', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post, ref } = await pinnedRoom('proj-7028-own', 'r7028', 1);
  // This harness answers every route with edges, so the computers answer has no list: a failed one.
  h.edges = Object.values(fedseal.roomState('proj-7028-own').peers).map((p) => ({ id: p.edge, project_ref: ref, status: 'active' }));
  const st = fedseal.roomState('proj-7028-own');
  fedseal.setRoomState('proj-7028-own', Object.assign({}, st, { own: { 'pub-own': { mac: 'mac-own', at: 1 } } }));
  post('a guest, with Kosmos+ able to name the edges');
  await settle();
  assert.deepStrictEqual(shown(h), ['a guest, with Kosmos+ able to name the edges'], 'the computers answer held a guest\'s post');
  assert.ok(fedseal.roomState('proj-7028-own').own['pub-own'], 'a failed computers answer dropped an own computer');
});

test('#5191: a check still failing at the 60 s pass shows the held post unchecked (today\'s behaviour, never worse)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-down', 'rd', 1);
  h.edges = null;   // Kosmos+ answers, but not with edges
  post('while Kosmos+ is down');
  await settle();
  assert.deepStrictEqual(shown(h), []);
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), ['while Kosmos+ is down']);
});

test('#5191: fifty posts in a second make one edge check, and a fresh check holds nothing', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-flood', 'rfl', 1);
  let release;
  h.gate = new Promise((r) => { release = r; });
  const asked = h.asked;
  for (let i = 0; i < 50; i++) post('post ' + i);
  await settle();
  // A slow coordinator: a post after EDGE_FRESH_MS joins the check still out, not a second one.
  t.mock.timers.tick(16 * 1000);
  post('post 50');
  await settle();
  release();
  h.gate = null;
  await settle();
  assert.strictEqual(h.asked - asked, 1, 'a flood made more than one edge check');
  // post 50 arrived 16 s after that answer was asked: the answer does not cover it, it waits.
  assert.strictEqual(h.recorded.length, 50);
  // That answer was asked for 16 s ago, so the next post asks again (and frees post 50); one right after it does not.
  post('right after');
  await settle();
  assert.strictEqual(h.asked - asked, 2);
  assert.strictEqual(h.recorded.length, 52);
  post('and again');
  await settle();
  assert.strictEqual(h.asked - asked, 2, 'a post inside EDGE_FRESH_MS asked again');
  assert.deepStrictEqual(shown(h).slice(-2), ['right after', 'and again']);
});

test('#5191: an owner shared with its own computers still counts only member peers: revoking the only guest refuses its old key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-self', 'rs', 1, { selfShared: true });
  revoke(0);
  t.mock.timers.tick(5000);
  post('guest after the revoke');
  await settle();
  assert.deepStrictEqual(shown(h), []);
  assert.deepStrictEqual(fedseal.roomState('proj-5191-self').peers, {});
});

test('#5191: a post that cannot open takes no held place, so junk cannot crowd out a member\'s post', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, room, post } = await pinnedRoom('proj-5191-junk', 'rj', 1);
  let release;
  h.gate = new Promise((r) => { release = r; });
  for (let i = 0; i < 70; i++) say(h.spawned[0], { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 0, room, { from: 'Junk', kind: 'person', text: 'junk ' + i }) });
  post('the member');
  await settle();
  release();
  h.gate = null;
  await settle();
  assert.deepStrictEqual(shown(h), ['the member']);
  assert.ok(!h.notes.some((n) => /more messages than Kosmos keeps in a minute/.test(n.text)), 'junk filled the held places: ' + JSON.stringify(h.notes));
});

test('#5191: past the held cap a post is refused with the minute note, and the held ones still show', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-cap', 'rc', 1);
  let release;
  h.gate = new Promise((r) => { release = r; });
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 1; i++) post('p' + i);
  await settle();
  release();
  h.gate = null;
  await settle();
  assert.strictEqual(h.recorded.length, fedseats.INBOUND_PER_WINDOW);
  assert.strictEqual(h.notes.filter((n) => /more messages than Kosmos keeps in a minute/.test(n.text)).length, 1);
});

test('#5191: busy owner rooms share one edges request per 15 s', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const a = await pinnedRoom('proj-5191-ma', 'rma', 1);
  // A second room on the same harness: its link, invite and pin, without a new harness.
  const inv = newInvite('rmb-0');
  fedseal.stashInvite('ref-rmb', inv);
  federation.recordLink('proj-5191-mb', { role: 'owner', ref: 'ref-rmb' });
  a.h.edges = a.h.edges.concat([{ id: 'edge-' + inv.invite, project_ref: 'ref-rmb', status: 'active', invite_id: inv.invite }]);
  await fedseats.ensure('proj-5191-mb');
  const seatB = a.h.spawned[a.h.spawned.length - 1];
  say(seatB, { event: 'connected', room: 'room-rmb', expires_at: 9 });
  await settle();
  say(seatB, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), 'room-rmb') });
  await settle();
  t.mock.timers.tick(20 * 1000);
  const asked = a.h.asked;
  a.post('in room A');
  say(seatB, { event: 'message', data: fedseal.seal(fedseal.roomState('proj-5191-mb').keys[0], 0, 'room-rmb', { from: 'Guest', kind: 'person', text: 'in room B' }) });
  await settle();
  assert.strictEqual(a.h.asked - asked, 1, 'two rooms made two edges requests');
  assert.deepStrictEqual(a.h.recorded.map((r) => r.text).slice(-2).sort(), ['in room A', 'in room B']);
});

test('#5191: a room counts as checked from when the answer was asked for, not when it arrived', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-age', 'ra', 1);
  let release;
  h.gate = new Promise((r) => { release = r; });
  const asked = h.asked;
  post('first');
  await settle();
  t.mock.timers.tick(10 * 1000);   // a slow answer
  release();
  h.gate = null;
  await settle();
  t.mock.timers.tick(6 * 1000);    // 16 s after the ask, 6 s after the answer
  post('second');
  await settle();
  assert.strictEqual(h.asked - asked, 2, 'a 16 s old answer was taken as fresh');
  assert.deepStrictEqual(shown(h), ['first', 'second']);
});

test('#5191: an owner refusing an older epoch\'s post re-sends the current key at once, at most once per 15 s', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, seat, revoke, post } = await pinnedRoom('proj-5191-resend', 'rre', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-resend', federation.linkFor('proj-5191-resend'), null), true);
  t.mock.timers.tick(120 * 1000);   // past the grace: the remaining member missed the rotation
  await fedseats.ensureAll();        // a fresh check, so the posts below are not held
  await settle();
  const before = lines(seat).filter((f) => f.t === 'key-rotate').length;
  post('behind 1');
  post('behind 2');
  await settle();
  assert.strictEqual(lines(seat).filter((f) => f.t === 'key-rotate').length, before + 1, 'the key was not re-sent once');
  assert.deepStrictEqual(shown(h), []);
  t.mock.timers.tick(16 * 1000);
  post('behind 3');
  await settle();
  assert.strictEqual(lines(seat).filter((f) => f.t === 'key-rotate').length, before + 2, 'the re-send never came back after 15 s');
});

test('#5191: a clock stepped back does not switch the hold off', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-clock', 'rcl', 1);
  post('checked now');
  await settle();
  t.mock.timers.setTime(Date.parse('2026-10-03T19:00:00Z'));   // an hour back
  revoke(0);
  post('after the revoke');
  await settle();
  assert.deepStrictEqual(shown(h), ['checked now'], 'a check stamped in the future counted as fresh');
});

test('#5191: the held-cap note is said once a day, not once per check', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-capday', 'rcd', 1);
  for (let round = 0; round < 2; round++) {
    let release;
    h.gate = new Promise((r) => { release = r; });
    for (let i = 0; i <= fedseats.INBOUND_PER_WINDOW; i++) post('r' + round + 'p' + i);
    await settle();
    release();
    h.gate = null;
    await settle();
    t.mock.timers.tick(61 * 1000);   // past the minute and the check
  }
  assert.strictEqual(h.notes.filter((n) => /more messages than Kosmos keeps in a minute/.test(n.text)).length, 1);
});

test('#5191: a replayed held post takes no second place, and the exported onEvent cannot skip the hold', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, room } = await pinnedRoom('proj-5191-replay', 'rrp', 1);
  let release;
  h.gate = new Promise((r) => { release = r; });
  const line = JSON.stringify({ event: 'message', data: fedseal.seal(fedseal.roomState('proj-5191-replay').keys[0], 0, room, { from: 'Guest', kind: 'person', text: 'once' }) });
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 5; i++) fedseats.onEvent('proj-5191-replay', line, true);
  await settle();
  assert.deepStrictEqual(shown(h), [], 'a third argument skipped the hold');
  release();
  h.gate = null;
  await settle();
  assert.deepStrictEqual(shown(h), ['once']);
  assert.ok(!h.notes.some((n) => /more messages than Kosmos keeps in a minute/.test(n.text)), 'replays filled the held places');
});

test('#5191: a member pinned after the only one was revoked does not reopen the revoked key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const inv0 = newInvite('rnm-0');
  const inv1 = newInvite('rnm-1');
  const { h, seat } = await ownerRoom('proj-5191-newmember', 'ref-rnm', 'room-rnm', [inv0, inv1]);
  say(seat, { event: 'message', data: fedseal.helloFrame(inv0.s, inv0.code, fedseal.newKeyPair(), 'room-rnm') });
  await settle();
  const oldKey = fedseal.roomState('proj-5191-newmember').keys[0];
  h.edges = [{ id: 'edge-inv-rnm-0', project_ref: 'ref-rnm', status: 'revoked', invite_id: 'inv-rnm-0' }, { id: 'edge-inv-rnm-1', project_ref: 'ref-rnm', status: 'active', invite_id: 'inv-rnm-1' }];
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-newmember', federation.linkFor('proj-5191-newmember'), null), true);
  t.mock.timers.tick(5000);
  say(seat, { event: 'message', data: fedseal.helloFrame(inv1.s, inv1.code, fedseal.newKeyPair(), 'room-rnm') });
  await settle();
  assert.strictEqual(Object.keys(fedseal.roomState('proj-5191-newmember').peers).length, 1, 'fixture: the new member is pinned');
  t.mock.timers.tick(5000);
  say(seat, { event: 'message', data: fedseal.seal(oldKey, 0, 'room-rnm', { from: 'Revoked', kind: 'person', text: 'old key after a new member' }) });
  await settle();
  assert.deepStrictEqual(shown(h), [], 'a new member reopened the revoked member\'s key');
});

test('#5191: re-shaped copies and stale posts take no held place, so they cannot crowd out an honest post', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, room, post } = await pinnedRoom('proj-5191-pad', 'rpd', 1);
  const key = fedseal.roomState('proj-5191-pad').keys[0];
  let release;
  h.gate = new Promise((r) => { release = r; });
  const env = fedseal.seal(key, 0, room, { from: 'Guest', kind: 'person', text: 'once' });
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 5; i++) say(h.spawned[0], { event: 'message', data: Object.assign({ pad: i }, env) });
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 5; i++) post('stale ' + i, 0, Date.now() - 2 * 3600 * 1000);
  post('honest');
  await settle();
  release();
  h.gate = null;
  await settle();
  assert.deepStrictEqual(shown(h), ['once', 'honest']);
  assert.ok(!h.notes.some((n) => /more messages than Kosmos keeps in a minute/.test(n.text)), JSON.stringify(h.notes));
});

test('#5191: a replay of a post already shown is refused at once and asks Kosmos+ nothing', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, room } = await pinnedRoom('proj-5191-seen', 'rsn', 1);
  const env = fedseal.seal(fedseal.roomState('proj-5191-seen').keys[0], 0, room, { from: 'Guest', kind: 'person', text: 'shown once' });
  say(h.spawned[0], { event: 'message', data: env });
  await settle();
  t.mock.timers.tick(20 * 1000);
  const asked = h.asked;
  say(h.spawned[0], { event: 'message', data: env });
  await settle();
  assert.strictEqual(h.asked, asked, 'a replay of a shown post triggered an edges request');
  assert.deepStrictEqual(shown(h), ['shown once']);
});

test('#5191: a room that joined another room\'s answer asks again once that answer is 15 s old', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const a = await pinnedRoom('proj-5191-ja', 'rja', 1);
  const inv = newInvite('rjb-0');
  fedseal.stashInvite('ref-rjb', inv);
  federation.recordLink('proj-5191-jb', { role: 'owner', ref: 'ref-rjb' });
  a.h.edges = a.h.edges.concat([{ id: 'edge-' + inv.invite, project_ref: 'ref-rjb', status: 'active', invite_id: inv.invite }]);
  await fedseats.ensure('proj-5191-jb');
  const seatB = a.h.spawned[a.h.spawned.length - 1];
  say(seatB, { event: 'connected', room: 'room-rjb', expires_at: 9 });
  await settle();
  say(seatB, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), 'room-rjb') });
  await settle();
  const postB = (text) => say(seatB, { event: 'message', data: fedseal.seal(fedseal.roomState('proj-5191-jb').keys[0], 0, 'room-rjb', { from: 'Guest', kind: 'person', text }) });
  t.mock.timers.tick(20 * 1000);
  const asked = a.h.asked;
  a.post('A at 0');
  await settle();
  t.mock.timers.tick(14 * 1000);
  postB('B at 14');          // joins A's answer, asked at 0
  await settle();
  assert.strictEqual(a.h.asked - asked, 1);
  t.mock.timers.tick(2 * 1000);
  postB('B at 16');          // that answer is 16 s old: B must ask again, not wait for the pass
  await settle();
  assert.strictEqual(a.h.asked - asked, 2, 'B waited on its own ask time instead of the answer\'s');
  assert.deepStrictEqual(a.h.recorded.map((r) => r.text).slice(-3), ['A at 0', 'B at 14', 'B at 16']);
});

test('#5191: a check that cannot read the rooms record is not counted as a check', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-eio', 'reio', 1);
  t.mock.timers.tick(20 * 1000);
  revoke(0);
  let release;
  h.gate = new Promise((r) => { release = r; });
  post('held');
  await settle();
  // The record cannot be read while the answer comes back.
  const real = fedseal.roomState;
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  release();
  h.gate = null;
  await settle();
  broken.mock.restore();
  assert.strictEqual(fedseal.roomState, real);
  t.mock.timers.tick(2000);
  post('2 s later');
  await settle();
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), [], 'an unreadable record counted as a check and let the revoked key through');
  assert.strictEqual(fedseal.roomState('proj-5191-eio').epoch, 1);
});

test('#5191: a held post keeps the grace it arrived in, even when its check fails until the pass', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-graceheld', 'rgh', 2);
  revoke(0);
  await fedseats.ensureAll();   // the pass rotates at R
  await settle();
  assert.strictEqual(fedseal.roomState('proj-5191-graceheld').epoch, 1, 'fixture: rotated');
  t.mock.timers.tick(40 * 1000);
  h.edges = null;                // Kosmos+ cannot answer
  post('sealed before the remaining member caught up');   // old key, R+40: inside the 90 s grace
  await settle();
  assert.deepStrictEqual(shown(h), []);
  t.mock.timers.tick(60 * 1000); // the next pass, R+100, its check failing too
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), ['sealed before the remaining member caught up'], 'the hold ran out the post\'s grace');
});

test('#5191: a clock stepped back does not reopen the previous key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-backgrace', 'rbg', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-backgrace', federation.linkFor('proj-5191-backgrace'), null), true);
  t.mock.timers.setTime(Date.parse('2026-10-03T19:00:00Z'));   // an hour back
  await fedseats.ensureAll();
  await settle();
  post('old key, clock back');
  await settle();
  assert.deepStrictEqual(shown(h), []);
});

test('#5191: a pass that cannot read the rooms record does not count the room as checked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-eiopass', 'reip', 1);
  t.mock.timers.tick(20 * 1000);
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  await fedseats.ensureAll();
  await settle();
  broken.mock.restore();
  revoke(0);
  t.mock.timers.tick(2000);
  post('2 s after an unreadable pass');
  await settle();
  assert.deepStrictEqual(shown(h), [], 'an unreadable pass counted as a check');
});

test('#5191: while the owner\'s link cannot be read a post is held, not shown, and the first readable pass checks it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-nolink', 'rnl', 1);
  t.mock.timers.tick(20 * 1000);
  revoke(0);
  const asked = h.asked;
  const broken = t.mock.method(federation, 'linkFor', () => { throw new Error('EIO'); });
  post('from the revoked member while the link is unreadable');
  await settle();
  assert.deepStrictEqual(shown(h), [], 'an unreadable link record let a post through unchecked');
  assert.strictEqual(h.asked, asked, 'a check started without the link');
  broken.mock.restore();
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), [], 'the revoked member\'s held post was shown');
  assert.strictEqual(fedseal.roomState('proj-5191-nolink').epoch, 1);
  assert.ok(h.notes.some((n) => /earlier key arrived after that key was retired/.test(n.text)), JSON.stringify(h.notes));
});

test('#5191: a pass that cannot read the rooms record keeps held posts for the next pass instead of refusing them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, post } = await pinnedRoom('proj-5191-passeio', 'rpe', 1);
  t.mock.timers.tick(20 * 1000);
  h.edges = null;
  post('held through an unreadable pass');
  await settle();
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  await fedseats.ensureAll();
  await settle();
  broken.mock.restore();
  assert.deepStrictEqual(shown(h), []);
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), ['held through an unreadable pass']);
});

test('#5191: a remaining member\'s post held while its own check rotates the room is still shown', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-inflight', 'rif', 2);
  t.mock.timers.tick(20 * 1000);
  revoke(0);
  let release;
  h.gate = new Promise((r) => { release = r; });
  post('in flight from the member who stays');   // old key, held; its check finds the revoke
  await settle();
  t.mock.timers.tick(3000);
  release();
  h.gate = null;
  await settle();
  assert.strictEqual(fedseal.roomState('proj-5191-inflight').epoch, 1, 'fixture: the check rotated');
  assert.deepStrictEqual(shown(h), ['in flight from the member who stays']);
});

test('#5191: during an outage busy owner rooms still share one edges request per 15 s', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const a = await pinnedRoom('proj-5191-oa', 'roa', 1);
  const inv = newInvite('rob-0');
  fedseal.stashInvite('ref-rob', inv);
  federation.recordLink('proj-5191-ob', { role: 'owner', ref: 'ref-rob' });
  a.h.edges = a.h.edges.concat([{ id: 'edge-' + inv.invite, project_ref: 'ref-rob', status: 'active', invite_id: inv.invite }]);
  await fedseats.ensure('proj-5191-ob');
  const seatB = a.h.spawned[a.h.spawned.length - 1];
  say(seatB, { event: 'connected', room: 'room-rob', expires_at: 9 });
  await settle();
  say(seatB, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), 'room-rob') });
  await settle();
  t.mock.timers.tick(20 * 1000);
  a.h.edges = null;   // Kosmos+ answers {ok: false}
  const asked = a.h.asked;
  a.post('A during the outage');
  await settle();
  say(seatB, { event: 'message', data: fedseal.seal(fedseal.roomState('proj-5191-ob').keys[0], 0, 'room-rob', { from: 'Guest', kind: 'person', text: 'B during the outage' }) });
  await settle();
  assert.strictEqual(a.h.asked - asked, 1, 'a failed answer made every room ask on its own');
});

test('#5191: a forged post claiming the previous epoch inside its grace is not called a retired key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  const { h, seat, room, revoke } = await pinnedRoom('proj-5191-forged', 'rfg', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-forged', federation.linkFor('proj-5191-forged'), null), true);
  await fedseats.ensureAll();
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 0, room, { from: 'Forger', kind: 'person', text: 'x' }) });
  await settle();
  assert.ok(!h.notes.some((n) => /was retired/.test(n.text)), JSON.stringify(h.notes));
  assert.ok(h.notes.some((n) => /could not open/.test(n.text)));
});

test('#5191: a revoke found but not saved keeps posts held; the pass does not show them unchecked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T07:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-nosave', 'rns', 1);
  t.mock.timers.tick(20 * 1000);
  revoke(0);
  const broken = t.mock.method(fedseal, 'setRoomState', () => { throw new Error('ENOSPC'); });
  post('from the revoked member');
  await settle();
  await fedseats.ensureAll();   // the pass: the revoke is found again and still cannot be saved
  await settle();
  assert.deepStrictEqual(shown(h), [], 'a pass showed a held post while the revoke could not be saved');
  broken.mock.restore();
  await fedseats.ensureAll();   // saved now: rotated with nobody left, the old key closed
  await settle();
  assert.deepStrictEqual(shown(h), []);
  assert.strictEqual(fedseal.roomState('proj-5191-nosave').epoch, 1);
});

test('#5191: posts held across a long gap do not all open under the grace of the rotation that ends it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T07:10:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-gap', 'rgp', 2);
  t.mock.timers.tick(20 * 1000);
  const broken = t.mock.method(federation, 'linkFor', () => { throw new Error('EIO'); });
  post('held while the link record cannot be read');
  await settle();
  broken.mock.restore();
  t.mock.timers.tick(2 * 60 * 1000);
  revoke(0);
  await fedseats.ensureAll();   // the check rotates two minutes after the post arrived
  await settle();
  assert.deepStrictEqual(shown(h), [], 'a post held for two minutes opened under the new rotation\'s grace');
});

test('#5191: a rotation time ahead of the clock is closed, so the old key does not reopen later', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T07:20:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-fast', 'rft', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5191-fast', federation.linkFor('proj-5191-fast'), null), true);
  // The clock was an hour fast at the rotation and has since been corrected.
  fedseal.setRoomState('proj-5191-fast', Object.assign({}, fedseal.roomState('proj-5191-fast'), { rotatedAt: Date.now() + 60 * 60 * 1000 }));
  await fedseats.ensureAll();
  await settle();
  t.mock.timers.tick(60 * 60 * 1000 + 10 * 1000);
  await fedseats.ensureAll();   // a fresh check, so the post below is not held
  await settle();
  post('old key an hour later', 0);
  await settle();
  assert.deepStrictEqual(shown(h), [], 'the old key reopened when the clock caught up with a future rotation time');
});

test('#5191: an honest post held through a failed check is still shown when the next pass rotates', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T10:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5191-onefail', 'rof', 2);
  t.mock.timers.tick(20 * 1000);
  h.edges = null;                        // the post's own check fails
  post('from the member who stays');
  await settle();
  t.mock.timers.tick(60 * 1000);
  revoke(0);                              // the pass's check succeeds and rotates
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(shown(h), ['from the member who stays'], 'an honest post held through one failed check was refused');
});

test('#5191: the pass does not release a post that arrived after its edges answer was asked (a slow sealing step)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T20:00:00Z') });
  let edges = [];
  const calls = [];
  const recorded = [];
  const spawned = {};
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: (edge) => { const c = fakeChild(); (spawned[edge] = c); spawned.last = c; return c; },
    macRequest: () => { const snap = JSON.parse(JSON.stringify(edges)); let res; const p = new Promise((r) => { res = r; }); calls.push({ at: Date.now(), go: () => res({ ok: true, data: { as_owner: snap, as_member: [] } }) }); return p; },
    recordExternal: (pid, m) => recorded.push({ pid, ...m }), onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    projectCreatedAt: () => undefined, note: () => {},
  });
  // rooms R1 and R2, one pinned member each; R2 also has an unspent invite (for a hello that blocks its chain)
  const setup = [];
  for (const tag of ['a1', 'a2']) {
    const inv = newInvite(tag); const ref = 'ref-' + tag; const room = 'room-' + tag; const id = 'proj-' + tag;
    fedseal.stashInvite(ref, inv);
    federation.recordLink(id, { role: 'owner', ref });
    edges.push({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite });
    setup.push({ inv, ref, room, id });
  }
  const extra = newInvite('a2x'); fedseal.stashInvite('ref-a2', extra);
  for (const r of setup) {
    const p = fedseats.ensure(r.id); await settle(); calls.forEach((c) => c.go()); calls.length = 0; await p; await settle();
    r.seat = spawned.last; say(r.seat, { event: 'connected', room: r.room, expires_at: 9 }); await settle();
    say(r.seat, { event: 'message', data: fedseal.helloFrame(r.inv.s, r.inv.code, fedseal.newKeyPair(), r.room) });
    await settle(); calls.forEach((c) => c.go()); calls.length = 0; await settle();
    assert.strictEqual(Object.keys(fedseal.roomState(r.id).peers).length, 1);
  }
  const R2 = setup[1];
  // an outsider's hello on R2 blocks R2's seal chain (its edges request is slow)
  say(R2.seat, { event: 'message', data: fedseal.helloFrame(extra.s, extra.code, fedseal.newKeyPair(), R2.room) });
  await settle();
  const helloCall = calls.shift(); assert.ok(helloCall);
  // pass starts at P: R1's check asks the pass edges (pre-revoke) and it answers at once
  const pass = fedseats.ensureAll(); await settle();
  while (calls.length) { calls.shift().go(); await settle(); }
  // R2 revoked 5 s later; its only member posts 15 s after that (25 s+ after the pass answer was asked)
  t.mock.timers.tick(5000);
  edges = edges.map((e) => e.project_ref === 'ref-a2' ? Object.assign({}, e, { status: 'revoked' }) : e);
  t.mock.timers.tick(15000);
  say(R2.seat, { event: 'message', data: fedseal.seal(fedseal.roomState(R2.id).keys[0], 0, R2.room, { from: 'B', kind: 'person', text: 'after revoke' }) });
  await settle();
  const postCall = calls.shift(); // the post's own check (post-revoke snapshot), still out
  // the hello's request finally answers (19 s): R2's chain moves on to the pass step
  t.mock.timers.tick(1000);
  helloCall.go(); await settle(); await settle();
  await pass;
  assert.deepStrictEqual(recorded.map((r) => r.text), [], 'the pass released a post under an answer asked before it arrived');
  assert.ok(postCall, 'fixture: the post asked its own check');
  postCall.go(); await settle(); await settle();
  assert.strictEqual(fedseal.roomState(R2.id).epoch, 1, 'the post\'s own check did not rotate');
  assert.deepStrictEqual(recorded.map((r) => r.text), [], 'the revoked member\'s post was shown');
  harness();   // put the shared harness back for any later test
});

test('#5195: the owner\'s room says it is sealed once, when its first member joins; never before', async () => {
  const inv = newInvite('s5195');
  const { h, seat } = await ownerRoom('proj-seal-5195', 'ref-seal-5195', 'room-5195', [inv]);
  const sealedNotes = () => h.notes.filter((n) => n.projectId === 'proj-seal-5195' && n.text === 'This shared room is sealed: only the computers in it can read its messages.');
  assert.strictEqual(sealedNotes().length, 0, 'the room said sealed before any member had the key');
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-5195') });
  await settle();
  assert.strictEqual(lines(seat).pop().t, 'key-share');
  assert.strictEqual(sealedNotes().length, 1, 'the owner was not told its room is sealed: ' + JSON.stringify(h.notes));
  // The member says hello again (a lost share): answered, and the line is not said twice.
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-5195') });
  await settle();
  assert.strictEqual(sealedNotes().length, 1, 'the sealed line was said again on a repeat hello');
});

test('#5194: after its only member is revoked, an owner\'s post says nobody else is in the project now, not that nobody has joined', async () => {
  federation.recordLink('proj-rev-5194', { role: 'owner', ref: 'ref-rev-5194' });
  // The room as a revoke leaves it: the key rotated and kept, the revoked member gone from the peers.
  fedseal.setRoomState('proj-rev-5194', { role: 'owner', peers: {}, epoch: 1, keys: { 0: fedseal.randomSecret(), 1: fedseal.randomSecret() } });
  const h = harness({ edges: [{ id: 'edge-rev-5194', project_ref: 'ref-rev-5194', status: 'revoked' }] });
  assert.strictEqual(await fedseats.ensure('proj-rev-5194'), 'waiting');
  assert.strictEqual(fedseats.post('proj-rev-5194', { from: 'Josh', kind: 'person', text: 'still there?' }), false);
  const said = h.notes.map((n) => n.text);
  assert.ok(said.includes('That message stayed on this computer: nobody else is in this shared project now.'), JSON.stringify(said));
  assert.ok(!said.some((t) => /nobody outside has joined/.test(t)), 'it said nobody has joined after someone had: ' + JSON.stringify(said));
});

test('#5197: a remaining member opens a revoked member\'s old key for 90 s after the rotation, not 10 minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T21:00:00Z') });
  const s = fedseal.randomSecret();
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-m', { role: 'member', edge_id: 'edge-5197' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5197-m', { role: 'member', s, code: 'code-5197', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5197-m');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197', expires_at: 9 });
  await settle();
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, k1, 1, 'room-5197', Date.now()) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-5197-m').epoch, 1, 'fixture: rotated');
  t.mock.timers.tick(89 * 1000);
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-5197', { from: 'In flight', kind: 'person', text: 'at 89 s' }) });
  await settle();
  t.mock.timers.tick(2 * 1000);    // 91 s after the rotation: the revoked member is still posting
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-5197', { from: 'Revoked', kind: 'person', text: 'at 91 s' }) });
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['at 89 s'], 'a member opened the old key past 90 s');
  assert.ok(h.notes.some((n) => /earlier key arrived after that key was retired/.test(n.text)), 'refused for some other reason: ' + JSON.stringify(h.notes));
  assert.ok(h.notes.some((n) => /clock may be off/.test(n.text)), 'a member\'s note does not name its clock: ' + JSON.stringify(h.notes));
});

test('#5197: a member that joined after a rotation is not told a key was retired for an epoch it never held', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T21:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-late', { role: 'member', edge_id: 'edge-5197-late' });
  const k2 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5197-late', { role: 'member', s: fedseal.randomSecret(), code: 'code-late', peer: owner.pub, epoch: 2, keys: { 2: k2 } });
  const h = harness();
  await fedseats.ensure('proj-5197-late');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-late', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5197-late', { from: 'Lagging', kind: 'person', text: 'epoch 1' }) });
  await settle();
  assert.ok(!h.notes.some((n) => /was retired/.test(n.text)), JSON.stringify(h.notes));
  assert.ok(h.notes.some((n) => /could not open/.test(n.text)));
});

test('#5197: a member\'s grace runs from the owner\'s rotation time, clamped to its own clock', async (t) => {
  for (const [label, skew, at, shows] of [
    ['member clock 2 min ahead of the owner: fails closed', -120 * 1000, 1000, false],
    ['member clock 2 min behind the owner: runs from receipt', 120 * 1000, 60 * 1000, true],
  ]) {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T21:00:00Z') });
    const id = 'proj-5197-skew-' + (shows ? 'behind' : 'ahead');
    const owner = fedseal.newKeyPair();
    federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
    const k0 = fedseal.randomSecret();
    fedseal.setRoomState(id, { role: 'member', s: fedseal.randomSecret(), code: 'code-' + id, peer: owner.pub, epoch: 0, keys: { 0: k0 } });
    const h = harness();
    await fedseats.ensure(id);
    const seat = h.spawned[0];
    say(seat, { event: 'connected', room: 'room-' + id, expires_at: 9 });
    await settle();
    // The owner stamps the rotation on ITS clock: skew from this member's.
    say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-' + id, Date.now() + skew) });
    await settle();
    assert.strictEqual(fedseal.roomState(id).epoch, 1, 'fixture: rotated');
    t.mock.timers.tick(at);
    say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-' + id, { from: 'In flight', kind: 'person', text: label }) });
    await settle();
    assert.deepStrictEqual(h.recorded.map((r) => r.text), shows ? [label] : [], label);
    if (!shows) assert.ok(h.notes.some((n) => /was retired/.test(n.text)), 'refused for another reason: ' + JSON.stringify(h.notes));
    if (shows) {   // the slow clock's grace still ends 90 s after receipt
      t.mock.timers.tick(31 * 1000);
      say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-' + id, { from: 'Late', kind: 'person', text: '91 s after receipt' }) });
      await settle();
      assert.deepStrictEqual(h.recorded.map((r) => r.text), [label], 'a slow clock kept the old key open past 90 s from receipt');
    }
  }
});

test('#5197: a member opens only the epoch just before its current one (unchanged by #5197, pinned with the shorter grace)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T21:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-two', { role: 'member', edge_id: 'edge-5197-two' });
  const k = [fedseal.randomSecret(), fedseal.randomSecret(), fedseal.randomSecret()];
  fedseal.setRoomState('proj-5197-two', { role: 'member', s: fedseal.randomSecret(), code: 'code-two', peer: owner.pub, epoch: 0, keys: { 0: k[0] } });
  const h = harness();
  await fedseats.ensure('proj-5197-two');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-two', expires_at: 9 });
  await settle();
  const me = fedseal.sealingKey().pub;
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, me, k[1], 1, 'room-5197-two', Date.now()) });
  await settle();
  t.mock.timers.tick(30 * 1000);
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, me, k[2], 2, 'room-5197-two', Date.now()) });
  await settle();
  t.mock.timers.tick(1000);
  const post = (epoch, text) => say(seat, { event: 'message', data: fedseal.seal(k[epoch], epoch, 'room-5197-two', { from: 'X', kind: 'person', text }) });
  post(0, 'epoch 0, two rotations back');
  post(1, 'epoch 1, inside its grace');
  post(2, 'epoch 2, current');
  await settle();
  assert.deepStrictEqual(h.recorded.map((r) => r.text), ['epoch 1, inside its grace', 'epoch 2, current']);
});

test('#5197: a member that skipped an epoch opens neither older one, and is told only about the one it held', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T21:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-skip', { role: 'member', edge_id: 'edge-5197-skip' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5197-skip', { role: 'member', s: fedseal.randomSecret(), code: 'code-skip', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5197-skip');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-skip', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 2, 'room-5197-skip', Date.now()) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-5197-skip').epoch, 2, 'fixture: jumped to epoch 2');
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5197-skip', { from: 'X', kind: 'person', text: 'epoch 1' }) });
  await settle();
  assert.ok(h.notes.some((n) => /could not open/.test(n.text)) && !h.notes.some((n) => /was retired/.test(n.text)), JSON.stringify(h.notes));
  say(seat, { event: 'message', data: fedseal.seal(k0, 0, 'room-5197-skip', { from: 'X', kind: 'person', text: 'epoch 0' }) });
  await settle();
  assert.deepStrictEqual(h.recorded, []);
  assert.ok(h.notes.some((n) => /was retired/.test(n.text)), JSON.stringify(h.notes));
});

test('#5197: the retired note names this computer\'s clock only on a member\'s board', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const { h, revoke, post } = await pinnedRoom('proj-5197-ownernote', 'ron', 2);
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked('proj-5197-ownernote', federation.linkFor('proj-5197-ownernote'), null), true);
  t.mock.timers.tick(120 * 1000);
  await fedseats.ensureAll();
  await settle();
  post('old key, 2 minutes after the rotation');
  await settle();
  const note = h.notes.find((n) => /was retired/.test(n.text));
  assert.ok(note, JSON.stringify(h.notes));
  assert.ok(!/clock/.test(note.text), 'the owner was told to suspect its own clock: ' + note.text);
});

test('#5197: a member still behind after its hold is told a post may not be shown', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-behind', { role: 'member', edge_id: 'edge-5197-behind' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5197-behind', { role: 'member', s: fedseal.randomSecret(), code: 'code-behind', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5197-behind');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-behind', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5197-behind', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  assert.strictEqual(fedseats.post('proj-5197-behind', { from: 'B', kind: 'person', text: 'held' }), false);
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  assert.strictEqual(fedseats.post('proj-5197-behind', { from: 'B', kind: 'person', text: 'after the hold' }), true);
  assert.ok(h.notes.some((n) => /may be behind on this shared room.s key, so a message sent now may not be shown/.test(n.text)), JSON.stringify(h.notes));
});

test('#5197: a forged higher epoch holds a member for at most the 3 minute hold, even after a real rotation', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-forged', { role: 'member', edge_id: 'edge-5197-forged' });
  fedseal.setRoomState('proj-5197-forged', { role: 'member', s: fedseal.randomSecret(), code: 'code-forged', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5197-forged');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-forged', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 999, 'room-5197-forged', { from: 'Forger', kind: 'person', text: 'x' }) });
  await settle();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-5197-forged', Date.now()) });
  await settle();
  // A rotation short of the claimed epoch cannot tell a forgery from a real lag: it keeps
  // holding, and the hold's own bound is what limits a forger.
  assert.strictEqual(fedseats.post('proj-5197-forged', { from: 'B', kind: 'person', text: 'caught up' }), false);
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  assert.strictEqual(fedseats.post('proj-5197-forged', { from: 'B', kind: 'person', text: 'later' }), true, 'a forged epoch held a member past 3 minutes');
});

test('#5197: a rotation that does not reach the epoch that armed the hold does not end it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-partial', { role: 'member', edge_id: 'edge-5197-partial' });
  fedseal.setRoomState('proj-5197-partial', { role: 'member', s: fedseal.randomSecret(), code: 'code-partial', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5197-partial');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-partial', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 2, 'room-5197-partial', { from: 'A', kind: 'person', text: 'epoch 2' }) });
  await settle();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-5197-partial', Date.now()) });
  await settle();
  assert.strictEqual(fedseal.roomState('proj-5197-partial').epoch, 1, 'fixture: moved to epoch 1');
  assert.strictEqual(fedseats.post('proj-5197-partial', { from: 'B', kind: 'person', text: 'still behind epoch 2' }), false, 'a rotation short of epoch 2 ended the hold');
});

test('#5197: a forged epoch that armed a hold does not use up the warning for a real lag later', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-twice', { role: 'member', edge_id: 'edge-5197-twice' });
  fedseal.setRoomState('proj-5197-twice', { role: 'member', s: fedseal.randomSecret(), code: 'code-twice', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5197-twice');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-twice', expires_at: 9 });
  await settle();
  const warned = () => h.notes.filter((n) => /may be behind on this shared room/.test(n.text)).length;
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 999, 'room-5197-twice', { from: 'Forger', kind: 'person', text: 'x' }) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  fedseats.post('proj-5197-twice', { from: 'B', kind: 'person', text: 'after a forged hold' });
  assert.strictEqual(warned(), 1);
  // A real rotation to 1, then a real one to 2 this member misses.
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-5197-twice', Date.now()) });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 2, 'room-5197-twice', { from: 'A', kind: 'person', text: 'epoch 2' }) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  fedseats.post('proj-5197-twice', { from: 'B', kind: 'person', text: 'after a real hold' });
  assert.strictEqual(warned(), 2, 'the forged hold used up the warning for the real one');
});

test('#5197: a member that rotated since a forged epoch armed its hold is not warned it may be behind', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T22:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5197-stale', { role: 'member', edge_id: 'edge-5197-stale' });
  fedseal.setRoomState('proj-5197-stale', { role: 'member', s: fedseal.randomSecret(), code: 'code-stale', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5197-stale');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5197-stale', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 999, 'room-5197-stale', { from: 'Forger', kind: 'person', text: 'x' }) });
  await settle();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-5197-stale', Date.now()) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  assert.strictEqual(fedseats.post('proj-5197-stale', { from: 'B', kind: 'person', text: 'current' }), true);
  assert.ok(!h.notes.some((n) => /may be behind on this shared room/.test(n.text)), JSON.stringify(h.notes));
});

// ---- #5192: posts held for the room key are sent when it arrives ----

test('#5192: a member\'s post held before the owner shares the key is sent, sealed, when it arrives', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-m', { role: 'member', edge_id: 'edge-5192-m' });
  fedseal.setRoomState('proj-5192-m', { role: 'member', s: sk, code: 'code-5192', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-m');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-m', expires_at: 9 });
  await settle();
  assert.strictEqual(fedseats.post('proj-5192-m', { from: 'Ana', kind: 'person', text: 'first' }), false);
  assert.strictEqual(fedseats.post('proj-5192-m', { from: 'Ana', kind: 'person', text: 'second' }), false);
  assert.ok(h.notes.some((n) => /is held on this computer: .*has not shared its key yet\. It is sent when the key arrives/.test(n.text)), JSON.stringify(h.notes));
  const before = lines(seat).length;
  const owner = fedseal.newKeyPair();
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192', owner, fedseal.sealingKey().pub, roomKey, 0, 'room-5192-m') });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-m', f));
  assert.deepStrictEqual(out.map((o) => o && o.m.text), ['first', 'second'], 'the held posts were not sent, sealed, in order');
  assert.ok(h.notes.some((n) => /2 messages held on this computer were sent/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: an owner\'s post held before any member\'s key is sent once the first member is pinned', async () => {
  const inv = newInvite('5192o');
  const { h, seat } = await ownerRoom('proj-5192-o', 'ref-5192-o', 'room-5192-o', [inv]);
  assert.strictEqual(fedseats.post('proj-5192-o', { from: 'Josh', kind: 'person', text: 'before anyone' }), false);
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-5192-o') });
  await settle();
  const frames = lines(seat);
  const shareAt = frames.findIndex((f) => f.t === 'key-share');
  assert.ok(shareAt >= 0, 'fixture: no share');
  const got = fedseal.openShare(inv.s, inv.code, member, frames[shareAt], 'room-5192-o');
  const after = frames.slice(shareAt + 1).map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-o', f)).filter(Boolean);
  assert.deepStrictEqual(after.map((o) => o.m.text), ['before anyone'], 'the held post did not follow the key share');
  void h;
});

test('#5192: posts held while a member is behind go out, in order, when the new key arrives, and a later post cannot overtake them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-b', { role: 'member', edge_id: 'edge-5192-b' });
  fedseal.setRoomState('proj-5192-b', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192b', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5192-b');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-b', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-b', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  fedseats.post('proj-5192-b', { from: 'B', kind: 'person', text: 'held 1' });
  fedseats.post('proj-5192-b', { from: 'B', kind: 'person', text: 'held 2' });
  const before = lines(seat).length;
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, k1, 1, 'room-5192-b', Date.now()) });
  await settle();
  assert.strictEqual(lines(seat).length - before, 2, 'the held posts did not go out when the new key arrived');
  assert.strictEqual(fedseats.post('proj-5192-b', { from: 'B', kind: 'person', text: 'after' }), true);
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 1: k1 }, 'room-5192-b', f));
  assert.deepStrictEqual(out.map((o) => o && o.m.text), ['held 1', 'held 2', 'after']);
  void h;
});

test('#5192: a clock set back just under the 5 minute skew keeps held posts; just over it drops them, and the note names the clock', async (t) => {
  for (const [back, sent] of [[4 * 60 * 1000 + 59 * 1000, true], [5 * 60 * 1000 + 1000, false]]) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:00:00Z') });
    const id = 'proj-5192-step-' + back;
    const sk = fedseal.randomSecret();
    federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
    fedseal.setRoomState(id, { role: 'member', s: sk, code: 'code-' + id, peer: null, epoch: null, keys: {} });
    const h = harness();
    await fedseats.ensure(id);
    const seat = h.spawned[0];
    say(seat, { event: 'connected', room: 'room-' + id, expires_at: 9 });
    await settle();
    fedseats.post(id, { from: 'Ana', kind: 'person', text: 'held across a step back' });
    t.mock.timers.setTime(Date.now() - back);
    await fedseats.ensureAll();   // the pass ages held posts: a step back inside the skew drops nothing
    await settle();
    assert.strictEqual(h.notes.some((n) => /not sent: held for more than an hour, or this computer's clock was set back/.test(n.text)), !sent, 'the pass after a step back of ' + back + ' ms: ' + JSON.stringify(h.notes));
    const before = lines(seat).length;
    const owner = fedseal.newKeyPair();
    const roomKey = fedseal.randomSecret();
    say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-' + id, owner, fedseal.sealingKey().pub, roomKey, 0, 'room-' + id) });
    await settle();
    const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-' + id, f)).filter(Boolean);
    assert.strictEqual(out.some((o) => o.m.text === 'held across a step back'), sent, 'clock stepped back ' + back + ' ms');
    t.mock.timers.reset();
  }
});

test('#5192: a post held for more than an hour is not sent, and the room says so; the hold is capped', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:00:00Z') });
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-old', { role: 'member', edge_id: 'edge-5192-old' });
  fedseal.setRoomState('proj-5192-old', { role: 'member', s: sk, code: 'code-5192old', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-old');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-old', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-old', { from: 'Ana', kind: 'person', text: 'old' });
  t.mock.timers.tick(61 * 60 * 1000);
  for (let i = 0; i < 60; i++) fedseats.post('proj-5192-old', { from: 'Ana', kind: 'person', text: 'p' + i });
  assert.ok(h.notes.some((n) => /as many messages as Kosmos sends at once are already waiting/.test(n.text)), 'the hold was not capped');
  const before = lines(seat).length;
  const owner = fedseal.newKeyPair();
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192old', owner, fedseal.sealingKey().pub, roomKey, 0, 'room-5192-old') });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-old', f));
  assert.strictEqual(fedseats.HELD_POSTS_MAX, fedseats.INBOUND_PER_WINDOW / 2, 'the held cap is no longer half the receiver minute budget');
  assert.strictEqual(out.length, fedseats.HELD_POSTS_MAX, 'a post held past the hour still took a place');
  assert.ok(!out.some((o) => o.m.text === 'old'), 'a post held for more than an hour was sent');
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: when a behind hold runs out with no new key, the post held during it is dropped, not sent under the old key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-exp', { role: 'member', edge_id: 'edge-5192-exp' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-exp', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192exp', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-exp');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-exp', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-exp', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  fedseats.post('proj-5192-exp', { from: 'B', kind: 'person', text: 'held' });
  const before = lines(seat).length;
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  assert.strictEqual(fedseats.post('proj-5192-exp', { from: 'B', kind: 'person', text: 'after the hold' }), true);
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: k0 }, 'room-5192-exp', f));
  assert.deepStrictEqual(out.map((o) => o && o.m.text), ['after the hold'], 'a post held during the hold went under the old key');
  assert.ok(h.notes.some((n) => /not sent: this computer could not confirm it had the newest key in time/.test(n.text)), JSON.stringify(h.notes));
  void h;
});

test('#5192: a post written during a behind hold but held for an unreadable record is still dropped when the hold runs out', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-exp2', { role: 'member', edge_id: 'edge-5192-exp2' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-exp2', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192exp2', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-exp2');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-exp2', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-exp2', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  fedseats.post('proj-5192-exp2', { from: 'B', kind: 'person', text: 'held while unreadable' });
  broken.mock.restore();
  assert.ok(h.notes.some((n) => /cannot read its sealed-rooms record/.test(n.text)), 'fixture: the post was held for the record, not the hold: ' + JSON.stringify(h.notes));
  const before = lines(seat).length;
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  assert.strictEqual(fedseats.post('proj-5192-exp2', { from: 'B', kind: 'person', text: 'after the hold' }), true);
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: k0 }, 'room-5192-exp2', f));
  assert.deepStrictEqual(out.map((o) => o && o.m.text), ['after the hold'], 'a post written during the hold went under the old key');
  assert.ok(h.notes.some((n) => /not sent: this computer could not confirm it had the newest key in time/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a held post refused for good does not strand the ones behind it', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-long', { role: 'member', edge_id: 'edge-5192-long' });
  fedseal.setRoomState('proj-5192-long', { role: 'member', s: sk, code: 'code-5192long', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-long');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-long', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-long', { from: 'Ana', kind: 'person', text: 'x'.repeat(20 * 1024) });
  fedseats.post('proj-5192-long', { from: 'Ana', kind: 'person', text: 'B' });
  fedseats.post('proj-5192-long', { from: 'Ana', kind: 'person', text: 'C' });
  const before = lines(seat).length;
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192long', fedseal.newKeyPair(), fedseal.sealingKey().pub, roomKey, 0, 'room-5192-long') });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-long', f));
  assert.deepStrictEqual(out.map((o) => o && o.m.text), ['B', 'C']);
  assert.ok(h.notes.some((n) => /too long to send/.test(n.text)));
  const toolong = h.notes.findIndex((n) => /too long to send/.test(n.text));
  const firstHeld = h.notes.findIndex((n) => /is held on this computer/.test(n.text));
  assert.ok(toolong < firstHeld, 'a post that could never go was told it would be sent: ' + JSON.stringify(h.notes));
});

test('#5192: a held post that had a file says the file stayed when it is sent', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-file', { role: 'member', edge_id: 'edge-5192-file' });
  fedseal.setRoomState('proj-5192-file', { role: 'member', s: sk, code: 'code-5192file', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-file');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-file', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-file', { from: 'Ana', kind: 'person', text: 'see the attached plan', files: true });
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192file', fedseal.newKeyPair(), fedseal.sealingKey().pub, fedseal.randomSecret(), 0, 'room-5192-file') });
  await settle();
  assert.ok(h.notes.some((n) => /held on this computer was sent\. Its attached file stayed on this computer/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a post held for a missing room id goes out when the seat connects with one; the 60 s pass flushes too', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-03T23:30:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-room', { role: 'member', edge_id: 'edge-5192-room' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-room', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192room', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-room');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room id
  await settle();
  assert.strictEqual(fedseats.post('proj-5192-room', { from: 'Ana', kind: 'person', text: 'no room yet' }), false);
  const before = lines(seat).length;
  say(seat, { event: 'connected', room: 'room-5192-room', expires_at: 10 });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: k0 }, 'room-5192-room', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['no room yet']);
  // The pass: a post held DURING a behind hold that ran out with no new key is dropped, not sent.
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-room', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  fedseats.post('proj-5192-room', { from: 'Ana', kind: 'person', text: 'held while behind' });
  const mid = lines(seat).length;
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  await fedseats.ensureAll();
  await settle();
  const out2 = lines(seat).slice(mid).map((f) => fedseal.open({ 0: k0 }, 'room-5192-room', f)).filter(Boolean);
  // The pass reached it, and it was not sent under the old key a removed member may hold.
  assert.deepStrictEqual(out2, [], 'a post held while behind went out under the old key');
  assert.ok(h.notes.some((n) => /1 held message was not sent: this computer could not confirm it had the newest key in time/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: an owner seat replaced while a hello was being checked does not flush its held posts through the new seat', async () => {
  const inv = newInvite('5192r');
  const { h, seat } = await ownerRoom('proj-5192-repl', 'ref-5192-repl', 'room-5192-repl', [inv]);
  fedseats.post('proj-5192-repl', { from: 'Josh', kind: 'person', text: 'held by the old seat' });
  let release;
  h.gate = new Promise((r) => { release = r; });
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), 'room-5192-repl') });
  await settle();
  // The project is stopped and seated again while the hello waits on Kosmos+ (its request
  // already holds the gate; the new seat's own request must not).
  h.gate = null;
  fedseats.stop('proj-5192-repl');
  await fedseats.ensure('proj-5192-repl');
  const fresh = h.spawned[h.spawned.length - 1];
  assert.notStrictEqual(fresh, seat, 'fixture: a new seat');
  const notes = h.notes.length;
  release();
  await settle();
  assert.strictEqual(fresh.written.length, 0, 'the old seat\'s held post went out through the new seat');
  assert.ok(!h.notes.slice(notes).some((n) => /stayed on this computer/.test(n.text)), 'the old seat\'s held post was flushed into the new one: ' + JSON.stringify(h.notes.slice(notes)));
});

test('#5192: re-holding a post on each pass keeps its age, so the hour still runs out', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T00:00:00Z') });
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-age', { role: 'member', edge_id: 'edge-5192-age' });
  fedseal.setRoomState('proj-5192-age', { role: 'member', s: sk, code: 'code-5192age', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-age');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-age', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-age', { from: 'Ana', kind: 'person', text: 'old' });
  for (let i = 0; i < 61; i++) { t.mock.timers.tick(60 * 1000); await fedseats.ensureAll(); await settle(); }
  const before = lines(seat).length;
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192age', fedseal.newKeyPair(), fedseal.sealingKey().pub, fedseal.randomSecret(), 0, 'room-5192-age') });
  await settle();
  assert.strictEqual(lines(seat).length - before, 0, 'a post held for 61 minutes went out: the passes reset its age');
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a key that arrives while the seat is not connected keeps the posts held until it is', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-down', { role: 'member', edge_id: 'edge-5192-down' });
  fedseal.setRoomState('proj-5192-down', { role: 'member', s: sk, code: 'code-5192down', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-down');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-down', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-down', { from: 'Ana', kind: 'person', text: 'waits' });
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'disconnected' });
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192down', fedseal.newKeyPair(), fedseal.sealingKey().pub, roomKey, 0, 'room-5192-down') });
  await settle();
  assert.ok(!h.notes.some((n) => /stayed on this computer: the connection/.test(n.text)), 'a held post was dropped while the seat was down: ' + JSON.stringify(h.notes));
  const before = lines(seat).length;
  say(seat, { event: 'connected', room: 'room-5192-down', expires_at: 10 });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-down', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['waits']);
});

test('#5192: a held post the write loses stays held for the next flush', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-epipe', { role: 'member', edge_id: 'edge-5192-epipe' });
  fedseal.setRoomState('proj-5192-epipe', { role: 'member', s: sk, code: 'code-5192epipe', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-epipe');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-epipe', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-epipe', { from: 'Ana', kind: 'person', text: 'survives' });
  const realWrite = seat.stdin.write.bind(seat.stdin);
  let fail = true;
  seat.stdin.write = (chunk, ...rest) => {
    if (fail && /"ct"/.test(String(chunk))) { fail = false; throw new Error('EPIPE'); }
    return realWrite(chunk, ...rest);
  };
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192epipe', fedseal.newKeyPair(), fedseal.sealingKey().pub, roomKey, 0, 'room-5192-epipe') });
  await settle();
  const before = lines(seat).length;
  await fedseats.ensureAll();
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-epipe', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['survives'], 'the post the write lost was not held again');
  void h;
});

test('#5192: what is held fits the receiving board\'s minute: held bytes are capped', async () => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-bytes', { role: 'member', edge_id: 'edge-5192-bytes' });
  fedseal.setRoomState('proj-5192-bytes', { role: 'member', s: sk, code: 'code-5192bytes', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-bytes');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-bytes', expires_at: 9 });
  await settle();
  for (let i = 0; i < 45; i++) fedseats.post('proj-5192-bytes', { from: 'Ana', kind: 'person', text: String(i).padEnd(1500, '.') });
  assert.ok(h.notes.some((n) => /as many messages as Kosmos sends at once/.test(n.text)), 'held bytes were not capped');
  const before = lines(seat).length;
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192bytes', fedseal.newKeyPair(), fedseal.sealingKey().pub, roomKey, 0, 'room-5192-bytes') });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-bytes', f)).filter(Boolean);
  const bytes = out.reduce((n, o) => n + Buffer.byteLength(o.m.text) + Buffer.byteLength(o.m.from), 0);
  assert.ok(bytes <= fedseats.INBOUND_BYTES_PER_WINDOW, 'one flush sent ' + bytes + ' bytes, more than a receiving board keeps in a minute');
  assert.ok(out.length >= 30, 'fixture: most were held');
});

test('#5192: a flush that meets an unreadable rooms record keeps the posts held for the next one', async (t) => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-eio', { role: 'member', edge_id: 'edge-5192-eio' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-eio', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192eio', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-eio');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room id yet: the post is held
  await settle();
  fedseats.post('proj-5192-eio', { from: 'Ana', kind: 'person', text: 'kept' });
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  say(seat, { event: 'connected', room: 'room-5192-eio', expires_at: 10 });
  await settle();
  broken.mock.restore();
  assert.ok(!h.notes.some((n) => /stayed on this computer/.test(n.text)), 'a held post was dropped on an unreadable record: ' + JSON.stringify(h.notes));
  const before = lines(seat).length;
  await fedseats.ensureAll();
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: k0 }, 'room-5192-eio', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['kept']);
});

test('#5192: an owner\'s held post says it goes to the first computer that joins', async () => {
  const inv = newInvite('5192n');
  const { h } = await ownerRoom('proj-5192-note', 'ref-5192-note', 'room-5192-note', [inv]);
  fedseats.post('proj-5192-note', { from: 'Josh', kind: 'person', text: 'before anyone' });
  assert.ok(h.notes.some((n) => /sent to the first computer that joins with its key from an invite already made, if one joins within the hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: posts that age out with no key are reported at the next pass, not only when a key arrives', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T01:00:00Z') });
  federation.recordLink('proj-5192-quiet', { role: 'member', edge_id: 'edge-5192-quiet' });
  fedseal.setRoomState('proj-5192-quiet', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192quiet', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-quiet');
  say(h.spawned[0], { event: 'connected', room: 'room-5192-quiet', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-quiet', { from: 'Ana', kind: 'person', text: 'never keyed' });
  t.mock.timers.tick(61 * 60 * 1000);
  await fedseats.ensureAll();
  await settle();
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a new post waits behind held posts a flush could not finish, so the order holds', async () => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-order', { role: 'member', edge_id: 'edge-5192-order' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-order', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192order', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-order');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room id: posts are held
  await settle();
  for (const t of ['1', '2', '3']) fedseats.post('proj-5192-order', { from: 'Ana', kind: 'person', text: t });
  const realWrite = seat.stdin.write.bind(seat.stdin);
  let sealedWrites = 0;
  seat.stdin.write = (chunk, ...rest) => {
    if (/"ct"/.test(String(chunk))) { sealedWrites += 1; if (sealedWrites === 2 || sealedWrites === 3) throw new Error('EPIPE'); }
    return realWrite(chunk, ...rest);
  };
  say(seat, { event: 'connected', room: 'room-5192-order', expires_at: 10 });   // flush: 1 goes, 2 fails
  await settle();
  fedseats.post('proj-5192-order', { from: 'Ana', kind: 'person', text: 'new' });   // flush: 2 fails again
  await fedseats.ensureAll();   // everything goes now
  await settle();
  const out = lines(seat).map((f) => fedseal.open({ 0: k0 }, 'room-5192-order', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['1', '2', '3', 'new'], 'a new post overtook held ones');
  void h;
});

test('#5192: a post that meets an unreadable rooms record is held, not dropped, and goes once it reads', async (t) => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-liveeio', { role: 'member', edge_id: 'edge-5192-liveeio' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-liveeio', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192le', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-liveeio');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-liveeio', expires_at: 9 });
  await settle();
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  assert.strictEqual(fedseats.post('proj-5192-liveeio', { from: 'Ana', kind: 'person', text: 'kept' }), false);
  broken.mock.restore();
  assert.ok(h.notes.some((n) => /is held on this computer: it cannot read its sealed-rooms record/.test(n.text)), JSON.stringify(h.notes));
  const before = lines(seat).length;
  await fedseats.ensureAll();
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ 0: k0 }, 'room-5192-liveeio', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['kept']);
});

test('#5192: an owner\'s held post is not sent to someone invited after it, when the first edge ends and the seat moves on', async (t) => {
  const a = newInvite('5192ea');
  const b = newInvite('5192eb');
  fedseal.stashInvite('ref-5192-edge', a);
  federation.recordLink('proj-5192-edge', { role: 'owner', ref: 'ref-5192-edge' });
  const h = harness({ edges: [{ id: 'edge-inv-5192ea', project_ref: 'ref-5192-edge', status: 'active', invite_id: 'inv-5192ea' }] });
  await fedseats.ensure('proj-5192-edge');
  const seatA = h.spawned[0];
  assert.strictEqual(seatA.edge, 'edge-inv-5192ea', 'fixture: seated on A');
  say(seatA, { event: 'connected', room: 'room-5192-edge', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-edge', { from: 'Josh', kind: 'person', text: 'not for B' });   // held: no key yet
  fedseal.stashInvite('ref-5192-edge', b);   // B is invited after the post
  // A's edge ends for good; the seat waits, then sits on B's edge.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  h.edges = [{ id: 'edge-inv-5192ea', project_ref: 'ref-5192-edge', status: 'revoked', invite_id: 'inv-5192ea' }, { id: 'edge-inv-5192eb', project_ref: 'ref-5192-edge', status: 'active', invite_id: 'inv-5192eb' }];
  seatA.emit('exit', 3);
  await settle();
  await fedseats.ensure('proj-5192-edge');
  const seatB = h.spawned[h.spawned.length - 1];
  assert.strictEqual(seatB.edge, 'edge-inv-5192eb', 'fixture: seated on B');
  say(seatB, { event: 'connected', room: 'room-5192-edge', expires_at: 10 });
  await settle();
  const member = fedseal.newKeyPair();
  say(seatB, { event: 'message', data: fedseal.helloFrame(b.s, b.code, member, 'room-5192-edge') });
  await settle();
  const frames = lines(seatB);
  const share = frames.find((f) => f.t === 'key-share');
  assert.ok(share, 'fixture: B was pinned');
  const got = fedseal.openShare(b.s, b.code, member, share, 'room-5192-edge');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-edge', f)).filter(Boolean);
  assert.deepStrictEqual(posts, [], 'a post held while sharing with A reached B');
  assert.ok(h.notes.some((n) => /came from an invite made after it was written/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a new post that waits behind held ones does not use up the may-be-behind note', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T02:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-bnote', { role: 'member', edge_id: 'edge-5192-bnote' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-bnote', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192bn', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-bnote');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-bnote', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-bnote', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  fedseats.post('proj-5192-bnote', { from: 'B', kind: 'person', text: 'held' });
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  const realWrite = seat.stdin.write.bind(seat.stdin);
  let fail = true;
  seat.stdin.write = (chunk, ...rest) => { if (fail && /"ct"/.test(String(chunk))) throw new Error('EPIPE'); return realWrite(chunk, ...rest); };
  fedseats.post('proj-5192-bnote', { from: 'B', kind: 'person', text: 'waits behind' });
  assert.ok(!h.notes.some((n) => /may be behind on this shared room/.test(n.text)), 'the note was spent on a post that did not go');
  fail = false;
  fedseats.post('proj-5192-bnote', { from: 'B', kind: 'person', text: 'goes' });
  assert.ok(h.notes.some((n) => /may be behind on this shared room/.test(n.text)), 'the note was not said when a post went under the old key');
});

test('#5192: a post held during a hold a forged epoch armed fails closed: dropped, never sent short of that epoch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T03:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-fkey', { role: 'member', edge_id: 'edge-5192-fkey' });
  fedseal.setRoomState('proj-5192-fkey', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192fk', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5192-fkey');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-fkey', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 7, 'room-5192-fkey', { from: 'Forger', kind: 'person', text: 'x' }) });
  await settle();
  fedseats.post('proj-5192-fkey', { from: 'B', kind: 'person', text: 'held' });
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, fedseal.randomSecret(), 1, 'room-5192-fkey', Date.now()) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  await fedseats.ensureAll();
  await settle();
  // It cannot tell a forged epoch from a real one it missed, so it fails closed.
  assert.ok(h.notes.some((n) => /1 held message was not sent: this computer could not confirm it had the newest key in time/.test(n.text)), JSON.stringify(h.notes));
  assert.ok(!h.notes.some((n) => /under the key this computer has/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a seat that ends with posts held says they were not sent; a stopped one drops them silently', async () => {
  for (const how of ['stop', 'ended']) {
    const id = 'proj-5192-gone-' + how;
    federation.recordLink(id, { role: 'member', edge_id: 'edge-' + id });
    fedseal.setRoomState(id, { role: 'member', s: fedseal.randomSecret(), code: 'code-' + id, peer: null, epoch: null, keys: {} });
    const h = harness();
    await fedseats.ensure(id);
    const seat = h.spawned[0];
    say(seat, { event: 'connected', room: 'room-' + id, expires_at: 9 });
    await settle();
    fedseats.post(id, { from: 'Ana', kind: 'person', text: 'held' });
    if (how === 'stop') fedseats.stop(id); else seat.emit('exit', 3);
    await settle();
    // stop() can run for an id that now names another project: no note there.
    assert.strictEqual(h.notes.some((n) => /1 held message was not sent/.test(n.text)), how === 'ended', how + ': ' + JSON.stringify(h.notes));
  }
});

test('#5192: an owner\'s post held in its own room still goes when the seat moves onto a guest\'s edge', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const inv = newInvite('5192own');
  fedseal.stashInvite('ref-5192-own', inv);
  federation.recordLink('proj-5192-own', { role: 'owner', ref: 'ref-5192-own', selfShared: true });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-5192-own');
  const own = h.spawned[0];
  assert.deepStrictEqual(own.edge, { own: 'ref-5192-own' }, 'fixture: own room');
  say(own, { event: 'connected', room: 'room-5192-own', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-own', { from: 'Josh', kind: 'person', text: 'before the guest' });
  h.edges = [{ id: 'edge-inv-5192own', project_ref: 'ref-5192-own', status: 'active', invite_id: 'inv-5192own' }];
  own.emit('exit', 1);
  t.mock.timers.tick(2000);
  await settle(); await settle();
  const guestSeat = h.spawned[h.spawned.length - 1];
  assert.strictEqual(guestSeat.edge, 'edge-inv-5192own', 'fixture: moved onto the guest edge');
  say(guestSeat, { event: 'connected', room: 'room-5192-own', expires_at: 10 });
  await settle();
  const member = fedseal.newKeyPair();
  say(guestSeat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-5192-own') });
  await settle();
  const frames = lines(guestSeat);
  const share = frames.find((f) => f.t === 'key-share');
  const got = fedseal.openShare(inv.s, inv.code, member, share, 'room-5192-own');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-own', f)).filter(Boolean);
  assert.deepStrictEqual(posts.map((p) => p.m.text), ['before the guest']);
});

test('#5192: an owner\'s held post is not sent to a member who joined from an invite made after it was written', async () => {
  const early = newInvite('5192early');
  const { h, seat } = await ownerRoom('proj-5192-inv', 'ref-5192-inv', 'room-5192-inv', [early]);
  fedseats.post('proj-5192-inv', { from: 'Josh', kind: 'person', text: 'for whoever I invited first' });
  const late = newInvite('5192late');
  fedseal.stashInvite('ref-5192-inv', late);
  h.edges = h.edges.concat([{ id: 'edge-inv-5192late', project_ref: 'ref-5192-inv', status: 'active', invite_id: 'inv-5192late' }]);
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(late.s, late.code, member, 'room-5192-inv') });
  await settle();
  const frames = lines(seat);
  const share = frames.find((f) => f.t === 'key-share');
  assert.ok(share, 'fixture: the late invitee was pinned');
  const got = fedseal.openShare(late.s, late.code, member, share, 'room-5192-inv');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-inv', f)).filter(Boolean);
  assert.deepStrictEqual(posts, [], 'a post reached someone invited after it was written');
  assert.ok(h.notes.some((n) => /came from an invite made after it was written/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a post held for a sealed room never leaves in the clear', async (t) => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-clear', { role: 'member', edge_id: 'edge-5192-clear' });
  fedseal.setRoomState('proj-5192-clear', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192cl', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5192-clear');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-clear', { from: 'Ana', kind: 'person', text: 'secret words' });
  const gone = t.mock.method(fedseal, 'roomState', () => null);   // the record no longer has this room
  say(seat, { event: 'connected', room: 'room-5192-clear', expires_at: 10 });
  await settle();
  gone.mock.restore();
  assert.ok(!seat.written.join('').includes('secret words'), 'a held post left in the clear');
  void h;
});

test('#5192: an owner\'s post held while a member is already in the room goes to that member', async () => {
  const inv = newInvite('5192in');
  const { h, seat } = await ownerRoom('proj-5192-in', 'ref-5192-in', 'room-5192-in', [inv]);
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-5192-in') });
  await settle();
  const share = lines(seat).find((f) => f.t === 'key-share');
  const got = fedseal.openShare(inv.s, inv.code, member, share, 'room-5192-in');
  say(seat, { event: 'connected', expires_at: 10 });   // reconnects without a room id: the post is held
  await settle();
  fedseats.post('proj-5192-in', { from: 'Josh', kind: 'person', text: 'to the member already here' });
  const before = lines(seat).length;
  say(seat, { event: 'connected', room: 'room-5192-in', expires_at: 11 });
  await settle();
  const out = lines(seat).slice(before).map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-in', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['to the member already here'], 'a post held with a member in the room was dropped: ' + JSON.stringify(h.notes));
});

test('#5192: an owner\'s post meeting unreadable records is refused at once, not promised and dropped later', async (t) => {
  const early = newInvite('5192lu');
  const { h, seat } = await ownerRoom('proj-5192-lu', 'ref-5192-lu', 'room-5192-lu', [early]);
  const broken = t.mock.method(federation, 'linkFor', () => { throw new Error('EIO'); });
  assert.strictEqual(fedseats.post('proj-5192-lu', { from: 'Josh', kind: 'person', text: 'for early only' }), false);
  broken.mock.restore();
  assert.ok(h.notes.some((n) => /stayed on this computer: it cannot read its shared-project records/.test(n.text)), JSON.stringify(h.notes));
  assert.ok(!h.notes.some((n) => /is held on this computer/.test(n.text)), 'it was promised: ' + JSON.stringify(h.notes));
  void seat;
});

test('#5192: an owner\'s held post goes only when every pinned member came from an invite live when it was written', async (t) => {
  const early = newInvite('5192all');
  const { h, seat } = await ownerRoom('proj-5192-all', 'ref-5192-all', 'room-5192-all', [early]);
  fedseats.post('proj-5192-all', { from: 'Josh', kind: 'person', text: 'for early only' });
  const late = newInvite('5192alllate');
  fedseal.stashInvite('ref-5192-all', late);
  h.edges = h.edges.concat([{ id: 'edge-inv-5192alllate', project_ref: 'ref-5192-all', status: 'active', invite_id: 'inv-5192alllate' }]);
  // The early member is pinned, but its flush's write fails, so the post stays held.
  const realWrite = seat.stdin.write.bind(seat.stdin);
  let fail = true;
  // Only a message envelope ({v, epoch, nonce, ct}); key frames carry "t".
  seat.stdin.write = (chunk, ...rest) => { if (fail && /"ct"/.test(String(chunk)) && !/"t":/.test(String(chunk))) { fail = false; throw new Error('EPIPE'); } return realWrite(chunk, ...rest); };
  const ke = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(early.s, early.code, ke, 'room-5192-all') });
  await settle();
  const kl = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(late.s, late.code, kl, 'room-5192-all') });
  await settle();
  const frames = lines(seat);
  const share = frames.filter((f) => f.t === 'key-share').pop();
  const got = fedseal.openShare(late.s, late.code, kl, share, 'room-5192-all');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-all', f)).filter(Boolean);
  assert.deepStrictEqual(posts, [], 'a post written before the late invite reached the room once its invitee was in');
  assert.ok(h.notes.some((n) => /came from an invite made after it was written/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a post held on an unreadable record in a room that turns out unsealed goes, in the clear as before', async (t) => {
  federation.recordLink('proj-5192-plain', { role: 'member', edge_id: 'edge-5192-plain' });
  const h = harness();
  await fedseats.ensure('proj-5192-plain');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-plain', expires_at: 9 });
  await settle();
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  fedseats.post('proj-5192-plain', { from: 'Ana', kind: 'person', text: 'plain room' });
  broken.mock.restore();
  await fedseats.ensureAll();
  await settle();
  assert.deepStrictEqual(lines(seat).filter((f) => f.text).map((f) => f.text), ['plain room'], JSON.stringify(h.notes));
  assert.ok(!h.notes.some((n) => /no longer reads as sealed/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: posts held on a seat that is not connected still age out at the pass, with a note', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T04:00:00Z') });
  federation.recordLink('proj-5192-wait', { role: 'member', edge_id: 'edge-5192-wait' });
  fedseal.setRoomState('proj-5192-wait', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192w', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-wait');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-wait', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-wait', { from: 'Ana', kind: 'person', text: 'waits' });
  say(seat, { event: 'disconnected' });
  await settle();
  t.mock.timers.tick(61 * 60 * 1000);
  await fedseats.ensureAll();
  await settle();
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a held post that cannot be sealed at flush time is refused for good and the rest still go', async (t) => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-noseal', { role: 'member', edge_id: 'edge-5192-noseal' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-noseal', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192ns', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-noseal');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room id: held
  await settle();
  for (const text of ['bad', 'B', 'C']) fedseats.post('proj-5192-noseal', { from: 'Ana', kind: 'person', text });
  const realSeal = fedseal.seal;
  t.mock.method(fedseal, 'seal', (key, epoch, room, payload, ...rest) => {
    if (payload && payload.text === 'bad' && key === k0) throw new Error('cannot seal');
    return realSeal(key, epoch, room, payload, ...rest);
  });
  say(seat, { event: 'connected', room: 'room-5192-noseal', expires_at: 10 });
  await settle();
  const out = lines(seat).map((f) => fedseal.open({ 0: k0 }, 'room-5192-noseal', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((o) => o.m.text), ['B', 'C'], 'a refusal for good stranded the posts behind it');
  assert.ok(h.notes.some((n) => /could not be sealed/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a project unshared before its seat stops sends nothing it held', async () => {
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-unshare', { role: 'member', edge_id: 'edge-5192-unshare' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-unshare', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192us', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-unshare');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room id: held
  await settle();
  fedseats.post('proj-5192-unshare', { from: 'Ana', kind: 'person', text: 'after unsharing' });
  federation.forgetLink('proj-5192-unshare');
  const before = seat.written.length;
  say(seat, { event: 'connected', room: 'room-5192-unshare', expires_at: 10 });
  await settle();
  assert.strictEqual(seat.written.length, before, 'a held post went out after the project was unshared');
  void h;
});

test('#5192: a post held on an unreadable record is measured in the clear, so one that fits an unsealed room is not refused', async (t) => {
  federation.recordLink('proj-5192-bigplain', { role: 'member', edge_id: 'edge-5192-bigplain' });
  const h = harness();
  await fedseats.ensure('proj-5192-bigplain');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-bigplain', expires_at: 9 });
  await settle();
  const text = 'x'.repeat(13 * 1024);   // fits a 16 KiB line in the clear, not once sealed
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  fedseats.post('proj-5192-bigplain', { from: 'Ana', kind: 'person', text });
  broken.mock.restore();
  assert.ok(!h.notes.some((n) => /too long to send/.test(n.text)), JSON.stringify(h.notes.map((n) => n.text.slice(0, 80))));
  await fedseats.ensureAll();
  await settle();
  assert.ok(lines(seat).some((f) => f.text === text), 'the post did not go once the record read as unsealed');
});

test('#5192: a post held while behind is not sent under an epoch short of the one that armed the hold', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T05:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-partial', { role: 'member', edge_id: 'edge-5192-partial' });
  fedseal.setRoomState('proj-5192-partial', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192pa', peer: owner.pub, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const h = harness();
  await fedseats.ensure('proj-5192-partial');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-partial', expires_at: 9 });
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 2, 'room-5192-partial', { from: 'A', kind: 'person', text: 'epoch 2' }) });
  await settle();
  fedseats.post('proj-5192-partial', { from: 'B', kind: 'person', text: 'held' });
  const k1 = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.rotateFrame(owner, fedseal.sealingKey().pub, k1, 1, 'room-5192-partial', Date.now()) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);
  await fedseats.ensureAll();
  await settle();
  const out = lines(seat).map((f) => fedseal.open({ 1: k1 }, 'room-5192-partial', f)).filter(Boolean);
  assert.deepStrictEqual(out, [], 'a post held while behind epoch 2 went out under epoch 1');
  void h;
});

test('#5192: an owner\'s post held with a member in the room is not sent once someone from a newer invite is pinned too', async () => {
  const first = newInvite('5192r1');
  const { h, seat } = await ownerRoom('proj-5192-r18', 'ref-5192-r18', 'room-5192-r18', [first]);
  const k1 = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(first.s, first.code, k1, 'room-5192-r18') });
  await settle();
  say(seat, { event: 'connected', expires_at: 10 });   // no room id: the next post is held
  await settle();
  fedseats.post('proj-5192-r18', { from: 'Josh', kind: 'person', text: 'for the first member' });
  const late = newInvite('5192r1late');
  fedseal.stashInvite('ref-5192-r18', late);
  h.edges = h.edges.concat([{ id: 'edge-inv-5192r1late', project_ref: 'ref-5192-r18', status: 'active', invite_id: 'inv-5192r1late' }]);
  // The flush on the room id fails its write once, so the post is still held when the late member is pinned.
  const realWrite = seat.stdin.write.bind(seat.stdin);
  let fail = true;
  seat.stdin.write = (chunk, ...rest) => { if (fail && /"ct"/.test(String(chunk)) && !/"t":/.test(String(chunk))) { fail = false; throw new Error('EPIPE'); } return realWrite(chunk, ...rest); };
  say(seat, { event: 'connected', room: 'room-5192-r18', expires_at: 11 });
  await settle();
  const kl = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(late.s, late.code, kl, 'room-5192-r18') });
  await settle();
  const frames = lines(seat);
  const share = frames.filter((f) => f.t === 'key-share').pop();
  const got = fedseal.openShare(late.s, late.code, kl, share, 'room-5192-r18');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-r18', f)).filter(Boolean);
  assert.deepStrictEqual(posts, [], 'the late invitee read a post written before its invite');
  assert.ok(h.notes.some((n) => /came from an invite made after it was written/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: an owner\'s own-room post goes when the seat has moved twice, to a member from an invite made before it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const g = newInvite('5192g');
  const hInv = newInvite('5192h');
  for (const inv of [g, hInv]) fedseal.stashInvite('ref-5192-mv', inv);
  federation.recordLink('proj-5192-mv', { role: 'owner', ref: 'ref-5192-mv', selfShared: true });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-5192-mv');
  const own = h.spawned[0];
  say(own, { event: 'connected', room: 'room-5192-mv', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-mv', { from: 'Josh', kind: 'person', text: 'from the own room' });
  // Onto guest edge G: connected, no key yet, so a pass re-holds the post there.
  h.edges = [{ id: 'edge-inv-5192g', project_ref: 'ref-5192-mv', status: 'active', invite_id: 'inv-5192g' }];
  own.emit('exit', 1);
  t.mock.timers.tick(2000);
  await settle(); await settle();
  const onG = h.spawned[h.spawned.length - 1];
  assert.strictEqual(onG.edge, 'edge-inv-5192g', 'fixture: on G');
  say(onG, { event: 'connected', room: 'room-5192-mv', expires_at: 10 });
  await settle();
  await fedseats.ensureAll();
  await settle();
  // G ends for good; the seat moves to H, whose member says hello.
  h.edges = [{ id: 'edge-inv-5192g', project_ref: 'ref-5192-mv', status: 'revoked', invite_id: 'inv-5192g' }, { id: 'edge-inv-5192h', project_ref: 'ref-5192-mv', status: 'active', invite_id: 'inv-5192h' }];
  onG.emit('exit', 3);
  await settle();
  await fedseats.ensure('proj-5192-mv');
  const onH = h.spawned[h.spawned.length - 1];
  assert.strictEqual(onH.edge, 'edge-inv-5192h', 'fixture: on H');
  say(onH, { event: 'connected', room: 'room-5192-mv', expires_at: 11 });
  await settle();
  const member = fedseal.newKeyPair();
  say(onH, { event: 'message', data: fedseal.helloFrame(hInv.s, hInv.code, member, 'room-5192-mv') });
  await settle();
  const frames = lines(onH);
  const share = frames.find((f) => f.t === 'key-share');
  const got = fedseal.openShare(hInv.s, hInv.code, member, share, 'room-5192-mv');
  const posts = frames.map((f) => fedseal.open({ [got.epoch]: got.roomKey }, 'room-5192-mv', f)).filter(Boolean);
  assert.deepStrictEqual(posts.map((p) => p.m.text), ['from the own room'], JSON.stringify(h.notes));
});

test('#5192: a held post that no longer fits once the room reads as sealed is reported, not lost silently', async (t) => {
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-refit', { role: 'member', edge_id: 'edge-5192-refit' });
  fedseal.setRoomState('proj-5192-refit', { role: 'member', s: sk, code: 'code-5192rf', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-refit');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-refit', expires_at: 9 });
  await settle();
  const broken = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  fedseats.post('proj-5192-refit', { from: 'Ana', kind: 'person', text: 'y'.repeat(13 * 1024) });   // held, measured in the clear
  broken.mock.restore();
  await fedseats.ensureAll();   // reads sealed, no key yet: re-held sealed, and too long sealed
  await settle();
  assert.ok(h.notes.some((n) => /1 held message was not sent: it no longer fit what this room can send/.test(n.text)), JSON.stringify(h.notes.map((n) => n.text.slice(0, 90))));
});

test('#5192: an owner\'s post when the invites cannot be read is refused at once, not held', async (t) => {
  const inv = newInvite('5192pi');
  const { h } = await ownerRoom('proj-5192-pi', 'ref-5192-pi', 'room-5192-pi', [inv]);
  const broken = t.mock.method(fedseal, 'pendingInvites', () => { throw new Error('EIO'); });
  assert.strictEqual(fedseats.post('proj-5192-pi', { from: 'Josh', kind: 'person', text: 'x' }), false);
  broken.mock.restore();
  assert.ok(h.notes.some((n) => /stayed on this computer: it cannot read its shared-project records/.test(n.text)), JSON.stringify(h.notes));
  assert.ok(!h.notes.some((n) => /is held on this computer/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a held post whose time is ahead of the clock (it stepped back) is not sent', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T06:00:00Z') });
  federation.recordLink('proj-5192-back', { role: 'member', edge_id: 'edge-5192-back' });
  fedseal.setRoomState('proj-5192-back', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192bk', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-back');
  say(h.spawned[0], { event: 'connected', room: 'room-5192-back', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-back', { from: 'Ana', kind: 'person', text: 'held' });
  t.mock.timers.setTime(Date.parse('2026-10-04T04:00:00Z'));   // two hours back
  await fedseats.ensureAll();
  await settle();
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a key that arrives after a post\'s hour, before any pass, does not send it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T08:00:00Z') });
  const sk = fedseal.randomSecret();
  federation.recordLink('proj-5192-late', { role: 'member', edge_id: 'edge-5192-late' });
  fedseal.setRoomState('proj-5192-late', { role: 'member', s: sk, code: 'code-5192lt', peer: null, epoch: null, keys: {} });
  const h = harness();
  await fedseats.ensure('proj-5192-late');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room: 'room-5192-late', expires_at: 9 });
  await settle();
  fedseats.post('proj-5192-late', { from: 'Ana', kind: 'person', text: 'an hour old' });
  t.mock.timers.tick(61 * 60 * 1000);
  const before = lines(seat).length;
  const roomKey = fedseal.randomSecret();
  say(seat, { event: 'message', data: fedseal.shareFrame(sk, 'code-5192lt', fedseal.newKeyPair(), fedseal.sealingKey().pub, roomKey, 0, 'room-5192-late') });
  await settle();
  assert.strictEqual(lines(seat).slice(before).map((f) => fedseal.open({ 0: roomKey }, 'room-5192-late', f)).filter(Boolean).length, 0, 'a post held past its hour was sent');
  assert.ok(h.notes.some((n) => /1 held message was not sent: held for more than an hour/.test(n.text)), JSON.stringify(h.notes));
});

test('#5192: a post held for another reason after a behind hold ran out goes like a live post, and says it went under the key this computer has', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T09:00:00Z') });
  const owner = fedseal.newKeyPair();
  federation.recordLink('proj-5192-anyold', { role: 'member', edge_id: 'edge-5192-anyold' });
  const k0 = fedseal.randomSecret();
  fedseal.setRoomState('proj-5192-anyold', { role: 'member', s: fedseal.randomSecret(), code: 'code-5192ao', peer: owner.pub, epoch: 0, keys: { 0: k0 } });
  const h = harness();
  await fedseats.ensure('proj-5192-anyold');
  const seat = h.spawned[0];
  say(seat, { event: 'connected', expires_at: 9 });   // no room name: posts are held for that
  await settle();
  say(seat, { event: 'message', data: fedseal.seal(fedseal.randomSecret(), 1, 'room-5192-anyold', { from: 'A', kind: 'person', text: 'epoch 1' }) });
  await settle();
  t.mock.timers.tick(3 * 60 * 1000 + 1000);   // the behind hold has run out
  fedseats.post('proj-5192-anyold', { from: 'B', kind: 'person', text: 'held for the room name' });
  say(seat, { event: 'connected', room: 'room-5192-anyold', expires_at: 10 });
  await settle();
  const out = lines(seat).map((f) => fedseal.open({ 0: k0 }, 'room-5192-anyold', f)).filter(Boolean);
  assert.deepStrictEqual(out.map((x) => x.m.text), ['held for the room name'], 'a post held for the room name was dropped like one held while behind');
  assert.ok(h.notes.some((n) => /under the key this computer has/.test(n.text)), JSON.stringify(h.notes));
});

test('#5285: two quick posts in the gap share one check, and both go once the seat connects', async () => {
  federation.recordLink('proj-gap2', { role: 'owner', ref: 'ref-gap2' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gap2');
  h.edges = [{ id: 'edge-gap2', project_ref: 'ref-gap2', status: 'active' }];
  let release;
  h.gate = new Promise((r) => { release = r; });
  const askedBefore = h.asked;
  fedseats.post('proj-gap2', { from: 'Josh', kind: 'person', text: 'one' });
  fedseats.post('proj-gap2', { from: 'Josh', kind: 'person', text: 'two' });
  await tick();
  assert.strictEqual(h.asked, askedBefore + 1, 'two posts made two checks');
  release(); h.gate = null;
  await tick(); await tick(); await tick();
  say(h.spawned[0], { event: 'connected', room: 'r', expires_at: 9 });
  await tick(); await tick();
  const out = h.spawned[0].written.join('');
  assert.ok(/one/.test(out) && /two/.test(out) && out.indexOf('one') < out.indexOf('two'), 'not both sent, in order: ' + out);
});

test('#5285: when the check cannot ask, the post stays held; the next pass that finds nobody says so', async () => {
  federation.recordLink('proj-gap3', { role: 'owner', ref: 'ref-gap3' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gap3');
  h.edges = null;   // Kosmos+ cannot be asked
  fedseats.post('proj-gap3', { from: 'Josh', kind: 'person', text: 'hello?' });
  await tick(); await tick(); await tick();
  const said = () => h.notes.filter((n) => n.projectId === 'proj-gap3').map((n) => n.text);
  assert.ok(!said().some((t) => /nobody outside has joined/.test(t)), 'a check that could not ask said nobody joined: ' + JSON.stringify(said()));
  h.edges = [];   // the next pass can ask, and still nobody
  await fedseats.ensureAll();
  await tick();
  assert.match(said()[said().length - 1], /nobody outside has joined/, 'the pass did not settle the held post: ' + JSON.stringify(said()));
});

test('#5285: in a SEALED room the gap post waits for the member\'s key and leaves only sealed', async () => {
  const inv = newInvite('gs');
  fedseal.stashInvite('ref-gap-s', inv);
  federation.recordLink('proj-gap-s', { role: 'owner', ref: 'ref-gap-s' });
  const h = harness({ edges: [] });
  assert.strictEqual(await fedseats.ensure('proj-gap-s'), 'waiting');
  h.edges = [{ id: 'edge-inv-gs', project_ref: 'ref-gap-s', status: 'active', invite_id: inv.invite }];
  fedseats.post('proj-gap-s', { from: 'Josh', kind: 'person', text: 'sealed welcome' });
  await settle();
  const seat = h.spawned[0];
  assert.ok(seat, 'the post did not bring the seat up');
  say(seat, { event: 'connected', room: 'room-gs', expires_at: 9 });
  await settle();
  assert.ok(!seat.written.join('').includes('sealed welcome'), 'the post left in the clear before the member had a key');
  const member = fedseal.newKeyPair();
  say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, member, 'room-gs') });
  await settle();
  const out = lines(seat);
  const share = out.find((l) => l.t === 'key-share');
  const got = fedseal.openShare(inv.s, inv.code, member, share, 'room-gs');
  const sealedPost = out.filter((l) => fedseal.isSealed(l)).pop();
  assert.ok(sealedPost, 'the held post was never sent: ' + JSON.stringify(h.notes.map((n) => n.text)));
  assert.strictEqual(fedseal.open({ [got.epoch]: got.roomKey }, 'room-gs', sealedPost).m.text, 'sealed welcome');
  assert.ok(!h.notes.some((n) => /nobody outside has joined/.test(n.text)), JSON.stringify(h.notes.map((n) => n.text)));
});

test('#5285: a post whose check could not ask (a pass already under way) stays held, and so does the next post', async () => {
  federation.recordLink('proj-gap4', { role: 'owner', ref: 'ref-gap4' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gap4');
  let release;
  h.gate = new Promise((r) => { release = r; });
  const passDone = fedseats.ensureAll();   // the pass is asking; its request waits on the gate
  await tick();
  fedseats.post('proj-gap4', { from: 'Josh', kind: 'person', text: 'first' });   // its check finds the pass under way
  await tick(); await tick();
  fedseats.post('proj-gap4', { from: 'Josh', kind: 'person', text: 'second' });
  await tick();
  const said = () => h.notes.filter((n) => n.projectId === 'proj-gap4').map((n) => n.text);
  assert.ok(!said().some((x) => /nobody outside has joined/.test(x)), 'a check that never asked was taken as "nobody joined": ' + JSON.stringify(said()));
  h.edges = [{ id: 'edge-gap4', project_ref: 'ref-gap4', status: 'active' }];
  release(); h.gate = null;
  await passDone; await settle();
  // Found by its edge: a pass also seats other tests' projects.
  const seat = h.spawned.find((c) => c.edge === 'edge-gap4');
  assert.ok(seat, 'the seat did not come up');
  say(seat, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  const out = seat.written.join('');
  assert.ok(/first/.test(out) && /second/.test(out), 'not both sent once the seat connected: ' + out);
});

test('#5285: once someone joined, a post re-held for the key is not later released as "nobody joined"', async () => {
  const inv = newInvite('gk');
  fedseal.stashInvite('ref-gap-k', inv);
  federation.recordLink('proj-gap-k', { role: 'owner', ref: 'ref-gap-k' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gap-k');
  h.edges = [{ id: 'edge-inv-gk', project_ref: 'ref-gap-k', status: 'active', invite_id: inv.invite }];
  fedseats.post('proj-gap-k', { from: 'Josh', kind: 'person', text: 'for the key' });
  await settle();
  say(h.spawned[0], { event: 'connected', room: 'room-gk', expires_at: 9 });
  await settle();
  // The edge is refused for good before the member's hello: the seat falls back to waiting, and a pass finds nobody.
  h.spawned[0].emit('exit', 3);
  await settle();
  assert.strictEqual(await fedseats.ensure('proj-gap-k'), 'waiting', 'CONTROL: the seat is waiting again');
  await fedseats.ensureAll(); await settle();
  assert.ok(!h.notes.some((n) => /nobody outside has joined/.test(n.text)), 'a post held after someone joined was released as nobody joined: ' + JSON.stringify(h.notes.map((n) => n.text)));
});

test('#5285: a check releases only posts held before it asked; a post made after waits for the next answer', async () => {
  federation.recordLink('proj-gap5', { role: 'owner', ref: 'ref-gap5' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gap5');
  let release;
  h.gate = new Promise((r) => { release = r; });
  fedseats.post('proj-gap5', { from: 'Josh', kind: 'person', text: 'before' });   // its check asks now
  await tick();
  await new Promise((r) => setTimeout(r, 5));   // a later millisecond
  fedseats.post('proj-gap5', { from: 'Josh', kind: 'person', text: 'after' });   // held on the check in flight
  release(); h.gate = null;
  await settle();
  const said = () => h.notes.filter((n) => n.projectId === 'proj-gap5').map((n) => n.text);
  assert.strictEqual(said().filter((x) => /nobody outside has joined/.test(x)).length, 1, 'not exactly the earlier post released: ' + JSON.stringify(said()));
  // The member is there by the next pass: the later post goes.
  h.edges = [{ id: 'edge-gap5', project_ref: 'ref-gap5', status: 'active' }];
  await fedseats.ensureAll(); await settle();
  const seat5 = h.spawned.find((c) => c.edge === 'edge-gap5');
  assert.ok(seat5, 'the seat did not come up');
  say(seat5, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  const out = seat5.written.join('');
  assert.ok(/after/.test(out) && !/before/.test(out), 'expected only the later post to be sent: ' + out);
});

test('#5285: another project\'s fresh "nobody" answer is not reused for a post made after this project\'s member joined', async () => {
  federation.recordLink('proj-gapA', { role: 'owner', ref: 'ref-gapA' });
  federation.recordLink('proj-gapB', { role: 'owner', ref: 'ref-gapB' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-gapA');
  await fedseats.ensure('proj-gapB');
  fedseats.post('proj-gapA', { from: 'Josh', kind: 'person', text: 'A?' });   // asks; the answer is "nobody"
  await settle();
  await new Promise((r) => setTimeout(r, 5));
  h.edges = [{ id: 'edge-gapB', project_ref: 'ref-gapB', status: 'active' }];   // B's member joins
  fedseats.post('proj-gapB', { from: 'Josh', kind: 'person', text: 'B welcome' });
  await settle();
  assert.ok(!h.notes.some((n) => n.projectId === 'proj-gapB' && /nobody outside has joined/.test(n.text)), 'B reused A\'s older answer: ' + JSON.stringify(h.notes.map((n) => n.text)));
  const seatB = h.spawned.find((c) => c.edge === 'edge-gapB');
  assert.ok(seatB, 'B\'s seat did not come up');
});

test('#5285: a post held while a check is out gets its own follow-up check, not the 60 s pass', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 2_000_000 });
  federation.recordLink('proj-fu', { role: 'owner', ref: 'ref-fu' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-fu');
  let release;
  h.gate = new Promise((r) => { release = r; });
  fedseats.post('proj-fu', { from: 'Josh', kind: 'person', text: 'early' });   // its check asks now
  await tick();
  t.mock.timers.tick(5);
  fedseats.post('proj-fu', { from: 'Josh', kind: 'person', text: 'later' });   // held while that check is out
  release(); h.gate = null;
  await settle();
  h.edges = [{ id: 'edge-fu', project_ref: 'ref-fu', status: 'active' }];   // the member is there now
  t.mock.timers.tick(10000);   // the window ends: the follow-up check runs (no ensureAll here)
  await settle();
  const seat = h.spawned.find((c) => c.edge === 'edge-fu');
  assert.ok(seat, 'no follow-up check brought the seat up');
  say(seat, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  assert.match(seat.written.join(''), /later/);
});

test('#5285: a stopped seat\'s scheduled check never runs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 3_000_000 });
  federation.recordLink('proj-stp', { role: 'owner', ref: 'ref-stp' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-stp');
  fedseats.post('proj-stp', { from: 'Josh', kind: 'person', text: 'one' });
  await settle();
  fedseats.post('proj-stp', { from: 'Josh', kind: 'person', text: 'two' });   // inside the window: a check is scheduled
  await settle();
  const asked = h.asked;
  fedseats.stop('proj-stp');
  t.mock.timers.tick(15000);
  await settle();
  assert.strictEqual(h.asked, asked, 'a stopped seat still asked');
});

test('#5285: a lone post whose check found a start already under way gets its own follow-up check', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 4_000_000 });
  federation.recordLink('proj-lone', { role: 'owner', ref: 'ref-lone' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-lone');
  let release;
  h.gate = new Promise((r) => { release = r; });
  const busy = fedseats.ensure('proj-lone');   // a seat check already asking (as a pass would)
  await tick();
  fedseats.post('proj-lone', { from: 'Josh', kind: 'person', text: 'alone' });   // its check returns without asking
  await tick(); await tick();
  release(); h.gate = null;
  await busy; await settle();
  h.edges = [{ id: 'edge-lone', project_ref: 'ref-lone', status: 'active' }];
  t.mock.timers.tick(10000);   // the follow-up, not the 60 s pass
  await settle();
  const seat = h.spawned.find((c) => c.edge === 'edge-lone');
  assert.ok(seat, 'the lone post got no follow-up check');
  say(seat, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  assert.match(seat.written.join(''), /alone/);
});

test('#5285: signed out of Kosmos+ while waiting, the held post is released at once with why, not held for the hour', async () => {
  federation.recordLink('proj-out', { role: 'owner', ref: 'ref-out' });
  let signedIn = true;
  const h = harness({ edges: [], enrolled: () => signedIn });
  assert.strictEqual(await fedseats.ensure('proj-out'), 'waiting');
  signedIn = false;
  fedseats.post('proj-out', { from: 'Josh', kind: 'person', text: 'hello?' });
  await settle();
  const said = h.notes.filter((n) => n.projectId === 'proj-out').map((n) => n.text);
  assert.match(said[said.length - 1] || '', /stayed on this computer: the connection to .* is not up right now/, JSON.stringify(said));
  assert.ok(!said.some((x) => /nobody outside has joined/.test(x)), 'it claimed nobody joined: ' + JSON.stringify(said));
});

test('#5285: a post too long to ever send asks nothing; a clock set back does not stretch the check window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_000_000 });
  federation.recordLink('proj-hyg', { role: 'owner', ref: 'ref-hyg' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-hyg');
  const asked0 = h.asked;
  fedseats.post('proj-hyg', { from: 'Josh', kind: 'person', text: 'x'.repeat(fedseats.MAX_POST_LINE + 10) });
  await settle();
  assert.strictEqual(h.asked, asked0, 'a post that could never go spent a request');
  fedseats.post('proj-hyg', { from: 'Josh', kind: 'person', text: 'first' });   // asks now
  await settle();
  const asked1 = h.asked;
  t.mock.timers.setTime(5_000_000 - 60_000);   // the clock is set back a minute
  fedseats.post('proj-hyg', { from: 'Josh', kind: 'person', text: 'second' });   // waits for the window
  await settle();
  t.mock.timers.tick(10000);
  await settle();
  assert.strictEqual(h.asked, asked1 + 1, 'the window was stretched by the clock step');
});

test('#5285: when Kosmos+ cannot answer the check, a follow-up asks again at the window\'s end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 6_000_000 });
  federation.recordLink('proj-fail', { role: 'owner', ref: 'ref-fail' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-fail');
  h.edges = null;   // Kosmos+ answers with a failure
  fedseats.post('proj-fail', { from: 'Josh', kind: 'person', text: 'after a failure' });
  await settle();
  const heldLines = () => h.notes.filter((n) => n.projectId === 'proj-fail' && /held on this computer until Kosmos\+ can be reached/.test(n.text)).length;
  assert.strictEqual(heldLines(), 1, 'an outage left the person no line: ' + JSON.stringify(h.notes.map((n) => n.text)));
  // A second failed answer: asked again, but the line is not repeated.
  const asked0 = h.asked;
  t.mock.timers.tick(10000);
  await settle();
  assert.ok(h.asked > asked0, 'no follow-up after the first failed answer');
  assert.strictEqual(heldLines(), 1, 'the outage line was repeated on the second failure');
  // A second post in the same outage is not left silent: the seat is reconnecting, and says so (as before #5285).
  fedseats.post('proj-fail', { from: 'Josh', kind: 'person', text: 'and another' });
  await settle();
  const last = h.notes.filter((n) => n.projectId === 'proj-fail').pop().text;
  assert.match(last, /stayed on this computer: the connection to .* is not up right now/, 'a second post in the outage got no line');
  assert.strictEqual(heldLines(), 1);
  const asked = h.asked;
  h.edges = [{ id: 'edge-fail', project_ref: 'ref-fail', status: 'active' }];
  t.mock.timers.tick(10000);
  await settle();
  assert.ok(h.asked > asked, 'no follow-up after a failed answer');
  assert.strictEqual(heldLines(), 1, 'the outage line was said more than once');
  const seat = h.spawned.find((c) => c.edge === 'edge-fail');
  assert.ok(seat, 'the follow-up did not bring the seat up');
  say(seat, { event: 'connected', room: 'r', expires_at: 9 });
  await settle();
  assert.match(seat.written.join(''), /after a failure/);
  assert.strictEqual(heldLines(), 1, 'the outage line was said again after recovery');
});

test('#5285: a check still out when its seat is stopped does nothing when it answers', async () => {
  federation.recordLink('proj-stop2', { role: 'owner', ref: 'ref-stop2' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-stop2');
  let release;
  h.gate = new Promise((r) => { release = r; });
  fedseats.post('proj-stop2', { from: 'Josh', kind: 'person', text: 'gone soon' });
  await tick();
  const notesBefore = h.notes.length;
  const spawnedBefore = h.spawned.length;
  fedseats.stop('proj-stop2');
  h.edges = [{ id: 'edge-stop2', project_ref: 'ref-stop2', status: 'active' }];
  release(); h.gate = null;
  await settle();
  assert.strictEqual(h.notes.length, notesBefore, 'a stopped seat\'s check said something: ' + JSON.stringify(h.notes.slice(notesBefore)));
  assert.ok(!h.spawned.slice(spawnedBefore).some((c) => c.edge === 'edge-stop2' && c.written.join('').includes('gone soon')), 'a stopped seat\'s post was sent');
});

test('#5285: the owner sees ONE line per outcome: nothing while the check runs, then "nobody joined"', async () => {
  federation.recordLink('proj-one', { role: 'owner', ref: 'ref-one' });
  const h = harness({ edges: [] });
  await fedseats.ensure('proj-one');
  fedseats.post('proj-one', { from: 'Josh', kind: 'person', text: 'hi' });
  await settle();
  const said = h.notes.filter((n) => n.projectId === 'proj-one').map((n) => n.text);
  assert.deepStrictEqual(said, ['That message stayed on this computer: nobody outside has joined this shared project yet.'], JSON.stringify(said));
});

// ---- #5191 (residual of #5228): the relay's member stamp refuses a revoked member at once, members left or not ----

/** A room of `n` members; each edge carries its member account (acct-<tag>-<i> unless `accounts` names it).
    `pinAccounts: false` pins them from edges WITHOUT the account, as a room pinned before #5191 was. */
async function stampedRoom(id, tag, n, accounts = [], { pinAccounts = true } = {}) {
  const invs = Array.from({ length: n }, (_, i) => newInvite(tag + '-' + i));
  const ref = 'ref-' + tag;
  const room = 'room-' + tag;
  const { h, seat } = await ownerRoom(id, ref, room, invs);
  const edges = (gone, withAccount = true) => invs.map((inv, j) => Object.assign({ id: 'edge-' + inv.invite, project_ref: ref, status: gone.includes(j) ? 'revoked' : 'active', invite_id: inv.invite },
    withAccount ? { member_account_id: accounts[j] || 'acct-' + tag + '-' + j } : {}));
  h.edges = edges([], pinAccounts);
  for (const inv of invs) say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) });
  await settle();
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, n, 'fixture: members pinned');
  h.edges = edges([]);
  const stamped = (member, text, epoch = 0, to = seat) => say(to, Object.assign({ event: 'message', data: fedseal.seal(fedseal.roomState(id).keys[epoch], epoch, room, { from: 'Guest', kind: 'person', text }, Date.now()) }, member === null ? {} : { member }));
  return { h, seat, ref, room, edges, stamped };
}

test('#5191: with a member left, a revoked member\'s stamped post is refused at once; the one left still shows in the grace', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-stamp';
  const { h, edges, stamped } = await stampedRoom(id, 'st', 2);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  t.mock.timers.tick(5 * 1000);   // the card's control: the revoked member posts 5 s later, on the key it still holds
  stamped('acct-st-0', 'revoked, 5 s after');
  stamped('acct-st-1', 'remaining member, in flight');
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining member, in flight'], 'a revoked member\'s post was shown inside the grace');
  // CONTROL: the same post with no stamp (an older relay) still opens in the grace, so the stamp is what refused it.
  stamped(null, 'revoked, no stamp');
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining member, in flight', 'revoked, no stamp']);
});

test('#5191: removing from this screen rotates at once, where the next post\'s check would reuse an answer from before the remove', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  for (const removeFromScreen of [true, false]) {
    const id = 'proj-5191-rm-' + removeFromScreen;
    const { h, edges, stamped } = await stampedRoom(id, 'rm' + removeFromScreen, 2);
    // A post warms the Mac's shared edges answer (15 s) while both are still members.
    t.mock.timers.tick(20 * 1000);
    stamped('acct-rm' + removeFromScreen + '-1', 'before');
    await settle();
    h.edges = edges([0]);   // the coordinator now has the revoke
    if (removeFromScreen) assert.strictEqual(await fedseats.afterRemove(id), true);
    stamped('acct-rm' + removeFromScreen + '-0', 'revoked');
    await settle();
    if (removeFromScreen) {
      assert.strictEqual(fedseal.roomState(id).epoch, 1, 'the room did not rotate when this screen removed the member');
      assert.deepStrictEqual(shown(h), ['before']);
    } else {
      // CONTROL: without the remove, the room was checked a moment ago, so the post is not held for a check and the revoke is not found yet.
      assert.deepStrictEqual(shown(h), ['before', 'revoked'], 'control: this arm cannot show what the remove path adds');
    }
  }
});

test('#5191: an edges answer from before a re-invite neither refuses the re-invited member nor un-refuses the revoked key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-stale';
  const { h, ref, room, edges, stamped } = await stampedRoom(id, 'sl', 2);
  h.edges = edges([0]);
  const revokedAnswer = { ok: true, data: { as_owner: edges([0]), as_member: [] } };
  const beforeRevoke = { ok: true, data: { as_owner: edges([]), as_member: [] } };
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  // Re-invited: the same account on a new edge, pinned on epoch 1.
  const inv = newInvite('sl-new');
  fedseal.stashInvite(ref, inv);
  h.edges = edges([0]).concat([{ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite, member_account_id: 'acct-sl-0' }]);
  say(h.spawned[0], { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) });
  await settle();
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, 2, 'fixture: the re-invited member pinned');
  // Two late answers: one asked before the re-invite, one from before the revoke. Neither changes anything.
  const recorded = fedseal.roomState(id).revokedAccounts;
  assert.deepStrictEqual(recorded, { 'acct-sl-0': 0 }, 'fixture: the revoke was recorded');
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), async () => revokedAnswer), false);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), async () => beforeRevoke), false);
  assert.deepStrictEqual(fedseal.roomState(id).revokedAccounts, recorded, 'a late answer changed the revoked accounts');
  stamped('acct-sl-0', 'back again, new key', 1);
  stamped('acct-sl-0', 'revoked copy, old key', 0);
  await settle();
  assert.deepStrictEqual(shown(h), ['back again, new key']);
});

test('#5191: one account on two edges: removing one does not refuse the other\'s in-flight post', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-shared';
  const { h, edges, stamped } = await stampedRoom(id, 'sh', 2, ['acct-same', 'acct-same']);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  stamped('acct-same', 'the kept edge, in flight');
  await settle();
  assert.deepStrictEqual(shown(h), ['the kept edge, in flight'], 'a member still in the room was refused because another edge of its account was removed');
});

test('#5191: only an exact stamp is refused, and only on a key the revoked member held', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-exact';
  const { h, edges, stamped } = await stampedRoom(id, 'ex', 2);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  stamped('acct-ex-0:mac-2', 'stamp that only starts with the account');   // the shape an owner's own computer has
  stamped('acct-ex-0', 'newer key', 1);
  stamped('acct-ex-0', 'old key');
  await settle();
  assert.deepStrictEqual(shown(h), ['stamp that only starts with the account', 'newer key']);
});

test('#5191: the account recorded at the pin is what names a revoked member, whatever the revoke\'s answer carries', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  for (const pinAccounts of [true, false]) {
    const id = 'proj-5191-pinacct-' + pinAccounts;
    const tag = 'pa' + pinAccounts;
    const { h, edges, stamped } = await stampedRoom(id, tag, 2, [], { pinAccounts });
    // The revoke's answer carries no account at all.
    h.edges = edges([0], false);
    assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
    stamped('acct-' + tag + '-0', 'revoked, old key');
    await settle();
    // A room pinned before #5191 has no account on the peer: with none in the answer either, nothing can
    // name the member, and its old key opens in the grace as it did before (the stated residual).
    assert.deepStrictEqual(shown(h), pinAccounts ? [] : ['revoked, old key'], 'pinAccounts=' + pinAccounts);
  }
});

test('#5191: a room pinned before #5191 takes the revoked account from the revoke\'s own answer', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-legacy';
  const { h, edges, stamped } = await stampedRoom(id, 'lg', 2, [], { pinAccounts: false });
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  stamped('acct-lg-0', 'revoked, old key');
  stamped('acct-lg-1', 'remaining, old key');
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining, old key']);
});

test('#5191: a restarted owner board still refuses the revoked member: the accounts are in the rooms file', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-rsacct';
  const { edges, room } = await stampedRoom(id, 'ra', 2);
  const h0 = { edges: edges([0]) };
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), async () => ({ ok: true, data: { as_owner: h0.edges, as_member: [] } })), true);
  const h = harness({ edges: edges([0]) });   // a fresh seat manager reading the rooms file
  await fedseats.ensure(id);
  const seat = h.spawned[0];
  say(seat, { event: 'connected', room, expires_at: 9 });
  await settle();
  const old = (member, text) => say(seat, { event: 'message', member, data: fedseal.seal(fedseal.roomState(id).keys[0], 0, room, { from: 'Guest', kind: 'person', text }, Date.now()) });
  t.mock.timers.tick(10 * 1000);
  old('acct-ra-0', 'revoked, after the restart');
  old('acct-ra-1', 'remaining, in the grace');
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining, in the grace']);
});

test('#5191: a kept member whose account cannot be named stops the rotation recording any account', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  // Pinned before #5191 (no account on the peers), one account on both edges, and the revoke's answer
  // lists only the revoked edge: the kept peer might be the same account, so nothing is recorded.
  const id = 'proj-5191-unnamed';
  const { h, edges, stamped } = await stampedRoom(id, 'un', 2, ['acct-two', 'acct-two'], { pinAccounts: false });
  h.edges = edges([0]).slice(0, 1);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  assert.deepStrictEqual(fedseal.roomState(id).revokedAccounts, {});
  stamped('acct-two', 'the kept edge, in flight');
  await settle();
  assert.deepStrictEqual(shown(h), ['the kept edge, in flight']);
});

test('#5191: a remove whose own check fails still makes the next post ask again, not reuse the answer from before it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-rmfail';
  const { h, edges, stamped } = await stampedRoom(id, 'rf', 2);
  t.mock.timers.tick(20 * 1000);
  stamped('acct-rf-1', 'before');   // warms the Mac's shared answer while both are members
  await settle();
  h.edges = null;   // the remove's own check: Kosmos+ does not answer
  assert.strictEqual(await fedseats.afterRemove(id), false);
  h.edges = edges([0]);
  stamped('acct-rf-0', 'revoked');
  await settle();
  assert.deepStrictEqual(shown(h), ['before'], 'the post was judged on the answer from before the remove');
  assert.strictEqual(fedseal.roomState(id).epoch, 1);
});

test('#5191: an account id that is an Object prototype name is recorded and refused like any other', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-proto';
  const { h, edges, stamped } = await stampedRoom(id, 'pr', 2, ['__proto__']);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  assert.ok(Object.prototype.hasOwnProperty.call(fedseal.roomState(id).revokedAccounts, '__proto__'));
  stamped('__proto__', 'revoked');
  stamped('acct-pr-1', 'remaining');
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining']);
});

test('#5191: a check already out when this screen removes someone does not release a post that arrived after the remove', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  t.after(() => harness());   // put the shared harness back for later tests, even if an assertion fails
  let edges = [];
  const calls = [];
  const recorded = [];
  let seat = null;
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: () => { seat = fakeChild(); return seat; },
    macRequest: () => { const snap = JSON.parse(JSON.stringify(edges)); let res; const p = new Promise((r) => { res = r; }); calls.push({ go: () => res({ ok: true, data: { as_owner: snap, as_member: [] } }) }); return p; },
    recordExternal: (pid, m) => recorded.push(m.text), onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    projectCreatedAt: () => undefined, note: () => {},
  });
  const answerAll = async () => { while (calls.length) { calls.shift().go(); await settle(); } };
  const id = 'proj-5191-rmflight'; const ref = 'ref-rmf'; const room = 'room-rmf';
  federation.recordLink(id, { role: 'owner', ref });
  const invs = [newInvite('if-0'), newInvite('if-1')];
  for (const [j, inv] of invs.entries()) {
    fedseal.stashInvite(ref, inv);
    edges.push({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite, member_account_id: 'acct-if-' + j });
  }
  const p = fedseats.ensure(id); await settle(); await answerAll(); await p; await settle();
  say(seat, { event: 'connected', room, expires_at: 9 }); await settle();
  for (const inv of invs) { say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) }); await settle(); await answerAll(); }
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, 2, 'fixture: both pinned');
  const post = (member, text) => say(seat, { event: 'message', member, data: fedseal.seal(fedseal.roomState(id).keys[0], 0, room, { from: 'G', kind: 'person', text }, Date.now()) });
  t.mock.timers.tick(20 * 1000);
  post('acct-if-1', 'before the remove');   // held; its check asks while both are members, and stays out
  await settle();
  const before = calls.shift(); assert.ok(before, 'fixture: the post asked a check');
  t.mock.timers.tick(1000);
  edges = edges.map((e, j) => j === 0 ? Object.assign({}, e, { status: 'revoked' }) : e);
  const removed = fedseats.afterRemove(id);
  await settle();
  t.mock.timers.tick(1000);
  post('acct-if-0', 'revoked, after the remove');
  await settle();
  before.go(); await settle(); await settle();   // the answer from before the remove arrives
  assert.deepStrictEqual(recorded, ['before the remove'], 'an answer asked before the remove released a post that arrived after it');
  await answerAll();
  assert.strictEqual(await removed, true);
  await settle();
  assert.deepStrictEqual(recorded, ['before the remove'], 'the revoked member\'s post was shown');
});

test('#5191: the remove\'s own check counts as after the remove, though both fall in one millisecond', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });   // Date is frozen: one millisecond throughout
  const id = 'proj-5191-samems';
  const { h, edges, stamped } = await stampedRoom(id, 'ms', 2);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.afterRemove(id), true);
  const asked = h.asked;
  stamped('acct-ms-1', 'remaining, just after the remove', 1);
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining, just after the remove'], 'the post was not shown at once');
  assert.strictEqual(h.asked, asked, 'the remove\'s own check was taken as older than the remove, and the post waited for another');
});

test('#5191: a pass answer asked before a remove does not count as after it when the clock steps back between them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  t.after(() => harness());
  let edges = [];
  const calls = [];
  const recorded = [];
  let seat = null;
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: () => { seat = fakeChild(); return seat; },
    macRequest: () => { const snap = JSON.parse(JSON.stringify(edges)); let res; const p = new Promise((r) => { res = r; }); calls.push({ go: () => res({ ok: true, data: { as_owner: snap, as_member: [] } }) }); return p; },
    recordExternal: (pid, m) => recorded.push(m.text), onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    projectCreatedAt: () => undefined, note: () => {},
  });
  const answerAll = async () => { while (calls.length) { calls.shift().go(); await settle(); } };
  const id = 'proj-5191-clockback'; const ref = 'ref-cb'; const room = 'room-cb';
  federation.recordLink(id, { role: 'owner', ref });
  const invs = [newInvite('cb-0'), newInvite('cb-1')];
  for (const [j, inv] of invs.entries()) {
    fedseal.stashInvite(ref, inv);
    edges.push({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite, member_account_id: 'acct-cb-' + j });
  }
  const p = fedseats.ensure(id); await settle(); await answerAll(); await p; await settle();
  say(seat, { event: 'connected', room, expires_at: 9 }); await settle();
  for (const inv of invs) { say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) }); await settle(); await answerAll(); }
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, 2, 'fixture: both pinned');
  t.mock.timers.tick(20 * 1000);
  const pass = fedseats.ensureAll(); await settle();
  const passAsk = calls.shift(); assert.ok(passAsk, 'fixture: the pass asked for edges');
  assert.strictEqual(calls.length, 0, 'fixture: only the pass asked');
  t.mock.timers.setTime(Date.now() - 60 * 1000);   // the clock is corrected backwards after the pass asked
  edges = edges.map((e, j) => j === 0 ? Object.assign({}, e, { status: 'revoked' }) : e);
  const removed = fedseats.afterRemove(id); await settle();
  say(seat, { event: 'message', member: 'acct-cb-0', data: fedseal.seal(fedseal.roomState(id).keys[0], 0, room, { from: 'G', kind: 'person', text: 'revoked, after the remove' }, Date.now()) });
  await settle();
  passAsk.go(); await settle(); await settle();   // the pass's answer, asked before the remove, arrives
  assert.deepStrictEqual(recorded, [], 'a pass answer asked before the remove released a post that arrived after it');
  await answerAll(); await pass; await removed; await settle();
  assert.deepStrictEqual(recorded, [], 'the revoked member\'s post was shown');
});

test('#5191: a post that arrives after a remove stays held under an older answer though the clock steps back in between', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  t.after(() => harness());
  let edges = [];
  const calls = [];
  const recorded = [];
  let seat = null;
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: () => { seat = fakeChild(); return seat; },
    macRequest: () => { const snap = JSON.parse(JSON.stringify(edges)); let res; const p = new Promise((r) => { res = r; }); calls.push({ go: () => res({ ok: true, data: { as_owner: snap, as_member: [] } }) }); return p; },
    recordExternal: (pid, m) => recorded.push(m.text), onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    projectCreatedAt: () => undefined, note: () => {},
  });
  const answerAll = async () => { while (calls.length) { calls.shift().go(); await settle(); } };
  const id = 'proj-5191-postback'; const ref = 'ref-pb'; const room = 'room-pb';
  federation.recordLink(id, { role: 'owner', ref });
  const invs = [newInvite('pb-0'), newInvite('pb-1')];
  for (const [j, inv] of invs.entries()) {
    fedseal.stashInvite(ref, inv);
    edges.push({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite, member_account_id: 'acct-pb-' + j });
  }
  const p = fedseats.ensure(id); await settle(); await answerAll(); await p; await settle();
  say(seat, { event: 'connected', room, expires_at: 9 }); await settle();
  for (const inv of invs) { say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) }); await settle(); await answerAll(); }
  const post = (member, text) => say(seat, { event: 'message', member, data: fedseal.seal(fedseal.roomState(id).keys[0], 0, room, { from: 'G', kind: 'person', text }, Date.now()) });
  t.mock.timers.tick(20 * 1000);
  post('acct-pb-1', 'before the remove');   // held; its check is asked now and stays out
  await settle();
  const before = calls.shift(); assert.ok(before, 'fixture: the post asked a check');
  edges = edges.map((e, j) => j === 0 ? Object.assign({}, e, { status: 'revoked' }) : e);
  const removed = fedseats.afterRemove(id); await settle();
  t.mock.timers.setTime(Date.now() - 60 * 1000);   // the clock is corrected backwards after the remove
  post('acct-pb-0', 'revoked, after the remove');
  await settle();
  before.go(); await settle(); await settle();   // the answer from before the remove arrives
  assert.deepStrictEqual(recorded, ['before the remove'], 'an answer asked before the remove released a post that arrived after it');
  await answerAll(); await removed; await settle();
  assert.deepStrictEqual(recorded, ['before the remove'], 'the revoked member\'s post was shown');
});

test('#5191: the remove\'s own check counts as after the remove on a timer too coarse to tell them apart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-coarse';
  const { h, edges, stamped } = await stampedRoom(id, 'co', 2);
  h.edges = edges([0]);
  const real = process.hrtime.bigint;
  process.hrtime.bigint = () => 5n;   // every monotonic read in the remove returns the same value
  let rotated;
  try { rotated = await fedseats.afterRemove(id); } finally { process.hrtime.bigint = real; }
  assert.strictEqual(rotated, true);
  const asked = h.asked;
  stamped('acct-co-1', 'remaining', 1);
  await settle();
  assert.deepStrictEqual(shown(h), ['remaining']);
  assert.strictEqual(h.asked, asked, 'the remove\'s own check was taken as older than the remove');
});

for (const coarse of [false, true]) test('#5191: a first remove\'s answer arriving after a second remove does not count as after the second' + (coarse ? ' (one timer reading for both removes)' : ''), async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  t.after(() => harness());
  let edges = [];
  const calls = [];
  const recorded = [];
  let seat = null;
  fedseats.stopAll();
  fedseats.configure({
    spawnSeat: () => { seat = fakeChild(); return seat; },
    macRequest: () => { const snap = JSON.parse(JSON.stringify(edges)); let res; const p = new Promise((r) => { res = r; }); calls.push({ go: () => res({ ok: true, data: { as_owner: snap, as_member: [] } }) }); return p; },
    recordExternal: (pid, m) => recorded.push(m.text), onStatus: () => {}, enrolled: () => true, projectExists: () => true,
    projectCreatedAt: () => undefined, note: () => {},
  });
  const answerAll = async () => { while (calls.length) { calls.shift().go(); await settle(); } };
  const id = 'proj-5191-tworm' + coarse; const ref = 'ref-tr' + coarse; const room = 'room-tr' + coarse;
  federation.recordLink(id, { role: 'owner', ref });
  const invs = [newInvite('tr' + coarse + '-0'), newInvite('tr' + coarse + '-1'), newInvite('tr' + coarse + '-2')];
  for (const [j, inv] of invs.entries()) {
    fedseal.stashInvite(ref, inv);
    edges.push({ id: 'edge-' + inv.invite, project_ref: ref, status: 'active', invite_id: inv.invite, member_account_id: 'acct-tr-' + j });
  }
  const p = fedseats.ensure(id); await settle(); await answerAll(); await p; await settle();
  say(seat, { event: 'connected', room, expires_at: 9 }); await settle();
  for (const inv of invs) { say(seat, { event: 'message', data: fedseal.helloFrame(inv.s, inv.code, fedseal.newKeyPair(), room) }); await settle(); await answerAll(); }
  assert.strictEqual(Object.keys(fedseal.roomState(id).peers).length, 3, 'fixture: three pinned');
  const revoke = (j) => { edges = edges.map((e, k) => k === j ? Object.assign({}, e, { status: 'revoked' }) : e); };
  t.mock.timers.tick(20 * 1000);
  const real = process.hrtime.bigint;
  if (coarse) process.hrtime.bigint = () => 5n;   // both removes read the same monotonic value
  let first, second, firstAsk;
  try {
    revoke(0);
    first = fedseats.afterRemove(id); await settle();
    firstAsk = calls.shift(); assert.ok(firstAsk, 'fixture: the first remove asked');
    t.mock.timers.tick(1000);
    revoke(1);
    second = fedseats.afterRemove(id); await settle();
  } finally { process.hrtime.bigint = real; }
  t.mock.timers.tick(1000);
  say(seat, { event: 'message', member: 'acct-tr-1', data: fedseal.seal(fedseal.roomState(id).keys[0], 0, room, { from: 'G', kind: 'person', text: 'second removed, after its remove' }, Date.now()) });
  await settle();
  firstAsk.go(); await settle(); await settle();   // the first remove's answer: it does not know of the second
  assert.deepStrictEqual(recorded, [], 'the first remove\'s answer released a post that arrived after the second remove');
  await answerAll(); await first; await second; await settle();
  assert.deepStrictEqual(recorded, [], 'the second removed member\'s post was shown');
  assert.deepStrictEqual(fedseal.roomState(id).revokedAccounts, { 'acct-tr-0': 0, 'acct-tr-1': 1 }, 'both removes recorded, each at the key it held');
});

test('#5191: a revoked member\'s stamped post is refused before it can take a held place or ask Kosmos+', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-11T15:00:00Z') });
  const id = 'proj-5191-noheld';
  const { h, edges, stamped } = await stampedRoom(id, 'nh', 2);
  h.edges = edges([0]);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  t.mock.timers.tick(20 * 1000);   // the room's last check is now older than 15 s: a post would be held for one
  const asked = h.asked;
  stamped('acct-nh-0', 'revoked');
  await settle();
  assert.strictEqual(h.asked, asked, 'a revoked member\'s post was held and asked Kosmos+ for a check');
  assert.deepStrictEqual(shown(h), []);
});


test('#8625: a blocked sender is dropped before the room budget, so their flood does not stop anyone else being kept', async () => {
  federation.recordLink('proj-blk', { role: 'member', edge_id: 'edge-blk' });
  const h = harness({ isBlocked: (member) => String(member).split(':')[0] === 'acctX' });
  await fedseats.ensure('proj-blk');
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 10; i++) {
    fedseats.onEvent('proj-blk', JSON.stringify({ event: 'message', member: 'acctX:mac', data: { from: 'Flood', text: 'spam ' + i } }));
  }
  fedseats.onEvent('proj-blk', JSON.stringify({ event: 'message', member: 'acctY', data: { from: 'Bea', text: 'still here' } }));
  const kept = h.recorded.filter((r) => r.projectId === 'proj-blk');
  assert.deepStrictEqual(kept.map((r) => r.from), ['Bea'], 'nothing from the blocked sender, and Bea is not cut off by their flood');
  assert.strictEqual(h.notes.filter((n) => n.projectId === 'proj-blk').length, 0, 'no "sent more than Kosmos keeps" note from a blocked flood');
});

test('#8625 CONTROL: unwired (no isBlocked), the same flood spends the minute budget and cuts the next sender off', async () => {
  federation.recordLink('proj-blk2', { role: 'member', edge_id: 'edge-blk2' });
  const h = harness();
  await fedseats.ensure('proj-blk2');
  for (let i = 0; i < fedseats.INBOUND_PER_WINDOW + 10; i++) {
    fedseats.onEvent('proj-blk2', JSON.stringify({ event: 'message', member: 'acctX:mac', data: { from: 'Flood', text: 'spam ' + i } }));
  }
  fedseats.onEvent('proj-blk2', JSON.stringify({ event: 'message', member: 'acctY', data: { from: 'Bea', text: 'still here' } }));
  const kept = h.recorded.filter((r) => r.projectId === 'proj-blk2');
  assert.strictEqual(kept.some((r) => r.from === 'Bea'), false, 'without the early drop, Bea is cut off by the flood');
});

// ---- kosmos#9765: an owner's own post right after a remove waits for the new key ----

/** The frames a seat wrote after `from` that open under `keys`, as their texts. */
const openedTexts = (seat, from, keys, room) => lines(seat).slice(from).map((f) => { try { return fedseal.open(keys, room, f); } catch { return null; } }).filter(Boolean).map((o) => o.m.text);
const ownerPost = (id, text) => fedseats.post(id, { from: 'Owner', kind: 'person', text });

test('kosmos#9765: an owner\'s post while the remove\'s check is out is held, then goes under the new key only', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-hold';
  const { h, seat, room, revoke } = await pinnedRoom(id, 'oh', 2);
  const k0 = fedseal.roomState(id).keys[0];
  // Control: with no remove, an owner's post goes at once under the key it has.
  let from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'before the remove'), true);
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), ['before the remove'], 'fixture: the owner could not post before the remove');
  let go;
  h.gate = new Promise((r) => { go = r; });
  revoke(0);
  const removed = fedseats.afterRemove(id, 'edge-inv-oh-0');
  await settle();
  from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'right after the remove'), false);
  await settle();
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'the owner\'s post went under the key the removed member holds');
  assert.ok(h.notes.some((n) => /is held on this computer: this shared room is moving to a new key after a removal\. It is sent once the person or computer removed can no longer get this room.s keys/.test(n.text)), JSON.stringify(h.notes));
  h.gate = null;
  go();
  assert.strictEqual(await removed, true, 'the remove\'s check did not rotate the room');
  await settle();
  const st = fedseal.roomState(id);
  assert.strictEqual(st.epoch, 1);
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'the held post went under the old key');
  assert.deepStrictEqual(openedTexts(seat, from, { 1: st.keys[1] }, room), ['right after the remove'], 'the held post did not go under the new key once the room moved');
  from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'later'), true, 'a post after the rotation was held');
  assert.deepStrictEqual(openedTexts(seat, from, { 1: st.keys[1] }, room), ['later']);
});

test('kosmos#9765: a check that comes back without moving the room keeps the post held; the pass that moves it sends it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-norot';
  const { seat, room, revoke } = await pinnedRoom(id, 'on', 2);
  const k0 = fedseal.roomState(id).keys[0];
  // The coordinator answered the revoke but its edge list still says active: the check is made and rotates nothing.
  const removed = fedseats.afterRemove(id, 'edge-inv-on-0');
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'while the list lags'), false);
  assert.strictEqual(await removed, false, 'fixture: nothing was meant to rotate');
  await settle();
  assert.strictEqual(fedseal.roomState(id).epoch, 0);
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'a check that changed nothing let the post out under the old key');
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  ownerPost(id, 'after the move');   // a send flushes what is held ahead of it, in order
  await settle();
  const st = fedseal.roomState(id);
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), []);
  assert.deepStrictEqual(openedTexts(seat, from, { 1: st.keys[1] }, room), ['while the list lags', 'after the move'], 'the held post did not go, in order, once the room moved');
});

test('kosmos#9765: a remove whose check fails keeps the owner\'s post held, never sent under the old key', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-fail';
  const { h, seat, room, revoke } = await pinnedRoom(id, 'of', 2);
  const k0 = fedseal.roomState(id).keys[0];
  revoke(0);
  h.gate = Promise.reject(new Error('Kosmos+ is unreachable'));
  h.gate.catch(() => {});
  const removed = fedseats.afterRemove(id, 'edge-inv-of-0');
  await settle();
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'while it cannot check'), false);
  assert.strictEqual(await removed, false, 'fixture: the check was meant to fail');
  await settle();
  assert.strictEqual(fedseal.roomState(id).epoch, 0, 'fixture: the room was not meant to rotate');
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'an owner\'s post went under the old key when the check after the remove failed');
});

test('kosmos#9765: removing someone not pinned holds nothing back, and a hello that pins them later is held for', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-never';
  const { h, seat, room } = await pinnedRoom(id, 'nv', 1);
  const k0 = fedseal.roomState(id).keys[0];
  h.gate = new Promise(() => {});   // the check stays out for the whole test
  fedseats.afterRemove(id, 'edge-late');
  await settle();
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'nobody removed holds the key'), true);
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), ['nobody removed holds the key']);
  // A hello already in flight at the remove (its edges answer asked before the revoke) pins them a moment later.
  const st = fedseal.roomState(id);
  fedseal.setRoomState(id, Object.assign({}, st, { peers: Object.assign({}, st.peers, { [fedseal.newKeyPair().pub]: { edge: 'edge-late', invite: 'inv-late' } }) }));
  const after = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'after the late pin'), false, 'a removed member pinned after the remove was not held for');
  assert.deepStrictEqual(openedTexts(seat, after, { 0: k0 }, room), [], 'a post went under the key the late-pinned removed member was sent');
});

test('kosmos#9765: a rotation for someone else, while the removed member is still pinned, does not release the post', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-other';
  const { seat, room, revoke } = await pinnedRoom(id, 'ou', 3);
  const k0 = fedseal.roomState(id).keys[0];
  // Member 0 is removed, but the coordinator's list still shows it active: its check rotates nothing.
  assert.strictEqual(await fedseats.afterRemove(id, 'edge-inv-ou-0'), false, 'fixture: nothing was meant to rotate');
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'while member 0 is still pinned'), false);
  // Member 1 goes instead: the room moves to epoch 1, and member 0, still pinned, is sent that key too.
  revoke(1);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  const mid = fedseal.roomState(id);
  assert.strictEqual(mid.epoch, 1);
  assert.ok(Object.values(mid.peers).some((p) => p.edge === 'edge-inv-ou-0'), 'fixture: member 0 was meant to stay pinned');
  ownerPost(id, 'still while pinned');
  await settle();
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0, 1: mid.keys[1] }, room).length, 0, 'a post went under a key the removed member was sent');
  // Now the list catches up: member 0 is dropped, and both posts go, in order, under a key it was never sent.
  revoke(0);
  assert.strictEqual(await fedseats.rotateForRevoked(id, federation.linkFor(id), null), true);
  ownerPost(id, 'after member 0 is out');
  await settle();
  const st = fedseal.roomState(id);
  assert.strictEqual(st.epoch, 2);
  assert.deepStrictEqual(openedTexts(seat, from, { 1: mid.keys[1] }, room), [], 'a held post went under the epoch-1 key member 0 holds');
  assert.deepStrictEqual(openedTexts(seat, from, { 2: st.keys[2] }, room), ['while member 0 is still pinned', 'still while pinned', 'after member 0 is out']);
});

test('kosmos#9765: a seat replaced while the removed member is still pinned keeps the hold', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-reseat';
  const { h, room } = await pinnedRoom(id, 'rs', 2);
  const k0 = fedseal.roomState(id).keys[0];
  // The list lags: the remove's check rotates nothing, and member 0 stays pinned.
  assert.strictEqual(await fedseats.afterRemove(id, 'edge-inv-rs-0'), false, 'fixture: nothing was meant to rotate');
  // The seat is replaced (contact stopped and started again).
  fedseats.stop(id);
  await fedseats.ensure(id);
  const fresh = h.spawned[h.spawned.length - 1];
  assert.notStrictEqual(fresh, h.spawned[0], 'fixture: the seat was meant to be replaced');
  say(fresh, { event: 'connected', room, expires_at: 9 });
  await settle();
  assert.strictEqual(ownerPost(id, 'through the new seat'), false, 'the new seat sent while the removed member was still pinned');
  assert.deepStrictEqual(openedTexts(fresh, 0, { 0: k0 }, room), [], 'a post went under the key the removed member holds');
});

test('kosmos#9765: a remove made while the rooms record cannot be read still holds the owner\'s posts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-unread';
  const { h, seat, room } = await pinnedRoom(id, 'ur', 2);
  const k0 = fedseal.roomState(id).keys[0];
  h.gate = new Promise(() => {});   // the remove's check stays out
  const load = t.mock.method(fedseal, 'roomState', () => { throw new Error('EIO'); });
  fedseats.afterRemove(id, 'edge-inv-ur-0');
  load.mock.restore();
  await settle();
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'after an unreadable moment'), false, 'a remove made while the record could not be read held nothing');
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'a post went under the key the removed member holds');
});

test('kosmos#9765: a remove made while the links record cannot be read still holds the owner\'s posts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-nolink';
  const { seat, room } = await pinnedRoom(id, 'nl', 2);
  const k0 = fedseal.roomState(id).keys[0];
  const links = t.mock.method(federation, 'linkFor', () => { throw new Error('EIO'); });
  assert.strictEqual(await fedseats.afterRemove(id, 'edge-inv-nl-0'), false, 'fixture: the remove\'s check was meant to be skipped');
  links.mock.restore();
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'once the links read again'), false, 'a remove made while the links record could not be read held nothing');
  assert.deepStrictEqual(openedTexts(seat, from, { 0: k0 }, room), [], 'a post went under the key the removed member holds');
});

test('kosmos#9765: a project unshared drops its removal holds, so sharing it again starts clean', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T04:00:00Z') });
  const id = 'proj-9765-unshare';
  const { h } = await pinnedRoom(id, 'us', 2);
  h.gate = new Promise(() => {});
  fedseats.afterRemove(id, 'edge-inv-us-0');
  await settle();
  assert.strictEqual(ownerPost(id, 'held'), false, 'fixture: the post was meant to be held');
  federation.forgetLink(id);
  fedseats.stop(id);
  // Shared again under the same id, the same member pinned again (a new room record from the same invites).
  const { seat, room } = await pinnedRoom(id, 'us', 2);
  const k = fedseal.roomState(id);
  const from = lines(seat).length;
  assert.strictEqual(ownerPost(id, 'shared again'), true, 'a hold from before the unshare held a post after sharing again');
  assert.deepStrictEqual(openedTexts(seat, from, { [k.epoch]: k.keys[k.epoch] }, room), ['shared again']);
});
