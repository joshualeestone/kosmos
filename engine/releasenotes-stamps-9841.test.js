'use strict';
/* kosmos#9841 item 1: after the stamps began, a note a release showed but nobody stamped (its build commit could not be
   read, or it was recorded with --from) files under the release that showed it, never under an older since.
   node --test engine/releasenotes-stamps-9841.test.js */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const rn = require('./releasenotes');

const item = (o) => ({ title: 't', line: 'l', rank: 1, status: 'pending', ...o });
const versions = (pool, v, p) => rn.notesFor(pool, v, p).map((n) => n.title + '@' + n.version);

test('kosmos#9841: a shown, unstamped note after the floor files under the release that showed it', () => {
  // Written as 0.8.42 but merged after the 0.8.42 cut; 0.8.43 showed it and was recorded with an unreadable commit.
  const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [
    item({ title: 'Shown', since: '0.8.42', status: 'shown', shownIn: '0.8.43' }),
    item({ title: 'Pending', since: '0.8.42', rank: 2 }),
  ] };
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['Shown@0.8.43', 'Pending@0.8.44']);
  assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['Shown@0.8.43', 'Pending@0.8.45'], 'it does not move from build to build');
  // Never later than the build being made (a build of an older version reading a newer pool).
  assert.deepEqual(versions({ ...pool, items: [pool.items[0]] }, '0.8.42', 'mac'), ['Shown@0.8.42']);
});

test('kosmos#9841: CONTROLS: before the stamps began, and for a note shown at or before the floor, since is kept', () => {
  const old = item({ title: 'Old', since: '0.7.30', status: 'shown', shownIn: '0.8.10' });   // shownIn can trail by 80 versions
  assert.deepEqual(versions({ lastProd: '0.8.43', items: [old] }, '0.8.44', 'mac'), ['Old@0.7.30'], 'no floor: since');
  assert.deepEqual(versions({ lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [old] }, '0.8.44', 'mac'), ['Old@0.7.30'], 'shown before the stamps: since');
  const atFloor = item({ title: 'AtFloor', since: '0.8.40', status: 'shown', shownIn: '0.8.42' });
  assert.deepEqual(versions({ lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [atFloor] }, '0.8.44', 'mac'), ['AtFloor@0.8.40'], 'shown in the floor release itself: since');
  // A stamp still wins.
  const stamped = item({ title: 'S', since: '0.8.42', status: 'shown', shownIn: '0.8.44', shipped: { mac: '0.8.43' } });
  assert.deepEqual(versions({ lastProd: '0.8.44', stampsFloor: { mac: '0.8.42' }, items: [stamped] }, '0.8.45', 'mac'), ['S@0.8.43']);
});

test('kosmos#9841: Windows reads its own floor and its own shown record', () => {
  const win = item({ title: 'W', since: '0.8.41', status: 'shown', shownIn: '0.8.43', platforms: ['windows'] });
  const pool = { lastProd: '0.8.43', lastProdWin: '0.8.43', stampsFloor: { windows: '0.8.42' }, items: [win] };
  assert.deepEqual(versions(pool, '0.8.44', 'windows'), ['W@0.8.43']);
  assert.deepEqual(versions({ ...pool, stampsFloor: { mac: '0.8.42' } }, '0.8.44', 'windows'), ['W@0.8.41'], 'CONTROL: only the Mac has stamps');
});

test('kosmos#9841 review 2: a note shown in a release older than it was written files under since, never before it existed', () => {
  // package.json bumped to 0.8.44 before web/whats-new.json left 0.8.43: since 0.8.44, shownIn 0.8.43.
  const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'N', since: '0.8.44', status: 'shown', shownIn: '0.8.43' })] };
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['N@0.8.44']);
});

test('kosmos#9841 review 3: stamping later never moves a shown note before it was written', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const tool = require('../tools/whats-new-pool');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnstamps-3-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const mk = () => ({ lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'N', since: '0.8.44', status: 'shown', shownIn: '0.8.43' })] });
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify(mk()));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.44');
    const pool = mk();
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['N@0.8.44'], 'unstamped: since');
    tool.stampShipped(pool, 'mac', '0.8.44', dir, git('rev-parse', 'HEAD'), '0.8.43');
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.44' });
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['N@0.8.44'], 'stamped: the same, it does not move');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#9841 review 5: stamped by a release after its since, a note shown before it was written keeps since', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const tool = require('../tools/whats-new-pool');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnstamps-5a-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const mk = () => ({ lastProd: '0.8.44', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'N', since: '0.8.44', status: 'shown', shownIn: '0.8.43' })] });
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify(mk()));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.45');
    const pool = mk();
    assert.deepEqual(versions(pool, '0.8.46', 'mac'), ['N@0.8.44']);
    tool.stampShipped(pool, 'mac', '0.8.45', dir, git('rev-parse', 'HEAD'), '0.8.44');
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.44' }, 'since, not the release stamping it');
    assert.deepEqual(versions(pool, '0.8.46', 'mac'), ['N@0.8.44']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#9841 review 5: shownIn is the latest a note can have shipped in; a hand stamp of an earlier carrying release moves it earlier only', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const tool = require('../tools/whats-new-pool');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnstamps-5b-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    // 0.8.43 carried N in its notes but not its window; 0.8.44 showed it, recorded with --from (no stamp).
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item({ title: 'N', since: '0.8.43' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.43');
    const pool = { lastProd: '0.8.44', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'N', since: '0.8.43', status: 'shown', shownIn: '0.8.44' })] };
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['N@0.8.44'], 'unstamped: the latest it can have shipped in');
    tool.stampShipped(pool, 'mac', '0.8.43', dir, git('rev-parse', 'HEAD'), '0.8.42');   // the documented hand step
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.43' });
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['N@0.8.43'], 'moved earlier, to the release that carried it');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#9841 review 6: a shown note with no shownIn (a hand edit) files under since and does not crash', () => {
  const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'H', since: '0.8.40', status: 'shown' })] };
  delete pool.items[0].shownIn;
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['H@0.8.40']);
});

test('kosmos#9841 review 6: stamping a note shown at or before the floor keeps its filing (since), never later', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const tool = require('../tools/whats-new-pool');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnstamps-6-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const mk = () => ({ lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [
      item({ title: 'Old', since: '0.8.30', status: 'shown', shownIn: '0.8.42' }),
      item({ title: 'New', since: '0.8.43', status: 'shown', shownIn: '0.8.41' })] });
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify(mk()));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.44');
    const pool = mk();
    const before = versions(pool, '0.8.45', 'mac');
    assert.deepEqual(before, ['Old@0.8.30', 'New@0.8.43']);
    const st = tool.stampShipped(pool, 'mac', '0.8.44', dir, git('rev-parse', 'HEAD'), '0.8.43');
    assert.deepEqual(pool.items.map((it) => it.shipped), [{ mac: 'before-stamps' }, { mac: '0.8.43' }]);
    assert.deepEqual(st.earlierTitles, ['New'], 'review 7: the note it stamped is named');
    assert.equal(st.legacy, 1, 'review 8: Old is counted with the notes marked before the stamps');
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), before, 'the stamp does not move either note');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#9841 review 8: shown at or before the floor with since AT the floor is marked before-stamps (since is not newer)', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const tool = require('../tools/whats-new-pool');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnstamps-8-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const mk = () => ({ lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'Eq', since: '0.8.42', status: 'shown', shownIn: '0.8.42' })] });
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify(mk()));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.44');
    const pool = mk();
    const st = tool.stampShipped(pool, 'mac', '0.8.44', dir, git('rev-parse', 'HEAD'), '0.8.43');
    assert.deepEqual(pool.items[0].shipped, { mac: 'before-stamps' });
    assert.equal(st.legacy, 1);
    assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['Eq@0.8.42']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
