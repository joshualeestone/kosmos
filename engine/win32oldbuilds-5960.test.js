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

test('NEVER half-deleted: a build whose rename is refused (in use) stays whole, its holder is named, and nothing is removed', () => {
  const { work } = root('0.8.40');
  const dir = build(work, '0.8.30');
  const before = fs.readdirSync(path.join(dir, 'runtime'));
  const l = lines();
  let removedAnything = 0;
  const asked = [];
  const r = ob.sweep(work, {
    installed: '0.8.40', allowed: ALLOWED, log: l.log,
    rename: () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); },
    rm: () => { removedAnything += 1; },
    holders: (d) => { asked.push(d); return [{ pid: 4242, name: 'node.exe' }]; },
  });
  assert.equal(removedAnything, 0, 'something was removed from a build in use');
  assert.deepEqual(r.held, [{ name: 'previous-0.8.30', holders: [{ pid: 4242, name: 'node.exe' }] }]);
  assert.deepEqual(asked, [dir]);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'runtime')), before, 'the held build is not whole');
  assert.match(l.join('\n'), /previous-0\.8\.30: left whole, still in use by node\.exe \(pid 4242\) \(EPERM\); tried again at the next start/);
  // With the lookup unable to run, or finding no program, it still says so in words.
  assert.match(ob.describe({ held: true, holders: null, because: 'EPERM' }), /could not see by what/);
  assert.match(ob.describe({ held: true, holders: [], because: 'EBUSY' }), /not a running program/);
});

test('a build renamed aside but not wholly removed is never offered as a rollback, and the next sweep clears it', () => {
  const { r, work } = root('0.8.40');
  build(work, '0.8.30');
  const first = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED, now: () => 1000, rm: () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); } });
  assert.deepEqual(first.left, [{ name: 'previous-0.8.30', because: 'EBUSY' }]);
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
    const named = r.held[0].holders;
    assert.ok(Array.isArray(named) && named.some((h) => h.pid === child.pid), 'the holder was not named: ' + JSON.stringify(named));
  } finally { try { child.kill(); } catch { /* gone */ } }
  await new Promise((res) => child.on('exit', res));
  await new Promise((res) => setTimeout(res, 500));
  const again = ob.sweep(work, { installed: '0.8.40', allowed: ALLOWED });
  assert.deepEqual(again.removed, ['previous-0.8.30'], 'once nothing held it, the build was not removed');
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
