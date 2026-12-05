'use strict';
/* kosmos#9977 slice 3, review round 1: the warm update reader in status.js. A reading belongs to the pid it was read
   from: a restart (a new pane leader) clears the line at once, a read that lands for the old pid is dropped, an unread
   pid says nothing, and off macOS nothing is read. warmPaneLeaderPid is the production pid source. */
const test = require('node:test');
const assert = require('node:assert/strict');
const st = require('./status');

const pane = (name) => ({ name, session: name, claim: name, target: name + ':0.0', runner: 'claude', command: 'claude' });   // claimed by Kosmos, as isNamedOurs reads it
const tick = () => new Promise((r) => setTimeout(r, 10));
const U = { running: '2.1.336', installed: '2.1.337' };

test('a restart clears the line at once, and a late read for the old pid is dropped', async () => {
  let pid = '100'; const reads = []; const release = new Map();
  let dead = new Set();
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: (p) => !dead.has(p), pidOf: () => pid, read: async (p) => { reads.push(p); if (p === '100' || p === '400') return U; await new Promise((r) => { release.set(p, r); }); return U; } });
  try {
    const panes = [pane('ann')];
    if (!require('./status').computeClientUpdates) throw new Error('premise: exported');
    let t = 1e12;
    const look = () => st.computeClientUpdates(panes, t, {});
    const filt = (g) => g.flatMap((x) => x.agents);
    // isNamedOurs reads the pane as the engine does; premise that our fixture counts as ours
    assert.deepEqual(look(), [], 'first look: nothing read yet');
    await tick();
    const g = look();
    if (filt(g).length === 0) throw new Error('premise: the fixture pane is not ours to the engine: ' + JSON.stringify(g));
    assert.deepEqual(g, [{ ...U, agents: ['ann'] }]);
    pid = '200'; t += 1000;   // restarted
    assert.deepEqual(look(), [], 'the restarted agent still shows the old process\'s line');
    await tick();
    assert.deepEqual(reads, ['100', '200'], 'the new pid was read at once, not after the TTL');
    pid = '300'; t += 1000;   // and again, before 200's read lands
    look(); await tick();
    assert.deepEqual(reads, ['100', '200', '300'], 'review 2: the new pid waited for the old pid\'s read');
    release.get('200')(); await tick();
    assert.deepEqual(look(), [], 'a read that landed for pid 200 was shown for pid 300');
    // Review 2: the warm pid can be minutes old. A pid whose process is gone is unread, so the line goes at once.
    pid = '400'; t += 1000; look(); await tick();
    assert.deepEqual(look(), [{ ...U, agents: ['ann'] }], 'premise: pid 400 reads behind');
    dead.add('400'); t += 1000;
    assert.deepEqual(look(), [], 'a dead pid kept its line');
    pid = null; t += 1000;
    assert.deepEqual(look(), [], 'an unread pid says nothing');
  } finally { st.setClientUpdateSeamsForTests(null); }
});

test('off macOS nothing is read, and warmPaneLeaderPid takes the login read\'s pid', async () => {
  const reads = [];
  st.setClientUpdateSeamsForTests({ platform: 'linux', pidOf: () => '100', read: async (p) => { reads.push(p); return U; } });
  try { assert.deepEqual(st.computeClientUpdates([pane('bob')], 1e12, {}), []); await tick(); } finally { st.setClientUpdateSeamsForTests(null); }
  assert.deepEqual(reads, [], 'off macOS a process was read');
  const warm = st.paneCcdWarmForTests();
  warm.set('zz:0.0', { at: 0, asking: false, have: true, got: { ccd: null, pid: '4321' }, gen: 0, seen: Date.now() });
  warm.set('zy:0.0', { at: 0, asking: false, have: true, got: { ccd: undefined, pid: null }, gen: 0, seen: Date.now() });
  try {
    assert.equal(st.warmPaneLeaderPid('zz:0.0'), '4321');
    assert.equal(st.warmPaneLeaderPid('zy:0.0'), null, 'no pid read');
    assert.equal(st.warmPaneLeaderPid('none:0.0'), null, 'never read');
  } finally { warm.delete('zz:0.0'); warm.delete('zy:0.0'); }
});
