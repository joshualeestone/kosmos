'use strict';
/**
 * kosmos#7892 slice 1: /api/org/adminkey, real requests against the board. The screen only; a company only; the key
 * shown is the one kept for THIS company. Making a key needs this app's own kosmos-se, which a source checkout does not
 * ship, so the make path is covered in engine/adminkey-7892.test.js; here the route's refusals are.
 *   node --test server.adminkey-7892.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');
const ak = require('./engine/adminkey');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ }
  }
});

async function call(method, p, headers, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method, headers: { 'content-type': 'application/json', ...(headers || {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  let json = null; try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
const SCREEN = { 'sec-fetch-site': 'same-origin' };
const enrollmentFile = () => path.join(store.ROOT, oe.ENROLLMENT_FILE);
const recordFile = () => path.join(store.ROOT, 'admin-key.json');
const enroll = (kind) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme', ...(kind ? { kind } : {}) },
  role: 'admin', world: oe.worldId(), enrolledAt: '2026-10-07T00:00:00.000Z' }));
const REC = { v: 1, org: 'org_1', adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256',
  key: '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
  keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };
const keyDir = () => path.join(store.ROOT, 'admin-key');
// A kept record and the key file it names (a stand-in blob), as make() leaves them.
const keep = (rec) => {
  fs.writeFileSync(recordFile(), JSON.stringify(rec), { mode: 0o600 });
  fs.mkdirSync(keyDir(), { recursive: true });
  if (typeof rec.keyFile === 'string' && /^admin-[0-9a-f]{16}\.key$/.test(rec.keyFile)) fs.writeFileSync(path.join(keyDir(), rec.keyFile), 'a key blob', { mode: 0o600 });
};
const clear = () => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); fs.rmSync(keyDir(), { recursive: true, force: true }); };

// Slice 3: a source checkout ships no kosmos-se, so every line this board says is the one that promises no new key.
test('#7892 slice 3: premise: this checkout has no admin key helper, so the route says the no-make lines', () => {
  assert.equal(require('./engine/enrolsign').helperPath(), null);
});

test('#7892: the screen sees the key kept for its company; an agent is refused both ways', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => { b.restore(); clear(); });
  enroll();
  keep(REC);
  const screen = await call('GET', '/api/org/adminkey', SCREEN);
  assert.equal(screen.status, 200);
  assert.deepEqual(screen.json.key, ak.view(REC));
  assert.equal(screen.json.offer, false, 'a second key was offered beside a kept one');
  const token = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  const asLeo = await call('GET', '/api/org/adminkey', { ...SCREEN, ...token });
  assert.equal(asLeo.status, 403);
  assert.equal(JSON.stringify(asLeo.json).includes('ada@example.com'), false);
  const make = await call('POST', '/api/org/adminkey', { ...SCREEN, ...token }, {});
  assert.equal(make.status, 403);
});

test('#7892: a family, another company\'s key, and no company each show no key (CONTROL: the same record for org_1 shows it)', async (t) => {
  t.after(clear);
  keep(REC);
  enroll();
  assert.ok((await call('GET', '/api/org/adminkey', SCREEN)).json.key, 'control: the kept key shows for its company');
  enroll('family');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null });
  enroll();
  keep({ ...REC, org: 'org_2' });
  // Review 2: the block says why no key is offered, rather than staying hidden.
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherOrgNoMake, aside: true });
  fs.rmSync(enrollmentFile(), { force: true });
  keep(REC);
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null });
});

test('#7892: a damaged record is said, in the company only, and offers no new key over it', async (t) => {
  t.after(clear);
  enroll();
  fs.writeFileSync(recordFile(), 'not json');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.unreadableNoMake, aside: true });
  enroll('family');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null });
});

test('#7892: POST outside a company is refused, and in one it reaches the engine\'s own refusal', async (t) => {
  t.after(clear);
  const none = await call('POST', '/api/org/adminkey', SCREEN, {});
  assert.equal(none.status, 409);
  assert.equal(none.json.ok, false);
  enroll('family');
  assert.equal((await call('POST', '/api/org/adminkey', SCREEN, {})).status, 409);
  enroll();
  keep(REC);
  // This board is signed in to no account, so the email is empty: the engine refuses it before any key is made.
  const r = await call('POST', '/api/org/adminkey', SCREEN, {});
  assert.equal(r.status, 409, 'slice 2: a refusal is a 409, not a 200');
  assert.deepEqual(r.json, { ok: false, because: ak.SAY.signIn });
  assert.deepEqual(JSON.parse(fs.readFileSync(recordFile(), 'utf8')), REC, 'the kept record changed');
});

test('#7892: the admin key record and the kept invite codes live in this board\'s data root when no root is named (both called a store.root() that does not exist)', async (t) => {
  const es = require('./engine/enrolsign');
  const dk = require('./engine/devkeyenrol');
  const codes = path.join(store.ROOT, 'devkey-join-codes.json');
  t.after(() => { clear(); fs.rmSync(codes, { force: true }); });
  keep(REC);
  assert.deepEqual(ak.read(), REC);
  assert.equal(ak.signingOpts('org_1').keyFile, path.join(store.ROOT, 'admin-key', REC.keyFile));
  const code = dk.newJoinCode();
  es.keepJoinCode('org_1', 'member-1', code);
  assert.ok(fs.existsSync(codes), 'the code was not kept in the data root');
  assert.ok(es.joinCodeFor('org_1', 'member-1'), 'the kept code was not found again');
});

test('#7892 review 2: the email names the admin only once sign-in has finished on this computer', async (t) => {
  const remote = require('./engine/remote');
  const was = { enrolled: remote.enrolled, read: remote.read };
  t.after(() => { remote.enrolled = was.enrolled; remote.read = was.read; clear(); });
  remote.read = () => ({ ...was.read(), email: 'Ada@Example.com' });
  enroll();
  keep(REC);
  // The email step has written an address, but its code was never checked: no admin is named from it.
  remote.enrolled = () => false;
  assert.deepEqual((await call('POST', '/api/org/adminkey', SCREEN, {})).json, { ok: false, because: ak.SAY.signIn });
  // Control: signed in, the same address passes the engine's checks and reaches its one-key rule.
  remote.enrolled = () => true;
  assert.deepEqual((await call('POST', '/api/org/adminkey', SCREEN, {})).json, { ok: false, because: ak.SAY.already });
});

test('#7892 review 3 and 6: a kept key whose file is gone is not shown, only said; with its file there, it is shown', async (t) => {
  t.after(clear);
  enroll();
  keep(REC);
  fs.rmSync(path.join(keyDir(), REC.keyFile));
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.keyGoneNoMake, aside: true });
  keep(REC);   // its file back
  const there = (await call('GET', '/api/org/adminkey', SCREEN)).json;
  assert.deepEqual(there, { offer: false, key: ak.view(REC) });
});

test('#7892 review 4: making the key asks a remote session to sign in again; reading it does not', () => {
  const { needsRemoteStepUp } = require('./server');
  assert.equal(needsRemoteStepUp('/api/org/adminkey', 'POST'), true);
  assert.equal(needsRemoteStepUp('/api/org/adminkey', 'GET'), false);
  assert.equal(needsRemoteStepUp('/api/org/grants', 'GET'), false);   // control: a neighbouring read is not gated either
});

test('#7892 review 4: a caller that is not the screen (no browser headers, no agent token) is refused both ways', async (t) => {
  t.after(clear);
  enroll();
  keep(REC);
  const get = await call('GET', '/api/org/adminkey', {});
  assert.equal(get.status, 403);
  assert.equal(JSON.stringify(get.json).includes('ada@example.com'), false);
  assert.equal((await call('POST', '/api/org/adminkey', {}, {})).status, 403);
  assert.equal((await call('GET', '/api/org/adminkey', SCREEN)).status, 200);   // control: the screen's own headers pass
});

/* kosmos#7892 slice 2: setting a key aside. Only from the three states a key cannot be used in, read again by the
   route; moved under admin-key-set-aside, never deleted; then a new key can be offered. */
const asideRoot = () => path.join(store.ROOT, ak.ASIDE_DIR);
const asideFiles = () => {
  if (!fs.existsSync(asideRoot())) return [];
  const out = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else out.push(r.split('/').slice(1).join('/')); } };
  walk(asideRoot(), '');
  return out.sort();
};
const clearAll = () => { clear(); fs.rmSync(asideRoot(), { recursive: true, force: true }); };

test('#7892 slice 2: each stuck state sets aside from the screen: record and key files moved, nothing deleted', async (t) => {
  t.after(clearAll);
  const states = [
    ['another company', () => keep({ ...REC, org: 'org_2' }), ['admin-key.json', 'admin-key/' + REC.keyFile]],
    ['a damaged record', () => { fs.writeFileSync(recordFile(), 'not json'); }, ['admin-key.json']],
    ['a key file gone', () => { keep(REC); fs.rmSync(path.join(keyDir(), REC.keyFile)); }, ['admin-key.json']],
  ];
  for (const [what, make, moved] of states) {
    clearAll();
    enroll();
    make();
    const before = fs.readFileSync(recordFile());
    assert.equal((await call('GET', '/api/org/adminkey', SCREEN)).json.aside, true, what + ': no set-aside offered');
    const r = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
    assert.equal(r.status, 200, what);
    assert.deepEqual(r.json, { ok: true, because: ak.SAY.asideNoMake }, what);
    assert.equal(fs.existsSync(recordFile()), false, what + ': the record is still in place');
    assert.deepEqual(asideFiles(), moved.sort(), what + ': not everything was moved aside');
    const dir = fs.readdirSync(asideRoot())[0];
    assert.deepEqual(fs.readFileSync(path.join(asideRoot(), dir, 'admin-key.json')), before, what + ': the record changed on the way');
    const after = (await call('GET', '/api/org/adminkey', SCREEN)).json;
    assert.equal(after.aside, undefined, what + ': still offered after');
    assert.equal(after.key, null, what);
  }
});

test('#7892 slice 2: a working key, no key, or no company is never set aside; and only the screen may', async (t) => {
  t.after(clearAll);
  enroll();
  keep(REC);
  assert.equal((await call('GET', '/api/org/adminkey', SCREEN)).json.aside, undefined, 'a working key was offered for setting aside');
  const r = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.equal(r.status, 409);
  assert.equal(r.json.ok, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(recordFile(), 'utf8')), REC, 'a working key was moved');
  assert.equal(fs.existsSync(asideRoot()), false);
  clear();
  enroll();
  assert.equal((await call('POST', '/api/org/adminkey', SCREEN, { setAside: true })).status, 409, 'nothing kept');
  keep({ ...REC, org: 'org_2' });
  fs.rmSync(enrollmentFile(), { force: true });
  assert.equal((await call('POST', '/api/org/adminkey', SCREEN, { setAside: true })).status, 409, 'no company');
  enroll();
  assert.equal((await call('POST', '/api/org/adminkey', {}, { setAside: true })).status, 403, 'not the screen');
  assert.equal(fs.existsSync(recordFile()), true, 'a refused call moved the record');
  // Control: the same stuck state, from the screen, does set it aside.
  assert.equal((await call('POST', '/api/org/adminkey', SCREEN, { setAside: true })).status, 200);
  assert.equal(fs.existsSync(recordFile()), false);
});

test('#7892 slice 2 review 7: files gone between the read and the move are not said as set aside (CONTROL: a real move is)', async (t) => {
  t.after(clearAll);
  const real = ak.setAside;
  t.after(() => { ak.setAside = real; });
  enroll();
  fs.writeFileSync(recordFile(), 'not json');
  ak.setAside = () => ({ moved: 0 });   // as if a second window moved them first
  const r = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.equal(r.status, 409, 'nothing moved, yet answered as done');
  assert.equal(r.json.ok, false);
  ak.setAside = real;
  const done = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.deepEqual([done.status, done.json], [200, { ok: true, because: ak.SAY.asideNoMake }]);
});

test('#7892 slice 3 review 1: a pressed Make with another company\'s key or a damaged record says no promise either (CONTROL: the refusal status is unchanged)', async (t) => {
  const remote = require('./engine/remote');
  const was = { enrolled: remote.enrolled, read: remote.read };
  t.after(() => { remote.enrolled = was.enrolled; remote.read = was.read; clear(); });
  remote.read = () => ({ ...was.read(), email: 'ada@example.com' });
  remote.enrolled = () => true;
  enroll();
  keep({ ...REC, org: 'org_2' });
  const other = await call('POST', '/api/org/adminkey', SCREEN, {});
  assert.deepEqual([other.status, other.json], [409, { ok: false, because: ak.SAY.otherOrgNoMake }]);
  fs.writeFileSync(recordFile(), 'not json', { mode: 0o600 });
  const damaged = await call('POST', '/api/org/adminkey', SCREEN, {});
  assert.deepEqual([damaged.status, damaged.json], [409, { ok: false, because: ak.SAY.unreadableNoMake }]);
});

test('#7892 slice 3 review 1: every line the route sends goes through withoutMake with the one helper check', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const a = src.indexOf("if (pathname === '/api/org/adminkey'");
  const route = src.slice(a, src.indexOf("if (pathname === '/api/org/grants'", a));
  assert.ok(a > 0 && route.length > 1000, 'premise: the route was found');
  assert.equal((route.match(/ak\.withoutMake\(/g) || []).length, 3, 'the GET error, the set-aside line and the make refusal');
  assert.match(route, /const canMake = \(\) => !!require\('\.\/engine\/enrolsign'\)\.helperPath\(\);/);
  assert.match(route, /const helper = canMake\(\);/);
  assert.equal((route.match(/helperPath\(/g) || []).length, 1, 'one helper check, so the lines and the offer cannot disagree');
  // No SAY line is sent as it stands (busy and asideFailed go through a ternary and make no promise).
  assert.deepEqual(route.match(/because: ak\.SAY\.\w+/g) || [], []);
  assert.match(route, /because: busy \? ak\.SAY\.busy : ak\.SAY\.asideFailed/, 'premise: the one ternary is still there');
});

test('#7892 slice 3 review 2: on a build WITH a helper the route keeps the plain lines (CONTROL: the same states without one say the no-make lines)', async (t) => {
  const es = require('./engine/enrolsign');
  const was = es.helperPath;
  t.after(() => { es.helperPath = was; clear(); });
  enroll();
  keep({ ...REC, org: 'org_2' });
  es.helperPath = () => '/stand-in/kosmos-se';   // read at call time by the route's canMake()
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherOrg, aside: true });
  const done = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.deepEqual([done.status, done.json], [200, { ok: true, because: ak.SAY.aside }]);
  es.helperPath = () => null;
  keep({ ...REC, org: 'org_2' });
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherOrgNoMake, aside: true });
});
