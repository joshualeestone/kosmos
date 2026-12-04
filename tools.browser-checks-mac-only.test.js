'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9889: docs/browser-checks/mac-only.txt routes a page check to the macOS pull request job. It must not
   grow or rot silently (Baron's condition 1 on #9889): every line carries a class and a cause citing a card, a
   line naming a check the runner no longer has fails here, and an `untraced` line names a card that will read it,
   not only the card that measured it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const mo = require('./tools/bc-mac-only.js');
const { runnable } = require('./tools/bc-pr-select.js');

const MEASURED = '#9889';
/** Names in the list the runner cannot run (a check renamed or removed since it was listed). */
const unknownNames = (entries, known) => entries.map((e) => e.name).filter((n) => !known.has(n));
/** An `untraced` line must cite a card other than the one that measured it. */
const untracedWithoutCard = (entries) => entries
  .filter((e) => e.cls === 'untraced' && !(e.why.match(/#\d{3,}/g) || []).some((c) => c !== MEASURED))
  .map((e) => e.name);

test('#9889: mac-only.txt parses, is sorted with one line per name, and every name is a check the runner runs', () => {
  const entries = mo.load();
  assert.ok(entries.length >= 1, 'the list is empty, so this test would assert nothing about it');
  const names = entries.map((e) => e.name);
  assert.deepEqual(names, [...names].sort(), 'mac-only.txt is not sorted');
  assert.equal(new Set(names).size, names.length, 'mac-only.txt names a check twice');
  const known = runnable();
  assert.ok(known.size > 100, `runnable() found only ${known.size} checks; the instrument is broken`);
  assert.deepEqual(unknownNames(entries, known), [], 'mac-only.txt names a check tools/browser-checks.sh cannot run');
  assert.deepEqual(untracedWithoutCard(entries), [], 'an untraced line cites no card that will read it');
});

test('#9889: the real-check and untraced rules can fail (controls)', () => {
  const known = runnable();
  const fake = mo.parse('render-no-such-check-9889\tfont\twider (#9889)\n');
  assert.deepEqual(unknownNames(fake, known), ['render-no-such-check-9889']);
  const real = mo.load()[0];
  assert.deepEqual(unknownNames([real], known), [], 'control: a listed name is known');
  assert.deepEqual(untracedWithoutCard(mo.parse('x-1\tuntraced\tred, unread (#9889)\n')), ['x-1']);
  assert.deepEqual(untracedWithoutCard(mo.parse('x-1\tuntraced\tred, unread (#9889, read on #9999)\n')), []);
});

test('#9889: parse refuses a line with no class, an unknown class, no card, or a bad name, naming the line', () => {
  assert.throws(() => mo.parse('# c\nrender-a\tfont\n'), /line 2: want <name><TAB><class><TAB><why>, got 2 field/);
  assert.throws(() => mo.parse('render-a\tslow\twhy (#9889)\n'), /line 1: class "slow" is not one of/);
  assert.throws(() => mo.parse('render-a\tfont\twider than the Mac\n'), /line 1: render-a cites no card/);
  assert.throws(() => mo.parse('Render A\tfont\twhy (#9889)\n'), /line 1: "Render A" is not a check name/);
  // control: a good line and comments parse
  assert.deepEqual(mo.parse('# a comment\n\nrender-a\twebkit\twhy (#9889)\n').map((e) => [e.name, e.cls, e.line]), [['render-a', 'webkit', 3]]);
  assert.equal(mo.parse('render-a\twebkit\twhy (#9889)\r\n')[0].why, 'why (#9889)', 'a CRLF line keeps no \\r in its reason');
});

test('#9889: split keeps order, drops repeats and blanks, and sends only listed names to the Mac', () => {
  const entries = mo.parse('render-m\tfont\tw (#9889)\n');
  assert.deepEqual(mo.split(['render-a', 'render-m', '', 'render-b', 'render-a', 'render-m'], entries),
    { linux: ['render-a', 'render-b'], mac: ['render-m'] });
  assert.deepEqual(mo.split(['render-a'], entries), { linux: ['render-a'], mac: [] });
  assert.throws(() => mo.split(['render-a', 'x\nmac=evil'], entries), /"x\nmac=evil" is not a check name/);
});

test('#9889: the CLI prints linux= and mac= lines for $GITHUB_OUTPUT, splitting space-joined arguments', () => {
  const macName = mo.load()[0].name;
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'bc-mac-only.js'), 'split', `render-url-state ${macName}`, 'render-url-state'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `linux=render-url-state\nmac=${macName}\n`);
  const none = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'bc-mac-only.js'), 'split', 'render-url-state'], { encoding: 'utf8' });
  assert.equal(none.stdout, 'linux=render-url-state\nmac=\n', 'no Mac-only name: mac= is empty, so the macOS job is skipped');
  const bad = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'bc-mac-only.js')], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});
