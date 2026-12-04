'use strict';
/* kosmos#9829 item 5: a note is filed under the release that shipped it. node --test engine/releasenotes-shipped-9829.test.js */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const rn = require('./releasenotes');

const item = (o) => ({ title: 't', line: 'l', rank: 1, status: 'pending', ...o });
const versions = (pool, v, p) => rn.notesFor(pool, v, p).map((n) => n.title + '@' + n.version);

test('kosmos#9829: the 0.8.43 shape reads as 0.8.43 before its promote, and stays there after it', () => {
  // Written while main read 0.8.42 (since), pool records prod 0.8.42: the 0.8.43 build carries it.
  const before = { lastProd: '0.8.42', items: [item({ title: 'Allow a device', since: '0.8.42' })] };
  assert.deepEqual(versions(before, '0.8.43', 'mac'), ['Allow a device@0.8.43']);
  // The promote of 0.8.43 is recorded: shown, stamped, lastProd 0.8.43. The next build still says 0.8.43.
  const after = { lastProd: '0.8.43', items: [item({ title: 'Allow a device', since: '0.8.42', status: 'shown', shownIn: '0.8.43', shipped: { mac: '0.8.43' } })] };
  assert.deepEqual(versions(after, '0.8.44', 'mac'), ['Allow a device@0.8.43']);
  // CONTROL, review 1's flip: promoted but NOT shown in What's New (pending, stamped): still 0.8.43, not back to 0.8.42.
  const quiet = { lastProd: '0.8.43', items: [item({ title: 'Repeating tasks show missed runs', since: '0.8.42', shipped: { mac: '0.8.43' } })] };
  assert.deepEqual(versions(quiet, '0.8.44', 'mac'), ['Repeating tasks show missed runs@0.8.43']);
  // Without the stamp it would fall back to since: the exact bug the stamp prevents.
  assert.deepEqual(versions({ lastProd: '0.8.43', items: [item({ title: 'x', since: '0.8.42' })] }, '0.8.44', 'mac'), ['x@0.8.42']);
});

test('kosmos#9829: an aborted cut leaves an item unstamped, and the next build files it under itself', () => {
  const pool = { lastProd: '0.8.42', items: [item({ since: '0.8.42' })] };
  assert.deepEqual(versions(pool, '0.8.43', 'mac'), ['t@0.8.43']);
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['t@0.8.44'], '0.8.43 never shipped, so 0.8.44 is where people meet it');
});

test('kosmos#9829: a shown item and an item older than the last release keep since; Windows reads its own stamp and lastProdWin', () => {
  const pool = { lastProd: '0.8.42', lastProdWin: '0.8.40', items: [
    item({ title: 'shown', since: '0.8.42', status: 'shown', shownIn: '0.8.42' }),   // gap 0: it was released in 0.8.42
    item({ title: 'old', since: '0.8.30' }),
    item({ title: 'win', since: '0.8.41', shipped: { mac: '0.8.42' } }),
  ] };
  assert.deepEqual(versions(pool, '0.8.43', 'mac'), ['old@0.8.30', 'shown@0.8.42', 'win@0.8.42']);
  // Windows: no windows stamp, since 0.8.41 >= lastProdWin 0.8.40, so the Windows build carries it as its own.
  assert.deepEqual(versions(pool, '0.8.43', 'windows').filter((x) => x.startsWith('win')), ['win@0.8.43']);
  assert.deepEqual(versions(pool, '0.8.43', 'linux').filter((x) => x.startsWith('win')), ['win@0.8.42'], 'Linux reads the Mac stamp');
  // A stamp newer than the build: that older build carries it unreleased, under itself.
  assert.deepEqual(versions({ lastProd: '0.8.40', items: [item({ since: '0.8.40', shipped: { mac: '0.8.44' } })] }, '0.8.41', 'mac'), ['t@0.8.41']);
});

test('kosmos#9829 review 1: after a Mac promote, a Windows build never files a note under a release Windows did not have', () => {
  // The real shape: the Mac promoted 0.8.43 (untagged highlights shown, stamped mac), Windows prod still 0.8.42.
  const pool = { lastProd: '0.8.43', lastProdWin: '0.8.42', items: [
    item({ title: 'Allow a device', since: '0.8.42', status: 'shown', shownIn: '0.8.43', shipped: { mac: '0.8.43' } }),
    item({ title: 'Win thing', since: '0.8.42', status: 'shown', shownIn: '0.8.43', platforms: ['windows'], shipped: { windows: '0.8.43' } }),
  ] };
  assert.deepEqual(versions(pool, '0.8.44', 'windows').slice().sort(), ['Allow a device@0.8.44', 'Win thing@0.8.43'].sort());
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['Allow a device@0.8.43'], 'CONTROL: the Mac reads its stamp');
  // A Windows-only item shown on Windows, unstamped, at lastProdWin: released there, so since.
  const shownWin = { lastProd: '0.8.43', lastProdWin: '0.8.42', items: [item({ title: 'w', since: '0.8.42', status: 'shown', shownIn: '0.8.42', platforms: ['windows'] })] };
  assert.deepEqual(versions(shownWin, '0.8.44', 'windows'), ['w@0.8.42']);
});

test('kosmos#9829 review 3: after the first stamp, a note merged after a cut with an older since is the build\'s, not the old release\'s', () => {
  const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [item({ title: 'B', since: '0.8.42', status: 'pending' })] };
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['B@0.8.44']);
  const { stampsFloor, ...noFloor } = pool;
  assert.deepEqual(versions(noFloor, '0.8.44', 'mac'), ['B@0.8.42'], 'CONTROL: without a floor the last release is the line');
  // Review 4: once there are stamps, an unstamped note is the build's whatever its since; one the first stamp found
  // older carries "before-stamps" and files under since.
  assert.deepEqual(versions(Object.assign({}, pool, { items: [item({ title: 'Old', since: '0.8.41', status: 'pending' })] }), '0.8.44', 'mac'), ['Old@0.8.44']);
  assert.deepEqual(versions(Object.assign({}, pool, { items: [item({ title: 'Old', since: '0.8.41', status: 'pending', shipped: { mac: 'before-stamps' } })] }), '0.8.44', 'mac'), ['Old@0.8.41']);
  assert.deepEqual(versions(Object.assign({}, pool, { lastProdWin: '0.8.40', items: [item({ title: 'Old', since: '0.8.41', status: 'pending', shipped: { mac: 'before-stamps' } })] }), '0.8.44', 'windows'), ['Old@0.8.44'],
    'CONTROL: the marker is per platform (Windows has no stamps; written after its last release 0.8.40, so the build\'s)');
  // NIT (review 4): with no lastProdWin, Windows reads lastProd as its last release.
  assert.deepEqual(versions({ lastProd: '0.8.41', items: [item({ title: 'W', since: '0.8.41', status: 'pending' })] }, '0.8.44', 'windows'), ['W@0.8.44']);
  assert.deepEqual(versions({ lastProd: '0.8.42', items: [item({ title: 'W', since: '0.8.41', status: 'pending' })] }, '0.8.44', 'windows'), ['W@0.8.41'], 'CONTROL');
});

test('kosmos#9829 review 8 and #9841: after the floor, a shown note with no stamp files under the release that showed it, and does not move', () => {
  const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [
    item({ title: 'Shown', since: '0.8.42', status: 'shown', shownIn: '0.8.43' }),
    item({ title: 'Pending', since: '0.8.42', rank: 2 }),   // CONTROL: a pending one is the build's
  ] };
  assert.deepEqual(versions(pool, '0.8.44', 'mac'), ['Shown@0.8.43', 'Pending@0.8.44']);
  assert.deepEqual(versions(pool, '0.8.45', 'mac'), ['Shown@0.8.43', 'Pending@0.8.45'], 'the shown one stays put from build to build');
});
