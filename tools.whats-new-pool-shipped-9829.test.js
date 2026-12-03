'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9829 item 5: when `build` records that a platform's prod serves a version, the notes that build carried (the
 * pool at its own commit) are stamped shipped[platform] = that version, once. Prod is a local file:// pointer and
 * manifest, and the history is a small git repo made for the test (no network), as in tools.whats-new-pool-none-9779.
 *
 *   node --test tools.whats-new-pool-shipped-9829.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const tool = require('./tools/whats-new-pool');

const item = (title, rank, status, extra = {}) => Object.assign({ title, line: `What ${title} does, in one sentence.`, icon: 'tasks', rank, since: '0.8.41', status }, extra);

/* The 0.8.42 cut's commit: web/ with no What's New (it showed none), and the pool as it was then. A second commit has
   no release/ folder, so its pool cannot be read. */
function history() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-repo-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'web')); fs.writeFileSync(path.join(dir, 'web', 'index.html'), 'page');
  fs.mkdirSync(path.join(dir, 'release'));
  fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ lastProd: '0.8.41', items: [
    item('Old', 1, 'shown', { since: '0.8.30', shownIn: '0.8.31' }), item('P', 2, 'pending'), item('W', 3, 'pending', { platforms: ['windows'] }),
    item('Pre', 4, 'pending', { shipped: { mac: '0.8.40' } }), item('H', 6, 'held') ] }));
  git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.42');
  const cut = git('rev-parse', 'HEAD');
  fs.rmSync(path.join(dir, 'release'), { recursive: true });
  git('add', '-A'); git('commit', '-q', '-m', 'a commit with no pool');
  return { dir, cut, nopool: git('rev-parse', 'HEAD') };
}
function prod(commit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-prod-'));
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ version: '0.8.42', manifest: 'kosmos-0.8.42-arm64.manifest.json' }));
  fs.writeFileSync(path.join(dir, 'kosmos-0.8.42-arm64.manifest.json'), JSON.stringify({ manifest: 1, version: '0.8.42', app: { commit, dirty: false } }));
  fs.writeFileSync(path.join(dir, 'latest-win.json'), JSON.stringify({ version: '0.8.42', arch: 'x64' }));
  fs.writeFileSync(path.join(dir, 'kosmos-0.8.42-win-x64.manifest.json'), JSON.stringify({ manifest: 1, version: '0.8.42', app: { commit, dirty: false } }));
  return { dir, env: { KOSMOS_PROD_POINTER_URL: pathToFileURL(path.join(dir, 'latest.json')).href } };
}
/* Today's pool: the cut's items, plus 'Later' written after the cut (so not in 0.8.42). */
function poolFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-pool-'));
  const file = path.join(dir, 'pool.json');
  fs.writeFileSync(file, JSON.stringify({ lastProd: '0.8.41', lastProdWin: '0.8.41', items: [
    item('Old', 1, 'shown', { since: '0.8.30', shownIn: '0.8.31' }), item('P', 2, 'pending'), item('W', 3, 'pending', { platforms: ['windows'] }),
    item('Pre', 4, 'pending', { shipped: { mac: '0.8.40' } }), item('Later', 5, 'pending', { since: '0.8.42' }), item('H', 6, 'held') ] }));
  return { dir, file };
}
const cleanup = (...dirs) => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); };
const byTitle = (file) => Object.fromEntries(tool.readPool(file).items.map((it) => [it.title, it.shipped || null]));

test('kosmos#9829: build stamps exactly the notes the promoted build carried, per platform, once', () => {
  const h = history(); const p = prod(h.cut); const pf = poolFile();
  try {
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(mac.ok, true, mac.because);
    assert.match(mac.note, /1 note\(s\) stamped as shipped in 0\.8\.42/);
    let s = byTitle(pf.file);
    assert.deepEqual(s.P, { mac: '0.8.42' }, 'the note the build carried');
    assert.equal(s.Old, null, 'written before the last release: shipped before the stamps began');
    assert.equal(s.W, null, 'Windows-only: the Mac never shipped it');
    assert.deepEqual(s.Pre, { mac: '0.8.40' }, 'an earlier stamp is never moved');
    assert.equal(s.Later, null, 'written after the cut: not in that build');
    assert.equal(s.H, null, 'review 1: held, so that build\'s notes did not carry it');
    const win = tool.syncWithWinProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(win.ok, true, win.because);
    s = byTitle(pf.file);
    assert.deepEqual(s.P, { mac: '0.8.42', windows: '0.8.42' });
    assert.deepEqual(s.W, { windows: '0.8.42' });
    assert.deepEqual(s.Pre, { mac: '0.8.40', windows: '0.8.42' }, 'the Windows stamp is its own');
    // Once recorded, a second build changes nothing.
    const again = fs.readFileSync(pf.file, 'utf8');
    assert.equal(tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir).ok, true);
    assert.equal(fs.readFileSync(pf.file, 'utf8'), again);
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9829: a commit whose pool cannot be read stamps nothing and says so, and the release is still recorded', () => {
  const h = history(); const p = prod(h.nopool); const pf = poolFile();
  try {
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(mac.ok, true, mac.because);
    assert.match(mac.note, /the pool at [0-9a-f]{40} could not be read, so no note was stamped as shipped in 0\.8\.42/);
    assert.match(mac.note, /node tools\/whats-new-pool\.js stamp 0\.8\.42 --platform=mac --ref=[0-9a-f]{40} --after=0\.8\.41/, 'review 1: says how to stamp it later');
    assert.equal(byTitle(pf.file).P, null);
    assert.equal(tool.readPool(pf.file).lastProd, '0.8.42', 'the release itself is recorded as before');
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9829: the pool refuses a shipped value that is not { mac, windows } versions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-bad-'));
  try {
    for (const bad of ['0.8.42', { mac: 'soon' }, { linux: '0.8.42' }, ['0.8.42'], null]) {
      const f = path.join(dir, 'p.json');
      fs.writeFileSync(f, JSON.stringify({ items: [item('X', 1, 'pending', { shipped: bad })] }));
      assert.throws(() => tool.readPool(f), /has shipped .*; it is \{ "mac": "<version>", "windows": "<version>" \}/, JSON.stringify(bad));
    }
    fs.writeFileSync(path.join(dir, 'ok.json'), JSON.stringify({ items: [item('X', 1, 'pending', { shipped: { mac: '0.8.42', windows: '0.8.43' } })] }));
    assert.doesNotThrow(() => tool.readPool(path.join(dir, 'ok.json')), 'CONTROL: a good value reads');
  } finally { cleanup(dir); }
});

test('kosmos#9829 review 1: no earlier release recorded stamps nothing and says so', () => {
  const pool = { items: [item('P', 1, 'pending')] };
  const st = tool.stampShipped(pool, 'mac', '0.8.42', '/nonexistent', 'a'.repeat(40), null);
  assert.equal(st.stamped, 0);
  assert.match(st.note, /no earlier mac release is recorded/);
  assert.equal(pool.items[0].shipped, undefined);
});

test('kosmos#9829 review 1: `stamp` and `shown --promoted --from-history` stamp by hand what build would, and never move a stamp', () => {
  const h = history(); const pf = poolFile();
  const run = (args) => require('node:child_process').spawnSync(process.execPath, [require.resolve('./tools/whats-new-pool'), ...args, '--pool=' + pf.file],
    { encoding: 'utf8', cwd: h.dir });
  try {
    // The tool reads git at ROOT (this checkout), so the stamp runs as a function against the test repo here,
    // and the CLI is checked for its usage and refusals.
    const pool = tool.readPool(pf.file);
    const st = tool.stampShipped(pool, 'mac', '0.8.42', h.dir, h.cut, '0.8.41');
    assert.equal(st.stamped, 1);
    assert.deepEqual(pool.items.find((it) => it.title === 'P').shipped, { mac: '0.8.42' });
    assert.equal(tool.stampShipped(pool, 'mac', '0.8.43', h.dir, h.cut, '0.8.41').stamped, 0, 'a stamp is never moved');
    const bad = run(['stamp', '0.8.42', '--platform=linux', '--ref=' + h.cut, '--after=0.8.41']);
    assert.equal(bad.status, 2); assert.match(bad.stderr, /stamp needs <version> --platform=mac\|windows/);
    const noAfter = run(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut]);
    assert.equal(noAfter.status, 2, 'CONTROL: --after is required');
    const misplaced = run(['notes', '0.8.42', '--platform=mac', '--out=/dev/null', '--after=0.8.41']);
    assert.equal(misplaced.status, 2); assert.match(misplaced.stderr, /--after does not go with notes/);
    // shown --promoted --from-history stamps (source: the stamp call sits beside markShown with the ref and prevProd).
    const src = fs.readFileSync(require.resolve('./tools/whats-new-pool'), 'utf8');
    assert.match(src, /fromHist \? stampShipped\(pool, 'mac', version, ROOT, opt\(argv, 'ref', ''\), prevProd\)/);
  } finally { cleanup(h.dir, pf.dir); }
});
