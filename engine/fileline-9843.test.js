'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* kosmos#9843: one line saying what a file is, read from the file itself (engine/fileline.js), and which files of a
 * project an agent made (engine/filewriters.js `owned`, with the new `made` fact).
 *   node --test engine/fileline-9843.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fileline-9843-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fl = require('./fileline');
const fw = require('./filewriters');

test('a Markdown file gives its first heading, with its marks removed', () => {
  assert.equal(fl.lineOfText('plan.md', 'intro words\n\n# **Q3 plan**: pricing `options`\n\nbody'), 'Q3 plan: pricing options');
  assert.equal(fl.lineOfText('plan.md', 'Pricing options\n===============\n\nbody'), 'Pricing options');
  assert.equal(fl.lineOfText('PLAN.MD', '## A [linked](https://example.com/x) title ##'), 'A linked title');
});

test('a Markdown file with no heading gives its first line of words; a heading inside a code block is not one', () => {
  assert.equal(fl.lineOfText('notes.md', '---\n\n> The first real line.\n\nmore'), 'The first real line.');
  assert.equal(fl.lineOfText('notes.md', '```\n# not a heading\n```\n\nWhat the notes are about\n'), 'What the notes are about');
  assert.equal(fl.lineOfText('notes.md', '- [ ] buy milk\n'), '[ ] buy milk');
});

test('front matter is settings: its title is the line, and without one the first heading after it is', () => {
  assert.equal(fl.lineOfText('post.md', '---\ntitle: "Launch notes"\ndate: 2026-01-01\n---\n# Other\n'), 'Launch notes');
  assert.equal(fl.lineOfText('post.md', '---\ndate: 2026-01-01\n---\n# The heading\n'), 'The heading');
});

test('a text file gives its first line with words; an HTML file its title, or else its first h1', () => {
  assert.equal(fl.lineOfText('readme.txt', '\n\n=====\nMeeting notes, 3 March\nmore'), 'Meeting notes, 3 March');
  assert.equal(fl.lineOfText('page.html', '<html><head><title> Sales &amp; costs </title></head><body><h1>Other</h1>'), 'Sales & costs');
  assert.equal(fl.lineOfText('page.htm', '<body><h1>The <em>report</em></h1>'), 'The report');
});

test('CONTROL: a kind whose first words do not say what it is gets no line', () => {
  for (const name of ['data.csv', 'report.pdf', 'sheet.xlsx', 'app.js', 'config.json', 'noext', 'archive.md.zip', '']) {
    assert.equal(fl.lineOfText(name, '# A heading\nfirst line'), '', name);
  }
  assert.equal(fl.kindOf('a.md'), 'markdown');
  assert.equal(fl.kindOf('constructor'), null);
  assert.equal(fl.kindOf('x.__proto__'), null);
});

test('a file that is not text, or gives no words, has no line', () => {
  assert.equal(fl.lineOfText('x.md', 'ab' + String.fromCharCode(0) + 'cd\n# Heading'), '');
  assert.equal(fl.lineOfText('x.md', String.fromCharCode(0xfffd).repeat(20) + '\n# Heading'), '');
  assert.equal(fl.lineOfText('x.md', '---\n***\n\n'), '');
  assert.equal(fl.lineOfText('x.html', '<title>   </title>'), '');
  assert.equal(fl.lineOfText('x.md', ''), '');
  assert.equal(fl.lineOfText('x.md', null), '');
});

test('a line is cut to its limit on a word, and control, bidi and zero-width characters are removed', () => {
  const long = fl.lineOfText('x.md', '# ' + 'word '.repeat(60));
  assert.ok(long.length <= fl.MAX_LINE, String(long.length));
  assert.ok(long.endsWith('word' + String.fromCharCode(0x2026)), long.slice(-12));
  const sneaky = '# Plan' + String.fromCharCode(0x202e) + ' for' + String.fromCharCode(0x200b) + ' Q3' + String.fromCharCode(7) + ' now';
  const got = fl.lineOfText('x.md', sneaky);
  assert.equal(got, 'Plan for Q3 now');
  assert.equal(/[^\x20-\x7e]/.test(got), false);
});

test('lineOf reads only the head of a real file, never a link or a folder, and never throws', () => {
  const dir = path.join(SB, 'read');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'plan.md');
  fs.writeFileSync(f, '# The plan\n\n' + 'x'.repeat(20000));
  assert.equal(fl.lineOf(f), 'The plan');
  // A heading past the head is not read: the first words inside the head are the line.
  const late = path.join(dir, 'late.md');
  fs.writeFileSync(late, 'Opening words\n' + 'y'.repeat(fl.HEAD_BYTES) + '\n# Far heading\n');
  assert.equal(fl.lineOf(late), 'Opening words');
  // A long first line cut by the head is dropped whole, so half a line is never shown as the line.
  const cut = path.join(dir, 'cut.md');
  fs.writeFileSync(cut, '# Title\n' + 'z'.repeat(fl.HEAD_BYTES * 2));
  assert.equal(fl.lineOf(cut), 'Title');
  assert.equal(fl.lineOf(path.join(dir, 'missing.md')), '');
  assert.equal(fl.lineOf(dir), '');
  assert.equal(fl.lineOf('relative.md'), '');
  assert.equal(fl.lineOf(null), '');
  if (process.platform !== 'win32') {
    const secret = path.join(SB, 'outside.md');
    fs.writeFileSync(secret, '# Outside the project\n');
    const link = path.join(dir, 'link.md');
    fs.symlinkSync(secret, link);
    assert.equal(fl.lineOf(link), '', 'a link was followed');
    assert.equal(fl.lineOf(secret), 'Outside the project', 'CONTROL: the same file read directly has a line');
  }
});

/* ---- which files an agent made ---- */
const folder = path.join(SB, 'projects', 'club');
fs.mkdirSync(folder, { recursive: true });
const roots = [{ id: 'club', folder }];
const T0 = Date.parse('2026-12-03T12:00:00Z');
const MIN = 60000;
const row = (name) => ({ name, modified: new Date(T0).toISOString() });
/* The folder as the record sees it, under a clock the test holds: DISK[name] is the birth time (ms) of the file there
   now; no entry is no file. noteWrite looks just before a write (statOf); owned looks when the list is read (birthOf). */
const DISK = {};
const statOf = (abs) => { const n = path.relative(folder, abs).split(path.sep).join('/'); return Object.prototype.hasOwnProperty.call(DISK, n) ? { exists: true, birth: DISK[n] } : { exists: false, birth: null }; };
const B = { birthOf: (n) => (Object.prototype.hasOwnProperty.call(DISK, n) ? DISK[n] : null) };
const about = (name, who, at) => assert.equal(fw.noteWrite(path.join(folder, name), who, { now: at, projects: roots, statOf }), true, name);
const creates = (name, who, at) => { about(name, who, at); DISK[name] = at + 300; };          // the write makes the file
const renames = (name, who, at) => { about(name, who, at); DISK[name] = at + 300; };          // an edit saved by rename: born again
const inPlace = (name, who, at) => { about(name, who, at); };                                 // an edit that keeps the file
const list = (...names) => fw.owned('club', names.map(row), undefined, B).map((r) => [r.name, r.by, r.made]);

test('kosmos#9843: a file that did not exist at its first write is MADE by that agent; one already there is only changed', () => {
  creates('plan.md', 'ada', T0);
  creates('notes/research.md', 'basil', T0 + 1000);
  DISK['brief-from-person.md'] = T0 - 86400000;   // the person's, a day old
  inPlace('brief-from-person.md', 'ada', T0 + 2000);
  DISK['untouched.md'] = T0 - 86400000;
  assert.deepEqual(list('plan.md', 'notes/research.md', 'brief-from-person.md', 'untouched.md'), [
    ['plan.md', 'ada', true],
    ['notes/research.md', 'basil', true],
    ['brief-from-person.md', 'ada', false],   // CONTROL (the card's): the person's file is never "made" by an agent
  ]);
});

test('kosmos#9843 review 2: "made" survives the agent\'s own later edits, saved by rename or in place, minutes or days on', () => {
  renames('plan.md', 'ada', T0 + 10 * MIN);        // Claude's Edit: a new file under the name, born now
  assert.deepEqual(list('plan.md'), [['plan.md', 'ada', true]], 'an edit saved by rename lost "made by"');
  inPlace('plan.md', 'basil', T0 + 3 * 24 * 60 * MIN);   // another agent, in place, three days on
  assert.deepEqual(list('plan.md'), [['plan.md', 'ada', true]], 'a later in-place edit lost it');
  renames('plan.md', 'basil', T0 + 4 * 24 * 60 * MIN);
  inPlace('plan.md', 'ada', T0 + 5 * 24 * 60 * MIN);
  assert.deepEqual(list('plan.md'), [['plan.md', 'ada', true]]);
  // "made" is never gained: the person's file stays changed, whoever edits it and however it is saved.
  renames('brief-from-person.md', 'basil', T0 + 20 * MIN);
  inPlace('brief-from-person.md', 'ada', T0 + 40 * MIN);
  assert.deepEqual(list('brief-from-person.md'), [['brief-from-person.md', 'ada', false]]);
});

test('kosmos#9843 review 1 and 2: a file that does not follow from the recorded writes is not listed as an agent\'s', () => {
  // A write that never landed: ada is recorded about to write ghost.md, nothing appears, and a day later the person puts a file there.
  about('ghost.md', 'ada', T0);
  DISK['ghost.md'] = T0 + 24 * 60 * MIN;
  assert.deepEqual(list('ghost.md'), [], 'the person\'s file is listed as made by the agent whose write never landed');
  // CONTROL: had the write landed, it is listed and made.
  about('landed.md', 'ada', T0); DISK['landed.md'] = T0 + 300;
  assert.deepEqual(list('landed.md'), [['landed.md', 'ada', true]]);
  // The person deletes an agent's file and puts their own at its name.
  DISK['landed.md'] = T0 + 24 * 60 * MIN;
  assert.deepEqual(list('landed.md'), [], 'a replaced file still reads as the agent\'s');
  // An agent then edits the person's file: it is listed again, under the agent first seen on the file AS IT NOW IS, and not as made.
  inPlace('landed.md', 'basil', T0 + 25 * 60 * MIN);
  assert.deepEqual(list('landed.md'), [['landed.md', 'basil', false]], 'the old maker is named for a file it never touched');
  // The file is gone and an agent writes the name anew: that agent makes it.
  delete DISK['landed.md'];
  creates('landed.md', 'basil', T0 + 26 * 60 * MIN);
  assert.deepEqual(list('landed.md'), [['landed.md', 'basil', true]]);
  // kosmos#7989's owner (and its notices) is not moved by any of this.
  assert.equal(JSON.parse(fs.readFileSync(fw.fileFor('club'), 'utf8'))['landed.md'].first, 'ada');
});

test('kosmos#9843 review 3: edits seconds apart (the record keeps the first of them) still leave the file made by its agent', () => {
  creates('quick.md', 'ada', T0);
  about('quick.md', 'ada', T0 + 3000); DISK['quick.md'] = T0 + 3300;   // a rename-save 3 s on: inside the quiet time, nothing recorded
  assert.equal(JSON.parse(fs.readFileSync(fw.fileFor('club'), 'utf8'))['quick.md'].at, new Date(T0).toISOString(), 'fixture: the second write was not recorded');
  assert.deepEqual(list('quick.md'), [['quick.md', 'ada', true]]);
  inPlace('quick.md', 'ada', T0 + 10 * MIN);
  renames('quick.md', 'basil', T0 + 20 * MIN);
  about('quick.md', 'basil', T0 + 20 * MIN + 3000); DISK['quick.md'] = T0 + 20 * MIN + 3300;
  assert.deepEqual(list('quick.md'), [['quick.md', 'ada', true]]);
});

test('kosmos#9843: a birth time nobody can say lists the file and never calls it made', () => {
  for (const opts of [undefined, null, {}, { birthOf: () => null }, { birthOf: () => NaN }, { birthOf: () => 0 }, { birthOf: () => { throw new Error('boom'); } }]) {
    assert.deepEqual(fw.owned('club', [row('plan.md')], undefined, opts).map((r) => [r.name, r.made]), [['plan.md', false]], JSON.stringify(opts));
  }
  // A computer that cannot say at the write either: the record carries what it had, and the list still never says made.
  const blind = () => ({ exists: true, birth: null });
  assert.equal(fw.noteWrite(path.join(folder, 'plan.md'), 'ada', { now: T0 + 6 * 24 * 60 * MIN, projects: roots, statOf: blind }), true);
  assert.deepEqual(fw.owned('club', [row('plan.md')], undefined, { birthOf: () => null }).map((r) => [r.by, r.made]), [['ada', false]]);
});

test('kosmos#9843: a record from before this change has an owner and no "made", and reads as changed whatever the file\'s birth', () => {
  const file = fw.fileFor('club');
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  rec['old.md'] = { agent: 'ada', at: new Date(T0).toISOString(), first: 'ada' };
  rec['ownerless.md'] = { agent: 'ada', at: new Date(T0).toISOString() };
  rec['odd.md'] = { agent: 'ada', at: new Date(T0).toISOString(), first: 'Not A Session Name!' };
  fs.writeFileSync(file, JSON.stringify(rec));
  DISK['old.md'] = T0 - 30 * 24 * 60 * MIN;
  const got = fw.owned('club', [row('old.md'), row('ownerless.md'), row('odd.md'), { name: 7 }, null], undefined, B);
  assert.deepEqual(got.map((r) => [r.name, r.made]), [['old.md', false]]);
  assert.deepEqual(fw.owned('club', null), []);
  assert.deepEqual(fw.owned('no-such-project', [row('plan.md')]), []);
});

test('kosmos#9843 review 2: the real file system: a file made, then saved by rename, is still made by its agent', () => {
  const real = path.join(SB, 'projects', 'real'); fs.mkdirSync(real, { recursive: true });
  const rr = [{ id: 'real', folder: real }];
  const f = path.join(real, 'doc.md');
  const birthOf = (n) => { const st = fs.lstatSync(path.join(real, n)); return st.birthtimeMs > 0 ? st.birthtimeMs : null; };
  assert.equal(fw.noteWrite(f, 'ada', { now: Date.now() - 6000, projects: rr }), true);   // six seconds ago: past the same-agent quiet time
  fs.writeFileSync(f, '# Doc\n');
  // kosmos#10757: exact ids. A plain lstat gives ino as a Number (53 bits), and NTFS ids are 64-bit, so two files
  // whose ids sit close together (the temp file and the one it replaces) read as one.
  const before = fs.lstatSync(f, { bigint: true });
  // An edit as Claude's Edit tool saves it: told first, then a new file renamed over the old one.
  assert.equal(fw.noteWrite(f, 'ada', { projects: rr }), true);
  fs.writeFileSync(f + '.tmp', '# Doc, edited\n'); fs.renameSync(f + '.tmp', f);
  assert.notEqual(fs.lstatSync(f, { bigint: true }).ino, before.ino, 'fixture: the save was by rename');
  assert.deepEqual(fw.owned('real', [{ name: 'doc.md' }], undefined, { birthOf }).map((r) => [r.by, r.made]), [['ada', true]]);
  // CONTROL: a person's own file there, with no record of its own, edited by an agent: changed, never made.
  const mine = path.join(real, 'mine.md'); fs.writeFileSync(mine, '# Mine\n');
  assert.equal(fw.noteWrite(mine, 'ada', { projects: rr }), true);
  assert.deepEqual(fw.owned('real', [{ name: 'mine.md' }], undefined, { birthOf }).map((r) => [r.by, r.made]), [['ada', false]]);
});

test('kosmos#9843: the name shown is the one nameOf gives, and a nameOf that throws falls back to the session name', () => {
  assert.equal(fw.owned('club', [row('plan.md')], (s) => (s === 'ada' ? 'Ada Lovelace' : s))[0].by, 'Ada Lovelace');
  assert.equal(fw.owned('club', [row('plan.md')], () => { throw new Error('boom'); })[0].by, 'ada');
});

/* ---- review 1 ---- */
test('kosmos#9843 review 1: no line takes long, whatever the file holds (the board reads on its one thread)', () => {
  const hostile = [
    '# a' + ' \t'.repeat(2045) + 'x',            // measured at 10 s before the fix
    '#'.repeat(4000), '# ' + '#'.repeat(4000), '# a ' + '# '.repeat(2000),
    ' '.repeat(4090) + 'x', '\t '.repeat(2000), '- '.repeat(2000), '[a]('.repeat(1000), '!['.repeat(2000),
    '*_'.repeat(2000) + 'a', 'a' + '_*'.repeat(2000), '<'.repeat(4000), '&#x'.repeat(1300), '---\ntitle: ' + ' \t'.repeat(2000),
  ];
  for (const name of ['x.md', 'x.txt', 'x.html']) {
    for (const text of hostile) {
      const t = process.hrtime.bigint();
      const line = fl.lineOfText(name, text);
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      assert.ok(ms < 250, name + ' took ' + Math.round(ms) + ' ms on ' + JSON.stringify(text.slice(0, 12)));
      assert.ok(line.length <= fl.MAX_LINE, 'a line longer than the cap');
    }
  }
  assert.equal(fl.lineOfText('x.md', '# a' + ' \t'.repeat(2045) + 'x'), 'a', 'what is past the scanned part of a line is not read');
});

test('kosmos#9843 review 1: a heading keeps its own words: names with underscores, sums, and a closing run of #', () => {
  assert.equal(fl.lineOfText('x.md', '# my_file_name and 2 * 3 ~ ok'), 'my_file_name and 2 * 3 ~ ok');
  assert.equal(fl.lineOfText('x.md', '## **Plan** for _Q3_ and `code` ##'), 'Plan for Q3 and code');
  assert.equal(fl.lineOfText('x.md', '# C# and F#'), 'C# and F#');
  assert.equal(fl.lineOfText('x.md', '#hashtag is not a heading\n\n####### seven\nwords'), '#hashtag is not a heading');
  assert.equal(fl.lineOfText('x.md', '| a | b |\n|---|---|\n\nAfter the table'), 'After the table', 'a table row was taken as the line');
});

test('kosmos#9843 review 1: a lone half of a character never reaches the line', () => {
  const line = fl.lineOfText('x.html', '<title>a&#xD800;b</title>');
  assert.equal(/[\ud800-\udfff]/.test(line), false, JSON.stringify(line));
  const long = fl.lineOfText('x.txt', 'x'.repeat(fl.MAX_LINE - 2) + '\u{1F600}'.repeat(4));
  assert.equal(typeof long.isWellFormed !== 'function' || long.isWellFormed(), true, 'the cut split a character');
});

test('kosmos#9843 review 1: the file read must be the file that was looked at (a swap in between gives no line)', { skip: process.platform === 'win32' }, () => {
  const a = path.join(SB, 'swap-a.md'); const b = path.join(SB, 'swap-b.md');
  fs.writeFileSync(a, '# The listed file\n'); fs.writeFileSync(b, '# Another file\n');
  assert.equal(fl.lineOf(a, { st: fs.lstatSync(a) }), 'The listed file', 'CONTROL: the same file has its line');
  assert.equal(fl.lineOf(a, { st: fs.lstatSync(b) }), '', 'a file other than the one looked at was read');
  assert.equal(fl.lineOf(a, { st: fs.lstatSync(SB) }), '', 'a look that was not at a file gave a line');
});

/* ---- Splinter's ruling: a line that may be a secret is not shown ---- */
test('kosmos#9843: a file whose first line is key-shaped has NO line; a file with a heading shows it (control)', () => {
  const d = path.join(SB, 'secrets'); fs.mkdirSync(d, { recursive: true });
  const put = (name, text) => { const f = path.join(d, name); fs.writeFileSync(f, text); return f; };
  const KEYS = [
    'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8',
    'sk-ant-' + 'api03-' + 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7dE9fG1hJ3kL5mN7pQ9rS1tU3vW5xY7z',
    'OPENAI_API_KEY=sk-' + 'proj-' + 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7dE9f',
    'AKIA' + 'IOSFODNN7EXAMPLE',
    'Authorization: Bearer ' + 'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0.' + 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    'bob.smith@example.com',
  ];
  KEYS.forEach((k, i) => {
    for (const name of ['notes-' + i + '.txt', 'notes-' + i + '.md']) {
      assert.equal(fl.lineOf(put(name, k + '\nmore\n')), '', 'a key-shaped first line was shown for ' + name + ': ' + k.slice(0, 12));
    }
    assert.equal(fl.lineOf(put('h-' + i + '.md', '# ' + k + '\n')), '', 'a key-shaped heading was shown');
  });
  // CONTROL: the same read shows an ordinary heading and first line, and the key files were readable text.
  assert.equal(fl.lineOf(put('plan.md', '# The spring plan\n')), 'The spring plan');
  assert.equal(fl.lineOf(put('plan.txt', 'What the three vendors charge\n')), 'What the three vendors charge');
  assert.equal(fl.lineOfText('notes-0.txt', KEYS[0] + '\n'), KEYS[0], 'CONTROL: the line was there to be shown; the redactor is what refused it');
  // The email is a shape only the redactor knows (the line's own rules catch the keys before it is asked).
  assert.equal(fl.lineOf(put('open.txt', KEYS[5] + '\n'), { redactor: { redactText: (x) => x } }), KEYS[5], 'CONTROL: with a redactor that changes nothing, it is shown');
  assert.equal(fl.lineOf(put('open2.txt', KEYS[5] + '\n')), '', 'and with the real one it is not');
  // A redactor that cannot be used shows no line at all.
  assert.equal(fl.lineOf(put('plan2.md', '# The spring plan\n'), { redactor: null }), '');
  assert.equal(fl.lineOf(put('plan3.md', '# The spring plan\n'), { redactor: { redactText: () => { throw new Error('boom'); } } }), '');
});

test('kosmos#9843: a file whose NAME says it holds a secret has no line, whatever its first line; ordinary names do', () => {
  const d = path.join(SB, 'secretnames'); fs.mkdirSync(d, { recursive: true });
  for (const name of ['creds.txt', 'auth.txt', 'logins.md', 'pw.txt', 'wallet.txt', 'seed-phrase.md', 'mnemonic.txt', 'recovery-codes.txt', '2fa.md', 'sshkey.txt', 'accesskey.txt', 'keychain.txt', 'netrc.txt', 'cookies.txt', 'api-key-findings.md', 'keys-to-prod.txt', 'keys to the server.txt', 'key-to-staging.md', 'key-numbers.txt', 'Key_Dates_and_Pins.txt', 'key1.txt', 'secrets.txt', 'api-token.md', 'API_KEYS.txt', 'passwords.md', 'my-credentials.txt', 'prod.env.txt', 'keys.md', 'private-key.txt', 'id_rsa.txt', 'Client Secret.md']) {
    const f = path.join(d, name); fs.writeFileSync(f, 'An innocent heading\n');
    assert.equal(fl.lineOf(f), '', name + ' showed a line');
  }
  for (const name of ['keynote-outline.md', 'monkey-business.txt', 'environment-report.md', 'key-findings.md', 'key decisions.md', 'author-notes.md', 'seedling-care.md', 'plan.md']) {
    const f = path.join(d, name); fs.writeFileSync(f, 'An innocent heading\n');
    assert.equal(fl.lineOf(f), 'An innocent heading', 'CONTROL: ' + name + ' lost its line');
  }
});

test('kosmos#9843 review 5: what the diagnostics redactor lets through is not shown either; ordinary first lines are', () => {
  const crypto = require('node:crypto');
  const HIDDEN = [
    crypto.randomBytes(16).toString('hex'), crypto.randomBytes(32).toString('hex').toUpperCase(), 'private key ' + crypto.randomBytes(32).toString('hex'),
    'Wallet signing key ' + crypto.randomBytes(32).toString('hex'), crypto.randomBytes(12).toString('base64').replace(/[0-9]/, 'x') + '7', 'JBSWY3DPEHPK3PXP',
    'pw: hunter', 'pass: abc', 'pwd=abc', 'password hunter22', 'token ab12cd34ef', 'API key ab12cd34ef56gh78ij90klmn', 'login: admin / hunter',
    'admin:hunter2', 'gmail: hunter2!', 'curl -u admin:pa55word https://x.example', 'machine github.com login me password abcdefghijklmnopqrst', 'admin:$apr1$abc$def',
    'abandon ability able about above absent absorb abstract absurd abuse access accident',
    'see ' + 'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  ];
  for (const x of HIDDEN) {
    assert.equal(fl.shownLine('notes.txt', x), '', 'shown: ' + x.slice(0, 24));
    assert.equal(fl.shownLine('notes.md', fl.lineOfText('notes.md', '# ' + x + '\n')), '', 'shown as a heading: ' + x.slice(0, 24));
  }
  // Review 6: rules nothing else covers, each with a fixture only it catches.
  for (const x of ['deadbeefcafefacefeed', 'aB3d-Ef5g-Hj7k-Lm9n-Pq2r', 'my password is hunter', '3f9a 1c7b 22d0 9e4f 5a6b 7c8d', '4111 1111 1111 1111', 'aa:bb:cc:dd:ee:ff:00:11']) {
    assert.equal(fl.shownLine('notes.txt', x), '', 'shown: ' + x);
  }
  // A seed phrase however it is written down, and cut at 120 characters.
  const WORDS = 'abandon ability able about above absent absorb abstract absurd abuse access accident'.split(' ');
  for (const x of [WORDS.join(' ').toUpperCase(), WORDS.map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), WORDS.join(', '), WORDS.map((w, i) => (i + 1) + '. ' + w).join(' '),
    'Seed: ' + WORDS.join(' '), 'Recovery phrase: ' + WORDS.join(' '), 'Wallet words: ' + WORDS.join(' ')]) {
    assert.equal(fl.shownLine('notes.txt', fl.lineOfText('notes.txt', x + '\n')), '', 'a seed phrase shown: ' + x.slice(0, 28));
  }
  const seed24 = WORDS.join(' ') + ' acid acoustic acquire across act action actor actress actual adapt add addict';
  const cut = fl.lineOfText('w.txt', seed24 + '\n');
  assert.ok(cut.endsWith('\u2026') && cut.length <= 120, 'fixture: the phrase was not cut');
  assert.equal(fl.shownLine('w.txt', cut), '');
  // A key with an invisible character inside it: tidying removes the character, so the key is one run again.
  const split = fl.lineOfText('n.txt', 'Qx7' + 'A1b2C3d4' + '\u200b' + 'E5f6G7h8I9j0' + '\n');
  assert.equal(split.includes(' '), false, 'the invisible character became a space, which splits a key in two harmless halves');
  assert.equal(fl.shownLine('n.txt', split), '');
  assert.equal(fl.shownLine('n.txt', 'x'.repeat(200)), '', 'an uncut line is never shown');
  // Review 7: removing an invisible character must not join two halves into a new invisible one (a tag character).
  const TAG = /[\u{e0000}-\u{e007f}]/u;
  const rebuilt = fl.lineOfText('t.html', '<title>Plan&#xdb40;&#x200b;&#xdc41;&#xdb40;&#x200b;&#x200b;&#xdc42;</title>');
  assert.equal(TAG.test(rebuilt), false, 'a tag character was rebuilt: ' + [...rebuilt].map((c) => c.codePointAt(0).toString(16)).join(' '));
  assert.ok(rebuilt.startsWith('Plan'), 'CONTROL: the title was read: ' + JSON.stringify(rebuilt));
  assert.equal(TAG.test(fl.lineOfText('t.html', '<title>Plan&#xE0041;</title>')), false);
  assert.equal(fl.lineOfText('t.txt', 'Pl' + '\u200b' + 'an' + '\u200b\n'), 'Plan', 'CONTROL: an ordinary invisible character is simply removed');
  // CONTROL: ordinary lines, digits and colons included, are shown whole.
  for (const x of ['Spring catalogue: the plan, the dates and who does what', 'Key findings from the vendor review', 'Password policy', 'API key rotation runbook',
    'Commit 3f9a1c7 broke the build', 'Meeting notes 2026-12-03', 'Release 0.8.44: what changed', 'Q3 budget: 12,000 for print', 'Step 2: review the quotes',
    'Date: 2026-12-03', 'Updated 2026-12-03 20:15:42', 'Architecture 2026', 'Key/value store design', 'Pass/fail criteria', 'Standup at 10:30', 'Session 2026-12-03 20:15', 'Password policy for the team',
    'notes from the call with the printer about the spring catalogue and the launch dates']) {
    assert.equal(fl.shownLine('notes.txt', x), x, 'an ordinary line lost: ' + x);
  }
});
