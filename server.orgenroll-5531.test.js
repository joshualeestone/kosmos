'use strict';
/**
 * kosmos#5531 (Enterprise E0.2): the board's routes. Joining or leaving a company is the PERSON's, from the screen
 * (isViaScreen): an agent token is refused before anything is read or sent. GET /api/org reports this world's own
 * record and sends nothing. The sandbox has no Kosmos+ identity, so a signed call is refused by engine/remote.js
 * before any tunnel runs: nothing here can reach a real coordinator.
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-orgenroll-5531-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-orgenroll-5531-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-orgenroll-5531-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-orgenroll-5531-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-orgenroll-5531-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ }
  }
});

async function call(p, { method = 'POST', body, headers } = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, {
    method, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null; try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
const SCREEN = { 'sec-fetch-site': 'same-origin' };
const enrollmentFile = () => path.join(store.ROOT, oe.ENROLLMENT_FILE);

test('#5531: an agent cannot preview, join or leave a company; nothing is written', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => b.restore());
  assert.ok(store.ROOT.startsWith(SANDBOX), 'not sandboxed: ' + store.ROOT);
  const asLeo = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  for (const p of ['/api/org/preview', '/api/org/enroll', '/api/org/leave']) {
    const r = await call(p, { body: { code: 'ACME-JOIN-1234', accepted: true }, headers: asLeo });
    assert.equal(r.status, 403, p + ' answered an agent: ' + JSON.stringify(r));
  }
  assert.equal(fs.existsSync(enrollmentFile()), false, 'an agent call wrote an enrollment');
});

test('#5531: from the screen, a decline sends nothing and records nothing; a preview reaches the engine', async () => {
  const no = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: false }, headers: SCREEN });
  assert.equal(no.status, 200);
  assert.equal(no.json.ok, false); assert.equal(no.json.declined, true, JSON.stringify(no.json));
  assert.equal(fs.existsSync(enrollmentFile()), false);
  // Not connected to Kosmos+ in the sandbox: the engine's signed call is refused before any tunnel, and says so.
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  assert.equal(pv.status, 200);
  assert.equal(pv.json.ok, false);
  assert.match(pv.json.because, /Kosmos\+/, 'the preview did not reach the signed path: ' + JSON.stringify(pv.json));
  const bad = await call('/api/org/preview', { body: { code: 'not a code' }, headers: SCREEN });
  assert.match(bad.json.because, /not a join code/);
});

test('#5531: GET /api/org reports this world\'s own record, and only one that names this world', async () => {
  const none = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.deepEqual(none.json, { enrolled: false, reporting: false, reportingWait: null, wordsNeeded: false, reportingRequired: false, backupLate: null, stoppedFor: null, leaveRefused: null, leaveRefusedUndo: false, org: null, role: null, enrolledAt: null });
  const world = oe.worldId();
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', world, enrolledAt: '2026-10-07T00:00:00.000Z' }));
  const yes = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(yes.json.enrolled, true);
  assert.equal(yes.json.org.name, 'Acme');
  assert.equal(JSON.stringify(yes.json).includes(world), false, 'the world id was handed to the page');
  assert.equal(JSON.stringify(yes.json).includes('org_1'), false, 'the org id was handed to the page');
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', world: 'f'.repeat(32), enrolledAt: '2026-10-07T00:00:00.000Z' }));
  const other = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(other.json.enrolled, false, 'a record naming another world read as enrolled here');
  assert.equal(other.json.org, null, "another world's company was shown here");
  fs.rmSync(enrollmentFile(), { force: true });
});

test('#6367: /api/org says reportingRequired from the applied policy, for this world\'s enrollment only', async (t) => {
  const applied = path.join(store.ROOT, 'org-policy-applied.json');
  t.after(() => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(applied, { force: true }); });
  const world = oe.worldId();
  const enroll = (w) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', world: w, enrolledAt: '2026-10-07T00:00:00.000Z' }));
  const policy = (required) => fs.writeFileSync(applied, JSON.stringify({ version: 1, policy: { telemetry: { required } } }));
  enroll(world); policy(true);
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reportingRequired, true, 'the applied policy requires reports');
  policy(false);
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reportingRequired, false, 'CONTROL: required false');
  enroll('f'.repeat(32)); policy(true);
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reportingRequired, false, 'not the enrolled Kosmos here: nothing is said');
});

test('#7586: /api/org says backupLate from the record\'s backup time and the applied policy, for this world only', async (t) => {
  const applied = path.join(store.ROOT, 'org-policy-applied.json');
  t.after(() => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(applied, { force: true }); });
  const world = oe.worldId();
  const enroll = (w, extra) => fs.writeFileSync(enrollmentFile(), JSON.stringify(Object.assign({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', world: w, enrolledAt: '2026-10-07T00:00:00.000Z' }, extra)));
  const policy = (backup) => fs.writeFileSync(applied, JSON.stringify({ version: 1, policy: { backup } }));
  const late = async () => (await call('/api/org', { method: 'GET', headers: SCREEN })).json.backupLate;
  const old = Math.floor(Date.now() / 1000) - 3 * 86400;
  policy({ required: true, max_age_hours: 24 });
  enroll(world, { backupOn: true, backupAt: null, backupSeenAt: Date.now() });
  assert.equal(await late(), 'never', 'no backup on record');
  enroll(world, { backupOn: true, backupAt: old, backupSeenAt: Date.now() });
  assert.equal(await late(), 'late', 'three days against 24 hours');
  enroll(world, { backupOn: true, backupAt: Math.floor(Date.now() / 1000) - 60, backupSeenAt: Date.now() });
  assert.equal(await late(), null, 'CONTROL: a minute ago meets it');
  enroll(world, { backupOn: false, backupAt: null, backupSeenAt: Date.now() });
  assert.equal(await late(), null, 'company backup off: nothing could be met');
  enroll(world, {});
  assert.equal(await late(), null, 'an older coordinator sent nothing');
  enroll(world, { backupOn: true, backupAt: old, backupSeenAt: Date.now() }); policy({ required: false });
  assert.equal(await late(), null, 'not required');
  enroll('f'.repeat(32), { backupOn: true, backupAt: old, backupSeenAt: Date.now() }); policy({ required: true, max_age_hours: 24 });
  assert.equal(await late(), null, 'not the enrolled Kosmos here: nothing is said');
});

test('#8710: /api/org carries the hand-over notice to the screen only, for this world only, and only while there is one', async (t) => {
  const hs = require('./engine/handoversend');
  const orig = hs.notice;
  t.after(() => { hs.notice = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const enroll = (w) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', world: w, enrolledAt: '2026-10-07T00:00:00.000Z' }));
  const get = async (headers) => (await call('/api/org', { method: 'GET', headers })).json;
  enroll(oe.worldId());
  hs.notice = () => ({ agents: ['Ledger'], stopped: 'no folder' });
  assert.deepEqual((await get(SCREEN)).handover, { agents: ['Ledger'], stopped: 'no folder' });
  assert.equal('handover' in (await get({})), false, 'a caller that is not the screen learns nothing of it');
  hs.notice = () => null;
  assert.equal('handover' in (await get(SCREEN)), false, 'CONTROL: no hand-over, no field');
  hs.notice = () => { throw new Error('boom'); };
  assert.equal((await get(SCREEN)).enrolled, true, 'a notice that throws costs the field, not the answer');
  hs.notice = () => ({ agents: ['Ledger'] });
  enroll('f'.repeat(32));
  assert.equal('handover' in (await get(SCREEN)), false, 'not the enrolled Kosmos here: nothing is said');
});

test('#5531 review 3: an accepted join needs the ticket a screen got from a preview; without it nothing is sent', async () => {
  const r = await call('/api/org/enroll', { body: { accepted: true }, headers: SCREEN });
  assert.equal(r.json.ok, false);
  assert.match(r.json.because, /Nothing was joined\. Press Connect Account again/, 'an accepted join without a preview ticket was let through: ' + JSON.stringify(r.json));
  const forged = await call('/api/org/enroll', { body: { accepted: true, ticket: 'f'.repeat(32) }, headers: SCREEN });
  assert.match(forged.json.because, /Nothing was joined\. Press Connect Account again/, 'a made-up ticket was accepted');
  assert.equal(fs.existsSync(enrollmentFile()), false);
});

test('#5531 review 5: a ticket from a preview IS accepted once, for the code that was previewed, and for no other', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const CONSENT = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] };
  const sent = [];
  remote.macRequest = async (method, route, body) => {
    sent.push(route);
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: CONSENT, consentHash: '7a'.repeat(32) } };
    if (route === oe.ROUTES.enroll) return { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    if (route === oe.ROUTES.leave) return { ok: true, data: { ok: true } };
    if (route === oe.ROUTES.status) { const w = oe.worldId(); return { ok: true, data: { member: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: w, thisComputer: true } } }; }
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const REFUSED = /Nothing was joined\. Press Connect Account again/;   // #5791 wording

  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  assert.equal(pv.json.ok, true, JSON.stringify(pv.json));
  assert.equal(typeof pv.json.ticket, 'string');
  assert.equal(JSON.stringify(pv.json).includes('org_1'), false, 'the preview handed the org id to the page');
  const other = await call('/api/org/enroll', { body: { code: 'OTHER-CODE-9999', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.match(other.json.because || '', REFUSED, 'a ticket for one code joined with another: ' + JSON.stringify(other.json));
  assert.equal(sent.includes(oe.ROUTES.enroll), false, 'an enroll was sent on a mismatched ticket');

  const pv2 = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const ok = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv2.json.ticket }, headers: SCREEN });
  assert.equal(ok.json.ok, true, 'a real ticket for the previewed code was refused: ' + JSON.stringify(ok.json));
  assert.equal(JSON.stringify(ok.json).includes('org_1') || 'world' in ok.json, false, 'an engine id reached the page: ' + JSON.stringify(ok.json));
  assert.equal(JSON.parse(fs.readFileSync(enrollmentFile(), 'utf8')).consentHash, '7a'.repeat(32), 'the consent shown (the hash the company served with it) was not kept with the enrollment');
  assert.equal('consentHash' in ok.json, false, 'a field outside the page list reached the page (review 12): ' + JSON.stringify(ok.json));
  const again = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv2.json.ticket }, headers: SCREEN });
  assert.match(again.json.because || '', REFUSED, 'a ticket was used twice');
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5531 review 6 and 12: an agent reading /api/org learns only whether this Kosmos is enrolled', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => { b.restore(); fs.rmSync(enrollmentFile(), { force: true }); });
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'admin', world: oe.worldId(), enrolledAt: '2026-10-07T00:00:00.000Z' }));
  const asLeo = await call('/api/org', { method: 'GET', headers: { 'x-kosmos-agent-token': sendertoken.mint('leo').token } });
  assert.equal(asLeo.json.enrolled, true);
  assert.equal(asLeo.json.org, null, 'an agent learned which company (review 12): ' + JSON.stringify(asLeo.json));
  assert.equal(asLeo.json.role, null, 'an agent read the role: ' + JSON.stringify(asLeo.json));
  assert.equal(asLeo.json.enrolledAt, null, 'an agent read the enrollment date');
  const screen = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(screen.json.role, 'admin', 'the screen lost the role');
});

test('#5531 review 7: a join that fails for a passing reason keeps its ticket; a refused ticket says so with a code; leave only from the work Kosmos', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const CONSENT = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] };
  const sent = [];
  let up = false;
  let bound = null;
  remote.macRequest = async (method, route, body) => {
    sent.push(route);
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: CONSENT } };
    // Not sent (refused on this computer, review 27): certainly nothing bound, so the ticket is kept for a retry.
    if (route === oe.ROUTES.enroll) { if (up === 'timeout') return { ok: false, because: 'the tunnel program did not answer in time' }; if (up) bound = body.world; return up ? { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } } : { ok: false, notSent: true, because: 'this computer is not connected to Kosmos+' }; }
    if (route === oe.ROUTES.leave) return { ok: true, data: { ok: true } };
    // A real coordinator names this world only once an enroll went through (#5531 review 19 asks status after a timeout).
    if (route === oe.ROUTES.status) return { ok: true, data: bound ? { member: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: bound, thisComputer: true } } : { member: false } };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });

  const notHere = await call('/api/org/leave', { body: {}, headers: SCREEN });
  assert.equal(notHere.json.ok, false);
  assert.equal(sent.includes(oe.ROUTES.leave), false, 'a Kosmos that is not the work Kosmos sent a leave');

  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const fail = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(fail.json.ok, false);
  up = true;
  const retry = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(retry.json.ok, true, 'a retry after a passing failure was refused: ' + JSON.stringify(retry.json));
  const used = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(used.json.code, 'org_ticket', 'a refused ticket carried no code, so the page cannot go back: ' + JSON.stringify(used.json));
  const left = await call('/api/org/leave', { body: {}, headers: SCREEN });
  assert.equal(left.json.ok, true, 'the work Kosmos could not leave: ' + JSON.stringify(left.json));
  // Review 27: a timeout may have spent the code, so it is an unknown outcome with a code, and its ticket is NOT kept.
  bound = null; up = 'timeout';
  t.after(() => { try { fs.rmSync(path.join(store.ROOT, 'org-join-unknown.json'), { force: true }); } catch { /* none */ } });
  const pv2 = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const lost = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv2.json.ticket }, headers: SCREEN });
  assert.equal(lost.json.code, 'org_join_unknown', JSON.stringify(lost.json));
  const again = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv2.json.ticket }, headers: SCREEN });
  assert.equal(again.json.code, 'org_ticket', 'a ticket for a code that may be spent was kept: ' + JSON.stringify(again.json));
});

test('#5531 review 9: the stopped note is shown to the screen once; org_bad_world keeps the ticket', async (t) => {
  fs.writeFileSync(path.join(store.ROOT, 'org-stopped.json'), JSON.stringify({ at: '2026-10-07T00:00:00.000Z', name: 'Acme' }));
  const first = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(first.json.stoppedFor, 'Acme');
  assert.equal(first.json.stoppedKind, 'company', '#6567: a note from before kinds were kept reads as a company\'s');
  const second = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(second.json.stoppedFor, null, 'the stopped note came back on every visit');
  assert.equal('stoppedKind' in second.json, false, '#6567: stoppedKind is sent only beside a stopped note');
  // #6567: a family's note carries its kind to the screen, which says it in the family's words.
  fs.writeFileSync(path.join(store.ROOT, 'org-stopped.json'), JSON.stringify({ at: '2026-10-07T00:00:00.000Z', name: 'The Riveras', kind: 'family' }));
  const fam = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(fam.json.stoppedFor, 'The Riveras');
  assert.equal(fam.json.stoppedKind, 'family');
  const usedUp = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(usedUp.json.stoppedFor, null, '#6567: the family\'s note came back on a second visit');   // shown once, as above

  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const CONSENT = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] };
  let bad = true;
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: CONSENT } };
    if (route === oe.ROUTES.enroll) return bad ? { ok: false, because: '400 {"because":"org_bad_world"}' } : { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    if (route === oe.ROUTES.leave) return { ok: true, data: { ok: true } };
    if (route === oe.ROUTES.status) { const w = oe.worldId(); return { ok: true, data: { member: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: w, thisComputer: true } } }; }
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const r1 = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r1.json.code, 'org_bad_world');
  bad = false;
  const r2 = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r2.json.ok, true, '"Try again" after org_bad_world could never work: ' + JSON.stringify(r2.json));
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('kosmos#5537: audit_unavailable (the company could not record it, nothing changed) keeps the ticket, so Try again works', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const CONSENT = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] };
  let bad = true;
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: CONSENT } };
    if (route === oe.ROUTES.enroll) return bad ? { ok: false, because: '503 {"because":"audit_unavailable"}' } : { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    if (route === oe.ROUTES.leave) return { ok: true, data: { ok: true } };
    // Review 2: the refusal changed nothing, so the company does not name this world (a status read must agree).
    if (route === oe.ROUTES.status) return { ok: true, data: { member: false } };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const r1 = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r1.json.code, 'audit_unavailable', JSON.stringify(r1.json));
  bad = false;
  const r2 = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r2.json.ok, true, '"Try again in a minute" after audit_unavailable could never work: ' + JSON.stringify(r2.json));
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5531 review 11: a failed join does not put its old ticket back over a newer screen\'s', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const CONSENT = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] };
  let release; const held = new Promise((r) => { release = r; });
  let enrolls = 0;
  let bound = null;
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: CONSENT } };
    if (route === oe.ROUTES.enroll) {
      enrolls += 1;
      if (enrolls === 1) { await held; return { ok: false, because: 'the tunnel program did not answer in time' }; }
      bound = body.world;
      return { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    }
    if (route === oe.ROUTES.status) return { ok: true, data: bound ? { member: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: bound, thisComputer: true } } : { member: false } };
    if (route === oe.ROUTES.leave) return { ok: true, data: { ok: true } };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const first = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const out = call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: first.json.ticket }, headers: SCREEN });
  await new Promise((r) => setTimeout(r, 50));   // the first join is out, held at the coordinator
  const second = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });   // a second screen
  release();
  assert.equal((await out).json.ok, false);
  const r = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: second.json.ticket }, headers: SCREEN });
  assert.equal(r.json.ok, true, 'the newer screen\'s ticket was replaced by the failed join\'s: ' + JSON.stringify(r.json));
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5531 review 21: a retried leave refused as the last admin is shown to the screen once', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  let mode = 'ok';
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['keys'] } } };
    if (route === oe.ROUTES.enroll) return { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } };
    if (route === oe.ROUTES.leave) return mode === 'offline' ? { ok: false, because: 'offline' } : { ok: false, because: '409 {"because":"org_last_admin"}' };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); oe.clearLeaveRefused(); });
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  mode = 'offline';
  const left = await call('/api/org/leave', { body: {}, headers: SCREEN });
  assert.equal(left.json.pending, true, JSON.stringify(left.json));
  mode = 'admin';
  await oe.refresh();
  const first = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(first.json.enrolled, true); assert.equal(first.json.leaveRefused, 'Acme', JSON.stringify(first.json));
  const second = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(second.json.leaveRefused, null, 'the note was shown more than once');
});

test('#5531 review 13: a HEAD from the screen does not use up the stopped note', async () => {
  fs.writeFileSync(path.join(store.ROOT, 'org-stopped.json'), JSON.stringify({ at: '2026-10-07T00:00:00.000Z', name: 'Acme' }));
  await call('/api/org', { method: 'HEAD', headers: SCREEN });
  const shown = await call('/api/org', { method: 'GET', headers: SCREEN });
  assert.equal(shown.json.stoppedFor, 'Acme', 'a HEAD cleared the note before any screen showed it');
});

test('#5531 review 14: a page on another website cannot leave, join or preview (the board-wide cross-site write guard)', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const sent = [];
  remote.macRequest = async (m, route) => { sent.push(route); return { ok: true, data: { ok: true } }; };
  t.after(() => { remote.macRequest = orig; });
  for (const p of ['/api/org/leave', '/api/org/enroll', '/api/org/preview']) {
    const r = await call(p, { body: { code: 'ACME-JOIN-1234', accepted: true }, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example', 'content-type': 'text/plain' } });
    assert.equal(r.status, 403, p + ' answered another website: ' + JSON.stringify(r));
  }
  assert.deepEqual(sent, [], 'a cross-site request reached the company');
});

test('#5531 review 26: an unknown join is asked about every few minutes while its marker exists, not only hourly (start() source pin)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const ms = src.match(/const ORG_UNSURE_MS = ([0-9* ]+);/);
  assert.ok(ms, 'no short follow-up interval for an unknown join');
  const val = Function('return ' + ms[1])();
  assert.ok(val > 0 && val <= 5 * 60 * 1000, 'the follow-up is slower than the few minutes the person is told: ' + val);
  const start = src.slice(src.indexOf('function start(port = PORT)'));
  /* The body of start(), to its closing brace at the start of a line: a fixed 4000-character window broke whenever a
     line was added above this one (kosmos#11627). */
  const body = start.slice(0, start.indexOf('\n}\n') + 2);
  assert.ok(body.length > 100, 'start()\'s closing brace was not found');
  assert.match(body, /if \(oe\.joinUnknown\(\) && age !== null && age < 24 \* 60 \* 60 \* 1000\) orgEnrollRefresh\(\);/, 'start() does not run the short follow-up only while the marker exists (and only for a day)');
});

test('#5531 review 32: a code that is not text is refused before the screen\'s ticket is touched', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  remote.macRequest = async (method, route, body) => (route === oe.ROUTES.redeem
    ? { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: { reports: ['agent names'], backsUp: [], readers: ['you'], never: [] } } }
    : route === oe.ROUTES.enroll ? { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } }
    : { ok: true, data: { ok: true } });
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const pv = await call('/api/org/preview', { body: { code: '1234-5678' }, headers: SCREEN });
  const bad = await call('/api/org/enroll', { body: { code: 12345678, accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(bad.json.ok, false); assert.match(bad.json.because, /not a join code/);
  // CONTROL: the screen's own ticket still works for the code it previewed.
  const good = await call('/api/org/enroll', { body: { code: '1234-5678', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(good.json.ok, true, 'the malformed request used up the screen\'s ticket: ' + JSON.stringify(good.json));
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5531 review 37: the screen\'s ticket carries the previewed company to the join, so another company named here is not this join', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  remote.macRequest = async (method, route) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_beta', name: 'Beta', slug: 'beta' }, role: 'member', consent: { reports: ['agent names'], backsUp: [], readers: ['you'], never: [] } } };
    if (route === oe.ROUTES.enroll) return { ok: false, because: 'the tunnel program did not answer in time' };
    if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: { id: 'org_alpha', name: 'Alpha', slug: 'alpha' }, role: 'member', enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); try { fs.rmSync(path.join(store.ROOT, 'org-join-unknown.json'), { force: true }); } catch { /* none */ } });
  const pv = await call('/api/org/preview', { body: { code: 'BETA-JOIN-5678' }, headers: SCREEN });
  const r = await call('/api/org/enroll', { body: { code: 'BETA-JOIN-5678', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.notEqual(r.json.ok, true, 'Alpha (named here) was taken as the Beta join landing: ' + JSON.stringify(r.json));
  assert.equal(oe.isEnrolledHere(), false, 'Alpha was recorded on Beta\'s consent');
});

test('#5531 follow-up b: the company\'s served consent hash goes back on enroll and is the one recorded; the page never sees it', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const SERVED = '5e'.repeat(32);
  let enrollBody = null;
  let served = SERVED;
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: { reports: ['agent names'], backsUp: [], readers: ['you'], never: [] }, consentHash: served } };
    if (route === oe.ROUTES.enroll) { enrollBody = body; return { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } }; }
    return { ok: true, data: { ok: true } };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  assert.equal(JSON.stringify(pv.json).includes(SERVED), false, 'the served hash reached the page');
  const r = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(enrollBody.consentHash, SERVED, 'the enroll did not carry the hash the company served');
  assert.equal(oe.readEnrollment().consentHash, SERVED, 'the record kept a hash computed here, not the served one');
  await call('/api/org/leave', { body: {}, headers: SCREEN });
  // A company that serves none: nothing is sent and nothing is recorded, so mayReport fails closed.
  served = undefined; enrollBody = null;
  const pv2 = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  const r2 = await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv2.json.ticket }, headers: SCREEN });
  assert.equal(r2.json.ok, true, JSON.stringify(r2.json));
  assert.equal('consentHash' in enrollBody, false, 'a hash computed here was sent to a company that serves none');
  // consenthash review 2: no hash served, none recorded: mayReport fails closed (the company could never match one).
  assert.equal(oe.readEnrollment().consentHash, undefined, 'a hash the company never served was recorded');
  assert.equal(oe.mayReport(), false, 'a join with no served hash may report, though every rollup would be refused');
  assert.equal(oe.isEnrolledHere(), true, 'CONTROL: it is still the work Kosmos');
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5531 follow-up b review 1: a malformed served hash is never echoed or recorded (mayReport fails closed)', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  let enrollBody = null;
  remote.macRequest = async (method, route, body) => {
    if (route === oe.ROUTES.redeem) return { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: { reports: ['agent names'], backsUp: [], readers: ['you'], never: [] }, consentHash: 'AB'.repeat(32) } };
    if (route === oe.ROUTES.enroll) { enrollBody = body; return { ok: true, data: { ok: true, org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } }; }
    return { ok: true, data: { ok: true } };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  const pv = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  await call('/api/org/enroll', { body: { code: 'ACME-JOIN-1234', accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal('consentHash' in enrollBody, false, 'a malformed served hash was echoed');
  assert.notEqual(oe.readEnrollment().consentHash, 'AB'.repeat(32));
  assert.equal(oe.mayReport(), false, 'a malformed served hash left a join that may report');
  await call('/api/org/leave', { body: {}, headers: SCREEN });
});

test('#5532 rollup review 10: the joined view says "reports" only when the rollup has accepted words to send under', async (t) => {
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  t.after(() => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(path.join(store.ROOT, oe.CONSENT_FILE), { force: true }); });
  const H = 'ab'.repeat(32);
  // An enrollment with a consent hash but no remembered words (one written before the words were kept, say).
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-08T00:00:00.000Z', consentHash: H }));
  const st = async () => {
    const remote = require('./engine/remote'); const orig = remote.macRequest;
    remote.macRequest = async () => ({ ok: true, data: { member: true, org: ACME, role: 'member', enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } });
    try { return (await call('/api/org', { method: 'GET', headers: SCREEN })).json; } finally { remote.macRequest = orig; }
  };
  const before = await st();
  assert.equal(before.enrolled, true, JSON.stringify(before));
  assert.equal(before.reporting, false, 'the view said it reports, but the rollup has no accepted words and sends nothing');
  fs.writeFileSync(path.join(store.ROOT, oe.CONSENT_FILE), JSON.stringify({ order: [H], byHash: { [H]: { reports: ['agent names'], usageConsented: false } } }));
  assert.equal((await st()).reporting, true, 'CONTROL: with the words remembered, it reports');
});

test('#5532 rollup review 24: start() arms the rollup tick, and the joined view says it waits when the rollup waits for a print', async (t) => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const start = src.slice(src.indexOf('function start(port = PORT)'));
  const body = start.slice(0, start.indexOf('\n}\n'));
  assert.match(body, /setTimeout\(orgRollupTick, /, 'start() never runs the first rollup');
  assert.match(body, /setInterval\(orgRollupTick, ORG_ROLLUP_TICK_MS\)/, 'start() never runs the rollup on its tick');
  // Review 28: the tick sends only under live execution, checked before anything is read or sent.
  const serverSrc = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const fn = serverSrc.slice(serverSrc.indexOf('function orgRollupTick()'), serverSrc.indexOf('\n}\n', serverSrc.indexOf('function orgRollupTick()')));
  // On a line of code, not in a comment (review 29: a commented-out gate must not pass).
  const gateLine = fn.split('\n').find((l) => /^\s*if \(!liveExecution\.liveExecutionAllowed\(\)\) return;/.test(l));
  const gate = gateLine ? fn.indexOf(gateLine) : -1;
  // Both send sites (kosmos#5532 widening): this board's own tick, and the enrolled Kosmos's tick in a child when this
  // board serves another Kosmos. Each must exist and come after the gate.
  // On code lines, not comments (board review 3, as review 29 for the gate itself).
  const codeLine = (re) => { const l = fn.split('\n').find((x) => !/^\s*(\/\/|\*|\/\*)/.test(x) && re.test(x)); return l ? fn.indexOf(l) : -1; };
  const sites = [codeLine(/rollup\.tick\(\)/), codeLine(/ORG_ROLLUP_ELSEWHERE\.tick\(/)];
  assert.ok(sites.every((i) => i > 0), 'a send site moved: ' + JSON.stringify(sites));
  assert.ok(gate > 0 && sites.every((i) => gate < i), 'the rollup tick is not gated on live execution before it sends');
  // The route: words remembered, but the rollup's own state says it waits for a print: not "reports".
  const rollup = require('./engine/orgrollup');
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  const H = 'ab'.repeat(32);
  const stateFile = path.join(store.ROOT, rollup.STATE_FILE);
  t.after(() => { for (const f of [enrollmentFile(), path.join(store.ROOT, oe.CONSENT_FILE), stateFile]) fs.rmSync(f, { force: true }); });
  const rec = { org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-08T00:00:00.000Z', consentHash: H };
  fs.writeFileSync(enrollmentFile(), JSON.stringify(rec));
  fs.writeFileSync(path.join(store.ROOT, oe.CONSENT_FILE), JSON.stringify({ order: [H], byHash: { [H]: { reports: ['agent names'], usageConsented: false } } }));
  const enrolledAs = rec.world + '|' + ACME.id + '|' + rec.enrolledAt;
  const remote = require('./engine/remote'); const orig = remote.macRequest;
  remote.macRequest = async () => ({ ok: true, data: { member: true, org: ACME, role: 'member', enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } });
  t.after(() => { remote.macRequest = orig; });
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs }));
  const reportingNow = (await call('/api/org', { method: 'GET', headers: SCREEN })).json;
  assert.equal(reportingNow.reporting, true, 'CONTROL: with the words and no wait, it reports');
  assert.equal(reportingNow.reportingWait, null);
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs, printWaitAt: Date.now() - 1000 }));
  const waiting = (await call('/api/org', { method: 'GET', headers: SCREEN })).json;
  assert.equal(waiting.reporting, false, 'the view said it reports while the rollup waited for a print');
  assert.equal(waiting.reportingWait, 'print', 'the view does not say WHY (review 29): the page would say the words were not accepted');
  // Review 32: a wait set under OTHER words (before a review's Accept, which keeps the enrollment) does not hold.
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs, printWaitAt: Date.now() - 1000, printWaitHash: 'ef'.repeat(32) }));
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reporting, true, 'a print wait under old words outlived new words');
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs, printWaitAt: Date.now() - 1000, printWaitHash: H }));
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reporting, false, 'CONTROL: under these words it waits');
  // Review 34: a wait whose print cannot be made at all gives its own reason.
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs, printWaitAt: Date.now() - 1000, printWaitHash: H, printWaitWhy: 'error' }));
  assert.equal((await call('/api/org', { method: 'GET', headers: SCREEN })).json.reportingWait, 'printError');
  // Review 31: words accepted here that ask for NO reports are said as that (never "not accepted"), and a hash with no
  // words kept here says nothing more than "not reporting" (the page offers Review then).
  fs.writeFileSync(stateFile, JSON.stringify({ enrolledAs }));
  fs.writeFileSync(path.join(store.ROOT, oe.CONSENT_FILE), JSON.stringify({ order: [H], byHash: { [H]: { reports: [], usageConsented: false } } }));
  const noReports = (await call('/api/org', { method: 'GET', headers: SCREEN })).json;
  assert.equal(noReports.reporting, false); assert.equal(noReports.reportingWait, 'noReports', JSON.stringify(noReports));
  fs.rmSync(path.join(store.ROOT, oe.CONSENT_FILE), { force: true });
  const noWords = (await call('/api/org', { method: 'GET', headers: SCREEN })).json;
  assert.equal(noWords.reporting, false); assert.equal(noWords.reportingWait, null, JSON.stringify(noWords));
});

test('#5531 follow-up: a company\'s stated empty backed-up list reaches the screen through the real preview route', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  let backsUp = [];
  remote.macRequest = async (method, route) => (route === oe.ROUTES.redeem
    ? { ok: true, data: { org: { id: 'org_1', name: 'Acme', slug: 'acme' }, role: 'member', consent: { reports: ['agent names'], backsUp, readers: ['you'], never: [] } } }
    : { ok: false, because: 'unexpected ' + route });
  t.after(() => { remote.macRequest = orig; });
  const said = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  assert.equal(said.json.ok, true, JSON.stringify(said.json));
  assert.equal(said.json.consent.backsUpNone, true, 'the stated empty list did not reach the screen: ' + JSON.stringify(said.json.consent));
  // CONTROL: a company that sends a list is not told "nothing is backed up".
  backsUp = ['agent folders'];
  const listed = await call('/api/org/preview', { body: { code: 'ACME-JOIN-1234' }, headers: SCREEN });
  assert.equal(listed.json.consent.backsUpNone, false);
});

test('#5531 follow-up: a joined Kosmos with no consent recorded reviews the words and accepts them with no code, through the real routes', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  const consent = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['your messages'] };
  const sent = [];
  remote.macRequest = async (method, route, body) => {
    sent.push({ route, body });
    if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: ACME, role: 'member', consent, consentHash: 'cd'.repeat(32), enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } };
    if (route === oe.ROUTES.enroll) return { ok: true, data: { ok: true, org: ACME, role: 'member', enrolled: { computer: 'c1', world: body.world, thisComputer: true } } };
    return { ok: true, data: { ok: true } };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  // Not the work Kosmos: the review is refused and the company is not asked.
  const no = await call('/api/org/preview', { body: { review: true }, headers: SCREEN });
  assert.equal(no.json.ok, false, JSON.stringify(no.json));
  assert.equal(sent.length, 0, 'a Kosmos with no record asked its company');
  // A record with no consent recorded here (as refresh re-adopts one).
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-08T00:00:00.000Z' }));
  assert.equal(oe.mayReport(), false, 'CONTROL: it may not report yet');
  const pv = await call('/api/org/preview', { body: { review: true }, headers: SCREEN });
  assert.equal(pv.json.ok, true, JSON.stringify(pv.json));
  assert.equal(pv.json.review, true);
  // kosmos#6239: and its kind (a family's words are shown before it joins); never its id.
  assert.deepEqual(pv.json.org, { name: 'Acme', slug: 'acme', kind: 'company' }, 'the page got more than the company\'s name, slug and kind');
  assert.ok(typeof pv.json.ticket === 'string' && pv.json.ticket, 'no ticket for the review');
  const ok = await call('/api/org/enroll', { body: { accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(ok.json.ok, true, JSON.stringify(ok.json));
  const body = sent.filter((x) => x.route === oe.ROUTES.enroll).pop().body;
  assert.equal(body.code, undefined, 'accepting sent a code');
  assert.equal(body.consentHash, 'cd'.repeat(32), 'accepting did not send the company\'s hash');
  assert.equal(oe.mayReport(), true, 'accepting the words did not let this Kosmos report');
});

test('#5531 follow-up review 3: a review\'s lost Accept through the real routes records nothing (the ticket carries the review)', async (t) => {
  const remote = require('./engine/remote');
  const orig = remote.macRequest;
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  const consent = { reports: ['agent names'], backsUp: ['agent folders'], readers: ['you'], never: ['your messages'] };
  remote.macRequest = async (method, route) => {
    // The company keeps naming this world here (it did before Accept was pressed), and the Accept's answer is lost.
    if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: ACME, role: 'member', consent, consentHash: 'ef'.repeat(32), enrolled: { computer: 'c1', world: oe.worldId(), thisComputer: true } } };
    if (route === oe.ROUTES.enroll) return { ok: false, because: 'the tunnel program did not answer in time' };
    return { ok: false, because: 'unexpected ' + route };
  };
  t.after(() => { remote.macRequest = orig; fs.rmSync(enrollmentFile(), { force: true }); });
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-08T00:00:00.000Z' }));
  const pv = await call('/api/org/preview', { body: { review: true }, headers: SCREEN });
  assert.equal(pv.json.ok, true, JSON.stringify(pv.json));
  const r = await call('/api/org/enroll', { body: { accepted: true, ticket: pv.json.ticket }, headers: SCREEN });
  assert.equal(r.json.ok, false, 'a lost Accept was taken as accepted: ' + JSON.stringify(r.json));
  assert.match(r.json.because, /tries again on its own/);
  assert.equal(oe.mayReport(), false, 'a lost Accept let this Kosmos report');
});

test('#5670: the board\'s company refresh sends nothing unless live execution is allowed (an enrolled board, and one with only a pending Leave)', (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh } = require('./server');
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  let calls = 0;
  oe.refresh = async () => { calls += 1; };
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); try { require('./server')._orgRefreshResetForTests(); } catch { /* not loaded */ } fs.rmSync(enrollmentFile(), { force: true }); });
  live.resetForTests();
  orgEnrollRefresh();
  assert.equal(calls, 0, 'an enrolled board refreshed (sent to its company) without live execution');
  // Only a pending Leave (no enrollment): the same.
  fs.rmSync(enrollmentFile(), { force: true });
  const leaveFile = path.join(store.ROOT, oe.LEAVE_PENDING_FILE);
  fs.writeFileSync(leaveFile, '{}');
  t.after(() => fs.rmSync(leaveFile, { force: true }));
  assert.ok(oe.leavePending(), 'CONTROL: the fixture is a pending Leave');
  orgEnrollRefresh();
  assert.equal(calls, 0, 'a pending Leave was sent without live execution');
  // CONTROL: with live execution armed (as the real start arms it) it is sent. Reset at once, so the file's own start()
  // timers never see live execution armed (review 1).
  live.allowLiveExecution();
  try { orgEnrollRefresh(); } finally { live.resetForTests(); }
  assert.equal(calls, 1, 'CONTROL: with live execution a pending Leave was not sent');
  // CONTROL for the first arm (review 2): the enrolled fixture, with live execution, does refresh.
  fs.rmSync(leaveFile, { force: true });
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  assert.ok(oe.readEnrollment(), 'CONTROL: the enrolled fixture reads as an enrollment');
  live.allowLiveExecution();
  try { orgEnrollRefresh(); } finally { live.resetForTests(); }
  assert.equal(calls, 2, 'CONTROL: with live execution an enrolled board did not refresh');
});

test('#5670 review 2: the real start arms live execution before it calls start(), which the company refresh relies on', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const main = src.slice(src.lastIndexOf('if (require.main === module) {'));
  const code = main.split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n');   // lines of code, not comments
  const arm = code.indexOf("require('./engine/live-execution').allowLiveExecution();");
  const go = code.indexOf('start().then(');
  assert.ok(arm > 0, 'CONTROL: the real start arms live execution');
  assert.ok(go > 0, 'CONTROL: the real start calls start()');
  assert.ok(arm < go, 'the real start calls start() before it arms live execution, so the at-start refresh would be skipped');
});

test('#6232: an enrolled board asks its company hourly, not daily, and a board in no company still sends nothing', (t) => {
  // The interval: an hour bounds how long a removed member's idle board keeps the company's policy. Not shorter: the
  // coordinator's status answer carries the signed policy and asks to be polled on the order of hours.
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const m = /const ORG_REFRESH_MS = ([0-9 *]+);/.exec(src);
  assert.ok(m, 'CONTROL: ORG_REFRESH_MS is no longer a plain product of numbers');
  const ms = m[1].split('*').reduce((a, x) => a * Number(x.trim()), 1);
  assert.ok(ms <= 60 * 60 * 1000, 'an enrolled board asks its company only every ' + ms / 60000 + ' minutes: a removed member keeps the policy that long');
  assert.ok(ms >= 30 * 60 * 1000, 'an enrolled board asks every ' + ms / 60000 + ' minutes: more often than the coordinator\'s policy-carrying answer is meant for');
  // Review 3: checked on the clock every few minutes (a Mac's timers stop while it sleeps), not by a one-hour timer.
  assert.match(src, /setInterval\(\(\) => \{ orgRefreshIfDue\(\); \}, ORG_REFRESH_CHECK_MS\)/, 'the hourly ask is not checked on the clock');
  assert.doesNotMatch(src, /setInterval\(orgEnrollRefresh, ORG_REFRESH_MS\)/, 'a one-hour timer is back: a Mac asleep past the hour waits up to another hour');
  // In no company (no enrollment, no pending Leave, no unknown join), with live execution armed: nothing is sent.
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh } = require('./server');
  fs.rmSync(enrollmentFile(), { force: true });
  assert.ok(!oe.readEnrollment() && !oe.leavePending() && !oe.joinUnknown(), 'CONTROL: the fixture is a board in no company');
  const realRefresh = oe.refresh;
  let calls = 0;
  oe.refresh = async () => { calls += 1; };
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); try { require('./server')._orgRefreshResetForTests(); } catch { /* not loaded */ } });
  live.allowLiveExecution();
  try { orgEnrollRefresh(); } finally { live.resetForTests(); }
  assert.equal(calls, 0, 'a board in no company asked a company (every board would, hourly)');
});

test('#6232 review 3: the hourly ask is measured on the clock (a sleep past the hour asks at the next check; a clock set back is due)', async (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh, orgRefreshIfDue, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();   // review 6: this test does not depend on the one before it
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  let calls = 0;
  oe.refresh = async () => { calls += 1; return { ok: true, enrolled: true }; };   // answered: the hour applies
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); try { require('./server')._orgRefreshResetForTests(); } catch { /* not loaded */ } fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  const H = 60 * 60 * 1000;
  try {
    const at = Date.now();
    await orgEnrollRefresh();
    assert.equal(calls, 1, 'CONTROL: an enrolled board with live execution did not ask');
    await orgRefreshIfDue(at + H - 60 * 1000);
    assert.equal(calls, 1, 'asked before the hour was up');
    await orgRefreshIfDue(at + 9 * H);   // a laptop that slept for nine hours: the first check after waking asks
    assert.equal(calls, 2, 'a board whose hour passed (asleep) did not ask at the next check');
    await orgRefreshIfDue(Date.now() + 60 * 1000);
    assert.equal(calls, 2, 'asked again a minute after asking');
    await orgRefreshIfDue(Date.now() - 5 * H);   // the clock was set back
    assert.equal(calls, 3, 'a clock set back held the ask off');
  } finally { live.resetForTests(); }
});

test('#6232 review 4: an ask with no clear answer is asked again after the retry, not a whole hour later; an answered one waits the hour', async (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh, orgRefreshIfDue, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();   // review 6: this test does not depend on the one before it
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  let calls = 0;
  let answer = { ok: false, because: 'not checked' };   // the company did not answer
  oe.refresh = async () => { calls += 1; return answer; };
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); try { require('./server')._orgRefreshResetForTests(); } catch { /* not loaded */ } fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  const M = 60 * 1000;
  try {
    const at = Date.now();
    await orgEnrollRefresh();
    assert.equal(calls, 1, 'CONTROL: the first ask was not sent');
    await orgRefreshIfDue(at + 10 * M);
    assert.equal(calls, 1, 'a failed ask was retried sooner than the retry wait (a refused leave would be resent every check)');
    await orgRefreshIfDue(at + 16 * M);
    assert.equal(calls, 2, 'a failed ask waited the whole hour: a removed member keeps the policy that much longer');
    // Review 5: a second miss in a row waits twice as long (30 minutes from that ask), so a state that never clears
    // costs no more than the hourly ask in the end.
    const at1 = Date.now();
    await orgRefreshIfDue(at1 + 20 * M);
    assert.equal(calls, 2, 'a second miss in a row was asked again after 15 minutes: the wait does not grow');
    await orgRefreshIfDue(at1 + 31 * M);
    assert.equal(calls, 3, 'a second miss in a row waited longer than 30 minutes');
    answer = { ok: true, enrolled: true };   // answered
    const at2 = Date.now();
    await orgEnrollRefresh();
    assert.equal(calls, 4, 'CONTROL: the answered ask was not sent');
    await orgRefreshIfDue(at2 + 30 * M);
    assert.equal(calls, 4, 'an answered ask was asked again before the hour');
    // An answered ask starts the misses over: the next miss is retried after 15 minutes again.
    answer = { ok: false, because: 'not checked' };
    const at3 = Date.now();
    await orgEnrollRefresh();
    assert.equal(calls, 5, 'CONTROL: the ask after the answered one was not sent');
    await orgRefreshIfDue(at3 + 16 * M);
    assert.equal(calls, 6, 'after an answered ask the next miss did not start again at 15 minutes');
  } finally { live.resetForTests(); }
});

test('#6232 review 5: an older ask finishing late without an answer does not move the clock a newer ask set', async (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh, orgRefreshIfDue, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();   // review 6: this test does not depend on the one before it
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  const realNow = Date.now;
  const pending = [];
  let calls = 0;
  // The first two asks wait to be answered by hand; any later one (the one the check must NOT send) answers at once.
  oe.refresh = () => { calls += 1; if (pending.length >= 2) return Promise.resolve({ ok: true, enrolled: true }); return new Promise((res) => pending.push(res)); };
  t.after(() => { oe.refresh = realRefresh; Date.now = realNow; live.resetForTests(); _orgRefreshResetForTests(); fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  const M = 60 * 1000;
  const T = realNow() + 10 * 60 * M;
  try {
    Date.now = () => T;
    const first = orgEnrollRefresh();
    Date.now = () => T + 5 * M;
    const second = orgEnrollRefresh();
    assert.equal(calls, 2, 'CONTROL: both asks were not sent');
    pending[1]({ ok: true, enrolled: true });   // the newer ask is answered
    await second;
    pending[0]({ ok: false, because: 'not checked' });   // the older one ends late, with no answer
    await first;
    Date.now = realNow;
    await orgRefreshIfDue(T + 5 * M + 30 * M);
    assert.equal(calls, 2, 'the older ask\'s miss moved the clock the newer, answered ask set');
  } finally { Date.now = realNow; live.resetForTests(); }
});

test('#6232 review 6: right after a miss (due in 15 minutes), a clock set back by less than that still asks', async (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh, orgRefreshIfDue, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  let calls = 0;
  oe.refresh = async () => { calls += 1; return { ok: false, because: 'not checked' }; };
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); try { require('./server')._orgRefreshResetForTests(); } catch { /* not loaded */ } fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  const M = 60 * 1000;
  try {
    await orgEnrollRefresh();   // the first miss: the next ask is due in 15 minutes
    assert.equal(calls, 1, 'CONTROL: the first ask was not sent');
    const at = Date.now();
    await orgRefreshIfDue(at + 5 * M);
    assert.equal(calls, 1, 'CONTROL: asked again before the retry wait');
    await orgRefreshIfDue(at - 30 * M);   // the clock went back half an hour
    assert.equal(calls, 2, 'a clock set back by less than the retry wait held the ask off');
  } finally { live.resetForTests(); }
});

test('#6232 review 10: when this board\'s enrollment ends (any path), its agents are handed the change; another Kosmos\'s ending is not theirs', (t) => {
  const policy = require('./engine/policy');
  const store = require('./engine/store');
  const { companyPolicySync, orgEnrollmentEnded, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const realEntry = policy.companyEntry;
  const realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return []; };
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); });
  companyPolicySync();   // records the company text the agents hold
  entry = null;          // the ending cleared the applied policy
  orgEnrollmentEnded(path.join(store.ROOT, 'another-kosmos'));
  assert.equal(syncs, 0, 'another Kosmos\'s ending re-handed this board\'s agents their policy');
  orgEnrollmentEnded(store.ROOT + path.sep);   // review 14: another spelling of this board's own root
  assert.equal(syncs, 1, 'this board\'s enrollment ended and its agents kept the company\'s AI policy text');
  // Wired at start: the board registers it with engine/orgenroll.js.
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /onEnrollmentEnded\(orgEnrollmentEnded\)/, 'start() no longer registers orgEnrollmentEnded');
  // Review 17: a fresh join (the join route) starts its retries over.
  assert.match(src, /ORG_REFRESH_MISSES = 0;[^\n]*\n\s*const fetched = orgEnrollRefresh\(\);/, 'the join route no longer resets the misses before its first ask');
});

test('#6232 review 12: an ending hands the agents the change once, whether or not the listener was told', async (t) => {
  const live = require('./engine/live-execution');
  const policy = require('./engine/policy');
  const store = require('./engine/store');
  const { orgEnrollRefresh, orgEnrollmentEnded, companyPolicySync, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  const enroll = () => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  const realEntry = policy.companyEntry;
  const realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return []; };
  t.after(() => { oe.refresh = realRefresh; policy.companyEntry = realEntry; policy.syncEveryone = realSync; live.resetForTests(); _orgRefreshResetForTests(); fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  try {
    // The company's clear answer: the refresh tells the listener from inside, as engine/orgenroll.js does.
    companyPolicySync();   // records the text the agents hold
    enroll();
    oe.refresh = async () => { entry = null; orgEnrollmentEnded(store.ROOT); return { ok: true, enrolled: false, stopped: true }; };
    await orgEnrollRefresh();
    assert.equal(syncs, 1, 'an ending told to the listener handed the agents the change ' + syncs + ' times, not once');
    // A pending Leave sent again ends it without telling the listener: the ask's own hand-over is the one.
    _orgRefreshResetForTests();
    entry = { name: 'Acme', text: 'Use only approved tools.' };
    companyPolicySync();
    enroll();
    oe.refresh = async () => { entry = null; return { ok: true, enrolled: false, stopped: true }; };
    await orgEnrollRefresh();
    assert.equal(syncs, 2, 'an ending the listener was not told about left the agents on the company\'s text');
  } finally { live.resetForTests(); }
});

test('#6232 review 16: an ask that left the board in no company is not a miss (a later join retries from 15 minutes)', async (t) => {
  const live = require('./engine/live-execution');
  const { orgEnrollRefresh, orgRefreshIfDue, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  const enroll = () => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realRefresh = oe.refresh;
  let calls = 0;
  let answer;
  oe.refresh = async () => { calls += 1; if (answer.end) fs.rmSync(enrollmentFile(), { force: true }); return answer.r; };
  t.after(() => { oe.refresh = realRefresh; live.resetForTests(); _orgRefreshResetForTests(); fs.rmSync(enrollmentFile(), { force: true }); });
  live.allowLiveExecution();
  const M = 60 * 1000;
  try {
    // A miss first (the count goes up), then an ask that ends the enrollment for want of an id (ok: false).
    enroll();
    answer = { r: { ok: false, because: 'not checked' } };
    await orgEnrollRefresh();
    answer = { end: true, r: { ok: false, because: 'This Kosmos has no id of its own.', enrolled: false } };
    await orgEnrollRefresh();
    assert.equal(calls, 2, 'CONTROL: the two asks were not sent');
    // A later join whose first ask goes unanswered retries after 15 minutes, not 30.
    enroll();
    answer = { r: { ok: false, because: 'not checked' } };
    await orgEnrollRefresh();
    const at = Date.now();
    await orgRefreshIfDue(at + 16 * M);
    assert.equal(calls, 4, 'after an ending, a later join\'s first miss waited longer than 15 minutes (the old misses counted)');
  } finally { live.resetForTests(); }
});

test('#6232 review 18: end to end, a real refresh the company answers "gone" reaches the board\'s registered listener, and its agents are handed the change', async (t) => {
  const policy = require('./engine/policy');
  const { companyPolicySync, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const ACME = { id: 'org_1', name: 'Acme', slug: 'acme' };
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: ACME, role: 'member', world: oe.worldId(), enrolledAt: '2026-10-09T00:00:00.000Z', consentHash: 'cd'.repeat(32) }));
  const realEntry = policy.companyEntry;
  const realSync = policy.syncEveryone;
  let syncs = 0;
  // What the agents are handed follows the applied policy, as the real companyEntry does: gone once the ending clears it.
  let held = { name: 'Acme', text: 'Use only approved tools.' };
  policy.companyEntry = () => (oe.readEnrollment() ? held : null);
  policy.syncEveryone = () => { syncs += 1; return []; };
  // Review 19: no registration here. The listener this test reaches is the one start() registered (test.before), so
  // a start() that stopped registering it fails this test.
  t.after(() => {
    policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests();
    fs.rmSync(enrollmentFile(), { force: true });
    fs.rmSync(path.join(store.ROOT, 'org-stopped.json'), { force: true });   // the ending's "stopped" note (engine/orgenroll.js STOPPED_FILE)
  });
  companyPolicySync();   // records the company text the agents hold
  assert.ok(oe.readEnrollment(), 'CONTROL: the board is not enrolled');
  // The real refresh (this board's own root), against a coordinator that says the member is gone.
  const gone = { macRequest: async (m, route) => (route === oe.ROUTES.status ? { ok: true, data: { member: false } } : { ok: false, because: 'not asked' }) };
  const r = await oe.refresh({ remote: gone });
  assert.equal(oe.readEnrollment(), null, 'CONTROL: the removal did not end the enrollment: ' + JSON.stringify(r));
  assert.equal(syncs, 1, 'the ending did not reach the board\'s registered listener, so the agents kept the company\'s text');
});

/* #6240: the no-company hand-over retry. After an enrollment ends, an agent that could not be told keeps the
   company AI-policy text; once nothing is enrolled orgEnrollRefresh returns before companyPolicySync, so the
   stuck agent was left on the old text until a board restart (the #6232 review-11 residual). The retry
   (companyPolicyRetryIfOwed) rides the five-minute orgRefreshIfDue tick and re-hands it at most hourly until the
   agent is told. These drive companyEntry + syncEveryone the way the #6232 tests do and count syncEveryone calls.
   No live execution is allowed, so orgEnrollRefresh is inert here and the only companyPolicySync calls are the
   retry's own. */
test('#6240: a stuck agent after an ending is re-handed the cleared policy, at most once an hour, until it is told', (t) => {
  const HOUR = 60 * 60 * 1000, MIN = 60 * 1000;
  const TOLD = require('./engine/projects').TOLD;
  const policy = require('./engine/policy');
  const { companyPolicySync, orgRefreshIfDue, orgEnrollmentEnded, companyPolicyClearOwed, _orgRefreshResetForTests } = require('./server');
  const live = require('./engine/live-execution');
  _orgRefreshResetForTests(); live.resetForTests();
  // Pin the assumption these tests rest on: orgEnrollRefresh is inert because live execution is OFF, so the
  // only companyPolicySync calls are the retry's own. If a future change flips that, fail loudly right here.
  assert.ok(!live.liveExecutionAllowed(), 'these tests need live execution OFF (so orgEnrollRefresh is inert)');
  const realEntry = policy.companyEntry, realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  let stuck = true;   // the one agent that could not be told at the ending
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return stuck ? [{ agent: 'ava', state: TOLD.COULD_NOT, because: 'its session is gone' }] : []; };
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); live.resetForTests(); });

  companyPolicySync();            // records the company text the agents hold; the first call does not sync
  assert.equal(syncs, 0, 'the first call only records the seen text, it does not sync');
  entry = null;                   // the ending cleared the applied policy
  orgEnrollmentEnded(store.ROOT); // the ending hands the change over: syncEveryone runs, the stuck agent is not told
  assert.equal(syncs, 1, 'the ending ran the hand-over once');
  assert.ok(companyPolicyClearOwed(), 'a clear is still owed: an agent kept the old company text');

  // The five-minute tick retries the owed hand-over, but at most once an hour.
  const T = 10 * HOUR;
  orgRefreshIfDue(T);
  assert.equal(syncs, 2, 'the first due tick retried the hand-over');
  orgRefreshIfDue(T + 5 * MIN);
  assert.equal(syncs, 2, 'a second tick within the hour did not retry again (bounded to hourly)');
  orgRefreshIfDue(T + 20 * MIN);
  assert.equal(syncs, 2, 'still within the hour: no extra retry');

  // After the hour, one more retry, and this time the agent is finally told, so the clear is no longer owed.
  stuck = false;
  orgRefreshIfDue(T + HOUR + MIN);
  assert.equal(syncs, 3, 'after the hour the hand-over retried once more');
  assert.ok(!companyPolicyClearOwed(), 'the agent was told, so nothing is owed now');

  // It self-terminates: no further retries once the agent is told, however many ticks pass.
  orgRefreshIfDue(T + 3 * HOUR);
  orgRefreshIfDue(T + 5 * HOUR);
  assert.equal(syncs, 3, 'the retry stopped once the agent was told (self-terminating)');
});

test('#6240: a board that never joined a company is quiet, the tick never retries', (t) => {
  const HOUR = 60 * 60 * 1000;
  const policy = require('./engine/policy');
  const { companyPolicySync, orgRefreshIfDue, companyPolicyClearOwed, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const realEntry = policy.companyEntry, realSync = policy.syncEveryone;
  let syncs = 0;
  policy.companyEntry = () => null;   // never a company
  policy.syncEveryone = () => { syncs += 1; return []; };
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); });

  companyPolicySync();   // records: the seen text is null (no company), no sync
  assert.ok(!companyPolicyClearOwed(), 'nothing is owed on a board that never joined a company');
  orgRefreshIfDue(10 * HOUR);
  orgRefreshIfDue(20 * HOUR);
  assert.equal(syncs, 0, 'a never-joined board ran no hand-over');
});

test('#6240: a board whose company text was already cleared and fully told stays quiet', (t) => {
  const HOUR = 60 * 60 * 1000;
  const policy = require('./engine/policy');
  const { companyPolicySync, orgRefreshIfDue, companyPolicyClearOwed, _orgRefreshResetForTests } = require('./server');
  _orgRefreshResetForTests();
  const realEntry = policy.companyEntry, realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return []; };   // every agent is told (no stuck row)
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); });

  companyPolicySync();   // records the company text (seen = the company string), no sync
  entry = null;          // the ending cleared the applied policy
  companyPolicySync();   // the hand-over: every agent told, so the seen text clears to null
  assert.equal(syncs, 1, 'the hand-over ran once and told everyone');
  assert.ok(!companyPolicyClearOwed(), 'nothing is owed once the clear reached every agent');
  orgRefreshIfDue(10 * HOUR);
  orgRefreshIfDue(20 * HOUR);
  assert.equal(syncs, 1, 'an already-cleared board ran no extra retry');
});

test('#6240: a company re-applied while a clear was owed turns the retry quiet again', (t) => {
  const HOUR = 60 * 60 * 1000;
  const TOLD = require('./engine/projects').TOLD;
  const policy = require('./engine/policy');
  const { companyPolicySync, orgRefreshIfDue, orgEnrollmentEnded, companyPolicyClearOwed, _orgRefreshResetForTests } = require('./server');
  const live = require('./engine/live-execution');
  _orgRefreshResetForTests(); live.resetForTests();
  const realEntry = policy.companyEntry, realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return [{ agent: 'ava', state: TOLD.COULD_NOT, because: 'its session is gone' }]; };
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); live.resetForTests(); });

  companyPolicySync();            // records the company text
  entry = null;                   // ending with a stuck agent: a clear is owed
  orgEnrollmentEnded(store.ROOT);
  assert.ok(companyPolicyClearOwed(), 'control: a clear is owed after the stuck ending');
  entry = { name: 'Acme', text: 'Use only approved tools.' };   // the board rejoins a company before any retry
  assert.ok(!companyPolicyClearOwed(), 'a re-applied company means nothing is owed (companyEntry is non-null)');
  const before = syncs;
  orgRefreshIfDue(10 * HOUR);
  assert.equal(syncs, before, 'the no-company retry stays quiet while a company is applied (the hourly ask owns that case)');
});

test('#6240: the no-company retry is wired into orgRefreshIfDue, so a refactor cannot silently drop it from the tick', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  // The five-minute tick itself (setInterval(() => orgRefreshIfDue(), ORG_REFRESH_CHECK_MS)) is pinned by the
  // #6232 test above; this pins that orgRefreshIfDue still calls the retry, so it keeps riding that tick.
  // Match from the function name to the call; `companyPolicyRetryIfOwed(now)` (the call) appears before its
  // definition `companyPolicyRetryIfOwed(now = Date.now())`, so the first hit is the call inside orgRefreshIfDue.
  assert.match(src, /function orgRefreshIfDue\b[\s\S]*?companyPolicyRetryIfOwed\(now\)/,
    'orgRefreshIfDue no longer calls companyPolicyRetryIfOwed: the no-company retry would never run on the tick');
});

test('#6240: a clock set back before the last retry counts as due, so a wrong clock cannot hold the retry off', (t) => {
  const HOUR = 60 * 60 * 1000, MIN = 60 * 1000;
  const TOLD = require('./engine/projects').TOLD;
  const policy = require('./engine/policy');
  const { companyPolicySync, orgRefreshIfDue, orgEnrollmentEnded, _orgRefreshResetForTests } = require('./server');
  const live = require('./engine/live-execution');
  _orgRefreshResetForTests(); live.resetForTests();
  assert.ok(!live.liveExecutionAllowed(), 'needs live execution OFF so orgEnrollRefresh is inert');
  const realEntry = policy.companyEntry, realSync = policy.syncEveryone;
  let entry = { name: 'Acme', text: 'Use only approved tools.' };
  let syncs = 0;
  policy.companyEntry = () => entry;
  policy.syncEveryone = () => { syncs += 1; return [{ agent: 'ava', state: TOLD.COULD_NOT, because: 'its session is gone' }]; };   // always stuck, so the clear stays owed
  t.after(() => { policy.companyEntry = realEntry; policy.syncEveryone = realSync; _orgRefreshResetForTests(); live.resetForTests(); });

  companyPolicySync();            // records the company text
  entry = null;                   // ending with a stuck agent: a clear is owed and stays owed
  orgEnrollmentEnded(store.ROOT);
  assert.equal(syncs, 1, 'the ending ran the hand-over once');
  const T = 10 * HOUR;
  orgRefreshIfDue(T);
  assert.equal(syncs, 2, 'the first due tick retried');
  orgRefreshIfDue(T + 5 * MIN);
  assert.equal(syncs, 2, 'within the hour: no retry');
  // Clock set back a full day, before the last retry at T. The old `now < ORG_POLICY_RETRY_AT` gate would hold
  // this off for the whole set-back; it must instead count as due and retry (mirrors orgRefreshIfDue, #6232 rev 3).
  orgRefreshIfDue(T - 24 * HOUR);
  assert.equal(syncs, 3, 'a clock set back before the last retry must retry, not be held off for the set-back');
});
