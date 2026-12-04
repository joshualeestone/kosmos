'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9859: stampShipped matches the build's notes by TITLE. readPool already refuses a title twice in today's pool,
   but a title can be reused by a new note after a rename, the pool at the build's commit can hold one twice, and
   stampShipped also takes pools built in memory. In each case which note shipped cannot be told, so none is stamped and
   the title is named for a hand edit; a held note, or one written after the release, is never stamped. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const tool = require('./tools/whats-new-pool.js');

const item = (title, rank, status, extra = {}) => Object.assign({ title, line: `What ${title} does, in one sentence.`, icon: 'tasks', rank, since: '0.8.41', status }, extra);

/* A repo whose one commit holds a pool of `items`: the build's commit. */
function buildRepo(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-dup-9859-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'release'));
  fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items }));
  git('add', '.'); git('commit', '-q', '-m', 'c');
  return { dir, commit: git('rev-parse', 'HEAD') };
}

test('kosmos#9859: a same-titled note merged after the cut, its since equal to the release, is never stamped with it', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' }), item('Z', 2, 'pending', { since: '0.8.40' })]);
  try {
    for (const platform of ['mac', 'windows']) {
      const pool = { lastProd: '0.8.42', stampsFloor: { [platform]: '0.8.39' }, items: [
        item('X', 1, 'pending', { since: '0.8.40' }), item('Z', 2, 'pending', { since: '0.8.40' }), item('X', 4, 'pending', { since: '0.8.42' })] };
      const st = tool.stampShipped(pool, platform, '0.8.42', r.dir, r.commit, null);
      assert.equal(pool.items[2].shipped, undefined, platform + ': the X merged after the cut was stamped as shipped in 0.8.42');
      assert.equal(pool.items[0].shipped, undefined, platform + ': which X shipped cannot be told, so neither is stamped');
      assert.deepEqual(pool.items[1].shipped, { [platform]: '0.8.42' }, platform + ': CONTROL: a title one note has is stamped');
      assert.equal(st.stamped, 1);
      assert.deepEqual(st.ambiguous, ['X']);
      assert.match(tool.stampWords(st, '0.8.42'), /the ones with no stamp were left \(the note that shipped may now have another title\)\. Set "shipped" on the right one in release\/whats-new-pool\.json by hand; until then a pending one files under every later build and may be stamped a release late: "X"$/);
    }
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a held note (H) is never stamped, and a duplicate title with a held twin (X) is not stamped either', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' }), item('H', 3, 'pending', { since: '0.8.40' })]);
  try {
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [
      item('X', 1, 'held', { since: '0.8.40' }), item('X', 2, 'pending', { since: '0.8.42' }), item('H', 3, 'held', { since: '0.8.40' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.deepEqual(pool.items.map((it) => it.shipped), [undefined, undefined, undefined], 'a held note, or the later twin of one, was stamped');
    assert.equal(st.stamped, 0);
    assert.deepEqual([st.held, st.ambiguous], [['X', 'H'], ['X']]);
    // CONTROL: the same H, pending, is stamped (so the held refusal is what kept it out).
    const ok = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('H', 3, 'pending', { since: '0.8.40' })] };
    assert.equal(tool.stampShipped(ok, 'mac', '0.8.42', r.dir, r.commit, null).stamped, 1);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a note written after the release under a carried title, alone in the pool, is not the carried note: never stamped', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' })]);
  try {
    // The carried X was renamed away since; a new X written in 0.8.44 is the only X now.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('X', 5, 'pending', { since: '0.8.44' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined, 'a note written in 0.8.44 was stamped as shipped in 0.8.42');
    assert.deepEqual(st.ambiguous, ['X']);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a Mac-only and a Windows-only note sharing a title (a pool built in memory; readPool refuses it) stamp per platform', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40', platforms: ['mac'] }), item('X', 2, 'pending', { since: '0.8.40', platforms: ['windows'] })]);
  try {
    for (const platform of ['mac', 'windows']) {
      const pool = { lastProd: '0.8.42', stampsFloor: { [platform]: '0.8.39' }, items: [
        item('X', 1, 'pending', { since: '0.8.40', platforms: ['mac'] }), item('X', 2, 'pending', { since: '0.8.40', platforms: ['windows'] })] };
      const st = tool.stampShipped(pool, platform, '0.8.42', r.dir, r.commit, null);
      assert.equal(st.stamped, 1, platform + ': a per-platform pair was counted as a duplicate');
      assert.deepEqual(st.ambiguous, []);
      const own = pool.items.find((it) => it.platforms[0] === platform);
      assert.deepEqual(own.shipped, { [platform]: '0.8.42' });
    }
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 1: a title reused by a new note after a rename, its since equal to the release, is never stamped', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' })]);
  try {
    // The carried X was renamed after the cut; a new note took the title X, written in 0.8.42. Only one X now.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [
      item('X renamed', 1, 'pending', { since: '0.8.40' }), item('X', 5, 'pending', { since: '0.8.42' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[1].shipped, undefined, 'the new X was stamped as shipped in the release that carried the old one');
    assert.deepEqual(st.ambiguous, ['X']);
    // CONTROL: the same note (same since) is stamped.
    const same = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('X', 1, 'pending', { since: '0.8.40' })] };
    assert.equal(tool.stampShipped(same, 'mac', '0.8.42', r.dir, r.commit, null).stamped, 1);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 1: a title held twice at the build\u2019s commit is not stamped, even if one note has it now', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' }), item('X', 2, 'held', { since: '0.8.40' })]);
  try {
    // At the commit X was pending once and held once; since then the pending one was removed and the held one released.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('X', 2, 'pending', { since: '0.8.40' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined, 'a note that was held when the build was cut was stamped with it');
    assert.deepEqual(st.ambiguous, ['X']);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: CONTROL: readPool already refuses a title twice, so markShown never marks two notes with one title', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-dup-9859-read-'));
  try {
    const f = path.join(dir, 'pool.json');
    fs.writeFileSync(f, JSON.stringify({ items: [item('X', 1, 'pending', { platforms: ['mac'] }), item('X', 2, 'pending', { platforms: ['windows'] })] }));
    assert.throws(() => tool.readPool(f), /the title "X" appears twice/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 2: a carried note with its since copied but its line changed (a split) is not the carried note', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' })]);
  try {
    // After the cut X was split: the old one renamed X2, and a new X written with the same since and a new line.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [
      item('X2', 1, 'pending', { since: '0.8.40' }), item('X', 5, 'pending', { since: '0.8.40', line: 'A different note, in one sentence.' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[1].shipped, undefined, 'the new X was stamped as shipped in the release that carried the old one');
    assert.deepEqual(st.ambiguous, ['X']);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 2: a note carried then and held now is not stamped, and is named', () => {
  const r = buildRepo([item('H', 1, 'pending', { since: '0.8.40' })]);
  try {
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('H', 1, 'held', { since: '0.8.40' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined);
    assert.deepEqual(st.held, ['H']);
    assert.match(tool.stampWords(st, '0.8.42'), /; its title was carried by 0\.8\.42 but the note is held now, so not stamped .*: "H"$/);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 3: on the first stamp, an old note reworded since is named apart with the value to set', () => {
  const r = buildRepo([item('Old', 1, 'pending', { since: '0.8.20' })]);
  try {
    const pool = { lastProd: '0.8.42', items: [item('Old', 1, 'pending', { since: '0.8.20', line: 'Reworded after the cut, in one sentence.' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, '0.8.41');
    assert.equal(pool.items[0].shipped, undefined);
    assert.deepEqual(st.olderReworded, ['Old']);
    assert.deepEqual(st.ambiguous, []);
    assert.match(tool.stampWords(st, '0.8.42'), /reworded since, so not marked older: if each is the same note reworded, set its "shipped" to "before-stamps" by hand, or a pending one files under every later build: "Old"$/);
    // CONTROL: unreworded, it is marked before-stamps.
    const same = { lastProd: '0.8.42', items: [item('Old', 1, 'pending', { since: '0.8.20' })] };
    tool.stampShipped(same, 'mac', '0.8.42', r.dir, r.commit, '0.8.41');
    assert.deepEqual(same.items[0].shipped, { mac: 'before-stamps' });
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 4: a note shown here and only reworded since is stamped from its shown record, not named', () => {
  const r = buildRepo([item('S', 1, 'pending', { since: '0.8.40' })]);
  try {
    const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.39' }, items: [
      item('S', 1, 'shown', { since: '0.8.40', shownIn: '0.8.41', line: 'Copy-edited after it was shown, in one sentence.' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.41' }, 'a reworded shown note was not stamped with the release that showed it');
    assert.deepEqual(st.ambiguous, []);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 4: on Windows, a note the Mac showed and reworded since is named, and the words say on Windows', () => {
  const r = buildRepo([item('S', 1, 'pending', { since: '0.8.40' })]);
  try {
    const pool = { lastProd: '0.8.43', stampsFloor: { windows: '0.8.39' }, items: [
      item('S', 1, 'shown', { since: '0.8.40', shownIn: '0.8.41', line: 'Copy-edited after it was shown, in one sentence.' })] };
    const st = tool.stampShipped(pool, 'windows', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined, 'the Mac\u2019s shown record was used to stamp a Windows release');
    assert.deepEqual(st.ambiguous, ['S']);
    assert.match(tool.stampWords(st, '0.8.42', ' on Windows'), /until then a pending one files under every later build on Windows and may be stamped a release late: "S"$/);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 5: a reused title shown in this release or a later one is not stamped with this release', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' })]);
  try {
    for (const shownIn of ['0.8.42', '0.8.43']) {
      // X renamed after the cut; a new X written in 0.8.43 took the title and was shown in shownIn.
      const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.39' }, items: [
        item('X old', 1, 'shown', { since: '0.8.40', shownIn: '0.8.42' }), item('X', 5, 'shown', { since: '0.8.43', shownIn, line: 'The new X, in one sentence.' })] };
      const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
      assert.equal(pool.items[1].shipped, undefined, 'shown in ' + shownIn + ': the new X was stamped as shipped in 0.8.42');
      assert.deepEqual(st.ambiguous, ['X']);
    }
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 5: a carried note held now is named held, even when reworded or on the first stamp', () => {
  const r = buildRepo([item('H', 1, 'pending', { since: '0.8.20' })]);
  try {
    const pool = { lastProd: '0.8.42', items: [item('H', 1, 'held', { since: '0.8.20', line: 'Reworded and held, in one sentence.' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, '0.8.41');
    assert.deepEqual([st.held, st.ambiguous, st.olderReworded], [['H'], [], []]);
    assert.equal(pool.items[0].shipped, undefined);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859 review 6: a note shown here earlier under a duplicated title is named, not stamped from its record', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' }), item('X', 2, 'pending', { since: '0.8.40', platforms: ['mac'] })]);
  try {
    const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.39' }, items: [item('X', 1, 'shown', { since: '0.8.40', shownIn: '0.8.41' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined);
    assert.deepEqual(st.ambiguous, ['X']);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});
