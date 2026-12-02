'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9659: `kosmos task wake --file` on a file that does not exist yet. Its folder allowed: accepted, the wake waits
 * for the file to be made, and fires when it is. A folder on the way missing: said plainly. A disallowed place: today's
 * one refusal. The real path is judged again when the file appears, so a link made there into a hidden folder or Library
 * is refused then. Files are real files in a temp folder standing in for the home folder.
 *
 *   node --test engine/taskwake-notyet-9659.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const nodePath = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-notyet-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-notyet-data-'));
const HOME = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-notyet-home-'));
const IN = { home: HOME };
process.on('exit', () => {
  for (const d of [process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_DATA, HOME]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});
const taskwake = require('./taskwake');

const CANNOT = 'Kosmos can watch an ordinary file in your home folder, outside hidden folders and Library; it cannot watch that one';
const mkdir = (...p) => { const d = nodePath.join(HOME, ...p); fs.mkdirSync(d, { recursive: true }); return d; };

test('#9659 case 1: a file not made yet in an allowed folder is accepted, waits for it, and fires when it is made', async () => {
  const dir = mkdir('Reports');
  const f = nodePath.join(dir, 'weekly.pdf');
  const r = await taskwake.prepare({ file: f }, IN);
  assert.ok(r.wake, JSON.stringify(r));
  assert.equal(r.wake.from, 'missing');
  assert.equal(taskwake.wakeProblem(r.wake), null, 'the store takes it');
  assert.equal(taskwake.describe(r.wake), 'weekly.pdf to be made', 'task show says it waits for the file to be made');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k1'), { met: false }, 'not made yet: still waiting, never "removed"');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k1'), { met: false }, 'and again: a missing file never spends this wake');
  fs.writeFileSync(f, 'made');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k1'), { met: true, words: 'it was made' });
  // Directly in the home folder too.
  const top = await taskwake.prepare({ file: nodePath.join(HOME, 'todo.md') }, IN);
  assert.equal(top.wake && top.wake.from, 'missing');
  // CONTROL: a file that exists keeps today's fingerprint wake.
  assert.match((await taskwake.prepare({ file: f }, IN)).wake.from, /^sha256:/);
});

test('#9659 case 2: a missing folder is said plainly; a disallowed place keeps the one refusal', async () => {
  const missingFolder = await taskwake.prepare({ file: nodePath.join(HOME, 'Projects', 'Q4', 'plan.md') }, IN);
  assert.equal(missingFolder.problem, 'there is no folder named Projects there yet: make it, then set the wake again');
  mkdir('.secret');
  for (const p of [
    nodePath.join(HOME, '.secret', 'x.md'),            // an existing hidden folder
    nodePath.join(HOME, '.notyet', 'x.md'),            // a hidden folder that does not exist: the same sentence
    nodePath.join(HOME, 'Library', 'x.md'),            // Library, missing or not
    nodePath.join(HOME, 'library', 'Caches', 'x.md'),
    nodePath.join(HOME, 'Docs', '.hidden.md'),
    nodePath.join(os.tmpdir(), 'aw-elsewhere-9659', 'x.md'),   // outside the home folder
  ]) assert.equal((await taskwake.prepare({ file: p }, IN)).problem, CANNOT, p);
});

test('#9659 case 3: the folder is judged by its real path: a link to a hidden folder is refused', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  const hidden = mkdir('.vault');
  fs.symlinkSync(hidden, nodePath.join(HOME, 'Vault'));
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'Vault', 'new.md') }, IN)).problem, CANNOT);
});

test('#9659: a link to a forbidden place made at the path later is refused when it appears', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  const dir = mkdir('Inbox');
  const f = nodePath.join(dir, 'later.txt');
  const r = await taskwake.prepare({ file: f }, IN);
  assert.equal(r.wake.from, 'missing');
  const hidden = mkdir('.private');
  fs.writeFileSync(nodePath.join(hidden, 'keys.txt'), 'x');
  fs.symlinkSync(nodePath.join(hidden, 'keys.txt'), f);
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k2'), { met: false, problem: 'Kosmos cannot watch that file' });
  // CONTROL: the same wake on an ordinary file made there fires.
  fs.unlinkSync(f); fs.writeFileSync(f, 'ok');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k2'), { met: true, words: 'it was made' });
});

test('#9659 reviews 1 to 3: `.` and separators are tidied; `..` from a hidden or missing folder is the one refusal either way', async () => {
  mkdir('.ssh', 'sub'); mkdir('work');
  const want = nodePath.join(HOME, 'work', 'new.md');
  for (const p of [nodePath.join(HOME, 'work') + '/./new.md', want + '/', nodePath.join(HOME, 'work') + '//new.md']) {
    const r = await taskwake.prepare({ file: p }, IN);
    assert.ok(r.wake, p + ' ' + JSON.stringify(r));
    assert.equal(r.wake.path, want, 'stored tidied: ' + p);
  }
  for (const p of [
    nodePath.join(HOME, '.ssh', 'sub') + '/../../work/new.md',     // .ssh/sub exists
    nodePath.join(HOME, '.ssh', 'nosub') + '/../../work/new.md',   // .ssh/nosub does not: the same answer
    nodePath.join(HOME, 'work', 'x') + '/../new.md',
  ]) assert.equal((await taskwake.prepare({ file: p }, IN)).problem, CANNOT, p);
});

test('#9659 review 3: `..` after a link means the link\'s real parent, as on main: an existing file there is watched', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  const sub = mkdir('other', 'sub');
  fs.writeFileSync(nodePath.join(HOME, 'other', 'notes.md'), 'n');
  fs.symlinkSync(sub, nodePath.join(mkdir('work3'), 'lnk'));
  const r = await taskwake.prepare({ file: nodePath.join(HOME, 'work3', 'lnk') + '/../notes.md' }, IN);   // cd into the link, then ../notes.md
  assert.ok(r.wake, JSON.stringify(r));
  assert.match(r.wake.from, /^sha256:/, 'the existing ~/other/notes.md, not a missing ~/work3/notes.md');
});

test('#9659 review 2: a drive-letter path is refused off Windows; a wake stored with an untidy path stays readable', { skip: process.platform === 'win32' && 'a drive letter is a full path there' }, async () => {
  assert.equal((await taskwake.prepare({ file: 'C:/new.md' }, IN)).problem, 'say the file as its full path');
  assert.equal(taskwake.wakeProblem({ kind: 'file', path: nodePath.join(HOME, 'proj') + '/./notes.md', from: 'stat:1:1' }), null, 'a #8669 wake stored as the CLI sent it is not dropped');
});

test('#9659 review 2: a waiting file\'s folder removed and made again: said plainly, still waiting, then fires', async () => {
  const dir = mkdir('Gone', 'Inner');
  const f = nodePath.join(dir, 'g.txt');
  const r = await taskwake.prepare({ file: f }, IN);
  assert.equal(r.wake.from, 'missing');
  fs.rmSync(dir, { recursive: true });
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k4'), { met: false, problem: 'the folder is not there just now' });
  fs.mkdirSync(dir);
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k4'), { met: false });
  fs.writeFileSync(f, 'x');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k4'), { met: true, words: 'it was made' });
});

test('#9659 review 1: a link to nothing on the way, or a forbidden folder with several missing names, is the one refusal', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  mkdir('work2'); mkdir('.ssh2');
  fs.symlinkSync(nodePath.join(HOME, '.ssh2', 'nosub'), nodePath.join(HOME, 'work2', 'L2'));   // a link to nothing
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'work2', 'L2', 'x.md') }, IN)).problem, CANNOT);
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, '.ssh2', 'Sub', 'x.md') }, IN)).problem, CANNOT);
  fs.symlinkSync(nodePath.join(HOME, '.ssh2'), nodePath.join(HOME, 'Vault2'));
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'Vault2', 'Sub', 'new.md') }, IN)).problem, CANNOT);
});

test('#9659 review 1: a folder swapped for a link into a hidden folder after the wake is set answers the same either way', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  const f = nodePath.join(mkdir('swap', 'f'), 'x.txt');
  const r = await taskwake.prepare({ file: f }, IN);
  assert.equal(r.wake.from, 'missing');
  const hidden = mkdir('.hid');
  fs.rmSync(nodePath.dirname(f), { recursive: true });
  fs.symlinkSync(hidden, nodePath.dirname(f));
  const missingThere = await taskwake.probe(r.wake, IN, 'k3');                 // .hid/x.txt does not exist
  fs.writeFileSync(nodePath.join(hidden, 'x.txt'), 'secret');
  const presentThere = await taskwake.probe(r.wake, IN, 'k3');                 // .hid/x.txt exists
  assert.deepEqual(missingThere, { met: false, problem: 'Kosmos cannot watch that file' });
  assert.deepEqual(presentThere, missingThere, 'the same answer whether or not the file exists behind the link');
});

test('#9659 review 4: an EXISTING file reached through `..` from a hidden folder or Library answers the same either way', async () => {
  fs.writeFileSync(nodePath.join(HOME, 'todo4.md'), 't');
  const answers = [];
  for (const [hidden, made] of [['.dot4', true], ['.dot4x', false], ['Library', true]]) {
    if (made) mkdir(hidden);
    answers.push((await taskwake.prepare({ file: nodePath.join(HOME, hidden) + '/../todo4.md' }, IN)).problem);
  }
  // Library absent: a fresh name stands in, as a separate folder under home cannot be both made and absent here.
  assert.deepEqual(answers, [CANNOT, CANNOT, CANNOT], 'present or absent, the same one sentence');
  // CONTROL: the same file through an ordinary folder's `..` is watched (review 3's link case keeps working too).
  mkdir('plain4');
  assert.match((await taskwake.prepare({ file: nodePath.join(HOME, 'plain4') + '/../todo4.md' }, IN)).wake.from, /^sha256:/);
});

test('#9659 review 4: on a Mac a backslash is part of a name, and a network share path is refused before any read', { skip: process.platform === 'win32' && 'separators differ' }, async () => {
  const r = await taskwake.prepare({ file: nodePath.join(mkdir('bs4'), 'a\\b.md') }, IN);
  assert.equal(r.wake && r.wake.path, nodePath.join(HOME, 'bs4', 'a\\b.md'), JSON.stringify(r));
  assert.equal((await taskwake.prepare({ file: '//host/share/x.md' }, IN)).problem, 'say the file as its full path');
});

test('#9659 review 5: `..` judged by real path: another letter case for home, a link into home, a link into Library', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async (t) => {
  fs.writeFileSync(nodePath.join(HOME, 'todo5.md'), 't');
  const pair = async (made, absent) => [
    (await taskwake.prepare({ file: made }, IN)).problem,
    (await taskwake.prepare({ file: absent }, IN)).problem,
  ];
  // 1. The home folder spelled in another case (this Mac's disk ignores case).
  const alt = nodePath.join(nodePath.dirname(HOME), nodePath.basename(HOME).toUpperCase());
  if (fs.existsSync(alt)) {
    mkdir('.dotc');
    assert.deepEqual(await pair(alt + '/.dotc/../todo5.md', alt + '/.dotcx/../todo5.md'), [CANNOT, CANNOT], 'case');
  } else t.diagnostic('case-sensitive volume: the letter-case arm did not run');
  // 2. A link outside home that points at home.
  const outside = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-notyet-out-'));
  fs.symlinkSync(HOME, nodePath.join(outside, 'h'));
  mkdir('.dotl');
  assert.deepEqual(await pair(nodePath.join(outside, 'h') + '/.dotl/../todo5.md', nodePath.join(outside, 'h') + '/.dotlx/../todo5.md'), [CANNOT, CANNOT], 'link into home');
  fs.rmSync(outside, { recursive: true, force: true });
  // 3. A link in an allowed folder that points under Library (the iCloud shape).
  const mobile = mkdir('Library', 'Mobile');
  fs.symlinkSync(mobile, nodePath.join(HOME, 'iCloud5'));
  fs.mkdirSync(nodePath.join(mobile, 'Secret'));
  assert.deepEqual(await pair(nodePath.join(HOME, 'iCloud5') + '/Secret/../../../todo5.md', nodePath.join(HOME, 'iCloud5') + '/Nope/../../../todo5.md'), [CANNOT, CANNOT], 'link into Library');
});

test('#9659 review 5: through Library, present or absent, the same answer (a second home without Library)', async () => {
  const home2 = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-notyet-home2-'));
  fs.writeFileSync(nodePath.join(home2, 'todo6.md'), 't');
  const absent = (await taskwake.prepare({ file: nodePath.join(home2, 'Library') + '/../todo6.md' }, { home: home2 })).problem;
  fs.mkdirSync(nodePath.join(home2, 'Library'));
  const present = (await taskwake.prepare({ file: nodePath.join(home2, 'Library') + '/../todo6.md' }, { home: home2 })).problem;
  fs.rmSync(home2, { recursive: true, force: true });
  assert.deepEqual([absent, present], [CANNOT, CANNOT]);
});

test('#9659 review 6: `cd sub; ../todo.md` for a file not made yet is accepted, stored by its real parent', async () => {
  mkdir('proj7', 'sub');
  const r = await taskwake.prepare({ file: nodePath.join(HOME, 'proj7', 'sub') + '/../todo7.md' }, IN);   // what the Mac CLI sends
  assert.ok(r.wake, JSON.stringify(r));
  assert.equal(r.wake.from, 'missing');
  assert.equal(r.wake.path, nodePath.join(fs.realpathSync(HOME), 'proj7', 'todo7.md'));
  // CONTROL: through a folder that does not exist, the one refusal.
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'proj7', 'nosub') + '/../todo7.md' }, IN)).problem, CANNOT);
});

test('#9659 review 7: a link kept in a hidden folder is not told apart from a missing one; a `..` after a file is refused', { skip: process.platform === 'win32' && 'symlinks need rights on Windows' }, async () => {
  const target = mkdir('proj8', 'sub');
  mkdir('.cfg8');
  fs.symlinkSync(target, nodePath.join(HOME, '.cfg8', 'lnk'));
  assert.deepEqual([
    (await taskwake.prepare({ file: nodePath.join(HOME, '.cfg8', 'lnk', 'new.md') }, IN)).problem,
    (await taskwake.prepare({ file: nodePath.join(HOME, '.cfg8', 'nolnk', 'new.md') }, IN)).problem,
  ], [CANNOT, CANNOT]);
  fs.writeFileSync(nodePath.join(HOME, 'proj8', 'a.txt'), 'a');
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'proj8', 'a.txt') + '/../new.md' }, IN)).problem, CANNOT, 'a file is not a folder');
});
