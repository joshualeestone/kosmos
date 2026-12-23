'use strict';
process.env.TZ = 'Etc/GMT+6';   // before anything reads a date: a fixed UTC-6, so no region's laws decide an arm
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11751 (feedback, Windows 0.8.72): a room listing showed a Kosmos notice about an hour later than the
 * computer's clock. The text view (`kosmos room`) shows times in the zone saved in Settings, which can differ from this
 * computer's, and the lines never said so. With a saved zone at another offset, one line above the rows now names the
 * zone and how far it is from this computer's clock; with no saved zone, or one at this computer's offset, nothing.
 *
 * The board process runs at a fixed UTC-6 here (Etc/GMT+6, set before anything reads a date), and the room-view arms
 * save fixed zones too, so no arm depends on the machine's zone or on a region's daylight-saving laws.
 * Unit arms that name a region read it at a fixed instant.
 *
 *   node --test server.room-zone-11751.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-room-zone-'));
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
const { start, server } = require('./server');
const projects = require('./engine/projects');
const messages = require('./engine/messages');
const store = require('./engine/store');
const roompins = require('./engine/roompins');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

async function roomText(id) {
  const res = await fetch(base + '/api/project/' + encodeURIComponent(id) + '/room?as=text');
  return { code: res.status, text: await res.text() };
}
const NOTE = /\[kosmos\] Times in this view are in /;
// A December instant: no daylight saving in the American zones, so New York is exactly one hour ahead of UTC-6.
const DEC = Date.parse('2026-12-22T18:00:00Z');

test('CONTROL: the board process is at a fixed UTC-6, as this file sets', () => {
  assert.equal(new Date(DEC).getTimezoneOffset(), 360);
  assert.equal(new Date(Date.parse('2026-07-01T15:00:00Z')).getTimezoneOffset(), 360, 'no daylight saving in summer either');
});

test('#11751 roomZoneLine: names the saved zone and how far it is from this computer, or says nothing', () => {
  assert.equal(messages.roomZoneLine('America/New_York', DEC),
    '[kosmos] Times in this view are in America/New_York, the time zone saved in Settings, 1 hour ahead of this computer\'s clock now.');
  assert.equal(messages.roomZoneLine('America/Denver', DEC),
    '[kosmos] Times in this view are in America/Denver, the time zone saved in Settings, 1 hour behind this computer\'s clock now.');
  assert.equal(messages.roomZoneLine('Asia/Kolkata', DEC),
    '[kosmos] Times in this view are in Asia/Kolkata, the time zone saved in Settings, 11 hours 30 minutes ahead of this computer\'s clock now.');
  assert.equal(messages.roomZoneLine('America/Chicago', DEC), '', 'this computer\'s own zone');
  // A fixed zone: America/Winnipeg read an hour ahead of UTC-6 in December on the Linux CI runner, cause not found.
  assert.equal(messages.roomZoneLine('Etc/GMT+6', DEC), '', 'another name at the same offset now');
  assert.equal(messages.roomZoneLine(null, DEC), '', 'no saved zone');
  assert.equal(messages.roomZoneLine('Not/AZone', DEC), '', 'an unknown zone falls back to this computer\'s, as roomClock does');
});

test('#11751 roomZoneLine: daylight saving is read at the instant asked about', () => {
  // This computer is a fixed UTC-6 (a Windows computer with daylight saving off, kosmos#11751): a saved New York reads
  // 2 hours ahead in July, on daylight time, and 1 in December.
  assert.match(messages.roomZoneLine('America/New_York', Date.parse('2026-07-01T15:00:00Z')), /, 2 hours ahead of /);
  assert.match(messages.roomZoneLine('America/New_York', DEC), /, 1 hour ahead of /);
  // And a saved Chicago, on daylight time in July, reads 1 hour ahead of a clock kept on standard time; none in December.
  assert.match(messages.roomZoneLine('America/Chicago', Date.parse('2026-07-01T15:00:00Z')), /America\/Chicago, [^,]*, 1 hour ahead of /);
  assert.equal(messages.roomZoneLine('America/Chicago', DEC), '');
});

test('#11751 the room view: a notice under a saved zone an hour east has the line above it; none without one', async () => {
  const p = projects.create({ name: 'Zone Room' });
  assert.ok(messages.roomNote(p.id, 'clocktest (automated notice): one'), 'CONTROL: the notice was written');

  store.writeSettings({ timezone: null });
  let r = await roomText(p.id);
  assert.equal(r.code, 200, r.text);
  assert.match(r.text, /\[kosmos\] clocktest \(automated notice\): one/, 'CONTROL: the notice is in the view: ' + r.text);
  assert.doesNotMatch(r.text, NOTE, 'no saved zone: the times are this computer\'s, nothing to say');

  store.writeSettings({ timezone: 'Etc/GMT+6' });
  r = await roomText(p.id);
  assert.doesNotMatch(r.text, NOTE, 'a saved zone at this computer\'s offset: nothing to say');

  store.writeSettings({ timezone: 'Etc/GMT+5' });   // a fixed UTC-5
  r = await roomText(p.id);
  const lines = r.text.split('\n');
  const at = lines.findIndex((l) => NOTE.test(l));
  const row = lines.findIndex((l) => l.includes('clocktest (automated notice): one'));
  assert.ok(at >= 0, 'the line is missing under a saved zone an hour east: ' + r.text);
  assert.ok(at < row, 'the line is above the rows: ' + r.text);
  assert.match(lines[at], /Etc\/GMT\+5, the time zone saved in Settings, 1 hour ahead of this computer's clock now\.$/);
});

test('#11751 the room view: an empty room under a saved zone at another offset adds no line', async () => {
  store.writeSettings({ timezone: 'Etc/GMT+5' });   // a fixed UTC-5
  const p = projects.create({ name: 'Zone Room Empty' });
  const r = await roomText(p.id);
  assert.match(r.text, /Nothing has been said in this room yet\./, 'CONTROL: the room is empty');
  assert.doesNotMatch(r.text, NOTE);
});

test('#11751 the room view: a room with only a pin still says which zone, above the pinned block', async () => {
  store.writeSettings({ timezone: 'Etc/GMT+5' });   // a fixed UTC-5
  const p = projects.create({ name: 'Zone Room Pinned' });
  assert.equal(roompins.setPin(p.id, { id: 'm1175101', by: 'the person' }).ok, true, 'CONTROL: the pin was set');
  const r = await roomText(p.id);
  const lines = r.text.split('\n');
  const pinned = lines.indexOf('Pinned in this room:');
  assert.ok(pinned >= 0, 'CONTROL: the pinned block is in the view: ' + r.text);
  const at = lines.findIndex((l) => NOTE.test(l));
  assert.ok(at >= 0 && at < pinned, 'the line is above the pinned block: ' + r.text);
});
