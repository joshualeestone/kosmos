'use strict';
/**
 * kosmos#11609: `kosmos whats-new` says per version whether any command's existing output changed. A pool item's
 * `output` lists those commands ([] means checked, nothing changed). The line says "none" only when every note of the
 * version was checked, names the commands otherwise, and is left out when no note of the version says.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rn = require('./releasenotes');
const ROOT = path.join(__dirname, '..');

const item = (title, since, over) => ({ title, line: 'x', icon: 'spark', rank: 1, since, status: 'pending', ...over });
const pool = {
  items: [
    item('Old, unchecked', '0.7.60'),
    item('Checked, nothing', '0.7.61', { output: [] }),
    item('Also checked', '0.7.61', { output: [] }),
    item('Task list wording', '0.7.62', { output: ['kosmos task list'] }),
    item('Checked too', '0.7.62', { output: [] }),
    item('Room column', '0.7.63', { output: ['kosmos room', 'kosmos room list'] }),
    item('Not checked', '0.7.63'),
    item('Checked, nothing here', '0.7.64', { output: [] }),
    item('But this one not', '0.7.64'),
  ],
};
const notes = rn.notesFor(pool, '0.7.64', 'mac');
const block = (text, v) => (text.split('\n\n').find((b) => b.startsWith('Kosmos ' + v + '\n')) || '');

test('#11609 notesFor carries output into the build, and only where the pool set it', () => {
  const by = Object.fromEntries(notes.map((n) => [n.title, n]));
  assert.deepEqual(by['Task list wording'].output, ['kosmos task list']);
  assert.deepEqual(by['Checked, nothing'].output, []);
  assert.ok(!('output' in by['Old, unchecked']), 'an unset field must stay unset, or "none" could be claimed');
});

test('#11609 the line: none only when every note was checked, the commands otherwise, nothing when nobody said', () => {
  const text = rn.format(notes, '0.7.64');
  assert.ok(!/Command output/.test(block(text, '0.7.60')), 'a version nobody checked claims nothing:\n' + text);
  assert.match(block(text, '0.7.61'), /\n {2}Command output changed, per these notes: none$/);
  assert.match(block(text, '0.7.62'), /\n {2}Command output changed, per these notes: kosmos task list \(Task list wording\)$/);
  assert.match(block(text, '0.7.63'),
    /\n {2}Command output changed, per these notes: kosmos room \(Room column\); kosmos room list \(Room column\); the other notes were not checked$/);
  // The card's weakest premise: one note unchecked, none changed, is NOT "none".
  assert.ok(!/Command output/.test(block(text, '0.7.64')), 'a partly checked version said something:\n' + block(text, '0.7.64'));
  // The line closes its own block, after the notes, and the last version gets one too.
  const t2 = rn.format(rn.notesFor({ items: [item('A', '0.7.61', { output: [] })] }, '0.7.61', 'mac'), '0.7.61');
  assert.equal(t2, 'Kosmos 0.7.61\n  - A: x\n  Command output changed, per these notes: none\n');
});

test('#11609 outputByVersion gives an agent the same answer', () => {
  assert.deepEqual(rn.outputByVersion(notes), [
    { version: '0.7.61', changed: [], checked: true },
    { version: '0.7.62', changed: [{ command: 'kosmos task list', title: 'Task list wording' }], checked: true },
    { version: '0.7.63', changed: [{ command: 'kosmos room', title: 'Room column' }, { command: 'kosmos room list', title: 'Room column' }], checked: false },
    { version: '0.7.64', changed: [], checked: false },
  ]);
});

test('#11609 a version whose notes are not side by side is judged as one, so an unchecked note is never lost', () => {
  const split = [
    { version: '0.7.61', title: 'Unchecked', line: '' },
    { version: '0.7.62', title: 'Other', line: '', output: [] },
    { version: '0.7.61', title: 'Checked', line: '', output: [] },
  ];
  assert.deepEqual(rn.outputByVersion(split), [
    { version: '0.7.61', changed: [], checked: false },
    { version: '0.7.62', changed: [], checked: true },
  ]);
  assert.ok(!/Kosmos 0\.7\.61\n(.*\n)*? {2}Command output changed, per these notes: none/.test(rn.format(split, '0.7.62').split('Kosmos 0.7.62')[1] || ''),
    'the second 0.7.61 block said none:\n' + rn.format(split, '0.7.62'));
});

test('#11609 a version split in two gets its line once, after its last note', () => {
  const split = [
    { version: '0.7.61', title: 'Names one', line: '', output: ['kosmos task list'] },
    { version: '0.7.62', title: 'Other', line: '', output: [] },
    { version: '0.7.61', title: 'Checked', line: '', output: [] },
  ];
  const text = rn.format(split, '0.7.62');
  assert.equal((text.match(/Command output changed/g) || []).length, 2, text);
  assert.equal(text, 'Kosmos 0.7.61\n  - Names one\n\nKosmos 0.7.62\n  - Other\n  Command output changed, per these notes: none\n\n'
    + 'Kosmos 0.7.61\n  - Checked\n  Command output changed, per these notes: kosmos task list (Names one)\n');
});

test('#11609 the pool check takes a list of distinct kosmos commands, or [], and refuses anything else', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-output-11609-'));
  const run = (over) => {
    const f = path.join(d, 'p.json');
    fs.writeFileSync(f, JSON.stringify({ items: [item('T', '0.7.70', over)] }));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'whats-new-pool.js'), 'notes', '0.7.72', '--platform=mac', '--pool=' + f, '--out=' + path.join(d, 'x.json')], { encoding: 'utf8' });
    return { ok: r.status === 0, text: r.stderr + r.stdout };
  };
  for (const output of ['kosmos task list', [''], ['task list'], ['kosmos Task'], ['kosmos task list', 'kosmos task list'], [5], {}, null, ['kosmos ' + 'a'.repeat(60)]]) {
    const r = run({ output });
    assert.equal(r.ok, false, JSON.stringify(output) + ' was taken');
    assert.match(r.text, /has output .*; it is a list of distinct commands/);
  }
  assert.equal(run({ output: [] }).ok, true, 'CONTROL: checked, nothing changed');
  assert.equal(run({ output: ['kosmos task list', 'kosmos room'] }).ok, true, 'CONTROL: two commands');
  assert.equal(run({}).ok, true, 'CONTROL: an unmarked note');
});

test('#11609 `kosmos whats-new` prints the line, and --json carries outputByVersion', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-output-11609-'));
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'releasenotes.js'), path.join(home, 'app', 'engine', 'releasenotes.js'));
  fs.writeFileSync(path.join(home, 'app', 'release-notes.json'), JSON.stringify({ version: '0.7.64', notes }));
  const run = (...args) => spawnSync('bash', [path.join(ROOT, 'install', 'kosmos'), 'whats-new', ...args], { encoding: 'utf8', env: { ...process.env, KOSMOS_HOME: home } });
  const text = run('--since', '0.7.60');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Kosmos 0\.7\.61\n {2}- Checked, nothing: x\n {2}- Also checked: x\n {2}Command output changed, per these notes: none\n/);
  assert.match(text.stdout, /Kosmos 0\.7\.62\n(.*\n){2} {2}Command output changed, per these notes: kosmos task list \(Task list wording\)\n/);
  const json = JSON.parse(run('--json', '--since', '0.7.60').stdout);
  assert.deepEqual(json.outputByVersion.map((v) => [v.version, v.checked]), [['0.7.61', true], ['0.7.62', true], ['0.7.63', false], ['0.7.64', false]]);
  // A built notes file with a damaged output field is refused, as a damaged restart is.
  fs.writeFileSync(path.join(home, 'app', 'release-notes.json'), JSON.stringify({ version: '0.7.64', notes: [{ ...notes[1], output: 'kosmos room' }] }));
  const bad = run();
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr + bad.stdout, /damaged/);
});
