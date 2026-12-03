'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9779: a release cut with KOSMOS_CUT_NO_WHATS_NEW=1 and promoted on both families used to leave the pool one
 * version behind, and the NEXT cut stopped at step 1b-ii (0.8.43, 2026-12-03 00:33) until someone ran `shown --none`
 * and set lastProdWin by hand. Now what prod's build showed is read at its own commit: a web/whats-new.json that is
 * missing or for another version means the app showed no window, so prod-check lets the very next version through
 * and `build` records it with nothing marked, on the Mac and on Windows. Prod is a local file:// pointer and manifest
 * here, and the history is a small git repo made for the test (no network).
 *
 *   node --test tools.whats-new-pool-none-9779.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const tool = require('./tools/whats-new-pool');

const item = (title, rank, status, extra = {}) => Object.assign({ title, line: `What ${title} does, in one sentence.`, icon: 'tasks', rank, since: '0.8.40', status }, extra);
const quiet = (fn) => { const w = process.stdout.write, e = process.stderr.write; let said = ''; process.stdout.write = (x) => { said += x; return true; }; process.stderr.write = (x) => { said += x; return true; }; try { return { code: fn(), said }; } finally { process.stdout.write = w; process.stderr.write = e; } };

/* History: 0.8.41 cut with its What's New; 0.8.42 cut with NO What's New (the file is still 0.8.41's); and a commit
   where 0.8.42 did have its own (the control). */
function history() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-none-repo-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'web'));
  const write = (obj) => fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify(obj));
  write({ version: '0.8.41', highlights: [{ icon: 'tasks', title: 'A', line: 'What A does, in one sentence.' }] });
  git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.41');
  fs.writeFileSync(path.join(dir, 'fix.txt'), 'a hotfix');
  git('add', '.'); git('commit', '-q', '-m', 'cut 0.8.42 with KOSMOS_CUT_NO_WHATS_NEW=1');
  const none = git('rev-parse', 'HEAD');
  write({ version: '0.8.42', highlights: [{ icon: 'tasks', title: 'P', line: 'What P does, in one sentence.' }] });
  git('add', '.'); git('commit', '-q', '-m', 'a 0.8.42 that did show its What\'s New');
  const some = git('rev-parse', 'HEAD');
  return { dir, none, some };
}
/* Mac and Windows prod as files, each naming its own build's commit. */
function prod({ mac = '0.8.42', win = '0.8.42', commit, winCommit = commit }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-none-prod-'));
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ version: mac, manifest: `kosmos-${mac}-arm64.manifest.json` }));
  fs.writeFileSync(path.join(dir, `kosmos-${mac}-arm64.manifest.json`), JSON.stringify({ manifest: 1, version: mac, app: { commit, dirty: false } }));
  fs.writeFileSync(path.join(dir, 'latest-win.json'), JSON.stringify({ version: win, arch: 'x64' }));
  fs.writeFileSync(path.join(dir, `kosmos-${win}-win-x64.manifest.json`), JSON.stringify({ manifest: 1, version: win, app: { commit: winCommit, dirty: false } }));
  return { dir, env: { KOSMOS_PROD_POINTER_URL: pathToFileURL(path.join(dir, 'latest.json')).href } };
}
function poolFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-none-pool-'));
  const file = path.join(dir, 'pool.json');
  fs.writeFileSync(file, JSON.stringify({ lastProd: '0.8.41', lastProdWin: '0.8.41',
    items: [item('A', 1, 'shown', { shownIn: '0.8.41' }), item('P', 2, 'pending'), item('W', 3, 'pending', { platforms: ['windows'] })] }));
  return { dir, file };
}
const cleanup = (...dirs) => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); };
const check = (pf, p, root) => quiet(() => tool.prodCheck(tool.readPool(pf.file), p.env, root));

test('kosmos#9779: prod one version past the pool on BOTH families, which showed no What\'s New, passes prod-check with nothing done by hand', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  try {
    const before = fs.readFileSync(pf.file, 'utf8');
    const r = check(pf, p, h.dir);
    assert.equal(r.code, 0, r.said);
    assert.match(r.said, /^prod serves 0\.8\.42, one past the pool's 0\.8\.41, and it showed no What's New/m, 'the Mac note, on its own line');
    assert.match(r.said, /Windows prod serves 0\.8\.42, one past the pool's 0\.8\.41, and it showed no What's New/);
    assert.equal(fs.readFileSync(pf.file, 'utf8'), before, 'prod-check writes nothing');
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9779 CONTROLS: prod-check still stops (3) on a release that DID show a What\'s New, on one two versions past, and on a commit this checkout lacks', () => {
  const h = history();
  const cases = [
    ['Mac prod showed its What\'s New', prod({ commit: h.some, winCommit: h.none }), /prod serves 0\.8\.42 but the pool records 0\.8\.41/],
    ['Windows prod showed its What\'s New', prod({ commit: h.none, winCommit: h.some }), /Windows prod serves 0\.8\.42 but the pool records Windows prod 0\.8\.41/],
    ['two versions past (0.8.42 may have shown something)', prod({ mac: '0.8.43', win: '0.8.41', commit: h.none }), /prod serves 0\.8\.43 but the pool records 0\.8\.41/],
    ['a commit this checkout lacks', prod({ commit: 'b'.repeat(40) }), /prod serves 0\.8\.42 but the pool records 0\.8\.41/],
    // Review 1: the Windows arm on its own, with the Mac let through by its note.
    ['a Windows commit this checkout lacks', prod({ commit: h.none, winCommit: 'b'.repeat(40) }), /Windows prod serves 0\.8\.42 but the pool records Windows prod 0\.8\.41/],
    ['Windows two versions past', prod({ win: '0.8.43', commit: h.none }), /Windows prod serves 0\.8\.43 but the pool records Windows prod 0\.8\.41/],
  ];
  const dirs = [h.dir];
  try {
    for (const [name, p, said] of cases) {
      dirs.push(p.dir);
      const pf = poolFile(); dirs.push(pf.dir);
      const r = check(pf, p, h.dir);
      assert.equal(r.code, 3, name + ': ' + r.said);
      assert.match(r.said, said, name);
    }
  } finally { cleanup(...dirs); }
});

test('kosmos#9779: build\'s sync records a release that showed no What\'s New on both families, with nothing marked; then prod-check has nothing to say', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  try {
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(mac.ok, true, mac.because);
    assert.match(mac.note, /prod serves 0\.8\.42, which showed no What's New .*recorded with nothing marked/);
    const win = tool.syncWithWinProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(win.ok, true, win.because);
    assert.match(win.note, /Windows prod serves 0\.8\.42, which showed no What's New .*recorded with nothing marked/);
    const after = JSON.parse(fs.readFileSync(pf.file, 'utf8'));
    assert.equal(after.lastProd, '0.8.42');
    assert.equal(after.lastProdWin, '0.8.42');
    assert.deepEqual(after.items.map((i) => [i.title, i.status]), [['A', 'shown'], ['P', 'pending'], ['W', 'pending']],
      'a release that showed nothing retires nothing');
    const r = check(pf, p, h.dir);
    assert.equal(r.code, 0, r.said);
    assert.doesNotMatch(r.said, /one past/, 'once recorded, nothing is passed over');
    // CONTROL: a release that did show its What's New is still marked shown, as before.
    const p2 = prod({ commit: h.some, winCommit: h.some });
    const pf2 = poolFile();
    try {
      const m2 = tool.syncWithProd(tool.readPool(pf2.file), pf2.file, p2.env, h.dir);
      assert.equal(m2.ok, true, m2.because);
      assert.deepEqual(JSON.parse(fs.readFileSync(pf2.file, 'utf8')).items.map((i) => [i.title, i.status]), [['A', 'shown'], ['P', 'shown'], ['W', 'pending']]);
    } finally { cleanup(p2.dir, pf2.dir); }
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9779: showedAt reads the very commit: nothing, something, or unknown when this checkout lacks it', () => {
  const h = history();
  try {
    assert.equal(tool.showedAt('0.8.42', h.dir, h.none), 'nothing');
    assert.equal(tool.showedAt('0.8.42', h.dir, h.some), 'something');
    assert.equal(tool.showedAt('0.8.41', h.dir, h.none), 'something', 'the file there is 0.8.41\'s own');
    assert.equal(tool.showedAt('0.8.42', h.dir, 'b'.repeat(40)), 'unknown', 'an absent commit is never read as an absent window');
  } finally { cleanup(h.dir); }
});

test('kosmos#9779 review 1: a Windows pointer that cannot be read after the Mac is let through answers 4, as before', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  try {
    fs.rmSync(path.join(p.dir, 'latest-win.json'));
    const r = check(pf, p, h.dir);
    assert.equal(r.code, 4, r.said);
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

/* Review 1: showedAt reads structure only (never today's window rules), and anything it cannot read exactly is
   'unknown'. One commit per shape. */
test('kosmos#9779 review 1: showedAt by shape: no file, a file that does not parse, another version, a bad "also", a file for it today\'s rules reject (rejected) or pass, and no web/ folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-none-shapes-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  const commitWith = (files) => {
    for (const f of fs.readdirSync(dir)) if (f !== '.git') fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    for (const [name, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), body); }
    git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', 'shape');
    return git('rev-parse', 'HEAD');
  };
  try {
    const shapes = [
      ['web/ with no whats-new.json', { 'web/index.html': 'x' }, 'nothing'],
      ['a file that does not parse', { 'web/whats-new.json': '{ not json' }, 'nothing'],
      ['a file for another version', { 'web/whats-new.json': JSON.stringify({ version: '0.8.41', highlights: [] }) }, 'nothing'],
      ['a file for another version whose "also" is not a list', { 'web/whats-new.json': JSON.stringify({ version: '0.8.41', also: '0.8.42', highlights: [] }) }, 'nothing'],
      ['a file for another version whose "also" is a list without it', { 'web/whats-new.json': JSON.stringify({ version: '0.8.41', also: ['0.8.40'], highlights: [] }) }, 'nothing'],
      ['a file for another version whose "also" names it', { 'web/whats-new.json': JSON.stringify({ version: '0.8.41', also: ['0.8.42'], highlights: [{ icon: 'tasks', title: 'T', line: 'What T does, in one sentence.' }] }) }, 'something'],
      ['a file for it that today\'s window rules would reject (an icon nobody has)', { 'web/whats-new.json': JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'no-such-icon', title: 'T', line: 'x' }] }) }, 'rejected'],   // review 2: neither answer is safe
      ['a file for it that today\'s rules pass', { 'web/whats-new.json': JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'tasks', title: 'T', line: 'What T does, in one sentence.' }] }) }, 'something'],
      ['no web/ folder at all', { 'README.md': 'x' }, 'unknown'],
      ['a file that is JSON null', { 'web/whats-new.json': 'null' }, 'nothing'],
      ['a file that is a list', { 'web/whats-new.json': '[]' }, 'nothing'],
      ['a file for another version whose "also" names it beside a bad entry', { 'web/whats-new.json': JSON.stringify({ version: '0.8.41', also: ['0.8.42', 'x'], highlights: [{ icon: 'tasks', title: 'T', line: 'What T does, in one sentence.' }] }) }, 'rejected'],
    ];
    for (const [name, files, want] of shapes) assert.equal(tool.showedAt('0.8.42', dir, commitWith(files)), want, name);
  } finally { cleanup(dir); }
});

test('kosmos#9779 review 3: through the syncs, a file naming the version that today\'s rules reject refuses, names both ways forward (showed first), and writes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wnpool-none-rej-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'no-such-icon', title: 'P', line: 'x' }] }));
  git('add', '-A'); git('commit', '-q', '-m', 'cut 0.8.42');
  const c = git('rev-parse', 'HEAD');
  const p = prod({ commit: c });
  const pf = poolFile();
  try {
    const before = fs.readFileSync(pf.file, 'utf8');
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, dir);
    assert.equal(mac.ok, false);
    assert.match(mac.because, /today's window rules reject it.*If it showed its window, record it with node tools\/whats-new-pool\.js shown 0\.8\.42 --promoted --from-history --ref=[0-9a-f]{40} \(when [^)]*\); ONLY if it showed none, shown 0\.8\.42 --promoted --none/);
    const win = tool.syncWithWinProd(tool.readPool(pf.file), pf.file, p.env, dir);
    assert.equal(win.ok, false);
    assert.match(win.because, /^Windows prod serves 0\.8\.42 .*today's window rules reject it/);
    // Review 4: never `shown` for Windows (it moves the Mac record); the Windows record by hand.
    assert.doesNotMatch(win.because, /whats-new-pool\.js shown/);
    assert.match(win.because, /set "lastProdWin": "0\.8\.42" by hand/);
    assert.equal(fs.readFileSync(pf.file, 'utf8'), before, 'a refusal writes nothing');
    // And prod-check stops on it: it is not 'nothing'.
    assert.equal(check(pf, p, dir).code, 3);
  } finally { cleanup(dir, p.dir, pf.dir); }
});

test('kosmos#9779 review 10: a sync two versions past, onto a release that showed nothing, refuses on both families and writes nothing (a version in between may have shown highlights)', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  try {
    const pool = tool.readPool(pf.file);
    pool.lastProd = '0.8.40'; pool.lastProdWin = '0.8.40';
    fs.writeFileSync(pf.file, JSON.stringify(pool));
    const before = fs.readFileSync(pf.file, 'utf8');
    const mac = tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(mac.ok, false);
    assert.match(mac.because, /a version in between may have reached prod and shown highlights\. Record each one that did first.*if none did, node tools\/whats-new-pool\.js shown 0\.8\.42 --promoted --none\./);
    // kosmos#9829: then how to stamp it, with the real commit; the release before it is not known two versions past.
    assert.match(mac.because, /\. Once 0\.8\.42 is recorded by hand, stamp its notes: node tools\/whats-new-pool\.js stamp 0\.8\.42 --platform=mac --ref=[0-9a-f]{40} --after=<the mac release before it>$/);
    const win = tool.syncWithWinProd(tool.readPool(pf.file), pf.file, p.env, h.dir);
    assert.equal(win.ok, false);
    assert.match(win.because, /^Windows prod serves 0\.8\.42 .*a Windows version in between may have shown Windows-only highlights/);
    assert.match(win.because, /stamp 0\.8\.42 --platform=windows --ref=[0-9a-f]{40} --after=<the windows release before it>$/);
    assert.doesNotMatch(win.because, /whats-new-pool\.js shown/);
    assert.equal(fs.readFileSync(pf.file, 'utf8'), before, 'a refusal writes nothing');
    // Control: one past, the same commit, records.
    const p1 = tool.readPool(pf.file); p1.lastProd = '0.8.41'; fs.writeFileSync(pf.file, JSON.stringify(p1));
    assert.equal(tool.syncWithProd(tool.readPool(pf.file), pf.file, p.env, h.dir).ok, true);
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9779 review 6: the Mac one past the pool with a manifest that cannot be read stops (3), never passes', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  try {
    fs.rmSync(path.join(p.dir, 'kosmos-0.8.42-arm64.manifest.json'));
    assert.equal(check(pf, p, h.dir).code, 3);
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9779 review 7: a Windows build one past that names its version but today\'s rules reject stops (3), with the Mac let through by its note, and says why', () => {
  const h = history();
  const dir = h.dir;
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'no-such-icon', title: 'P', line: 'x' }] }));
  git('add', '.'); git('commit', '-q', '-m', 'a Windows 0.8.42 today\'s rules reject');
  const rej = git('rev-parse', 'HEAD');
  const p = prod({ commit: h.none, winCommit: rej });
  const pf = poolFile();
  try {
    const r = check(pf, p, dir);
    assert.equal(r.code, 3, r.said);
    assert.match(r.said, /^prod serves 0\.8\.42, one past the pool's 0\.8\.41, and it showed no What's New/m, 'the Mac was let through');
    assert.match(r.said, /Windows prod serves 0\.8\.42 but the pool records Windows prod 0\.8\.41.*\(one past the pool, but its What's New at [0-9a-f]{40} names it but today's rules reject it/);
  } finally { cleanup(dir, p.dir, pf.dir); }
});

test('kosmos#9779 review 8: a Mac build one past that names its version but today\'s rules reject stops (3) and says why; a pool with no lastProd stops too', () => {
  const h = history();
  const git = (...a) => execFileSync('git', ['-C', h.dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  fs.writeFileSync(path.join(h.dir, 'web', 'whats-new.json'), JSON.stringify({ version: '0.8.42', highlights: [{ icon: 'no-such-icon', title: 'P', line: 'x' }] }));
  git('add', '.'); git('commit', '-q', '-m', 'a 0.8.42 today\'s rules reject');
  const p = prod({ commit: git('rev-parse', 'HEAD') });
  const pf = poolFile();
  try {
    const r = check(pf, p, h.dir);
    assert.equal(r.code, 3, r.said);
    assert.match(r.said, /^prod serves 0\.8\.42 but the pool records 0\.8\.41.*\(one past the pool, but its What's New at [0-9a-f]{40} names it but today's rules reject it/m);
    const pool = tool.readPool(pf.file); delete pool.lastProd; fs.writeFileSync(pf.file, JSON.stringify(pool));
    const p2 = prod({ commit: h.none });
    try { assert.equal(check(pf, p2, h.dir).code, 3, 'no lastProd never passes'); } finally { cleanup(p2.dir); }
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

test('kosmos#9779 review 11: stop reasons go to stderr and notes to stdout (the cut shows stderr only); two past says why', () => {
  const h = history();
  const p = prod({ commit: h.none });
  const pf = poolFile();
  const run = () => { const w = process.stdout.write, e = process.stderr.write; let out = '', err = ''; process.stdout.write = (x) => { out += x; return true; }; process.stderr.write = (x) => { err += x; return true; }; try { return { code: tool.prodCheck(tool.readPool(pf.file), p.env, h.dir), out, err }; } finally { process.stdout.write = w; process.stderr.write = e; } };
  try {
    const pass = run();
    assert.equal(pass.code, 0);
    assert.match(pass.out, /one past the pool's 0\.8\.41, and it showed no What's New/);
    assert.equal(pass.err, '');
    const pool = tool.readPool(pf.file); pool.lastProd = '0.8.40'; fs.writeFileSync(pf.file, JSON.stringify(pool));
    const stop = run();
    assert.equal(stop.code, 3);
    assert.match(stop.err, /^prod serves 0\.8\.42 but the pool records 0\.8\.40.*\(more than one version past the pool: if it showed no What's New, build names what to record by hand\)/);
    assert.equal(stop.out, '');
  } finally { cleanup(h.dir, p.dir, pf.dir); }
});

