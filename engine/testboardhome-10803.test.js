'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10803 slice 2: a test board (its own data folder) writes no Claude, Codex or agy config into this computer's
 * own home; creating such an agent there is refused with the way a tester runs one; and a Windows launch records the
 * folder-trust line it newly wrote, so removing the agent takes it back. The "real home" is a temp folder set through
 * testboardhome.setForTests, so nothing here can reach this machine's own home.
 *
 *   node --test engine/testboardhome-10803.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tbh = require('./testboardhome');

const KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_HOME', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS'];
let saved;
test.beforeEach(() => { saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]])); });
test.afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  tbh.setForTests(null);
});
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('the rule: refused only for a test board writing inside the real home, outside temp and its own folders', () => {
  const home = '/Users/jo', temp = '/Users/jo/Library/Caches/T';
  const test = { AGENT_WORKFORCE_DATA: '/Users/jo/work/t1/data', AGENT_WORKFORCE_HOME: '/Users/jo/work/t1/home' };
  const r = (target, env) => tbh.reachesRealHome(target, { env, realHome: home, temp });
  assert.equal(r('/Users/jo/.claude.json', test), true, 'the real ~/.claude.json');
  assert.equal(r('/Users/jo/.claude/settings.json', test), true);
  assert.equal(r('/Users/jo/.codex/config.toml', test), true);
  assert.equal(r('/Users/jo/.claude-work1/.claude.json', test), true, 'another account kept in the real home');
  assert.equal(r('/Users/jo/work/t1/home/.claude-work1/.claude.json', test), false, 'an account in the board\'s own home');
  assert.equal(r('/Users/jo/work/t1/data/x.json', test), false, 'its own data folder');
  assert.equal(r('/Users/jo/Library/Caches/T/fixture/.claude.json', test), false, 'a fixture home in temp');
  assert.equal(r('/Volumes/other/.claude.json', test), false, 'outside the real home');
  assert.equal(r('/Users/JO/.CLAUDE.json', test), true, 'case-blind');
  assert.equal(r('/Users/jo/.claude.json', {}), false, 'the product (no data folder of its own)');
  assert.equal(tbh.reachesRealHome('/Users/jo/.claude.json', { env: test, realHome: null, temp }), true, 'an unreadable home fails closed');
});

test('this computer\'s own home stays protected while a test names a stand-in home (a pure check, nothing is written)', () => {
  const own = os.userInfo().homedir;
  const env = { AGENT_WORKFORCE_DATA: path.join(os.tmpdir(), 'kosmos-10803-data') };
  assert.equal(tbh.reachesRealHome(path.join(own, '.gemini', 'antigravity-cli', 'settings.json'), { env, realHome: path.join(os.tmpdir(), 'standin'), temp: '' }), true);
  tbh.setForTests({ realHome: path.join(os.tmpdir(), 'standin'), temp: '' });
  assert.equal(tbh.reachesRealHome(path.join(own, '.claude.json'), { env }), true);
  assert.equal(tbh.reachesRealHome(path.join(own, '.claude.json'), { env: {} }), false, 'CONTROL: the product');
});

test('the refusal says how a tester still runs a Claude agent, and never to copy the sign-in', () => {
  const s = tbh.refusal('this computer\'s own Claude settings');
  assert.match(s, /test board/);
  assert.match(s, /AGENT_WORKFORCE_HOME/);
  assert.match(s, /add a Claude account in that board's Settings, sign in there once/);
  assert.match(s, /Never copy this computer's own sign-in/);
});

test('trust.js writes nothing into the real home from a test board (folder trust, bypass, onboarding)', () => {
  const home = tmp('kosmos-10803real-');
  tbh.setForTests({ realHome: home, temp: '' });
  process.env.AGENT_WORKFORCE_DATA = path.join(home, 'work', 'data');
  const trust = require('./trust');
  const acct = path.join(home, '.claude-work1');
  const folder = path.join(home, 'work', 'data', 'agentdir');
  fs.mkdirSync(folder, { recursive: true });
  const t = trust.trustFolder(folder, { configDir: acct, createIfAbsent: true });
  assert.equal(t.ok, false, JSON.stringify(t));
  const b = trust.preacceptBypass(acct, false);
  assert.equal(b && b.ok, false, JSON.stringify(b));
  assert.ok(!fs.existsSync(path.join(acct, '.claude.json')), 'folder trust was written into the real home');
  assert.ok(!fs.existsSync(path.join(acct, 'settings.json')), 'bypass was written into the real home');
  // CONTROL: the same writes into the board's own home go through.
  process.env.AGENT_WORKFORCE_HOME = home;
  const t2 = trust.trustFolder(folder, { configDir: acct, createIfAbsent: true });
  assert.equal(t2.ok, true, JSON.stringify(t2));
  assert.ok(fs.existsSync(path.join(acct, '.claude.json')));
});

test('Codex and agy trust write nothing into the real home from a test board', () => {
  const home = tmp('kosmos-10803real-');
  tbh.setForTests({ realHome: home, temp: '' });
  process.env.AGENT_WORKFORCE_DATA = path.join(home, 'work', 'data');
  const folder = path.join(home, 'work', 'data', 'agentdir');
  fs.mkdirSync(folder, { recursive: true });
  const codexHome = path.join(home, '.codex-acct');
  assert.throws(() => require('./create').trustCodexFolder(folder, codexHome, false), /test board/);
  assert.ok(!fs.existsSync(path.join(codexHome, 'config.toml')), 'codex config written');
  const agy = require('./agytrust');
  const r = agy.trustAgyFolder(folder, { home });
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.because, /test board/);
  assert.ok(!fs.existsSync(agy.settingsPath(home)), 'agy settings written');
});

test('a Windows launch records the folder-trust line it newly wrote, and keeps an earlier record', () => {
  const trust = require('./trust');
  const data = tmp('kosmos-10803store-');
  process.env.AGENT_WORKFORCE_DATA = data;
  const store = require('./store');
  if (path.resolve(store.ROOT) !== path.resolve(data) && !path.resolve(store.ROOT).startsWith(path.resolve(data))) {
    // store.ROOT is read at load; this file's record must land in a temp store either way.
    assert.ok(path.resolve(store.ROOT).startsWith(path.resolve(os.tmpdir())), 'CONTROL: the store is a temp folder: ' + store.ROOT);
  }
  const launch = require('./win32launch');
  assert.equal(typeof launch._recordShortTrustForTests, 'function', 'the launch exposes its record step for this test');
  trust.dropRecord('zz10803');
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'zz10803') });
  assert.equal(trust.recordedWrite('zz10803').key, path.join(data, 'w', 'zz10803'));
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'other') });
  assert.equal(trust.recordedWrite('zz10803').key, path.join(data, 'w', 'zz10803'), 'an earlier record was replaced');
  trust.dropRecord('zz10803');
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: true, key: path.join(data, 'w', 'zz10803') });
  assert.equal(trust.recordedWrite('zz10803'), null, 'a line that was already there is not ours to take back');
  trust.dropRecord('zz10803');
});
