'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10756: a member of a company or family connects a new computer with no join code. memberPreview reads status
   and offers the move with the words; memberPeek says only whether the account is in one (name and kind). Neither
   binds anything. The signed remote is a fake that records every request; nothing touches the real coordinator.
     node --test engine/memberconnect-10756.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const org = require('./orgenroll');

const CONSENT = {
  reports: ['agent names, the AI provider and model each uses', 'project names'],
  backsUp: ['agent folders and their files'],
  readers: ['you'],
  never: ['keys and passwords'],
};
const ORG = { id: 'org_1', name: 'Acme', slug: 'acme' };

function root(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memberconnect-10756-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
/* status answers `data`; enroll confirms this world; every request is recorded. */
function remote(data, { statusOk = true } = {}) {
  const sent = [];
  return {
    sent,
    macRequest: async (m, route, body) => {
      sent.push({ route, body: body == null ? null : JSON.parse(JSON.stringify(body)) });
      if (route === org.ROUTES.status) return statusOk ? { ok: true, data } : { ok: false, because: 'unreachable' };
      if (route === org.ROUTES.enroll) return { ok: true, data: { ok: true, org: ORG, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
      return { ok: false, because: 'unexpected route ' + route };
    },
  };
}

test('#10756: a member is offered the move with the words, binds nothing, and the move enrolls with no code', async (t) => {
  const a = root(t);
  const rm = remote({ member: true, org: ORG, role: 'member', enrolled: null, consent: CONSENT });
  const p = await org.memberPreview({ root: a, remote: rm });
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(p.move, true);
  assert.equal(p.org.name, 'Acme');
  assert.deepEqual(p.consent.reports, CONSENT.reports, 'the move was offered without the words');
  assert.deepEqual(rm.sent.map((s) => s.route), [org.ROUTES.status], 'it asked for something other than status');
  assert.equal(org.readEnrollment({ root: a }), null, 'the preview bound something');
  const e = await org.enroll(null, true, { root: a, remote: rm });
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal(rm.sent.at(-1).route, org.ROUTES.enroll);
  assert.ok(!('code' in rm.sent.at(-1).body), 'the move sent a code');
});

test('#10756: not a member, a status without the words, and an unreachable status are no offer', async (t) => {
  const a = root(t);
  const none = await org.memberPreview({ root: a, remote: remote({ member: false }) });
  assert.equal(none.ok, false); assert.equal(none.code, 'org_not_member'); assert.equal(none.because, org.SAY.org_not_member);
  const bare = await org.memberPreview({ root: a, remote: remote({ member: true, org: ORG, role: 'member' }) });
  assert.equal(bare.ok, false, 'a status with no words offered a move');
  assert.equal(bare.code, undefined, 'a member whose answer was incomplete was called not a member');
  assert.equal(bare.org && bare.org.name, 'Acme', 'the refusal lost which company the read named');
  const garbled = await org.memberPreview({ root: a, remote: remote({ member: true, org: { name: 'no id' }, role: 'member', consent: CONSENT }) });
  assert.equal(garbled.ok, false); assert.equal(garbled.code, undefined, 'a member with a garbled org was called not a member');
  const empty = await org.memberPreview({ root: a, remote: remote(null) });
  assert.equal(empty.ok, false); assert.equal(empty.code, undefined, 'a status with no answer was called not a member');
  const down = await org.memberPreview({ root: a, remote: remote(null, { statusOk: false }) });
  assert.equal(down.ok, false); assert.equal(down.code, undefined, 'an unreachable status read as not a member');
  assert.equal(org.readEnrollment({ root: a }), null);
});

test('#10756: preview with a code a member already used still moves through the same offer (org_already_member)', async (t) => {
  const a = root(t);
  const rm = { macRequest: async (m, route) => route === org.ROUTES.redeem ? { ok: false, because: '409 org_already_member' }
    : route === org.ROUTES.status ? { ok: true, data: { member: true, org: { ...ORG, kind: 'family' }, role: 'member', consent: CONSENT } } : { ok: false, because: 'x' } };
  const p = await org.preview('ACME-JOIN-1234', { root: a, remote: rm });
  assert.equal(p.ok, true); assert.equal(p.move, true); assert.equal(p.org.kind, 'family');
  // CONTROL: the same status with no words gives the code path's own refusal, in the family's words.
  const bare = { macRequest: async (m, route) => route === org.ROUTES.redeem ? { ok: false, because: '409 org_already_member' }
    : { ok: true, data: { member: true, org: { ...ORG, kind: 'family' }, role: 'member' } } };
  const q = await org.preview('ACME-JOIN-1234', { root: a, remote: bare });
  assert.equal(q.ok, false); assert.equal(q.code, 'org_already_member'); assert.equal(q.because, org.FAMILY_SAY.org_already_member);
});

test('#10756: memberPeek says the name and kind only; not a member is false; a failed read is null, never false', async (t) => {
  const a = root(t);
  const k = await org.memberPeek({ root: a, remote: remote({ member: true, org: { ...ORG, kind: 'family' }, role: 'member', consent: CONSENT }) });
  assert.deepEqual(k, { member: true, org: { name: 'Acme', slug: 'acme', kind: 'family' } });
  assert.ok(!('consent' in k) && !('id' in k.org), 'the peek carried more than the name and kind');
  assert.deepEqual(await org.memberPeek({ root: a, remote: remote({ member: false }) }), { member: false });
  assert.deepEqual(await org.memberPeek({ root: a, remote: remote(null, { statusOk: false }) }), { member: null });
  assert.deepEqual(await org.memberPeek({ root: a, remote: remote({ member: true, org: { name: 'no id' } }) }), { member: null }, 'a member with an unusable org was said to be no member');
  assert.equal(org.readEnrollment({ root: a }), null, 'a peek bound something');
});

test('#11198: a peek for somebody in no company carries the invites waiting for them, cleaned; none is no field', async (t) => {
  const a = root(t);
  const id = 'a1'.repeat(12);
  const peek = (invites) => org.memberPeek({ root: a, remote: remote({ member: false, invites }) });
  assert.deepEqual(await peek([{ id, name: 'Acme', role: 'admin', email: 'x' }, { id: 'A1'.repeat(12), name: 'Upper' }, { id: 'short', name: 'Short' },
    { id: 'b2'.repeat(12), name: '' }, { id: 'c3'.repeat(12) }, null, 'x']), { member: false, invites: [{ id, name: 'Acme' }] });
  for (const none of [[], undefined, null, 'x', {}]) assert.deepEqual(await peek(none), { member: false }, JSON.stringify(none));
  assert.equal((await peek(Array.from({ length: 9 }, (_, i) => ({ id: String(i).repeat(24), name: 'C' + i })))).invites.length, 5);
});

test('#11198: an invite is previewed and joined where a code goes, and nothing shaped otherwise is sent', async (t) => {
  const a = root(t);
  const sent = [];
  const rm = { macRequest: async (method, route, body) => { sent.push({ route, body }); return { ok: false, because: 'org_invite_gone' }; } };
  const code = 'invite:' + 'a1'.repeat(12);
  const p = await org.preview(code, { root: a, remote: rm });
  assert.equal(p.code, 'org_invite_gone');
  assert.equal(p.because, 'That invite is no longer waiting. Ask your company for a new one.');
  const e = await org.enroll(code, true, { root: a, remote: rm });
  assert.equal(e.code, 'org_invite_gone');
  assert.deepEqual(sent.map((s) => [s.route, s.body.code]), [['/v1/mac/org/redeem', code], ['/v1/mac/org/enroll', code]]);
  for (const bad of ['invite:', 'invite:xyz', code + '0', 'other:' + 'a1'.repeat(12)]) {
    assert.equal((await org.preview(bad, { root: a, remote: rm })).ok, false, bad);
    assert.equal((await org.enroll(bad, true, { root: a, remote: rm })).ok, false, bad);
  }
  assert.equal(sent.length, 2, 'a malformed invite was sent');
});

test('#11198: an invite is refused in words for somebody with no code; a typed code keeps its own', async (t) => {
  const a = root(t);
  const says = (because) => ({ macRequest: async () => ({ ok: false, because }) });
  const inv = 'invite:' + 'a1'.repeat(12);
  for (const c of ['org_invite_gone', 'org_code_unknown', 'org_code_used', 'org_code_expired', 'org_wrong_domain', 'org_wrong_email', 'org_pilot_full', 'org_consent_changed']) {
    for (const r of [await org.preview(inv, { root: a, remote: says(c) }), await org.enroll(inv, true, { root: a, remote: says(c) })]) {
      assert.equal(r.code, c);
      assert.doesNotMatch(r.because, /\bcode\b|Connect Account/i, c + ': ' + r.because);
    }
  }
  assert.match((await org.preview('ACME-JOIN-1234', { root: a, remote: says('org_pilot_full') })).because, /whoever sent the code/, 'control');
});

test('#11198: an invite whose join was undone says why, not only that the invite is gone', async (t) => {
  const a = root(t);
  const rm = { macRequest: async (m, route) => (route.endsWith('/enroll') ? { ok: true, data: { org: ORG, role: 'member', enrolled: { world: 'another', thisComputer: true } } } : { ok: true, data: {} }) };
  const r = await org.enroll('invite:' + 'a1'.repeat(12), true, { root: a, remote: rm });
  assert.equal(r.code, 'org_code_used');
  assert.match(r.because, /did not confirm this Kosmos.*Joining was undone.*That invite is used up: ask your company for a new one\./);
  assert.doesNotMatch(r.because, /\bcode\b/);
});
