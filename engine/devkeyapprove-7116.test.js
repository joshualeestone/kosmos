'use strict';
/**
 * kosmos#7116 step 2, slice 1: engine/devkeyapprove.js, what the screen may see of the computers waiting for an admin,
 * and that an approval signs only the entry shown. The route is server.devkeys-7116.test.js's; the bytes and the
 * signature are engine/enrolsign-7116.test.js's.
 *   node --test engine/devkeyapprove-7116.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const da = require('./devkeyapprove');
const es = require('./enrolsign');
const dk = require('./devkeyenrol');
const se = require('./seadmin');

const ORG = 'org-1';
const MEMBER = 'member-7';
const INVITER = 'admin-3';
const OTHER = 'admin-9';
const NONCE = crypto.randomBytes(32);
const SIGNING = { adminId: OTHER, expectedKey: Buffer.alloc(65, 4), keyFile: '/nowhere/admin.key' };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyapprove-7116-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function bytesFor(org = ORG, member = MEMBER) {
  const code = dk.newJoinCode();
  const k = dk.rawPublic(crypto.generateKeyPairSync('ed25519').publicKey);
  return se.encodeDevkeyEnrol(org, member, k, dk.joinCodeHash(code), dk.joinTag(code, org, member, k), INVITER, '7', NONCE);
}
const pendingSend = (entries) => async (method, route) => {
  assert.equal(route, '/v1/org/devkey-enrol/pending');
  return { ok: true, data: { pending: entries } };
};

test('#7116: the page sees the fields shown and never the bytes or what is signed', async () => {
  const b = bytesFor();
  const r = await da.pending({ signing: SIGNING, dataRoot: root,
    send: pendingSend([{ id: 'e1', bytes: b.toString('base64url'), signedBy: [INVITER], keySigned: true, expiresAt: 1767000000, email: 'sam@example.com' },
      { id: 'e2', bytes: 'not*base64', signedBy: [] }]) });
  assert.equal(r.ok, true);
  assert.equal(r.list.length, 2);
  const [one, bad] = r.list;
  assert.deepEqual(Object.keys(one).sort(), ['approvals', 'email', 'expiresAt', 'fingerprint', 'id', 'inviterChecked', 'keySigned', 'refused', 'unusual']);
  assert.equal(one.email, 'sam@example.com');
  assert.equal(one.approvals, 1);
  assert.equal(one.refused, null);
  assert.match(one.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/);
  // CONTROL on the fingerprint: it is the one seadmin shows for exactly those bytes.
  assert.equal(one.fingerprint, se.prepare('devkeyEnrol', b).fingerprint);
  assert.match(bad.refused, /could not be read/);
  assert.equal(bad.fingerprint, null);
  assert.ok(!JSON.stringify(r.list).includes(b.toString('base64url')), 'the bytes reached the page');
});

test('#7116: no admin key asks nothing; a failed read is one sentence', async () => {
  let asked = 0;
  const r = await da.pending({ signing: null, send: async () => { asked += 1; return { ok: true, data: { pending: [] } }; } });
  assert.deepEqual(r, { ok: true, list: [] });
  assert.equal(asked, 0);
  const down = await da.pending({ signing: SIGNING, dataRoot: root, send: async () => ({ ok: false, notSent: true, because: 'tunnel said: /Users/x' }) });
  assert.deepEqual(down, { ok: false, because: da.SAY.notRead });
});

/* A stand-in enrolsign: its queue, and a record of what approveAndSend was asked to sign. */
function fake(rows, answer) {
  const signed = [];
  return { signed, deps: { enrolsign: {
    adminQueue: async () => rows.map((r) => ({ ...r })),
    approveAndSend: async (id, prepared, opts) => { signed.push({ id, prepared, adminId: opts.adminId }); if (answer instanceof Error) throw answer; return answer; },
  } } };
}
const P = { marker: 'the prepared object' };
const ROW = { id: 'e1', prepared: P, fingerprint: '11111111 22222222 33333333 44444444', refused: null, signedBy: [] };

test('#7116: an approval signs only the entry shown, still listed, not refused, with the same code', async () => {
  const shown = { id: 'e1', fingerprint: ROW.fingerprint };
  let f = fake([], { ok: true });
  assert.deepEqual(await da.approve(shown, { signing: SIGNING, deps: f.deps }), { ok: false, because: da.SAY.gone });
  f = fake([{ ...ROW, prepared: null, refused: 'this enrolment could not be read' }], { ok: true });
  assert.deepEqual(await da.approve(shown, { signing: SIGNING, deps: f.deps }), { ok: false, because: da.SAY.refused });
  assert.equal(f.signed.length, 0, 'a refused entry was signed');
  f = fake([{ ...ROW, fingerprint: '99999999 22222222 33333333 44444444' }], { ok: true });
  assert.deepEqual(await da.approve(shown, { signing: SIGNING, deps: f.deps }), { ok: false, because: da.SAY.changed });
  assert.equal(f.signed.length, 0, 'an entry whose key changed was signed');
  assert.deepEqual(await da.approve({ id: 'e1' }, { signing: SIGNING, deps: f.deps }), { ok: false, because: da.SAY.changed });
  assert.deepEqual(await da.approve(shown, { signing: null, deps: f.deps }), { ok: false, because: da.SAY.noKey });
  // CONTROL: the same entry, unchanged, is signed, with the board's own prepared object and this computer's admin.
  f = fake([ROW], { ok: true, waiting: true });
  assert.deepEqual(await da.approve(shown, { signing: SIGNING, deps: f.deps }), { ok: true, because: da.SAY.waiting });
  assert.deepEqual(f.signed, [{ id: 'e1', prepared: P, adminId: OTHER }]);
});

test('#7116: every answer and failure is one of the fixed sentences', async () => {
  const shown = { id: 'e1', fingerprint: ROW.fingerprint };
  const run = async (answer) => da.approve(shown, { signing: SIGNING, deps: fake([ROW], answer).deps });
  assert.deepEqual(await run({ ok: true }), { ok: true, because: da.SAY.added });
  assert.deepEqual(await run({ ok: false, ended: true, code: 'devkey_already_enrolled' }), { ok: false, because: da.SAY.ended });
  assert.deepEqual(await run({ ok: false }), { ok: false, because: da.SAY.notSent });
  assert.deepEqual(await run(Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { ended: true })), { ok: false, because: da.SAY.ended });
  assert.deepEqual(await run(new Error('could not send the approval: Kosmos+ did not answer')), { ok: false, because: da.SAY.notSent });
  assert.deepEqual(await run(new Error('this Kosmos cannot sign as an admin: its admin key helper is not installed')), { ok: false, because: da.SAY.noHelper });
  assert.deepEqual(await run(new Error('you sent a new invite since this one: review it again')), { ok: false, because: da.SAY.changed });
  assert.deepEqual(await run(new Error('kosmos-se: user canceled at /private/var/x')), { ok: false, because: da.SAY.notSignedAsk, askAgain: true });
  for (const v of Object.values(da.SAY)) assert.ok(!/\u2014/.test(v), 'an em dash in ' + v);
});

test('#7116: dark unless KOSMOS_ORG_DEVKEY_ENROL=1', () => {
  const was = process.env.KOSMOS_ORG_DEVKEY_ENROL;
  try {
    delete process.env.KOSMOS_ORG_DEVKEY_ENROL; assert.equal(da.on(), false);
    process.env.KOSMOS_ORG_DEVKEY_ENROL = 'true'; assert.equal(da.on(), false);
    process.env.KOSMOS_ORG_DEVKEY_ENROL = '1'; assert.equal(da.on(), true);
  } finally { if (was === undefined) delete process.env.KOSMOS_ORG_DEVKEY_ENROL; else process.env.KOSMOS_ORG_DEVKEY_ENROL = was; }
});
