'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11912: engine/boardopen.js keeps only the latest time the person's board was on their screen: one file,
   overwritten, never a history; a time under a minute old is not rewritten, and a clock set back never moves it back.

     node --test engine/boardopen-11912.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-boardopen-unit-11912-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const boardopen = require('./boardopen');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const T0 = Date.parse('2026-12-27T20:00:00.000Z');
const reset = () => { try { fs.unlinkSync(boardopen.openFile()); } catch { /* none */ } };

test('nothing recorded reads null; a record reads back', () => {
  reset();
  assert.equal(boardopen.openAt(), null);
  assert.equal(boardopen.markOpen(T0), '2026-12-27T20:00:00.000Z');
  assert.equal(boardopen.openAt(), '2026-12-27T20:00:00.000Z');
  assert.ok(boardopen.openFile().startsWith(process.env.AGENT_WORKFORCE_DATA), 'under the data folder');
});

test('only the latest time is kept: the file holds one time, no history', () => {
  reset();
  boardopen.markOpen(T0);
  boardopen.markOpen(T0 + 5 * 60 * 1000);
  boardopen.markOpen(T0 + 10 * 60 * 1000);
  assert.deepEqual(JSON.parse(fs.readFileSync(boardopen.openFile(), 'utf8')), { at: '2026-12-27T20:10:00.000Z' });
  const left = fs.readdirSync(path.dirname(boardopen.openFile())).filter((f) => f.startsWith('board-open'));
  assert.deepEqual(left, ['board-open.json'], 'no temp file or second file left');
});

test('under a minute later keeps the time; a minute later moves it; an earlier time never moves it back', () => {
  reset();
  boardopen.markOpen(T0);
  assert.equal(boardopen.markOpen(T0 + 59 * 1000), '2026-12-27T20:00:00.000Z', 'under a minute: kept');
  assert.equal(boardopen.markOpen(T0 - 60 * 60 * 1000), '2026-12-27T20:00:00.000Z', 'a clock set back: kept');
  assert.equal(boardopen.markOpen(T0 + 60 * 1000), '2026-12-27T20:01:00.000Z', 'control: a minute later moves it');
});

test('an unreadable file reads null and is replaced by the next open', () => {
  reset();
  fs.mkdirSync(path.dirname(boardopen.openFile()), { recursive: true });
  fs.writeFileSync(boardopen.openFile(), 'not json');
  assert.equal(boardopen.openAt(), null);
  assert.equal(boardopen.markOpen(T0), '2026-12-27T20:00:00.000Z');
  assert.equal(boardopen.markOpen('soon'), null, 'a time that is not a time records nothing');
});
