'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9933, the Windows half of #9897: before every Grok turn, engine/win32keyed.js runKeyedTurn names the person's
 * Claude Code plugins as off in the agent's own work folder's .grok\config.toml. The plugin logic is the Mac's
 * engine/grokplugins.js, with its own tests; this file pins the Windows wiring: which Claude folder is read, where the
 * list goes, that it is written before EVERY turn, and that nothing is written when it should not be. Every arm runs on
 * any platform: the spawn is a seam (no real grok), the home and the managed-settings list are seams, and every folder
 * is in this file's sandbox.
 *
 *   node --test engine/win32keyed.grokplugins-9933.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const keyed = require('./win32keyed');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-grokplugins-9933-')));
let n = 0;
test.after(() => keyed.setSpawn(null));

/* A child that prints one good Grok result line and exits 0. */
function fakeChild(sessionId) {
  const c = new EventEmitter();
  c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { end() {}, write() {}, on() {} };
  c.kill = () => {}; c.pid = 4242;
  setImmediate(() => {
    c.stdout.emit('data', Buffer.from('{"type":"result","is_error":false,"result":"ok","session_id":"' + sessionId + '"}\n'));
    c.emit('exit', 0); c.emit('close', 0);
  });
  return c;
}
/* A fresh case: a person's home whose ~\.claude enables `plugins`, and a work folder. */
function setup(plugins = ['discord@claude-plugins-official']) {
  const root = path.join(SANDBOX, 'case-' + (++n));
  const home = path.join(root, 'home');
  const workdir = path.join(root, 'work');
  for (const d of [path.join(home, '.claude'), workdir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'),
    JSON.stringify({ enabledPlugins: Object.fromEntries(plugins.map((p) => [p, true])) }));
  return { root, home, workdir, config: path.join(workdir, '.grok', 'config.toml') };
}
/* One turn, its stderr captured. The config file's text at the moment grok was spawned is recorded too. */
async function turn(c, extra = {}) {
  const atSpawn = [];
  keyed.setSpawn((file, args) => {
    atSpawn.push(fs.existsSync(c.config) ? fs.readFileSync(c.config, 'utf8') : null);
    return fakeChild(args[args.length - 1]);
  });
  const orig = process.stderr.write; const lines = [];
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  let r;
  try {
    r = await keyed.runKeyedTurn(Object.assign({ runner: 'grok', bin: 'grok', message: 'hi', cwd: c.workdir, env: {},
      newSessionId: 's-' + n, platform: 'linux', homeDir: c.home, managed: [] }, extra));
  } finally { process.stderr.write = orig; keyed.setSpawn(null); }
  return { r, lines, atSpawn };
}

test('a Grok turn names the person\'s Claude plugins as off in <workdir>\\.grok\\config.toml BEFORE grok starts', async () => {
  const c = setup(['discord@claude-plugins-official', 'swift-lsp@claude-plugins-official']);
  const { r, lines, atSpawn } = await turn(c);
  assert.equal(r.ok, true, 'the turn itself is unchanged');
  assert.equal(atSpawn.length, 1);
  assert.match(atSpawn[0] || '', /\[plugins\]/, 'the list was there when grok was spawned');
  assert.match(atSpawn[0], /"discord"/);
  assert.match(atSpawn[0], /"swift-lsp"/);
  assert.deepEqual(lines.filter((l) => l.startsWith('kosmos#9897')), [], 'nothing said when all is well');
});

test('the list is refreshed before EVERY turn: a plugin enabled between two turns is named at the next', async () => {
  const c = setup(['discord@claude-plugins-official']);
  await turn(c);
  assert.doesNotMatch(fs.readFileSync(c.config, 'utf8'), /"later-plugin"/);
  fs.writeFileSync(path.join(c.home, '.claude', 'settings.json'),
    JSON.stringify({ enabledPlugins: { 'discord@claude-plugins-official': true, 'later-plugin@x': true } }));
  const { atSpawn } = await turn(c);
  assert.match(atSpawn[0] || '', /"later-plugin"/, 'enabled after the first turn, named before the second');
});

test('only the person\'s ~\\.claude is read: a CLAUDE_CONFIG_DIR in the turn env (for a named Grok account, the Grok home) is not', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const grokHome = path.join(c.root, 'grok-acct');
  fs.mkdirSync(grokHome, { recursive: true });
  fs.writeFileSync(path.join(grokHome, 'settings.json'), JSON.stringify({ enabledPlugins: { 'grok-own@x': true } }));
  await turn(c, { env: { CLAUDE_CONFIG_DIR: grokHome, GROK_HOME: grokHome } });
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /"discord"/);
  assert.doesNotMatch(text, /"grok-own"/, 'the Grok home is not read as a Claude folder');
  assert.equal(fs.existsSync(path.join(grokHome, 'config.toml')), false, 'and nothing is written there');
});

test('an existing config.toml keeps its own lines and \\r\\n; an unchanged list is not rewritten', async () => {
  const c = setup(['discord@claude-plugins-official']);
  fs.mkdirSync(path.dirname(c.config), { recursive: true });
  fs.writeFileSync(c.config, 'model = "grok-4.6"\r\n');
  await turn(c);
  const once = fs.readFileSync(c.config, 'utf8');
  assert.match(once, /^model = "grok-4\.6"\r\n/);
  assert.match(once, /"discord"/);
  const st = fs.statSync(c.config).mtimeMs;
  await turn(c);
  assert.equal(fs.readFileSync(c.config, 'utf8'), once);
  assert.equal(fs.statSync(c.config).mtimeMs, st, 'idempotent: not rewritten');
});

test('the controls: nothing is written for a Gemini turn or with the seam off; no work folder is SAID, not silent', async () => {
  const c = setup();
  await turn(c, { runner: 'gemini', includeDirs: [] });
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'a Gemini turn writes no Grok list');
  const off = await turn(c, { grokPlugins: false });
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'grokPlugins: false skips it');
  assert.deepEqual(off.lines.filter((l) => l.startsWith('kosmos#9897')), [], 'and says nothing');
  const none = await turn(c, { cwd: undefined });
  assert.equal(none.r.ok, true);
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'no work folder: nothing written');
  assert.ok(none.lines.includes('kosmos#9897: the Claude plugins were not named as off for Grok: no work folder given\n'), none.lines.join(''));
});

test('a list that cannot be written costs the protection, never the turn; said once, and said AGAIN after a recovery', async () => {
  const c = setup();
  const blocker = path.join(c.workdir, '.grok');
  fs.writeFileSync(blocker, 'a file where the folder would go');
  const NOT = 'kosmos#9897: the Claude plugins were not named as off for Grok: ';
  const first = await turn(c);
  assert.equal(first.r.ok, true, 'the turn still ran');
  assert.equal(first.lines.filter((l) => l.startsWith(NOT)).length, 1, first.lines.join(''));
  const second = await turn(c);
  assert.equal(second.lines.filter((l) => l.startsWith(NOT)).length, 0, 'the same line is not said at every turn');
  fs.rmSync(blocker);
  const healed = await turn(c);
  assert.equal(healed.lines.filter((l) => l.startsWith(NOT)).length, 0);
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/, 'written once the way is clear');
  fs.rmSync(path.join(c.workdir, '.grok'), { recursive: true });
  fs.writeFileSync(blocker, 'blocked again');
  const again = await turn(c);
  assert.equal(again.lines.filter((l) => l.startsWith(NOT)).length, 1, 'a failure after a recovery is said again: ' + again.lines.join(''));
});

test('a work folder that does not answer (a dead network drive) does not stall the turn or block the event loop', async () => {
  const c = setup();
  const realStat = fs.stat;
  let ticks = 0;
  const ticker = setInterval(() => { ticks++; }, 5);
  fs.stat = function (p, cb) { if (String(p) === c.workdir) return; return realStat.apply(fs, arguments); };   // never answers
  let res;
  try { res = await turn(c, { workdirAnswerMs: 80 }); } finally { fs.stat = realStat; clearInterval(ticker); }
  assert.equal(res.r.ok, true, 'the turn went ahead');
  assert.ok(ticks >= 5, 'timers kept running while the folder was being asked (' + ticks + ' ticks)');
  assert.equal(fs.existsSync(c.config), false, 'nothing was read or written on a folder that did not answer');
  assert.ok(res.lines.includes('kosmos#9897: the Claude plugins were not named as off for Grok: the work folder did not answer in time\n'), res.lines.join(''));
});

test('a missing work folder, and an unreadable Claude settings file, are each said in the Mac\'s words', async () => {
  const c = setup(['discord@claude-plugins-official']);
  const gone = await turn(c, { cwd: path.join(c.root, 'not-there') });
  assert.equal(gone.r.ok, true);
  assert.ok(gone.lines.some((l) => l === 'kosmos#9897: the Claude plugins were not named as off for Grok: the work folder is not there\n'), gone.lines.join(''));
  fs.writeFileSync(path.join(c.home, '.claude', 'settings.local.json'), '{ not json');
  const torn = await turn(c);
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/, 'the list is still written from the rest');
  assert.ok(torn.lines.some((l) => /^kosmos#9897: a Claude settings file could not be read, so plugins named only there are NOT off for Grok: .*settings\.local\.json/.test(l)), torn.lines.join(''));
});
