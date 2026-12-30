'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7116 step 2, slice 2a (engine/devkeyinvite.js): an admin's computer makes a computer's invite for a member and
 * keeps its code. The coordinator's members route is stood in for by a function; the member's computer pasting the
 * invite is slice 2b.
 *
 *   node --test engine/devkeyinvite-7116.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const di = require('./devkeyinvite');
const es = require('./enrolsign');
const dk = require('./devkeyenrol');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-'));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const d = path.join(SANDBOX, 'case-' + (++n)); fs.mkdirSync(d, { recursive: true }); return d; };

const ORG = 'org-acme';
const MEMBER = 'acct_member7';
const ADMIN = 'boss@acme.test';
const SIGNING = { adminId: ADMIN, keyFile: '/nonexistent', expectedKey: Buffer.alloc(65) };

/* A coordinator: `members` is what the members route lists. */
function coordinator({ members = [{ accountId: MEMBER, email: 'mia@acme.test' }, { accountId: 'acct_boss', email: ADMIN }], refuse } = {}) {
  const calls = [];
  const send = async (method, route, body) => {
    calls.push({ method, route, body });
    if (refuse && refuse[route]) return refuse[route];
    if (route === '/v1/org/devkey-enrol/members') return { ok: true, data: { members } };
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

test('#7116 slice 2: the admin\'s invite carries the code kept on this computer, this admin and the member\'s email', async () => {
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
  assert.equal(di.decode(made.invite).member, MEMBER);
  assert.equal(di.decode(made.invite).email, 'mia@acme.test', 'Kosmos+\'s email for that member');
  assert.equal(di.decode(made.invite).org, ORG);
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

test('#7116 slice 2: an invite whose code could not be kept is never handed out (round 36)', async () => {
  const blocked = path.join(SANDBOX, 'devkeyinvite-notsaved-' + process.pid);   // 2a round 13: inside this file's own sandbox
  require('fs').writeFileSync(blocked, 'a file where the data folder should be');
  try {
    assert.deepEqual(await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot: blocked }), { ok: false, because: di.SAY.notSaved });
    // CONTROL: the same call with a usable data folder makes the invite.
    assert.equal((await di.invite(MEMBER, { org: ORG, signing: SIGNING, send: coordinator().send, dataRoot: fresh() })).ok, true);
  } finally { require('fs').rmSync(blocked, { force: true }); }
});
