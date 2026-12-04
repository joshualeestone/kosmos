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
    assert.match(mac.note, /\(if that commit can never be fetched, they stay filed under the version each was written in\)/, 'review 5: says what happens if it never can be');
    // Review 7: once the platform has stamps, an unstamped release's notes are filed under later builds instead.
    const floored = { stampsFloor: { mac: '0.8.40' }, items: [item('P', 1, 'pending')] };
    const st = tool.stampShipped(floored, 'mac', '0.8.42', h.dir, h.nopool, '0.8.41');
    assert.match(st.note, /\(if that commit can never be fetched, the ones still pending are filed under each later build and stamped by the next release recorded here, one release late or more, and the ones it marked shown file under the release that showed them \(or the version each was written in, when that is later\)\)$/);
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
      // Review 6 and kosmos#9841: a name cannot be checked as the build, nor a sha under 7 characters; a sha prod does not name is refused.
      [['stamp', '0.8.43', '--platform=mac', '--ref=main'], /--ref must be the commit 0\.8\.43 was built from .*not a branch or a name/],
      // kosmos#9841: a short sha is resolved, and still checked (here package.json at it says 0.8.42).
      [['stamp', '0.8.43', '--platform=mac', '--ref=' + h.cut.slice(0, 10)], /package\.json at [0-9a-f]{10} says 0\.8\.42, not 0\.8\.43/],
      [['stamp', '0.8.43', '--platform=mac', '--ref=' + 'f'.repeat(12)], /f{12} is not a commit this checkout has/],
      [['stamp', '0.8.43', '--platform=mac', '--ref=' + h.cut.slice(0, 6)], / is too short: --ref must be the commit 0\.8\.43 was built from .*7 to 40 hex characters/],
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
      const unread = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.nopool.slice(0, 10), '--pool=' + pf.file], h.dir));
      assert.equal(unread.code, 3, 'an unreadable pool is a failure, not a silent 0: ' + unread.said);
      // kosmos#9841 review 1: the resolved sha is what is read (a short one can be ambiguous as <sha>:<path>).
      assert.match(unread.said, new RegExp('the pool at ' + h.nopool + ' could not be read'));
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

test('kosmos#9841 item 2: a prod manifest naming a short commit gives a stamp command that works', () => {
  const h = history(); const pf = poolFile();
  const p = prod(h.cut.slice(0, 12)); const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
  try {
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    const short = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut.slice(0, 12), '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(short.code, 0, short.said);
    assert.match(short.said, /stamped as shipped in 0\.8\.42 on mac/);
    const other = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.nopool.slice(0, 12), '--pool=' + pf.file], h.dir));
    assert.equal(other.code, 2, 'CONTROL: a prefix of another commit is still not the build');
    assert.match(other.said, /mac prod serves 0\.8\.42 built from/);
    const branch = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=HEAD', '--pool=' + pf.file], h.dir));
    assert.equal(branch.code, 2, 'CONTROL: a name is still refused');
    // A short --ref against a manifest naming the full sha: resolved before it is compared.
    const pf2 = poolFile(); const p2 = prod(h.cut);
    try {
      const j2 = JSON.parse(fs.readFileSync(pf2.file, 'utf8')); j2.lastProd = '0.8.42'; fs.writeFileSync(pf2.file, JSON.stringify(j2));
      process.env.KOSMOS_PROD_POINTER_URL = p2.env.KOSMOS_PROD_POINTER_URL;
      const shortRef = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut.slice(0, 10), '--after=0.8.41', '--pool=' + pf2.file], h.dir));
      assert.equal(shortRef.code, 0, shortRef.said);
    } finally { cleanup(pf2.dir, p2.dir); }
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});

/* kosmos#9841 review 2: the resolved sha, not the short one given, is what the reads use (a short sha can be ambiguous
   as <sha>:<path> even when <sha>^{commit} is not). Every git the tool starts is recorded with its arguments, then run:
   in this process (the tool reads execFileSync off child_process at each call), not by a '#!/bin/sh' git on PATH, which
   Windows can neither find (/bin/sh) nor start (kosmos#9689). A tool that kept its own copy would record nothing, and
   the counts below would then fail. Review 1: unlike a git on PATH this sees only execFileSync, the one way the tool
   starts a process today; a git started through spawnSync or execSync would go unrecorded here. */
test('kosmos#9841 review 2: a short --ref is read resolved, by `stamp` and by `shown --from-history`; a tree sha is refused', () => {
  const h = history(); const pf = poolFile(); const pf2 = poolFile();
  const cp = require('node:child_process'); const realExec = cp.execFileSync; const calls = [];
  const p = prod(h.cut); const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  const short = h.cut.slice(0, 10);
  for (const f of [pf.file, pf2.file]) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.lastProd = '0.8.41'; fs.writeFileSync(f, JSON.stringify(j)); }
  try {
    process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
    cp.execFileSync = function spied(file, args, ...rest) { if (file === 'git' && Array.isArray(args)) calls.push(args.join(' ')); return realExec.call(this, file, args, ...rest); };
    const a = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--from-history', '--ref=' + short, '--pool=' + pf.file], h.dir));
    const j = JSON.parse(fs.readFileSync(pf2.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf2.file, JSON.stringify(j));
    const b = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + short.toUpperCase(), '--after=0.8.41', '--pool=' + pf2.file], h.dir));
    const tree = execFileSync('git', ['-C', h.dir, 'rev-parse', h.cut + '^{tree}'], { encoding: 'utf8' }).trim();
    const t = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + tree, '--pool=' + pf2.file], h.dir));
    cp.execFileSync = realExec;
    assert.equal(a.code, 0, a.said); assert.match(a.said, /stamped as shipped in 0\.8\.42/);
    assert.equal(b.code, 0, 'an upper-case pasted sha works: ' + b.said);
    assert.equal(t.code, 2, t.said); assert.match(t.said, /is a tree, not a commit: give the commit 0\.8\.42 was built from/, 'review 4: not "fetch it"');
    const shows = (file) => calls.filter((c) => c.startsWith('-C ' + h.dir + ' show ') && c.endsWith(':' + file));
    assert.ok(shows('package.json').length >= 2 && shows('package.json').every((c) => c.includes(' show ' + h.cut + ':')), shows('package.json').join(' | '));
    assert.ok(shows('release/whats-new-pool.json').length >= 2 && shows('release/whats-new-pool.json').every((c) => c.includes(' show ' + h.cut + ':')), shows('release/whats-new-pool.json').join(' | '));
    // Review 4: the What's New read on --from-history too.
    assert.ok(shows('web/whats-new.json').length >= 1 && shows('web/whats-new.json').every((c) => c.includes(' show ' + h.cut + ':')), shows('web/whats-new.json').join(' | '));
  } finally {
    cp.execFileSync = realExec;
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, pf2.dir, p.dir);
  }
});

test('kosmos#9841 review 4: a branch or tag with a hex name never stands in for a commit sha', () => {
  const h = history(); const pf = poolFile(); const p = prod(h.cut);
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  const shortNopool = h.nopool.slice(0, 10);
  // A tag named like the cut's prefix, pointing at another commit: rev-parse prefers the name.
  execFileSync('git', ['-C', h.dir, 'tag', h.cut.slice(0, 10), h.nopool], { stdio: 'ignore' });
  try {
    process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    const s = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut.slice(0, 10), '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(s.code, 2, s.said);
    assert.match(s.said, new RegExp(h.cut.slice(0, 10) + ' is the name of a branch or tag \\(it points at ' + shortNopool.slice(0, 10)));
    const fh = quiet(() => tool.main(['shown', '0.8.42', '--promoted', '--from-history', '--ref=' + h.cut.slice(0, 10), '--pool=' + pf.file], h.dir));
    assert.equal(fh.code, 2, fh.said);
    assert.match(fh.said, /is the name of a branch or tag .*; nothing marked/);
    assert.equal(tool.readPool(pf.file).items.find((it) => it.title === 'P').status, 'pending', 'nothing was marked before the refusal');
    const ok = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + h.cut, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(ok.code, 0, 'CONTROL: the full sha is a sha, whatever tags exist: ' + ok.said);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});

test('kosmos#9841 review 4: a note retagged away from a platform since its build is neither stamped nor counted there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-retag-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'release'));
    fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ items: [item('R', 1, 'pending'), item('K', 2, 'pending')] }));
    git('add', '.'); git('commit', '-q', '-m', 'cut');
    const now = { stampsFloor: { mac: '0.8.41' }, items: [item('R', 1, 'pending', { platforms: ['windows'] }), item('K', 2, 'pending')] };
    const st = tool.stampShipped(now, 'mac', '0.8.42', dir, git('rev-parse', 'HEAD'), '0.8.41');
    assert.deepEqual(st.stampedTitles, ['K']);
    assert.equal(now.items[0].shipped, undefined, 'R is Windows-only now: no Mac stamp');
  } finally { cleanup(dir); }
});

test('kosmos#9841 review 6: an annotated tag object sha is refused by name, with the commit it points at', () => {
  const h = history(); const pf = poolFile(); const p = prod(h.cut);
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  try {
    execFileSync('git', ['-C', h.dir, '-c', 'user.email=test@example.invalid', '-c', 'user.name=test', 'tag', '-a', '-m', 'x', 'v-cut', h.cut], { stdio: 'ignore' });
    const tagSha = execFileSync('git', ['-C', h.dir, 'rev-parse', 'v-cut'], { encoding: 'utf8' }).trim();
    process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    const s = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + tagSha, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(s.code, 2, s.said);
    assert.match(s.said, new RegExp(tagSha + ' is a tag object, not a commit: give the commit it points at, ' + h.cut));
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});

test('kosmos#9841 review 7: a hex-NAMED annotated tag is refused as a name, never as a tag object pointing elsewhere', () => {
  const h = history(); const pf = poolFile(); const p = prod(h.cut);
  const env0 = process.env.KOSMOS_PROD_POINTER_URL;
  try {
    const name = h.cut.slice(0, 10);
    execFileSync('git', ['-C', h.dir, '-c', 'user.email=test@example.invalid', '-c', 'user.name=test', 'tag', '-a', '-m', 'x', name, h.nopool], { stdio: 'ignore' });
    process.env.KOSMOS_PROD_POINTER_URL = p.env.KOSMOS_PROD_POINTER_URL;
    const j = JSON.parse(fs.readFileSync(pf.file, 'utf8')); j.lastProd = '0.8.42'; fs.writeFileSync(pf.file, JSON.stringify(j));
    const s = quiet(() => tool.main(['stamp', '0.8.42', '--platform=mac', '--ref=' + name, '--after=0.8.41', '--pool=' + pf.file], h.dir));
    assert.equal(s.code, 2, s.said);
    assert.match(s.said, new RegExp(name + ' is the name of a branch or tag'));
    assert.doesNotMatch(s.said, /tag object/);
  } finally {
    if (env0 === undefined) delete process.env.KOSMOS_PROD_POINTER_URL; else process.env.KOSMOS_PROD_POINTER_URL = env0;
    cleanup(h.dir, pf.dir, p.dir);
  }
});
