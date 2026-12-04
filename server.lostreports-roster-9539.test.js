'use strict';
require('./test-support/tmpscope');   // kosmos#5334: this file's temp folders, removed when it exits
/* kosmos#9539: the board's own snapshot carries lostReports onto the roster (2 or more lost reports in a day), and the
   card says so in plain words. Driven through the real producer (fleet.install, then status.snapshot) and the real
   safeRoster, as server.reportsmissing-roster-9422.test.js does; the sentence through the page's own stateReason.
     node --test server.lostreports-roster-9539.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lostreports-9539-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lostreports-9539-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lostreports-9539-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lostreports-9539-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lostreports-9539-launch-'));
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_GEMINI_HOME = path.join(process.env.HOME, '.gemini');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(process.env.HOME, '.claude');
fs.mkdirSync(process.env.AGENT_WORKFORCE_GEMINI_HOME, { recursive: true });
fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects'), { recursive: true });
process.on('exit', () => {
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

const { safeRoster } = require('./server');
const fleet = require('./test-support/fleet');
const selfreport = require('./engine/selfreport');
const observed = require('./engine/observed');


test('kosmos#9539: the roster carries lostReports once 2 lost reports landed in a day, and only then', (t) => {
  const b = fleet.install([fleet.agent('Ev', { state: 'working' }), fleet.agent('Fa', { state: 'working' })]);
  t.after(() => b.restore());
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  assert.equal(selfreport.record('Ev', { state: 'working', auto: true, missed: ago(2 * 3600e3) }).recorded, true);
  assert.equal(selfreport.record('Fa', { state: 'working', auto: true, missed: ago(2 * 3600e3) }).recorded, true);
  const last = ago(3600e3);
  assert.equal(selfreport.record('Ev', { state: 'working', auto: true, missed: last }).recorded, true);
  const by = Object.fromEntries((safeRoster() || []).filter((a) => a.name === 'Ev' || a.name === 'Fa').map((r) => [r.name, r]));
  assert.ok(by.Ev && by.Fa, 'both agents are on the roster');
  assert.deepEqual(by.Ev.lostReports, { count: 2, last: new Date(Date.parse(last)).toISOString() }, 'two lost in a day');
  assert.equal(by.Fa.lostReports, null, 'CONTROL: one lost report is a blip, nothing carried');
});

test('kosmos#9539: the card sentence, on idle or working only, and not with a bad record', () => {
  const page = require('./test-support/page');
  const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
  const stateReason = new Function('function diagShown() { return true; }\n' + page.lift(SCRIPT, 'rulesBehindLine') + '\n' + page.lift(SCRIPT, 'stateReason') + '\nreturn stateReason;')();   // kosmos#9853: the switch on
  const at = new Date(Date.now() - 60e3);
  const clock = (at.toDateString() === new Date().toDateString() ? '' : at.toLocaleDateString([], { weekday: 'short' }) + ' ')
    + at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });   // as the page says it, past midnight too
  const lostReports = { count: 3, last: at.toISOString() };
  const want = 'Some of its reports to Kosmos did not arrive (at least 3 in the last day, last at ' + clock + '), so this card may have been behind it.';
  for (const state of ['idle', 'working']) assert.equal(stateReason({ name: 'Ev', state, lostReports }), want, state);
  assert.notEqual(stateReason({ name: 'Ev', state: 'stopped', lostReports }), want, 'a stopped card says itself');
  assert.notEqual(stateReason({ name: 'Ev', state: 'idle', lostReports: { count: 1, last: at.toISOString() } }), want.replace('least 3 in', 'least 1 in'), 'one is never said');
  assert.doesNotMatch(String(stateReason({ name: 'Ev', state: 'idle', lostReports: { count: 2, last: 'nope' } })), /did not arrive/);
  assert.doesNotMatch(String(stateReason({ name: 'Ev', state: 'idle', lostReports: null })), /did not arrive/, 'CONTROL');
});

test('kosmos#9539: the sentence is the lowest: an ended wait on the same card says itself', () => {
  const page = require('./test-support/page');
  const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
  const stateReason = new Function('function diagShown() { return true; }\n' + page.lift(SCRIPT, 'rulesBehindLine') + '\n' + page.lift(SCRIPT, 'stateReason') + '\nreturn stateReason;')();   // kosmos#9853: the switch on
  const lostReports = { count: 2, last: new Date(Date.now() - 60e3).toISOString() };
  const waitCleared = { at: new Date(Date.now() - 120e3).toISOString(), by: 'person', state: 'needs_you' };
  const cleared = String(stateReason({ name: 'Ev', state: 'idle', waitCleared }));
  assert.match(cleared, /Its question for you/, 'CONTROL: the ended-wait sentence alone');
  assert.equal(stateReason({ name: 'Ev', state: 'idle', waitCleared, lostReports }), cleared, 'the ended wait wins');
  assert.match(String(stateReason({ name: 'Ev', state: 'idle', lostReports })), /did not arrive/, 'CONTROL: alone it shows');
  // On an idle card it gives way to the rules-far-behind note, which pillSay says when stateReason says nothing.
  assert.equal(stateReason({ name: 'Ev', state: 'idle', lostReports, rulesBehind: 3 }), '', 'the rules note goes first');
  assert.match(String(stateReason({ name: 'Ev', state: 'working', lostReports, rulesBehind: 3 })), /did not arrive/, 'CONTROL: not on a working card');
});

test('kosmos#9853: with Show diagnostic messages off, the card has no lost-reports sentence', () => {
  const page = require('./test-support/page');
  const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
  const make = (on) => new Function('function diagShown() { return ' + on + '; }\n' + page.lift(SCRIPT, 'rulesBehindLine') + '\n' + page.lift(SCRIPT, 'stateReason') + '\nreturn stateReason;')();
  const lostReports = { count: 3, last: new Date(Date.now() - 60e3).toISOString() };
  assert.match(String(make(true)({ name: 'Ev', state: 'idle', lostReports })), /did not arrive/, 'CONTROL: on, it shows');
  for (const state of ['idle', 'working']) assert.doesNotMatch(String(make(false)({ name: 'Ev', state, lostReports })), /did not arrive/, state);
  // A page test that lifts stateReason alone (no switch in scope) reads as off: the line never shows by accident.
  const bare = new Function(page.lift(SCRIPT, 'rulesBehindLine') + '\n' + page.lift(SCRIPT, 'stateReason') + '\nreturn stateReason;')();
  assert.doesNotMatch(String(bare({ name: 'Ev', state: 'idle', lostReports })), /did not arrive/, 'no switch in scope is off');
});
