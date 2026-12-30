'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7116 step 2, slice 2 (engine/devkeyinvite.js): an admin's computer makes a computer's invite for a member and
 * keeps its code; the member's computer pastes it, starts its request and shows its key. The coordinator is stood in
 * for by a function that builds the exact bytes the real one does (seadmin.encodeDevkeyEnrol, the member being the
 * CALLING account, as devkeyroutes.rs start does), so the round trip below is the one escrowd checks.
 *
 *   node --test engine/devkeyinvite-7116.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const di = require('./devkeyinvite');
const es = require('./enrolsign');
const dk = require('./devkeyenrol');
const se = require('./seadmin');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-'));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const d = path.join(SANDBOX, 'case-' + (++n)); fs.mkdirSync(d, { recursive: true }); return d; };

const ORG = 'org-acme';
const MEMBER = 'acct_member7';
const ADMIN = 'boss@acme.test';
const SIGNING = { adminId: ADMIN, keyFile: '/nonexistent', expectedKey: Buffer.alloc(65) };
const macKey = () => { const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519'); return { ok: true, privateKey, publicKey }; };

/* A coordinator: `caller` is the account the signed request comes from (start builds bytes for it, never for a body
   field); `members` is what the members route lists; `sign` answers the keySig post. */
function coordinator({ caller = MEMBER, members = [{ accountId: MEMBER, email: 'mia@acme.test' }, { accountId: 'acct_boss', email: ADMIN }], sign, refuse } = {}) {
  const calls = [];
  const send = async (method, route, body) => {
    calls.push({ method, route, body });
    if (refuse && refuse[route]) return refuse[route];
    if (route === '/v1/org/devkey-enrol/members') return { ok: true, data: { members } };
    if (route === '/v1/org/devkey-enrol') {
      const k = Buffer.from(body.key, 'base64url');
      const bytes = se.encodeDevkeyEnrol(ORG, caller, k, Buffer.from(body.codeHash, 'base64url'), Buffer.from(body.joinTag, 'base64url'),
        body.inviterAdminId, '7', Buffer.alloc(32, 0x5a));
      calls.bytes = bytes;
      return { ok: true, data: { id: 'e1', bytes: bytes.toString('base64url'), expiresAt: 'later' } };
    }
    if (route === '/v1/org/devkey-enrol/sign') return { ok: true, data: sign || { ok: true, waiting: true, keySigned: true } };
    return { ok: false, because: 'no such route' };
  };
  return { send, calls };
}

const wrongE = (o) => di.PREFIX + Buffer.from(JSON.stringify(o)).toString('base64url');
test('#7116 slice 2: an invite is one line that decodes back to what was put in, and nothing else decodes', () => {
  const code = dk.newJoinCode();
  const t = di.encode({ org: ORG, member: MEMBER, inviter: ADMIN, code, email: 'mia@acme.test' });
  assert.ok(t.startsWith(di.PREFIX));
  assert.ok(!/\s/.test(t), 'one line');
  const d = di.decode(t);
  assert.deepEqual({ ...d, code: d.code.toString('hex') }, { org: ORG, member: MEMBER, inviter: ADMIN, code: code.toString('hex'), email: 'mia@acme.test' });
  assert.equal(di.decode(wrongE({ o: ORG, m: MEMBER, i: ADMIN, c: code.toString('hex'), e: 'not an email' })), null, 'a bad email is a bad invite');
  assert.equal(di.decode(wrongE({ o: ORG, m: MEMBER, i: ADMIN, c: code.toString('hex') })), null, 'an invite with no email is a bad invite (round 5)');
  assert.throws(() => di.encode({ org: ORG, member: MEMBER, inviter: ADMIN, code }), /email/, 'encode never makes an invite decode refuses (round 11)');
  // A mail program's line breaks and spaces are ignored.
  assert.ok(di.decode('  ' + t.slice(0, 30) + '\n' + t.slice(30) + ' \n'));
  // Not ours, damaged, or the wrong shape.
  for (const bad of ['', 'hello', t.slice(0, -5) + '!!!!!', di.PREFIX, di.PREFIX + 'e30', t.replace(di.PREFIX, 'kosmos-computer-invite-2.'), 'x'.repeat(3000), null, 7]) {
    assert.equal(di.decode(bad), null, String(bad).slice(0, 40));
  }
  const wrong = (o) => di.PREFIX + Buffer.from(JSON.stringify({ e: 'mia@acme.test', ...o })).toString('base64url');
  assert.equal(di.decode(wrong({ o: ORG, m: MEMBER, i: ADMIN, c: 'ab' })), null, 'short code');
  assert.equal(di.decode(wrong({ o: ORG, m: 'a b', i: ADMIN, c: code.toString('hex') })), null, 'member with a space');
  assert.equal(di.decode(wrong({ o: ORG, m: MEMBER, i: 'a\u202eb', c: code.toString('hex') })), null, 'inviter not plain ASCII');
  // CONTROL: the same helper with good fields decodes.
  assert.ok(di.decode(wrong({ o: ORG, m: MEMBER, i: ADMIN, c: code.toString('hex') })));
});

test('#7116 slice 2: the round trip. The admin\'s invite, pasted on the member\'s computer, makes a request the admin\'s computer reads as its own invite', async () => {
  const dataRoot = fresh();
  const c = coordinator();
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: c.send, dataRoot });
  assert.equal(made.ok, true, made.because);
  assert.equal(made.email, 'mia@acme.test');
  assert.equal(made.because, di.SAY.made);
  // 2a round 4: once the inviter approves, the code is tied to that computer for an hour (enrolsign BOUND_MAX_AGE_MS).
  assert.match(di.SAY.made, /for 30 days, and for an hour once you approve that computer/);
  assert.equal(require('./enrolsign').CODE_MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000, 'the 30 days the sentence names');
  const kept = es.joinCodeFor(ORG, MEMBER, { dataRoot });
  assert.ok(kept, 'the code is kept on the admin\'s computer, by company and member account id');
  assert.ok(di.decode(made.invite).code.equals(kept), 'and the invite carries that same code');
  assert.equal(di.decode(made.invite).inviter, ADMIN, 'naming this admin as the inviter');
  const mac = macKey();
  const joined = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: c.send, deviceKey: mac });
  assert.equal(joined.ok, true, joined.because);
  assert.equal(joined.because, di.SAY.sent);
  assert.match(di.SAY.sent, /up to 30 minutes/, 'the member is told the request lapses (round 26; coordinator MAX_LIFE_SECS 1800)');
  // The fingerprint is the one slice 1's admin screen shows for that request.
  const prepared = es.review(c.calls.bytes, { dataRoot });
  assert.equal(prepared.inviterChecked, true, 'the admin\'s computer checks the request with its kept code');
  assert.equal(joined.fingerprint, prepared.fingerprint);
  assert.match(joined.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/);
  // The member's computer signed exactly those bytes with its own key.
  const sign = c.calls.find((x) => x.route === '/v1/org/devkey-enrol/sign');
  assert.ok(crypto.verify(null, c.calls.bytes, mac.publicKey, Buffer.from(sign.body.keySig, 'base64url')));
});

test('#7116 slice 2: an invite for another member, another company, or with another code enrols nothing', async () => {
  const dataRoot = fresh();
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot });
  assert.equal(made.ok, true);
  // Pasted on another member's computer: the coordinator builds bytes for THAT account, which deviceSign refuses.
  const someoneElse = coordinator({ caller: 'acct_other' });
  const r = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: someoneElse.send, deviceKey: macKey() });
  assert.deepEqual(r, { ok: false, because: di.SAY.notMine });
  assert.ok(!someoneElse.calls.some((x) => x.route === '/v1/org/devkey-enrol/sign'), 'no signature left this computer');
  // Pasted on a computer in another company.
  const c2 = coordinator();
  assert.deepEqual(await di.join(made.invite, { org: 'org-other', send: c2.send, deviceKey: macKey() }), { ok: false, because: di.SAY.otherCompany });
  assert.equal(c2.calls.length, 0, 'Kosmos+ is not asked');
  // A code changed in transit: the request is made, but the inviter's computer refuses it (the code hash differs).
  const d = di.decode(made.invite);
  const tampered = di.encode({ ...d, code: dk.newJoinCode() });
  const c3 = coordinator();
  assert.equal((await di.join(tampered, { org: ORG, email: 'mia@acme.test', send: c3.send, deviceKey: macKey() })).ok, true);
  const rows = await es.adminQueue({ adminId: ADMIN, dataRoot, send: async (m, route) => (route.endsWith('/pending')
    ? { ok: true, data: { pending: [{ id: 'e1', bytes: c3.calls.bytes.toString('base64url'), signedBy: [], keySigned: true }] } } : c3.send(m, route)) });
  assert.equal(rows[0].prepared, null, 'nothing for the inviter to sign');
  assert.match(rows[0].refused, /does not match the invite you sent/);
  // Garbage pasted.
  assert.deepEqual(await di.join('not an invite', { org: ORG, email: 'mia@acme.test', send: c3.send, deviceKey: macKey() }), { ok: false, because: di.SAY.badInvite });
});

test('#7116 slice 2: an invite is only made for a member Kosmos+ lists now, and a new one replaces the old code', async () => {
  const dataRoot = fresh();
  const c = coordinator();
  assert.deepEqual(await di.invite('acct_gone', { org: ORG, signing: SIGNING, send: c.send, dataRoot }), { ok: false, because: di.SAY.gone });
  assert.equal(es.joinCodeFor(ORG, 'acct_gone', { dataRoot }), null, 'no code kept for someone not listed');
  assert.deepEqual(await di.invite(MEMBER, { org: ORG, signing: null, send: c.send, dataRoot }), { ok: false, because: di.SAY.noKey, final: true });
  const a = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: c.send, dataRoot });
  const b = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: c.send, dataRoot });
  assert.ok(!di.decode(a.invite).code.equals(di.decode(b.invite).code), 'a fresh code each time');
  assert.ok(es.joinCodeFor(ORG, MEMBER, { dataRoot }).equals(di.decode(b.invite).code), 'the newest is the one kept');
});

test('#7116 slice 2: the member list keeps only plain rows, once each, and says why when it cannot be read', async () => {
  const c = coordinator({ members: [{ accountId: MEMBER, email: 'mia@acme.test' }, { accountId: MEMBER, email: 'dup@acme.test' },
    { accountId: 'acct_x', email: 'not an email' }, { accountId: '../x', email: 'x@acme.test' }, { accountId: 'acct_y', email: 'yan@acme.test' }] });
  assert.deepEqual(await di.members({ signing: SIGNING, send: c.send }), { ok: true, list: [{ member: MEMBER, email: 'mia@acme.test' }, { member: 'acct_y', email: 'yan@acme.test' }], leftOut: 1, badEmail: 1 });   // the bad email; the repeat is the same account, and ../x never reaches here (enrolsign)
  const off = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, refusal: { status: 404 } } } });
  assert.deepEqual(await di.members({ signing: SIGNING, send: off.send }), { ok: false, because: di.SAY.notYet });
  const demoted = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, refusal: { status: 403, code: 'org_not_admin' } } } });
  assert.deepEqual(await di.members({ signing: SIGNING, send: demoted.send }), { ok: false, because: di.SAY.notAdmin, final: true });
  const down = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, notSent: true, because: 'tunnel said something' } } });
  assert.deepEqual(await di.members({ signing: SIGNING, send: down.send }), { ok: false, because: di.SAY.notRead });
});

test('#7116 slice 2: the member\'s computer says what Kosmos+ answered, in fixed sentences', async () => {
  const dataRoot = fresh();
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot });
  const startRefused = (refusal) => coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, refusal } } });
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 404 }).send, deviceKey: macKey() })).because, di.SAY.notYet);
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 409 }).send, deviceKey: macKey() })).because, di.SAY.busy);
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 429 }).send, deviceKey: macKey() })).because, di.SAY.busy);
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 500 }).send, deviceKey: macKey() })).because, di.SAY.notSent);
  // 2b round 10: the relay stores no entry for a replayed call (401) or a nonce it could not issue (503): not taken.
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 401, code: 'replayed' }).send, deviceKey: macKey() })).because, di.SAY.notSent, 'a start 401 was not taken');
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused({ status: 503 }).send, deviceKey: macKey() })).because, di.SAY.notSent, 'a start 503 was not taken');
  // The sign post answered with escrowd's refusal that ends the entry, and with a key already enrolled.
  const ended = coordinator({ sign: { ok: false, code: 'devkey_bad_join', ended: true } });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: ended.send, deviceKey: macKey() }), { ok: false, because: di.SAY.ended });
  const already = coordinator({ sign: { ok: false, code: 'devkey_already_enrolled' } });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: already.send, deviceKey: macKey() }), { ok: false, because: di.SAY.already });
  // No device key made on this computer, and one that could not be read just now (try again, never "set up again").
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator().send, deviceKey: { ok: false, missing: true, because: 'x' } }), { ok: false, because: di.SAY.noDeviceKey });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator().send, deviceKey: { ok: false, retry: true, because: 'x' } }), { ok: false, because: di.SAY.keyUnread });
  // Escrowd accepted the set (the coordinator adds ended: true, the entry being done): added, never "refused".
  const accepted = coordinator({ sign: { ok: true, ended: true } });
  const acc = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: accepted.send, deviceKey: macKey() });
  assert.equal(acc.ok, true);
  assert.equal(acc.because, di.SAY.added);
  assert.match(acc.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/);
  // A refusal escrowd keeps open says so (round 7), never "Sent"; a refusal with no code: not sent.
  const keptOpen = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ sign: { ok: false, code: 'roster_signers', ended: false } }).send, deviceKey: macKey() });
  assert.equal(keptOpen.because, di.SAY.stillOpen);
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ sign: { ok: false } }).send, deviceKey: macKey() }), { ok: false, because: di.SAY.notSent });
  // Start answered with escrowd's refusal and no entry (2xx, ended: true): no nonce issued, so try again; start refused
  // with a code: the caller's checks refused it, never the invite (round 24, the relay's start).
  const noNonce = coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: true, data: { ok: false, code: 'roster_nonce_unavailable', ended: true } } } });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: noNonce.send, deviceKey: macKey() }), { ok: false, because: di.SAY.notSent }, 'no nonce turns on nothing in the invite: try again, not a new invite');
  const badJoin = coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, refusal: { status: 400, code: 'devkey_bad_join' } } } });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: badJoin.send, deviceKey: macKey() }), { ok: false, because: di.SAY.unreadable }, '2b round 16/19: a start 400 fails the same way every time, and started nothing');
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, refusal: { status: 400 } } } }).send, deviceKey: macKey() })).because, di.SAY.unreadable, 'with no code too');
  const held = coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, refusal: { status: 403, code: 'own_lineage' } } } });
  assert.deepEqual(await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: held.send, deviceKey: macKey() }), { ok: false, because: di.SAY.notAllowedUnknown },
    '2b round 9: a refusal with no words is said as unknown, never guessed as allow it or as final');
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, because: 'held for a reason we reworded', refusal: { status: 403, code: 'own_lineage' } } } }).send, deviceKey: macKey() })).because, di.SAY.notAllowedUnknown, 'words this computer does not know');
  // Round 25: the two final own_lineage sentences (macs.rs held_refusal) say retire and set up again.
  // 2b round 10: as the tunnel really sends it, wrapped (crates/tunnel coordinator.rs refusal_struct).
  const final = (said) => coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, because: 'Kosmos+ refused this computer: ' + said + ' (HTTP 403 on /v1/org/devkey-enrol, code own_lineage)', refusal: { status: 403, code: 'own_lineage' } } } });
  for (const said of ['this computer was not allowed on your account; retire this computer and set it up again',
    'this computer is still waiting to be allowed, and no other computer on your account is left to allow it; retire this computer and set it up again'])
    assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: final(said).send, deviceKey: macKey() })).because, di.SAY.notAllowedFinal, said);
  // CONTROL: the waiting sentence, which also ends in retire, is still a wait.
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: final('this computer is not allowed yet; allow it from your other computer first. If that computer is gone, retire it from your account page once it has been off for a day, then retire this computer and set it up again').send, deviceKey: macKey() })).because, di.SAY.notAllowed);
  // CONTROL: the plain waiting answer is "Sent".
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator().send, deviceKey: macKey() })).because, di.SAY.sent);
});

test('#7116 slice 2: an admin key made for another email says so, and the member list is bounded', async () => {
  assert.deepEqual(await di.members({ signing: null, theirs: true, send: coordinator().send }), { ok: false, because: di.SAY.otherEmail, final: true });
  assert.deepEqual(await di.invite(MEMBER, { org: ORG, signing: null, theirs: true, send: coordinator().send, dataRoot: fresh() }), { ok: false, because: di.SAY.otherEmail, final: true });
  const many = Array.from({ length: 700 }, (_, i) => ({ accountId: 'acct_' + i, email: 'p' + i + '@acme.test' }));
  const r = await di.members({ signing: SIGNING, send: coordinator({ members: many }).send });
  assert.equal(r.list.length, 500);
  assert.equal(r.capped, true, '2a round 17: a cut list says so');
  assert.equal(r.leftOut, 200, 'the page is told how many it does not show');
  // 2a round 13: Kosmos+ sends the oldest first, so the page keeps the newest: the one who joined last can be picked.
  assert.equal(r.list[r.list.length - 1].member, 'acct_699', 'the newest member is in the list');
  assert.equal(r.list[0].member, 'acct_200', 'the oldest 200 are the ones left out');
});

test('#7116 slice 2: the invite names the member\'s email, and a computer signed in with another email asks Kosmos+ nothing', async () => {
  const dataRoot = fresh();
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot });
  assert.equal(di.decode(made.invite).email, 'mia@acme.test');
  const c = coordinator();
  const other = await di.join(made.invite, { org: ORG, email: 'yan@acme.test', send: c.send, deviceKey: macKey() });
  assert.deepEqual(other, { ok: false, because: di.SAY.emailChanged('mia@acme.test', 'yan@acme.test') });
  // Round 40: an admin may have changed this member's email (kosmos#11812), so the refusal names both and the way out.
  assert.match(other.because, /^That invite is for mia@acme\.test, and this computer is signed in to Kosmos\+ as yan@acme\.test\./);
  // 2b round 3: there is no sign-in-again on an enrolled computer; the standing refresh brings a changed email (remote.js saveAccountEmail).
  assert.match(other.because, /picks up the new one by itself within a few minutes while Kosmos\+ remote access is on; paste the invite again then/);
  assert.doesNotMatch(other.because, /sign in/i);
  // 2b round 6: the plain mismatch (an admin pasting their own invite, a colleague's) comes first.
  assert.match(other.because, /as yan@acme\.test\. Ask your admin for one made for you\. If your email was just changed/);
  assert.equal(typeof di.SAY.otherEmail, 'string', 'the admin key\'s sentence is not replaced');
  assert.equal(c.calls.length, 0, 'not started, so the other member\'s own request is not replaced');
  // CONTROL: the same email, any case, goes on.
  assert.equal((await di.join(made.invite, { org: ORG, email: ' MIA@acme.test', send: c.send, deviceKey: macKey() })).ok, true);
});

test('#7116 slice 2: a refused signature is read as the sign route means it, not as a start', async () => {
  const dataRoot = fresh();
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot });
  const signRefused = (refusal) => coordinator({ refuse: { '/v1/org/devkey-enrol/sign': { ok: false, refusal } } });
  const say = async (refusal) => (await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: signRefused(refusal).send, deviceKey: macKey() })).because;
  assert.equal(await say({ status: 404 }), di.SAY.again, 'the entry ended: paste again, not "not yet"');
  assert.equal(await say({ status: 409 }), di.SAY.again, 'signed at the same moment: not "too many"');
  assert.equal(await say({ status: 401, code: 'replayed' }), di.SAY.notSent, 'a refusal of the call itself, not "ask for a new invite"');
  assert.equal(await say({ status: 403, code: 'org_unpaid' }), di.SAY.unpaid);
  assert.equal(await say({ status: 403, code: 'org_not_member' }), di.SAY.notInCompany);
  // A code with no status, which no tunnel sends today: pins the fail-closed branches kept for a changed tunnel.
  // A code that keeps the entry open (no status): the admins can still see it, so this computer's key is shown.
  assert.equal(await say({ code: 'roster_signers' }), di.SAY.stillOpen);
  // Round 22: a status means the coordinator refused the call, not escrowd the entry (the relay's sign route).
  assert.equal(await say({ code: 'devkey_bad_join' }), di.SAY.ended, 'no status: the entry ended, a new invite');
  assert.equal(await say({ status: 400, code: 'devkey_bad_join' }), di.SAY.notSent, 'a 400 refused the call');
  assert.equal(await say({ status: 429, code: 'rate_limited' }), di.SAY.busy, 'a rate limit is not a dead invite');
  const mk = macKey();
  const kept = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: signRefused({ code: 'roster_signers' }).send, deviceKey: mk });
  assert.equal(kept.because, di.SAY.stillOpen);
  assert.match(kept.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/, 'the key the admins will compare');
  const okAnswer = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator().send, deviceKey: mk });
  assert.equal(kept.fingerprint, okAnswer.fingerprint, 'CONTROL: the same key a sent request shows');
  // 2b round 7: a 5xx on sign may follow escrowd acting, so it may have arrived; a 4xx refusal was not taken.
  assert.equal(await say({ status: 503, code: 'devkey_bad_join' }), di.SAY.unsure, 'a 5xx on sign: it may have arrived');
  assert.equal(await say({ status: 403, code: 'org_not_admin' }), di.SAY.notSent, 'CONTROL: a 4xx refusal was not taken');
  assert.equal(await say({ status: 429 }), di.SAY.busy, '2b round 9: sign\'s call limit says wait, not try again in a moment');
  // Round 25: a refused key signature is cleared at the coordinator, so this computer sends a new one by pasting again.
  assert.equal(await say({ code: 'roster_new_key_signature' }), di.SAY.newKeySig);
  const ks = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ sign: { ok: false, code: 'roster_new_key_signature' } }).send, deviceKey: macKey() });
  assert.equal(ks.because, di.SAY.newKeySig, 'the 2xx answer too');
  assert.equal(await say({}), di.SAY.unsure, 'no answer at all: it may have arrived');
  const never = coordinator({ refuse: { '/v1/org/devkey-enrol/sign': { ok: false, notSent: true, because: 'not connected' } } });
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: never.send, deviceKey: macKey() })).because, di.SAY.again, 'it never left this computer: paste again, not "may have arrived"');
  // On start, the same 401 is not "ask for a new invite" either.
  const startRefused = coordinator({ refuse: { '/v1/org/devkey-enrol': { ok: false, refusal: { status: 401, code: 'replayed' } } } });
  assert.equal((await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: startRefused.send, deviceKey: macKey() })).because, di.SAY.notSent);
});

test('#7116 slice 2: an admin id too long for an invite makes none, and a member past the page\'s 500 can still be invited', async () => {
  const dataRoot = fresh();
  const long = { ...SIGNING, adminId: 'a'.repeat(120) + '@acme.test' };
  assert.deepEqual(await di.invite(MEMBER, { org: ORG, signing: long, send: coordinator().send, dataRoot }), { ok: false, because: di.SAY.cannotMake, final: true });   // 2a round 13: no false cause
  assert.equal(es.joinCodeFor(ORG, MEMBER, { dataRoot }), null);
  assert.deepEqual(await di.invite(MEMBER, { org: 'org with\nnewline', signing: SIGNING, send: coordinator().send, dataRoot }), { ok: false, because: di.SAY.cannotMake, final: true }, 'an org id no invite could carry makes none, and blames nobody (2a round 13)');
  const many = Array.from({ length: 700 }, (_, i) => ({ accountId: 'acct_' + i, email: 'p' + i + '@acme.test' }));
  const r = await di.invite('acct_650', { org: ORG, signing: SIGNING, send: coordinator({ members: many }).send, dataRoot });
  assert.equal(r.ok, true, r.because);
  const unpaid = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, refusal: { status: 403, code: 'org_unpaid' } } } });
  assert.deepEqual(await di.members({ signing: SIGNING, send: unpaid.send }), { ok: false, because: di.SAY.unpaid, final: true });
});

test('#7116 slice 2 round 3: an email listed for two accounts is left out, and a list with nothing usable is not "no members"', async () => {
  const twice = [{ accountId: 'acct_a', email: 'Sam@acme.test' }, { accountId: 'acct_b', email: 'sam@acme.test' }, { accountId: 'acct_c', email: 'lee@acme.test' }];
  const r = await di.members({ signing: SIGNING, send: coordinator({ members: twice }).send });
  assert.deepEqual(r, { ok: true, list: [{ member: 'acct_c', email: 'lee@acme.test' }], leftOut: 2, twins: 2 });   // 2a round 11: said why; not capped (2a round 17)
  // Round 27: that member is told why, not that they left; a member who really is gone still says gone.
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: coordinator({ members: twice }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.unclear });
  assert.deepEqual(await di.invite('acct_zz', { org: ORG, signing: SIGNING, send: coordinator({ members: twice }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.gone }, 'CONTROL');
  // Round 31: the same when nobody else is usable.
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: coordinator({ members: twice.slice(0, 2) }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.unclear });
  const junk = [{ accountId: 'acct_a', email: 'not an email' }];
  // 2a round 14: a member whose email this computer cannot read is told so at Make invite, not "no longer a member".
  const mixed = [{ accountId: 'acct_a', email: 'not an email' }, { accountId: 'acct_c', email: 'lee@acme.test' }];
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: coordinator({ members: mixed }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.badEmail });
  assert.deepEqual(await di.invite('acct_zz', { org: ORG, signing: SIGNING, send: coordinator({ members: mixed }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.gone }, 'CONTROL: someone not listed is gone');
  // 2a round 19: someone in neither set, when nobody listed is usable, hears that nobody is (both true; this pins which).
  assert.deepEqual(await di.invite('acct_zz', { org: ORG, signing: SIGNING, send: coordinator({ members: [{ accountId: 'acct_a', email: 'not an email' }] }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.noneUsable });
  // 2a round 19: no company id at all blames nobody.
  assert.deepEqual(await di.invite('acct_a', { org: '', signing: SIGNING, send: coordinator().send, dataRoot: fresh() }), { ok: false, because: di.SAY.cannotMake, final: true });
  // 2a round 15: the same when every listed email is unreadable (the list then reads as none usable).
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: coordinator({ members: [{ accountId: 'acct_a', email: 'not an email' }] }).send, dataRoot: fresh() }), { ok: false, because: di.SAY.badEmail });
  assert.deepEqual(await di.members({ signing: SIGNING, send: coordinator({ members: junk }).send }), { ok: false, because: di.SAY.noneUsable }, 'not "try again": it stays so (round 16)');
  // One account listed twice with its email is still one account, and kept.
  const again = [{ accountId: 'acct_c', email: 'lee@acme.test' }, { accountId: 'acct_c', email: 'lee@acme.test' }];
  assert.deepEqual(await di.members({ signing: SIGNING, send: coordinator({ members: again }).send }), { ok: true, list: [{ member: 'acct_c', email: 'lee@acme.test' }] }, 'and nobody is counted as left out');
  // Round 30: an admin computer not yet allowed on its account is told so.
  // 2a round 10: as the tunnel really sends it, wrapped (crates/tunnel coordinator.rs refusal_struct).
  const wrap = (said) => 'Kosmos+ refused this computer: ' + said + ' (HTTP 403 on /v1/org/devkey-enrol/members, code own_lineage)';
  const held = (because) => coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, because: wrap(because), refusal: { status: 403, code: 'own_lineage' } } } });
  // 2a round 9: the waiting sentence verbatim from relay main (macs.rs, kosmos#11930).
  assert.deepEqual(await di.members({ signing: SIGNING, send: held('this computer is not allowed yet; allow it from your other computer first. If that computer is gone, retire it from your account page once it has been off for a day, then retire this computer and set it up again').send }), { ok: false, because: di.SAY.adminNotAllowed });
  // 2a round 9: words this computer does not know are said as unknown, never as allow it or as final.
  assert.deepEqual(await di.members({ signing: SIGNING, send: held('this computer is on hold for a reason we have reworded').send }), { ok: false, because: di.SAY.adminNotAllowedUnknown });
  assert.deepEqual(await di.members({ signing: SIGNING, send: held('this computer was not allowed on your account; retire this computer and set it up again').send }), { ok: false, because: di.SAY.adminNotAllowedFinal, final: true });
  // 2a round 1: the third sentence of macs.rs held_refusal, the other final one.
  assert.deepEqual(await di.members({ signing: SIGNING, send: held('this computer is still waiting to be allowed, and no other computer on your account is left to allow it; retire this computer and set it up again').send }), { ok: false, because: di.SAY.adminNotAllowedFinal, final: true });
  // 2a round 9: a 429 is the relay's read limit, shared with the waiting list, for the list and for Make invite alike.
  const limited = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, because: 'too many reads', refusal: { status: 429 } } } });
  assert.deepEqual(await di.members({ signing: SIGNING, send: limited.send }), { ok: false, because: di.SAY.readLimit });
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: limited.send, dataRoot: fresh() }), { ok: false, because: di.SAY.readLimit });
  // 2a round 16: a lasting refusal at Make invite says final too, so the page takes Make invite away; a passing one does not.
  const notAdmin = coordinator({ refuse: { '/v1/org/devkey-enrol/members': { ok: false, because: 'x', refusal: { status: 403, code: 'org_not_admin' } } } });
  assert.deepEqual(await di.invite('acct_a', { org: ORG, signing: SIGNING, send: notAdmin.send, dataRoot: fresh() }), { ok: false, because: di.SAY.notAdmin, final: true });
  assert.equal((await di.invite('acct_a', { org: ORG, signing: SIGNING, send: limited.send, dataRoot: fresh() })).final, undefined, 'CONTROL: the read limit is not final');
  // CONTROL: an empty list really is no members.
  assert.deepEqual(await di.members({ signing: SIGNING, send: coordinator({ members: [] }).send }), { ok: true, list: [] });
});

test('#7116 slice 2 round 3: bytes that can never be right for this invite say ask for a new one, not try again', async () => {
  const inv = di.encode({ org: ORG, member: MEMBER, inviter: ADMIN, code: Buffer.alloc(16, 1), email: 'mia@acme.test' });
  const say = async (message) => (await di.join(inv, { org: ORG, email: 'mia@acme.test', send: async () => ({}), deps: { enrolsign: { startAndSign: async () => { throw new Error(message); } } } })).because;
  assert.equal(await say('the enrolment names a different inviting admin from the one asked'), di.SAY.cannotUse);
  assert.equal(await say('these bytes are not for the invite this computer joined with'), di.SAY.cannotUse);
  assert.equal(await say('these bytes carry a nonce escrowd did not issue (not 32 bytes)'), di.SAY.cannotUse);
  assert.equal(await say('these bytes enrol a different key from this computer\'s'), di.SAY.cannotUse);
  // 2b round 8: refused by this computer, so the sentence does not blame Kosmos+.
  assert.doesNotMatch(di.SAY.cannotUse, /Kosmos\+ refused/);
  // Round 30: a start that got no answer may have arrived.
  assert.equal(await say('could not start the enrolment: Kosmos+ did not answer'), di.SAY.unsure);
  // CONTROL: a coordinator that named no enrolment is worth trying again.
  assert.equal(await say('the coordinator did not name the enrolment'), di.SAY.notSent);
});

test('#7116 slice 2b round 1: through the real enrolsign, a start with no answer may have arrived, and one never sent says paste again', async () => {
  const inv = di.encode({ org: ORG, member: MEMBER, inviter: ADMIN, code: Buffer.alloc(16, 1), email: 'mia@acme.test' });
  const join = (answer) => di.join(inv, { org: ORG, email: 'mia@acme.test', send: coordinator({ refuse: { '/v1/org/devkey-enrol': answer } }).send, deviceKey: macKey() });
  // enrolsign's own wording for no answer, so a reworded answerOf cannot quietly turn this into "did not take".
  assert.equal((await join({ ok: false })).because, di.SAY.unsure);
  assert.equal((await join({ ok: false, notSent: true, because: 'not connected' })).because, di.SAY.again);
  // CONTROL: a refusal with a status says not taken.
  assert.equal((await join({ ok: false, refusal: { status: 500 } })).because, di.SAY.notSent);
  // 2b round 6: an answered start that names no entry, or sends bytes that cannot be read or decoded, was taken.
  assert.equal((await join({ ok: true, data: { bytes: 'AAAA' } })).because, di.SAY.unreadStart);
  assert.equal((await join({ ok: true, data: { id: 'e1', bytes: '!!' } })).because, di.SAY.unreadStart);
  assert.equal((await join({ ok: true, data: { id: 'e1', bytes: 'AAAA' } })).because, di.SAY.unreadStart);
});

test('#7116 slice 2b round 7: the page\'s fallback for an unreadable join answer is SAY.unsure word for word', () => {
  const page = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.ok(page.includes("'" + di.SAY.unsure.replace(/'/g, "\\'") + "'"), 'the page copy drifted from SAY.unsure');
  // CONTROL (2b round 9): the same check on a page whose copy drifted by one word finds nothing.
  const drifted = page.replace(di.SAY.unsure.replace(/'/g, "\\'"), di.SAY.unsure.replace(/'/g, "\\'").replace('to be sure', 'to check'));
  assert.notEqual(drifted, page, 'the control changed the page');
  assert.ok(!drifted.includes("'" + di.SAY.unsure.replace(/'/g, "\\'") + "'"), 'CONTROL: a drifted page copy is caught');
});

test('#7116 slice 2 round 21: every sentence join() matches is still thrown where it comes from', () => {
  const fs = require('node:fs');
  const src = (f) => fs.readFileSync(require('node:path').join(__dirname, f), 'utf8');
  const mine = src('devkeyinvite.js');
  const thrown = src('enrolsign.js') + src('devkeyenrol.js');
  const lit = (s) => s.replace(/'/g, "\\'");   // as the source spells it
  const matched = ["this computer's device key could not be read", 'these bytes enrol a key for a different company or member',
    'the enrolment names a different inviting admin from the one asked', 'these bytes are not for the invite this computer joined with',
    "these bytes enrol a different key from this computer's", 'these bytes carry a nonce escrowd did not issue'];
  for (const m of matched) {
    assert.ok(mine.includes("'" + lit(m) + "'"), 'join() matches: ' + m);
    assert.ok(thrown.includes("new Error('" + lit(m)), 'still thrown: ' + m);
  }
  // CONTROL: a sentence nobody throws is not found.
  assert.ok(!thrown.includes("new Error('these bytes are for nobody"));
});

test('#7116 slice 2 round 7: a computer with no signed-in email asks Kosmos+ nothing; a refusal that keeps the request open shows the key', async () => {
  const made = await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot: fresh() });
  for (const email of ['', '   ', undefined]) {
    const c = coordinator();
    assert.deepEqual(await di.join(made.invite, { org: ORG, email, send: c.send, deviceKey: macKey() }), { ok: false, because: di.SAY.noEmail });
    assert.equal(c.calls.length, 0, 'nothing started, so no waiting request is replaced');
  }
  assert.doesNotMatch(di.SAY.noEmail, /sign in/i, '2b round 5: an enrolled computer has no sign-in to send them to');
  const kept = coordinator({ sign: { ok: false, code: 'roster_signers', ended: false } });
  const r = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: kept.send, deviceKey: macKey() });
  assert.equal(r.because, di.SAY.stillOpen);
  assert.match(r.fingerprint, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/, 'the key the admins will compare');
  // CONTROL: a refusal with no code says not taken, and shows no key.
  const bare = await di.join(made.invite, { org: ORG, email: 'mia@acme.test', send: coordinator({ sign: { ok: false } }).send, deviceKey: macKey() });
  assert.deepEqual(bare, { ok: false, because: di.SAY.notSent });
});

test('#7116 slice 2: an invite whose code could not be kept is never handed out (round 36)', async () => {
  const blocked = path.join(SANDBOX, 'devkeyinvite-notsaved-' + process.pid);   // 2a round 13: inside this file's own sandbox
  require('fs').writeFileSync(blocked, 'a file where the data folder should be');
  try {
    assert.deepEqual(await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot: blocked }), { ok: false, because: di.SAY.notSaved });
    // CONTROL: the same call with a usable data folder makes the invite.
    assert.equal((await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot: fresh() })).ok, true);
  } finally { require('fs').rmSync(blocked, { force: true }); }
});
