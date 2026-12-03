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

test('CONTROL: a last move already among the ten is not sent twice', () => {
  const file = fresh();
  sweep.append(file, move(1000, 'first'));
  for (let i = 0; i < 3; i += 1) sweep.append(file, { kind: 'skipped', at: 2000 + i, agent: 'ada', from: '/a', to: '/b' });
  sweep.append(file, move(3000, 'newest'));
  const got = sweep.recent(file);
  assert.deepEqual(got.map((l) => l.agent), ['newest', 'ada', 'ada', 'ada', 'first']);
});

test('works no and not-seen are still sent', () => {
  const file = fresh();
  sweep.append(file, { kind: 'works', at: 1000, agent: 'a', from: '/a', to: '/b', works: 'no' });
  sweep.append(file, { kind: 'works', at: 1001, agent: 'b', from: '/a', to: '/b', works: 'not-seen' });
  assert.deepEqual(sweep.recent(file).map((l) => l.works), ['not-seen', 'no']);
});
