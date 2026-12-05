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
/* The names alone, for the tests that look at nothing else. */
const namesOf = (homes, workdir, managed) => grokplugins.claudePlugins(homes, workdir, managed).names;

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'grokplugins-9897-'));
let n = 0;
/* Review 4: the walk up from a work folder also reads .claude settings ABOVE the temporary folder, which belong to the
   machine the tests run on. Whatever is found there is taken out before a list is compared. */
const AMBIENT = new Set(namesOf([], SANDBOX, []));
const mine = (names) => names.filter((x) => !AMBIENT.has(x));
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
  assert.deepEqual(namesOf([home], null, []), ['discord', 'notes', 'rust-analyzer-lsp', 'swift-lsp']);
});

test('a plugin switched off for Claude is named too (it can be switched on between two launches)', () => {
  const home = claudeHome({ enabled: { 'later@m': false } });
  assert.deepEqual(namesOf([home], null, []), ['later']);
});

test('the work folder\'s own Claude settings count, and so does a second Claude home', () => {
  const a = claudeHome({ enabled: { 'one@m': true } });
  const b = claudeHome({ enabled: { 'two@m': true } });
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(path.join(work, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(work, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'three@m': true } }));
  assert.deepEqual(mine(namesOf([a, b, ''], work, [])), ['one', 'three', 'two']);
});

test('no Claude home, a broken settings file or a list where a map belongs gives no names and does not throw', () => {
  const home = claudeHome();
  fs.writeFileSync(path.join(home, 'settings.json'), '{ not json');
  fs.writeFileSync(path.join(home, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: ['a@b'] }));
  assert.deepEqual(mine(namesOf([home, path.join(SANDBOX, 'no-such-home')], path.join(SANDBOX, 'no-such-work'), [])), []);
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
  // Only the missing name goes in, after the last comma; the comment and the line breaks stay where they were.
  assert.equal(r.text, '[plugins]\nenabled = ["own"]\ndisabled = ["theirs",\n  "odd]name", "a" # a comment ] here\n]\n\n[other]\nk = 1\n');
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
    ['[[plugins]]\nname = "x"\n', /list of tables/],
    ['[plugins]\ndisabled = ["a"]\ndisabled = ["b"]\n', /twice/],
    ['[plugins]\ndisabled.x = 1\n', /not a list/],
    ['k = "never closed\n', /could not be read/],
    ['[plugins\n', /heading could not be read/],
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
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(work);
  const file = path.join(work, '.grok', 'config.toml');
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

/* Review 1 (blind). The first editor worked line by line; each of these made it miss a name, drop one, or write a file
   TOML rejects. */
const parse = (text) => {   // the disabled list as a reader of the file would see it, by this module's own reader on a second pass
  const again = grokplugins.mergeDisabled(text, []);
  assert.equal(again.refused, undefined, 'what was written can be read back');
  return text;
};
test('review 1: a name is added by membership, not by count (a doubled name hid a missing one)', () => {
  const r = grokplugins.mergeDisabled('[plugins]\ndisabled = ["a", "a"]\n', ['b']);
  assert.equal(r.changed, true);
  assert.equal(r.text, '[plugins]\ndisabled = ["a", "a", "b"]\n');
});
test('review 1: a name that appears only in a comment is not disabled, so it is added', () => {
  const r = grokplugins.mergeDisabled('[plugins]\ndisabled = ["a"] # not "discord"\n', ['discord']);
  assert.equal(r.text, '[plugins]\ndisabled = ["a", "discord"] # not "discord"\n');
});
test('review 1: comments inside the list, with apostrophes, lose nothing and bring nothing back', () => {
  const before = '[plugins]\ndisabled = [ # it\'s mine\n  "a", # don\'t drop\n  # "gone",\n  "b"\n]\n';
  const r = grokplugins.mergeDisabled(before, ['z', 'a']);
  assert.equal(r.text, '[plugins]\ndisabled = [ # it\'s mine\n  "a", # don\'t drop\n  # "gone",\n  "b", "z"\n]\n');
  assert.equal(grokplugins.mergeDisabled(before, ['gone']).changed, true, 'a commented-out name is not in the list');
});
test('review 1: a nested list is not a table heading, and the one list is found after it', () => {
  const before = '[plugins]\nmatrix = [\n  ["a"]\n]\ndisabled = ["x"]\n';
  const r = grokplugins.mergeDisabled(before, ['z']);
  assert.equal(r.text, '[plugins]\nmatrix = [\n  ["a"]\n]\ndisabled = ["x", "z"]\n');
  assert.equal((r.text.match(/disabled =/g) || []).length, 1, 'no second key');
});
test('review 1: a dotted plugins key after a nested list at the top is still refused', () => {
  assert.match(String(grokplugins.mergeDisabled('m = [\n  [1, 2]\n]\nplugins.disabled = []\n', ['z']).refused), /dotted key/);
});
test('review 1: a [plugins] line inside a multi-line string is text, not a table', () => {
  const before = 'note = """\n[plugins]\ndisabled = ["fake"]\n"""\n';
  const r = grokplugins.mergeDisabled(before, ['z']);
  assert.equal(r.text, before + '\n[plugins]\ndisabled = ["z"]\n');
  const lit = "note = '''\n[plugins]\n'''\n[plugins]\nk = 1\n";
  assert.equal(grokplugins.mergeDisabled(lit, ['z']).text, "note = '''\n[plugins]\n'''\n[plugins]\ndisabled = [\"z\"]\nk = 1\n");
});
test('review 1: an empty list with a comment keeps the comment; mixed line endings are left as they are', () => {
  assert.equal(grokplugins.mergeDisabled('[plugins]\ndisabled = [] # keep me\n', ['a']).text, '[plugins]\ndisabled = ["a"] # keep me\n');
  const mixed = 'a = 1\r\n[plugins]\ndisabled = ["x"]\nb = 2\r\n';
  assert.equal(grokplugins.mergeDisabled(mixed, ['z']).text, 'a = 1\r\n[plugins]\ndisabled = ["x", "z"]\nb = 2\r\n');
});
test('review 1: a list ending in a comma, a heading with no line break after it, a byte order mark', () => {
  assert.equal(grokplugins.mergeDisabled('[plugins]\ndisabled = [\n  "a",\n]\n', ['b']).text, '[plugins]\ndisabled = [\n  "a", "b"\n]\n');
  assert.equal(grokplugins.mergeDisabled('k = 1\n[plugins]', ['b']).text, 'k = 1\n[plugins]\ndisabled = ["b"]\n');
  const bom = String.fromCharCode(0xfeff);
  assert.equal(grokplugins.mergeDisabled(bom + '[plugins]\ndisabled = []\n', ['b']).text, bom + '[plugins]\ndisabled = ["b"]\n');
});
test('review 1: every text this writes reads back with the names in it, and a second pass changes nothing', () => {
  for (const before of ['', 'k = 1', '[plugins]\n', '[plugins]\ndisabled = [ "a" , ]\n', '[a]\nx = { y = [1, 2], z = "}" }\n[plugins]\n# c\n',
    '[plugins.sub]\ndisabled = ["not ours"]\n', 'x = [\n  { a = 1 },\n  { a = 2 },\n]\n[plugins]\ndisabled = [\'lit\']\n']) {
    const r = grokplugins.mergeDisabled(before, ['p1', 'p2']);
    assert.equal(r.refused, undefined, JSON.stringify(before));
    parse(r.text);
    const again = grokplugins.mergeDisabled(r.text, ['p2', 'p1']);
    assert.equal(again.changed, false, JSON.stringify(r.text));
    assert.equal(again.text, r.text);
  }
});
test('review 1: a name TOML could not hold is left out and counted, never written', () => {
  const del = 'bad' + String.fromCharCode(0x7f), half = 'bad' + String.fromCharCode(0xd800), nl = 'two\nlines';
  assert.equal(grokplugins.mergeDisabled('', [del, half, nl, 'good']).text, '[plugins]\ndisabled = ["good"]\n');
  const home = claudeHome({ enabled: { [del + '@m']: true, 'good@m': true } });
  assert.deepEqual(grokplugins.claudePlugins([home], null, []), { names: ['good'], unread: [], skipped: 1 });
});
test('review 1: a settings file that is there and cannot be read is reported; one with a byte order mark is read', () => {
  const home = claudeHome({ enabled: { 'a@m': true } });
  fs.writeFileSync(path.join(home, 'settings.local.json'), '{ // a comment\n "enabledPlugins": { "hidden@m": true } }');
  const got = grokplugins.claudePlugins([home], null, []);
  assert.deepEqual(got.names, ['a']);
  assert.deepEqual(got.unread, [path.join(home, 'settings.local.json')]);
  const marked = claudeHome();
  fs.writeFileSync(path.join(marked, 'settings.json'), String.fromCharCode(0xfeff) + JSON.stringify({ enabledPlugins: { 'b@m': true } }));
  assert.deepEqual(grokplugins.claudePlugins([marked], null, []), { names: ['b'], unread: [], skipped: 0 });
});
test('review 1: a project\'s Claude settings ABOVE the work folder count, and so do the computer\'s managed settings', () => {
  const top = path.join(SANDBOX, `project-${++n}`);
  const work = path.join(top, 'agents', 'one');
  fs.mkdirSync(path.join(top, '.claude'), { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(top, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'from-above@m': true } }));
  const managed = path.join(SANDBOX, `managed-${++n}.json`);
  fs.writeFileSync(managed, JSON.stringify({ enabledPlugins: { 'from-admin@m': true } }));
  assert.deepEqual(mine(namesOf([], work, [managed])), ['from-above', 'from-admin']);
});
test('review 1: a config file that is a link is refused and both the link and its target stay as they were', { skip: process.platform === 'win32' ? 'links need rights on Windows' : false }, () => {
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(path.join(work, '.grok'), { recursive: true });
  const target = path.join(work, 'elsewhere.toml');
  fs.writeFileSync(target, 'k = 1\n');
  fs.symlinkSync(target, path.join(work, '.grok', 'config.toml'));
  assert.deepEqual(grokplugins.ensureDisabled(path.join(work, '.grok', 'config.toml'), ['a']), { written: false, because: 'the config path is a link' });
  assert.equal(fs.readFileSync(target, 'utf8'), 'k = 1\n');
  assert.equal(fs.lstatSync(path.join(work, '.grok', 'config.toml')).isSymbolicLink(), true);
});
test('review 1: a work folder that is not there is not made', () => {
  const work = path.join(SANDBOX, `never-made-${++n}`);
  assert.equal(grokplugins.ensureDisabled(path.join(work, '.grok', 'config.toml'), ['a']).written, false);
  assert.equal(fs.existsSync(work), false);
});

/* Review 2 (blind). */
test('review 2: a [plugins.disabled] table, in any spelling, is refused (a list beside it is a file TOML rejects)', () => {
  for (const text of ['[plugins.disabled]\ny = 1\n', '[plugins.disabled]\ny = 1\n[plugins]\nz = 1\n', '[plugins]\nz = 1\n[plugins.disabled.deep]\ny = 1\n',
    '[[plugins.disabled]]\ny = 1\n', '[ plugins . "disabled" ]\ny = 1\n', '["\\U00000070lugins".disabled]\ny = 1\n']) {
    assert.match(String(grokplugins.mergeDisabled(text, ['z']).refused), /not a list/, text);
  }
  assert.equal(grokplugins.mergeDisabled('[plugins.other]\ny = 1\n', ['z']).text, '[plugins.other]\ny = 1\n\n[plugins]\ndisabled = ["z"]\n', 'CONTROL: another sub-table is fine');
});
test('review 2: a key or a heading spelled with an escape is read as TOML reads it', () => {
  assert.match(String(grokplugins.mergeDisabled('["\\U00000070lugins"]\nx = 1\n[plugins]\n', ['z']).refused), /two \[plugins\] tables/);
  assert.equal(grokplugins.mergeDisabled('["\\u0070lugins"]\nx = 1\n', ['z']).text, '["\\u0070lugins"]\ndisabled = ["z"]\nx = 1\n');
  assert.equal(grokplugins.mergeDisabled('[plugins]\n"\\U00000064isabled" = ["a"]\n', ['z']).text, '[plugins]\n"\\U00000064isabled" = ["a", "z"]\n');
  assert.match(String(grokplugins.mergeDisabled('"\\U00000070lugins".x = 1\n', ['z']).refused), /dotted key/);
});
test('review 2: a name in the list is compared as TOML reads it (escapes, multi-line strings)', () => {
  const same = (text, name) => assert.equal(grokplugins.mergeDisabled(text, [name]).changed, false, text);
  const differs = (text, name) => assert.equal(grokplugins.mergeDisabled(text, [name]).changed, true, text);
  same('[plugins]\ndisabled = ["a\\U00000062"]\n', 'ab');
  differs('[plugins]\ndisabled = ["a\\U00000062"]\n', 'a\\U00000062');
  same('[plugins]\ndisabled = ["""a\\\\b"""]\n', 'a\\b');
  differs('[plugins]\ndisabled = ["""a\\\\b"""]\n', 'a\\\\b');
  same('[plugins]\ndisabled = ["""\ndiscord"""]\n', 'discord');
  same('[plugins]\ndisabled = ["""dis\\\n   cord"""]\n', 'discord');
  same("[plugins]\ndisabled = ['''\ndiscord''', 'a\\b']\n", 'a\\b');
  same('[plugins]\ndisabled = ["""a""""", "x"]\n', 'a""');
});
test('review 2: an escape TOML does not have is refused, not guessed at', () => {
  assert.match(String(grokplugins.mergeDisabled('a = 1\rb = 2\n', ['z']).refused), /could not be read/, 'a lone carriage return is not a line break');
  for (const text of ['k = "a\\qb"\n', 'k = "\\uD800"\n', 'k = "\\U00110000"\n', 'k = "\\u12"\n']) {
    assert.match(String(grokplugins.mergeDisabled(text, ['z']).refused), /could not be read/, text);
  }
});
test('review 2: a very long bare key is read; names that are not a list are no names', () => {
  const long = 'k'.repeat(5000);
  assert.equal(grokplugins.mergeDisabled(long + ' = 1\n', ['z']).text, long + ' = 1\n\n[plugins]\ndisabled = ["z"]\n');
  assert.deepEqual(grokplugins.mergeDisabled('', 'discord'), { text: '', changed: false });
  const smile = String.fromCodePoint(0x1f600);
  assert.equal(grokplugins.mergeDisabled('', [smile]).text, '[plugins]\ndisabled = ["' + smile + '"]\n', 'a whole surrogate pair is a name; only a lone half is not');
});
test('review 2: a .grok folder that is a link is refused and nothing is written through it', { skip: process.platform === 'win32' ? 'links need rights on Windows' : false }, () => {
  const work = path.join(SANDBOX, `work-${++n}`);
  const elsewhere = path.join(SANDBOX, `elsewhere-${n}`);
  fs.mkdirSync(work); fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(work, '.grok'));
  assert.deepEqual(grokplugins.ensureDisabled(path.join(work, '.grok', 'config.toml'), ['a']), { written: false, because: 'the .grok folder is a link' });
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

/* Review 3 (blind). */
test('review 3: a config file that is not UTF-8 is refused, and not one byte of it changes', () => {
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(path.join(work, '.grok'), { recursive: true });
  const file = path.join(work, '.grok', 'config.toml');
  const bytes = Buffer.concat([Buffer.from('a = 1 # x'), Buffer.from([0xff]), Buffer.from('y\n[plugins]\ndisabled = ["discord"]\n')]);
  fs.writeFileSync(file, bytes);
  assert.deepEqual(grokplugins.ensureDisabled(file, ['discord', 'swift-lsp']), { written: false, because: 'the config file is not UTF-8 text' });
  assert.equal(fs.readFileSync(file).equals(bytes), true);
  const good = path.join(work, '.grok', 'good.toml');
  fs.writeFileSync(good, 'a = "é" # ✓\n');
  assert.equal(grokplugins.ensureDisabled(good, ['z']).written, true, 'CONTROL: UTF-8 beyond ASCII is fine');
  assert.equal(fs.readFileSync(good, 'utf8'), 'a = "é" # ✓\n\n[plugins]\ndisabled = ["z"]\n');
});
test('review 3: plugins set to a plain value at the root is refused with its own reason', () => {
  assert.match(String(grokplugins.mergeDisabled('plugins = 1\n', ['z']).refused), /as a value, not a table/);
});

/* Review 4 (blind). */
test('review 4: a named pipe where a settings file belongs is reported as unread, and the read returns', { skip: process.platform === 'win32' ? 'no mkfifo' : false }, () => {
  const { spawnSync } = require('node:child_process');
  const home = claudeHome({ enabled: { 'a@m': true } });
  const pipe = path.join(home, 'settings.local.json');
  const made = spawnSync('mkfifo', [pipe]);
  if (made.status !== 0) return;   // no mkfifo here: nothing to show
  const probe = spawnSync(process.execPath, ['-e', 'const g=require(' + JSON.stringify(path.join(__dirname, 'grokplugins.js')) + ');process.stdout.write(JSON.stringify(g.claudePlugins([' + JSON.stringify(home) + '],null,[])))'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(probe.status, 0, 'it returned (a read of the pipe would have run into the time limit)');
  assert.deepEqual(JSON.parse(probe.stdout), { names: ['a'], unread: [pipe], skipped: 0 });
});
test('review 4: a key with no name in it is counted as left out', () => {
  const home = claudeHome({ enabled: { '': true, '   @m': true, 'ok@m': true } });
  assert.deepEqual(grokplugins.claudePlugins([home], null, []), { names: ['ok'], unread: [], skipped: 2 });
});

/* Review 7 (blind): two nits. */
test('review 7: ensureDisabled counts the names it takes, and names that are not a list do not throw', () => {
  const work = path.join(SANDBOX, `work-${++n}`);
  fs.mkdirSync(work);
  const file = path.join(work, '.grok', 'config.toml');
  assert.deepEqual(grokplugins.ensureDisabled(file, ['a', 'a', '\n']), { written: true, changed: true, count: 1 });
  assert.deepEqual(grokplugins.ensureDisabled(file, undefined), { written: true, changed: false, count: 0 });
  assert.deepEqual(grokplugins.ensureDisabled(file, 'discord'), { written: true, changed: false, count: 0 });
});
