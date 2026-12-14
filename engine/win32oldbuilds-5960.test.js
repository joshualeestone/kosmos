'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5960: old Windows builds are removed only when proved ours, renamed aside first, the rollback copy never, and a
 * build something still runs from is left whole with its holder named (engine/win32oldbuilds.js; H9 in win32apply.js
 * and update.sweepOldBuilds at board start). Every folder is a throwaway one in this file's sandbox. The arms that need a
 * real program holding a folder (Windows refuses the rename) run on a Windows host; elsewhere the refusal is a seam.
 *
 *   node --test engine/win32oldbuilds-5960.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oldbuilds-5960-')));
process.env.LOCALAPPDATA = path.join(SANDBOX, 'localappdata');   // update.sweepOldBuilds' anchor, never the real one
process.env.APPDATA = path.join(SANDBOX, 'appdata');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');   // never the real data root; a board with its own reads as a sandbox (#9557)
const ob = require('./win32oldbuilds');
const win32update = require('./win32update');
const win32apply = require('./win32apply');
const ALLOWED = [...win32update.ENTRIES, win32apply.ANCHORED_NODE_COPY_NAME];

let n = 0;
/* A fresh install root: ROOT\app says `installed`, and ROOT\.kosmos-update is empty. */
function root(installed = '0.8.40') {
  const r = path.join(SANDBOX, 'root-' + (++n));
  fs.mkdirSync(path.join(r, 'app'), { recursive: true });
  fs.writeFileSync(path.join(r, 'app', 'package.json'), JSON.stringify({ name: 'agent-workforce', version: installed }));
  fs.mkdirSync(path.join(r, '.kosmos-update'), { recursive: true });
  return { r, work: path.join(r, '.kosmos-update') };
}
/* A real old build in `work`: app\package.json naming it, a runtime with a file, and anything in `extra`. */
function build(work, version, o = {}) {
  const dir = path.join(work, o.name || 'previous-' + version);
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'app', 'package.json'), JSON.stringify({ name: o.pkgName || 'agent-workforce', version: o.pkgVersion || version }));
  fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'runtime', 'node.exe'), 'x');
  for (const e of o.extra || []) fs.writeFileSync(path.join(dir, e), 'not ours');
  return dir;
}
const lines = () => { const l = []; l.log = (s) => l.push(s); return l; };
/* kosmos#5960 CI flake (3 of 72 Windows runs on main): Windows, and a scanner reading a file just written, can hold a
   freshly copied node.exe or a just-written file for a moment after the program ends or the write closes. A fixed
   pause was sometimes too short. So the test's own setup and its "once nothing holds it" check wait for the hold to
   clear, up to a deadline, the way the product leaves a held build for a later sweep rather than failing.
   The setup retry is aimed at a scanner's brief hold on the just-written node.exe and files, not at the running child:
   a rename Windows refuses because of the child fails at the deadline exactly as it did before. */
const HELD_CODES = ['EPERM', 'EACCES', 'EBUSY'];
async function renameWhenFree(from, to, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (!HELD_CODES.includes(e.code) || Date.now() > end) throw e;
      await new Promise((res) => setTimeout(res, 200));
    }
  }
}
/* Sweeps until the build `name` is gone from `work`, under its own name AND under a removing-<name>-<ms> set-aside name:
   a delete a brief hold interrupts part way is set aside, and a later sweep removes it under that name. Returns
   { gone, removed: every name any sweep removed, last: the last sweep's whole result }. */
async function sweepUntilRemoved(work, opts, name, ms = 15000) {
  const end = Date.now() + ms;
  const removed = [];
  const asideOf = (n) => n.startsWith('removing-' + name + '-');
  for (;;) {
    const last = ob.sweep(work, opts);
    removed.push(...last.removed);
    const left = fs.readdirSync(work).filter((n) => n === name || asideOf(n));
    if (left.length === 0 || Date.now() > end) return { gone: left.length === 0, removed, last };
    await new Promise((res) => setTimeout(res, 250));
  }
}

test('the proof: a real old build of ours is proved; each thing that is not, is not', () => {
  const { work } = root('0.8.40');
  assert.deepEqual(ob.oldBuildOf(work, 'previous-0.8.30', '0.8.40', ALLOWED).ok, false, 'CONTROL: a folder that is not there');
  build(work, '0.8.30');
  const ok = ob.oldBuildOf(work, 'previous-0.8.30', '0.8.40', ALLOWED);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const no = (name, installed, allowed, why) => {
    const r = ob.oldBuildOf(work, name, installed, allowed);
    assert.equal(r.ok, false, why + ' was proved ours');
    return r.because;
  };
  build(work, '0.8.20', { name: 'previous-0.8.20-copy' });
  no('previous-0.8.20-copy', '0.8.40', ALLOWED, 'a name that only starts with previous-');
  build(work, '0.8.21', { pkgName: 'someone-else' });
  no('previous-0.8.21', '0.8.40', ALLOWED, 'another program\'s app');
  build(work, '0.8.22', { pkgVersion: '0.8.29' });
  no('previous-0.8.22', '0.8.40', ALLOWED, 'an app whose version is not its name\'s');
  build(work, '0.8.40');
  no('previous-0.8.40', '0.8.40', ALLOWED, 'the build in use');
  build(work, '0.8.41');
  no('previous-0.8.41', '0.8.40', ALLOWED, 'a newer build');
  build(work, '0.8.23', { extra: ['my-notes.txt'] });
  assert.match(no('previous-0.8.23', '0.8.40', ALLOWED, 'a build holding a person\'s file'), /never puts there/);
  no('previous-0.8.30', '0.8.40', [], 'any build with no list of a build\'s entries');
  no('previous-0.8.30', '0.8.40', undefined, 'any build when the caller passed no list at all');
  no('previous-0.8.30', undefined, ALLOWED, 'any build when the version in use is unknown');
});

test('NEVER through a link: a previous-* that is a link is neither followed nor removed, and what it points at survives', { skip: process.platform === 'win32' && 'a Windows host makes the junction in its own arm below' }, () => {
  const { work } = root('0.8.40');
  const elsewhere = path.join(SANDBOX, 'not-kosmos-' + (++n));
  fs.mkdirSync(path.join(elsewhere, 'app'), { recursive: true });
  fs.writeFileSync(path.join(elsewhere, 'app', 'package.json'), JSON.stringify({ name: 'agent-workforce', version: '0.8.10' }));
  fs.writeFileSync(path.join(elsewhere, 'canary.txt'), 'keep me');
  fs.symlinkSync(elsewhere, path.join(work, 'previous-0.8.10'), 'dir');
  const l = lines();
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log });
  assert.deepEqual(r.removed, []);
  assert.equal(fs.readFileSync(path.join(elsewhere, 'canary.txt'), 'utf8'), 'keep me', 'a file behind a link was removed');
  assert.ok(fs.lstatSync(path.join(work, 'previous-0.8.10')).isSymbolicLink(), 'the link itself was removed');
  assert.match(l.join('\n'), /previous-0\.8\.10: left \(it is not a plain folder/);
});

test('the sweep removes every proved old build but the rollback copy, and leaves (and logs) every other folder', () => {
  const { work } = root('0.8.40');
  const keep = build(work, '0.8.39');
  build(work, '0.8.30'); build(work, '0.8.20');
  build(work, '0.8.10', { extra: ['photo.jpg'] });
  fs.mkdirSync(path.join(work, 'staged'));
  fs.writeFileSync(path.join(work, 'previous-notes.txt'), 'a file, not a folder');
  const l = lines();
  const r = ob.sweep(work, { keep, installed: '0.8.40', allowed: ALLOWED, log: l.log });
  assert.deepEqual(r.removed.sort(), ['previous-0.8.20', 'previous-0.8.30']);
  assert.deepEqual(fs.readdirSync(work).sort(), ['previous-0.8.10', 'previous-0.8.39', 'previous-notes.txt', 'staged'], 'something not ours, or the rollback copy, was removed');
  assert.ok(fs.existsSync(path.join(work, 'previous-0.8.10', 'photo.jpg')));
  assert.match(l.join('\n'), /previous-0\.8\.10: left \(it holds something an update never puts there\)/);
  assert.doesNotMatch(l.join('\n'), /previous-0\.8\.39/, 'the rollback copy was even looked at');
});

/* Measured on a hosted Windows runner (run 46773920182): the RENAME succeeds while a program runs from the folder, so
   what runs from it is asked first, and nothing moves when anything does. */
test('NEVER emptied under a running program: a build something runs from is not moved or removed, and its holder is named', () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const before = fs.readdirSync(path.join(dir, 'runtime'));
  const l = lines();
  let moved = 0; let removedAnything = 0;
  const asked = [];
  const r = ob.sweep(work, {
    installed: '0.8.40', allowed: ALLOWED, log: l.log,
    rename: () => { moved += 1; }, rm: () => { removedAnything += 1; },
    held: (d) => { asked.push(d); return 'runtime\\node.exe'; },
  });
  assert.deepEqual([moved, removedAnything], [0, 0], 'a build a program runs from was moved or removed');
  assert.deepEqual(r.held, [{ name: 'previous-0.8.30', file: 'runtime\\node.exe' }]);
  assert.deepEqual(asked, [dir]);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'runtime')), before);
  assert.match(l.join('\n'), /previous-0\.8\.30: left whole: runtime\\node\.exe is in use, or Kosmos could not tell \(a program from that build may still be running\); tried again at the next start/);
});

test('the probe: off Windows it answers nothing; on Windows it is the one that decides (its arms run on a Windows host)', () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  assert.equal(ob.heldFile(dir, 'darwin'), null);
  assert.equal(ob.heldFile(dir, 'linux'), null);
});

/* The probe's walk, run here with platform 'win32' (only the refusal of a mapped image needs a real Windows host): every
   image under the folder is opened, a link or a read-only image is taken as held, and other files are not opened. */
test('the probe\'s walk: images found at any depth; a read-only image or a link is held; other files are not touched', { skip: process.platform === 'win32' && 'its POSIX modes; the Windows arms cover Windows' }, () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  assert.equal(ob.heldFile(dir, 'win32'), null, 'CONTROL: a writable build reads as held');
  const deep = path.join(dir, 'app', 'node_modules', 'x', 'build');
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(path.join(deep, 'addon.node'), 'x');
  fs.chmodSync(path.join(deep, 'addon.node'), 0o444);
  assert.equal(ob.heldFile(dir, 'win32'), 'app\\node_modules\\x\\build\\addon.node');
  fs.chmodSync(path.join(deep, 'addon.node'), 0o644);
  fs.writeFileSync(path.join(dir, 'app', 'readme.txt'), 'x');
  fs.chmodSync(path.join(dir, 'app', 'readme.txt'), 0o444);
  assert.equal(ob.heldFile(dir, 'win32'), null, 'a file that is not a program image was taken as held');
  fs.symlinkSync(path.join(SANDBOX), path.join(dir, 'app', 'elsewhere'), 'dir');
  assert.equal(ob.heldFile(dir, 'win32'), 'app\\elsewhere', 'a link inside was followed instead of held');
});

test('an open handle on a file that is not an image: the refused rename leaves the build whole, and nothing is removed', () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  let removedAnything = 0;
  const l = lines();
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log, held: () => null,
    rename: () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); }, rm: () => { removedAnything += 1; } });
  assert.equal(removedAnything, 0);
  assert.deepEqual(r.held, [{ name: 'previous-0.8.30', file: null }]);
  assert.ok(fs.existsSync(path.join(dir, 'app', 'package.json')));
  assert.match(l.join('\n'), /left whole: a file in it is open \(EBUSY\)/);
});

test('a build renamed aside but not wholly removed is never offered as a rollback, and the next sweep clears it', () => {
  const { r, work } = root('0.8.40');
  build(work, '0.8.30');
  const first = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, now: () => 1000, rm: () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); } });
  assert.deepEqual(first.left, [{ name: 'previous-0.8.30', because: 'EBUSY', aside: true }]);
  assert.deepEqual(fs.readdirSync(work), ['removing-previous-0.8.30-1000']);
  assert.equal(win32update.keptPreviousBuild(r), null, 'a half-removed build was offered as a rollback');
  const second = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(second.removed, ['removing-previous-0.8.30-1000']);
  assert.deepEqual(fs.readdirSync(work), []);
});

test('NEVER outside the update\'s folder: the guard is asked before anything moves, and its refusal propagates', () => {
  const { work } = root('0.8.40');
  build(work, '0.8.30');
  let renamed = 0;
  assert.throws(() => ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, rename: () => { renamed += 1; },
    guard: () => { throw new Error('refusing to write it, which an update does not own'); } }), /does not own/);
  assert.equal(renamed, 0, 'a path the guard refused was renamed');
  assert.ok(fs.existsSync(path.join(work, 'previous-0.8.30')));
});

/* ---- the board-start sweep's gates (update.sweepOldBuilds) ------------------------------------------- */

test('board start: the sweep runs only on a Windows board that owns its install, with no update unfinished', () => {
  const update = require('./update');
  const { r } = root('0.8.40');
  const calls = [];
  const sweep = (work, o) => { calls.push({ work, keep: o.keep, installed: o.installed, allowed: o.allowed }); return { removed: [], held: [], left: [] }; };
  try {
    update.setPlatform('darwin');
    assert.deepEqual(update.sweepOldBuilds({ sweep }), { skipped: 'not Windows' });
    update.setPlatform('win32');
    update.setInstalledRoot(() => r);
    update.setKeptPreviousBuild(() => ({ dir: path.join(r, '.kosmos-update', 'previous-0.8.39'), version: '0.8.39' }));
    /* The anchor is passed: off Windows the real one is a Windows path (mkdir would make a folder named with backslashes
       in the working folder). */
    const anchor = path.join(SANDBOX, 'anchor-' + (++n));
    fs.mkdirSync(anchor, { recursive: true });
    const journal = path.join(anchor, require('./win32anchor').UPDATE_JOURNAL_NAME);
    fs.writeFileSync(journal, JSON.stringify({ finished: false }));
    assert.deepEqual(update.sweepOldBuilds({ sweep, anchor }), { skipped: 'an update journal is unfinished' });
    fs.writeFileSync(journal, '{ not json');
    assert.deepEqual(update.sweepOldBuilds({ sweep, anchor }), { skipped: 'the update journal could not be read' });
    assert.equal(calls.length, 0, 'the sweep ran past a gate');
    fs.writeFileSync(journal, JSON.stringify({ finished: true }));
    update.sweepOldBuilds({ sweep, anchor });
    fs.rmSync(journal);
    update.sweepOldBuilds({ sweep, anchor });
    assert.equal(calls.length, 2, 'CONTROL: a finished journal, or none, did not let the sweep run');
    for (const c of calls) {
      assert.equal(c.work, path.join(r, '.kosmos-update'));
      assert.equal(c.keep, path.join(r, '.kosmos-update', 'previous-0.8.39'), 'the rollback copy was not kept');
      assert.equal(c.installed, '0.8.40');
      assert.deepEqual(c.allowed, ALLOWED);
    }
  } finally {
    update.setPlatform(null); update.setInstalledRoot(null); update.setKeptPreviousBuild(null);
  }
});

/* ---- a Windows host: a real program running from inside the old build -------------------------------- */

test('a Windows host: a node.exe running from inside an old build keeps it whole and is named; once it ends, the build goes', { skip: process.platform !== 'win32' && 'a Windows host', timeout: 60000 }, async () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const exe = path.join(dir, 'runtime', 'node.exe');
  fs.copyFileSync(process.execPath, exe);
  const child = require('node:child_process').spawn(exe, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
  try {
    await new Promise((res) => setTimeout(res, 1500));
    const l = lines();
    const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log });
    assert.deepEqual(r.removed, [], 'a build a program runs from was removed');
    assert.equal(r.held.length, 1, JSON.stringify(r) + '\n' + l.join('\n'));
    assert.ok(fs.existsSync(path.join(dir, 'app', 'package.json')) && fs.existsSync(exe), 'the held build is not whole');
    assert.match(String(r.held[0].file), /node\.exe$/i, 'the held file was not named: ' + JSON.stringify(r.held[0]));
  } finally { try { child.kill(); } catch { /* gone */ } }
  await new Promise((res) => child.on('exit', res));
  const again = await sweepUntilRemoved(work, { installed: '0.8.40', allowed: ALLOWED }, 'previous-0.8.30');
  assert.ok(again.gone, 'once nothing held it, the build was not removed (within 15 s): ' + JSON.stringify(again));
  assert.ok(again.removed.some((n) => n === 'previous-0.8.30' || n.startsWith('removing-previous-0.8.30-')),
    'the build went, but no sweep reported removing it: ' + JSON.stringify(again));
  assert.ok(again.removed.every((n) => n === 'previous-0.8.30' || n.startsWith('removing-previous-0.8.30-')),
    'a sweep removed something other than this build: ' + JSON.stringify(again));
});

test('a Windows host: a junction named previous-* is never followed, and what it points at survives', { skip: process.platform !== 'win32' && 'a Windows host', timeout: 30000 }, () => {
  const { work } = root('0.8.40');
  const elsewhere = path.join(SANDBOX, 'not-kosmos-junction');
  fs.mkdirSync(path.join(elsewhere, 'app'), { recursive: true });
  fs.writeFileSync(path.join(elsewhere, 'app', 'package.json'), JSON.stringify({ name: 'agent-workforce', version: '0.8.10' }));
  fs.writeFileSync(path.join(elsewhere, 'canary.txt'), 'keep me');
  fs.symlinkSync(elsewhere, path.join(work, 'previous-0.8.10'), 'junction');
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, []);
  assert.equal(fs.readFileSync(path.join(elsewhere, 'canary.txt'), 'utf8'), 'keep me');
});

/* ---- review 1 ------------------------------------------------------------------------------------------ */

test('review 1: a removing-* folder is proved too; one holding a person\'s file, or a link, is left', () => {
  const { work } = root('0.8.40');
  const theirs = path.join(work, 'removing-previous-9.9.9-1');
  fs.mkdirSync(theirs); fs.writeFileSync(path.join(theirs, 'mine.txt'), 'a person\'s');
  const ours = path.join(work, 'removing-previous-0.8.30-2');
  fs.mkdirSync(path.join(ours, 'runtime'), { recursive: true });   // part-emptied: a subset of a build's entries
  const l = lines();
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log });
  assert.deepEqual(r.removed, ['removing-previous-0.8.30-2']);
  assert.equal(fs.readFileSync(path.join(theirs, 'mine.txt'), 'utf8'), 'a person\'s', 'a removing-* holding a person\'s file was removed');
  assert.match(l.join('\n'), /removing-previous-9\.9\.9-1: left \(it holds something an update never puts there\)/);
});

test('review 1: a build with a link among its entries (runtime pointing elsewhere) is refused, and what it points at survives', { skip: process.platform === 'win32' && 'a Windows host makes the junction in its own arm below' }, () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const elsewhere = path.join(SANDBOX, 'runtime-elsewhere-' + (++n));
  fs.mkdirSync(elsewhere); fs.writeFileSync(path.join(elsewhere, 'canary.txt'), 'keep me');
  fs.rmSync(path.join(dir, 'runtime'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(dir, 'runtime'), 'dir');
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, [], 'a build holding a link was removed');
  assert.deepEqual(r.left, [{ name: 'previous-0.8.30', because: 'it holds a link' }]);
  assert.equal(fs.readFileSync(path.join(elsewhere, 'canary.txt'), 'utf8'), 'keep me');
});

test('review 1: the caller is asked before each folder, and its refusal stops the sweep with nothing more removed', () => {
  const { work } = root('0.8.40');
  build(work, '0.8.30'); build(work, '0.8.20');
  const asked = [];
  assert.throws(() => ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED,
    before: (name) => { asked.push(name); if (asked.length === 2) throw new Error('this update no longer owns the install'); } }), /no longer owns/);
  assert.equal(asked.length, 2);
  assert.equal(fs.readdirSync(work).length, 1, 'a folder was removed after the caller said stop (or none before it)');
});

test('review 1: a build another clean-up already moved (ENOENT) is not "in use"', () => {
  const { work } = root('0.8.40');
  build(work, '0.8.30');
  const l = lines();
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log, held: () => null,
    rename: () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }); } });
  assert.deepEqual([r.held, r.removed], [[], []]);
  assert.match(l.join('\n'), /previous-0\.8\.30: already gone/);
});

test('review 1: an update folder that is itself a link is never swept', { skip: process.platform === 'win32' && 'a Windows host makes the junction in its own arm below' }, () => {
  const real = root('0.8.40');
  build(real.work, '0.8.30');
  const linked = path.join(SANDBOX, 'linked-work-' + (++n));
  fs.symlinkSync(real.work, linked, 'dir');
  const r = ob.sweep(linked, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, []);
  assert.ok(fs.existsSync(path.join(real.work, 'previous-0.8.30')), 'a build was removed through a linked update folder');
  // CONTROL: the same build through the real folder is removed.
  assert.deepEqual(ob.sweep(real.work, { installed: '0.8.40', allowed: ALLOWED }).removed, ['previous-0.8.30']);
});

test('a Windows host: a build whose runtime is a junction is refused, and what it points at survives', { skip: process.platform !== 'win32' && 'a Windows host', timeout: 30000 }, () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const elsewhere = path.join(SANDBOX, 'runtime-junction-target');
  fs.mkdirSync(elsewhere); fs.writeFileSync(path.join(elsewhere, 'canary.txt'), 'keep me');
  fs.rmSync(path.join(dir, 'runtime'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(dir, 'runtime'), 'junction');
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, []);
  assert.equal(fs.readFileSync(path.join(elsewhere, 'canary.txt'), 'utf8'), 'keep me');
});

/* Review 2's BLOCKER, the card's own case: a program started from ROOT\runtime keeps running while an update MOVES its
   folder into previous-*. Its launch path never names previous-*, so only a lock probe can see it. */
test('a Windows host: a build whose folder was moved while its node.exe runs is still found held, and left whole', { skip: process.platform !== 'win32' && 'a Windows host', timeout: 60000 }, async () => {
  const { r, work } = root('0.8.40');
  const live = path.join(r, 'live-build');
  fs.mkdirSync(path.join(live, 'app'), { recursive: true });
  fs.writeFileSync(path.join(live, 'app', 'package.json'), JSON.stringify({ name: 'agent-workforce', version: '0.8.30' }));
  fs.writeFileSync(path.join(live, 'app', 'server.js'), '// the old board\n');
  fs.mkdirSync(path.join(live, 'runtime'));
  const exe = path.join(live, 'runtime', 'node.exe');
  fs.copyFileSync(process.execPath, exe);
  const child = require('node:child_process').spawn(exe, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
  try {
    await new Promise((res) => setTimeout(res, 1500));
    await renameWhenFree(live, path.join(work, 'previous-0.8.30'));   // what an update does to the build in ROOT
    const l = lines();
    const out = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log });
    assert.deepEqual(out.removed, [], 'the moved build of a running program was removed\n' + l.join('\n'));
    assert.equal(out.held.length, 1, JSON.stringify(out));
    assert.ok(fs.existsSync(path.join(work, 'previous-0.8.30', 'app', 'server.js')), 'the running program\'s files were emptied');
  } finally { try { child.kill(); } catch { /* gone */ } }
  await new Promise((res) => child.on('exit', res));
});

test('a Windows host: a removing-* folder a program still runs from is left whole too', { skip: process.platform !== 'win32' && 'a Windows host', timeout: 60000 }, async () => {
  const { work } = root('0.8.40');
  const dir = path.join(work, 'removing-previous-0.8.30-1');
  fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'server.js'), '// still needed\n');
  const exe = path.join(dir, 'runtime', 'node.exe');
  fs.copyFileSync(process.execPath, exe);
  const child = require('node:child_process').spawn(exe, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
  try {
    await new Promise((res) => setTimeout(res, 1500));
    const out = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
    assert.deepEqual(out.removed, []);
    assert.ok(fs.existsSync(path.join(dir, 'app', 'server.js')), 'files were removed from under a running program');
  } finally { try { child.kill(); } catch { /* gone */ } }
  await new Promise((res) => child.on('exit', res));
});

test('review 2: a removing-* folder the probe finds in use is left whole (the same probe as a build)', () => {
  const { work } = root('0.8.40');
  const dir = path.join(work, 'removing-previous-0.8.30-1');
  fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  let removed = 0;
  const l = lines();
  const r = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, log: l.log, held: () => 'runtime\\node.exe', rm: () => { removed += 1; } });
  assert.equal(removed, 0, 'a set-aside folder in use was removed');
  assert.deepEqual(r.held, [{ name: 'removing-previous-0.8.30-1', file: 'runtime\\node.exe' }]);
  assert.match(l.join('\n'), /removing-previous-0\.8\.30-1: left whole: runtime\\node\.exe is in use/);
});

/* ---- review 3 ------------------------------------------------------------------------------------------ */

test('review 3: the board-start sweep\'s child mode removes a proved build and writes its lines; bad input sweeps nothing', () => {
  const { work } = root('0.8.40');
  const keep = build(work, '0.8.39');
  build(work, '0.8.30');
  const run = (input) => require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), '--sweep'],
    { input, encoding: 'utf8', timeout: 30000 });
  const bad = run('{ not json');
  assert.equal(bad.status, 0);
  assert.match(bad.stdout, /not swept \(the board sent nothing usable\)/);
  assert.equal(fs.readdirSync(work).length, 2, 'bad input removed something');
  const ok = run(JSON.stringify({ work, keep, installed: '0.8.40', allowed: ALLOWED }));
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /old build previous-0\.8\.30: removed/);
  assert.deepEqual(fs.readdirSync(work), ['previous-0.8.39'], 'the child removed the rollback copy, or not the old build');
});

test('review 3: the rollback copy named by another spelling (a linked parent) is still kept', { skip: process.platform === 'win32' && 'a POSIX link stands in for a short name' }, () => {
  const { work } = root('0.8.40');
  const keep = build(work, '0.8.39');
  const alias = path.join(SANDBOX, 'alias-' + (++n));
  fs.symlinkSync(work, alias, 'dir');
  const r = ob.sweep(work, { keep: path.join(alias, 'previous-0.8.39'), installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, [], 'the rollback copy was removed when named through another path');
  assert.ok(fs.existsSync(keep));
});

/* Review 4: the two gates no test held (a board that does not own its install; an update or rollback in flight here). */
test('review 4: the board-start sweep does not run for a board that does not own its install, or while an update runs here', () => {
  const update = require('./update');
  const { r } = root('0.8.40');
  const anchor = path.join(SANDBOX, 'anchor-' + (++n));
  fs.mkdirSync(anchor, { recursive: true });
  let ran = 0;
  const sweep = () => { ran += 1; return { removed: [], held: [], left: [] }; };
  try {
    update.setPlatform('win32'); update.setInstalledRoot(() => r); update.setKeptPreviousBuild(() => null);
    update.sweepOldBuilds({ sweep, anchor });
    assert.equal(ran, 1, 'CONTROL: the sweep did not run with every gate open');
    update.setInstallOwnerCheckForTests(true);   // the real owner lookup: this test's own data root makes it a sandbox (#9557)
    assert.deepEqual(update.sweepOldBuilds({ sweep, anchor }), { skipped: 'this board does not own the install' });
    update.setInstallOwnerCheckForTests(false);
    assert.equal(typeof update.setInFlightForTests, 'function', 'no seam to put an update in flight');
    update.setInFlightForTests('update');
    assert.deepEqual(update.sweepOldBuilds({ sweep, anchor }), { skipped: 'an update or rollback is running' });
    assert.equal(ran, 1, 'the sweep ran past a gate');
  } finally {
    update.setInstallOwnerCheckForTests(false);
    if (typeof update.setInFlightForTests === 'function') update.setInFlightForTests(null);
    update.setPlatform(null); update.setInstalledRoot(null); update.setKeptPreviousBuild(null);
  }
});

test('review 3: from a test, the board-start sweep never starts a child (the seam is the test path)', () => {
  const update = require('./update');
  const { r } = root('0.8.40');
  const anchor = path.join(SANDBOX, 'anchor-' + (++n));
  fs.mkdirSync(anchor, { recursive: true });
  try {
    update.setPlatform('win32'); update.setInstalledRoot(() => r); update.setKeptPreviousBuild(() => null);
    assert.deepEqual(update.sweepOldBuilds({ anchor }), { skipped: 'not from a test (the sweep seam is the test path)' });
  } finally { update.setPlatform(null); update.setInstalledRoot(null); update.setKeptPreviousBuild(null); }
});

/* ---- slice 2: Settings (the space old builds use, and two presses) ------------------------------------- */

test('slice 2: measure counts what the sweep would remove and the rollback copy apart, and never what is not ours', () => {
  const { work } = root('0.8.40');
  const keep = build(work, '0.8.39');
  build(work, '0.8.30');
  build(work, '0.8.20', { extra: ['my-notes.txt'] });   // not ours: never counted
  build(work, '0.8.41');                                // newer than the build in use: never counted
  build(work, '0.8.10', { name: 'removing-previous-0.8.10-5' });
  const m = ob.measure(work, { keep, installed: '0.8.40', allowed: ALLOWED });
  assert.equal(m.old.count, 2, JSON.stringify(m));
  assert.ok(m.old.bytes > 0);
  assert.equal(m.old.bytes, ob.sizeOf(path.join(work, 'previous-0.8.30')) + ob.sizeOf(path.join(work, 'removing-previous-0.8.10-5')));
  assert.deepEqual(m.rollback, { name: 'previous-0.8.39', version: '0.8.39', bytes: ob.sizeOf(keep) });
  assert.equal(fs.readdirSync(work).length, 5, 'measuring removed something');
  /* After a rollback the kept build can be newer than the one in use: it is then not offered for removal. */
  const back = ob.measure(work, { keep: path.join(work, 'previous-0.8.41'), installed: '0.8.40', allowed: ALLOWED });
  assert.equal(back.rollback, null, 'a kept build newer than the one in use was offered');
  assert.equal(ob.measure(work, { keep, installed: '0.8.40', allowed: [] }).old.count, 0, 'no entry list, and something counted');
});

test('slice 2: sizeOf counts a link as itself and never follows it', { skip: process.platform === 'win32' && 'a POSIX link' }, () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const before = ob.sizeOf(dir);
  const big = path.join(SANDBOX, 'big-' + (++n));
  fs.mkdirSync(big);
  fs.writeFileSync(path.join(big, 'f'), Buffer.alloc(100000));
  fs.symlinkSync(big, path.join(dir, 'app', 'linked'), 'dir');
  assert.ok(ob.sizeOf(dir) < before + 1000, 'the link was followed');
});

test('slice 2: sweep with `only` touches exactly the folders named, the rollback copy included when keep is null', () => {
  const { work } = root('0.8.40');
  build(work, '0.8.39');
  build(work, '0.8.30');
  const r = ob.sweep(work, { keep: null, only: ['previous-0.8.39'], installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, ['previous-0.8.39']);
  assert.deepEqual(fs.readdirSync(work), ['previous-0.8.30'], 'a folder not named was touched');
  const none = ob.sweep(work, { only: [], installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(none.removed, [], 'an empty `only` removed something');
});

test('slice 2: the child --measure prints one JSON line; bad input prints null; --sweep ends with its result', () => {
  const { work } = root('0.8.40');
  const keep = build(work, '0.8.39');
  build(work, '0.8.30');
  const run = (mode, input) => require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), mode],
    { input, encoding: 'utf8', timeout: 30000 });
  const m = run('--measure', JSON.stringify({ work, keep, installed: '0.8.40', allowed: ALLOWED }));
  assert.equal(m.status, 0, m.stderr);
  const lines1 = m.stdout.trim().split('\n');
  assert.equal(lines1.length, 1, m.stdout);
  assert.equal(JSON.parse(lines1[0]).old.count, 1);
  assert.equal(run('--measure', '{ nope').stdout.trim(), 'null');
  assert.equal(run('--sweep', JSON.stringify({ work, keep, installed: '0.8.40', allowed: ALLOWED, only: 'previous-0.8.30' })).stdout.trim(),
    'old builds: not swept (the board sent nothing usable)', 'an `only` that is not a list was read as everything');
  const s = run('--sweep', JSON.stringify({ work, keep, installed: '0.8.40', allowed: ALLOWED }));
  const last = s.stdout.trim().split('\n').pop();
  assert.ok(last.startsWith(ob.RESULT_PREFIX), s.stdout);
  assert.deepEqual(JSON.parse(last.slice(ob.RESULT_PREFIX.length)).removed, ['previous-0.8.30']);
});

/* The presses, through the board's own functions. The child seam runs the REAL child, so the modes above are what runs. */
function withBoard(fn) {
  const update = require('./update');
  const { r, work } = root('0.8.40');
  const anchor = path.join(SANDBOX, 'anchor-' + (++n));
  fs.mkdirSync(anchor, { recursive: true });
  let keptDir = null;
  const runs = [];
  try {
    update.setPlatform('win32'); update.setInstalledRoot(() => r);
    update.setKeptPreviousBuild(() => (keptDir && fs.existsSync(keptDir) ? { dir: keptDir, version: path.basename(keptDir).slice('previous-'.length) } : null));
    update.setOldBuildsChildForTests((mode, params, done) => {
      runs.push({ mode, params });
      const c = require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), mode],
        { input: JSON.stringify(params), encoding: 'utf8', timeout: 30000 });
      done(c.stdout, c.status === 0 ? null : { code: c.status });
    });
    return fn({ update, r, work, anchor, runs, keep: (d) => { keptDir = d; } });
  } finally {
    update.setOldBuildsChildForTests(null);
    if (typeof update.setInFlightForTests === 'function') update.setInFlightForTests(null);
    update.setPlatform(null); update.setInstalledRoot(null); update.setKeptPreviousBuild(null);
  }
}

test('slice 2: the state measures in the child and caches; Remove them removes what the sweep would, never the rollback copy', () => {
  withBoard(({ update, work, anchor, runs, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30');
    const s = update.oldBuildsState({ anchor });
    assert.equal(runs.length, 1); assert.equal(runs[0].mode, '--measure');
    assert.equal(s.old.count, 1); assert.deepEqual({ v: s.rollback.version }, { v: '0.8.39' });
    update.oldBuildsState({ anchor });
    assert.equal(runs.length, 1, 'a fresh answer was measured again');
    assert.deepEqual(update.removeOldBuilds('old', undefined, { anchor }), { started: true });
    assert.deepEqual(fs.readdirSync(work), ['previous-0.8.39'], 'Remove them took the rollback copy, or left the old build');
    const after = update.oldBuildsState({ anchor });
    assert.equal(after.last.removed, 1); assert.equal(after.last.finished, true); assert.equal(after.last.which, 'old');
    assert.equal(after.old.count, 0, 'the count was not measured again after the removal');
    assert.ok(after.rollback, 'the rollback copy went from the state');
  });
});

test('slice 2: the rollback copy goes only by its own press, only the version shown, and Roll back is refused while it goes', () => {
  withBoard(({ update, work, anchor, runs, keep }) => {
    const kept = build(work, '0.8.39');
    keep(kept);
    build(work, '0.8.30');
    assert.match(update.removeOldBuilds('rollback', '0.8.38', { anchor }).refused, /now 0\.8\.39, not 0\.8\.38/);
    assert.match(update.removeOldBuilds('rollback', undefined, { anchor }).refused, /not undefined|nothing was removed/);
    assert.match(update.removeOldBuilds('everything', undefined, { anchor }).refused, /did not understand/);
    assert.equal(runs.length, 0, 'a refused press started the child');
    /* During the removal (the seam answers synchronously, so look from inside it) Roll back is not offered. */
    let offerDuring = 'unread';
    update.setOldBuildsChildForTests((mode, params, done) => {
      offerDuring = update.rollbackOffer();
      assert.deepEqual(params.only, ['previous-0.8.39']); assert.equal(params.keep, null);
      const c = require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), mode],
        { input: JSON.stringify(params), encoding: 'utf8', timeout: 30000 });
      done(c.stdout, null);
    });
    assert.deepEqual(update.removeOldBuilds('rollback', '0.8.39', { anchor }), { started: true });
    assert.equal(offerDuring, null, 'Roll back was offered while its copy was being removed');
    assert.deepEqual(fs.readdirSync(work), ['previous-0.8.30'], 'the rollback press took more, or less, than the kept copy');
  });
});

test('slice 2: nothing is measured or removed during an update, and a second press waits for the first', () => {
  withBoard(({ update, work, anchor, runs, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30');
    update.setInFlightForTests('update');
    assert.equal(update.oldBuildsState({ anchor }), null);
    assert.match(update.removeOldBuilds('old', undefined, { anchor }).refused, /an update or rollback is running/);
    assert.equal(runs.length, 0);
    update.setInFlightForTests(null);
    let second = null;
    update.setOldBuildsChildForTests((mode, params, done) => { second = update.removeOldBuilds('old', undefined, { anchor }); done('', { code: 1 }); });
    assert.deepEqual(update.removeOldBuilds('old', undefined, { anchor }), { started: true });
    assert.match(second.refused, /already removing old versions/, 'a second press ran beside the first');
    assert.deepEqual(update.oldBuildsState({ anchor }).last, { which: 'old', version: null, removed: 0, held: 0, aside: 0, left: 0, finished: false },
      'a child that ended with no result read as finished');
  });
});

test('slice 2: from a test, the presses never start a real child (the seam is the test path)', () => {
  const update = require('./update');
  const { r } = root('0.8.40');
  const anchor = path.join(SANDBOX, 'anchor-' + (++n));
  fs.mkdirSync(anchor, { recursive: true });
  try {
    update.setPlatform('win32'); update.setInstalledRoot(() => r); update.setKeptPreviousBuild(() => null);
    update.setOldBuildsChildForTests(null);
    assert.match(update.removeOldBuilds('old', undefined, { anchor }).refused, /not from a test/);
  } finally { update.setPlatform(null); update.setInstalledRoot(null); update.setKeptPreviousBuild(null); }
});

/* ---- slice 2, review 1 --------------------------------------------------------------------------------- */

test('slice 2 review 1: an update or rollback since the measure drops the answer at once, and a refused press measures again', () => {
  withBoard(({ update, r, work, anchor, runs, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30');
    assert.equal(update.oldBuildsState({ anchor }).rollback.version, '0.8.39');
    assert.equal(runs.length, 1);
    update.oldBuildsState({ anchor });
    assert.equal(runs.length, 1, 'CONTROL: an unchanged install measured again');
    /* An update to 0.8.41 keeps 0.8.40: the answer about 0.8.39 is dropped, and the next read measures. */
    fs.writeFileSync(path.join(r, 'app', 'package.json'), JSON.stringify({ name: 'agent-workforce', version: '0.8.41' }));
    keep(build(work, '0.8.40'));
    const after = update.oldBuildsState({ anchor });
    assert.equal(runs.length, 2, 'the answer about the old install was kept');
    assert.equal(after.rollback.version, '0.8.40');
    assert.equal(after.old.count, 2);
    /* A refused press: the next read measures again, so the row follows the folders. */
    assert.ok(update.removeOldBuilds('rollback', '0.8.39', { anchor }).refused);
    update.oldBuildsState({ anchor });
    assert.equal(runs.length, 3, 'a refused press left the stale answer in place');
  });
});

test('slice 2 review 1: a copy set aside but not wholly removed is counted apart from one left whole', () => {
  withBoard(({ update, work, anchor, keep }) => {
    const kept = build(work, '0.8.39');
    keep(kept);
    /* The real child cannot be made to fail rm, so this child runs the real sweep in-process with an rm that fails. */
    update.setOldBuildsChildForTests((mode, params, done) => {
      const out = ob.sweep(params.work, { ...params, rm: () => { const e = new Error('busy'); e.code = 'EPERM'; throw e; } });
      done(ob.RESULT_PREFIX + JSON.stringify(out) + '\n', null);
    });
    assert.deepEqual(update.removeOldBuilds('rollback', '0.8.39', { anchor }), { started: true });
    const last = update.oldBuildsState({ anchor }).last;
    assert.deepEqual({ removed: last.removed, held: last.held, aside: last.aside }, { removed: 0, held: 0, aside: 1 }, JSON.stringify(last));
    assert.equal(fs.existsSync(kept), false, 'the kept copy is still a previous-*, so Roll back would still offer it');
  });
});

/* ---- slice 2, review 2 --------------------------------------------------------------------------------- */

test('slice 2 review 2: with a child that answers LATER (as a real one does), no pre-removal count is shown after a removal', () => {
  withBoard(({ update, work, anchor, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30'); build(work, '0.8.20');
    const pending = [];
    /* Runs the real child, but hands its answer back only when the test says so. */
    update.setOldBuildsChildForTests((mode, params, done) => {
      const c = require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), mode],
        { input: JSON.stringify(params), encoding: 'utf8', timeout: 30000 });
      pending.push(() => done(c.stdout, null));
    });
    assert.equal(update.oldBuildsState({ anchor }).old, null, 'an answer before any measure');
    pending.shift()();
    assert.equal(update.oldBuildsState({ anchor }).old.count, 2, 'CONTROL: the measure did not land');
    update.removeOldBuilds('old', undefined, { anchor });
    pending.shift()();   // the removal ends: both old builds gone
    assert.deepEqual(fs.readdirSync(work), ['previous-0.8.39']);
    const during = update.oldBuildsState({ anchor });   // a new measure starts and has not answered
    assert.equal(during.measuring, true);
    assert.equal(during.old, null, 'the count from before the removal was shown beside its outcome');
    assert.equal(during.last.removed, 2);
    pending.shift()();
    assert.equal(update.oldBuildsState({ anchor }).old.count, 0);
  });
});

test('slice 2 review 2: the state says what Roll back restores now, so an older kept build taking the copy\'s place is told', () => {
  withBoard(({ update, work, anchor, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30');
    assert.deepEqual(update.oldBuildsState({ anchor }).offer, { version: '0.8.39' });
    assert.deepEqual(update.removeOldBuilds('rollback', '0.8.39', { anchor }), { started: true });
    keep(path.join(work, 'previous-0.8.30'));   // keptPreviousBuild offers the newest older build left
    const after = update.oldBuildsState({ anchor });
    assert.equal(after.last.version, '0.8.39');
    assert.deepEqual(after.offer, { version: '0.8.30' });
  });
});

/* ---- slice 2, review 4 --------------------------------------------------------------------------------- */

test('slice 2 review 4: the board-start sweep runs through the same child, and a press while it runs is refused, saying why', () => {
  withBoard(({ update, work, anchor, runs, keep }) => {
    keep(build(work, '0.8.39'));
    build(work, '0.8.30');
    let finish = null;
    update.setOldBuildsChildForTests((mode, params, done) => {
      runs.push({ mode, params });
      const c = require('node:child_process').spawnSync(process.execPath, [require.resolve('./win32oldbuilds'), mode],
        { input: JSON.stringify(params), encoding: 'utf8', timeout: 30000 });
      finish = () => done(c.stdout, null);
    });
    const logged = [];
    assert.deepEqual(update.sweepOldBuilds({ anchor, log: (l) => logged.push(l) }), { started: true });
    assert.equal(runs[0].mode, '--sweep');
    assert.equal(runs[0].params.keep, path.join(work, 'previous-0.8.39'), 'the start sweep was not told to keep the rollback copy');
    assert.equal(update.oldBuildsState({ anchor }).removing, 'start');
    assert.equal(update.removeOldBuilds('old', undefined, { anchor }).refused, 'Kosmos is already removing old versions. Try again when it has finished.');
    assert.deepEqual(update.sweepOldBuilds({ anchor }), { skipped: 'a removal is already running' }, 'a second start sweep ran beside the first');
    finish();
    assert.match(logged.join('\n'), /old build previous-0\.8\.30: removed/);
    const after = update.oldBuildsState({ anchor });
    assert.equal(after.removing, null, 'the start sweep stayed marked as running');
    assert.deepEqual(fs.readdirSync(work), ['previous-0.8.39']);
  });
});

test('slice 2 review 4: a measured copy that is not the kept version (it changed while measuring) is not offered', () => {
  withBoard(({ update, work, anchor, keep }) => {
    keep(build(work, '0.8.39'));
    update.setOldBuildsChildForTests((mode, params, done) => {
      done(JSON.stringify({ old: { count: 0, bytes: 0 }, rollback: { name: 'previous-0.8.38', version: '0.8.38', bytes: 5 } }) + '\n', null);
    });
    assert.equal(update.oldBuildsState({ anchor }).rollback, null, 'a copy other than the kept one was offered for removal');
  });
});

/* ---- Homer's PC, 12-01: a build an earlier update emptied part of --------------------------------------- */

/* Homer's shape: previous-0.8.33 with its app folder but no app\package.json (the old H9 stopped part way), beside a
   whole previous-0.8.39 (the rollback copy) and the update's own prepare-status.json and update-apply.log. */
function homersFolder() {
  const { r, work } = root('0.8.40');
  const kept = build(work, '0.8.39');
  const partial = build(work, '0.8.33');
  fs.rmSync(path.join(partial, 'app', 'package.json'));
  fs.writeFileSync(path.join(work, 'prepare-status.json'), '{}');
  fs.writeFileSync(path.join(work, 'update-apply.log'), 'log');
  return { r, work, kept, partial };
}

test('Homer\'s PC: a partly removed build is proved ours, removed by the sweep, and the rollback copy and the update\'s files stay', () => {
  const { work, kept, partial } = homersFolder();
  const proof = ob.oldBuildOf(work, 'previous-0.8.33', '0.8.40', ALLOWED);
  assert.deepEqual({ ok: proof.ok, partial: proof.partial }, { ok: true, partial: true }, JSON.stringify(proof));
  const m = ob.measure(work, { keep: kept, installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual({ count: m.old.count, partial: m.old.partial }, { count: 1, partial: 1 });
  assert.equal(m.old.bytes, ob.sizeOf(partial));
  const r = ob.sweep(work, { keep: kept, installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(r.removed, ['previous-0.8.33']);
  assert.deepEqual(fs.readdirSync(work).sort(), ['prepare-status.json', 'previous-0.8.39', 'update-apply.log']);
});

test('Homer\'s PC: Roll back never offers a partly removed build, even with no whole one left', () => {
  const { r, work, kept } = homersFolder();
  assert.equal(win32update.keptPreviousBuild(r).version, '0.8.39', 'CONTROL: the whole build is the one offered');
  fs.rmSync(kept, { recursive: true, force: true });
  assert.equal(win32update.keptPreviousBuild(r), null, 'a partly removed build was offered for Roll back');
  assert.ok(fs.existsSync(path.join(work, 'previous-0.8.33')));
});

test('a partly removed build is still refused when anything else about it is not ours', () => {
  const { work } = root('0.8.40');
  const strip = (dir) => { fs.rmSync(path.join(dir, 'app', 'package.json')); return dir; };
  strip(build(work, '0.8.30', { extra: ['my-notes.txt'] }));
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.30', '0.8.40', ALLOWED).ok, false, 'a partial build holding a person\'s file');
  strip(build(work, '0.8.41'));
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.41', '0.8.40', ALLOWED).ok, false, 'a partial build newer than the one in use');
  strip(build(work, '0.8.20', { name: 'previous-0.8.20-x' }));
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.20-x', '0.8.40', ALLOWED).ok, false, 'a partial build with the wrong name');
  /* A package.json that is there and cannot be read is not "gone". */
  const odd = build(work, '0.8.21');
  fs.rmSync(path.join(odd, 'app', 'package.json'));
  fs.mkdirSync(path.join(odd, 'app', 'package.json'));
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.21', '0.8.40', ALLOWED).ok, false, 'an unreadable package.json read as a partial build');
  /* CONTROL: a package.json naming another program is still refused (it is there, so the build is not partial). */
  build(work, '0.8.22', { pkgName: 'someone-else' });
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.22', '0.8.40', ALLOWED).ok, false);
});

test('a package.json that cannot be looked at (not "gone", only unreadable) is never read as a partly removed build', { skip: (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) && 'POSIX modes, not as root' }, () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  fs.chmodSync(path.join(dir, 'app'), 0o000);
  try {
    let code = null;
    try { fs.lstatSync(path.join(dir, 'app', 'package.json')); } catch (e) { code = e.code; }
    assert.equal(code, 'EACCES', 'CONTROL: the fixture did not make the file unreadable');
    const r = ob.oldBuildOf(work, 'previous-0.8.30', '0.8.40', ALLOWED);
    assert.equal(r.ok, false, 'an unreadable package.json was taken as gone');
    assert.equal(r.because, 'its app could not be read');
  } finally { fs.chmodSync(path.join(dir, 'app'), 0o755); }
});

test('review: only a build with its app FOLDER still there counts as partly removed; the wider shapes are left, on purpose', () => {
  const { work } = root('0.8.40');
  const mk = (v) => { const d = path.join(work, 'previous-' + v); fs.mkdirSync(d, { recursive: true }); return d; };
  mk('0.8.10');                                                                    // empty
  fs.writeFileSync(path.join(mk('0.8.11'), win32apply.ANCHORED_NODE_COPY_NAME), 'x');   // only the node.exe copy
  fs.mkdirSync(path.join(mk('0.8.12'), 'runtime'));                                 // no app at all
  fs.writeFileSync(path.join(mk('0.8.13'), 'app'), 'a file named app');             // app is a file
  const withApp = mk('0.8.14'); fs.mkdirSync(path.join(withApp, 'app'));           // CONTROL: Homer's shape
  for (const v of ['0.8.10', '0.8.11', '0.8.12', '0.8.13']) {
    const r = ob.oldBuildOf(work, 'previous-' + v, '0.8.40', ALLOWED);
    assert.equal(r.ok, false, 'previous-' + v + ' was taken as a partly removed build: ' + JSON.stringify(r));
  }
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.14', '0.8.40', ALLOWED).partial, true, 'CONTROL: an app folder with no package.json was not partial');
  const out = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(out.removed, ['previous-0.8.14']);
});

test('kosmos#11076: sameVersion proves a copy of exactly the build in use, and nothing older or newer', () => {
  const { work } = root('0.8.40');
  build(work, '0.8.40');
  build(work, '0.8.30');
  build(work, '0.8.41');
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.40', '0.8.40', ALLOWED, { sameVersion: true }).ok, true, 'a copy of the build in use');
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.40', '0.8.40', ALLOWED).ok, false, 'CONTROL: without sameVersion it is not an old build');
  for (const v of ['0.8.30', '0.8.41']) {
    const r = ob.oldBuildOf(work, 'previous-' + v, '0.8.40', ALLOWED, { sameVersion: true });
    assert.deepEqual(r, { ok: false, because: 'it is not a copy of the build in use' }, v);
  }
  assert.equal(ob.oldBuildOf(work, 'previous-0.8.30', '0.8.40', ALLOWED).ok, true, 'CONTROL: the older one is still an old build');
});
