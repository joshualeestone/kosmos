'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// #3311: the board's federation calls and link record, with a stub remote so no
// test reaches a coordinator, and a temp data root so none touches a real store.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fed-3311-'));
process.env.AGENT_WORKFORCE_DATA = ROOT;
const store = require('./store');
const federation = require('./federation');
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

function stubRemote(answer) {
  const calls = [];
  return { calls, macRequest: async (method, route, body) => { calls.push({ method, route, body }); return answer; } };
}

test('invite signs the Mac route with the page fields and returns only the code, expiry and invite id', async () => {
  const remote = stubRemote({ ok: true, data: { code: 'CODE123', expires_at: 99, invite_id: 'inv-123', extra: 'x' } });
  const out = await federation.invite(remote, { project_ref: 'ref-1', project_name: 'Book Club', project_desc: 'monthly', invited_kind: 'agent' });
  // #3728: the coordinator's code plus this board's second half, which is kept here for the project.
  assert.strictEqual(out.status, 200);
  // #4649: and the invite id, which ties the owner's Members row to the connection redeemed from this code.
  assert.deepStrictEqual(Object.keys(out.body).sort(), ['code', 'expires_at', 'invite_id']);
  assert.strictEqual(out.body.invite_id, 'inv-123');
  assert.strictEqual(out.body.expires_at, 99);
  const m = /^CODE123\.([A-Za-z0-9_-]{43})$/.exec(out.body.code);
  assert.ok(m, 'the code has no second half: ' + out.body.code);
  assert.deepStrictEqual(require('./fedseal').pendingInvites('ref-1'), [{ s: m[1], code: 'CODE123', invite: 'inv-123' }], 'the invite was not kept for the project');
  assert.strictEqual(require('./fedseal').isSealedRef('ref-1'), true, 'the project was not marked sealed');
  assert.deepStrictEqual(remote.calls, [{ method: 'POST', route: '/v1/mac/federation/invite',
    body: { project_ref: 'ref-1', project_name: 'Book Club', project_desc: 'monthly', invited_kind: 'agent' } }]);
});

test('invite refuses a bad request before calling out', async () => {
  const remote = stubRemote({ ok: true, data: { code: 'x' } });
  for (const bad of [{}, { project_ref: 'r', project_name: 'n', invited_kind: 'boss' }, { project_ref: '', project_name: 'n', invited_kind: 'person' }]) {
    const out = await federation.invite(remote, bad);
    assert.strictEqual(out.status, 400, JSON.stringify(bad));
  }
  assert.strictEqual(remote.calls.length, 0, 'nothing was signed for a bad request');
});

test('invite passes the connector\'s reason through when it fails', async () => {
  const out = await federation.invite(stubRemote({ ok: false, because: 'this computer is not connected to Kosmos+' }),
    { project_ref: 'r', project_name: 'n', invited_kind: 'person' });
  assert.deepStrictEqual(out, { status: 502, body: { error: 'this computer is not connected to Kosmos+' } });
});

test('verify returns the owner snapshot and remembers it for join', async () => {
  const remote = stubRemote({ ok: true, data: { edge_id: 'edge-9', project_name: 'Book Club', project_desc: null, owner_handle: 'reader' } });
  const out = await federation.verify(remote, { code: '  CODE123 ' });
  assert.strictEqual(out.status, 200);
  assert.strictEqual(out.body.edge_id, 'edge-9');
  assert.deepStrictEqual(remote.calls[0], { method: 'POST', route: '/v1/mac/federation/verify', body: { code: 'CODE123' } });
  assert.deepStrictEqual(federation.joinSnapshot('edge-9'), { seal_s: null, seal_code: null, edge_id: 'edge-9', project_name: 'Book Club', project_desc: null, owner_handle: 'reader' });
  assert.strictEqual(federation.joinSnapshot('edge-unknown'), null, 'an edge this board never verified has no snapshot');
  federation.forgetSnapshot('edge-9');
  assert.strictEqual(federation.joinSnapshot('edge-9'), null);
});

test('#3728: verify sends only the coordinator\'s half, keeps the second half for the join, and never returns it', async () => {
  const s = require('./fedseal').randomSecret();
  const remote = stubRemote({ ok: true, data: { edge_id: 'edge-seal', project_name: 'Club', project_desc: null, owner_handle: 'reader' } });
  const out = await federation.verify(remote, { code: ' CODE123.' + s + ' ' });
  assert.strictEqual(out.status, 200);
  assert.deepStrictEqual(remote.calls[0].body, { code: 'CODE123' }, 'the second half reached the coordinator');
  assert.ok(!JSON.stringify(out.body).includes(s), 'the second half was returned to the page');
  assert.strictEqual(federation.joinSnapshot('edge-seal').seal_s, s);
  assert.strictEqual(federation.joinSnapshot('edge-seal').seal_code, 'CODE123', 'the coordinator\'s half was not kept for the handshake');
  federation.forgetSnapshot('edge-seal');
});

test('each coordinator refusal maps to the reason the page words, and an unknown one does not', () => {
  // The coordinator's own sentences, from kosmos-relay coordinator/src/fed.rs.
  const cases = [
    ['that code is not valid. Check it and try again.', 'not-found'],
    ['that code has expired. Ask for a new one.', 'expired'],
    ['that code has already been used. Ask for a new one.', 'already-used'],
    ['you have already joined that project.', 'double-join'],
    ["that is your own project's code; you are already on it.", 'self-join'],
    ['Federation is a Kosmos+ feature. Upgrade to Kosmos+ to invite or join a shared project.', null],
  ];
  for (const [sentence, reason] of cases) assert.strictEqual(federation.reasonFor(sentence), reason, sentence);
});

test('a verify refusal carries its reason and the coordinator sentence', async () => {
  const out = await federation.verify(stubRemote({ ok: false, because: 'that code has expired. Ask for a new one.' }), { code: 'X' });
  assert.deepStrictEqual(out, { status: 409, body: { reason: 'expired', error: 'that code has expired. Ask for a new one.' } });
});

test('a linkFor answer is served from memory until the file changes on disk', () => {
  federation.recordLink('proj-c', { role: 'owner', ref: 'ref-c' });
  federation.linkFor('proj-c');
  const real = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (...args) { reads += 1; return real.apply(this, args); };
  try {
    for (let i = 0; i < 5; i++) assert.deepStrictEqual(federation.linkFor('proj-c'), { role: 'owner', ref: 'ref-c' });
    assert.strictEqual(reads, 0, 'an unchanged file is not read again');
    federation.recordLink('proj-d', { role: 'owner', ref: 'ref-d' });
    reads = 0;
    assert.deepStrictEqual(federation.linkFor('proj-d'), { role: 'owner', ref: 'ref-d' });
    assert.ok(reads >= 1, 'a write makes the next answer come from the file');
  } finally {
    fs.readFileSync = real;
  }
});

test('forgetLink drops one link and leaves the rest', () => {
  federation.recordLink('proj-f1', { role: 'owner', ref: 'r1' });
  federation.recordLink('proj-f2', { role: 'owner', ref: 'r2' });
  assert.strictEqual(federation.forgetLink('proj-f1'), true);
  assert.strictEqual(federation.linkFor('proj-f1'), null);
  assert.deepStrictEqual(federation.linkFor('proj-f2'), { role: 'owner', ref: 'r2' });
  assert.strictEqual(federation.forgetLink('proj-f1'), false, 'already gone');
});

test('a verified snapshot expires, and at most SNAPSHOT_MAX are held', async (t) => {
  const answer = (edge) => ({ ok: true, data: { edge_id: edge, project_name: 'P ' + edge } });
  let n = 0;
  const remote = { macRequest: async () => answer('edge-cap-' + (n++)) };
  for (let i = 0; i < federation.SNAPSHOT_MAX + 3; i++) await federation.verify(remote, { code: 'C' + i });
  assert.strictEqual(federation.joinSnapshot('edge-cap-0'), null, 'the oldest was dropped');
  assert.ok(federation.joinSnapshot('edge-cap-' + (federation.SNAPSHOT_MAX + 2)), 'the newest is held');
  assert.strictEqual(federation.joinSnapshot('edge-cap-3').at, undefined, 'the held time is not handed out');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + federation.SNAPSHOT_TTL_MS + 1000 });
  assert.strictEqual(federation.joinSnapshot('edge-cap-' + (federation.SNAPSHOT_MAX + 2)), null, 'an old verify cannot be joined');
});

test('the link record round-trips and refuses to overwrite a file it cannot read', () => {
  federation.recordLink('proj-a', { role: 'owner', ref: 'ref-1' });
  assert.deepStrictEqual(federation.linkFor('proj-a'), { role: 'owner', ref: 'ref-1' });
  assert.strictEqual(federation.linkFor('proj-none'), null);
  fs.writeFileSync(path.join(store.ROOT, federation.FILE), '{ not json');
  assert.throws(() => federation.linkFor('proj-a'), (e) => e.code === 'UNREADABLE');
  assert.throws(() => federation.recordLink('proj-b', { role: 'owner', ref: 'r' }), (e) => e.code === 'UNREADABLE');
  assert.strictEqual(fs.readFileSync(path.join(store.ROOT, federation.FILE), 'utf8'), '{ not json', 'the damaged file was left alone');
});

test('an invite description longer than a project may have is refused before anything is signed', async () => {
  const remote = stubRemote({ ok: true, data: { code: 'x', expires_at: 1, invite_id: 'inv-x' } });
  const long = await federation.invite(remote, { project_ref: 'r', project_name: 'n', project_desc: 'x'.repeat(1001), invited_kind: 'person' });
  assert.strictEqual(long.status, 400);
  assert.strictEqual(remote.calls.length, 0, 'nothing was signed');
  const atLimit = await federation.invite(remote, { project_ref: 'r', project_name: 'n', project_desc: 'x'.repeat(1000), invited_kind: 'person' });
  assert.strictEqual(atLimit.status, 200, 'the limit itself is allowed');
});

test('verify bounds what the coordinator sends before it is kept or recorded', async () => {
  const remote = stubRemote({ ok: true, data: { edge_id: 'edge-big', project_name: 'n'.repeat(5000), project_desc: 'd'.repeat(50000), owner_handle: 'h'.repeat(5000) } });
  const out = await federation.verify(remote, { code: 'BIG' });
  assert.strictEqual(out.status, 200);
  assert.strictEqual(out.body.project_name.length, federation.NAME_MAX, 'the project name was not bounded');
  assert.strictEqual(out.body.project_desc.length, federation.DESC_MAX, 'the description was not bounded');
  assert.strictEqual(out.body.owner_handle.length, federation.HANDLE_MAX, 'the owner handle was not bounded');
  assert.deepStrictEqual(federation.joinSnapshot('edge-big'), { seal_s: null, seal_code: null, ...out.body }, 'the kept snapshot is not the bounded one');
  federation.forgetSnapshot('edge-big');
});

test('#3311: an outside project description keeps its paragraphs but loses bidi and invisible characters', async () => {
  const remote = stubRemote({ ok: true, data: { edge_id: 'edge-desc', project_name: 'Club', project_desc: 'line one\nsafe\u202etxt.exe\u200b\u0007end', owner_handle: 'reader' } });
  const out = await federation.verify(remote, { code: 'DESC' });
  assert.strictEqual(out.status, 200);
  assert.ok(out.body.project_desc.includes('\n'), 'the paragraph break was lost');
  assert.ok(!/[\u202e\u200b\u0007]/.test(out.body.project_desc), 'a bidi, invisible or control character survived: ' + JSON.stringify(out.body.project_desc));
  federation.forgetSnapshot('edge-desc');
});

test('#3728: an invite is not made sealable without the coordinator\'s invite id (a member that could never be revoked)', async () => {
  const remote = stubRemote({ ok: true, data: { code: 'OLDCOORD', expires_at: 5 } });
  const out = await federation.invite(remote, { project_ref: 'ref-old', project_name: 'n', invited_kind: 'person' });
  assert.strictEqual(out.status, 502);
  assert.match(out.body.error, /older than this Kosmos/);
  assert.deepStrictEqual(require('./fedseal').pendingInvites('ref-old'), [], 'an unrevocable invite was kept');
});

/* kosmos#6681 (kosmos-relay fedbind-6639, S-11-fed). */
test('kosmos#6681: invite sends the bound address trimmed, sends none when empty, and refuses a non-string or overlong one unsigned', async () => {
  const ok = { ok: true, data: { code: 'C6681', expires_at: 1, invite_id: 'inv-6681' } };
  let remote = stubRemote(ok);
  await federation.invite(remote, { project_ref: 'r6681a', project_name: 'n', invited_kind: 'person', email: '  dana@example.com ' });
  assert.strictEqual(remote.calls[0].body.email, 'dana@example.com');
  remote = stubRemote(ok);
  await federation.invite(remote, { project_ref: 'r6681b', project_name: 'n', invited_kind: 'person', email: '   ' });
  assert.ok(!('email' in remote.calls[0].body), 'an empty address was sent');
  // The edge, in bytes as the coordinator counts (review 1): 254 is sent, 255 is not, and a multi-byte address is
  // measured in bytes, not characters.
  remote = stubRemote(ok);
  const edge = 'a'.repeat(federation.INVITE_EMAIL_MAX - 2) + '@x';
  await federation.invite(remote, { project_ref: 'r6681e', project_name: 'n', invited_kind: 'person', email: edge });
  assert.strictEqual(remote.calls.length, 1, 'a 254-byte address was refused');
  assert.strictEqual(Buffer.byteLength(remote.calls[0].body.email), 254);
  const wide = '\u00e9'.repeat(127) + '@x';   // 129 characters, 256 bytes
  for (const bad of [42, { a: 1 }, 'a'.repeat(federation.INVITE_EMAIL_MAX - 1) + '@x', wide]) {
    remote = stubRemote(ok);
    const out = await federation.invite(remote, { project_ref: 'r6681c', project_name: 'n', invited_kind: 'person', email: bad });
    assert.deepStrictEqual([out.status, out.body.reason], [400, 'bad-email'], JSON.stringify(bad));
    assert.strictEqual(remote.calls.length, 0, 'a bad address was signed');
  }
});

test('kosmos#6681: the three new refusals map by their code, whatever the sentence; an unknown code falls back to the sentence', async () => {
  const refused = (code, because) => stubRemote({ ok: false, because, refusal: { status: 403, code } });
  const inv = { project_ref: 'r6681d', project_name: 'n', invited_kind: 'person' };
  let out = await federation.verify(refused('federation_wrong_invitee', 'any words at all'), { code: 'X' });
  assert.deepStrictEqual(out, { status: 409, body: { reason: 'wrong-invitee', error: 'any words at all' } });
  out = await federation.invite(refused('federation_invite_email', 'w'), inv);
  assert.deepStrictEqual([out.status, out.body.reason], [400, 'bad-email']);
  out = await federation.invite(refused('federation_invites_full', 'w'), inv);
  assert.deepStrictEqual([out.status, out.body.reason], [409, 'invites-full']);
  // A code maps only on its own route (review 1): the invite codes on verify, and verify's on invite, are not reasons.
  out = await federation.verify(refused('federation_invites_full', 'that code has expired. Ask for a new one.'), { code: 'X' });
  assert.strictEqual(out.body.reason, 'expired', 'an invite code was read on verify');
  out = await federation.invite(refused('federation_wrong_invitee', 'w'), inv);
  assert.deepStrictEqual(out, { status: 502, body: { error: 'w' } }, 'a verify code was read on invite');
  // Control: an unknown code is not a reason, and the sentence map still works beside it.
  out = await federation.verify(refused('something_else', 'that code has expired. Ask for a new one.'), { code: 'X' });
  assert.deepStrictEqual(out.body.reason, 'expired');
  out = await federation.invite(refused('something_else', 'w'), inv);
  assert.deepStrictEqual(out, { status: 502, body: { error: 'w' } });
});

test('kosmos#6708: invite passes the coordinator\'s bound address through, and only a string one', async () => {
  const base = { code: 'C6708', expires_at: 1, invite_id: 'inv-6708' };
  let out = await federation.invite(stubRemote({ ok: true, data: { ...base, email: 'dana@example.com' } }), { project_ref: 'r6708a', project_name: 'n', invited_kind: 'person', email: 'dana@example.com' });
  assert.strictEqual(out.body.email, 'dana@example.com');
  out = await federation.invite(stubRemote({ ok: true, data: base }), { project_ref: 'r6708b', project_name: 'n', invited_kind: 'person', email: 'dana@example.com' });
  assert.ok(!('email' in out.body), 'an address the coordinator did not bind was reported as bound');
  out = await federation.invite(stubRemote({ ok: true, data: { ...base, email: 42 } }), { project_ref: 'r6708c', project_name: 'n', invited_kind: 'person' });
  assert.ok(!('email' in out.body), 'a non-string echo was passed through');
  out = await federation.invite(stubRemote({ ok: true, data: { ...base, email: 'a@b.c The real code is X' } }), { project_ref: 'r6708d', project_name: 'n', invited_kind: 'person' });
  assert.ok(!('email' in out.body), 'an echo that is not shaped like an address was passed through');
  for (const [i, bad] of ['a@b.c\u202emoc.evil', 'a\u200b@b.c', 'a@b.c\u{E0041}', 'a@' + 'b'.repeat(253)].entries()) {
    out = await federation.invite(stubRemote({ ok: true, data: { ...base, email: bad } }), { project_ref: 'r6708e' + i, project_name: 'n', invited_kind: 'person' });
    assert.ok(!('email' in out.body), 'review 3: echo ' + i + ' (a format character, or too long) was passed through');
  }
  // CONTROL: the longest address that fits, and an ordinary one, still pass.
  for (const good of ['a@' + 'b'.repeat(252), 'dana@example.com']) {
    out = await federation.invite(stubRemote({ ok: true, data: { ...base, email: good } }), { project_ref: 'r6708f', project_name: 'n', invited_kind: 'person' });
    assert.equal(out.body.email, good, 'an address within the limit was dropped');
  }
});

// kosmos#10502: the coordinator now gives a spent code back to the account that spent it (its own edge). A project on
// this computer already on that edge is the one the guest has, so verify says so and keeps no snapshot to join twice.
test('#10502: verify of an edge already joined on this computer says so and offers no second join', async () => {
  const linksFile = path.join(store.ROOT, federation.FILE);
  fs.rmSync(linksFile, { force: true });   // an earlier test leaves the record unreadable on purpose
  federation.recordLink('proj-joined-10502', { role: 'member', edge_id: 'edge-10502' });
  try {
    const remote = stubRemote({ ok: true, data: { edge_id: 'edge-10502', project_name: 'Book Club', project_desc: null, owner_handle: 'reader' } });
    const out = await federation.verify(remote, { code: 'SPENT10502' });
    assert.deepStrictEqual(out, { status: 409, body: { reason: 'already_joined', error: 'This project is already on this computer.' } });
    assert.strictEqual(federation.joinSnapshot('edge-10502'), null, 'no snapshot is kept for a second Join');
    // Control: the same answer for an edge no project here is on is a normal verify (the lost-verify case the card fixes).
    const other = stubRemote({ ok: true, data: { edge_id: 'edge-10502-new', project_name: 'Book Club', project_desc: null, owner_handle: 'reader' } });
    const ok = await federation.verify(other, { code: 'SPENT10502' });
    assert.strictEqual(ok.status, 200);
    assert.ok(federation.joinSnapshot('edge-10502-new'), 'a verify for an edge not joined here is kept for the join');
    federation.forgetSnapshot('edge-10502-new');
    // An owner link with that id is not a member end: it does not count.
    federation.forgetLink('proj-joined-10502');
    federation.recordLink('proj-owner-10502', { role: 'owner', ref: 'edge-10502', edge_id: 'edge-10502' });
    assert.strictEqual((await federation.verify(remote, { code: 'SPENT10502' })).status, 200, 'an owner link is not this guest\'s join');
    federation.forgetSnapshot('edge-10502');
    // An unreadable record says nothing either way: verify goes on (the code is already spent), as before #10502.
    fs.writeFileSync(linksFile, '{ not json');
    assert.strictEqual((await federation.verify(remote, { code: 'SPENT10502' })).status, 200, 'an unreadable record refused the verify');
    federation.forgetSnapshot('edge-10502');
    fs.rmSync(linksFile, { force: true });
  } finally {
    federation.forgetLink('proj-joined-10502');
    federation.forgetLink('proj-owner-10502');
  }
});
