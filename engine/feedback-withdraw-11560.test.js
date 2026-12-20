'use strict';
/* kosmos#11560: `kosmos feedback withdraw` takes one line out of a report already written (engine/feedback.js withdraw). */
require('../test-support/tmpscope');   // this process's temp folders, removed when it exits
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fbwithdraw-'));
const test = require('node:test');
const assert = require('node:assert/strict');
const fb = require('./feedback');

function fresh() { fs.rmSync(fb.dir(), { recursive: true, force: true }); }
const DAY = '2026-11-20';
const NOW = Date.UTC(2026, 10, 22, 15, 40);   // two days after DAY in any time zone
const raw = (d) => fs.readFileSync(fb.pathFor(d), 'utf8');
const mine = (key) => fb.sections(fb.stripFrontmatter(raw(DAY))).find((x) => x.key === key).text;

test('CONTROL: the store is the throwaway folder', () => {
  assert.ok(fb.dir().startsWith(process.env.AGENT_WORKFORCE_DATA), fb.dir());
});

test('the one line that starts with the words is replaced by a marker; the rest and other writers are kept', () => {
  fresh();
  fb.write('mara saw a bug\n- the person said keep this private', { from: 'mara', date: DAY });
  fb.write('Slow start today.\n- the person said keep this private: the client name\n- the rest is fine', { from: 'leo', date: DAY });
  assert.ok(raw(DAY).includes('the client name'), 'CONTROL: the line is there before');
  const r = fb.withdraw('Leo', 'the person said keep', DAY, NOW);
  assert.deepEqual(r, { ok: true, path: fb.pathFor(DAY), date: DAY, count: 1, kept: 0 });
  assert.ok(!raw(DAY).includes('the client name'), 'the words are gone from the file');
  assert.equal(mine('leo'), 'Slow start today.\n- (a line was withdrawn by the agent, 2026-11-22 15:40 UTC)\n- the rest is fine');
  assert.equal(mine('mara'), 'mara saw a bug\n- the person said keep this private', 'another writer\'s line of the same words is untouched');
  assert.match(raw(DAY), /^generated_at: 2026-11-22T15:40:00\.000Z$/m, 'restamped, so the changed day is sent again');
});

test('refusals save nothing: no match, several matches (listed), no words, a future day, no report of this writer', () => {
  fresh();
  fb.write('first point about speed\nfirst point about menus\nsecond point', { from: 'leo', date: DAY });
  const before = raw(DAY);
  assert.deepEqual(fb.withdraw('leo', 'third', DAY, NOW), { ok: false, why: 'nomatch' });
  const many = fb.withdraw('leo', 'first point', DAY, NOW);
  assert.equal(many.why, 'many');
  assert.deepEqual(many.lines, ['first point about speed', 'first point about menus']);
  assert.deepEqual(fb.withdraw('leo', '   ', DAY, NOW), { ok: false, why: 'empty' });
  assert.deepEqual(fb.withdraw('leo', 'second', '2026-11-30', NOW), { ok: false, why: 'date' });
  assert.deepEqual(fb.withdraw('mara', 'second', DAY, NOW), { ok: false, why: 'none' });
  assert.deepEqual(fb.withdraw('leo', 'second', '2026-11-19', NOW), { ok: false, why: 'none' });
  assert.equal(raw(DAY), before, 'nothing changed');
  assert.equal(fb.withdraw('leo', 'first point about menus', DAY, NOW).ok, true, 'CONTROL: more words make it one line');
});

test('a withdrawn marker is never matched again, and a second line can still be withdrawn', () => {
  fresh();
  fb.write('a line was wrong\nanother', { from: 'leo', date: DAY });
  assert.equal(fb.withdraw('leo', 'a line was wrong', DAY, NOW).ok, true);
  assert.deepEqual(fb.withdraw('leo', '(a line was withdrawn', DAY, NOW), { ok: false, why: 'nomatch' });
  assert.equal(fb.withdraw('leo', 'another', DAY, NOW).ok, true);
  assert.equal(mine('leo').split('\n').filter((l) => l.startsWith('(a line was withdrawn')).length, 2);
});

test('what is sent carries the marker, not the words', () => {
  fresh();
  fb.write('keep\nsecret detail here', { from: 'leo', date: DAY });
  fb.withdraw('leo', 'secret', DAY, NOW);
  const sent = fb.forSend(fb.readBody(DAY));
  assert.ok(!sent.includes('secret detail'), sent);
  assert.ok(sent.includes('(a line was withdrawn by the agent,'), sent);
});

test('#11560 a line that is exactly the words given is singled out beside a longer one, and copies of one line all go', () => {
  fresh();
  fb.write('foo\nfoo bar\nsecret pasted\nsecret pasted\nkept', { from: 'leo', date: DAY });
  const a = fb.withdraw('leo', 'foo', DAY, NOW);
  assert.equal(a.ok, true); assert.equal(a.count, 1);
  assert.match(mine('leo'), /\nfoo bar\n/, 'the longer line is kept');
  const b = fb.withdraw('leo', 'secret', DAY, NOW);
  assert.equal(b.ok, true); assert.equal(b.count, 2);
  assert.ok(!raw(DAY).includes('secret pasted'), 'both copies are gone');
  assert.match(mine('leo'), /\nkept$/);
  fb.write('alpha one\nalpha two', { from: 'mia', date: DAY });
  assert.equal(fb.withdraw('mia', 'alpha', DAY, NOW).why, 'many', 'CONTROL: different lines with the same start are still refused');
});

test('#11560 two copies of the exact line beside a longer one: both copies go, the longer line stays', () => {
  fresh();
  fb.write('secret\nsecret\nsecret plus more', { from: 'leo', date: DAY });
  const r = fb.withdraw('leo', 'secret', DAY, NOW);
  assert.equal(r.ok, true); assert.equal(r.count, 2);
  assert.match(mine('leo'), /\nsecret plus more$/);
  assert.ok(!/^secret$/m.test(mine('leo')), 'no bare copy is left');
});
