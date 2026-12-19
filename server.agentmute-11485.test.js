'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11485 (Josh, 2026-12-18: "It would be cool if I could mute particular agents so I didn't get notifications
 * from them"): one agent's notification level, All or Muted, kept on the board (engine/agentnotify.js).
 *   - GET/PUT /api/agent-notify keep it; an agent's token is refused, so an agent cannot unmute itself;
 *   - the agents list carries notify: 'muted' on a muted agent's row, and nothing on any other;
 *   - the phone push obeys it: a muted agent's direct-message answer (replied) is not sent; its needs-you is, and a
 *     project event follows the project's own level.
 *
 *   node --test server.agentmute-11485.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentmute-11485-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const STATE = path.join(SANDBOX, 'remote');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = STATE;
process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'https://coord.example.test/kosmos';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, boardAuthState } = require('./server');
const projects = require('./engine/projects');
const phonenotify = require('./engine/phonenotify');
const fleet = require('./test-support/fleet');

const AGENT = 'ef'.repeat(16);
let base;
const sent = [];

/* Signed in to Kosmos+ and switched on, with phone notifications on and every kind on (postedRoom is opt-in). */
function enrol() {
  fs.mkdirSync(STATE, { recursive: true });
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  fs.writeFileSync(path.join(STATE, 'phone-notify.json'), JSON.stringify({ on: true, notifyId: '11111111-2222-4333-8444-555555555555',
    token: 'knt1_agentmute012345678', kinds: { needsYou: true, replied: true, postedMention: true, ready: true, postedRoom: true } }));
  const remoteFile = require('./engine/remote').FILE;
  fs.mkdirSync(path.dirname(remoteFile), { recursive: true });
  fs.writeFileSync(remoteFile, JSON.stringify({ on: true }));
}

test.before(async () => {
  phonenotify.setAvailableForTests(true);
  await start(0);
  phonenotify.setBadgeSource(null);   // kosmos#9773: these arms count sends; the icon number is server.phonenotify-badge-9773.test.js's
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
  enrol();
  phonenotify.setSender((url, headers, body) => sent.push(JSON.parse(body)));
});
test.after(() => {
  phonenotify.setSender(null);
  try { fleet.restore(); } catch { /* best effort */ }
  try { server.closeAllConnections(); server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});


const get = async () => { const r = await fetch(base + '/api/agent-notify'); return { status: r.status, body: await r.json().catch(() => null) }; };
const putMute = async (body, headers = {}) => {
  const r = await fetch(base + '/api/agent-notify', { method: 'PUT', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test('#11485 store: nobody muted at first; mute and unmute are kept on the board and read back', async () => {
  assert.deepEqual(await get(), { status: 200, body: { muted: [], ok: true } });
  assert.deepEqual(await putMute({ name: 'renet', notify: 'muted' }), { status: 200, body: { muted: ['renet'], ok: true } });
  assert.deepEqual(await putMute({ name: 'angel', notify: 'muted' }), { status: 200, body: { muted: ['renet', 'angel'], ok: true } });
  assert.deepEqual(await putMute({ name: 'renet', notify: 'all' }), { status: 200, body: { muted: ['angel'], ok: true } });
  assert.deepEqual((await get()).body, { muted: ['angel'], ok: true });
  assert.equal(require('./engine/agentnotify').level('angel'), 'muted');
  assert.equal(require('./engine/agentnotify').level('renet'), 'all');
  await putMute({ name: 'angel', notify: 'all' });
});

test('#11485 store: an agent cannot mute or unmute; a bad request is a 400 and changes nothing', async () => {
  await putMute({ name: 'quiet1', notify: 'muted' });
  const before = (await get()).body;
  assert.equal((await putMute({ name: 'quiet1', notify: 'all' }, { 'x-kosmos-agent-token': 'any' })).status, 403, 'an agent token unmuted');
  assert.equal((await putMute({ name: 'quiet1', notify: 'all', token: 'any' })).status, 403, 'an agent token in the body unmuted');
  for (const bad of [{ name: 'a/b', notify: 'muted' }, { name: 'quiet1', notify: 'mentions' }, { name: 'quiet1' }, {}, [], 'not json', 'null']) {
    const r = await putMute(bad);
    assert.equal(r.status, 400, `accepted ${JSON.stringify(bad)}: ${JSON.stringify(r.body)}`);
  }
  assert.deepEqual((await get()).body, before, 'a refused request changed the setting');
  await putMute({ name: 'quiet1', notify: 'all' });
});

test('#11485 store: a file that cannot be read answers ok false, a change is a 500, and the file is kept', async () => {
  const file = require('./engine/agentnotify').file();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{broken');
  try {
    assert.deepEqual(await get(), { status: 200, body: { muted: [], ok: false } });
    assert.equal((await putMute({ name: 'renet', notify: 'muted' })).status, 500);
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken', 'the unreadable file was overwritten');
    assert.equal(require('./engine/agentnotify').level('renet'), 'all', 'an unreadable file muted someone');
  } finally { fs.rmSync(file, { force: true }); }
});

test('#11485 push: a muted agent\'s answer is not sent; its needs-you is; a project event follows the project', async () => {
  const quietPj = projects.create({ name: 'Agent Mute Project' });
  let n = 0;
  // The cooldown is cleared before each event (per-agent cooldowns would otherwise hide the same agent's second send).
  const fire = (kind, session, extra) => { n += 1; sent.length = 0; phonenotify.resetCooldownForTests(); phonenotify.happened({ kind, id: 'm' + n, agent: session, session, ...extra }); return sent.length; };
  // CONTROL: before muting, the answer is sent, so a zero below is the mute, not a dead sender.
  assert.equal(fire('replied', 'mute-a', { project: null }), 1, 'CONTROL: an answer from an unmuted agent was not sent');
  await putMute({ name: 'mute-b', notify: 'muted' });
  assert.equal(fire('replied', 'mute-b', { project: null }), 0, 'a muted agent\'s answer was sent');
  assert.equal(fire('needs_you', 'mute-b', { project: null }), 1, 'a muted agent\'s needs-you was dropped');
  assert.equal(fire('needs_you', 'mute-b', { project: 'Agent Mute Project', levelProjectId: quietPj.id }), 1, 'a project event on All was dropped for a muted agent');
  // Another agent is untouched.
  assert.equal(fire('replied', 'mute-c', { project: null }), 1, 'muting one agent silenced another');
  // Unmuted, its next answer goes again.
  await putMute({ name: 'mute-b', notify: 'all' });
  assert.equal(fire('replied', 'mute-b', { project: null }), 1, 'unmuting did not restore the answer');
});

test('#11485 the mutes ride a board backup and get a last-good copy, like stars', () => {
  const backupboard = require('./engine/backupboard');
  const storecheck = require('./engine/storecheck');
  const store = require('./engine/store');
  // CONTROL: stars are on the same lists, so a miss below is this file's, not a renamed list.
  assert.ok(backupboard.SETTINGS_FILES.includes('agent-stars.json'), 'CONTROL: stars left the backup list');
  assert.ok(backupboard.SETTINGS_FILES.includes('agent-notify.json'), 'a restored board would drop the person\'s mutes');
  assert.ok(require('./engine/agentnotify').set('backup-a', 'muted').ok);
  storecheck.keepLastGood();
  const copy = path.join(store.ROOT, storecheck.LAST_GOOD, 'agent-notify.json');
  assert.ok(fs.existsSync(copy), 'no last-good copy of the mutes was kept');
  assert.ok(JSON.parse(fs.readFileSync(copy, 'utf8')).muted.includes('backup-a'), 'the last-good copy is not the current mutes');
});

test('#11485 the muted list is capped: one past the cap is refused, an unmute still works', () => {
  const an = require('./engine/agentnotify');
  const have = an.read().muted.length;
  for (let i = have; i < an.MAX_MUTED; i++) assert.ok(an.set('cap-' + i, 'muted').ok, 'refused before the cap at ' + i);
  assert.equal(an.read().muted.length, an.MAX_MUTED);
  assert.deepEqual(an.set('cap-over', 'muted'), { refused: 'too many muted agents' });
  assert.ok(an.set('cap-' + (an.MAX_MUTED - 1), 'all').ok, 'at the cap, unmuting was refused');
  for (const n of an.read().muted.filter((x) => x.startsWith('cap-'))) an.set(n, 'all');
});

test('#11485 /api/status: a muted agent\'s row carries notify muted; another\'s carries none', async () => {
  const board = fleet.install([fleet.agent('mutee'), fleet.agent('loud')]);
  try {
    const mutee = board.agents.find((c) => c.name === 'mutee').sessionName;
    const loud = board.agents.find((c) => c.name === 'loud').sessionName;
    assert.equal((await putMute({ name: mutee, notify: 'muted' })).status, 200);
    const st = await (await fetch(base + '/api/status', { cache: 'no-store' })).json();
    const row = (n) => (st.agents || []).find((a) => a && a.sessionName === n);
    assert.ok(row(mutee) && row(loud), 'CONTROL: the fixture agents are not on the board: ' + JSON.stringify((st.agents || []).map((a) => a.sessionName)));
    assert.equal(row(mutee).notify, 'muted', 'the muted agent\'s row does not say so');
    assert.equal(row(loud).notify, undefined, 'an unmuted agent\'s row carries notify');
    await putMute({ name: mutee, notify: 'all' });
    const st2 = await (await fetch(base + '/api/status', { cache: 'no-store' })).json();
    assert.equal((st2.agents || []).find((a) => a && a.sessionName === mutee).notify, undefined, 'unmuted, the row still says muted');
  } finally { fleet.restore(); }
});
