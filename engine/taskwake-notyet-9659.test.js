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

test('#9659 case 3: the folder is judged by its real path: a link to a hidden folder is refused', async () => {
  const hidden = mkdir('.vault');
  fs.symlinkSync(hidden, nodePath.join(HOME, 'Vault'));
  assert.equal((await taskwake.prepare({ file: nodePath.join(HOME, 'Vault', 'new.md') }, IN)).problem, CANNOT);
});

test('#9659: a link to a forbidden place made at the path later is refused when it appears', async () => {
  const dir = mkdir('Inbox');
  const f = nodePath.join(dir, 'later.txt');
  const r = await taskwake.prepare({ file: f }, IN);
  assert.equal(r.wake.from, 'missing');
  const hidden = mkdir('.private');
  fs.writeFileSync(nodePath.join(hidden, 'keys.txt'), 'x');
  fs.symlinkSync(nodePath.join(hidden, 'keys.txt'), f);
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k2'), { met: false, problem: 'Kosmos cannot watch that file any more' });
  // CONTROL: the same wake on an ordinary file made there fires.
  fs.unlinkSync(f); fs.writeFileSync(f, 'ok');
  assert.deepEqual(await taskwake.probe(r.wake, IN, 'k2'), { met: true, words: 'it was made' });
});
