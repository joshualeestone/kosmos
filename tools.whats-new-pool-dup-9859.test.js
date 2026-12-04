'use strict';
/* kosmos#9859: stampShipped matches the build's notes by TITLE, and titles are not unique. A same-titled note merged
   after the cut, or a held one, must never be stamped with the release; of two notes with one title on a platform,
   neither is, and both are named for a hand stamp. A Mac-only and a Windows-only note may share a title. */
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
      assert.match(tool.stampWords(st, '0.8.42'), /; more than one note has the title, so which shipped cannot be told and none was stamped \(stamp by hand\): "X"$/);
    }
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a held note is never stamped, and a held twin does not hand its stamp to a later note', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' }), item('H', 3, 'pending', { since: '0.8.40' })]);
  try {
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [
      item('X', 1, 'held', { since: '0.8.40' }), item('X', 2, 'pending', { since: '0.8.42' }), item('H', 3, 'held', { since: '0.8.40' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.deepEqual(pool.items.map((it) => it.shipped), [undefined, undefined, undefined], 'a held note, or the later twin of one, was stamped');
    assert.equal(st.stamped, 0);
    // CONTROL: the same H, pending, is stamped (so the held refusal is what kept it out).
    const ok = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('H', 3, 'pending', { since: '0.8.40' })] };
    assert.equal(tool.stampShipped(ok, 'mac', '0.8.42', r.dir, r.commit, null).stamped, 1);
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a note written after the release is never stamped with it, even under a carried title alone in the pool', () => {
  const r = buildRepo([item('X', 1, 'pending', { since: '0.8.40' })]);
  try {
    // The carried X was renamed away since; a new X written in 0.8.44 is the only X now.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('X', 5, 'pending', { since: '0.8.44' })] };
    tool.stampShipped(pool, 'mac', '0.8.42', r.dir, r.commit, null);
    assert.equal(pool.items[0].shipped, undefined, 'a note written in 0.8.44 was stamped as shipped in 0.8.42');
  } finally { fs.rmSync(r.dir, { recursive: true, force: true }); }
});

test('kosmos#9859: a Mac-only and a Windows-only note may share a title; each platform stamps its own', () => {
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
