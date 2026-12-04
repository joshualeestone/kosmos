'use strict';
/* kosmos#9829 item 4: `kosmos agent list` names the agents that were "Can't tell" at the caller's last look and are
   not now, so a shrinking list reads as shrinking rather than as rows that silently vanished. */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const lists = require('./clilists');

const row = (name, state, cantTell) => ({ name, role: 'r', state, ...(cantTell ? { cantTell } : {}) });

test('kosmos#9829 recoveredSince: only names last shown as Can\'t tell, present now, and no longer Can\'t tell', () => {
  const now = [row('Ada', 'Working'), row('Bo', "Can't tell", 'unread'), row('Cy', 'Idle')];
  assert.deepEqual(lists.recoveredSince(['Ada', 'Bo', 'Gone'], now), [{ name: 'Ada', state: 'Working' }]);
  // Cy was never on the last look; Bo is still Can't tell; Gone left the board (left, not recovered).
  assert.deepEqual(lists.recoveredSince(undefined, now), [], 'a first look has nothing to compare');
  assert.deepEqual(lists.recoveredSince([], now), []);
  // Review 2: a row still reading Can't tell is not recovered even when rosterRow did not mark it (a card not ours).
  assert.deepEqual(lists.recoveredSince(['Bo'], [row('Bo', "Can't tell")]), []);
  // Two rows sharing a name: one recovered, one still Can't tell, is not a recovery; two recovered is named once.
  assert.deepEqual(lists.recoveredSince(['Ada'], [row('Ada', 'Working'), row('Ada', "Can't tell", 'unread')]), []);
  assert.deepEqual(lists.recoveredSince(['Ada'], [row('Ada', 'Working'), row('Ada', 'Idle')]), [{ name: 'Ada', state: 'Working' }]);
});

test('kosmos#9829 takeLook: a partial answer neither lists nor records; no caller key, nothing; the oldest caller is dropped first', () => {
  const store = new Map();
  const quiet = [row('Ada', "Can't tell", 'unread'), row('Bo', 'Idle')];
  const back = [row('Ada', 'Working'), row('Bo', 'Idle')];
  assert.deepEqual(lists.takeLook(store, 'agent:k1', quiet, false), [], 'a first look has nothing to compare');
  assert.deepEqual(store.get('agent:k1'), ['Ada']);
  // Review 3: a partial answer between two looks leaves the last look as it was, and lists nothing.
  assert.deepEqual(lists.takeLook(store, 'agent:k1', back, true), []);
  assert.deepEqual(store.get('agent:k1'), ['Ada'], 'a partial answer spent the look');
  assert.deepEqual(lists.takeLook(store, 'agent:k1', back, false), [{ name: 'Ada', state: 'Working' }], 'CONTROL: the next whole look still sees it');
  assert.deepEqual(store.get('agent:k1'), []);
  // No caller key: nothing read, nothing kept.
  assert.deepEqual(lists.takeLook(store, null, quiet, false), []);
  assert.equal(store.size, 1);
  // The cap drops the caller whose last look is oldest, and a look moves its caller to the newest place.
  const s2 = new Map();
  lists.takeLook(s2, 'a', quiet, false, 2); lists.takeLook(s2, 'b', quiet, false, 2);
  lists.takeLook(s2, 'a', quiet, false, 2);   // a is now newer than b
  lists.takeLook(s2, 'c', quiet, false, 2);
  assert.deepEqual([...s2.keys()], ['a', 'c'], 'the cap dropped the wrong caller');
});

test('kosmos#9829 agentLines prints one recovered line after the rows, and none when there is none', () => {
  const now = [row('Ada', 'Working'), row('Bo', "Can't tell", 'unread')];
  const withBack = lists.agentLines(now, false, [{ name: 'Ada', state: 'Working' }]).lines;
  assert.equal(withBack[withBack.length - 1], "No longer Can't tell since your last look: Ada (Working)");
  assert.ok(!lists.agentLines(now, true, [{ name: 'Ada', state: 'Working' }]).lines.some((l) => /since your last look/.test(l)), 'review 7: printed beside a partial list');
  const without = lists.agentLines(now, false).lines;
  assert.ok(!without.some((l) => /since your last look/.test(l)), 'a board too old to send recovered says nothing');
  assert.ok(!lists.agentLines(now, false, []).lines.some((l) => /since your last look/.test(l)));
  // A state carrying a line break is printed on one line.
  const odd = lists.agentLines(now, false, [{ name: 'Ada', state: 'Work\ning' }]).lines;
  assert.equal(odd[odd.length - 1], "No longer Can't tell since your last look: Ada (Work ing)");
  // Malformed entries are dropped, not printed.
  assert.ok(!lists.agentLines(now, false, [null, { state: 'x' }, 'Ada']).lines.some((l) => /since your last look/.test(l)));
});

test('kosmos#9829 both CLIs pass the route\'s recovered list to agentLines', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const root = path.join(__dirname, '..');
  const mac = fs.readFileSync(path.join(root, 'install', 'kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(root, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.match(mac, /\.agentLines\(j\.agents,j\.partial===true,j\.recovered\)/);
  assert.match(win, /lists\.agentLines\(agents, r\.json\.partial === true, r\.json\.recovered\)/);
  // Review 2: only the list asks with look=1; `agent model` reads the same route and must not spend the look.
  assert.equal((mac.match(/\/api\/agents\/list\?look=1/g) || []).length, 1, 'install/kosmos: exactly the list asks for a look');
  assert.equal((win.match(/\/api\/agents\/list\?look=1/g) || []).length, 1, 'Windows CLI: exactly the list asks for a look');
  assert.ok(/\/api\/agents\/list"/.test(mac) && /'\/api\/agents\/list'/.test(win), 'CONTROL: agent model still reads the route without look=1');
});
