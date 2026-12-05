'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9951: the room PAGE marks a room whose agents have stopped waking each other (engine/roomloop.js), as it marks a
 * held one (#5800). GET /api/project/:id/room (JSON) carries wakePaused { since, until, cap } only while the pause lasts,
 * reading it never starts a pause, and the page's strip (pjWakeNotice) says until when and how to end it.
 *
 *   node --test server.room-wake-mark-9951.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-room-wake-'));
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
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const roomloop = require('./engine/roomloop');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

async function roomJson(id, query = '') {
  const res = await fetch(base + '/api/project/' + encodeURIComponent(id) + '/room' + query);
  return { code: res.status, body: await res.json() };
}

test('kosmos#9951: the room JSON carries wakePaused only while the pause lasts, in both page shapes', async () => {
  const p = projects.create({ name: 'Wake Mark' });
  roomloop.resetForTests();
  roomloop.setCapForTests(2);
  try {
    for (const q of ['', '?n=50']) {
      const open = await roomJson(p.id, q);
      assert.equal(open.code, 200, JSON.stringify(open.body));
      assert.equal(open.body.wakePaused, undefined, 'CONTROL: an open room said it was paused (' + q + ')');
    }
    const now = Date.now();
    roomloop.noteWake(p.id, now - 2000); roomloop.noteWake(p.id, now - 1000);
    // At the cap with no pause begun: reading the room must not begin one (pauseState reads only).
    assert.equal((await roomJson(p.id)).body.wakePaused, undefined, 'a room at its cap with no pause yet read as paused');
    assert.equal(roomloop.pauseState(p.id), null, 'reading the room started a pause');
    assert.equal(roomloop.paused(p.id, now), true);
    for (const q of ['', '?n=50']) {
      const during = await roomJson(p.id, q);
      assert.equal(during.code, 200);
      const w = during.body.wakePaused;
      assert.ok(w && typeof w === 'object', 'a paused room did not say so (' + q + '): ' + JSON.stringify(during.body));
      assert.equal(Date.parse(w.until) - Date.parse(w.since), roomloop.LOOP_WINDOW_MS);
      assert.ok(Math.abs(Date.parse(w.since) - now) < 1000, 'since is not when the pause began');
      assert.equal(w.cap, 2);
    }
    const q2 = projects.create({ name: 'Wake Mark Other' });
    assert.equal((await roomJson(q2.id)).body.wakePaused, undefined, 'another room was marked by this one');
    roomloop.clear(p.id);
    assert.equal((await roomJson(p.id)).body.wakePaused, undefined, 'the mark outlived a person\'s post');
  } finally {
    roomloop.resetForTests();
  }
});

test('kosmos#9951: Reopen over HTTP ends the pause the room JSON reports, under the same room id', async () => {
  const p = projects.create({ name: 'Wake Mark Reopen' });
  roomloop.resetForTests();
  roomloop.setCapForTests(1);
  try {
    roomloop.noteWake(p.id);
    assert.equal(roomloop.paused(p.id), true);
    assert.ok((await roomJson(p.id)).body.wakePaused, 'CONTROL: the pause was not reported before Reopen');
    const r = await fetch(base + '/api/project/' + encodeURIComponent(p.id) + '/room/reopen', { method: 'POST' });
    const out = await r.json();
    assert.equal(r.status, 200, JSON.stringify(out));
    assert.equal(out.ok, true);
    assert.equal((await roomJson(p.id)).body.wakePaused, undefined, 'Reopen succeeded but the room still reports the pause');
    assert.equal(roomloop.pauseState(p.id), null);
  } finally {
    roomloop.resetForTests();
  }
});

test('kosmos#9951: pauseState reads a pause past its hour as none, and never moves one', () => {
  roomloop.resetForTests();
  roomloop.setCapForTests(1);
  try {
    const t0 = Date.now();
    roomloop.noteWake('pp', t0);
    assert.equal(roomloop.paused('pp', t0), true);
    const s = roomloop.pauseState('pp', t0 + 1000);
    assert.equal(Date.parse(s.until), t0 + roomloop.LOOP_WINDOW_MS);
    assert.equal(roomloop.pauseState('pp', t0 + roomloop.LOOP_WINDOW_MS), null, 'a pause read as live at its end');
    // The read above did not clear it: paused() still decides the end itself, and freesAt still names the same time.
    assert.equal(roomloop.freesAt('pp', t0 + 5), t0 + roomloop.LOOP_WINDOW_MS);
    assert.equal(roomloop.pauseState('nobody'), null);
  } finally {
    roomloop.resetForTests();
  }
});

/* The page's strip, lifted from web/index.html as it ships. */
function pageFn(name) {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = html.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is not in the page');
  const end = html.indexOf('\n}\n', at);
  const ctx = { esc: (v) => String(v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') };
  vm.createContext(ctx);
  vm.runInContext(html.slice(at, end + 2) + '\nthis.f = ' + name + ';', ctx);
  return ctx.f;
}

test('kosmos#9951: the page strip says until when, why, and offers Reopen; nothing when not paused', () => {
  const wake = pageFn('pjWakeNotice');
  const until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const html = wake({ since: new Date().toISOString(), until, cap: 40 }, 'proj-1');
  assert.match(html, /not waking one another until about /);
  assert.ok(html.includes(new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), 'the time is missing: ' + html);
  assert.match(html, /woke each other 40 times within an hour/);
  assert.match(html, /data-reopen-room="proj-1"/);
  assert.match(html, /Post something yourself or reopen the room/);
  assert.doesNotMatch(html, /\u2014/, 'no em dash in the words');
  assert.equal(wake(null, 'proj-1'), '', 'CONTROL: no pause, no strip');
  assert.equal(wake({ until: 'nonsense' }, 'proj-1'), '', 'an unreadable time draws nothing rather than a wrong one');
  assert.equal(wake({ until }, ''), '');
  // The valve's hold, when both are on, is drawn instead (paintRoom: pjHeldNotice || pjWakeNotice).
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.ok(page.includes('pjHeldNotice(PJ_ROOM_HELD, PJ_CURRENT) || pjWakeNotice(PJ_ROOM_WAKE, PJ_CURRENT)'));
  // A pause that runs out adds no row, so the repaint stamp must carry it or a scrolled-back reader keeps a stale strip.
  assert.ok(page.includes("JSON.stringify(body.wakePaused || null)"), 'the room repaint stamp does not carry wakePaused');
});
