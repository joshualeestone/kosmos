'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9795: what the auto-balance record sends Settings (engine/autobalance-sweep.js recent()). Settings no longer
 * draws what it would have moved (decision lines) or "was seen working" (works yes), so neither may take one of the
 * RECENT slots; and the last real move is always sent, even when newer lines push it past them (challenge round 1).
 *
 *   node --test engine.autobalance-recent-9795.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sweep = require('./engine/autobalance-sweep');

const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ab-recent-9795-')), sweep.FILE);
const move = (at, agent, outcome = 'changed') => ({ kind: 'move', at, agent, from: '/a', to: '/b', outcome });

test('decisions and works yes take no slot; the move is still sent past ten of them', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'echo'));
  sweep.append(file, { kind: 'works', at: 2000, agent: 'echo', from: '/a', to: '/b', works: 'yes' });
  for (let i = 0; i < 12; i += 1) sweep.append(file, { kind: 'decision', at: 3000 + i, moves: [{ agent: 'ada', from: '/a', to: '/b', why: 'x', kind: 'usage' }], held: [], atRisk: [] });
  const got = sweep.recent(file);
  assert.deepEqual(got.map((l) => l.kind + ':' + l.agent), ['move:echo']);
});

test('a last move older than the newest ten is sent after them, as the oldest', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'old'));
  sweep.append(file, move(1500, 'older-stopped', 'stopped'));
  for (let i = 0; i < 12; i += 1) sweep.append(file, { kind: 'skipped', at: 2000 + i, agent: 'ada', from: '/a', to: '/b' });
  const got = sweep.recent(file);
  assert.equal(got.length, 11);
  assert.deepEqual(got.slice(0, 10).map((l) => l.kind), Array(10).fill('skipped'));
  assert.equal(got[0].at, 2011, 'newest first');
  assert.deepEqual([got[10].kind, got[10].agent], ['move', 'old']);
});

test('a last move already among the ten is not sent again, and an older one is not added', () => {
  /* Challenge round 3: more than ten lines, with a move inside the newest ten and an older one outside them, so the
     guard is what keeps the older one out (without it, eleven lines). */
  const file = fresh();
  sweep.append(file, move(1000, 'older'));
  for (let i = 0; i < 5; i += 1) sweep.append(file, { kind: 'skipped', at: 2000 + i, agent: 'ada', from: '/a', to: '/b' });
  sweep.append(file, move(3000, 'newer'));
  for (let i = 0; i < 6; i += 1) sweep.append(file, { kind: 'skipped', at: 4000 + i, agent: 'bo', from: '/a', to: '/b' });
  const got = sweep.recent(file);
  assert.equal(got.length, 10);
  assert.equal(got.filter((l) => l.kind === 'move').map((l) => l.agent).join(), 'newer');
});

test('CONTROL: with fewer lines than ten, every one is sent once', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'first'));
  for (let i = 0; i < 3; i += 1) sweep.append(file, { kind: 'skipped', at: 2000 + i, agent: 'ada', from: '/a', to: '/b' });
  sweep.append(file, move(3000, 'newest'));
  assert.deepEqual(sweep.recent(file).map((l) => l.agent), ['newest', 'ada', 'ada', 'ada', 'first']);
});

test('works no and not-seen are still sent', () => {
  const file = fresh();
  sweep.append(file, { kind: 'works', at: 1000, agent: 'a', from: '/a', to: '/b', works: 'no' });
  sweep.append(file, { kind: 'works', at: 1001, agent: 'b', from: '/a', to: '/b', works: 'not-seen' });
  assert.deepEqual(sweep.recent(file).map((l) => l.works), ['not-seen', 'no']);
});

test('trimming the record keeps the last real move, as the oldest line (challenge round 6)', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'echo'));
  const lines = [];
  for (let i = 0; i < sweep.KEEP_LINES + 20; i += 1) lines.push({ kind: 'decision', at: 2000 + i, moves: [], held: [], atRisk: [{ from: '/a', kind: 'usage' }] });
  sweep.appendAll(file, lines);
  const kept = sweep.readLines(file);
  assert.equal(kept.length, sweep.KEEP_LINES + 1);
  assert.deepEqual([kept[0].kind, kept[0].agent, kept[0].keptFor], ['move', 'echo', 'settings'], 'the last real move was trimmed away, or not marked as kept for Settings');
  assert.equal(kept[1].at, 2000 + 20, 'otherwise the newest lines are kept');
  assert.deepEqual(sweep.recent(file).map((l) => l.agent), ['echo'], 'Settings still gets it');
});

test('CONTROL: a newer real move inside the kept lines means nothing older is kept', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'old'));
  const lines = [];
  for (let i = 0; i < sweep.KEEP_LINES + 5; i += 1) lines.push(i === sweep.KEEP_LINES ? move(2000 + i, 'new') : { kind: 'decision', at: 2000 + i, moves: [], held: [], atRisk: [] });
  sweep.appendAll(file, lines);
  const kept = sweep.readLines(file);
  assert.equal(kept.length, sweep.KEEP_LINES);
  assert.ok(!kept.some((l) => l.agent === 'old'));
});

test('the trim and recent() pick the same last move: a move stamped in the future is neither (round 7)', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'good'));
  sweep.append(file, move(Date.now() + 10 * sweep.CLOCK_SLACK_MS, 'future'));
  const lines = [];
  for (let i = 0; i < sweep.KEEP_LINES + 3; i += 1) lines.push({ kind: 'decision', at: 2000 + i, moves: [], held: [], atRisk: [] });
  sweep.appendAll(file, lines);
  const kept = sweep.readLines(file);
  assert.equal(kept[0].agent, 'good', 'the trim kept a line from the future over a real move');
  assert.deepEqual(sweep.recent(file).map((l) => l.agent), ['good']);
});
