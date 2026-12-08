'use strict';
// kosmos#10498: an UNSEALED room shared with the person's other computers keeps no list of them (the relay seats any
// computer of the account), so ownOpenToAccount says so, for the screen to say who can read the room and what keeps a
// computer out. A sealed room, a room not shared with own computers, and a member's room say nothing.
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fedseats-openaccount-10498-'));
process.env.AGENT_WORKFORCE_DATA = ROOT;
const federation = require('./federation');
const fedseats = require('./fedseats');
const fedseal = require('./fedseal');
test.after(() => { fedseats.stopAll(); fs.rmSync(ROOT, { recursive: true, force: true }); });

test('#10498: an unsealed room shared with own computers is open to the account, and lists nobody', () => {
  federation.recordLink('oa-1', { role: 'owner', ref: 'ref-oa-1', selfShared: true });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-1'), true);
  assert.deepStrictEqual(fedseats.ownAllowed('oa-1'), []);
});

test('#10498: the control, an owner room never shared with own computers, is not', () => {
  federation.recordLink('oa-2', { role: 'owner', ref: 'ref-oa-2' });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-2'), false);
});

test('#10498: a sealed own room is not (it lists its computers, each with Remove)', () => {
  federation.recordLink('oa-3', { role: 'owner', ref: 'ref-oa-3', selfShared: true });
  const a = fedseal.newKeyPair();
  fedseal.setRoomState('oa-3', { role: 'owner', peers: {}, epoch: 0, keys: { 0: fedseal.randomSecret() }, own: { [a.pub]: { mac: 'mac-a', at: 1 } } });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-3'), false);
  assert.strictEqual(fedseats.ownAllowed('oa-3').length, 1);
});

test('#10498: an owner room marked sealed before its key arrives is not', () => {
  federation.recordLink('oa-4', { role: 'owner', ref: 'ref-oa-4', selfShared: true, sealed: true });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-4'), false);
});

test('#10498: a room whose own computers all came in by a sealed code (sealedOwn) is not', () => {
  federation.recordLink('oa-6', { role: 'owner', ref: 'ref-oa-6', selfShared: true, sealedOwn: true });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-6'), false);
});

test('#10498: a room with a sealing invite in flight (stashed, the link not yet marked sealed) is not', () => {
  federation.recordLink('oa-7', { role: 'owner', ref: 'ref-oa-7', selfShared: true });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-7'), true, 'the control: open before the invite');
  fedseal.stashInvite('ref-oa-7', { s: 'C'.repeat(43), code: 'CODE7', invite: 'inv-7' });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-7'), false);
});

test('#10498: a computer that joined someone\'s own room (self), and an unknown project, are not', () => {
  federation.recordLink('oa-5', { role: 'self', ref: 'ref-oa-5' });
  assert.strictEqual(fedseats.ownOpenToAccount('oa-5'), false);
  assert.strictEqual(fedseats.ownOpenToAccount('oa-none'), false);
});
