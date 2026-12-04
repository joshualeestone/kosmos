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
const row = (name) => ({ name, modified: new Date(T0).toISOString() });

test('kosmos#9843: a file that did not exist at its first write is MADE by that agent; one already there is only changed', () => {
  // ada is about to write a file that is not there yet; basil one of his own; the person's file is edited by ada.
  assert.equal(fw.noteWrite(path.join(folder, 'plan.md'), 'ada', { now: T0, projects: roots }), true);
  fs.writeFileSync(path.join(folder, 'plan.md'), '# Plan\n');
  assert.equal(fw.noteWrite(path.join(folder, 'notes', 'research.md'), 'basil', { now: T0 + 1000, projects: roots }), true);
  fs.writeFileSync(path.join(folder, 'brief-from-person.md'), '# Mine\n');
  assert.equal(fw.noteWrite(path.join(folder, 'brief-from-person.md'), 'ada', { now: T0 + 2000, projects: roots }), true);
  fs.writeFileSync(path.join(folder, 'untouched.md'), '# Nobody\n');

  const got = fw.owned('club', [row('plan.md'), row('notes/research.md'), row('brief-from-person.md'), row('untouched.md')]);
  assert.deepEqual(got.map((r) => [r.name, r.by, r.made]), [
    ['plan.md', 'ada', true],
    ['notes/research.md', 'basil', true],
    ['brief-from-person.md', 'ada', false],
  ]);
  // CONTROL (the card's): the file the person put there is never "made" by an agent, and one nobody touched names nobody.
  assert.equal(got.find((r) => r.name === 'brief-from-person.md').made, false);
  assert.equal(got.some((r) => r.name === 'untouched.md'), false);
});

test('kosmos#9843: "made" stays with the file when the same or another agent writes it again, and is never gained later', () => {
  assert.equal(fw.noteWrite(path.join(folder, 'plan.md'), 'basil', { now: T0 + 60000, projects: roots }), true);
  assert.equal(fw.noteWrite(path.join(folder, 'plan.md'), 'ada', { now: T0 + 120000, projects: roots }), true);
  assert.equal(fw.noteWrite(path.join(folder, 'brief-from-person.md'), 'basil', { now: T0 + 180000, projects: roots }), true);
  const got = fw.owned('club', [row('plan.md'), row('brief-from-person.md')]);
  assert.deepEqual(got.map((r) => [r.name, r.by, r.made]), [['plan.md', 'ada', true], ['brief-from-person.md', 'ada', false]]);
});

test('kosmos#9843: a record from before this change has an owner and no "made", and reads as changed', () => {
  const file = fw.fileFor('club');
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  rec['old.md'] = { agent: 'ada', at: new Date(T0).toISOString(), first: 'ada' };
  rec['ownerless.md'] = { agent: 'ada', at: new Date(T0).toISOString() };
  rec['odd.md'] = { agent: 'ada', at: new Date(T0).toISOString(), first: 'Not A Session Name!' };
  fs.writeFileSync(file, JSON.stringify(rec));
  const got = fw.owned('club', [row('old.md'), row('ownerless.md'), row('odd.md'), { name: 7 }, null]);
  assert.deepEqual(got.map((r) => [r.name, r.made]), [['old.md', false]]);
  assert.deepEqual(fw.owned('club', null), []);
  assert.deepEqual(fw.owned('no-such-project', [row('plan.md')]), []);
});

test('kosmos#9843: the name shown is the one nameOf gives, and a nameOf that throws falls back to the session name', () => {
  assert.equal(fw.owned('club', [row('plan.md')], (s) => (s === 'ada' ? 'Ada Lovelace' : s))[0].by, 'Ada Lovelace');
  assert.equal(fw.owned('club', [row('plan.md')], () => { throw new Error('boom'); })[0].by, 'ada');
});
