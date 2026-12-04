'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7285 item 1, through the real POST /api/remote/devices/(remove|deny) route: on a Kosmos cloud machine, a remote
 * session may not remove or turn away the very browser it is (named by the tunnel's x-kosmos-session-key or
 * x-kosmos-session-device; the key is also compared with every key holding a row). CONTROLS: another device, a computer that is not a cloud machine, a local request, and no
 * headers (an older tunnel) all reach the engine as before. The engine's verbs are stubbed (nothing reaches Kosmos+).
 *
 *   node --test server.cloudowndevice-7285.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cloudowndevice-7285-'));
process.env.HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(process.env.HOME, { recursive: true });
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const remote = require('./engine/remote');
const cm = require('./engine/cloudmachine');

let base;
const calls = [];
const real = { remove: remote.deviceRemove, deny: remote.deviceDeny, cloud: cm.isCloudMachine, v2: remote.boardV2, list: remote.devicesList, busy: remote.busy };
const removeOpts = [];   // kosmos#9767: what each remove was asked with (calls keeps its two-part rows)
remote.deviceRemove = async (id, opts) => { calls.push(['remove', id]); removeOpts.push(opts); return { ok: true }; };
remote.deviceDeny = async (id) => { calls.push(['deny', id]); return { ok: true }; };
remote.boardV2 = () => false;   // the board-v2 rule for Not me is not under test here
// The tunnel's list, as the board reads it (engine/remote.js devicesList): each row's device id and every key holding it.
let LIST = { ok: true, data: { devices: [] } };
let listReads = 0;
remote.devicesList = async () => { listReads += 1; return LIST; };
remote.busy = () => null;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  remote.deviceRemove = real.remove; remote.deviceDeny = real.deny; cm.isCloudMachine = real.cloud; remote.boardV2 = real.v2;
  remote.devicesList = real.list; remote.busy = real.busy;
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
const PAGE = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const VIA_PLUS = { ...PAGE, 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9' };
const SESSION = { 'x-kosmos-session-key': 'k1.mine', 'x-kosmos-session-device': 'd-mine' };
const post = async (verb, id, headers) => {
  const res = await fetch(base + '/api/remote/devices/' + verb, { method: 'POST', headers, body: JSON.stringify({ device_id: id }) });
  return { status: res.status, body: await res.json() };
};

test('#7285: on a cloud machine, Remove or Not me on the requesting browser itself is refused, by key or by device', async () => {
  cm.isCloudMachine = () => true;
  calls.length = 0;
  for (const [verb, id] of [['remove', 'k1.mine'], ['deny', 'k1.mine'], ['remove', 'd-mine'], ['deny', 'd-mine']]) {
    const got = await post(verb, id, { ...VIA_PLUS, ...SESSION });
    assert.equal(got.status, 409, verb + ' ' + id);
    assert.equal(got.body.code, 'own_device_cloud');
    assert.match(got.body.error, /no way back/);
  }
  // A comma-joined copy: any piece counts (review 1).
  assert.equal((await post('remove', 'k1.mine', { ...VIA_PLUS, 'x-kosmos-session-key': 'k1.other, k1.mine' })).status, 409);
  assert.deepEqual(calls, [], 'a refused request reached the engine');
});

test('#7285 CONTROLS: another device, not a cloud machine, a local request, and no session headers all go through', async () => {
  calls.length = 0;
  cm.isCloudMachine = () => true;
  assert.equal((await post('remove', 'k1.lost-phone', { ...VIA_PLUS, ...SESSION })).status, 200, 'another device');
  assert.equal((await post('remove', 'k1.mine', VIA_PLUS)).status, 200, 'an older tunnel: no headers, as before');
  assert.equal((await post('remove', 'k1.mine', { ...PAGE, ...SESSION })).status, 200, 'a local request');
  cm.isCloudMachine = () => false;
  assert.equal((await post('deny', 'k1.mine', { ...VIA_PLUS, ...SESSION })).status, 200, 'not a cloud machine');
  assert.deepEqual(calls, [['remove', 'k1.lost-phone'], ['remove', 'k1.mine'], ['remove', 'k1.mine'], ['deny', 'k1.mine']]);
});

test('#7285 follow-up (PigeonPete): a row held by the requesting session\'s KEYS is refused too, even when its id is not the session\'s device', async () => {
  cm.isCloudMachine = () => true;
  calls.length = 0;
  LIST = { ok: true, data: { devices: [
    { device_id: 'd-sibling', keys: ['k1.mine'] },                // another id held by the same key: removing it locks this browser out
    { device_id: 'd-shared', keys: ['k1.someone', 'k1.mine'] },   // held by several keys, this browser's NOT first
    { device_id: 'd-other', keys: ['k1.someone'] },              // a different key
    { device_id: 'd-nokey', keys: [] },                          // no key holds it
  ] } };
  for (const verb of ['remove', 'deny']) {
    const got = await post(verb, 'd-sibling', { ...VIA_PLUS, ...SESSION });
    assert.equal(got.status, 409, verb + ' sibling');
    assert.equal(got.body.code, 'own_device_cloud');
  }
  // Removing an id deletes EVERY key holding it, so a row whose second key is this browser's is refused too.
  for (const verb of ['remove', 'deny']) {
    assert.equal((await post(verb, 'd-shared', { ...VIA_PLUS, ...SESSION })).status, 409, verb + ': a row this key holds, not first');
  }
  // Two rows for one id (review 3): the second holds this browser's key, and it still counts.
  LIST = { ok: true, data: { devices: [{ device_id: 'd-twice', keys: ['k1.someone'] }, { device_id: 'd-twice', keys: ['k1.mine'] }] } };
  assert.equal((await post('remove', 'd-twice', { ...VIA_PLUS, ...SESSION })).status, 409, 'the second row with the id');
  // A comma inside one key value is compared whole as well as in pieces (review 3).
  LIST = { ok: true, data: { devices: [{ device_id: 'd-comma', keys: ['k1.a,b'] }] } };
  assert.equal((await post('remove', 'd-comma', { ...VIA_PLUS, 'x-kosmos-session-key': 'k1.a,b' })).status, 409, 'a key with a comma in it');
  LIST = { ok: true, data: { devices: [{ device_id: 'd-sibling', keys: ['k1.mine'] }, { device_id: 'd-other', keys: ['k1.someone'] }] } };
  // The key alone carries the refusal: the device header names a listed row held by ANOTHER key, and the row picked
  // is held by the session's key.
  assert.equal((await post('remove', 'd-sibling', { ...VIA_PLUS, 'x-kosmos-session-key': 'k1.mine', 'x-kosmos-session-device': 'd-other' })).status, 409);
  assert.deepEqual(calls, [], 'a refused request reached the engine');
});

test('#7285 follow-up CONTROLS: a different key, a row with no key, and no key header go through; the list is read only with a key header', async () => {
  cm.isCloudMachine = () => true;
  calls.length = 0;
  LIST = { ok: true, data: { devices: [{ device_id: 'd-sibling', keys: ['k1.mine'] }, { device_id: 'd-other', keys: ['k1.someone'] }, { device_id: 'd-nokey', keys: [] }, { device_id: 'd-nokeys' }] } };
  assert.equal((await post('remove', 'd-other', { ...VIA_PLUS, ...SESSION })).status, 200, 'a row held by another key');
  assert.equal((await post('remove', 'd-nokey', { ...VIA_PLUS, ...SESSION })).status, 200, 'a row with no key');
  assert.equal((await post('remove', 'd-nokeys', { ...VIA_PLUS, ...SESSION })).status, 200, 'a row with keys absent (an older tunnel)');
  assert.equal((await post('remove', 'd-unlisted', { ...VIA_PLUS, ...SESSION })).status, 200, 'an id the list does not have');
  listReads = 0;
  assert.equal((await post('remove', 'd-sibling', { ...VIA_PLUS, 'x-kosmos-session-device': 'd-mine' })).status, 200, 'no key header: the device id alone decides');
  assert.equal(listReads, 0, 'the list is not read without a key header');
  // Review 3: nor when the headers already refuse, nor for a local request.
  assert.equal((await post('remove', 'd-mine', { ...VIA_PLUS, ...SESSION })).status, 409, 'refused by the device header');
  assert.equal((await post('remove', 'd-sibling', { ...PAGE, ...SESSION })).status, 200, 'a local request');
  assert.equal(listReads, 0, 'the list was read for a request that did not need it');
  assert.deepEqual(calls, [['remove', 'd-other'], ['remove', 'd-nokey'], ['remove', 'd-nokeys'], ['remove', 'd-unlisted'], ['remove', 'd-sibling'], ['remove', 'd-sibling']]);
});

test('#7285 follow-up: a list that cannot be read, with a key header, refuses and says it could not check', async () => {
  cm.isCloudMachine = () => true;
  calls.length = 0;
  LIST = { ok: false, because: 'the tunnel did not answer' };
  const got = await post('remove', 'd-sibling', { ...VIA_PLUS, ...SESSION });
  assert.equal(got.status, 409);
  assert.equal(got.body.code, 'own_device_cloud_unknown');
  assert.match(got.body.error, /could not check/);
  remote.devicesList = async () => { throw new Error('boom'); };
  try {
    assert.equal((await post('deny', 'd-sibling', { ...VIA_PLUS, ...SESSION })).status, 409, 'a thrown read refuses too');
  } finally {
    remote.devicesList = async () => { listReads += 1; return LIST; };
  }
  assert.deepEqual(calls, []);
});

test('#7285 review 1: GET /api/remote/devices does not hand the rows\' keys to the page', async () => {
  LIST = { ok: true, data: { devices: [{ device_id: 'd-sibling', name: 'phone', keys: ['k1.mine'] }] } };
  const res = await fetch(base + '/api/remote/devices', { headers: PAGE });
  const body = await res.json();
  assert.equal(res.status, 200);
  const row = (body.allowed || []).find((d) => d.device_id === 'd-sibling');
  assert.ok(row, 'CONTROL: the row itself is listed: ' + JSON.stringify(body));
  assert.equal(row.name, 'phone');
  assert.equal('keys' in row, false, 'keys reached the page');
});

test('#7285 review 2: a Forget or sign-in in flight answers with its own words, not "could not check"', async () => {
  cm.isCloudMachine = () => true;
  calls.length = 0;
  remote.busy = () => ({ ok: false, because: 'this computer is being forgotten; try again in a moment' });
  try {
    const got = await post('remove', 'd-sibling', { ...VIA_PLUS, ...SESSION });
    assert.equal(got.status, 400);
    assert.match(got.body.error, /being forgotten/);
    assert.deepEqual(calls, [], 'a busy refusal reached the engine');
  } finally { remote.busy = () => null; }
});

test('kosmos#9731: Remove everywhere is for a person at a screen, never this computer, and never the requesting browser on ANY computer', async () => {
  const realOwn = remote.ownDeviceIds;
  const realEvery = remote.removesEverywhere;
  remote.ownDeviceIds = () => ['k1.thismac'];
  remote.removesEverywhere = () => true;
  LIST = { ok: true, data: { devices: [] } };
  const postE = async (id, headers, everywhere = true) => {
    const res = await fetch(base + '/api/remote/devices/remove', { method: 'POST', headers, body: JSON.stringify({ device_id: id, everywhere }) });
    return { status: res.status, body: await res.json() };
  };
  try {
    cm.isCloudMachine = () => false;
    calls.length = 0;
    // The requesting browser, from a computer that is NOT a cloud machine: refused, by device and by key.
    for (const id of ['d-mine', 'k1.mine']) {
      const got = await postE(id, { ...VIA_PLUS, ...SESSION });
      assert.equal(got.status, 409, id);
      assert.equal(got.body.code, 'own_device');
      assert.match(got.body.error, /not removed from every computer/);
    }
    // A remote session the tunnel does not name (no session headers): cannot be checked, refused (review 2).
    const unnamed = await postE('k1.lost-phone', VIA_PLUS);
    assert.equal(unnamed.status, 409);
    assert.equal(unnamed.body.code, 'own_device_unknown');
    for (const blank of ['', '  ', ' , ']) {
      const got = await postE('k1.lost-phone', { ...VIA_PLUS, 'x-kosmos-session-device': blank });
      assert.equal(got.body.code, 'own_device_unknown', 'a blank session header ' + JSON.stringify(blank));
    }
    // Review 7: the device header alone (no key header) is checked by device id; a blank device header beside a key
    // header is still unnamed.
    const devOnly = await postE('d-mine', { ...VIA_PLUS, 'x-kosmos-session-device': 'd-mine' });
    assert.equal(devOnly.body.code, 'own_device', 'device header alone');
    assert.equal((await postE('k1.lost-phone', { ...VIA_PLUS, 'x-kosmos-session-device': 'd-mine' })).status, 200, 'device header alone, another device');
    const blankDev = await postE('k1.lost-phone', { ...VIA_PLUS, 'x-kosmos-session-key': 'k1.mine', 'x-kosmos-session-device': ' ' });
    assert.equal(blankDev.body.code, 'own_device_unknown', 'a blank device header beside a key header');
    calls.length = 0;
    // Review 3: on a computer that is not a cloud machine, a row held by the session's KEY is refused too, and a list
    // that cannot be read refuses.
    LIST = { ok: true, data: { devices: [{ device_id: 'k1.sib', keys: ['k1.mine'] }] } };
    const sib = await postE('k1.sib', { ...VIA_PLUS, ...SESSION });
    assert.equal(sib.status, 409);
    assert.equal(sib.body.code, 'own_device');
    LIST = { ok: false };
    const unread = await postE('k1.sib', { ...VIA_PLUS, ...SESSION });
    assert.equal(unread.body.code, 'own_device_unknown');
    assert.match(unread.body.error, /Try again in a moment/);
    LIST = { ok: true, data: { devices: [] } };
    // A local agent or script (no page headers): refused.
    const agent = await postE('k1.lost-phone', { 'content-type': 'application/json' });
    assert.equal(agent.status, 403);
    assert.match(agent.body.error, /Only a person at a Kosmos screen/);
    // This computer's own id, even from the screen: refused.
    const own = await postE('k1.thismac', PAGE);
    assert.equal(own.status, 409);
    assert.equal(own.body.code, 'own_computer');
    assert.deepEqual(calls, [], 'a refused everywhere request reached the engine');
    // CONTROLS: another device remotely, and from this screen, go through; the same requests without everywhere
    // behave as before (a plain Remove of the requesting browser on a non-cloud computer, and an agent's plain Remove).
    assert.equal((await postE('k1.lost-phone', { ...VIA_PLUS, ...SESSION })).status, 200, 'another device, remotely');
    assert.equal((await postE('k1.lost-phone', PAGE)).status, 200, 'another device, at this screen');
    assert.equal((await postE('d-mine', { ...VIA_PLUS, ...SESSION }, false)).status, 200, 'a plain Remove: unchanged');
    assert.equal((await postE('k1.lost-phone', VIA_PLUS, false)).status, 200, 'a plain Remove with no session headers: unchanged');
    assert.equal((await postE('k1.lost-phone', { 'content-type': 'application/json' }, false)).status, 200, 'an agent\'s plain Remove: unchanged');
    // On a cloud machine the cloud words stay.
    cm.isCloudMachine = () => true;
    const cloud = await postE('d-mine', { ...VIA_PLUS, ...SESSION });
    assert.equal(cloud.status, 409);
    assert.equal(cloud.body.code, 'own_device_cloud');
    // Review 7: a computer that does not offer it says so, before any reason about headers.
    remote.removesEverywhere = () => false;
    const off = await postE('k1.lost-phone', VIA_PLUS);
    assert.equal(off.status, 400);
    assert.match(off.body.error, /cannot remove a device from your other computers yet/);
  } finally {
    remote.ownDeviceIds = realOwn;
    remote.removesEverywhere = realEvery;
  }
});

test('kosmos#9767: a remote Remove everywhere names the asking browser key to keep, only as one k1. id and only when the tunnel takes it', async () => {
  const realEvery = remote.removesEverywhere; const realCaps = remote.connectorCapabilities; const realCloud = cm.isCloudMachine;
  remote.removesEverywhere = () => true;
  cm.isCloudMachine = () => false;
  LIST = { ok: true, data: { devices: [] } };
  const K = 'k1.' + 'A'.repeat(30) + '_-';
  const ask = async (headers, everywhere = true) => {
    removeOpts.length = 0;
    const res = await fetch(base + '/api/remote/devices/remove', { method: 'POST', headers, body: JSON.stringify({ device_id: 'k1.lost-phone', everywhere }) });
    assert.equal(res.status, 200, JSON.stringify(await res.json()));
    assert.equal(removeOpts.length, 1);
    return removeOpts[0];
  };
  const session = (key) => ({ ...VIA_PLUS, 'x-kosmos-session-device': 'd-mine', ...(key === undefined ? {} : { 'x-kosmos-session-key': key }) });
  try {
    remote.connectorCapabilities = () => new Set(['session-headers', 'remove-keep-key']);
    assert.deepEqual(await ask(session(K)), { everywhere: true, keepKey: K });
    assert.deepEqual(await ask(session(' ' + K + ' ')), { everywhere: true, keepKey: K }, 'spaces around the one id');
    // Anything that is not exactly one k1. id names nothing; the removal still goes on, as it did before the flag.
    for (const bad of [undefined, 'k1.mine', K + 'A', K.slice(0, -1), K + ',' + K, K + ', k1.other', 'K1.' + K.slice(3), K.replace('_', '/'), K.replace('_', '=')]) {
      assert.deepEqual(await ask(session(bad)), { everywhere: true, keepKey: null }, 'kept a key for the header ' + JSON.stringify(bad));
    }
    // A window on this computer has no key at the gate; a visitor's header there is not one.
    assert.deepEqual(await ask({ ...PAGE, 'x-kosmos-session-key': K }), { everywhere: true, keepKey: null }, 'a local request');
    // A plain Remove never names one.
    assert.deepEqual(await ask(session(K), false), { everywhere: false, keepKey: null }, 'a plain Remove');
    // A tunnel without the capability is never handed the flag.
    remote.connectorCapabilities = () => new Set(['session-headers', 'session-id']);
    const realWrite = process.stderr.write; const realPending = remote.connectorCapabilitiesPending; const logged = [];
    process.stderr.write = function (chunk, ...rest) { logged.push(String(chunk)); return realWrite.call(process.stderr, chunk, ...rest); };
    const lines = () => logged.filter((l) => /without the asking browser's key to keep/.test(l));
    try {
      // Said in this computer's log each time a well-formed key is left out, without the key; "yet" only while the
      // tunnel has not said what it does.
      remote.connectorCapabilitiesPending = () => false;
      assert.deepEqual(await ask(session(K)), { everywhere: true, keepKey: null }, 'a tunnel without remove-keep-key');
      assert.equal(lines().length, 1, JSON.stringify(logged));
      assert.match(lines()[0], /does not list remove-keep-key\n$/);
      assert.ok(!lines()[0].includes(K), 'the log line carries the key');
      remote.connectorCapabilitiesPending = () => true;
      await ask(session(K));
      assert.match(lines()[1], /does not list remove-keep-key yet\n$/);
      // CONTROL: no line when there is no well-formed key to leave out, or when it is passed on.
      await ask(session('k1.mine'));
      remote.connectorCapabilities = () => new Set(['remove-keep-key']);
      assert.deepEqual(await ask(session(K)), { everywhere: true, keepKey: K });
      assert.equal(lines().length, 2, JSON.stringify(lines()));
    } finally { process.stderr.write = realWrite; remote.connectorCapabilitiesPending = realPending; }
    // (A board behind the person's own reverse proxy takes no key: server.remoteallow-proxy-9667.test.js.)
  } finally {
    remote.removesEverywhere = realEvery; remote.connectorCapabilities = realCaps; cm.isCloudMachine = realCloud;
  }
});
