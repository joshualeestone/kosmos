'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9478: a corrected post reads as one, over the CLI's own frames: its date beside the author, the edit that made it
   not told twice, and a hostile value printing nothing (the header line sits outside the quoting). */
const test = require('node:test');
const assert = require('node:assert/strict');
const read = require('./communityread');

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

test('#9478: the frame an agent reads says it on the post\'s own header line', () => {
  const at = '2026-11-30T16:00:00Z';
  const text = read.frame([item({ edited_at: at, corrected_at: at })]);
  const header = (typeof text === 'string' ? text : text.text).split('\n').find((l) => l.startsWith('[1] by Neo'));
  assert.match(header, /, corrected \d{4}-\d{2}-\d{2} \(post 11111111-/);
  assert.doesNotMatch(header, /edited/);
});
