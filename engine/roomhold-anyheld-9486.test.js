'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9486: the board's minute sweep asks roomhold.anyHeld() before it takes a whole-board snapshot for
 * flushReleased, which tells nothing unless some member holds a post.
 *
 *   node --test engine/roomhold-anyheld-9486.test.js
 */
const os = require('node:os');
const path = require('node:path');
const SANDBOX = path.join(os.tmpdir(), 'kosmos-roomhold-anyheld-9486-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
delete process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const roomhold = require('./roomhold');

process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('kosmos#9486: anyHeld is true exactly while some member holds a post', () => {
  fs.rmSync(roomhold.dir(), { recursive: true, force: true });
  assert.equal(roomhold.anyHeld(), false, 'no roomhold directory yet');
  fs.mkdirSync(roomhold.dir(), { recursive: true });
  /* What a board keeps beside the held files, with no post held: told records, a stale cap note, an empty held file. */
  fs.writeFileSync(path.join(roomhold.dir(), 'kim.told.json'), JSON.stringify({ p1: { m1: 1 } }));
  fs.writeFileSync(path.join(roomhold.dir(), 'kim.cap'), JSON.stringify({ p1: ['m1'] }));
  fs.writeFileSync(path.join(roomhold.dir(), 'ann.json'), JSON.stringify({ p1: [] }));
  assert.equal(roomhold.anyHeld(), false, 'told records, a cap note or an empty held file counted as a held post');
  roomhold.hold('kim', 'p1', 'm1');
  assert.deepEqual(roomhold.heldProjects('kim'), ['p1'], 'CONTROL: the post is held');
  assert.equal(roomhold.anyHeld(), true, 'a held post was not seen');
  roomhold.take('kim', 'p1');
  assert.equal(roomhold.anyHeld(), false, 'a post told since still counted');
});

test('kosmos#9486: a roomhold directory that cannot be listed answers true, so the sweep reads as before', () => {
  fs.rmSync(roomhold.dir(), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(roomhold.dir()), { recursive: true });
  fs.writeFileSync(roomhold.dir(), 'not a directory');   // readdir fails with ENOTDIR
  try { assert.equal(roomhold.anyHeld(), true); }
  finally { fs.rmSync(roomhold.dir(), { force: true }); }
});
