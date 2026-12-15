'use strict';
/**
 * kosmos#10756: POST /api/org/preview { member: true } offers a member's move with a one-time ticket that enroll accepts
 * with no code; { member: true, peek: true } says only whether the account is in a company or family and issues NO
 * ticket, so a ticket a code or a family's words are waiting on survives it. The engine's two calls are stubbed on the
 * module the route reads, so nothing here can reach a coordinator.
 *   node --test server.memberconnect-10756.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memberconnect-10756-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memberconnect-10756-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memberconnect-10756-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memberconnect-10756-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memberconnect-10756-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const oe = require('./engine/orgenroll');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ }
  }
});
async function call(p, body, headers) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, {
    method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || { 'sec-fetch-site': 'same-origin' }), body: JSON.stringify(body),
  });
  let json = null; try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
const ORG = { id: 'org_1', name: 'Acme', slug: 'acme', kind: 'company' };
const CONSENT = { reports: ['project names'], backsUp: [], readers: ['you'], never: ['keys'] };

/* Stubs the engine calls the route makes, records them, and restores them after the test. */
function stub(t, fns) {
  const was = {};
  const calls = [];
  for (const [k, f] of Object.entries(fns)) { was[k] = oe[k]; oe[k] = async (...a) => { calls.push({ fn: k, args: a }); return f(...a); }; }
  t.after(() => { for (const k of Object.keys(was)) oe[k] = was[k]; });
  return calls;
}

test('#10756: { member: true } is a ticketed move, and enroll takes it with no code', async (t) => {
  const calls = stub(t, {
    memberPreview: () => ({ ok: true, move: true, org: ORG, role: 'member', consent: CONSENT, served: 'a'.repeat(64), salt: null }),
    enroll: (code, accepted, opts) => ({ ok: true, org: ORG, role: 'member', seen: { code, accepted, hash: opts && opts.consentHash } }),
  });
  const p = await call('/api/org/preview', { member: true });
  assert.equal(p.status, 200);
  assert.equal(p.json.ok, true); assert.equal(p.json.move, true); assert.equal(typeof p.json.ticket, 'string');
  assert.deepEqual(p.json.org, { name: 'Acme', slug: 'acme', kind: 'company' }, 'the page saw more than the name, slug and kind');
  const e = await call('/api/org/enroll', { accepted: true, ticket: p.json.ticket });
  assert.equal(e.json.ok, true, JSON.stringify(e.json));
  const en = calls.find((c) => c.fn === 'enroll');
  assert.ok(en, 'enroll was not called');
  assert.equal(en.args[0], null, 'the move sent a code');
  assert.equal(en.args[2].consentHash, 'a'.repeat(64), 'the words shown were not bound to the move');
  // The ticket is one use.
  const again = await call('/api/org/enroll', { accepted: true, ticket: p.json.ticket });
  assert.equal(again.json.code, 'org_ticket');
});

test('#10756: a member ticket does not join with a code, and a refused member preview issues no ticket', async (t) => {
  let member = true;
  stub(t, {
    memberPreview: () => member ? { ok: true, move: true, org: ORG, role: 'member', consent: CONSENT, served: 'b'.repeat(64) } : { ok: false, code: 'org_not_member', because: oe.SAY.org_not_member },
    enroll: () => ({ ok: true, org: ORG, role: 'member' }),
  });
  const p = await call('/api/org/preview', { member: true });
  const withCode = await call('/api/org/enroll', { accepted: true, ticket: p.json.ticket, code: 'ACME-JOIN-1234' });
  assert.equal(withCode.json.code, 'org_ticket', 'a move ticket joined with a code');
  member = false;
  const no = await call('/api/org/preview', { member: true });
  assert.equal(no.json.ok, false); assert.equal(no.json.code, 'org_not_member'); assert.equal('ticket' in no.json, false);
});

test('#10756: peek answers the name and kind with no ticket, and a ticket already issued survives it', async (t) => {
  let peek = { member: true, org: { name: 'Acme', slug: 'acme', kind: 'family' } };
  const calls = stub(t, {
    memberPreview: () => ({ ok: true, move: true, org: ORG, role: 'member', consent: CONSENT, served: 'c'.repeat(64) }),
    memberPeek: () => peek,
    enroll: () => ({ ok: true, org: ORG, role: 'member' }),
  });
  const p = await call('/api/org/preview', { member: true });
  const k = await call('/api/org/preview', { member: true, peek: true });
  assert.deepEqual(k.json, { ok: true, member: true, org: { name: 'Acme', slug: 'acme', kind: 'family' } });
  assert.equal(calls.filter((c) => c.fn === 'memberPreview').length, 1, 'the peek fetched the words');
  const e = await call('/api/org/enroll', { accepted: true, ticket: p.json.ticket });
  assert.equal(e.json.ok, true, 'the peek replaced the ticket the move was waiting on: ' + JSON.stringify(e.json));
  peek = { member: false };
  assert.deepEqual((await call('/api/org/preview', { member: true, peek: true })).json, { ok: false, member: false });
  peek = { member: null };
  assert.deepEqual((await call('/api/org/preview', { member: true, peek: true })).json, { ok: false, member: null }, 'a failed read was said as not a member');
});

test('#10756: an agent cannot peek or preview a member move', async (t) => {
  const calls = stub(t, { memberPreview: () => ({ ok: false }), memberPeek: () => ({ member: true, org: ORG }) });
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => b.restore());
  const asLeo = { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  for (const body of [{ member: true }, { member: true, peek: true }]) {
    const r = await call('/api/org/preview', body, asLeo);
    assert.equal(r.status, 403, JSON.stringify(body) + ' answered an agent');
  }
  assert.equal(calls.length, 0, 'an agent call reached the engine');
});

test('#11198: the peek answers the invites by id and name only, and an invite joins only with its own ticket', async (t) => {
  const A = 'invite:' + 'a'.repeat(24), B = 'invite:' + 'b'.repeat(24);
  const calls = stub(t, {
    memberPeek: () => ({ member: false, invites: [{ id: 'a'.repeat(24), name: 'Acme', secret: 'x' }] }),
    preview: () => ({ ok: true, org: ORG, role: 'member', consent: CONSENT, served: 'c'.repeat(64) }),
    enroll: () => ({ ok: true, org: ORG, role: 'member' }),
  });
  const k = await call('/api/org/preview', { member: true, peek: true });
  assert.deepEqual(k.json, { ok: false, member: false, invites: [{ id: 'a'.repeat(24), name: 'Acme' }] });
  const p = await call('/api/org/preview', { code: A });
  const other = await call('/api/org/enroll', { code: B, accepted: true, ticket: p.json.ticket });
  assert.equal(other.json.code, 'org_ticket', 'a ticket for one invite joined by another');
  assert.equal(calls.filter((c) => c.fn === 'enroll').length, 0);
  const e = await call('/api/org/enroll', { code: A, accepted: true, ticket: p.json.ticket });
  assert.equal(e.json.ok, true, JSON.stringify(e.json));
});
