'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#4649: the code that lets another computer of the same account join a project's room.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-owncode-4649-'));
process.env.AGENT_WORKFORCE_DATA = ROOT;
const federation = require('./federation');
const remote = require('./remote');
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

test('an own code round-trips the project ref and name, and makes the owner link when there is none', () => {
  const code = federation.ownCode('proj-a', 'Weekend plans', 'study');
  assert.ok(code.startsWith(federation.OWN_PREFIX));
  const link = federation.linkFor('proj-a');
  assert.equal(link.role, 'owner', 'a project never shared becomes the owner of its room');
  assert.equal(link.selfShared, true, 'and is marked shared with this account\'s other computers');
  // An owner of a sealed guest room keeps its ref and gains the mark.
  federation.recordLink('proj-g', { role: 'owner', ref: 'ref-g' });
  require('./fedseal').stashInvite('ref-g', { s: 'G'.repeat(43), code: 'CODEG', invite: 'inv-g' });
  require('./fedseal').setRoomState('proj-g', { role: 'owner', peers: {}, epoch: 0, keys: { 0: 'g'.repeat(43) } });
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-g', 'G', 'study')).ref, 'ref-g');
  assert.equal(federation.linkFor('proj-g').selfShared, true);
  // kosmos-relay#998: an owner room with guests invited before invites were sealed is not shared with own computers:
  // sealing it would lock the guests out, sharing it again would leave them behind.
  federation.recordLink('proj-g-old', { role: 'owner', ref: 'ref-g-old' });
  assert.equal(federation.ownCodeRefusal('proj-g-old'), 'guests-before-sealing');
  assert.equal(federation.ownCode('proj-g-old', 'G', 'study'), null);
  assert.equal(federation.ownCode('proj-g-old', 'G', 'study', { again: true }), null);
  assert.deepEqual(federation.linkFor('proj-g-old'), { role: 'owner', ref: 'ref-g-old' }, 'nothing changed');
  assert.equal(require('./fedseal').roomState('proj-g-old'), null, 'and no key was made under the guests');
  // A room sealed by its first invite (the seal is stashed before the owner link is written, fedmembers inviteNow)
  // carries no sealed flag on the link: it is sealed by its ref, and makes a code.
  const fedseal = require('./fedseal');
  federation.recordLink('proj-inv-order', { role: 'owner', ref: 'ref-inv-order' });
  fedseal.stashInvite('ref-inv-order', { s: 'H'.repeat(43), code: 'CODEH', invite: 'inv-h' });
  assert.equal(federation.ownCodeRefusal('proj-inv-order'), 'sealed-waiting', 'sealed, by its ref alone, and keyless here');
  fedseal.setRoomState('proj-inv-order', { role: 'owner', peers: {}, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  assert.equal(federation.ownCodeRefusal('proj-inv-order'), null);
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-inv-order', 'H', 'study')).ref, 'ref-inv-order');
  // A sealed room with guests seated whose key this computer lost: no new key under them.
  federation.recordLink('proj-lostkey', { role: 'owner', ref: 'ref-lostkey', sealed: true });
  fedseal.setRoomState('proj-lostkey', { role: 'owner', peers: { guest1: { pub: 'x' } }, epoch: 3, keys: {} });
  assert.equal(federation.ownCodeRefusal('proj-lostkey'), 'sealed-waiting');
  assert.equal(federation.ownCode('proj-lostkey', 'L', 'study'), null);
  assert.deepEqual(fedseal.roomState('proj-lostkey').keys, {}, 'no key was made');
  assert.deepEqual(federation.parseOwnCode('  ' + code + '\n'), { ref: link.ref, name: 'Weekend plans', from: 'study', sealed: true, v: 2 });
  // kosmos-relay#998: sealed from the first share, its key on this computer before the link says shared.
  assert.deepEqual([link.sealedOwn, link.sealed], [true, true]);
  assert.ok(require('./fedseal').roomState('proj-a').keys[require('./fedseal').roomState('proj-a').epoch], 'the room has its key');
  // Asking again gives the same ref: one room per project.
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-a', 'Weekend plans', 'study')).ref, link.ref);
});

test('a project joined from someone else cannot hand out an own code', () => {
  federation.recordLink('proj-m', { role: 'member', edge_id: 'edge-1' });
  assert.equal(federation.ownCode('proj-m', 'Theirs', 'study'), null);
});

test('anything that is not a well-formed own code is refused', () => {
  const enc = (o) => federation.OWN_PREFIX + Buffer.from(JSON.stringify(o)).toString('base64url');
  for (const bad of [
    '', 'abc.def', 'kosmos-own:', 'kosmos-own:%%%', enc({ v: 4, ref: 'r', name: 'n', from: 'study' }), enc({ v: 3, ref: 'r', name: 'n', from: 'study', sealed: true }), enc({ v: 3, ref: 'r', name: 'n' }),
    enc({ v: 2, ref: 'r', name: 'n', from: 'study' }), enc({ v: 2, ref: 'r', name: 'n', from: 'study', sealed: 'yes' }), enc({ v: 2, ref: 'r', name: 'n', sealed: true }), enc({ v: 1, ref: 'r', name: 'n', from: 'Not A Name' }), enc({ v: 1, ref: 'r', name: 'n', from: '-x' }),
    enc({ v: 1, ref: 'r', name: 'n', from: 7 }), enc({ v: 1, ref: 'r', name: 'n', from: null }),
    enc({ v: 1, ref: '', name: 'n' }), enc({ v: 1, ref: 'x'.repeat(129), name: 'n' }),
    enc({ v: 1, ref: 'r', name: '   ' }), enc({ v: 1, ref: 'r' }), null, 42,
  ]) assert.equal(federation.parseOwnCode(bad), null, JSON.stringify(bad));
  // A code made before #4699 named no computer: it still parses (so verify can say why it is refused), with from null.
  assert.deepEqual(federation.parseOwnCode(enc({ v: 1, ref: 'r1', name: 'N' })), { ref: 'r1', name: 'N', from: null, sealed: false, v: 1 });
  assert.deepEqual(federation.parseOwnCode(enc({ v: 1, ref: 'r1', name: 'N', from: 'study' })), { ref: 'r1', name: 'N', from: 'study', sealed: false, v: 1 });
  // kosmos-relay#998: every code made is a sealed room's (version 2); versions 1 and 3 are never made.
  federation.recordLink('proj-fmt', { role: 'owner', ref: 'ref-fmt', selfShared: true, sealedOwn: true, sealed: true });
  const made = federation.ownCode('proj-fmt', 'Format', 'study');
  assert.deepEqual(JSON.parse(Buffer.from(made.slice(federation.OWN_PREFIX.length), 'base64url').toString('utf8')), { v: 2, ref: 'ref-fmt', from: 'study', name: 'Format', sealed: true });
});

test('the seat arguments: --own-project for an own room, --edge otherwise, never both', () => {
  const own = remote.fedSeatArgs({ own: 'ref-9' });
  assert.equal(own[own.indexOf('--own-project') + 1], 'ref-9');
  assert.ok(!own.includes('--edge'));
  const edge = remote.fedSeatArgs('edge-9');
  assert.equal(edge[edge.indexOf('--edge') + 1], 'edge-9');
  assert.ok(!edge.includes('--own-project'));
  assert.equal(own[0], 'fed-room');
});

test('kosmos-relay#998: a room sealed for guests makes a code only while this computer holds its key, never a key of its own', () => {
  const fedseal = require('./fedseal');
  federation.recordLink('proj-s', { role: 'owner', ref: 'ref-s' });
  fedseal.stashInvite('ref-s', { s: 'A'.repeat(43), code: 'CODE1', invite: 'inv-1' });
  assert.equal(federation.ownCodeRefusal('proj-s'), 'sealed-waiting', 'no guest has brought the key yet: no key is made here');
  assert.equal(federation.ownCode('proj-s', 'Sealed', 'study'), null);
  assert.equal(fedseal.roomState('proj-s'), null, 'nothing was made');
  fedseal.setRoomState('proj-s', { role: 'owner', peers: {}, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  const code = federation.ownCode('proj-s', 'Sealed', 'study');
  assert.deepEqual(federation.parseOwnCode(code), { ref: 'ref-s', name: 'Sealed', from: 'study', sealed: true, v: 2 });
  assert.equal(fedseal.roomState('proj-s').epoch, 0, 'the guests\' key is the one shared, not a new one');
  assert.deepEqual([federation.linkFor('proj-s').selfShared, federation.linkFor('proj-s').sealedOwn], [true, true]);
  // The room record lost: the link (marked by the invite) still says guests hold the key, so still no key is made.
  federation.recordLink('proj-s2', { role: 'owner', ref: 'ref-s2', sealed: true, guestsSealed: true });
  assert.equal(federation.ownCodeRefusal('proj-s2'), 'sealed-waiting');
  // Each sign of guests alone, on a room first shared with own computers (sealedOwn), its seal file lost.
  const realRef = fedseal.isSealedRef;
  fedseal.isSealedRef = () => false;
  try {
    federation.recordLink('proj-own-g', { role: 'owner', ref: 'ref-own-g', selfShared: true, sealedOwn: true, sealed: true, guestsSealed: true });
    assert.equal(federation.ownCodeRefusal('proj-own-g'), 'sealed-waiting', 'an invite was made: its guests hold the key');
    federation.recordLink('proj-own-p', { role: 'owner', ref: 'ref-own-p', selfShared: true, sealedOwn: true, sealed: true });
    fedseal.setRoomState('proj-own-p', { role: 'owner', peers: { guest1: { pub: 'x' } }, epoch: 7, keys: {} });
    assert.equal(federation.ownCodeRefusal('proj-own-p'), 'sealed-waiting', 'a guest is seated');
    federation.recordLink('proj-own-n', { role: 'owner', ref: 'ref-own-n', selfShared: true, sealedOwn: true, sealed: true });
    assert.equal(federation.ownCodeRefusal('proj-own-n'), null, 'CONTROL: no sign of guests, so the key may be made again');
  } finally { fedseal.isSealedRef = realRef; }
  assert.equal(federation.ownCodeRefusal('proj-m'), 'guest');
  assert.equal(federation.ownCodeRefusal('proj-new'), null);
});

test('#4658: a computer joined by own code makes a sealed code once it was let in, none before, and none when its record cannot be read', () => {
  const fedseal = require('./fedseal');
  federation.recordLink('proj-self-s', { role: 'self', ref: 'ref-self-s', sealed: true });
  fedseal.setRoomState('proj-self-s', { role: 'member', ownComputer: true, keys: {} });
  assert.equal(federation.ownCodeRefusal('proj-self-s'), 'sealed-not-in', 'not let in yet: it holds no key');
  assert.equal(federation.ownCode('proj-self-s', 'S', 'laptop'), null);
  fedseal.setRoomState('proj-self-s', { role: 'member', ownComputer: true, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-self-s', 'S', 'laptop')).sealed, true);
  // kosmos-relay#998: one that joined a room shared before sealing makes no code at all.
  federation.recordLink('proj-self-u', { role: 'self', ref: 'ref-self-u', letIn: true });
  assert.equal(federation.ownCodeRefusal('proj-self-u'), 'before-sealing-other');
  assert.equal(federation.ownCode('proj-self-u', 'U', 'laptop'), null);
  const real = fedseal.roomState;
  fedseal.roomState = () => { throw new Error('unreadable'); };
  try { assert.throws(() => federation.ownCode('proj-self-s', 'S', 'laptop'), /unreadable/, 'no code rather than one that might be wrong'); }
  finally { fedseal.roomState = real; }
});

test('an own code always fits under the parse cap, cutting a long name by whole characters', () => {
  // JSON writes a control character as six bytes, so 200 of them overflow the cap uncut.
  const code = federation.ownCode('proj-ctl', 'A' + '\u0007'.repeat(199), 'study');
  const got = federation.parseOwnCode(code);
  assert.ok(got, 'the code parses (length ' + code.length + ')');
  assert.ok(got.name.startsWith('A') && got.name.length < 200, 'the name was cut to fit: ' + got.name.length);
});

test('an invite is refused for a project shared with this account\'s other computers BEFORE sealing (sealing would lock them out; #4658)', async () => {
  federation.recordLink('proj-ss', { role: 'owner', ref: 'ref-ss', selfShared: true });
  let called = 0;
  const stub = { macRequest: async () => { called += 1; return { ok: true, data: { code: 'C', expires_at: 1, invite_id: 'i' } }; } };
  const out = await federation.invite(stub, { project_ref: 'ref-ss', project_name: 'Mine', invited_kind: 'person' });
  assert.equal(out.status, 409);
  assert.equal(out.body.reason, 'self-shared');
  assert.equal(called, 0, 'nothing was minted');
  assert.equal(require('./fedseal').isSealedRef('ref-ss'), false, 'the room was not sealed');
});

test('#4658: a lost seal file still reads as sealed from the links: the owner makes a NEWER key, never a version 1 code', () => {
  const fedseal = require('./fedseal');
  federation.recordLink('proj-lost-o', { role: 'owner', ref: 'ref-lost-o', selfShared: true, sealedOwn: true });
  const before = Math.floor(Date.now() / 1000);
  const code = federation.ownCode('proj-lost-o', 'L', 'study');
  assert.equal(federation.parseOwnCode(code).sealed, true);
  // Numbered by the time, so the computers holding the lost key see a newer one and ask again (fedseats ownRejoin).
  assert.ok(fedseal.roomState('proj-lost-o').epoch >= before, 'the new key is numbered after every earlier one');
  federation.recordLink('proj-lost-s', { role: 'self', ref: 'ref-lost-s', sealed: true });
  assert.equal(federation.ownCodeRefusal('proj-lost-s'), 'sealed-not-in');
  assert.equal(federation.ownCode('proj-lost-s', 'L', 'laptop'), null);
});

test('#4658: a sealing invite marks the owner link sealed, so a lost seal file still never makes a version 1 code', async () => {
  federation.recordLink('proj-inv-s', { role: 'owner', ref: 'ref-inv-s' });
  const stub = { macRequest: async () => ({ ok: true, data: { code: 'C8', expires_at: 1, invite_id: 'inv-8' } }) };
  const out = await federation.invite(stub, { project_ref: 'ref-inv-s', project_name: 'Mine', invited_kind: 'person' });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(federation.linkFor('proj-inv-s').sealed, true, 'the link remembers the seal');
  const fedseal = require('./fedseal');
  const realSealed = fedseal.isSealedRef;
  fedseal.isSealedRef = () => false;
  try {
    assert.equal(federation.ownCodeRefusal('proj-inv-s'), 'sealed-waiting', 'the link alone says guests hold the key');
    fedseal.setRoomState('proj-inv-s', { role: 'owner', peers: {}, epoch: 0, keys: { 0: fedseal.randomSecret() } });
    assert.equal(federation.parseOwnCode(federation.ownCode('proj-inv-s', 'Mine', 'study')).v, 2);
  }
  finally { fedseal.isSealedRef = realSealed; }
});

test('#4658: a room whose own computers all came in by a sealed code can still invite guests; one shared by a v 1 code cannot', async () => {
  const calls = [];
  const stub = { macRequest: async (m, r, b) => { calls.push(b); return { ok: true, data: { code: 'C3', expires_at: 1, invite_id: 'inv-3' } }; } };
  federation.recordLink('proj-so', { role: 'owner', ref: 'ref-so', selfShared: true, sealedOwn: true });
  const ok = await federation.invite(stub, { project_ref: 'ref-so', project_name: 'Mine', invited_kind: 'person' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(calls.length, 1);
  // CONTROL: the same room without sealedOwn (an own computer joined by a v 1 code, which knows nothing of sealing) is refused.
  federation.recordLink('proj-so1', { role: 'owner', ref: 'ref-so1', selfShared: true });
  const no = await federation.invite(stub, { project_ref: 'ref-so1', project_name: 'Mine', invited_kind: 'person' });
  assert.deepEqual([no.status, no.body.reason, calls.length], [409, 'self-shared', 1]);
});

test('kosmos-relay#998: a room shared before sealing makes no code; shared again it gets a NEW room, sealed, and may invite people', async () => {
  const fedseal = require('./fedseal');
  federation.recordLink('proj-old', { role: 'owner', ref: 'ref-old', selfShared: true, project_created: '2026-11-01T00:00:00.000Z' });
  assert.equal(federation.ownCodeRefusal('proj-old'), 'before-sealing');
  assert.equal(federation.ownCode('proj-old', 'Old', 'study'), null, 'no code into the old, unsealed room');
  assert.equal(federation.linkFor('proj-old').ref, 'ref-old', 'and nothing changed');
  const code = federation.ownCode('proj-old', 'Old', 'study', { again: true });
  const got = federation.parseOwnCode(code);
  assert.equal(got.sealed, true);
  assert.notEqual(got.ref, 'ref-old', 'a new room: nothing in the old one can follow');
  const link = federation.linkFor('proj-old');
  assert.deepEqual([link.ref, link.selfShared, link.sealedOwn, link.sealed, link.project_created], [got.ref, true, true, true, '2026-11-01T00:00:00.000Z']);
  assert.ok(fedseal.roomState('proj-old').keys[fedseal.roomState('proj-old').epoch], 'with its key');
  assert.equal(federation.ownCodeRefusal('proj-old'), null);
  // `again` on a room that is already sealed changes nothing.
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-old', 'Old', 'study', { again: true })).ref, got.ref);
  const stub = { macRequest: async () => ({ ok: true, data: { code: 'C', expires_at: 1, invite_id: 'i-old' } }) };
  assert.equal((await federation.invite(stub, { project_ref: got.ref, project_name: 'Old', invited_kind: 'person' })).status, 200, 'people can be invited to the new room');
});

test('an invite takes a project name over 128 bytes (the byte bound is for refs only)', async () => {
  const calls = [];
  const stub = { macRequest: async (method, route, body) => { calls.push(body); return { ok: true, data: { code: 'CODE2', expires_at: 1, invite_id: 'inv-2' } }; } };
  const name = '中'.repeat(60);   // 60 characters, 180 bytes: a legal project name
  const out = await federation.invite(stub, { project_ref: 'ref-cjk', project_name: name, invited_kind: 'person' });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(calls[0].project_name, name);
  const refTooLong = await federation.invite(stub, { project_ref: '中'.repeat(43), project_name: 'n', invited_kind: 'person' });
  assert.equal(refTooLong.status, 400, 'a ref over 128 bytes is still refused');
});

test('an own code\'s ref must look like a ref this board mints: it reaches the connector\'s command line', () => {
  const enc = (ref) => federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 1, ref, name: 'n' })).toString('base64url');
  for (const bad of ['--coordinator=https://x', '-abc', 'a b', 'a\u0007b', 'a/b', 'a=b'])
    assert.equal(federation.parseOwnCode(enc(bad)), null, JSON.stringify(bad));
  assert.ok(federation.parseOwnCode(enc('0b0c9f2e-1d2a-4c3b-9e8f-000000000001')), 'a UUID is a ref');
});

test('an invite is refused for a project this computer joined by own code (the same room)', async () => {
  federation.recordLink('proj-selfinv', { role: 'self', ref: 'ref-selfinv' });
  let called = 0;
  const stub = { macRequest: async () => { called += 1; return { ok: true, data: { code: 'C', expires_at: 1, invite_id: 'i' } }; } };
  const out = await federation.invite(stub, { project_ref: 'ref-selfinv', project_name: 'Mine', invited_kind: 'person' });
  assert.equal(out.status, 409);
  assert.equal(called, 0);
});

test('kosmos-relay#998: no own code while a room\'s first invite is still unsealed; once a guest brings the key, one is made', async () => {
  federation.recordLink('proj-race', { role: 'owner', ref: 'ref-race' });
  let during;
  const stub = { macRequest: async () => { during = federation.ownCode('proj-race', 'Race', 'study'); return { ok: true, data: { code: 'C', expires_at: 1, invite_id: 'i' } }; } };
  const out = await federation.invite(stub, { project_ref: 'ref-race', project_name: 'Race', invited_kind: 'person' });
  assert.equal(during, null, 'no code while nothing seals the room yet');
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const fedseal = require('./fedseal');
  assert.equal(fedseal.isSealedRef('ref-race'), true);
  assert.equal(federation.ownCodeRefusal('proj-race'), 'sealed-waiting', 'the guests\' key comes with the first guest');
  fedseal.setRoomState('proj-race', { role: 'owner', peers: {}, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  assert.equal(federation.parseOwnCode(federation.ownCode('proj-race', 'Race', 'study')).sealed, true);
  assert.equal(federation.linkFor('proj-race').sealedOwn, true);
});

test('an own-code verify with no way to ask about Kosmos Plus is refused (fails closed, like the own-code route)', async () => {
  const code = federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 1, ref: 'ref-noplus', name: 'N' })).toString('base64url');
  const out = await federation.verify({ macRequest: async () => ({ ok: false }) }, { code });
  assert.equal(out.status, 403, JSON.stringify(out.body));
  assert.equal(out.body.reason, 'not-plus');
});

/* kosmos#4699: an own code names the computer that made it, and verify accepts it only when that
   computer is on THIS computer's account. */
const ownCodeFrom = (from, ref) => federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 2, ref: ref || 'ref-4699', name: 'Shared', from, sealed: true })).toString('base64url');
const plusRemote = (answer) => {
  const calls = [];
  return { calls, kosmosPlus: () => true, COORDINATOR: () => 'https://login.kosmos.test', macRequest: async (method, route, body) => { calls.push([method, route, body]); return typeof answer === 'function' ? answer() : answer; } };
};
const LIST = (...names) => ({ ok: true, data: { computers: names.map((name) => ({ name, address: name + '.kosmos.test', this: false })) } });

test('#4699: a code without a maker is never made, and nothing is recorded for it', () => {
  for (const bad of [undefined, null, '', 'Not A Name', '-x', 'x'.repeat(64)]) {
    assert.equal(federation.ownCode('proj-nofrom', 'N', bad), null, JSON.stringify(bad));
  }
  assert.equal(federation.linkFor('proj-nofrom'), null, 'a refused code did not mark the project shared');
  assert.equal(federation.ownFromOf('Study.kosmosplus.com'), 'study');
  assert.equal(federation.ownFromOf(null), null);
  assert.equal(federation.ownFromOf('-bad.kosmosplus.com'), null);
});

test('kosmos-relay#998: a code from an older Kosmos (version 1 or 3, an unsealed room) is refused at verify; version 2 is the CONTROL', async () => {
  const remoteOk = plusRemote(LIST('attic', 'study'));
  const enc = (o) => federation.OWN_PREFIX + Buffer.from(JSON.stringify(o)).toString('base64url');
  for (const [v, ref] of [[1, 'ref-v1old'], [3, 'ref-v3old']]) {
    const out = await federation.verify(remoteOk, { code: enc({ v, ref, name: 'Shared', from: 'study' }) });
    assert.deepEqual([out.status, out.body.reason], [409, 'old-code'], 'version ' + v + ': ' + JSON.stringify(out.body));
    assert.match(out.body.error, /Update Kosmos on the computer that has the project/);
    assert.equal(federation.joinSnapshot('own:' + ref), null, 'nothing is held to join with');
  }
  const v2 = await federation.verify(remoteOk, { code: ownCodeFrom('study', 'ref-v2ok') });
  assert.equal(v2.status, 200, JSON.stringify(v2.body));
  assert.equal(federation.joinSnapshot('own:ref-v2ok').sealed, true, 'a version 2 join holds the room as sealed');
});

test('#4699: a code made on one of this account\'s computers is accepted, and the account list is what was asked', async () => {
  const remoteOk = plusRemote(LIST('attic', 'study'));
  const out = await federation.verify(remoteOk, { code: ownCodeFrom('study', 'ref-ok') });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.own, true);
  assert.deepEqual(remoteOk.calls, [['POST', '/v1/mac/account-computers', {}]], 'one signed read of this account\'s computers, and no invite redeemed');
});

test('#4699: the maker is matched on the label of each computer\'s ADDRESS, the way `from` was made, not on its name field', async () => {
  const list = { ok: true, data: { computers: [{ name: 'The Study Mac', address: 'study.kosmos.test', this: false }, { name: 'kitchen', address: 'pantry.kosmos.test', this: false }] } };
  assert.equal((await federation.verify(plusRemote(list), { code: ownCodeFrom('study', 'ref-label-1') })).status, 200, 'a display name that differs from the label refused the account\'s own code');
  const byName = await federation.verify(plusRemote(list), { code: ownCodeFrom('kitchen', 'ref-label-2') });
  assert.equal(byName.body.reason, 'other-account', 'a name field alone is not the computer\'s address');
});

test('#4699: a code from a computer that is not on this account is refused, and nothing is held for a join', async () => {
  const other = plusRemote(LIST('attic', 'kitchen'));
  const out = await federation.verify(other, { code: ownCodeFrom('study', 'ref-other') });
  assert.equal(out.status, 409, JSON.stringify(out.body));
  assert.equal(out.body.reason, 'other-account');
  assert.match(out.body.error, /not on this Kosmos\+ account/);
  assert.equal(federation.joinSnapshot('own:ref-other'), null, 'a refused code left a snapshot a join could use');
  // Control for "nothing is held": the same ref from an account computer IS accepted afterwards.
  const mine = await federation.verify(plusRemote(LIST('study')), { code: ownCodeFrom('study', 'ref-other') });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
});

test('#4699: when the account\'s computers cannot be read, the code is not accepted on trust', async () => {
  for (const answer of [{ ok: false, because: 'the tunnel is not running' }, { ok: true, data: {} }, () => { throw new Error('spawn failed'); }]) {
    const out = await federation.verify(plusRemote(answer), { code: ownCodeFrom('study', 'ref-unchecked') });
    assert.equal(out.status, 502, JSON.stringify(out.body));
    assert.equal(out.body.reason, 'unchecked');
    assert.match(out.body.error, /could not check/);
  }
});

test('#4699: a could-not-check refusal never shows a path or a route, and names what the person can do', async () => {
  // The refusal as the tunnel really prints it: `Error: ` first, and the coordinator's code in the brackets.
  const WAITING = 'Error: Kosmos+ refused this Mac: this computer is not allowed yet; allow it from your other computer first (HTTP 403 on /v1/mac/account-computers, code own_lineage)';
  // A refusal the person cannot act on: its words never reach the screen.
  const UNKNOWN = 'Error: Kosmos+ refused this Mac: unknown mac (HTTP 401 on /v1/mac/account-computers)';
  const cases = [
    [{ ok: false, because: 'this computer is not connected to Kosmos+' }, 'no-remote', /Sign in to Kosmos\+ again in Settings/],
    [() => { throw new Error('spawn /Users/someone/Kosmos/bin/kosmos-tunnel ENOENT'); }, 'unchecked', /Try again in a moment/],
    [{ ok: false, because: WAITING }, 'unchecked', /has not been allowed on your Kosmos\+ account yet.*press Allow there/],
    // The connector on Windows says "this computer" where the Mac's says "this Mac".
    [{ ok: false, because: WAITING.replace('refused this Mac: ', 'refused this computer: ') }, 'unchecked', /has not been allowed on your Kosmos\+ account yet/],
    // A list that names no computer could not be read: never "another account".
    [{ ok: true, data: { computers: [] } }, 'unchecked', /Try again in a moment/],
    [{ ok: true, data: { computers: [{ name: 'study' }] } }, 'unchecked', /Try again in a moment/],
    // A row that is not one label under the computers' domain is not one of this account's computers
    // (the rule the "Your computers" menu applies): it cannot make a code pass.
    [{ ok: true, data: { computers: [{ name: 'study', address: 'study.anything.example' }] } }, 'unchecked', /Try again in a moment/],
    // A connector older than the route can never sign it: updating helps, trying again does not.
    [{ ok: false, because: 'Error: mac-request does not sign POST "/v1/mac/account-computers"' }, 'unchecked', /too old to check this code\. Update Kosmos on this computer/],
    [{ ok: false, because: WAITING.replace(/^Error: /, '') }, 'unchecked', /has not been allowed on your Kosmos\+ account yet/],
    // It is the CODE that names this refusal: a coordinator that answers it with another status is still recognised.
    [{ ok: false, because: WAITING.replace('HTTP 403', 'HTTP 409') }, 'unchecked', /has not been allowed on your Kosmos\+ account yet/],
    [{ ok: false, because: UNKNOWN }, 'unchecked', /Try again in a moment/],
  ];
  for (const [answer, reason, words] of cases) {
    const out = await federation.verify(plusRemote(answer), { code: ownCodeFrom('study', 'ref-words') });
    assert.equal(out.body.reason, reason, JSON.stringify(out.body));
    assert.match(out.body.error, words, out.body.error);
    assert.doesNotMatch(out.body.error, /\/|HTTP \d|ENOENT|unknown mac|own_lineage/, 'a path, route, status or identifier reached the person: ' + out.body.error);
  }
  // A computer that is waiting to be allowed is not told to try again: retrying cannot allow it.
  const held = await federation.verify(plusRemote({ ok: false, because: WAITING }), { code: ownCodeFrom('study', 'ref-words') });
  assert.doesNotMatch(held.body.error, /Try again/);
});

test('#4699: only the account saying no forgets an earlier accepted check; a check that could not be made leaves it', async () => {
  const ok = await federation.verify(plusRemote(LIST('study')), { code: ownCodeFrom('study', 'ref-forget') });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(federation.joinSnapshot('own:ref-forget'), 'control: the accepted check is held');
  // A passing failure (the tunnel did not answer) is no verdict on the code: a join another tab started still works.
  const passing = await federation.verify(plusRemote({ ok: false, because: 'the tunnel is not running' }), { code: ownCodeFrom('study', 'ref-forget') });
  assert.equal(passing.body.reason, 'unchecked', JSON.stringify(passing.body));
  assert.ok(federation.joinSnapshot('own:ref-forget'), 'a check that could not be made threw away an accepted one');
  // The account's own answer, that the maker is not one of its computers, does forget it.
  const later = await federation.verify(plusRemote(LIST('den')), { code: ownCodeFrom('study', 'ref-forget') });
  assert.equal(later.body.reason, 'other-account');
  assert.equal(federation.joinSnapshot('own:ref-forget'), null, 'a refused check left the earlier one in place');
});

test('#4699: a Kosmos+ whose address computers cannot sit under says so, and never says to try again', async () => {
  // A developer's or a test service: localhost, an IP, a two-label host. No computer there has an address.
  for (const coordinator of ['http://localhost:8787', 'http://127.0.0.1:8787', 'https://kosmos.test', 'not a url']) {
    const remote = Object.assign(plusRemote(LIST('study')), { COORDINATOR: () => coordinator });
    const out = await federation.verify(remote, { code: ownCodeFrom('study', 'ref-nodomain') });
    assert.equal(out.status, 409, coordinator + ' ' + JSON.stringify(out.body));
    assert.equal(out.body.reason, 'unchecked');
    assert.match(out.body.error, /gives computers no address.*cannot be added here/, out.body.error);
    assert.doesNotMatch(out.body.error, /Try again|\//, out.body.error);
    assert.equal(federation.joinSnapshot('own:ref-nodomain'), null, 'an unchecked code left something to join with');
  }
  // Control: the same code and list under a three-label service is accepted.
  const fine = await federation.verify(plusRemote(LIST('study')), { code: ownCodeFrom('study', 'ref-nodomain') });
  assert.equal(fine.status, 200, JSON.stringify(fine.body));
});

test('#4699: a code in the first format (no maker) is refused with the way forward', async () => {
  const v1 = federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 1, ref: 'ref-old', name: 'Old' })).toString('base64url');
  const r = plusRemote(LIST('study'));
  const out = await federation.verify(r, { code: v1 });
  assert.equal(out.status, 409, JSON.stringify(out.body));
  assert.equal(out.body.reason, 'old-code');
  assert.equal(r.calls.length, 0, 'nothing was asked of the coordinator for a code that cannot be checked');
});

test('#4699: the join screen and the engine say the same sentence for each own-code refusal', async () => {
  // The page shows its OWN copy of these three sentences, so the engine's copy could drift unseen.
  const page = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const old = federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 1, ref: 'ref-same-old', name: 'Old' })).toString('base64url');
  const said = {
    'old-code': (await federation.verify(plusRemote(LIST('study')), { code: old })).body,
    'other-account': (await federation.verify(plusRemote(LIST('study')), { code: ownCodeFrom('someone-else', 'ref-same-other') })).body,
    'no-remote': (await federation.verify(plusRemote({ ok: false, because: 'this computer is not connected to Kosmos+' }), { code: ownCodeFrom('study', 'ref-same-remote') })).body,
  };
  for (const [reason, body] of Object.entries(said)) {
    assert.equal(body.reason, reason, JSON.stringify(body));
    assert.ok(page.includes("'" + reason + "': '" + body.error + "'"), 'the page\'s sentence for ' + reason + ' is not the engine\'s: ' + body.error);
  }
});
