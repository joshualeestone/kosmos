'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9933, the Windows half of #9897: a Grok agent's turn names the person's Claude Code plugins as off in its own
 * work folder's .grok\config.toml (engine/win32keyed.js turnEnv, called at each Windows supervisor start). The plugin
 * logic itself is the Mac's engine/grokplugins.js and has its own tests; this file pins the Windows wiring: which Claude
 * folders are read, where the list goes, and that nothing is written when it should not be. Every arm runs on any
 * platform: the account module and the key door are seams, the managed-settings list is empty, and every folder is in
 * this file's sandbox.
 *
 *   node --test engine/win32keyed.grokplugins-9933.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const keyed = require('./win32keyed');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-grokplugins-9933-')));
let n = 0;

function fakeAccounts(root) {
  return { defaultDir: () => path.join(root, 'default'), keyFile: (dir) => path.join(dir, '.key'), identityOf: () => null };
}
/* A fresh case: a person's home with a Claude folder that enables `plugins`, an account dir, and a work folder. */
function setup(plugins = ['discord@claude-plugins-official']) {
  const root = path.join(SANDBOX, 'case-' + (++n));
  const home = path.join(root, 'home');
  const acct = path.join(root, 'acct');
  const workdir = path.join(root, 'work');
  for (const d of [path.join(home, '.claude'), acct, workdir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'),
    JSON.stringify({ enabledPlugins: Object.fromEntries(plugins.map((p) => [p, true])) }));
  return { root, home, acct, workdir, config: path.join(workdir, '.grok', 'config.toml'), mod: fakeAccounts(root) };
}
const deps = (c, extra) => Object.assign({ grokAccounts: c.mod, doorDir: null, grokBridge: null, homeDir: c.home, managed: [] }, extra);

/* stderr, captured for one call. */
function quietly(fn) {
  const orig = process.stderr.write; const lines = [];
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  try { return { result: fn(), lines }; } finally { process.stderr.write = orig; }
}

test('a Grok turn with a work folder names the person\'s Claude plugins as off in <workdir>\\.grok\\config.toml', () => {
  const c = setup(['discord@claude-plugins-official', 'swift-lsp@claude-plugins-official']);
  const { result: env, lines } = quietly(() => keyed.turnEnv('grok', {}, c.acct, deps(c, { workdir: c.workdir })));
  assert.equal(env.GROK_HOME, c.acct, 'the rest of the turn env is unchanged');
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /\[plugins\]/);
  assert.match(text, /"discord"/);
  assert.match(text, /"swift-lsp"/);
  assert.deepEqual(lines, [], 'nothing said when all is well');
  /* The Grok home is the account's, never written to by this (a default-account home is the person's own ~/.grok). */
  assert.equal(fs.existsSync(path.join(c.acct, 'config.toml')), false);
});

test('the Claude folder the agent was given (CLAUDE_CONFIG_DIR, any spelling) is read too, and still removed from the env', () => {
  const c = setup(['discord@claude-plugins-official']);
  const given = path.join(c.root, 'claude-acct');
  fs.mkdirSync(given, { recursive: true });
  fs.writeFileSync(path.join(given, 'settings.json'), JSON.stringify({ enabledPlugins: { 'only-in-given@x': true } }));
  const env = keyed.turnEnv('grok', { claude_config_dir: given }, c.acct, deps(c, { workdir: c.workdir }));
  const text = fs.readFileSync(c.config, 'utf8');
  assert.match(text, /"only-in-given"/, 'a plugin named only in the given Claude folder is named as off');
  assert.match(text, /"discord"/, 'and the person\'s own ~\\.claude is still read');
  assert.equal(Object.keys(env).some((k) => k.toUpperCase() === 'CLAUDE_CONFIG_DIR'), false, 'CLAUDE_CONFIG_DIR is still dropped');
});

test('an existing config.toml keeps its own lines; a second start changes nothing', () => {
  const c = setup(['discord@claude-plugins-official']);
  fs.mkdirSync(path.dirname(c.config), { recursive: true });
  fs.writeFileSync(c.config, 'model = "grok-4.6"\r\n');
  keyed.turnEnv('grok', {}, c.acct, deps(c, { workdir: c.workdir }));
  const once = fs.readFileSync(c.config, 'utf8');
  assert.match(once, /^model = "grok-4\.6"\r\n/, 'the person\'s line is kept, with its \\r\\n');
  assert.match(once, /"discord"/);
  const st = fs.statSync(c.config).mtimeMs;
  keyed.turnEnv('grok', {}, c.acct, deps(c, { workdir: c.workdir }));
  assert.equal(fs.readFileSync(c.config, 'utf8'), once, 'idempotent');
  assert.equal(fs.statSync(c.config).mtimeMs, st, 'an unchanged list is not rewritten');
});

test('nothing is written without a work folder, or for a Gemini turn (the controls)', () => {
  const c = setup();
  keyed.turnEnv('grok', {}, c.acct, deps(c));
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'no work folder given: nothing written');
  keyed.turnEnv('gemini', {}, c.acct, Object.assign(deps(c, { workdir: c.workdir }), { geminiAccounts: c.mod, bridge: null }));
  assert.equal(fs.existsSync(path.join(c.workdir, '.grok')), false, 'a Gemini turn writes no Grok list');
});

test('a list that cannot be written costs the protection, never the turn: the reason goes to stderr in the Mac\'s words', () => {
  const c = setup();
  fs.writeFileSync(path.join(c.workdir, '.grok'), 'a file where the folder would go');
  const { result: env, lines } = quietly(() => keyed.turnEnv('grok', { XAI_API_KEY: 'K' }, c.acct, deps(c, { workdir: c.workdir })));
  assert.equal(env.GROK_HOME, c.acct, 'the turn env is still returned');
  assert.equal(lines.length, 1, lines.join(''));
  assert.match(lines[0], /^kosmos#9897: the Claude plugins were not named as off for Grok: /);
});

test('a Claude settings file that is there and cannot be read is said, and the list is still written from the rest', () => {
  const c = setup(['discord@claude-plugins-official']);
  fs.writeFileSync(path.join(c.home, '.claude', 'settings.local.json'), '{ not json');
  const { lines } = quietly(() => keyed.turnEnv('grok', {}, c.acct, deps(c, { workdir: c.workdir })));
  assert.match(fs.readFileSync(c.config, 'utf8'), /"discord"/);
  assert.equal(lines.length, 1, lines.join(''));
  assert.match(lines[0], /^kosmos#9897: a Claude settings file could not be read, so plugins named only there are NOT off for Grok: .*settings\.local\.json/);
});

test('the Windows supervisor passes the agent\'s work folder to the Grok turn env (source pin)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'win32codexsup.js'), 'utf8');
  assert.match(src, /win32keyed\.turnEnv\(runner, turnEnv, s\.configDir \|\| null, \{ workdir: s\.cwd \|\| null \}\)/);
});
