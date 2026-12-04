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

/* The 0.8.42 cut's commit: web/ with its What's New (P), and the pool as it was then. A second commit has
   no release/ folder, so its pool cannot be read. */
function history() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-repo-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'web')); fs.writeFileSync(path.join(dir, 'web', 'index.html'), 'page');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.8.42' }));   // review 5: stamp checks the ref is that build
  // What the 0.8.42 build showed (read by `shown --from-history`).
  fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'tasks', title: 'P', line: 'What P does, in one sentence.' }] }));
  fs.mkdirSync(path.join(dir, 'release'));
  fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ lastProd: '0.8.41', items: [
    item('Old', 1, 'shown', { since: '0.8.30', shownIn: '0.8.31' }), item('P', 2, 'pending'), item('W', 3, 'pending', { platforms: ['windows'] }),
    item('Pre', 4, 'pending', { shipped: { mac: '0.8.40' } }), item('H', 6, 'held'), item('OldP', 7, 'pending', { since: '0.8.30' }) ] }));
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
    item('Pre', 4, 'pending', { shipped: { mac: '0.8.40' } }), item('Later', 5, 'pending', { since: '0.8.42' }), item('H', 6, 'held'), item('OldP', 7, 'pending', { since: '0.8.30' }) ] }));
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
    assert.deepEqual(s.Old, { mac: 'before-stamps' }, 'written before the floor: marked once as shipped before the stamps began');
    assert.equal(s.W, null, 'Windows-only: the Mac never shipped it');
    assert.deepEqual(s.Pre, { mac: '0.8.40' }, 'an earlier stamp is never moved');
    assert.equal(s.Later, null, 'written after the cut: not in that build');
    assert.equal(s.H, null, 'review 1: held, so that build\'s notes did not carry it');
    assert.deepEqual(s.OldP, { mac: 'before-stamps' }, 'review 3/4: pending but written before the floor, so it predates the stamps');
    assert.deepEqual(tool.readPool(pf.file).stampsFloor, { mac: '0.8.41' }, 'review 3: the floor is set once, at the first stamp');
    const win = tool.syncWithWinProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(win.ok, true, win.because);
    s = byTitle(pf.file);
    assert.deepEqual(s.P, { mac: '0.8.42', windows: '0.8.42' });
    assert.deepEqual(s.W, { windows: '0.8.42' });
    assert.deepEqual(s.Pre, { mac: '0.8.40', windows: '0.8.42' }, 'the Windows stamp is its own');
    assert.deepEqual(tool.readPool(pf.file).stampsFloor, { mac: '0.8.41', windows: '0.8.41' });
    // Once recorded, a second build returns early ("already records"), so it writes nothing at all.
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
    assert.match(mac.note, /That commit has no release\/whats-new-pool\.json, so its notes cannot be told from it: they stay filed under the version each was written in/, 'review 5: says what happens to them');
    assert.doesNotMatch(mac.note, /fetch that commit/, '#9841 review 3: a commit this checkout has needs no fetch');
    // Review 7: once the platform has stamps, an unstamped release's notes are filed under later builds instead.
    const floored = { stampsFloor: { mac: '0.8.40' }, items: [item('P', 1, 'pending')] };
    const st = tool.stampShipped(floored, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.match(st.note, /cannot be told from it: the ones still pending are filed under each later build and stamped by the next release recorded here, one release late or more$/);
    // #9841 review 3: the commit is here and has no pool file, so a stamp command would only repeat this; the command for
    // a commit not fetched yet is pinned in "a commit this checkout does not have says fetch it".
    assert.doesNotMatch(mac.note, /whats-new-pool\.js stamp /);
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
  assert.match(st.note, /they stay filed under the version each was written in, and the next mac release recorded here starts the stamps$/);
  assert.doesNotMatch(st.note, /stamp 0\.8\.42/, 'review 6: no command, since there is no --after to give');
  assert.equal(pool.items[0].shipped, undefined);
});

const quiet = (fn) => { const w = process.stdout.write, e = process.stderr.write; let said = ''; process.stdout.write = (x) => { said += x; return true; }; process.stderr.write = (x) => { said += x; return true; }; try { return { code: fn(), said }; } finally { process.stdout.write = w; process.stderr.write = e; } };

test('kosmos#9829 review 2: `stamp` stamps by hand what build would, writes the pool, never moves a stamp, and refuses what it cannot do', () => {
  const h = history(); const pf = poolFile();
  const recorded = (v) => { const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = v; fs.writeFileSync(pf.file, JSON.stringify(j)); };
  // Review 6: stamp reads what prod serves; here prod serves 0.8.42 from the cut (never the real prod over the network).
  const p = prod(h.cut); const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    recorded('0.8.41');
    const early = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(early.code, 2, 'review 3: a version the pool does not record as prod is refused');
    assert.match(early.said, /0\.8\.42 is not recorded as mac prod \(the pool records 0\.8\.41\)/);
    recorded('0.8.43');
    const noAfter = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--pool=' + pf.file], h.dir));
    assert.equal(noAfter.code, 2, 'review 3: before the first stamp, --after is required');
    assert.match(noAfter.said, /mac has no stamp yet, so give --after=<the mac release before 0\.8\.42>/);
    const r = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(r.code, 0, r.said);
    assert.match(r.said, /^1 note\(s\) stamped as shipped in 0\.8\.42 on mac \(and 2 older note\(s\) marked as shipped before the stamps began\); stamped: "P"; marked older and never shown \(check these\): "OldP": commit release\/whats-new-pool\.json on a branch and merge it to main$/m,
      'review 5: the titles are named, so a wrong guess can be seen');
    assert.deepEqual(byTitle(pf.file).P, { mac: '0.8.42' }, 'written to the pool file');
    const again = fs.readFileSync(pf.file, 'utf8');
    const r2 = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--pool=' + pf.file], h.dir));   // floor set: no --after
    assert.equal(r2.code, 0, r2.said);
    assert.match(r2.said, /^0 note\(s\) stamped as shipped in 0\.8\.42 on mac:/m);
    assert.equal(fs.readFileSync(pf.file, 'utf8').replace(/\s/g, ''), again.replace(/\s/g, ''), 'running it again moves nothing');
    // Review 5: the ref must be that version's build (a later main commit would stamp notes written after the cut).
    const wrongRef = quiet(() => tool.main(['stamp', '0.8.43', '--platform=mac', '--ref=' + h.cut, '--pool=' + pf.file], h.dir));
    assert.equal(wrongRef.code, 2, wrongRef.said);
    assert.match(wrongRef.said, /package\.json at [0-9a-f]{40} says 0\.8\.42, not 0\.8\.43: give the commit 0\.8\.43 was built from/);
    const refused = [
      [['stamp', '0.8.42', '--platform=linux', '--ref=' + h.cut, '--after=0.8.41'], /stamp needs <version> --platform=mac\|windows/],
      [['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.42'], /--after=0\.8\.42 is not older than 0\.8\.42/],
      [['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.41', '--out=/dev/null'], /--out=\/dev\/null does not go with stamp/],
      [['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.41', '--from-history'], /--from-history does not go with stamp/],
      [['notes', '0.8.42', '--platform=mac', '--out=/dev/null', '--after=0.8.41'], /--after does not go with notes/],
      // Review 4: once there is a floor, --after would be ignored, so it is refused; nothing at or below the floor.
      [['stamp', '0.8.43', '--platform=mac', '--ref=' + h.cut, '--after=0.7.1'], /mac has had stamps since 0\.8\.41, so --after is not used/],
      [['stamp', '0.8.41', '--platform=mac', '--ref=' + h.cut], /0\.8\.41 is not newer than mac's stamp floor 0\.8\.41/],
      // Review 6: a branch name cannot be checked as the build; a sha prod does not name is refused. kosmos#9841: a prefix
      // this checkout does not have stays a prefix and is refused; one it has is that commit (the next test).
      [['stamp', '0.8.43', '--platform=mac', '--ref=main'], /--ref must be the commit 0\.8\.43 was built from .* not a branch or a tag/],
      [['stamp', '0.8.43', '--platform=mac', '--ref=abcdef0123'], /--ref must be the commit 0\.8\.43 was built from/],
      [['stamp', '0.8.43', '--platform=mac', '--ref=' + h.cut.slice(0, 10)], /package\.json at [0-9a-f]{40} says 0\.8\.42, not 0\.8\.43/],
    ];
    const before = fs.readFileSync(pf.file, 'utf8');
    for (const [args, said] of refused) {
      const x = quiet(() => tool.main(args.concat('--pool=' + pf.file), h.dir));
      assert.equal(x.code, 2, args.join(' ') + ': ' + x.said); assert.match(x.said, said, args.join(' '));
    }
    assert.equal(fs.readFileSync(pf.file, 'utf8'), before, 'a refusal writes nothing');
    const other = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.nopool, '--pool=' + pf.file], h.dir));
    assert.equal(other.code, 2, other.said);
    assert.match(other.said, new RegExp('mac prod serves 0\\.8\\.42 built from ' + h.cut + ', not ' + h.nopool + ': give that commit'), 'review 6');
    process.env.KOSMOS_PROD_POINTER_URL = pathToFileURL(path.join(p.dir, 'missing.json')).href;
    const noProd = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.nopool, '--pool=' + pf.file], h.dir));
    assert.equal(noProd.code, 2, noProd.said);
    assert.match(noProd.said, /mac prod could not be read .*cannot be checked as the build of 0\.8\.42; run it again when prod answers; nothing stamped/, 'review 7: never a silent skip');
    const p2 = prod(h.nopool);   // prod names the commit whose pool cannot be read
    try {
      process.env.KOSMOS_PROD_POINTER_URL = p2.env.KOSMOS_PROD_POINTER_URL;
      const unread = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.nopool, '--pool=' + pf.file], h.dir));
      assert.equal(unread.code, 3, 'an unreadable pool is a failure, not a silent 0: ' + unread.said);
    } finally { cleanup(p2.dir); }
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});

test('kosmos#9829 review 2: `shown --promoted --from-history` stamps the release it records, from the version before it', () => {
  const h = history(); const pf = poolFile(); const pf2 = poolFile();
  // Review 7: it checks --ref as `stamp` does, against a prod we control (never the real one over the network).
  const p = prod(h.cut); const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    const r = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--from-history', '--ref=' + h.cut, '--pool=' + pf.file], h.dir));
    assert.equal(r.code, 0, r.said);
    assert.match(r.said, /1 highlight\(s\) marked shown in prod 0\.8\.42 .*; 1 note\(s\) stamped as shipped in 0\.8\.42/);
    assert.deepEqual(byTitle(pf.file).P, { mac: '0.8.42' });
    assert.equal(tool.readPool(pf.file).lastProd, '0.8.42');
    const none = quiet(() => tool.main(['shown', '0.8.43', '--promoted', '--none', '--pool=' + pf.file], h.dir));
    assert.equal(none.code, 0, none.said);
    assert.match(none.said, /stamp 0\.8\.43 --platform=mac --ref=<the commit it was built from>$/m, 'review 3: the floor is set, so no --after');
    // Review 7: a --ref that is not the build prod names records the promote but stamps nothing (a later main commit
    // still shows V's What's New, and would stamp notes written after the cut).
    const later = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--from-history', '--ref=' + h.nopool, '--pool=' + pf2.file], h.dir));
    assert.equal(later.code, 0, later.said);
    assert.match(later.said, new RegExp('no note was stamped as shipped in 0\\.8\\.42 \\(mac prod serves 0\\.8\\.42 built from ' + h.cut + ', not ' + h.nopool));
    assert.ok(!byTitle(pf2.file).P, 'nothing stamped');
    assert.equal(tool.readPool(pf2.file).lastProd, '0.8.42', 'the promote is still recorded');
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, pf2.dir, p.dir);
  }
});

test('kosmos#9829 review 2 and 7: a note already shown on that platform in an earlier release is stamped with that release, never late', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-floor-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const items = () => [
      item('Was', 1, 'shown', { shownIn: '0.8.41' }),               // the Mac showed it in 0.8.41: shipped by then
      item('Now', 2, 'shown', { shownIn: '0.8.42' }),               // CONTROL: shown in the release being recorded
      item('WinWas', 3, 'shown', { shownIn: '0.8.41', platforms: ['windows'] }),
    ];
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: items() }));
    git('add', '.'); git('commit', '-q', '-m', 'cut');
    const c = git('rev-parse', 'HEAD');
    const mac = { items: items() };
    const st = tool.stampShipped(mac, 'mac', '0.8.42', dir, c, '0.8.41');
    assert.equal(st.stamped, 1);
    assert.deepEqual(st.earlierTitles, ['Was']);
    // Review 7: stamped with the release that showed it, not left to since (which can be older than any release that
    // carried it, when a release in between was recorded without a stamp).
    assert.deepEqual(mac.items.map((it) => it.shipped || null), [{ mac: '0.8.41' }, { mac: '0.8.42' }, null]);
    const win = { items: items() };
    tool.stampShipped(win, 'windows', '0.8.42', dir, c, '0.8.41');
    assert.deepEqual(win.items.map((it) => it.shipped || null), [{ windows: '0.8.42' }, { windows: '0.8.42' }, { windows: '0.8.41' }],
      'shown is the Mac\'s record: Windows had not shown Was; it had shown WinWas');
    // Review 7's case: written as 0.8.43 and shown in 0.8.44, which was recorded without a stamp; recorded at 0.8.45.
    const late = { stampsFloor: { mac: '0.8.42' }, items: [item('X', 1, 'shown', { since: '0.8.43', shownIn: '0.8.44' })] };
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify(late));
    git('add', '.'); git('commit', '-q', '-m', 'later');
    tool.stampShipped(late, 'mac', '0.8.45', dir, git('rev-parse', 'HEAD'), '0.8.44');
    assert.deepEqual(late.items[0].shipped, { mac: '0.8.44' });
    assert.deepEqual(require('./engine/releasenotes').notesFor(late, '0.8.46', 'mac').map((n) => n.version), ['0.8.44'], 'never filed under 0.8.43');
  } finally { cleanup(dir); }
});

test('kosmos#9829 review 3: a note merged after a cut with an older since is stamped by the release that carries it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-late-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    // 0.8.44's commit carries B, written as 0.8.42 (main's version that day) and merged after the 0.8.43 cut.
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item('B', 1, 'pending', { since: '0.8.42' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.44');
    const c = git('rev-parse', 'HEAD');
    const pool = { lastProd: '0.8.44', stampsFloor: { mac: '0.8.42' }, items: [item('B', 1, 'pending', { since: '0.8.42' })] };
    assert.equal(tool.stampShipped(pool, 'mac', '0.8.44', dir, c, '0.8.43').stamped, 1);
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.44' });
    assert.deepEqual(pool.stampsFloor, { mac: '0.8.42' }, 'the floor is never moved');
    const noFloor = { lastProd: '0.8.44', items: [item('B', 1, 'pending', { since: '0.8.42' })] };
    assert.equal(tool.stampShipped(noFloor, 'mac', '0.8.44', dir, c, '0.8.43').stamped, 0, 'CONTROL: a floor of the last release drops it');
    const same = { lastProd: '0.8.44', items: [item('B', 1, 'pending', { since: '0.8.42' })] };
    const st = tool.stampShipped(same, 'mac', '0.8.44', dir, c, '0.8.44');
    assert.equal(st.stamped, 0); assert.equal(same.stampsFloor, undefined, 'a floor not older than the version is never set');
    assert.match(st.note, /stamp 0\.8\.44 --platform=mac --ref=[0-9a-f]{40} --after=<the mac release before it>/);
  } finally { cleanup(dir); }
});

test('kosmos#9829 review 3: readPool refuses a shipped or stampsFloor value no build could read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-strict-'));
  try {
    const f = path.join(dir, 'p.json');
    for (const bad of [{ shipped: { mac: ['0.8.42'] } }, { shipped: { mac: '0.8.1234567' } }]) {
      fs.writeFileSync(f, JSON.stringify({ items: [item('X', 1, 'pending', bad)] }));
      assert.throws(() => tool.readPool(f), /has shipped/, JSON.stringify(bad));
    }
    for (const bad of [['0.8.42'], { mac: 42 }, { linux: '0.8.42' }]) {
      fs.writeFileSync(f, JSON.stringify({ stampsFloor: bad, items: [item('X', 1, 'pending')] }));
      assert.throws(() => tool.readPool(f), /stampsFloor is/, JSON.stringify(bad));
    }
    fs.writeFileSync(f, JSON.stringify({ stampsFloor: { mac: '0.8.42' }, items: [item('X', 1, 'pending', { shipped: { mac: '0.8.43' } })] }));
    assert.doesNotThrow(() => tool.readPool(f), 'CONTROL');
  } finally { cleanup(dir); }
});

test('kosmos#9829 review 4: after the first stamp, a note merged late with a since BELOW the floor is still stamped, and the first stamp marks the old ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-below-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    const write = (items) => { fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items })); git('add', '.'); git('commit', '-q', '-m', 'c'); return git('rev-parse', 'HEAD'); };
    // First stamp, 0.8.44 (floor 0.8.43): Old (since 0.8.40) is marked; New (0.8.43) stamped.
    const c44 = write([item('Old', 1, 'pending', { since: '0.8.40' }), item('New', 2, 'pending', { since: '0.8.43' })]);
    const pool = { lastProd: '0.8.44', items: [item('Old', 1, 'pending', { since: '0.8.40' }), item('New', 2, 'pending', { since: '0.8.43' }), item('Late', 3, 'pending', { since: '0.8.42' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.44', dir, c44, '0.8.43');
    assert.deepEqual([st.stamped, st.legacy], [1, 1]);
    assert.deepEqual(pool.items.map((it) => it.shipped || null), [{ mac: 'before-stamps' }, { mac: '0.8.44' }, null], 'Late was not in 0.8.44');
    // 0.8.45 carries Late (since 0.8.42, below the floor): stamped.
    const c45 = write([item('Old', 1, 'pending', { since: '0.8.40' }), item('New', 2, 'pending', { since: '0.8.43' }), item('Late', 3, 'pending', { since: '0.8.42' })]);
    const st2 = tool.stampShipped(pool, 'mac', '0.8.45', dir, c45, '0.8.44');
    assert.deepEqual([st2.stamped, st2.legacy], [1, 0]);
    assert.deepEqual(pool.items[2].shipped, { mac: '0.8.45' });
    assert.deepEqual(pool.items[0].shipped, { mac: 'before-stamps' }, 'a marker is never moved');
    const rn = require('./engine/releasenotes');
    assert.deepEqual(rn.notesFor(pool, '0.8.46', 'mac').map((n) => n.title + '@' + n.version).sort(), ['Late@0.8.45', 'New@0.8.44', 'Old@0.8.40']);
  } finally { cleanup(dir); }
});

/* Review 5: the messages a person acts on, each run through the real path. One small repo per case: web/whats-new.json
   (what that build showed), its pool, and a file:// prod naming the commit. */
function releaseRepo({ shows = [{ icon: 'tasks', title: 'P', line: 'What P does, in one sentence.' }], prodVersion = '0.8.42', winVersion = '0.8.41', commit, lastProd = '0.8.41', lastProdWin = '0.8.41' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-msg-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'web')); fs.mkdirSync(path.join(dir, 'release'));
  fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version: prodVersion, highlights: shows }));
  fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item('P', 1, 'pending')] }));
  git('add', '.'); git('commit', '-q', '-m', 'cut');
  const real = git('rev-parse', 'HEAD');
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-msgprod-'));
  const c = commit || real;
  fs.writeFileSync(path.join(p, 'latest.json'), JSON.stringify({ version: prodVersion, manifest: 'm.json' }));
  fs.writeFileSync(path.join(p, 'm.json'), JSON.stringify({ manifest: 1, version: prodVersion, app: { commit: c, dirty: false } }));
  fs.writeFileSync(path.join(p, 'latest-win.json'), JSON.stringify({ version: winVersion, arch: 'x64' }));
  fs.writeFileSync(path.join(p, `kosmos-${winVersion}-win-x64.manifest.json`), JSON.stringify({ manifest: 1, version: winVersion, app: { commit: c, dirty: false } }));
  const pool = path.join(p, 'pool.json');
  fs.writeFileSync(pool, JSON.stringify({ lastProd, lastProdWin, items: [item('P', 1, 'pending')] }));
  return { dir, p, pool, commit: c, env: { KOSMOS_PROD_POINTER_URL: pathToFileURL(path.join(p, 'latest.json')).href } };
}

test('kosmos#9829 review 5: a refusal that sends a person to record by hand says how to stamp, with the real values', () => {
  const r = releaseRepo({ commit: 'b'.repeat(40) });   // a commit this checkout lacks
  try {
    const mac = tool.syncWithProd(tool.readPool(r.pool), r.pool, r.env, r.dir);
    assert.equal(mac.ok, false);
    assert.match(mac.because, /Once 0\.8\.42 is recorded by hand and that commit is fetched, stamp its notes: node tools\/whats-new-pool\.js stamp 0\.8\.42 --platform=mac --ref=b{40} --after=0\.8\.41 \(if it can never be fetched, they stay filed under the version each was written in\)$/);
  } finally { cleanup(r.dir, r.p); }
  const rw = releaseRepo({ commit: 'b'.repeat(40), prodVersion: '0.8.41', winVersion: '0.8.42' });
  try {
    const win = tool.syncWithWinProd(tool.readPool(rw.pool), rw.pool, rw.env, rw.dir);
    assert.equal(win.ok, false);
    assert.match(win.because, /stamp 0\.8\.42 --platform=windows --ref=b{40} --after=0\.8\.41 \(if it can never be fetched/);
  } finally { cleanup(rw.dir, rw.p); }
  // What today's rules reject (an icon the window does not have): the stamp hint, without the fetch part.
  const rj = releaseRepo({ shows: [{ icon: 'no-such-icon', title: 'P', line: 'What P does, in one sentence.' }] });
  try {
    const mac = tool.syncWithProd(tool.readPool(rj.pool), rj.pool, rj.env, rj.dir);
    assert.equal(mac.ok, false, 'premise: the window rules reject it');
    assert.match(mac.because, /today's window rules reject it/);
    assert.match(mac.because, /\. Once 0\.8\.42 is recorded by hand, stamp its notes: node tools\/whats-new-pool\.js stamp 0\.8\.42 --platform=mac --ref=[0-9a-f]{40} --after=0\.8\.41$/);
  } finally { cleanup(rj.dir, rj.p); }
});

test('kosmos#9829 review 5: the sync says what it stamped on Windows, and a release recorded two past says its stamps are late', () => {
  const r = releaseRepo({ lastProd: '0.8.40', winVersion: '0.8.42', lastProdWin: '0.8.40' });
  try {
    const mac = tool.syncWithProd(tool.readPool(r.pool), r.pool, r.env, r.dir);
    assert.equal(mac.ok, true, mac.because);
    assert.match(mac.note, /Notes that version carried were just stamped as shipped in 0\.8\.42, one release late; correct their "shipped" by hand/);
    const win = tool.syncWithWinProd(tool.readPool(r.pool), r.pool, r.env, r.dir);
    assert.equal(win.ok, true, win.because);
    assert.match(win.note, /1 note\(s\) stamped as shipped in 0\.8\.42 on Windows; stamped: "P"/);
    assert.match(win.note, /Notes that version carried were just stamped as shipped in 0\.8\.42 on Windows, one release late; correct their "shipped" by hand/, 'review 7: the Windows twin');
  } finally { cleanup(r.dir, r.p); }
  const next = releaseRepo({ lastProd: '0.8.41' });
  try {
    const mac = tool.syncWithProd(tool.readPool(next.pool), next.pool, next.env, next.dir);
    assert.doesNotMatch(mac.note, /one release late/, 'CONTROL: the very next release is not late');
  } finally { cleanup(next.dir, next.p); }
});

test('kosmos#9829 review 5: a build that refuses after its sync still says what the sync stamped (no later build says it again)', () => {
  const r = releaseRepo();
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = r.env.KOSMOS_PROD_POINTER_URL;
  try {
    const b = quiet(() => tool.main(['build', '0.8.43', '--pool=' + r.pool, '--out=' + path.join(r.p, 'out.json')], r.dir));
    assert.equal(b.code, 3, 'premise: nothing left to show, so build refuses after recording prod');
    assert.match(b.said, /The pool was already updated to record prod 0\.8\.42: commit release\/whats-new-pool\.json to main\.\) Prod serves 0\.8\.42: .*1 note\(s\) stamped as shipped in 0\.8\.42; stamped: "P"/);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(r.dir, r.p);
  }
});

test('kosmos#9829 review 5: `shown --none` before any stamp names the release before it, read before it is recorded', () => {
  const r = releaseRepo();
  try {
    const n = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--none', '--pool=' + r.pool], r.dir));
    assert.equal(n.code, 0, n.said);
    assert.match(n.said, /stamp 0\.8\.42 --platform=mac --ref=<the commit it was built from> --after=0\.8\.41$/m);
  } finally { cleanup(r.dir, r.p); }
});

test('kosmos#9829 review 5: a note carried by the build but renamed since is named, not silently left unstamped', () => {
  const h = history(); const pf = poolFile();
  try {
    // A notes-only item (a renamed What's New highlight is already refused by markShown).
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.items.find((it) => it.title === 'Pre').title = 'Pre renamed'; fs.writeFileSync(pf.file, JSON.stringify(j));
    const st = tool.stampShipped(tool.readPool(pf.file), 'mac', '0.8.42', h.dir, h.cut, '0.8.41');
    assert.deepEqual(st.missing, ['Pre']);
    const p = prod(h.cut);
    try {
      const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
      assert.equal(mac.ok, true, mac.because);
      assert.match(mac.note, /carried by 0\.8\.42 but not in the pool now \(renamed or removed\), so not stamped: "Pre"/);
    } finally { cleanup(p.dir); }
  } finally { cleanup(h.dir, pf.dir); }
});

test('kosmos#9841: a prod manifest naming its commit by a prefix stamps through the printed command, as the full sha would', () => {
  const h = history(); const pf = poolFile();
  const short = h.cut.slice(0, 12);
  const p = prod(short); const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    // What a hint prints is --ref=<the manifest's commit>, here the prefix.
    const r = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + short, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(r.code, 0, r.said);
    assert.deepEqual(byTitle(pf.file).P, { mac: '0.8.42' });
    // CONTROL: the same prefix with prod naming a different commit is refused, so the prefix is checked, not trusted.
    const p2 = prod(h.nopool);
    try {
      process.env.KOSMOS_PROD_POINTER_URL = p2.env.KOSMOS_PROD_POINTER_URL;
      const pf2 = poolFile(); const j2 = JSON.parse(fs.readFileSync(pf2.file, 'utf8')); j2.lastProd = '0.8.42'; fs.writeFileSync(pf2.file, JSON.stringify(j2));
      const x = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + short, '--after=0.8.41', '--pool=' + pf2.file], h.dir));
      assert.equal(x.code, 2, x.said);
      assert.match(x.said, new RegExp('mac prod serves 0\\.8\\.42 built from ' + h.nopool + ', not ' + h.cut));
      cleanup(pf2.dir);
    } finally { cleanup(p2.dir); }
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});

test('kosmos#9841: a Mac-only note sharing its title with a Windows-only note is not stamped by a Windows release', () => {
  // carried is a set of TITLES from notesFor(windows); nothing makes titles unique, so the platform check in
  // stampShipped is what keeps the Mac note's record its own.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-dup-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    const items = [item('Same', 1, 'pending', { platforms: ['mac'] }), item('Same', 2, 'pending', { platforms: ['windows'] })];
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ lastProdWin: '0.8.41', items }));
    git('add', '.'); git('commit', '-q', '-m', 'c');
    const pool = { lastProdWin: '0.8.42', stampsFloor: { windows: '0.8.40' }, items: JSON.parse(JSON.stringify(items)) };
    const st = tool.stampShipped(pool, 'windows', '0.8.42', dir, git('rev-parse', 'HEAD'), null);
    assert.equal(st.stamped, 1, JSON.stringify(st));
    assert.equal(pool.items[0].shipped, undefined, 'the Mac-only note was stamped by a Windows release');
    assert.deepEqual(pool.items[1].shipped, { windows: '0.8.42' });
  } finally { cleanup(dir); }
});

test('kosmos#9841: an unreadable commit after the floor still stamps the notes that release showed, never another release\u2019s', () => {
  const h = history(); const p = prod(h.nopool); const pf = poolFile();
  try {
    // A pool with stamps (floor 0.8.40), recording 0.8.42 whose commit has no pool to read; P is what 0.8.42 showed.
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.stampsFloor = { mac: '0.8.40' };
    j.items.push(item('ShownEarlier', 8, 'shown', { shownIn: '0.8.41' }), item('Wshown', 9, 'shown', { shownIn: '0.8.42', platforms: ['windows'] }));
    fs.writeFileSync(pf.file, JSON.stringify(j));
    // What 0.8.42 showed is read from the cut, so mark P shown there first, as build does.
    const pool = tool.readPool(pf.file);
    for (const it of pool.items) if (it.title === 'P') { it.status = 'shown'; it.shownIn = '0.8.42'; }
    const st = tool.stampShipped(pool, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.equal(st.stamped, 1, JSON.stringify(st));
    const by = Object.fromEntries(pool.items.map((it) => [it.title, it.shipped || null]));
    assert.deepEqual(by.P, { mac: '0.8.42' }, 'the note 0.8.42 showed is stamped with it');
    assert.equal(by.ShownEarlier, null, 'CONTROL: a note shown in another release is not stamped with this one');
    assert.equal(by.Wshown, null, 'CONTROL: a Windows-only note is not stamped by a Mac release');
    assert.equal(by.Later, null, 'CONTROL: a pending note waits for the commit');
    assert.deepEqual(by.Pre, { mac: '0.8.40' }, 'CONTROL: an earlier stamp is never moved');
    assert.match(st.note, /could not be read, so only the 1 note\(s\) 0\.8\.42 showed were stamped as shipped in it \("P"\)\. That commit has no release/);
    // CONTROL: before the first stamp nothing is stamped from shown (a shown note files under since by design).
    const p2 = tool.readPool(pf.file); delete p2.stampsFloor;
    for (const it of p2.items) if (it.title === 'P') { it.status = 'shown'; it.shownIn = '0.8.42'; }
    const st2 = tool.stampShipped(p2, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.equal(st2.stamped, 0); assert.match(st2.note, /so no note was stamped as shipped in 0\.8\.42/);
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9841: a Windows release stamps only Windows-only shown notes; stampHint (a release recorded by hand) still says its shown notes wait', () => {
  const h = history();
  try {
    // An untagged note marked shown in 0.8.42 is the Mac's record: a Windows 0.8.42 with an unreadable commit leaves it.
    const pool = { lastProdWin: '0.8.42', stampsFloor: { windows: '0.8.40' }, items: [
      item('Both', 1, 'shown', { shownIn: '0.8.42' }), item('Wonly', 2, 'shown', { shownIn: '0.8.42', platforms: ['windows'] }) ] };
    const st = tool.stampShipped(pool, 'windows', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.equal(pool.items[0].shipped, undefined, 'the Mac\u2019s shown note was stamped by a Windows release');
    assert.deepEqual(pool.items[1].shipped, { windows: '0.8.42' });
    assert.equal(st.stamped, 1);
  } finally { cleanup(h.dir); }
  // A release a person records by hand marks nothing itself, so its hint keeps saying the shown ones wait.
  const r = releaseRepo({ commit: 'b'.repeat(40) });
  try {
    const j = JSON.parse(fs.readFileSync(r.pool, 'utf8')); j.stampsFloor = { mac: '0.8.40' }; fs.writeFileSync(r.pool, JSON.stringify(j));
    const mac = tool.syncWithProd(tool.readPool(r.pool), r.pool, r.env, r.dir);
    assert.equal(mac.ok, false);
    assert.match(mac.because, /one release late or more, and the ones it marked shown file under the version each was written in until stamped by hand\)$/);
  } finally { cleanup(r.dir, r.p); }
});

test('kosmos#9841 review 1: through the real paths, an unreadable commit stamps only what that release showed and could carry, and stamp writes it', () => {
  // build's sync: prod serves 0.8.42 from a commit whose pool cannot be read; the pool has a floor.
  const h = history(); const p = prod(h.nopool); const pf = poolFile();
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  try {
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.stampsFloor = { mac: '0.8.40' };
    // Written after 0.8.42 yet marked shown in it by hand: 0.8.42 could not have carried it.
    j.items.push(item('Future', 9, 'shown', { since: '0.8.43', shownIn: '0.8.42' }));
    fs.writeFileSync(pf.file, JSON.stringify(j));
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(mac.ok, true, mac.because);
    const by = byTitle(pf.file);
    assert.deepEqual(by.P, { mac: '0.8.42' }, 'the note the release showed (marked by the sync from its What\u2019s New) is stamped with it');
    assert.equal(by.Future, null, 'a note written after the release is never stamped with it (early)');
    assert.equal(by.Later, null, 'CONTROL: a pending note waits for the commit');
    assert.match(mac.note, /only the 1 note\(s\) 0\.8\.42 showed were stamped as shipped in it \("P"\)/);

    // `stamp` by hand on the same state writes what it stamps, even though it also reports the unreadable pool.
    const pf2 = poolFile(); const j2 = JSON.parse(fs.readFileSync(pf2.file, 'utf8'));
    j2.lastProd = '0.8.42'; j2.stampsFloor = { mac: '0.8.40' };
    for (const it of j2.items) if (it.title === 'P') { it.status = 'shown'; it.shownIn = '0.8.42'; }
    fs.writeFileSync(pf2.file, JSON.stringify(j2));
    process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
    const short = h.nopool.slice(0, 10);
    const r = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + short, '--pool=' + pf2.file], h.dir));
    assert.equal(r.code, 3, r.said);
    assert.match(r.said, /^--ref [0-9a-f]{10} is [0-9a-f]{40}: the pool at /);
    assert.match(r.said, /\. The notes it names as stamped are written to the pool: commit it$/m);
    assert.deepEqual(byTitle(pf2.file).P, { mac: '0.8.42' }, 'stamp said it stamped P and did not write it');
    cleanup(pf2.dir);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, p.dir, pf.dir);
  }
});

test('kosmos#9841 review 1: shown --promoted --from-history takes a short --ref, and stamps as with the full one', () => {
  const h = history(); const p = prod(h.cut); const pf = poolFile();
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    const r = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--from-history', '--ref=' + h.cut.slice(0, 10), '--pool=' + pf.file], h.dir));
    assert.equal(r.code, 0, r.said);
    assert.deepEqual(byTitle(pf.file).P, { mac: '0.8.42' }, 'a short --ref recorded the release but stamped nothing');
    assert.doesNotMatch(r.said, /no note was stamped/);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, p.dir, pf.dir);
  }
});

test('kosmos#9841 review 1: two promotes before one build still say the stamps are one release late, unreadable commit or not', () => {
  const r = releaseRepo({ prodVersion: '0.8.43', lastProd: '0.8.41' });
  try {
    const j = JSON.parse(fs.readFileSync(r.pool, 'utf8')); j.stampsFloor = { mac: '0.8.40' };
    j.items = [item('P', 1, 'pending', { since: '0.8.42' })]; fs.writeFileSync(r.pool, JSON.stringify(j));
    // Point prod's manifest at a commit with no pool to read: the repo's own commit, its pool removed in a second commit.
    const git = (...a) => execFileSync('git', ['-C', r.dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    fs.rmSync(path.join(r.dir, 'release'), { recursive: true }); git('add', '-A'); git('commit', '-q', '-m', 'no pool');
    const c = git('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(r.p, 'm.json'), JSON.stringify({ manifest: 1, version: '0.8.43', app: { commit: c, dirty: false } }));
    const mac = tool.syncWithProd(tool.readPool(r.pool), r.pool, r.env, r.dir);
    assert.equal(mac.ok, true, mac.because);
    assert.match(mac.note, /only the 1 note\(s\) 0\.8\.43 showed/);
    assert.match(mac.note, /The notes 0\.8\.43 showed were just stamped with it; any that an earlier unrecorded version carried shipped before it: correct their "shipped" by hand/, 'the in-between warning was dropped when the commit could not be read');
    assert.doesNotMatch(mac.note, /Notes that version carried were just stamped/, 'review 2: it says carried, of notes stamped because they were shown');
  } finally { cleanup(r.dir, r.p); }
});

test('kosmos#9841 reviews 2 and 7: an unreadable commit never says a shown note waits on a release that could not stamp it', () => {
  const h = history();
  try {
    // Floor set; a note marked shown in 0.8.42 but written after it: 0.8.42 never stamps it, so it is not waiting on 0.8.42.
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [item('Late', 1, 'shown', { since: '0.8.43', shownIn: '0.8.42' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.equal(st.stamped, 0);
    assert.equal(pool.items[0].shipped, undefined);
    assert.doesNotMatch(st.note, /the ones it marked shown/);
    assert.match(st.note, /so no note was stamped as shipped in 0\.8\.42\. That commit has no release\/whats-new-pool\.json, so its notes cannot/, 'review 7: no "other" when none was stamped');
    // CONTROL: once every shown note is stamped, the clause goes.
    const ok = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [item('P', 1, 'shown', { since: '0.8.41', shownIn: '0.8.42' })] };
    const st2 = tool.stampShipped(ok, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.equal(st2.stamped, 1);
    assert.match(st2.note, /one release late or more$/);
  } finally { cleanup(h.dir); }
});

test('kosmos#9841 review 2: a readable commit never stamps a note written after it that shares a carried note\u2019s title', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-dup2-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item('X', 1, 'pending', { since: '0.8.40' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'c');
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [item('X', 1, 'pending', { since: '0.8.40' }), item('X', 2, 'pending', { since: '0.8.44' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', dir, git('rev-parse', 'HEAD'), null);
    assert.equal(pool.items[1].shipped, undefined, 'a note written after 0.8.42 was stamped as shipped in it');
    assert.equal(pool.items[0].shipped, undefined, 'review 8: which X shipped cannot be told, so neither is stamped');
    assert.deepEqual(st.ambiguous, ['X']);
    assert.equal(st.stamped, 0);
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 3: a commit this checkout does not have says fetch it; one it has never does', () => {
  const h = history();
  try {
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [item('P', 1, 'shown', { since: '0.8.41', shownIn: '0.8.42' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', h.dir, 'e'.repeat(40), '0.8.41');
    assert.equal(st.stamped, 1);
    assert.match(st.note, /: fetch that commit, then node tools\/whats-new-pool\.js stamp 0\.8\.42 --platform=mac --ref=e{40} \(if that commit can never be fetched, /);
    // Review 5: with a floor an unstamped note files under a LATER build, so it never says older there.
    assert.match(st.note, /Its other notes file under later builds than the one they shipped in until it is: fetch/);
    assert.doesNotMatch(st.note, /older than they are/);
    const nofloor = tool.stampShipped({ lastProd: '0.8.42', items: [item('Q', 1, 'pending', { since: '0.8.41' })] }, 'mac', '0.8.42', h.dir, 'e'.repeat(40), '0.8.41');
    assert.match(nofloor.note, /read as older than they are until it is: fetch/, 'CONTROL: before the floor they do file under since');
    const st2 = tool.stampShipped({ lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [] }, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.doesNotMatch(st2.note, /fetch/, 'CONTROL: the commit is here, only its pool file is missing');
  } finally { cleanup(h.dir); }
});

test('kosmos#9841 review 3: a readable release never stamps a note with a shownIn older than its since (a hand mark)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-early3-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [
      item('Hand', 1, 'pending', { since: '0.8.43' }), item('Real', 2, 'pending', { since: '0.8.41' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'c');
    const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.39' }, items: [
      item('Hand', 1, 'shown', { since: '0.8.43', shownIn: '0.8.42' }), item('Real', 2, 'shown', { since: '0.8.41', shownIn: '0.8.42' })] };
    tool.stampShipped(pool, 'mac', '0.8.43', dir, git('rev-parse', 'HEAD'), null);
    assert.deepEqual(pool.items[0].shipped, { mac: '0.8.43' }, 'a note written in 0.8.43 was stamped as shipped in 0.8.42');
    assert.deepEqual(pool.items[1].shipped, { mac: '0.8.42' }, 'CONTROL: a note 0.8.42 could carry keeps the release that showed it');
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 3: the shown clause is about the notes THIS release marked shown', () => {
  const h = history();
  try {
    // 0.8.43 showed "Old" (recorded with no stamp); 0.8.44 showed "Mine", which this stamps: nothing 0.8.44 marked is left.
    const pool = { lastProd: '0.8.44', stampsFloor: { mac: '0.8.40' }, items: [
      item('Old', 1, 'shown', { since: '0.8.42', shownIn: '0.8.43' }), item('Mine', 2, 'shown', { since: '0.8.43', shownIn: '0.8.44' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.44', h.dir, h.nopool, '0.8.43');
    assert.equal(st.stamped, 1);
    assert.doesNotMatch(st.note, /the ones it marked shown/, 'it says 0.8.44\u2019s shown notes wait, and none do');
  } finally { cleanup(h.dir); }
});

test('kosmos#9841 review 4: stamp writes a floor and before-stamps marks even when no note is stamped with the release', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-floor4-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const pd = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-floor4p-'));
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.8.42' })); fs.mkdirSync(path.join(dir, 'release'));
    const items = [item('OldP', 1, 'pending', { since: '0.8.30' })];
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ lastProd: '0.8.42', items }));
    git('add', '.'); git('commit', '-q', '-m', 'c'); const c = git('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(pd, 'latest.json'), JSON.stringify({ version: '0.8.42', manifest: 'm.json' }));
    fs.writeFileSync(path.join(pd, 'm.json'), JSON.stringify({ app: { commit: c, dirty: false } }));
    process.env.KOSMOS_PROD_POINTER_URL = require('node:url').pathToFileURL(path.join(pd, 'latest.json')).href;
    const pf = path.join(pd, 'pool.json'); fs.writeFileSync(pf, JSON.stringify({ lastProd: '0.8.42', items }));
    const r = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + c.slice(0, 9), '--after=0.8.41', '--pool=' + pf], dir));
    assert.equal(r.code, 0, r.said);
    const back = JSON.parse(fs.readFileSync(pf, 'utf8'));
    assert.deepEqual(back.stampsFloor, { mac: '0.8.41' }, 'stamp said it began the stamps and did not write the floor');
    assert.deepEqual(back.items[0].shipped, { mac: 'before-stamps' });
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(dir, pd);
  }
});

test('kosmos#9841 review 4: a pool file that is here but does not parse is named as such, never "fetch"', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-bad4-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release')); fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), '{ not json');
    git('add', '.'); git('commit', '-q', '-m', 'c');
    const st = tool.stampShipped({ lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [] }, 'mac', '0.8.42', dir, git('rev-parse', 'HEAD'), '0.8.41');
    assert.match(st.note, /That commit's release\/whats-new-pool\.json could not be read or parsed, so its notes cannot be told from it: /);
    assert.doesNotMatch(st.note, /fetch|has no release/);
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 5: a partial clone missing the pool blob says fetch', () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-pc5-'));
  const src = path.join(top, 'src'), pc = path.join(top, 'pc');
  const run = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    fs.mkdirSync(src); run(src, 'init', '-q'); run(src, 'config', 'user.email', 'test@example.invalid'); run(src, 'config', 'user.name', 'test');
    run(src, 'config', 'uploadpack.allowFilter', 'true');
    fs.mkdirSync(path.join(src, 'release')); fs.writeFileSync(path.join(src, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [] }));
    run(src, 'add', '.'); run(src, 'commit', '-q', '-m', 'c'); const c = run(src, 'rev-parse', 'HEAD');
    execFileSync('git', ['clone', '-q', '--no-checkout', '--filter=blob:none', require('node:url').pathToFileURL(src).href, pc], { stdio: 'ignore' });
    fs.renameSync(src, src + '-gone');   // the remote is unreachable: a fetch can only fail
    assert.notEqual(run(pc, 'ls-tree', c, '--', 'release/whats-new-pool.json'), '', 'CONTROL: the tree lists the file');
    const st = tool.stampShipped({ lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [] }, 'mac', '0.8.42', pc, c, '0.8.41');
    assert.match(st.note, /: fetch that commit, then /, 'a missing blob is helped by a fetch');
    assert.doesNotMatch(st.note, /could not be read or parsed|has no release/);
    // Review 6: a treeless clone has the commit but not its tree: a fetch helps there too.
    const tl = path.join(top, 'tl'); fs.renameSync(src + '-gone', src);
    execFileSync('git', ['clone', '-q', '--no-checkout', '--filter=tree:0', require('node:url').pathToFileURL(src).href, tl], { stdio: 'ignore' });
    fs.renameSync(src, src + '-gone');
    const st2 = tool.stampShipped({ lastProd: '0.8.42', stampsFloor: { mac: '0.8.40' }, items: [] }, 'mac', '0.8.42', tl, c, '0.8.41');
    assert.match(st2.note, /: fetch that commit, then /, 'a missing tree read as no pool file');
  } finally { cleanup(top); }
});

test('kosmos#9841 review 5: a refused stamp says what a short --ref became', () => {
  const h = history(); const p = prod(h.nopool);
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    const pf = poolFile(); const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    // h.cut builds 0.8.42 in this history but prod says it was built from h.nopool: refused, naming the expansion.
    const r = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut.slice(0, 10), '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(r.code, 2, r.said);
    assert.match(r.said, new RegExp('^--ref ' + h.cut.slice(0, 10) + ' is ' + h.cut + ': mac prod serves 0\\.8\\.42 built from '));
    cleanup(pf.dir);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, p.dir);
  }
});

test('kosmos#9841 review 6: a readable release never stamps a held or since-less note that shares a carried title', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-held6-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item('X', 1, 'pending', { since: '0.8.40' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'c');
    const pool = { lastProd: '0.8.42', stampsFloor: { mac: '0.8.39' }, items: [
      item('X', 1, 'pending', { since: '0.8.40' }), item('X', 2, 'held', { since: '0.8.41' }), item('X', 3, 'pending', { since: 'soon' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.42', dir, git('rev-parse', 'HEAD'), null);
    assert.equal(pool.items[1].shipped, undefined, 'a held note was stamped with a release that never carried it');
    assert.equal(pool.items[2].shipped, undefined, 'a note with no version since was stamped');
    assert.equal(pool.items[0].shipped, undefined, 'review 8: a held twin frees nothing: no X is stamped');
    assert.deepEqual(st.ambiguous, ['X']);
    assert.equal(st.stamped, 0);
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 7: a same-titled note merged after the cut, with since equal to the release, is never stamped with it (both platforms)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-shipped-slot7-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [
      item('X', 1, 'pending', { since: '0.8.40' }), item('Y', 2, 'pending', { since: '0.8.40' }), item('Y', 3, 'pending', { since: '0.8.41' })] }));
    git('add', '.'); git('commit', '-q', '-m', 'c'); const c = git('rev-parse', 'HEAD');
    for (const platform of ['mac', 'windows']) {
      const pool = { lastProd: '0.8.42', stampsFloor: { [platform]: '0.8.39' }, items: [
        item('X', 1, 'pending', { since: '0.8.40' }), item('Y', 2, 'pending', { since: '0.8.40' }), item('Y', 3, 'pending', { since: '0.8.41' }),
        item('X', 4, 'pending', { since: '0.8.42' })] };
      const st = tool.stampShipped(pool, platform, '0.8.42', dir, c, null);
      assert.equal(pool.items[3].shipped, undefined, platform + ': the X merged after the cut was stamped as shipped in 0.8.42');
      assert.deepEqual(pool.items.map((it) => it.shipped), [undefined, undefined, undefined, undefined], platform + ': review 8: no X and no Y is stamped');
      assert.deepEqual(st.ambiguous, ['X', 'Y']);
      assert.match(tool.stampWords(st, '0.8.42'), /none was stamped \(stamp by hand\): "X", "Y"$/);
      // CONTROL: a title only one note has is stamped as before.
      const one = { lastProd: '0.8.42', stampsFloor: { [platform]: '0.8.39' }, items: [item('X', 1, 'pending', { since: '0.8.40' }), item('Z', 9, 'pending', { since: '0.8.40' })] };
      assert.equal(tool.stampShipped(one, platform, '0.8.42', dir, c, null).stamped, 1);
      assert.deepEqual(one.items[0].shipped, { [platform]: '0.8.42' });
      // CONTROL: a Mac-only and a Windows-only note may share a title; each platform sees one.
      const split = { lastProd: '0.8.42', stampsFloor: { [platform]: '0.8.39' }, items: [
        item('X', 1, 'pending', { since: '0.8.40', platforms: [platform] }), item('X', 2, 'pending', { since: '0.8.40', platforms: [platform === 'mac' ? 'windows' : 'mac'] })] };
      assert.equal(tool.stampShipped(split, platform, '0.8.42', dir, c, null).stamped, 1, platform + ': a per-platform pair counted as a duplicate');
    }
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 8: an unreadable commit stamps no shown note whose title another note shares, and names it', () => {
  const h = history();
  try {
    const pool = { lastProd: '0.8.43', stampsFloor: { mac: '0.8.42' }, items: [
      item('T', 1, 'shown', { since: '0.8.43', shownIn: '0.8.43' }), item('T', 2, 'shown', { since: '0.8.43', shownIn: '0.8.43' }),
      item('U', 3, 'shown', { since: '0.8.43', shownIn: '0.8.43' })] };
    const st = tool.stampShipped(pool, 'mac', '0.8.43', h.dir, h.nopool, '0.8.42');
    assert.deepEqual(pool.items.map((it) => it.shipped), [undefined, undefined, { mac: '0.8.43' }], 'one T may be merged after the cut: neither is stamped; U is');
    assert.equal(st.stamped, 1);
    assert.match(st.note, /\(more than one note has the title "T", so which it showed cannot be told: stamp by hand\)/);
    assert.match(st.note, /, and the ones it marked shown file under the version each was written in until stamped by hand$/, 'the T notes do wait for a hand stamp');
  } finally { cleanup(h.dir); }
});
