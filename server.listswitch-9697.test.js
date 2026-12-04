'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9697: the iPhone New chat list switch report against the real server. Sandboxed as server.chatopens-7420.test.js is.
 *   node --test server.listswitch-9697.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-listswitch-route-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { server.closeAllConnections(); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
const get = async () => { const r = await fetch(base + '/api/phone/list-switch'); return { status: r.status, body: await r.json() }; };
const post = async (body, headers = {}) => {
  const res = await fetch(base + '/api/phone/list-switch', { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, type: res.headers.get('content-type'), body: await res.json().catch(() => null) };
};
const listswitch = require('./engine/listswitch');
const A = '1.0 (78)', B = '1.0 (79)';

test('#9697: no builds at first; a build keeps its first report, and a repeat only counts', async () => {
  assert.deepEqual(await get(), { status: 200, body: { builds: {}, ok: true, note: listswitch.NOTE } });
  const ok = await post({ app: A, value: 'on', prev: 'none' });
  assert.equal(ok.status, 200);
  // The phone counts a report delivered only on a 2xx JSON answer (builds 79 to 83, Board.listSwitchOutcome; build 84 sends no report, kosmos#9857), so the board must say JSON.
  assert.match(ok.type || '', /json/, 'the board answered a report without saying JSON');
  assert.equal((await post({ app: B, value: 'off', prev: 'on' })).status, 200);
  assert.equal((await post({ app: B, value: 'on', prev: 'on' })).status, 200);
  const { builds } = (await get()).body;
  assert.deepEqual([builds[A].first.value, builds[A].first.prev, builds[A].reports], ['on', 'none', 1]);
  assert.deepEqual([builds[B].first.value, builds[B].first.prev], ['off', 'on'], 'the first report of a build was replaced');
  assert.equal(builds[B].reports, 2);
  for (const t of [builds[A].first.at, builds[A].lastAt, builds[B].first.at, builds[B].lastAt]) assert.ok(!Number.isNaN(Date.parse(t)), `not a time: ${t}`);
});

test('#9697: anything not a report is refused and keeps nothing', async () => {
  const before = (await get()).body.builds;
  for (const bad of [
    { app: 'Josh iPhone (1)', value: 'on', prev: 'on' },
    { app: '1.0', value: 'on', prev: 'on' },
    { app: A, value: 'yes', prev: 'on' },
    { app: A, value: true, prev: 'on' },
    { app: A, prev: 'on' },
    { app: A, value: 'on' },
    { app: A, value: 'on', prev: 'none ' },
    { app: A, value: 'none', prev: 'on' },
    { app: '__proto__', value: 'on', prev: 'on' },
    [],
  ]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post('{not json')).status, 400);
  assert.deepEqual((await get()).body.builds, before);
});

test('#9697: only the three fields are kept, and an agent token is refused', async () => {
  assert.equal((await post({ app: '1.0 (80)', value: 'on', prev: 'off', note: 'private words', name: 'Dana' })).status, 200);
  const raw = fs.readFileSync(listswitch.file(), 'utf8');
  assert.ok(!raw.includes('private words') && !raw.includes('Dana'), 'text reached the file');
  const before = (await get()).body.builds;
  assert.equal((await post({ app: A, value: 'off', prev: 'on' }, { 'x-kosmos-agent-token': 'any' })).status, 403, 'an agent token posted');
  assert.equal((await post({ app: A, value: 'off', prev: 'on', token: 'any' })).status, 403, 'an agent token in the body posted');
  assert.deepEqual((await get()).body.builds, before);
});

test('#9697: an unreadable file reads as ok false and is never overwritten', async () => {
  const f = listswitch.file();
  const kept = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, '{broken');
  assert.deepEqual((await get()).body, { builds: {}, ok: false, note: listswitch.NOTE });
  assert.equal((await post({ app: A, value: 'on', prev: 'on' })).status, 500);
  assert.equal(fs.readFileSync(f, 'utf8'), '{broken', 'an unreadable file was overwritten');
  fs.writeFileSync(f, kept);
});

test('#9697: only the builds with the newest last report are kept', () => {
  // A clean file, so the kept set does not depend on what earlier tests wrote at the real time.
  fs.rmSync(listswitch.file(), { force: true });
  const t0 = Date.parse('2026-12-02T00:00:00Z');
  const n = listswitch.MAX_BUILDS + 3;
  const at = (i) => new Date(t0 + i * 60000);
  for (let i = 0; i < listswitch.MAX_BUILDS; i++) assert.deepEqual(listswitch.add({ app: `2.0 (${i})`, value: 'on', prev: 'on' }, at(i)), { ok: true });
  // Build 0 reported first and reports again while still kept: from here it is kept by that latest report, where a sort
  // by its first report would drop it.
  assert.deepEqual(listswitch.add({ app: '2.0 (0)', value: 'off', prev: 'on' }, at(listswitch.MAX_BUILDS)), { ok: true });
  for (let i = listswitch.MAX_BUILDS; i < n; i++) assert.deepEqual(listswitch.add({ app: `2.0 (${i})`, value: 'on', prev: 'on' }, at(i + 1)), { ok: true });
  const { builds } = listswitch.read();
  assert.equal(Object.keys(builds).length, listswitch.MAX_BUILDS);
  assert.ok(builds['2.0 (0)'] && builds[`2.0 (${n - 1})`], 'a build with a recent last report was dropped');
  assert.ok(!builds['2.0 (1)'] && !builds['2.0 (2)'] && !builds['2.0 (3)'], 'a build with an older last report was kept');
});
