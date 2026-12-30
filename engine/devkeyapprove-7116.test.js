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
const INVITER = 'kim.park@meridian.example.gov';   // an admin id is that admin's lowercased email (adminkey.adminIdOf)
const OTHER = 'admin-9';
const NONCE = crypto.randomBytes(32);
const SIGNING = { adminId: OTHER, expectedKey: Buffer.alloc(65, 4), keyFile: '/nowhere/admin.key' };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyapprove-7116-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function bytesFor(org = ORG, member = MEMBER, inviter = INVITER) {
  const code = dk.newJoinCode();
  const k = dk.rawPublic(crypto.generateKeyPairSync('ed25519').publicKey);
  return se.encodeDevkeyEnrol(org, member, k, dk.joinCodeHash(code), dk.joinTag(code, org, member, k), inviter, '7', NONCE);
}
const pendingSend = (entries) => async (method, route) => {
  assert.equal(route, '/v1/org/devkey-enrol/pending');
  // kosmos#7116 slice 2: an entry is approvable once the member's computer signed it, so rows default to keySigned.
  return { ok: true, data: { pending: entries.map((e) => ({ keySigned: true, ...e })) } };
};

test('#7116: the page sees the fields shown and never the bytes or what is signed', async () => {
  const b = bytesFor();
  const r = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root,
    send: pendingSend([{ id: 'e1', bytes: b.toString('base64url'), signedBy: [INVITER], keySigned: true, expiresAt: 1767000000, email: 'sam@example.com' },
      { id: 'e2', bytes: 'not*base64', signedBy: [] },
      { id: 'e3', bytes: bytesFor('org-other').toString('base64url'), signedBy: [] }]) });
  assert.equal(r.ok, true);
  assert.equal(r.list.length, 3);
  const [one, bad, other] = r.list;
  assert.deepEqual(Object.keys(one).sort(), ['approvals', 'challenge', 'email', 'fingerprint', 'id', 'invitedBy', 'inviterChecked', 'refused', 'unusual', 'waitingForComputer']);
  assert.equal(one.invitedBy, INVITER, 'the inviter comes from the signed bytes');
  assert.equal(one.challenge, crypto.createHash('sha256').update(b).digest('hex'), 'the challenge is the hash of exactly those bytes');
  assert.equal(one.email, 'sam@example.com');
  assert.equal(one.approvals, 1);
  assert.equal(one.refused, null);
  assert.match(one.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/);
  // CONTROL on the fingerprint: it is the one seadmin shows for exactly those bytes.
  assert.equal(one.fingerprint, se.prepare('devkeyEnrol', b).fingerprint);
  assert.equal(bad.refused, 'this request could not be read', 'enrolsign\'s "enrolment" is said as "request"');
  assert.equal(bad.fingerprint, null);
  assert.equal(bad.challenge, null);
  // Review 1 W2: an entry for another company is refused, with nothing to sign.
  assert.equal(other.refused, 'this request is for another company');
  assert.equal(other.challenge, null);
  assert.equal(r.rows[2].prepared, null);
  assert.ok(!JSON.stringify(r.list).includes(b.toString('base64url')), 'the bytes reached the page');
});

test('#7116: an email that is not a plain address is not shown; two rows for one id show nothing', async () => {
  const b = bytesFor().toString('base64url');
  const row = (email) => ({ id: 'e1', bytes: b, signedBy: [], email });
  for (const email of ['sam@co.com\'s computer. You invited this computer, and its key matches your invite.', 'sam@co\u202e.com', 'sam@c\u043e.com', 'not an address', 'a@b']) {
    const r = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([row(email)]) });
    assert.equal(r.list[0].email, null, JSON.stringify(email));
  }
  // CONTROL: a plain address is shown.
  assert.equal((await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([row('sam.lee@meridian.example.gov')]) })).list[0].email, 'sam.lee@meridian.example.gov');
  assert.equal((await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([row("o'brien@acme.example.com")]) })).list[0].email, "o'brien@acme.example.com");
  const dup = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([row(null), { ...row(null), bytes: bytesFor().toString('base64url') }]) });
  assert.deepEqual(dup, { ok: false, because: da.SAY.notRead });
});

test('#7116: an inviter id that is not a plain address is not named, and the row is marked unusual', async () => {
  const hostile = bytesFor(ORG, MEMBER, 'kim@co.example.com. You invited this computer, and its key matches your invite').toString('base64url');
  const r = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([{ id: 'e1', bytes: hostile, signedBy: [] }]) });
  assert.equal(r.list[0].invitedBy, null);
  assert.equal(r.list[0].unusual, true);
  // CONTROL: a plain address is named, and nothing is unusual.
  const ok = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([{ id: 'e1', bytes: bytesFor().toString('base64url'), signedBy: [] }]) });
  assert.equal(ok.list[0].invitedBy, INVITER);
  assert.equal(ok.list[0].unusual, false);
});

test('#7116: through the real enrolsign, an app with no key helper is said so and nothing is posted', async () => {
  const b = bytesFor().toString('base64url');
  let posted = 0;
  const send = async (m, route) => {
    if (route === '/v1/org/devkey-enrol/pending') return { ok: true, data: { pending: [{ id: 'e1', bytes: b, signedBy: [], keySigned: true }] } };
    posted += 1; return { ok: true, data: { ok: true } };
  };
  const listed = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send });
  const r = await da.approve({ id: 'e1', challenge: listed.list[0].challenge, inviterChecked: false },
    { org: ORG, signing: SIGNING, dataRoot: root, send, appDir: path.join(root, 'no-app-here') });
  assert.deepEqual(r, { ok: false, because: da.SAY.noHelper });
  assert.equal(posted, 0);
});

test('#7116: no admin key asks nothing; a failed read is one sentence', async () => {
  let asked = 0;
  const r = await da.pending({ signing: null, send: async () => { asked += 1; return { ok: true, data: { pending: [] } }; } });
  assert.deepEqual(r, { ok: true, list: [] });
  assert.equal(asked, 0);
  const down = await da.pending({ signing: SIGNING, dataRoot: root, send: async () => ({ ok: false, notSent: true, because: 'tunnel said: /Users/x' }) });
  assert.deepEqual(down, { ok: false, because: da.SAY.notRead });
  // Round 3 W1: routes off on the coordinator (404), or no longer an admin: nothing waits, nothing is said.
  for (const refusal of [{ status: 404 }, { status: 403, code: 'org_not_admin' }, { status: 403, code: 'org_not_member' }, { status: 403, code: 'org_unpaid' }]) {
    const r = await da.pending({ signing: SIGNING, dataRoot: root, send: async () => ({ ok: false, refusal }) });
    assert.deepEqual(r, { ok: true, list: [], rows: [] }, JSON.stringify(refusal));
  }
  // CONTROL: another refusal is still a failed read.
  assert.deepEqual(await da.pending({ signing: SIGNING, dataRoot: root, send: async () => ({ ok: false, refusal: { status: 500, code: 'escrow_unavailable' } }) }), { ok: false, because: da.SAY.notRead });
});

/* A stand-in enrolsign: its queue, and a record of what approveAndSend was asked to sign. */
let signedEver = 0;   // round 3 nit 1: every fake's signatures, so one test can assert none at all
function fake(rows, answer) {
  const signed = { push: (x) => { signedEver += 1; return signedList.push(x); }, get length() { return signedList.length; } };
  const signedList = [];
  return { signed, deps: { enrolsign: {
    adminQueue: async () => rows.map((r) => ({ ...r })),
    approveAndSend: async (id, prepared, opts) => { signed.push({ id, prepared, adminId: opts.adminId }); if (answer instanceof Error) throw answer; return answer; },
  } }, list: signedList };
}
const CH = 'c'.repeat(64);
const prep = (over = {}) => ({ challenge: CH, inviterChecked: false, decoded: { org: ORG }, ...over });
const P = prep();
const ROW = { id: 'e1', prepared: P, fingerprint: '11111111 22222222 33333333 44444444', refused: null, signedBy: [], keySigned: true };

test('#7116: an approval signs only the entry shown: still listed, not refused, this company, the same bytes and invite flag', async () => {
  const shown = { id: 'e1', challenge: CH, inviterChecked: false };
  const go = (f, s = shown) => da.approve(s, { org: ORG, signing: SIGNING, deps: f.deps });
  const before = signedEver;
  let f = fake([], { ok: true });
  assert.deepEqual(await go(f), { ok: false, because: da.SAY.gone });
  f = fake([{ ...ROW, prepared: null, refused: 'this enrolment could not be read' }], { ok: true });
  assert.deepEqual(await go(f), { ok: false, because: da.SAY.refused });
  // Review 1 W1: other bytes with the SAME fingerprint (another inviter, code hash or nonce) are refused.
  f = fake([{ ...ROW, prepared: prep({ challenge: 'd'.repeat(64) }) }], { ok: true });
  assert.deepEqual(await go(f), { ok: false, because: da.SAY.changed });
  // Shown as "you invited it" and now not (or the other way): refused.
  f = fake([{ ...ROW, prepared: prep({ inviterChecked: true }) }], { ok: true });
  assert.deepEqual(await go(f), { ok: false, because: da.SAY.changed });
  // Review 1 W2: bytes for another company.
  f = fake([{ ...ROW, prepared: prep({ decoded: { org: 'org-other' } }) }], { ok: true });
  assert.deepEqual(await go(f), { ok: false, because: da.SAY.refused });
  assert.deepEqual(await da.approve(shown, { org: '', signing: SIGNING, deps: fake([ROW], { ok: true }).deps }), { ok: false, because: da.SAY.refused });
  assert.equal(signedEver - before, 0, 'a refused or changed entry was signed');
  for (const bad of [{ id: 'e1' }, { id: 'e1', challenge: CH }, { id: 'e1', challenge: CH, inviterChecked: 'no' }]) {
    assert.deepEqual(await go(f, bad), { ok: false, because: da.SAY.changed }, JSON.stringify(bad));
  }
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: null, deps: f.deps }), { ok: false, because: da.SAY.noKey });
  // CONTROL: the same entry, unchanged, is signed, with the board's own prepared object and this computer's admin.
  f = fake([ROW], { ok: true, waiting: true });
  assert.deepEqual(await go(f), { ok: true, because: da.SAY.waiting });
  assert.deepEqual(f.list, [{ id: 'e1', prepared: P, adminId: OTHER }]);
});

test('#7116: every answer and failure is one of the fixed sentences', async () => {
  const shown = { id: 'e1', challenge: CH, inviterChecked: false };
  const run = async (answer) => da.approve(shown, { org: ORG, signing: SIGNING, deps: fake([ROW], answer).deps });
  assert.deepEqual(await run({ ok: true }), { ok: true, because: da.SAY.added });
  // Review 1 W4: a key already enrolled is said so, not "start again".
  assert.deepEqual(await run({ ok: false, ended: true, code: 'devkey_already_enrolled' }), { ok: false, because: da.SAY.already });
  assert.deepEqual(await run(Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { code: 'devkey_already_enrolled', ended: true })), { ok: false, because: da.SAY.already });
  assert.deepEqual(await run({ ok: false, ended: true, code: 'devkey_nonce_spent' }), { ok: false, because: da.SAY.ended });
  // Round 2 W3: a refusal that leaves the entry open is "not taken"; no readable answer is "may have arrived".
  assert.deepEqual(await run({ ok: false, ended: false, code: 'roster_signers' }), { ok: false, because: da.SAY.notSent });
  assert.deepEqual(await run({ ok: false }), { ok: false, because: da.SAY.unknown });
  assert.deepEqual(await run(Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { ended: true })), { ok: false, because: da.SAY.ended });
  assert.deepEqual(await run(Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { ended: false })), { ok: false, because: da.SAY.notSent });
  assert.deepEqual(await run(new Error('could not send the approval: Kosmos+ did not answer')), { ok: false, because: da.SAY.unknown });
  // Round 4 W2: Kosmos+ answered with no code: the entry gone, a refusal, or busy.
  const post = (status) => Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { status });
  assert.deepEqual(await run(post(404)), { ok: false, because: da.SAY.goneAfter });
  assert.deepEqual(await run(post(409)), { ok: false, because: da.SAY.refusedNow });
  assert.deepEqual(await run(post(400)), { ok: false, because: da.SAY.refusedNow });
  assert.deepEqual(await run(post(429)), { ok: false, because: da.SAY.notSent });
  assert.deepEqual(await run(post(503)), { ok: false, because: da.SAY.unknown });
  // Round 5 W1: a refusal of the request itself, with a code, as the coordinator sends it: the entry is untouched.
  const refused = (code, status) => Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { code, status, ended: true });
  assert.deepEqual(await run(refused('replayed', 401)), { ok: false, because: da.SAY.refusedNow });
  assert.deepEqual(await run(refused('org_not_admin', 403)), { ok: false, because: da.SAY.refusedNow });
  assert.deepEqual(await run(refused('org_unpaid', 403)), { ok: false, because: da.SAY.refusedNow });
  assert.deepEqual(await run(new Error('this Kosmos cannot sign as an admin: its admin key helper is not installed')), { ok: false, because: da.SAY.noHelper });
  assert.deepEqual(await run(new Error('you sent a new invite since this one: review it again')), { ok: false, because: da.SAY.reinvited });
  assert.deepEqual(await run(new Error('you sent this invite: review it again')), { ok: false, because: da.SAY.changed });
  // Review 1 W5: each refusal about this computer's invites by its own sentence, none of them "press again".
  assert.deepEqual(await run(new Error('this invite was already used for another computer')), { ok: false, because: da.SAY.usedElsewhere });
  assert.deepEqual(await run(new Error('you sent this invite, but its join code is no longer on this computer')), { ok: false, because: da.SAY.codeGone });
  assert.deepEqual(await run(new Error('this invite has expired: send a new one')), { ok: false, because: da.SAY.codeGone });
  assert.deepEqual(await run(new Error('the saved invite codes are not readable')), { ok: false, because: da.SAY.codes });
  assert.deepEqual(await run(new Error('the invite code could not be saved on this computer')), { ok: false, because: da.SAY.codes });
  assert.deepEqual(await run(new Error('you sent this invite, but the enrolment names another admin as the one who sent it')), { ok: false, because: da.SAY.refused });
  assert.deepEqual(await run(new Error('kosmos-se: user canceled at /private/var/x')), { ok: false, because: da.SAY.notSignedAsk, askAgain: true });
  for (const v of Object.values(da.SAY)) assert.ok(!/\u2014/.test(v), 'an em dash in ' + v);
});

test('#7116: a kept refusal that holds this admin\'s signature says so, not "try again"', async () => {
  const shown = { id: 'e1', challenge: CH, inviterChecked: false };
  let reads = 0;
  const deps = { enrolsign: {
    adminQueue: async () => { reads += 1; return reads === 1 ? [{ ...ROW }] : []; },
    approveAndSend: async () => ({ ok: false, ended: false, code: 'roster_new_key_signature' }),
  } };
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.keptMine });
  assert.equal(reads, 2, 'the list was read again after the refusal');
  // Round 7 W1: escrowd named THIS admin's signature: ask another admin, at the top level or nested.
  for (const ans of [{ ok: false, ended: false, code: 'roster_bad_signature', admin: OTHER }, { ok: false, ended: false, code: 'roster_bad_signature', answer: { admin: OTHER } }]) {
    deps.enrolsign.adminQueue = async () => [{ ...ROW }];
    deps.enrolsign.approveAndSend = async () => ans;
    assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.yourKey }, JSON.stringify(ans));
  }
  // CONTROL: another admin named: the usual kept-refusal reading.
  deps.enrolsign.approveAndSend = async () => ({ ok: false, ended: false, code: 'roster_bad_signature', admin: 'someone-else@x.example.com' });
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.notSent });
  deps.enrolsign.approveAndSend = async () => ({ ok: false, ended: false, code: 'roster_new_key_signature' });
  // CONTROL: still waiting for this admin after the refusal: try again.
  reads = 0;
  deps.enrolsign.adminQueue = async () => { reads += 1; return [{ ...ROW }]; };
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.notSent });
});

test('#7116: no readable answer, and the computer left this admin\'s list: says it may have to start again', async () => {
  const shown = { id: 'e1', challenge: CH, inviterChecked: false };
  let reads = 0;
  const deps = { enrolsign: {
    adminQueue: async () => { reads += 1; return reads === 1 ? [{ ...ROW }] : []; },
    approveAndSend: async () => { throw Object.assign(new Error('could not send the approval: Kosmos+ did not answer'), { status: 503 }); },
  } };
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.unknownGone });
  // CONTROL: still listed: the plain "may have arrived".
  deps.enrolsign.adminQueue = async () => [{ ...ROW }];
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, deps }), { ok: false, because: da.SAY.unknown });
});

test('#7116: dark unless KOSMOS_ORG_DEVKEY_ENROL=1', () => {
  const was = process.env.KOSMOS_ORG_DEVKEY_ENROL;
  try {
    delete process.env.KOSMOS_ORG_DEVKEY_ENROL; assert.equal(da.on(), false);
    process.env.KOSMOS_ORG_DEVKEY_ENROL = 'true'; assert.equal(da.on(), false);
    process.env.KOSMOS_ORG_DEVKEY_ENROL = '1'; assert.equal(da.on(), true);
  } finally { if (was === undefined) delete process.env.KOSMOS_ORG_DEVKEY_ENROL; else process.env.KOSMOS_ORG_DEVKEY_ENROL = was; }
});

test('#7116 slice 2: a request the member\'s computer has not signed yet offers no approval, and an approval is refused', async () => {
  const b = bytesFor().toString('base64url');
  let signed = 0;
  const send = async (method, route) => {
    if (route === '/v1/org/devkey-enrol/pending') return { ok: true, data: { pending: [{ id: 'e1', bytes: b, signedBy: [], keySigned: false }] } };
    signed += 1;
    return { ok: true, data: { ok: true, waiting: true } };
  };
  const r = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send });
  assert.equal(r.list[0].waitingForComputer, true);
  const shown = { id: 'e1', challenge: r.list[0].challenge, inviterChecked: r.list[0].inviterChecked };
  assert.deepEqual(await da.approve(shown, { org: ORG, signing: SIGNING, dataRoot: root, send }), { ok: false, because: da.SAY.notSignedYet });
  assert.equal(signed, 0, 'nothing was posted');
  // CONTROL: the same entry once signed by its computer is not waiting.
  const r2 = await da.pending({ org: ORG, signing: SIGNING, dataRoot: root, send: pendingSend([{ id: 'e1', bytes: b, signedBy: [] }]) });
  assert.equal(r2.list[0].waitingForComputer, false);
});
