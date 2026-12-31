/**
 * #5711: tools/whats-new-pool.js makes ONE cumulative What's New: the top highlights by rank across everything since the
 * last PROD release, never a held feature and never one prod already showed. Each test has an arm that can fail.
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tool = require('./tools/whats-new-pool');
const whatsnew = require('./engine/whatsnew');

const item = (title, rank, status, extra = {}) => Object.assign({ title, line: `What ${title} does, in one sentence.`, icon: 'tasks', rank, since: '0.7.31', status }, extra);

function tmp(pool) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-'));
  const file = path.join(dir, 'pool.json');
  fs.writeFileSync(file, JSON.stringify(pool));
  return { dir, file, out: path.join(dir, 'whats-new.json') };
}
const quiet = (fn) => { const w = process.stdout.write, e = process.stderr.write; process.stdout.write = () => true; process.stderr.write = () => true; try { return fn(); } finally { process.stdout.write = w; process.stderr.write = e; } };

test('#5711: the top highlights by rank; a held one and one prod already showed never appear, whatever their rank', () => {
  const t = tmp({ lastProd: '0.7.35', items: [
    item('Held feature', 0, 'held'), item('Already shown', 0, 'shown', { shownIn: '0.7.35' }),
    item('Third', 3, 'pending'), item('First', 1, 'pending'), item('Second', 2, 'pending'),
    item('Sixth', 6, 'pending'), item('Fourth', 4, 'pending'), item('Fifth', 5, 'pending'),
  ] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 0);
    const got = JSON.parse(fs.readFileSync(t.out, 'utf8'));
    assert.equal(got.version, '0.7.36');
    assert.deepEqual(got.highlights.map((h) => h.title), ['First', 'Second', 'Third', 'Fourth', 'Fifth'], 'rank order, at most 5');
    assert.deepEqual(whatsnew.problems(got, '0.7.36'), [], 'the window accepts it');
    // --max narrows it.
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`, '--max=4'])), 0);
    assert.equal(JSON.parse(fs.readFileSync(t.out, 'utf8')).highlights.length, 4);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711: a tie in rank goes to the newer version', () => {
  // Titles opposed to the version order, so the title fallback alone would pick the older one.
  const t = tmp({ items: [item('A older', 1, 'pending', { since: '0.7.31' }), item('B newer', 1, 'pending', { since: '0.7.34' })] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`, '--max=1'])), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(t.out, 'utf8')).highlights.map((h) => h.title), ['B newer']);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711: with nothing eligible (all held or shown) the build refuses rather than writing an empty window', () => {
  const t = tmp({ items: [item('Held', 1, 'held'), item('Shown', 2, 'shown')] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 3);
    assert.equal(fs.existsSync(t.out), false, 'nothing written');
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711: after a PROD promote, exactly the titles that version showed become shown, and lastProd moves', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('A', 1, 'pending'), item('B', 2, 'pending'), item('C', 3, 'pending'), item('H', 4, 'held')] });
  try {
    const shown = path.join(t.dir, 'shown.json');
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.36', highlights: [{ icon: 'tasks', title: 'A', line: 'x' }, { icon: 'tasks', title: 'H', line: 'x' }] }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 0);
    const pool = JSON.parse(fs.readFileSync(t.file, 'utf8'));
    const by = Object.fromEntries(pool.items.map((i) => [i.title, i]));
    assert.equal(by.A.status, 'shown'); assert.equal(by.A.shownIn, '0.7.36');
    assert.equal(by.B.status, 'pending'); assert.equal(by.C.status, 'pending');
    assert.equal(by.H.status, 'held', 'a held item stays held even if it was named');
    assert.equal(pool.lastProd, '0.7.36');
    // The next build no longer shows A.
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.37', `--pool=${t.file}`, `--out=${t.out}`])), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(t.out, 'utf8')).highlights.map((h) => h.title), ['B', 'C']);
    // A What's New of ANOTHER version marks nothing.
    const before = fs.readFileSync(t.file, 'utf8');
    assert.equal(quiet(() => tool.main(['shown', '0.7.37', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 3);
    assert.equal(fs.readFileSync(t.file, 'utf8'), before, 'the other-version refusal marked nothing');
    // Review 1: a highlight reworded after the build is not in the pool: refused, nothing marked.
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.37', highlights: [{ icon: 'tasks', title: 'B, reworded', line: 'x' }] }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.37', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 3);
    assert.equal(JSON.parse(fs.readFileSync(t.file, 'utf8')).items.find((i) => i.title === 'B').status, 'pending');
    assert.equal(JSON.parse(fs.readFileSync(t.file, 'utf8')).lastProd, '0.7.36', 'lastProd did not move');
    // Review 1: an OLDER version than the recorded prod is refused.
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.35', highlights: [{ icon: 'tasks', title: 'B', line: 'x' }] }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.35', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 3);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711: the real pool builds a window the cut accepts, without the held conversation mode', () => {
  const pool = tool.readPool(path.join(__dirname, 'release', 'whats-new-pool.json'));
  const chosen = tool.choose(pool, 5);
  // Live data: as many as are pending, at most 5 (a promote can leave fewer).
  // Zero pending is legal (a promote can show the last one), so only a non-empty choice is checked by the window.
  // A notes-only item is pending but never chosen for the window (#7411), so it does not count here.
  assert.equal(chosen.length, Math.min(5, pool.items.filter((i) => i.status === 'pending' && i.notesOnly !== true).length));
  if (chosen.length) assert.deepEqual(whatsnew.problems({ version: '0.7.36', highlights: chosen }, '0.7.36'), []);
  // Live data only: the held item sits at rank 99, so this cannot catch a broken held FILTER (the first test, a held
  // item at rank 0, does); it catches the pool itself un-holding conversation mode. It looks for THAT item by its title,
  // not for the word "aloud": Talk mode (#11651, Josh 12-21 on #11642) is its own control, shown by default, and its
  // line says the reply is read aloud. Un-holding the item makes the CONTROL red, so that is still caught.
  const held = pool.items.find((i) => i.status === 'held' && /read aloud/i.test(i.title));
  assert.ok(held, 'CONTROL: the held item is in the pool');
  assert.ok(!chosen.some((h) => h.title === held.title || /conversation mode/i.test(h.title + h.line)), 'the held mode never resurfaces');
  // Review 5: every gate build has (platforms included) on the real pool, written only to a temp file.
  if (chosen.length) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-real-'));
    try {
      assert.match(String(pool.lastProd), /^\d+\.\d+\.\d+$/, 'the real pool records lastProd');
      const [ma, mi, pa] = pool.lastProd.split('.').map(Number);
      const next = ma + '.' + mi + '.' + (pa + 1);
      // After a promote every pending highlight can be tagged for one platform (0.8.82 left a Windows-only one). The
      // build writes one file for every platform, so it then refuses, because a platform would have no highlight. That
      // refusal is in build's final batch, after every early-return refusal, so its own message (not a bare 3, which other
      // refusals share) is asserted.
      const per = whatsnew.countsByPlatform({ highlights: chosen });
      const missing = whatsnew.PLATFORMS.filter((p) => !per[p]);
      const out = path.join(dir, 'wn.json');
      if (!missing.length) assert.equal(quiet(() => tool.main(['build', '--offline', next, `--out=${out}`])), 0, next);
      else {
        let said = '';
        const e = process.stderr.write, o = process.stdout.write;
        process.stderr.write = (c) => { said += String(c); return true; }; process.stdout.write = () => true;
        let rc;
        try { rc = tool.main(['build', '--offline', next, `--out=${out}`]); } finally { process.stderr.write = e; process.stdout.write = o; }
        assert.equal(rc, 3, next);
        assert.ok(said.includes('no highlight for ' + missing[0]), 'refused for the missing platform, not another reason: ' + said.slice(0, 300));
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test('#5711 review 6: --from-history reads EXACTLY at --ref and refuses a file for another version, in a throwaway repo (no real history needed)', () => {
  const { execFileSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-git-'));
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' });
  const put = (version, title) => {
    fs.mkdirSync(path.join(dir, 'web'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version, highlights: [{ icon: 'tasks', title, line: 'x' }] }));
    git('add', 'web/whats-new.json'); git('commit', '-q', '-m', version + ' ' + title);
  };
  try {
    git('init', '-q');
    put('0.7.1', 'First wording');
    const frozen = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    put('0.7.1', 'Fixed wording'); put('0.7.2', 'Next');
    // --ref: the wording at the cut's frozen sha, not main's later fix.
    assert.equal(tool.fromHistory('0.7.1', dir, frozen).highlights[0].title, 'First wording');
    // Review 11: read EXACTLY at the ref. HEAD's file is 0.7.2's, so 0.7.1 at HEAD is refused, never walked back to.
    assert.equal(tool.fromHistory('0.7.1', dir, 'HEAD'), null);
    assert.equal(tool.fromHistory('0.7.1', dir, 'HEAD~1').highlights[0].title, 'Fixed wording');
    assert.equal(tool.fromHistory('0.7.2', dir, 'HEAD').highlights[0].title, 'Next');
    assert.equal(tool.fromHistory('0.7.9', dir, 'HEAD'), null, 'CONTROL: a version never committed');
    assert.equal(tool.fromHistory('0.7.1', dir, 'no-such-ref'), null, 'an unknown ref');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const shallow = (() => { try { return require('node:child_process').execFileSync('git', ['-C', __dirname, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() !== 'false'; } catch { return true; } })();
test('#5711 review 5: --from-history finds the What\'s New a version shipped in this checkout\'s history', { skip: shallow && 'a shallow clone (CI) has no history of web/whats-new.json; the throwaway-repo test above covers the logic' }, () => {
  const got = tool.fromHistory('0.7.35', __dirname, 'ad8039770');   // 0.7.35's frozen sha (Mortals' cut log)
  assert.ok(got, 'found 0.7.35');
  assert.equal(got.version, '0.7.35');
  assert.ok(got.highlights.some((h) => h.title === 'Agent cards show the last community post'));
  assert.equal(tool.fromHistory('0.0.1', __dirname, 'ad8039770'), null, 'CONTROL: another version at that sha is refused');
  // The printed recovery command, end to end on a copy of the real pool (0.7.35 is already recorded: marks 0, exit 0).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-hist-'));
  try {
    const copy = path.join(dir, 'pool.json');
    // The real pool's items, with lastProd pinned to 0.7.35: a later PROD promote moves the live lastProd past 0.7.35,
    // and this test must not turn red on main the day that happens (review 10).
    const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'release', 'whats-new-pool.json'), 'utf8'));
    fs.writeFileSync(copy, JSON.stringify(Object.assign(real, { lastProd: '0.7.35' })));
    assert.equal(quiet(() => tool.main(['shown', '0.7.35', '--promoted', '--from-history', '--ref=ad8039770', `--pool=${copy}`])), 0);
    assert.equal(quiet(() => tool.main(['shown', '0.0.1', '--promoted', '--from-history', '--ref=ad8039770', `--pool=${copy}`])), 3, 'CONTROL');
    // Review 9: no default ref (HEAD can hold wording that was never cut).
    assert.equal(quiet(() => tool.main(['shown', '0.7.35', '--promoted', '--from-history', `--pool=${copy}`])), 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5711 review 1: a top 5 that leaves a platform with no highlight is refused, as the cut would refuse it', () => {
  const t = tmp({ items: [item('Mac one', 1, 'pending', { platforms: ['mac'] }), item('Mac two', 2, 'pending', { platforms: ['mac'] })] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 3);
    assert.equal(fs.existsSync(t.out), false);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 1: a pool with one title twice is refused', () => {
  const t = tmp({ items: [item('Same', 1, 'pending'), item('Same', 2, 'pending')] });
  try { assert.throws(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`]), /appears twice/); }
  finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 2: a build for a version not newer than the last PROD release is refused', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('A', 1, 'pending')] });
  try {
    for (const v of ['0.7.35', '0.7.34']) {
      assert.equal(quiet(() => tool.main(['build', '--offline', v, `--pool=${t.file}`, `--out=${t.out}`])), 3, v);
      assert.equal(fs.existsSync(t.out), false);
    }
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 0, 'CONTROL: the next version builds');
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 3: an unknown or malformed option is refused, never silently ignored', () => {
  const t = tmp({ items: [item('A', 1, 'pending')] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`, '--max', '4'])), 2);
    // A misspelt --pool, with a real --out: if the guard ever breaks, the build falls back to the real pool but still
    // writes only to the temp file (never to web/whats-new.json).
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--poool=${t.file}`, `--out=${t.out}`])), 2);
    assert.equal(fs.existsSync(t.out), false);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 3: a malformed pending item anywhere in the pool is refused at once, not when it reaches the top 5', () => {
  const t = tmp({ items: [item('Good', 1, 'pending'), item('Bad icon far down', 40, 'pending', { icon: 'rocket' })] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`, '--max=1'])), 3);
    assert.equal(fs.existsSync(t.out), false);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 4: shown refuses without --promoted, and marks nothing', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('A', 1, 'pending')] });
  try {
    const shown = path.join(t.dir, 'shown.json');
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.36', highlights: [{ icon: 'tasks', title: 'A', line: 'x' }] }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', `--pool=${t.file}`, `--from=${shown}`])), 2);
    assert.equal(JSON.parse(fs.readFileSync(t.file, 'utf8')).items[0].status, 'pending');
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 0, 'CONTROL');
    assert.equal(JSON.parse(fs.readFileSync(t.file, 'utf8')).items[0].status, 'shown');
    assert.deepEqual(fs.readdirSync(t.dir).filter((f) => f.includes('.tmp-')), [], 'no temp file left behind');
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 4: a malformed pending item does not stop shown recording what prod showed', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('A', 1, 'pending'), item('Bad', 9, 'pending', { icon: 'rocket' })] });
  try {
    const shown = path.join(t.dir, 'shown.json');
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.36', highlights: [{ icon: 'tasks', title: 'A', line: 'x' }] }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', `--pool=${t.file}`, `--from=${shown}`, '--promoted'])), 0);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 4: versions compare as numbers (0.7.10 is newer than 0.7.9)', () => {
  assert.ok(tool.newerFirst('0.7.9', '0.7.10') > 0);
  assert.ok(tool.newerFirst('0.7.10', '0.7.9') < 0);
  assert.equal(tool.newerFirst('0.7.10', '0.7.10'), 0);
  const t = tmp({ lastProd: '0.7.9', items: [item('A', 1, 'pending')] });
  try { assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.10', `--pool=${t.file}`, `--out=${t.out}`])), 0); }
  finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 7: --from with --from-history, or --ref without it, is refused and marks nothing', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('A', 1, 'pending')] });
  try {
    const shown = path.join(t.dir, 'shown.json');
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.36', highlights: [{ icon: 'tasks', title: 'A', line: 'x' }] }));
    const before = fs.readFileSync(t.file, 'utf8');
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', '--promoted', `--pool=${t.file}`, `--from=${shown}`, '--from-history'])), 2);
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', '--promoted', `--pool=${t.file}`, `--from=${shown}`, '--ref=HEAD'])), 2);
    assert.equal(fs.readFileSync(t.file, 'utf8'), before, 'nothing marked');
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', '--promoted', `--pool=${t.file}`, `--from=${shown}`])), 0, 'CONTROL');
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 9: a Mac promote leaves a Windows-only highlight pending; extra arguments are refused', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('Both', 1, 'pending'), item('Win only', 2, 'pending', { platforms: ['windows'] }), item('Mac only', 3, 'pending', { platforms: ['mac'] })] });
  try {
    const shown = path.join(t.dir, 'shown.json');
    fs.writeFileSync(shown, JSON.stringify({ version: '0.7.36', highlights: ['Both', 'Win only', 'Mac only'].map((title) => ({ icon: 'tasks', title, line: 'x' })) }));
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', '0.7.37', '--promoted', `--pool=${t.file}`, `--from=${shown}`])), 2, 'two versions');
    assert.equal(quiet(() => tool.main(['shown', '0.7.36', '--promoted', `--pool=${t.file}`, `--from=${shown}`])), 0);
    const by = Object.fromEntries(JSON.parse(fs.readFileSync(t.file, 'utf8')).items.map((i) => [i.title, i.status]));
    assert.deepEqual(by, { 'Both': 'shown', 'Win only': 'pending', 'Mac only': 'shown' });
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#5711 review 11: a malformed lastProd is refused when the pool is read', () => {
  for (const bad of ['0.7.3x', '0.7', 7]) {
    const t = tmp({ lastProd: bad, items: [item('A', 1, 'pending')] });
    try { assert.throws(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`]), /lastProd/, String(bad)); }
    finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
  }
  const t = tmp({ items: [item('A', 1, 'pending')] });   // CONTROL: no lastProd at all is allowed
  try { assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 0); }
  finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#7411: a notes-only item never reaches the window, whatever its rank, and stays in the release notes', () => {
  const t = tmp({ lastProd: '0.7.35', items: [
    item('Agent command', 0, 'pending', { notesOnly: true }), item('First', 1, 'pending'), item('Second', 2, 'pending'),
  ] });
  try {
    assert.equal(quiet(() => tool.main(['build', '--offline', '0.7.36', `--pool=${t.file}`, `--out=${t.out}`])), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(t.out, 'utf8')).highlights.map((h) => h.title), ['First', 'Second']);
    const notes = require('./engine/releasenotes').notesFor(JSON.parse(fs.readFileSync(t.file, 'utf8')), '0.7.36', 'mac');
    assert.ok(JSON.stringify(notes).includes('Agent command'), 'the release notes keep it');
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test('#7411: notesOnly is true or left out', () => {
  const t = tmp({ lastProd: '0.7.35', items: [item('First', 1, 'pending', { notesOnly: 'yes' })] });
  try {
    assert.throws(() => tool.readPool(t.file), /notesOnly/);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});
