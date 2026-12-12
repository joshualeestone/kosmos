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

const KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_HOME', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_CLAUDE_CONFIG'];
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

test('a named world as the Mac supervisor exports it (three roots, no marker) is the product, not a test board', () => {
  const worlds = require('./worlds');
  const applied = { KOSMOS_WORLD: 'work' };
  worlds.applyAgentWorldEnv(applied);
  assert.ok(applied.AGENT_WORKFORCE_DATA && applied.KOSMOS_PRE_WORLD_ROOTS, 'PRECONDITION: the world applied');
  // bin/agent-supervisor.sh exports exactly these three, and KOSMOS_WORLD rides from the plist.
  const exported = { KOSMOS_WORLD: 'work' };
  for (const k of ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS']) exported[k] = applied[k];
  const target = path.join(os.userInfo().homedir, '.claude.json');
  assert.equal(tbh.reachesRealHome(target, { env: exported }), false, 'a named-world launch lost its trust writes');
  assert.equal(tbh.reachesRealHome(target, { env: applied }), false, 'the board\'s own env (with the marker)');
  // CONTROL: the same world name with a data folder that is not that world's is still a test board.
  const tester = Object.assign({}, exported, { AGENT_WORKFORCE_DATA: path.join(os.tmpdir(), 'kosmos-10803-mine') });
  assert.equal(tbh.reachesRealHome(target, { env: tester }), true);
});

test('a test board whose own home, or temp folder, is the real home does not switch the rule off', () => {
  const home = tmp('kosmos-10803real-');
  const env = { AGENT_WORKFORCE_DATA: path.join(os.tmpdir(), 'kosmos-10803-data'), AGENT_WORKFORCE_HOME: home };
  assert.equal(tbh.reachesRealHome(path.join(home, '.claude.json'), { env, realHome: home, temp: '' }), true, 'own home = real home');
  env.AGENT_WORKFORCE_HOME = path.dirname(home);
  assert.equal(tbh.reachesRealHome(path.join(home, '.claude.json'), { env, realHome: home, temp: '' }), true, 'own home holds the real home');
  delete env.AGENT_WORKFORCE_HOME;
  assert.equal(tbh.reachesRealHome(path.join(home, '.claude.json'), { env, realHome: home, temp: home }), true, 'temp = real home');
  // CONTROL: an own home beside the real one still exempts its own files.
  const mine = tmp('kosmos-10803mine-');
  env.AGENT_WORKFORCE_HOME = mine;
  assert.equal(tbh.reachesRealHome(path.join(mine, '.claude.json'), { env, realHome: home, temp: '' }), false);
});

test('a link inside the board\'s own home to the real ~/.claude is the real one', (t) => {
  const home = tmp('kosmos-10803real-');
  const mine = tmp('kosmos-10803mine-');
  fs.mkdirSync(path.join(home, '.claude'));
  try { fs.symlinkSync(path.join(home, '.claude'), path.join(mine, '.claude-x'), 'junction'); }
  catch (e) { t.skip('this machine would not make the link: ' + (e && e.code)); return; }
  const env = { AGENT_WORKFORCE_DATA: path.join(os.tmpdir(), 'kosmos-10803-data'), AGENT_WORKFORCE_HOME: mine };
  assert.equal(tbh.reachesRealHome(path.join(mine, '.claude-x', 'settings.json'), { env, realHome: home, temp: '' }), true);
  assert.equal(tbh.reachesRealHome(path.join(mine, '.claude-y', 'settings.json'), { env, realHome: home, temp: '' }), false, 'CONTROL');
});

test('the Codex and agy refusals give their own how-to, not Claude\'s', () => {
  assert.match(tbh.refusal('the Codex settings', 'codex'), /add a Codex account/);
  assert.match(tbh.refusal('agy\'s settings', 'agy'), /sign agy in there once/);
  assert.doesNotMatch(tbh.refusal('agy\'s settings', 'agy'), /Claude/);
});

test('a home that cannot be read refuses outside the board\'s own folders, never inside them', () => {
  const mine = tmp('kosmos-10803mine-');
  const env = { AGENT_WORKFORCE_DATA: path.join(os.tmpdir(), 'kosmos-10803-data'), AGENT_WORKFORCE_HOME: mine };
  const ui = os.userInfo, hd = os.homedir;
  os.userInfo = () => { throw new Error('no user record'); };
  os.homedir = () => '';
  try {
    assert.equal(tbh.reachesRealHome(path.join(mine, '.claude.json'), { env }), false, 'its own home was refused');
    assert.equal(tbh.reachesRealHome(path.join(path.sep, 'Somewhere', '.claude.json'), { env }), true, 'fail closed elsewhere');
  } finally { os.userInfo = ui; os.homedir = hd; }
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
  const mine = tmp('kosmos-10803mine-');
  process.env.AGENT_WORKFORCE_HOME = mine;
  const acct2 = path.join(mine, '.claude-work1');
  const t2 = trust.trustFolder(folder, { configDir: acct2, createIfAbsent: true });
  assert.equal(t2.ok, true, JSON.stringify(t2));
  assert.ok(fs.existsSync(path.join(acct2, '.claude.json')));
});

test('removal from a test board still takes back a folder-trust line it wrote', () => {
  const home = tmp('kosmos-10803real-');
  tbh.setForTests({ realHome: home, temp: '' });
  const trust = require('./trust');
  const cfgFile = path.join(home, '.claude.json');
  process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = cfgFile;   // the file forgetFolder edits (CONFIG()), in the stand-in home
  const folder = tmp('kosmos-10803agent-');
  delete process.env.AGENT_WORKFORCE_DATA;   // written by the product, as the 4 Windows lines were
  const t = trust.trustFolder(folder, { createIfAbsent: true });
  assert.equal(t.ok, true, JSON.stringify(t));
  process.env.AGENT_WORKFORCE_DATA = path.join(os.tmpdir(), 'kosmos-10803-data');
  assert.equal(trust.trustFolder(tmp('kosmos-10803other-'), { createIfAbsent: true }).ok, false, 'CONTROL: a new line is refused');
  const before = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.equal(before.projects[t.key].hasTrustDialogAccepted, true, 'PRECONDITION: the line is there');
  const f = trust.forgetFolder(t.key, t.displaced, t.madeEntry === true, t.also);
  assert.equal(f && f.ok, true, JSON.stringify(f));
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.ok(!(cfg.projects && cfg.projects[t.key] && cfg.projects[t.key].hasTrustDialogAccepted === true), 'the line is still there: ' + JSON.stringify(f));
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

test('a Windows launch records the folder-trust line it newly wrote, replacing a record of the same line only', async () => {
  const trust = require('./trust');
  const data = tmp('kosmos-10803store-');
  process.env.AGENT_WORKFORCE_DATA = data;
  const store = require('./store');
  if (path.resolve(store.ROOT) !== path.resolve(data) && !path.resolve(store.ROOT).startsWith(path.resolve(data))) {
    // store.ROOT is read at load; this file's record must land in a temp store either way.
    assert.ok(path.resolve(store.ROOT).startsWith(path.resolve(os.tmpdir())), 'CONTROL: the store is a temp folder: ' + store.ROOT);
  }
  // CI's Linux runner sets CLAUDE_CONFIG_DIR / AGENT_WORKFORCE_HOME, under which CONFIG() and the default-account file
  // differ and recordLaunchWrite rightly records nothing (forgetReaches false). Pin the file both read, for this test.
  const hadCfg = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(data, 'claude.json');
  try {
  assert.equal(trust.forgetReaches(null), true, 'CONTROL: the default-account file is the one CONFIG() names');
  // win32launch.recordShortTrust calls exactly this after every launch's trust write.
  const launch = { _recordShortTrustForTests: (sp, t) => trust.recordLaunchWrite(sp.name, t, sp.configDir || null) };
  trust.dropRecord('zz10803');
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'zz10803') });
  assert.equal(trust.recordedWrite('zz10803').key, path.join(data, 'w', 'zz10803'));
  const first = trust.recordedWrite('zz10803').at;
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'other') });
  assert.equal(trust.recordedWrite('zz10803').key, path.join(data, 'w', 'zz10803'), 'a record of another key was replaced');
  await new Promise((r) => setTimeout(r, 5));
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'zz10803'), madeEntry: true });
  assert.ok(trust.recordedWrite('zz10803').at > first, 'a newly written same line did not replace the stale record');
  assert.equal(trust.recordedWrite('zz10803').madeEntry, true);
  trust.dropRecord('zz10803');
  launch._recordShortTrustForTests({ name: 'zz10803', configDir: path.join(data, 'acct') }, { ok: true, already: false, key: path.join(data, 'w', 'zz10803') });
  assert.equal(trust.recordedWrite('zz10803'), null, 'a line in an account\'s file, which removal never edits, was recorded');
  // A board under its own CLAUDE_CONFIG_DIR: the default-account write goes to ~/.claude.json, removal edits that folder's.
  const ccd = process.env.CLAUDE_CONFIG_DIR, awc = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  process.env.CLAUDE_CONFIG_DIR = path.join(data, 'board-ccd');
  try {
    launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: false, key: path.join(data, 'w', 'zz10803') });
    assert.equal(trust.recordedWrite('zz10803'), null, 'a line removal would look for in another file was recorded');
  } finally {
    if (ccd === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = ccd;
    if (awc !== undefined) process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = awc;
  }
  trust.dropRecord('zz10803');
  launch._recordShortTrustForTests({ name: 'zz10803' }, { ok: true, already: true, key: path.join(data, 'w', 'zz10803') });
  assert.equal(trust.recordedWrite('zz10803'), null, 'a line that was already there is not ours to take back');
  trust.dropRecord('zz10803');
  } finally {
    if (hadCfg === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG; else process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = hadCfg;
  }
});

test('every Windows launch hands its trust write to recordLaunchWrite (the wiring the record test above relies on)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'win32launch.js'), 'utf8');
  const body = src.slice(src.indexOf('function recordShortTrust('), src.indexOf('\n}\n', src.indexOf('function recordShortTrust(')));
  assert.match(body, /trust\.recordLaunchWrite\(s\.name, trusted, s\.configDir \|\| null\)/);
  const calls = src.split('recordShortTrust(s, trusted)').length - 1;
  assert.ok(calls >= 2, 'both launch paths call recordShortTrust after their trust write: ' + calls);
});

test('kosmos#10913: with temp inside the real home (Windows), a stand-in made in temp leaves temp exempt; the rest of the home stays refused', () => {
  const home = tmp('kosmos-10913home-');
  const temp = path.join(home, 'AppData', 'Local', 'Temp');
  fs.mkdirSync(temp, { recursive: true });
  const stand = fs.mkdtempSync(path.join(temp, 'standin-'));
  const env = { AGENT_WORKFORCE_DATA: path.join(temp, 'kosmos-10913-data') };
  const ui = os.userInfo, td = os.tmpdir;
  os.userInfo = () => ({ homedir: home });
  os.tmpdir = () => temp;
  try {
    tbh.setForTests({ realHome: stand, temp: '' });
    const fixture = path.join(fs.mkdtempSync(path.join(temp, 'fixture-')), '.claude.json');
    assert.equal(tbh.reachesRealHome(fixture, { env }), false, 'a fixture file in temp was refused because the stand-in lives in temp');
    assert.equal(tbh.reachesRealHome(path.join(home, '.claude.json'), { env }), true, 'CONTROL: the real home outside temp is refused');
    assert.equal(tbh.reachesRealHome(path.join(stand, '.claude.json'), { env }), true, 'CONTROL: the stand-in home itself is refused');
  } finally { os.userInfo = ui; os.tmpdir = td; tbh.setForTests(null); }
});

test('kosmos#10803: TMPDIR or the board\'s own home pointed into ~/.claude, ~/.codex or ~/.gemini opens nothing; another hidden folder is still the board\'s own', () => {
  const home = tmp('kosmos-10803dot-');
  const ui = os.userInfo, td = os.tmpdir;
  os.userInfo = () => ({ homedir: home });
  try {
    const data = path.join(tmp('kosmos-10803dotdata-'));
    for (const dir of ['.claude', '.claude-work', '.codex', '.gemini']) {
      const t = path.join(home, dir, 'tmp');
      fs.mkdirSync(t, { recursive: true });
      os.tmpdir = () => t;
      assert.equal(tbh.reachesRealHome(path.join(t, 'x.json'), { env: { AGENT_WORKFORCE_DATA: data } }), true, 'TMPDIR inside ' + dir + ' was exempt');
      os.tmpdir = td;   // review 1: only the board's home points into the setting folder in this arm
      assert.equal(tbh.reachesRealHome(path.join(home, dir, 'settings.json'), { env: { AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_HOME: path.join(home, dir) } }), true,
        'AGENT_WORKFORCE_HOME = ' + dir + ' made its settings the board\'s own');
    }
    // ~/.claude.json is a file in the home: a folder setting that names it exempts nothing (review 1).
    os.tmpdir = td;
    const cj = path.join(home, '.claude.json');
    assert.equal(tbh.reachesRealHome(cj, { env: { AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_HOME: cj } }), true, 'AGENT_WORKFORCE_HOME = ~/.claude.json exempted it');
    os.tmpdir = () => cj;
    assert.equal(tbh.reachesRealHome(cj, { env: { AGENT_WORKFORCE_DATA: data } }), true, 'TMPDIR = ~/.claude.json exempted it');
    // CONTROLS: a temp folder elsewhere in the home is still temp, and a board home in another hidden folder is its own.
    const t2 = path.join(home, 'AppData', 'Local', 'Temp');
    fs.mkdirSync(t2, { recursive: true });
    os.tmpdir = () => t2;
    assert.equal(tbh.reachesRealHome(path.join(t2, 'x.json'), { env: { AGENT_WORKFORCE_DATA: data } }), false, 'CONTROL: the ordinary temp folder');
    const mine = path.join(home, '.kosmos-test');
    assert.equal(tbh.reachesRealHome(path.join(mine, '.claude', 'settings.json'), { env: { AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_HOME: mine } }), false,
      'CONTROL: a board home in another hidden folder writes its own settings');
    // The same through a test's stand-in home.
    os.tmpdir = td;
    const stand = tmp('kosmos-10803dotstand-');
    assert.equal(tbh.reachesRealHome(path.join(stand, '.codex', 'x'), { env: { AGENT_WORKFORCE_DATA: data }, realHome: stand, temp: path.join(stand, '.codex') }), true,
      'a temp inside the stand-in\'s .codex was exempt');
  } finally { os.userInfo = ui; os.tmpdir = td; }
});
