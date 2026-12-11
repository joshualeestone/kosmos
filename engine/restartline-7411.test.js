'use strict';
/**
 * kosmos#7411 step 4: the line that names the running agents who need a restart to get a fix (engine/restartline.js).
 * The route is covered in server.restartline-7411.test.js.
 *
 *   node --test engine/restartline-7411.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-restartline-7411-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const rl = require('./restartline');
const RECORD = path.join(require('./store').ROOT, 'version-start.json');

const HOUR = 3600 * 1000;
const T0 = Date.parse('2026-10-20T15:00:00Z');                     // installed on 0.7.70
const AT = Date.parse('2026-10-28T15:00:00.700Z');                  // updated to 0.7.72, with milliseconds
const fix = (version, title, restart = 'agents') => ({ version, title, line: 'x', ...(restart ? { restart, until: 'Until then ' + title + ' is missing.' } : {}) });
const said = (version, title) => ({ version, title, until: 'Until then ' + title + ' is missing.' });
const NOTES = [fix('0.7.70', 'Install-time fix'), fix('0.7.72', 'Hooks fix'), fix('0.7.72', 'Plain note', null), fix('0.7.73', 'Newer than this build')];
const rec = (history, notNow = null) => ({ version: history[history.length - 1].version, history, notNow });
const REC = rec([{ version: '0.7.70', at: T0 }, { version: '0.7.72', at: AT }]);
const before = (name, label, at = AT - HOUR) => ({ name, label, startedAt: at });

test('#7411: names the running agents started before a marked fix reached this computer', () => {
  assert.deepEqual(rl.lineFor({ record: REC, notes: NOTES, agents: [before('ada', 'Ada'), before('kai', 'Kai')] }), {
    version: '0.7.72',
    notes: [said('0.7.72', 'Hooks fix')],
    agents: [{ name: 'ada', label: 'Ada' }, { name: 'kai', label: 'Kai' }],
  });
  // A fix the computer had from its first recorded version, newer than this build, or unmarked: never said.
  assert.equal(rl.lineFor({ record: REC, notes: [fix('0.7.70', 'A'), fix('0.7.73', 'B'), fix('0.7.72', 'C', null)], agents: [before('ada', 'Ada', T0 - HOUR)] }), null);
});

test('#7411: a fix from an earlier update is not forgotten when a later update lands before the agents restart', () => {
  // 0.7.71 brought a marked fix; 0.7.72 brought nothing marked. Agents from before 0.7.71 still lack it.
  const T1 = AT - 24 * HOUR;
  const r = rec([{ version: '0.7.70', at: T0 }, { version: '0.7.71', at: T1 }, { version: '0.7.72', at: AT }]);
  const got = rl.lineFor({ record: r, notes: [fix('0.7.71', 'Older fix')], agents: [before('old', 'Old', T1 - HOUR), before('mid', 'Mid', T1 + HOUR)] });
  assert.deepEqual(got.agents, [{ name: 'old', label: 'Old' }], 'an agent started after 0.7.71 was named for its fix');
  assert.deepEqual(got.notes, [said('0.7.71', 'Older fix')]);
  // With a marked fix in each update, the line lists only the fixes the named agents lack.
  const both = rl.lineFor({ record: r, notes: [fix('0.7.71', 'Older fix'), fix('0.7.72', 'Newer fix')], agents: [before('mid', 'Mid', T1 + HOUR)] });
  assert.deepEqual(both.notes, [said('0.7.72', 'Newer fix')]);
});

test('#7411: a rollback below a fix and back up counts from the update back up', () => {
  const R = AT - 12 * HOUR, U = AT - 6 * HOUR;
  const r = rec([{ version: '0.7.70', at: T0 }, { version: '0.7.72', at: AT - 24 * HOUR }, { version: '0.7.71', at: R }, { version: '0.7.72', at: U }]);
  // An agent started during the rollback ran without the fix: it is named. One started after the update back up is not.
  const got = rl.lineFor({ record: r, notes: [fix('0.7.72', 'Hooks fix')], agents: [before('during', 'During', R + HOUR), before('after', 'After', U + HOUR)] });
  assert.deepEqual(got.agents, [{ name: 'during', label: 'During' }]);
  // Rolled back below the fix and still there: the running version does not carry it, so nothing is said.
  const down = rec([{ version: '0.7.70', at: T0 }, { version: '0.7.72', at: R }, { version: '0.7.71', at: U }]);
  assert.equal(rl.lineFor({ record: down, notes: [fix('0.7.72', 'Hooks fix')], agents: [before('ada', 'Ada', T0)] }), null);
});

test('#7411: session starts are read in whole seconds; unread starts are left out', () => {
  const sameSecond = Math.floor(AT / 1000) * 1000;   // tmux says the board's own second: started with it, not before
  const agents = [
    { name: 'old', label: 'Old', startedAt: sameSecond - 1000 },
    { name: 'same', label: 'Same', startedAt: sameSecond },
    { name: 'new', label: 'New', startedAt: AT + 60000 },
    { name: 'unread', label: 'Unread', startedAt: null },
  ];
  assert.deepEqual(rl.lineFor({ record: REC, notes: NOTES, agents }).agents, [{ name: 'old', label: 'Old' }]);
  assert.equal(rl.lineFor({ record: REC, notes: NOTES, agents: agents.slice(1) }), null, 'the line did not go once nobody lacked the fix');
});

test('#7411: no line on a first install, after Not now, or with no record; a blank label falls back to the name', () => {
  const agents = [before('ada', 'Ada', T0 - HOUR)];
  assert.equal(rl.lineFor({ record: rec([{ version: '0.7.72', at: AT }]), notes: NOTES, agents }), null);
  assert.equal(rl.lineFor({ record: rec(REC.history, '0.7.72'), notes: NOTES, agents }), null);
  assert.equal(rl.lineFor({ record: null, notes: NOTES, agents }), null);
  assert.deepEqual(rl.lineFor({ record: REC, notes: NOTES, agents: [{ name: 'ada', label: '  ', startedAt: AT - 10000 }] }).agents, [{ name: 'ada', label: 'ada' }]);
});

test('#7411: atStart keeps each version\'s first start; Not now is kept with the version it was pressed on', () => {
  fs.rmSync(RECORD, { force: true });
  assert.equal(rl.notNow('0.7.71'), false, 'Not now said it was recorded with no record to write');
  assert.deepEqual(rl.atStart('0.7.71', 1000).history, [{ version: '0.7.71', at: 1000 }]);
  assert.equal(rl.atStart('0.7.71', 5000).history.length, 1, 'a restart on the same version added an entry');
  assert.deepEqual(rl.atStart('0.7.72', 9000).history, [{ version: '0.7.71', at: 1000 }, { version: '0.7.72', at: 9000 }]);
  assert.equal(rl.notNow('0.7.71'), false, 'an old page hid a newer update\'s line');
  assert.equal(rl.read().notNow, null);
  assert.equal(rl.notNow('0.7.72'), true);
  assert.equal(rl.read().notNow, '0.7.72');
  assert.equal(rl.atStart('0.7.72', 12000).notNow, '0.7.72', 'a restart on the same version brought a hidden line back');
  assert.equal(rl.atStart('0.7.73', 20000).notNow, '0.7.72', 'the next update forgot the Not now');
  assert.equal(rl.read().notNow, '0.7.72', 'the next update did not keep the Not now on disk');
  assert.equal(rl.atStart('not a version', 1), null);
  assert.equal(rl.read().version, '0.7.73', 'a bad version overwrote the record');
  // The first start with no record, on a computer that ran an older version (the What's New record says so): an update.
  fs.rmSync(RECORD, { force: true });
  assert.deepEqual(rl.atStart('0.7.72', 50000, '0.7.70').history, [{ version: '0.7.70', at: 0 }, { version: '0.7.72', at: 50000 }]);
  const seeded = rl.lineFor({ record: rl.read(), notes: [fix('0.7.72', 'Hooks fix'), fix('0.7.70', 'Old')], agents: [before('ada', 'Ada', 40000)] });
  assert.deepEqual(seeded.notes, [said('0.7.72', 'Hooks fix')], 'the update that brings this file said nothing');
  // CONTROL: a true install (no What's New record), or one that saw the same or a newer version, is not an update.
  for (const seen of [null, '0.7.72', '0.7.73', 'bogus']) {
    fs.rmSync(RECORD, { force: true });
    assert.deepEqual(rl.atStart('0.7.72', 50000, seen).history, [{ version: '0.7.72', at: 50000 }], 'seen ' + seen + ' made an install an update');
  }
  for (let i = 0; i < 60; i++) rl.atStart('1.0.' + i, 30000 + i);
  assert.equal(rl.read().history.length, 50, 'the history grew without bound');
});

test('#10843: Not now is for good for the fixes it was pressed on; only a later update\'s fix asks again', () => {
  const N = AT + 24 * HOUR;
  const next = [...REC.history, { version: '0.7.73', at: N }];
  const agents = [before('ada', 'Ada')];
  const quiet = [fix('0.7.72', 'Hooks fix')];
  // CONTROL: without a Not now, the update after it says the old fix again to an agent still on its old session.
  assert.deepEqual(rl.lineFor({ record: rec(next), notes: quiet, agents }).notes, [said('0.7.72', 'Hooks fix')]);
  assert.equal(rl.lineFor({ record: rec(next, '0.7.72'), notes: quiet, agents }), null, 'the next update asked about a refused fix again');
  // A fix this update brings may ask, and it asks for itself only.
  const got = rl.lineFor({ record: rec(next, '0.7.72'), notes: [...quiet, fix('0.7.73', 'Newer fix')], agents });
  assert.deepEqual(got.notes, [said('0.7.73', 'Newer fix')]);
  // Back to the older version and up again: still refused.
  const back = [...next, { version: '0.7.71', at: N + HOUR }, { version: '0.7.72', at: N + 2 * HOUR }];
  assert.equal(rl.lineFor({ record: rec(back, '0.7.72'), notes: quiet, agents }), null);
  // A note no release has stamped is filed under each later build: pressed on 0.7.72, it comes back as 0.7.73's.
  fs.writeFileSync(RECORD, JSON.stringify({ history: REC.history }));
  assert.equal(rl.notNow('0.7.72', quiet), true);
  const moved = rl.atStart('0.7.73', N);
  assert.deepEqual(moved.refused, ['Hooks fix']);
  assert.equal(rl.lineFor({ record: moved, notes: [fix('0.7.73', 'Hooks fix')], agents }), null, 'a fix filed under a later build asked again');
  assert.deepEqual(rl.lineFor({ record: rl.read(), notes: [fix('0.7.73', 'Hooks fix'), fix('0.7.73', 'Newer fix')], agents }).notes, [said('0.7.73', 'Newer fix')]);
  // A second Not now keeps the first one's titles.
  assert.equal(rl.notNow('0.7.73', [fix('0.7.73', 'Newer fix')]), true);
  assert.deepEqual(rl.read().refused.sort(), ['Hooks fix', 'Newer fix']);
  // A Not now an older Kosmos recorded reads the same way.
  fs.writeFileSync(RECORD, JSON.stringify({ history: REC.history, notNow: '0.7.72' }));
  assert.equal(rl.atStart('0.7.73', N).notNow, '0.7.72');
  // A damaged one is no Not now.
  fs.writeFileSync(RECORD, JSON.stringify({ history: REC.history, notNow: 'soon' }));
  assert.equal(rl.read().notNow, null);
});
