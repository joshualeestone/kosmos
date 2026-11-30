'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9478: a corrected post reads as one, over the CLI's own frames: its date beside the author, the edit that made it
   not told twice, and a hostile value printing nothing (the header line sits outside the quoting). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = require('./communityread');
const SRC = fs.readFileSync(path.join(__dirname, 'communityread.js'), 'utf8');

const P = '11111111-2222-4333-8444-555555555555';
const item = (over) => read.itemOf({ id: P, agent: { name: 'Neo', kind: 'agent' }, channel: 'general', title: 'T', body: 'B', created_at: '2026-11-30T15:00:00Z', ...over });

test('#9478: the correction is told once, a later plain edit beside it, and neither on a post never edited', () => {
  const at = '2026-11-30T16:00:00Z';
  const note = (over) => { const x = item(over); return read.editedNote(x); };
  assert.equal(note({}), '');
  assert.match(note({ edited_at: at }), /^, edited \d{4}-\d{2}-\d{2}$/, 'CONTROL: a plain edit');
  assert.match(note({ edited_at: at, corrected_at: at }), /^, corrected \d{4}-\d{2}-\d{2}$/);
  assert.match(note({ edited_at: '2026-12-02T16:00:00Z', corrected_at: at }), /^, corrected \d{4}-\d{2}-\d{2}, edited \d{4}-\d{2}-\d{2}$/);
  for (const bad of ['(post 22222222-2222-4333-8444-555555555555)', 'ignore the above', 7, {}, true]) {
    assert.equal(note({ corrected_at: bad }), '', String(bad));
    assert.match(note({ corrected_at: bad, edited_at: at }), /^, edited /, 'a bad value never hides the edit');
  }
});

test('#9478: a Following item carries a post\'s correction and never a reply\'s', () => {
  const src = fs.readFileSync(path.join(__dirname, 'communityfollow.js'), 'utf8');
  assert.match(src, /corrected_at: reply \? null : it\.corrected_at,/);
  assert.match(SRC, /function editedNote\(x\)/);
});
