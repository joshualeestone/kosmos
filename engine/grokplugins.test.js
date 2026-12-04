'use strict';

/* kosmos#9897: engine/grokplugins.js names the person's Claude Code plugins as off for a Grok agent, in the agent's own
   work folder. These are the parts with no launcher in them; supervisor.grokplugins-9897.test.js runs the launcher. */

require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const grokplugins = require('./grokplugins');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'grokplugins-9897-'));
let n = 0;
function claudeHome({ enabled = null, local = null, installed = null } = {}) {
  const dir = path.join(SANDBOX, `claude-${++n}`);
  fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
  if (enabled) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ enabledPlugins: enabled }));
  if (local) fs.writeFileSync(path.join(dir, 'settings.local.json'), JSON.stringify({ enabledPlugins: local }));
  if (installed) fs.writeFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: installed }));
  return dir;
}

test('the names come from settings, local settings and the installed record, bare, sorted, each once', () => {
  const home = claudeHome({
    enabled: { 'discord@claude-plugins-official': true, 'swift-lsp@claude-plugins-official': false },
    local: { 'notes@mine': true },
    installed: { 'discord@claude-plugins-official': [{}], 'rust-analyzer-lsp@claude-plugins-official': [{}] },
  });
  assert.deepEqual(grokplugins.claudePluginNames([home], null), ['discord', 'notes', 'rust-analyzer-lsp', 'swift-lsp']);
});

test('a plugin switched off for Claude is named too (it can be switched on between two launches)', () => {
  const home = claudeHome({ enabled: { 'later@m': false } });
  assert.deepEqual(grokplugins.claudePluginNames([home], null), ['later']);
});

test('the work folder\'s own Claude settings count, and so does a second Claude home', () => {
  const a = claudeHome({ enabled: { 'one@m': true } });
  const b = claudeHome({ enabled: { 'two@m': true } });
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(path.join(work, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(work, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'three@m': true } }));
  assert.deepEqual(grokplugins.claudePluginNames([a, b, ''], work), ['one', 'three', 'two']);
});

test('no Claude home, a broken settings file or a list where a map belongs gives no names and does not throw', () => {
  const home = claudeHome();
  fs.writeFileSync(path.join(home, 'settings.json'), '{ not json');
  fs.writeFileSync(path.join(home, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: ['a@b'] }));
  assert.deepEqual(grokplugins.claudePluginNames([home, path.join(SANDBOX, 'no-such-home')], path.join(SANDBOX, 'no-such-work')), []);
});

test('a name with an @ in it keeps everything before the last one', () => {
  assert.equal(grokplugins.bareName('@scope/tool@market'), '@scope/tool');
  assert.equal(grokplugins.bareName('plain'), 'plain');
});

test('no file yet: the table and the list are the whole file', () => {
  assert.deepEqual(grokplugins.mergeDisabled('', ['a', 'b']), { text: '[plugins]\ndisabled = ["a", "b"]\n', changed: true });
});

test('a file with other settings keeps them, byte for byte, and gains the table at the end', () => {
  const before = '# mine\nmodel = "grok-4.6"\n\n[ui]\ntheme = "dark"';
  const r = grokplugins.mergeDisabled(before, ['a']);
  assert.equal(r.text, before + '\n\n[plugins]\ndisabled = ["a"]\n');
});

test('a list already there keeps its names, in order, and gains the new ones; the rest of the table stays', () => {
  const before = '[plugins]\nenabled = ["own"]\ndisabled = ["theirs",\n  "odd]name", # a comment ] here\n]\n\n[other]\nk = 1\n';
  const r = grokplugins.mergeDisabled(before, ['a', 'theirs']);
  assert.equal(r.text, '[plugins]\nenabled = ["own"]\ndisabled = ["theirs", "odd]name", "a"]\n\n[other]\nk = 1\n');
});

test('a table with no list gains one straight under its heading', () => {
  const r = grokplugins.mergeDisabled('[plugins]\nenabled = ["own"]\n[z]\n', ['a']);
  assert.equal(r.text, '[plugins]\ndisabled = ["a"]\nenabled = ["own"]\n[z]\n');
});

test('nothing new to add changes nothing, and says so', () => {
  const before = '[plugins]\ndisabled = [\'a\', "b"]\n';
  assert.deepEqual(grokplugins.mergeDisabled(before, ['b', 'a']), { text: before, changed: false });
  assert.deepEqual(grokplugins.mergeDisabled('k = 1\n', []), { text: 'k = 1\n', changed: false });
});

test('a key named plugins inside another table is that table\'s, not ours', () => {
  const r = grokplugins.mergeDisabled('[a]\nplugins = 1\n', ['x']);
  assert.equal(r.text, '[a]\nplugins = 1\n\n[plugins]\ndisabled = ["x"]\n');
});

test('a disabled key in a LATER table is not taken for ours', () => {
  const r = grokplugins.mergeDisabled('[plugins]\n[other]\ndisabled = ["keep"]\n', ['x']);
  assert.equal(r.text, '[plugins]\ndisabled = ["x"]\n[other]\ndisabled = ["keep"]\n');
});

test('Windows line endings are kept', () => {
  const r = grokplugins.mergeDisabled('k = 1\r\n[plugins]\r\ndisabled = []\r\n', ['a']);
  assert.equal(r.text, 'k = 1\r\n[plugins]\r\ndisabled = ["a"]\r\n');
});

test('a form this does not edit is refused with a reason, not guessed at', () => {
  for (const [text, why] of [
    ['plugins.disabled = ["a"]\n', /dotted key or an inline table/],
    ['plugins = { disabled = [] }\n', /dotted key or an inline table/],
    ['[plugins]\ndisabled = "a"\n', /not a list/],
    ['[plugins]\ndisabled = ["a",\n', /never closes/],
    ['[plugins]\na = 1\n[x]\n[plugins]\n', /two \[plugins\] tables/],
  ]) {
    const r = grokplugins.mergeDisabled(text, ['z']);
    assert.match(String(r.refused), why, text);
    assert.equal(r.text, undefined, 'and gives no text to write');
  }
});

test('a name with a quote or a backslash in it is written as a string TOML reads back', () => {
  const r = grokplugins.mergeDisabled('', ['a"b\\c']);
  assert.equal(r.text, '[plugins]\ndisabled = ["a\\"b\\\\c"]\n');
  assert.deepEqual(grokplugins.mergeDisabled(r.text, ['a"b\\c']), { text: r.text, changed: false }, 'and is recognised the next time');
});

test('ensureDisabled makes the folder and the file, and a second call writes nothing', () => {
  const file = path.join(SANDBOX, `work-${++n}`, '.grok', 'config.toml');
  assert.deepEqual(grokplugins.ensureDisabled(file, ['a']), { written: true, changed: true, count: 1 });
  assert.equal(fs.readFileSync(file, 'utf8'), '[plugins]\ndisabled = ["a"]\n');
  const mtime = fs.statSync(file).mtimeMs;
  assert.deepEqual(grokplugins.ensureDisabled(file, ['a']), { written: true, changed: false, count: 1 });
  assert.equal(fs.statSync(file).mtimeMs, mtime, 'the file was not rewritten');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['config.toml'], 'no temporary file is left');
});

test('ensureDisabled keeps the mode of a file that was there', { skip: process.platform === 'win32' ? 'POSIX modes' : false }, () => {
  const dir = path.join(SANDBOX, `work-${++n}`, '.grok');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'config.toml');
  fs.writeFileSync(file, 'k = 1\n', { mode: 0o640 });
  fs.chmodSync(file, 0o640);
  grokplugins.ensureDisabled(file, ['a']);
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
});

test('ensureDisabled leaves a refused file exactly as it was, and gives the reason', () => {
  const dir = path.join(SANDBOX, `work-${++n}`, '.grok');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'config.toml');
  fs.writeFileSync(file, 'plugins.disabled = []\n');
  const r = grokplugins.ensureDisabled(file, ['a']);
  assert.equal(r.written, false);
  assert.match(r.because, /dotted key/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'plugins.disabled = []\n');
});

test('ensureDisabled says so when the path is a folder', () => {
  const dir = path.join(SANDBOX, `work-${++n}`, '.grok', 'config.toml');
  fs.mkdirSync(dir, { recursive: true });
  assert.deepEqual(grokplugins.ensureDisabled(dir, ['a']), { written: false, because: 'the config path is not a file' });
});
