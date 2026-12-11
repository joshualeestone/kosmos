'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos-relay#998: a project shared between a person's own computers is sealed from the first share, and an older
   Kosmos that does not know the seal can never end up in that room unsealed without anyone seeing it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-ownsealed-998-'));
process.env.AGENT_WORKFORCE_DATA = ROOT;
const federation = require('./federation');
const fedseal = require('./fedseal');
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

/* How a Kosmos from before sealed own rooms (#4658) read an own code, copied unchanged from that version: it takes
   version 1 only. Anything it does not read as an own code goes to its invite path, where the coordinator, which has
   never issued it, refuses it: no project is made there. */
const OLD_REF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
function parseOwnCodeBefore4658(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t.startsWith(federation.OWN_PREFIX) || t.length > 1024) return null;
  let o;
  try { o = JSON.parse(Buffer.from(t.slice(federation.OWN_PREFIX.length), 'base64url').toString('utf8')); } catch { return null; }
  if (!o || o.v !== 1 || typeof o.ref !== 'string' || !OLD_REF_RE.test(o.ref) || typeof o.name !== 'string') return null;
  if (o.from !== undefined && (typeof o.from !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(o.from))) return null;
  const name = o.name.trim().slice(0, 200);
  return name ? { ref: o.ref, name, from: o.from === undefined ? null : o.from } : null;
}

test('the copied old reader is a real reader: it takes a version 1 code (CONTROL)', () => {
  const v1 = federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 1, ref: 'ref-ctl', name: 'Old', from: 'study' })).toString('base64url');
  assert.deepEqual(parseOwnCodeBefore4658(v1), { ref: 'ref-ctl', name: 'Old', from: 'study' });
});

test('an older Kosmos never reads a code this one makes as a way in: not the first share, not a share again, not a forwarded one', () => {
  const made = [];
  made.push(federation.ownCode('p-first', 'First', 'study'));
  federation.recordLink('p-old', { role: 'owner', ref: 'ref-old-room', selfShared: true });
  assert.equal(federation.ownCode('p-old', 'Old', 'study'), null, 'no code into a room shared before sealing');
  made.push(federation.ownCode('p-old', 'Old', 'study', { again: true }));
  federation.recordLink('p-fwd', { role: 'self', ref: 'ref-fwd', sealed: true });
  fedseal.setRoomState('p-fwd', { role: 'member', ownComputer: true, epoch: 0, keys: { 0: fedseal.randomSecret() } });
  made.push(federation.ownCode('p-fwd', 'Forwarded', 'laptop'));
  for (const code of made) {
    assert.equal(typeof code, 'string');
    assert.equal(federation.parseOwnCode(code).sealed, true, 'every code made is a sealed room\'s');
    assert.equal(parseOwnCodeBefore4658(code), null, 'an older Kosmos would have joined this room unsealed: ' + code);
  }
});

test('a computer still in the old room is not in the new one: the new room has its own name and its own key', () => {
  federation.recordLink('p-move', { role: 'owner', ref: 'ref-move-old', selfShared: true });
  fedseal.setRoomState('p-move', { role: 'owner', peers: {}, epoch: 0, keys: { 0: 'k'.repeat(43) } });
  const code = federation.ownCode('p-move', 'Move', 'study', { again: true });
  const ref = federation.parseOwnCode(code).ref;
  assert.notEqual(ref, 'ref-move-old');
  assert.equal(federation.linkFor('p-move').ref, ref, 'this computer now seats the new room only');
  const st = fedseal.roomState('p-move');
  assert.notEqual(st.keys[st.epoch], 'k'.repeat(43), 'no key of the old room is reused');
  assert.equal(Object.keys(st.keys).length, 1);
});

test('a share again that cannot record the new room leaves the project as it was, refusing in the same words', () => {
  federation.recordLink('p-fail', { role: 'owner', ref: 'ref-fail-old', selfShared: true });
  fedseal.setRoomState('p-fail', { role: 'owner', peers: {}, epoch: 0, keys: {} });
  const linksBefore = JSON.stringify(federation.readLinks());
  // Only the link's write fails (the room state's write works), so what the failure leaves behind is measured.
  const store = require('./store');
  const real = store.saveFlushed;
  store.saveFlushed = (f, data) => { if (path.basename(f) === federation.FILE) throw new Error('disk full'); return real(f, data); };
  try {
    assert.throws(() => federation.ownCode('p-fail', 'Fail', 'study', { again: true }), /disk full/);
  } finally { store.saveFlushed = real; }
  assert.equal(JSON.stringify(federation.readLinks()), linksBefore, 'the link was not written');
  assert.deepEqual(fedseal.roomState('p-fail'), { role: 'owner', peers: {}, epoch: 0, keys: {} }, 'the room state is as it was');
  assert.equal(federation.ownCodeRefusal('p-fail'), 'before-sealing', 'still refused, so no code goes out for a room that is not recorded');
  assert.equal(federation.ownCode('p-fail', 'Fail', 'study'), null);
});

test('each own room shared before sealing is told once, with the way to seal it; sealed rooms and guest rooms are not', () => {
  federation.recordLink('t-owner', { role: 'owner', ref: 'ref-t-owner', selfShared: true });
  federation.recordLink('t-self', { role: 'self', ref: 'ref-t-self', letIn: true });
  // Joined an old room by a version 3 code and still waiting to be let in: that room is not sealed either.
  federation.recordLink('t-wait', { role: 'self', ref: 'ref-t-wait', pendingClear: true });
  fedseal.setRoomState('t-wait', { role: 'member', ownComputer: true, pendingClear: true, keys: {} });
  federation.recordLink('t-sealed', { role: 'owner', ref: 'ref-t-sealed', selfShared: true, sealedOwn: true, sealed: true });
  federation.recordLink('t-guest', { role: 'member', edge_id: 'e-t-guest' });
  federation.recordLink('t-plain', { role: 'owner', ref: 'ref-t-plain' });
  const told = Object.fromEntries(federation.beforeSealingUntold().filter((o) => o.projectId.startsWith('t-')).map((o) => [o.projectId, o.note]));
  assert.deepEqual(Object.keys(told).sort(), ['t-owner', 't-self', 't-wait']);
  assert.equal(federation.ownCodeRefusal('t-wait'), 'before-sealing-other', 'never called sealed');
  assert.match(told['t-owner'], /before sealing.*our relay can read its messages.*press Add your other computer, then Share it again/);
  assert.match(told['t-self'], /before sealing.*share it again from the computer that first shared it/);
  for (const note of Object.values(told)) assert.doesNotMatch(note, /—|~/);
  // A link that is not this project's own (an earlier project of the same id) is never told, and a line that was not
  // written is not marked: the next start tries again.
  const said = [];
  federation.tellBeforeSealing({ note: (id, text) => { said.push(id); return id !== 't-self'; }, here: (id) => id !== 't-wait' });
  assert.deepEqual(said.filter((id) => id.startsWith('t-')).sort(), ['t-owner', 't-self']);
  assert.deepEqual(federation.beforeSealingUntold().filter((o) => o.projectId.startsWith('t-')).map((o) => o.projectId).sort(), ['t-self', 't-wait']);
  federation.tellBeforeSealing({ note: () => true, here: () => true });
  assert.deepEqual(federation.beforeSealingUntold().filter((o) => o.projectId.startsWith('t-')), [], 'told once, not on every start');
  assert.equal(federation.ownCodeRefusal('t-owner'), 'before-sealing', 'being told changes nothing else');
});
