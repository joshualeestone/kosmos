'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8710 slice 5b: the hand-overs waiting for an admin, and approving one (engine/handoverapprove.js). The
 * coordinator is stood in for by a `send` function and engine/handoversign.js by a `sign` object, so what is tested here
 * is what this file decides: which entries are shown, and that only the one shown, unchanged, is ever signed. The
 * signing itself is engine/handoversign-8819.test.js's.
 *
 *   node --test engine/handoverapprove-8710.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ha = require('./handoverapprove');

const ORG = 'org1';
const ROW = { id: 'h1', org: ORG, from: 'acct-a', to: 'acct-b', from_email: 'a@x.test', to_email: 'b@x.test', agents: ['notes', 'helper'], created_at: 1800000000 };
const SHOWN = { id: 'h1', from: 'acct-a', to: 'acct-b', agents: ['notes', 'helper'] };
const SIGNING = { adminId: 'a1', expectedKey: Buffer.alloc(65), keyFile: '/nowhere' };

/* A coordinator answering the pending route with `rows`, recording every call. */
function coordinator(rows) {
  const calls = [];
  const send = async (method, route, body) => {
    calls.push({ method, route, body });
    return { ok: true, data: { handovers: rows } };
  };
  return { send, calls };
}
/* A stand-in for handoversign: review answers `reviewed` (or throws), approveAndSend answers `answer` (or throws). */
function signer({ reviewed = { signed: false, prepared: {} }, reviewThrows = null, answer = { ok: true, signed: true }, sendThrows = null } = {}) {
  const seen = { review: [], send: [] };
  return {
    seen,
    async review(expect) { seen.review.push(expect); if (reviewThrows) throw reviewThrows; return reviewed; },
    async approveAndSend(r, opts) { seen.send.push({ r, opts }); if (sendThrows) throw sendThrows; return answer; },
  };
}

test('pending: the route is asked with an empty body, and a good row comes back with its emails beside the account ids', async () => {
  const c = coordinator([ROW]);
  const r = await ha.pending({ org: ORG, send: c.send });
  assert.deepEqual(c.calls, [{ method: 'POST', route: '/v1/mac/org/handover/pending', body: {} }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.list, [{ id: 'h1', org: ORG, from: 'acct-a', to: 'acct-b', agents: ['notes', 'helper'], fromEmail: 'a@x.test', toEmail: 'b@x.test', createdAt: 1800000000 }]);
});

test('pending: a 404 (the switch is off) is an empty list; any other failure says Kosmos+ could not be asked', async () => {
  const off = await ha.pending({ org: ORG, send: async () => ({ ok: false, because: 'x', refusal: { status: 404, code: null } }) });
  assert.deepEqual(off, { ok: true, list: [] });
  const down = await ha.pending({ org: ORG, send: async () => ({ ok: false, because: 'the tunnel said something' }) });
  assert.deepEqual(down, { ok: false, because: ha.SAY.notRead });
  // CONTROL: a 403 is not read as "nothing waits".
  const refused = await ha.pending({ org: ORG, send: async () => ({ ok: false, because: 'x', refusal: { status: 403, code: 'nope' } }) });
  assert.deepEqual(refused, { ok: false, because: ha.SAY.notRead });
});

test('approve: with no appDir given, an appDir the signing options carry is kept (kosmos#11632)', async () => {
  const s = signer();
  const r = await ha.approve(SHOWN, { org: ORG, signing: { ...SIGNING, appDir: '/from-signing' }, send: coordinator([ROW]).send, sign: s });
  assert.equal(r.ok, true);
  assert.equal(s.seen.send[0].opts.appDir, '/from-signing');
});

test('pending: with no company nothing is asked', async () => {
  const c = coordinator([ROW]);
  assert.deepEqual(await ha.pending({ org: '', send: c.send }), { ok: true, list: [] });
  assert.equal(c.calls.length, 0);
});

test('pending: rows that are not what the route promises are left out, and only those', async () => {
  const bad = [
    { ...ROW, id: 'h/2' },
    { ...ROW, id: 'h3', org: 'other' },
    { ...ROW, id: 'h4', to: 'acct-a' },
    { ...ROW, id: 'h5', agents: [] },
    { ...ROW, id: 'h6', agents: ['notes', 'notes'] },
    { ...ROW, id: 'h7', agents: ['notes', 7] },
    { ...ROW, id: 'h8', from: '' },
    null,
  ];
  const r = await ha.pending({ org: ORG, send: coordinator([...bad, ROW]).send });
  assert.deepEqual(r.list.map((e) => e.id), ['h1'], 'a malformed row was shown, or the good one was dropped');
  // An email that is not a string is shown as unknown, and the entry still stands on its account ids.
  const odd = await ha.pending({ org: ORG, send: coordinator([{ ...ROW, from_email: null, to_email: 5 }]).send });
  assert.equal(odd.list.length, 1);
  assert.equal(odd.list[0].fromEmail, null);
  assert.equal(odd.list[0].toEmail, null);
});

test('pending (#11632): an answer with no list, or only unreadable rows, says Kosmos+ could not be asked; an empty list is nothing waiting', async () => {
  for (const data of [undefined, null, {}, { handovers: 'x' }]) {
    const r = await ha.pending({ org: ORG, send: async () => ({ ok: true, data }) });
    assert.deepEqual(r, { ok: false, because: ha.SAY.notRead }, JSON.stringify(data));
  }
  assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([{ ...ROW, id: 'h/2' }, null]).send }), { ok: false, because: ha.SAY.notRead });
  assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([{ ...ROW, org: 'other' }]).send }), { ok: false, because: ha.SAY.notRead }, 'a list of only another company\'s rows was read as nothing waiting');
  // Two readable rows for one id that differ: a contradiction, not a choice. CONTROL: an exact repeat is shown once.
  assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([ROW, { ...ROW, agents: ['notes'] }]).send }), { ok: false, because: ha.SAY.notRead });
  assert.equal((await ha.pending({ org: ORG, send: coordinator([ROW, ROW]).send })).list.length, 1);
  // CONTROL: an empty list is the ordinary "nothing waits", and one good row beside a bad one is shown.
  assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([]).send }), { ok: true, list: [] });
  assert.deepEqual((await ha.pending({ org: ORG, send: coordinator([null, ROW]).send })).list.map((e) => e.id), ['h1']);
});

test('pending (#11632): a hand-over listed twice the same way is shown once; listed twice differently, nothing is shown', async () => {
  const r = await ha.pending({ org: ORG, send: coordinator([ROW, { ...ROW }, { ...ROW, id: 'h2' }]).send });
  assert.deepEqual(r.list.map((e) => e.id), ['h1', 'h2']);
  const odd = await ha.pending({ org: ORG, send: coordinator([ROW, { ...ROW, id: 'h2' }, { ...ROW, agents: ['other'] }]).send });
  assert.deepEqual(odd, { ok: false, because: ha.SAY.notRead });
  // Rows that differ only in what the admin reads (an email, the time) are a contradiction too.
  for (const other of [{ from_email: 'z@x.test' }, { to_email: 'z@x.test' }, { created_at: 1800000001 }]) {
    assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([ROW, { ...ROW, ...other }]).send }), { ok: false, because: ha.SAY.notRead }, JSON.stringify(other));
  }
  // kosmos#11638: an unreadable row naming a listed hand-over is a disagreement too. CONTROL: an unreadable row with an
  // id that names nothing listed leaves the good row shown.
  for (const twin of [{ ...ROW, org: 'other' }, { ...ROW, agents: ['a', 'a'] }, { ...ROW, from: ROW.to }]) {
    assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([ROW, twin]).send }), { ok: false, because: ha.SAY.notRead }, JSON.stringify(twin));
  }
  assert.deepEqual((await ha.pending({ org: ORG, send: coordinator([ROW, { ...ROW, id: 'h9', org: 'other' }]).send })).list.map((e) => e.id), ['h1']);
  // Past the 50 shown, too: a contradiction after the cap still means nothing is shown.
  const many = Array.from({ length: 55 }, (_, i) => ({ ...ROW, id: 'h' + (i + 1) }));
  assert.deepEqual(await ha.pending({ org: ORG, send: coordinator([...many, { ...ROW, agents: ['other'] }]).send }), { ok: false, because: ha.SAY.notRead });
  // CONTROL: the same 55 with no contradiction show the first 50.
  assert.equal((await ha.pending({ org: ORG, send: coordinator(many).send })).list.length, 50);
});

test('approve: signs exactly the entry shown, read again first, with this Mac\'s admin key', async () => {
  const c = coordinator([ROW]);
  const s = signer();
  const r = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, appDir: '/app', send: c.send, sign: s });
  assert.deepEqual(r, { ok: true, because: ha.SAY.approved });
  assert.equal(c.calls.length, 1, 'the list was not read again before signing');
  assert.deepEqual(s.seen.review, [{ org: ORG, id: 'h1', from: 'acct-a', to: 'acct-b', agents: ['notes', 'helper'] }]);
  assert.equal(s.seen.send.length, 1);
  assert.equal(s.seen.send[0].opts.adminId, 'a1');
  assert.equal(s.seen.send[0].opts.keyFile, '/nowhere');
  assert.equal(s.seen.send[0].opts.appDir, '/app');
});

test('approve: nothing is signed when the entry is gone, or differs from what was shown in any part', async () => {
  const cases = [
    ['gone', [], ha.SAY.gone],
    ['other successor', [{ ...ROW, to: 'acct-c' }], ha.SAY.changed],
    ['other leaver', [{ ...ROW, from: 'acct-c' }], ha.SAY.changed],
    ['agents reordered', [{ ...ROW, agents: ['helper', 'notes'] }], ha.SAY.changed],
    ['an agent added', [{ ...ROW, agents: ['notes', 'helper', 'clerk'] }], ha.SAY.changed],
  ];
  for (const [what, rows, because] of cases) {
    const s = signer();
    const r = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send: coordinator(rows).send, sign: s });
    assert.deepEqual(r, { ok: false, because }, what);
    assert.equal(s.seen.review.length + s.seen.send.length, 0, `${what}: the signer was asked`);
  }
});

test('approve: with no admin key here nothing is asked of Kosmos+ or the signer', async () => {
  const c = coordinator([ROW]);
  const s = signer();
  assert.deepEqual(await ha.approve(SHOWN, { org: ORG, signing: null, send: c.send, sign: s }), { ok: false, because: ha.SAY.noKey });
  assert.equal(c.calls.length, 0);
  assert.equal(s.seen.review.length, 0);
});

test('approve: the signer\'s own refusal is said, a cancelled Touch ID asks again, and an approval already made is said as one', async () => {
  const send = coordinator([ROW]).send;
  const refused = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ reviewThrows: Object.assign(new Error('Kosmos+ asked you to sign a different hand-over from the one shown, so nothing was signed'), { code: 'mismatch' }) }) });
  assert.deepEqual(refused, { ok: false, because: ha.SAY.mismatch });
  // A missing helper is told apart; anything else thrown (here a TypeError's words) never reaches the screen.
  const noHelper = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ sendThrows: Object.assign(new Error('any words'), { code: 'noHelper' }) }) });
  assert.deepEqual(noHelper, { ok: false, because: ha.SAY.noHelper });
  const odd = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ sendThrows: new TypeError('/Users/someone/app/bin/kosmos-se: cannot read') }) });
  assert.deepEqual(odd, { ok: false, because: ha.SAY.notSent });
  // A request that failed is "not taken, try again", never "Kosmos+ sent the wrong thing".
  const failed = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ reviewThrows: new Error('Kosmos+ did not give the hand-over to sign; try again in a moment') }) });
  assert.deepEqual(failed, { ok: false, because: ha.SAY.notSent });
  const oddReview = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ reviewThrows: new TypeError('x is undefined') }) });
  assert.deepEqual(oddReview, { ok: false, because: ha.SAY.notSent });
  // Sorted by handoversign's code, never by its words: the same words without the code are "not taken".
  const marked = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ reviewThrows: Object.assign(new Error('any words'), { code: 'mismatch' }) }) });
  assert.deepEqual(marked, { ok: false, because: ha.SAY.mismatch });
  const unmarked = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ reviewThrows: new Error('Kosmos+ asked you to sign a different hand-over from the one shown, so nothing was signed') }) });
  assert.deepEqual(unmarked, { ok: false, because: ha.SAY.notSent });

  const cancelled = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ sendThrows: Object.assign(new Error('it was not signed; ask again to sign it'), { askAgain: true }) }) });
  // The helper's own words are wrapped into that error; they never reach the screen.
  assert.deepEqual(cancelled, { ok: false, because: ha.SAY.notSignedAsk, askAgain: true });

  // Kosmos+ saying it was already approved is its claim: not called approved here, and nothing is signed.
  const s = signer({ reviewed: { signed: true, kosmosSays: true } });
  assert.deepEqual(await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: s }), { ok: false, because: ha.SAY.already, kosmosSays: true });
  assert.equal(s.seen.send.length, 0, 'an approved hand-over was signed again');
});

test('approve: an answer that does not say the record was kept is not called approved', async () => {
  const send = coordinator([ROW]).send;
  for (const answer of [{ ok: true }, { ok: true, signed: false }, null]) {
    const r = await ha.approve(SHOWN, { org: ORG, signing: SIGNING, send, sign: signer({ answer }) });
    assert.deepEqual(r, { ok: false, because: ha.SAY.notSent }, JSON.stringify(answer));
  }
});

test('handoversign marks its refusals with the codes approve() sorts by', async () => {
  const hs = require('./handoversign');
  // A coordinator answering bytes that cannot be read: the real review refuses with code 'mismatch'.
  const send = async () => ({ ok: true, data: { bytes: '!!', nonce: 'AA', generation: 1 } });
  await assert.rejects(hs.review({ org: ORG, id: 'h1', from: 'acct-a', to: 'acct-b', agents: ['notes'] }, { send }), (e) => e.code === 'mismatch');
  // A failed request carries no code, so it reads as "not taken, try again".
  await assert.rejects(hs.review({ org: ORG, id: 'h1', from: 'acct-a', to: 'acct-b', agents: ['notes'] }, { send: async () => ({ ok: false, because: 'x' }) }), (e) => e.code === undefined);
});

test('the sentences carry no em dash, and each is a whole sentence', () => {
  for (const s of Object.values(ha.SAY)) { assert.ok(!s.includes('\u2014'), s); assert.match(s, /^[A-Z].*\.$/, s); }
});
