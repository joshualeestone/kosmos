'use strict';
/**
 * kosmos#8439: Kosmos's data folders are made the person's own on Windows, so every secret in them inherits that.
 *
 *   node --test engine/win32rootacl-8439.test.js
 *
 * The rule (decide), the icacls arguments, dataRoots, and ensurePrivateRoot's outcomes run on every platform with
 * stand-ins for the reads, icacls and the file system. On Windows real folders are made with loose lists (BUILTIN\Users
 * inherited, the shape of a data folder moved under C:\tmp, measured on #8439; an explicit entry on the folder; a child
 * with its own entry), secrets are written into them, and ensurePrivateRoot is run for real. Each control shows the
 * secret was readable by others before.
 */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const rootacl = require('./win32rootacl');
const recordacl = require('./win32recordacl');

const USER = 'S-1-5-21-1-2-3-1001';
const OTHER = 'S-1-5-21-9-9-9-1002';
const one = (rules, extra = {}) => ({ user: USER, dirs: [{ dir: 'D:\\data\\Kosmos', owner: USER, driveType: 'Fixed', rules, ...extra }] });
const allow = (sid) => ({ sid, name: null, allow: true });
const verdict = (a) => rootacl.decide(a).verdict;
const NOLINK = () => ({ isSymbolicLink: () => false });
const userIn = (a) => rootacl.decide(a).userIn;

test('#8439: decide reads a folder as private only when nobody else is let in and one of the three owns it', () => {
  assert.equal(verdict(one([allow(USER), allow('S-1-5-18'), allow('S-1-5-32-544')])), 'private', 'the profile default');
  assert.equal(verdict(one([allow(USER), allow('S-1-3-0')])), 'private', 'CREATOR OWNER is whoever creates inside: the person');
  assert.equal(verdict(one([allow(USER), allow('S-1-5-18')], { owner: 'S-1-5-32-544' })), 'private', 'owned by Administrators');
  assert.deepEqual(rootacl.decide(one([allow(USER), allow('S-1-5-32-545'), allow('S-1-5-11'), allow('S-1-5-32-545')])),
    { verdict: 'protect', loose: ['S-1-5-32-545', 'S-1-5-11'], foreignOwner: false, userIn: true, empty: false }, 'each loose account once');
  assert.deepEqual(rootacl.decide(one([allow(USER)], { owner: OTHER })), { verdict: 'protect', loose: [], foreignOwner: true, userIn: true, empty: false },
    'review 1: another account owns it, so it can grant itself back in');
  assert.equal(verdict(one([allow(USER), { sid: 'S-1-1-0', name: 'Everyone', allow: false }])), 'private', 'a deny entry lets nobody in');
  assert.equal(verdict(one([allow(USER), allow(OTHER)], { owner: OTHER })), 'shared',
    'review 3: owned by another person\'s account that is also let in: never taken, it could lock them out of their own data');
  assert.equal(verdict(one([allow(USER)], { owner: 'S-1-5-32-545' })), 'protect', 'a group owner is taken back as before');
  assert.equal(verdict(one([], { format: 'exFAT' })), 'fat');
  // Review 4: whether the person is let in at all (a folder only SYSTEM and Administrators may enter reads as private).
  assert.equal(verdict(one([allow('S-1-5-18'), allow('S-1-5-32-544')])), 'private');
  assert.equal(userIn(one([allow('S-1-5-18'), allow('S-1-5-32-544')])), false);
  assert.equal(userIn(one([{ sid: USER, name: 'me', allow: false }, allow('S-1-5-18')])), false, 'a deny entry for the person is not letting them in');
  assert.equal(userIn(one([allow(USER), allow('S-1-5-18')])), true, 'control');
  assert.equal(userIn(one([allow(USER), { sid: USER, name: 'me', allow: false }, allow('S-1-5-18')])), false, 'review 6: an allow beside a Deny for the person is not letting them in');
  assert.equal(verdict(one([allow('S-1-1-0')], { driveType: 'Network' })), 'network', 'review 1: a mapped network drive is never changed');
  assert.equal(verdict(one([allow('S-1-1-0')], { dir: '\\\\nas\\kosmos\\Kosmos', driveType: null })), 'network', 'a share by its path');
  assert.equal(verdict({ user: USER, dirs: { dir: 'D:\\x', owner: USER, rules: allow('S-1-5-32-545') } }), 'protect', 'ConvertTo-Json\'s one-item shapes');
  for (const bad of [null, {}, { user: '', dirs: [] }, { user: USER }, { user: USER, dirs: [] }, { user: USER, dirs: [{ dir: 'x', owner: USER }] },
    { user: USER, dirs: [{ dir: 'x', owner: USER, rules: [{ allow: true }] }] }, { user: USER, dirs: [{ dir: 'x', rules: [] }] },
    { user: USER, dirs: [one([]).dirs[0], one([]).dirs[0]] }]) {
    assert.equal(verdict(bad), 'unreadable', JSON.stringify(bad));
  }
});

test('#8439: icacls makes the folder private by SID, GRANT FIRST (review 7), then removes every other account\'s own entry', () => {
  const [grant, strip] = rootacl.icaclsSteps('D:\\data\\Kosmos', USER);
  assert.deepEqual(grant, ['D:\\data\\Kosmos', '/grant:r', `*${USER}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '/Q']);
  assert.ok(!grant.includes('/inheritance:r'), 'review 7: inheritance is turned off only after the person is granted');
  assert.deepEqual(strip, ['D:\\data\\Kosmos', '/inheritance:r', '/Q']);
  assert.deepEqual(rootacl.icaclsSteps('D:\\k', USER, ['S-1-5-11', OTHER])[1].slice(-4), ['/remove:g', '*S-1-5-11', `*${OTHER}`, '/Q']);
});

test('#8439: dataRoots names each Kosmos data folder once, leaving one inside another to the outer one', () => {
  assert.deepEqual(rootacl.dataRoots({ base: 'D:\\d\\Kosmos', storeRoot: 'D:\\d\\Kosmos', legacyRoot: 'D:\\d\\AgentWorkforce' }), ['D:\\d\\Kosmos', 'D:\\d\\AgentWorkforce']);
  assert.deepEqual(rootacl.dataRoots({ base: 'D:\\d\\Kosmos', storeRoot: 'D:\\d\\Kosmos\\worlds\\w1\\Kosmos', legacyRoot: null }), ['D:\\d\\Kosmos'],
    'review 1: a named world is inside the base, so the base covers it');
  assert.deepEqual(rootacl.dataRoots({ base: null, storeRoot: 'D:\\d\\Kosmos', legacyRoot: undefined }), ['D:\\d\\Kosmos']);
  assert.deepEqual(rootacl.dataRoots({ base: 'd:\\D\\kosmos\\', storeRoot: 'D:\\d\\Kosmos' }), ['d:\\D\\kosmos\\'], 'spellings of one folder');
});

/* A stand-in file system: a folder that exists, a marker, and a probe whose write can be made to fail. */
function fakeFs({ probeFails = false, marker = null, exists = true } = {}) {
  const files = new Map();
  if (marker) files.set(rootacl.MARKER, marker);
  const leaf = (p) => path.basename(p);
  return {
    files,
    statSync: () => { if (!exists) throw new Error('ENOENT'); return { isDirectory: () => true }; },
    writeFileSync: (p, data) => { if (probeFails && leaf(p).endsWith('.probe')) throw new Error('EACCES'); files.set(leaf(p), String(data)); },
    readFileSync: (p) => { if (!files.has(leaf(p))) throw new Error('ENOENT'); return files.get(leaf(p)); },
    unlinkSync: (p) => { files.delete(leaf(p)); },
  };
}

test('#8439: ensurePrivateRoot changes nothing on a private folder, protects a loose one, and undoes a change that shut the board out', async () => {
  const seq = (...answers) => { let i = 0; return async () => { const a = answers[Math.min(i++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }; };
  const priv = one([allow(USER), allow('S-1-5-18')]);
  const loose = one([allow(USER), allow('S-1-5-32-545')]);
  const run = async (o) => { const calls = []; const r = await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', icacls: async (a) => { calls.push(a); }, resetContents: async () => ({ bad: 0, failed: [] }), lstat: NOLINK, ...o }); return { r, calls }; };

  assert.deepEqual((await rootacl.ensurePrivateRoot('D:\\x', { platform: 'darwin' })).outcome, 'skipped');
  // The off switch (Splinter's merge condition): nothing read, nothing changed, for each spelling; anything else is on.
  for (const v of ['0', 'off', 'OFF', 'false', 'no', ' 0 ']) {
    const calls = []; let reads = 0;
    const y = await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', env: { [rootacl.OFF_VAR]: v }, fs: fakeFs(),
      read: async () => { reads++; return loose; }, icacls: async (a) => { calls.push(a); }, resetContents: async () => ({ bad: 0, failed: [] }), lstat: NOLINK });
    assert.deepEqual([y.outcome, reads, calls.length], ['off', 0, 0], JSON.stringify(v));
  }
  assert.equal(rootacl.OFF_VAR, 'KOSMOS_PRIVATE_DATA_FOLDER');
  for (const v of [undefined, '', '1', 'on', 'yes']) {
    const y = await run({ fs: fakeFs(), env: { [rootacl.OFF_VAR]: v }, read: seq(loose, priv) });
    assert.equal(y.r.outcome, 'protected', 'control: ' + JSON.stringify(v) + ' leaves it on');
  }
  assert.deepEqual((await run({ fs: fakeFs({ exists: false }), read: seq(loose) })).r.outcome, 'skipped', 'no folder yet');

  let x = await run({ fs: fakeFs(), read: seq(priv) });
  assert.deepEqual(x.r, { outcome: 'private', detail: null });
  assert.equal(x.calls.length, 0, 'a private folder is never rewritten (the profile default, every start)');

  const ffs = fakeFs();
  x = await run({ fs: ffs, read: seq(loose, priv) });
  assert.equal(x.r.outcome, 'protected');
  assert.match(x.r.detail, /may already have been read/, 'review 1: says the secrets were exposed until now');
  // Review 3: icacls changes only the folder itself; everything inside is the walk's (resetContents), never icacls /T.
  assert.deepEqual(x.calls, rootacl.icaclsSteps('D:\\data\\Kosmos', USER, ['S-1-5-32-545']), 'the folder only, by icacls: grant, then strip');
  assert.ok(!x.calls.some((c) => c.includes('/T')), 'icacls /T follows junctions out of the folder');
  assert.equal(ffs.files.get(rootacl.MARKER), 'done\n');
  assert.ok(![...ffs.files.keys()].some((f) => f.endsWith('.probe')), 'the probe is cleaned up');

  x = await run({ fs: fakeFs(), read: seq(one([allow(USER)], { owner: OTHER }), priv) });
  assert.deepEqual(x.calls[0], ['D:\\data\\Kosmos', '/setowner', `*${USER}`, '/Q'], 'review 1: a foreign owner is replaced first');

  x = await run({ fs: fakeFs({ probeFails: true }), read: seq(loose, priv) });
  assert.equal(x.r.outcome, 'failed');
  assert.match(x.r.detail, /could not write in it, so its inherited permissions were turned back on \(the other changes stay/);
  assert.deepEqual(x.calls[x.calls.length - 1], ['D:\\data\\Kosmos', '/inheritance:e', '/Q'], 'review 1: a change that shut the board out is undone');
  assert.ok(!x.calls.some((c) => c.includes('/reset')), 'nothing inside is touched after that');

  // A reset that did not finish: the folder reads private, but the marker says 'started', so the next start finishes it.
  x = await run({ fs: fakeFs({ marker: 'started\n' }), read: seq(priv, priv) });
  assert.deepEqual(x.calls, [], 'review 1: only the contents (the walk), the folder is private already');
  assert.equal(x.r.outcome, 'protected');
  x = await run({ fs: fakeFs({ marker: 'done\n' }), read: seq(priv) });
  assert.equal(x.calls.length, 0, 'a finished one is left alone');

  const halfway = await run({ fs: fakeFs(), read: seq(loose, priv), resetContents: async () => { throw new Error('killed'); } });
  assert.ok(halfway.r.detail.includes('not what is inside yet (killed); the next start tries again'), halfway.r.detail);

  const stillLoose = await run({ fs: fakeFs(), read: seq(loose, priv), resetContents: async () => ({ bad: 2, failed: [] }) });
  assert.equal(stillLoose.r.outcome, 'failed', 'review 2: icacls /C exits 0 past files it could not change, so the contents decide');
  assert.ok(stillLoose.r.detail.includes('2 file(s) or folder(s) inside are still reachable'), stillLoose.r.detail);
  for (const [answer, out] of [[one([], { driveType: 'Network' }), 'network'], [one([], { format: 'FAT32' }), 'fat'], [{ user: USER }, 'failed']]) {
    x = await run({ fs: fakeFs(), read: seq(answer) });
    assert.equal(x.r.outcome, out);
    assert.equal(x.calls.length, 0, out + ': nothing is changed');
  }
  assert.deepEqual((await run({ fs: fakeFs(), read: seq(new Error('boom')) })).r, { outcome: 'failed', detail: 'could not read its access list (boom)' });
  assert.deepEqual((await run({ fs: fakeFs(), read: seq(loose), icacls: async () => { throw new Error('Access is denied.'); } })).r,
    { outcome: 'failed', detail: 'could not make it private (Access is denied.); nothing was taken away, and the next start tries again' });
  assert.equal((await run({ fs: fakeFs(), read: seq(loose, loose) })).r.outcome, 'failed', 'read again after, and still loose');
});

test('#8439 review 4: a failure never locks the person out, never leaves the contents half changed silently, and never goes through a link', async () => {
  const seq = (...answers) => { let i = 0; return async () => { const a = answers[Math.min(i++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }; };
  const priv = one([allow(USER), allow('S-1-5-18')]);
  const adminsOnly = one([allow('S-1-5-18'), allow('S-1-5-32-544')]);
  const loose = one([allow(USER), allow('S-1-5-32-545')]);
  let walked;
  const run = async (o) => {
    const calls = []; walked = 0;
    const r = await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', icacls: async (a) => { calls.push(a); },
      resetContents: async () => { walked++; return { bad: 0, failed: [] }; }, lstat: NOLINK, ...o });
    return { r, calls };
  };

  // Review 7: grant first, strip second, and no undo after either fails (nothing was taken from the person, and an undo
  // spreading through a large tree could itself be cut short). Nothing inside is touched after a failed change.
  for (const failAt of [1, 2]) {
    const calls = []; let n = 0;
    const x = await run({ fs: fakeFs(), read: seq(loose), icacls: async (a) => { calls.push(a); if (++n === failAt) throw new Error('stopped'); } });
    assert.equal(x.r.outcome, 'failed');
    assert.match(x.r.detail, failAt === 1 ? /nothing was taken away, and the next start tries again/ : /you keep your own access, and the next start tries again/);
    assert.equal(walked, 0, 'the contents are never reset after a failed change');
    assert.ok(!calls.some((c) => c.includes('/inheritance:e')), 'no undo is needed, so none is run');
    assert.ok(!calls[0].includes('/inheritance:r'), 'the first call already took inheritance away');
  }
  let x;

  // A folder that lets nobody but SYSTEM and Administrators in reads as private; with a 'started' marker it is never walked.
  x = await run({ fs: fakeFs({ marker: 'started\n' }), read: seq(adminsOnly) });
  assert.equal(x.r.outcome, 'failed');
  assert.match(x.r.detail, /does not give you your own access .*so Kosmos changes nothing there/);
  assert.equal(walked, 0);
  // Review 5: without a marker it is said, never silently 'private', when the board cannot use it. Review 7: the undo
  // command only for a folder that lets nobody in; a board let in another way (elevated) has nothing to do there.
  x = await run({ fs: fakeFs({ probeFails: true }), read: seq(adminsOnly) });
  assert.deepEqual([x.r.outcome, x.calls.length, walked], ['failed', 0, 0]);
  assert.doesNotMatch(x.r.detail, /inheritance:e/, 'the undo command is offered for a folder that is not empty');
  x = await run({ fs: fakeFs({ probeFails: true }), read: seq(one([])) });
  assert.equal(x.r.outcome, 'failed');
  assert.match(x.r.detail, /lets nobody in, so the board cannot use what is in it.*icacls "D:\\data\\Kosmos" \/inheritance:e/);
  x = await run({ fs: fakeFs(), read: seq(adminsOnly) });
  assert.deepEqual([x.r.outcome, x.calls.length, walked], ['private', 0, 0], 'a board let in through Administrators has nothing to do');
  // After a change the re-read still guards the walk: a folder that lost the person is not walked.
  let changed = 0;
  x = await run({ fs: fakeFs(), read: async () => (changed ? adminsOnly : loose), icacls: async () => { changed++; } });
  assert.deepEqual([x.r.outcome, walked], ['failed', 0]);
  x = await run({ fs: fakeFs({ marker: 'started\n' }), read: seq(priv) });
  assert.equal(walked, 1, 'control: a resumed folder that lets the person in is walked');
  x = await run({ fs: fakeFs({ marker: 'started\n', probeFails: true }), read: seq(priv) });
  assert.equal(walked, 0, 'a resumed folder the board cannot write in is not walked');
  assert.match(x.r.detail, /cannot write in it, so nothing inside was changed/);
  // After a change, the folder is read again before the contents: still loose, or the person not let in, stops there.
  for (const after of [loose, adminsOnly]) {
    x = await run({ fs: fakeFs(), read: seq(loose, after) });
    assert.equal(x.r.outcome, 'failed', JSON.stringify(after));
    assert.equal(walked, 0, 'nothing inside is changed: ' + x.r.detail);
  }


  // Review 5: a path the walk could not handle fails the start even when nothing was counted bad, and links are named.
  x = await run({ fs: fakeFs(), read: seq(loose, priv), resetContents: async () => ({ bad: 0, failed: ['D:\\data\\Kosmos\\locked'] }) });
  assert.equal(x.r.outcome, 'failed');
  assert.match(x.r.detail, /for example D:\\data\\Kosmos\\locked\); the next start tries again/);
  const linkFs = fakeFs();
  x = await run({ fs: linkFs, read: seq(loose, priv), resetContents: async () => ({ bad: 0, failed: [], links: 2, linkNames: ['D:\\data\\Kosmos\\worlds\\w1'] }) });
  assert.equal(x.r.outcome, 'protected');
  assert.match(x.r.detail, /2 link\(s\) inside were left as they are \(for example D:\\data\\Kosmos\\worlds\\w1\)/);

  // Review 6: a probe whose read-back fails is still removed.
  const leaky = fakeFs();
  const readBack = leaky.readFileSync;
  leaky.readFileSync = (q) => { if (String(q).endsWith('.probe')) throw new Error('EACCES'); return readBack(q); };
  x = await run({ fs: leaky, read: seq(loose, priv) });
  assert.equal(x.r.outcome, 'failed');
  assert.ok(![...leaky.files.keys()].some((f) => f.endsWith('.probe')), 'the probe was left behind');

  // The marker comes first: when it cannot be written, nothing is changed at all.
  const noWrite = { ...fakeFs(), writeFileSync: () => { throw new Error('EACCES'); } };
  x = await run({ fs: noWrite, read: seq(loose) });
  assert.deepEqual([x.r.outcome, x.calls.length, walked], ['failed', 0, 0]);
  assert.match(x.r.detail, /could not write in it, so nothing was changed/);

  // Review 8: only a folder Kosmos names as its own is changed, never a drive root or a person's own folder.
  for (const notOurs of ['D:\\', 'C:\\Users\\me\\Documents', 'C:\\tmp']) {
    const calls = [];
    const y = await rootacl.ensurePrivateRoot(notOurs, { platform: 'win32', fs: fakeFs(), read: seq(loose), icacls: async (a) => { calls.push(a); }, resetContents: async () => { walked++; return { bad: 0, failed: [] }; }, lstat: NOLINK });
    assert.deepEqual([y.outcome, calls.length], ['failed', 0], notOurs);
    assert.match(y.detail, /is not a Kosmos data folder/);
  }
  // Control: the names match the store's, read from its source (this file never loads the store, so it never resolves a
  // real data folder).
  const storeSrc = fs.readFileSync(path.join(__dirname, 'store.js'), 'utf8');
  assert.match(storeSrc, /^const APP = 'Kosmos';$/m);
  assert.match(storeSrc, /^const LEGACY_APP = 'AgentWorkforce';$/m);
  x = await run({ fs: fakeFs(), read: seq(loose, priv) });
  assert.equal(x.r.outcome, 'protected', 'control: a folder named Kosmos is protected');
  const legacy = await rootacl.ensurePrivateRoot('D:\\data\\AgentWorkforce', { platform: 'win32', fs: fakeFs(), read: seq(loose, priv), icacls: async () => {}, resetContents: async () => ({ bad: 0, failed: [] }), lstat: NOLINK });
  assert.equal(legacy.outcome, 'protected', 'the old leaf is Kosmos\'s too');

  // A data folder that is, or sits under, a link is never changed, and a private one is not even looked at for links.
  const linkAt = (at) => ({ lstat: (q) => ({ isSymbolicLink: () => q.toLowerCase() === at.toLowerCase() }) });
  for (const at of ['D:\\data\\Kosmos', 'D:\\data', 'D:\\']) {
    const asked = [];
    x = await run({ fs: fakeFs(), read: seq(loose), lstat: (q) => { asked.push(q); return linkAt(at).lstat(q); } });
    assert.deepEqual([x.r.outcome, x.calls.length, walked], ['failed', 0, 0], 'a link at ' + at);
    assert.ok(x.r.detail.includes('leads through a link at ' + at), x.r.detail);
  }
  // CI-measured (12-01): an 8.3 short spelling is the same folder, not a link; every folder on the path is asked.
  const asked = [];
  x = await run({ fs: fakeFs(), read: seq(loose, priv), lstat: (q) => { asked.push(q); return { isSymbolicLink: () => false }; } });
  assert.equal(x.r.outcome, 'protected', 'control: no link anywhere on the path');
  assert.deepEqual(asked, ['D:\\data\\Kosmos', 'D:\\data', 'D:\\'], 'every folder on the path, up to the drive');
  x = await run({ fs: fakeFs(), read: seq(loose), lstat: () => { throw new Error('ENOENT'); } });
  assert.deepEqual([x.r.outcome, x.calls.length], ['failed', 0], 'a folder whose link state cannot be read is left as it is');
  x = await run({ fs: fakeFs(), read: seq(priv), lstat: () => { throw new Error('never asked'); } });
  assert.equal(x.r.outcome, 'private');
});

test('#8439: a real board makes its data folders private beside the Mac\'s owner-only step, off the boot path, only when auth is enforced', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = server.indexOf('rootacl.protectDataRoots({ enforced: realBoard, base, storeRoot: store.ROOT, legacyRoot, isTest, realParent });');
  assert.ok(at > 0, 'server.js no longer makes the data folders private, or not with its enforced state and every folder');
  assert.equal(server.split('rootacl.protectDataRoots(').length - 1, 1, 'called once');
  const posix = server.lastIndexOf('const mode = store.secureRoot();', at);
  assert.ok(posix > 0 && at - posix < 4000, 'not beside #1760\'s owner-only step');
  const block = server.slice(posix, at);
  // Inside #1760's real-board block (relay#928: `realBoard`, no longer the token check): the nearest opening `if (` before the owner-only step is that one.
  const guard = server.lastIndexOf('if (realBoard) {', posix);
  assert.ok(guard > 0 && posix - guard < 200, 'not inside the enforced-only block');
  assert.match(block, /if \(process\.platform === 'win32'\) \{\s*setImmediate\(\(\) => \{\s*try \{/, 'not Windows-only, off the boot path, and caught');
  assert.match(block, /const isTest = store\.isTestProcess\(process\.env\);/, 'a test process could change the real folder');
  assert.doesNotMatch(server.slice(at - 30, at), /await/, 'the board must not wait for it');
});

test('#8439 Splinter (b): the hook calls the folder step once per Kosmos folder, only when enforced, never when off, and never fails the start', async () => {
  const lines = [];
  const write = (l) => lines.push(l);
  const roots = { base: 'D:\\d\\Kosmos', storeRoot: 'D:\\d\\Kosmos\\worlds\\w1\\Kosmos', legacyRoot: 'D:\\d\\AgentWorkforce' };
  const seen = [];
  const ensure = async (root) => { seen.push(root); return { outcome: 'private', detail: null }; };

  let r = await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, ...roots, ensure, write });
  assert.deepEqual(seen, ['D:\\d\\Kosmos', 'D:\\d\\AgentWorkforce'], 'each Kosmos folder once, a world inside the base left to it');
  assert.deepEqual(lines, [], 'a private folder says nothing');

  for (const [why, o] of [['not enforced (a fully sandboxed board)', { enforced: false, platform: 'win32', env: {} }],
    ['not Windows', { enforced: true, platform: 'darwin', env: {} }],
    ['the switch is off', { enforced: true, platform: 'win32', env: { [rootacl.OFF_VAR]: '0' } }]]) {
    seen.length = 0; lines.length = 0;
    r = await rootacl.protectDataRoots({ ...o, ...roots, ensure, write });
    assert.deepEqual([seen.length, r.length], [0, 0], why + ': the folder step was called');
  }
  assert.deepEqual(lines, [`Kosmos: the data folders' permissions are not checked or changed: turned off by ${rootacl.OFF_VAR}\n`], 'the switch is said once');

  // A test process: never a folder under the real Roaming folder, and none when that folder is unknown.
  seen.length = 0;
  await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, ...roots, isTest: true, realParent: 'd:\\d\\', ensure, write });
  assert.deepEqual(seen, []);
  await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, ...roots, isTest: true, realParent: null, ensure, write });
  assert.deepEqual(seen, []);
  await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, ...roots, isTest: true, realParent: 'c:\\users\\me\\appdata\\roaming\\', ensure, write });
  assert.equal(seen.length, 2, 'control: a test folder elsewhere is handled');

  // A failure in it never rejects (the board has started already; this is one log line).
  lines.length = 0;
  r = await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, ...roots, ensure: async () => { throw new Error('boom'); }, write });
  assert.deepEqual(r, []);
  assert.deepEqual(lines, ['Kosmos: could not check whether the data folder is private: boom\n']);

  // The FIRST change says where it wrote and how to undo it, in one line; a resumed finish does not repeat the undo.
  lines.length = 0;
  await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, base: 'D:\\d\\Kosmos', storeRoot: 'D:\\d\\Kosmos', write,
    ensure: async () => ({ outcome: 'protected', first: true, detail: 'it was reachable by other accounts' }) });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].split('\n').length, 2, 'one line');
  assert.match(lines[0], /^Kosmos: made the data folder D:\\d\\Kosmos private \(it was reachable by other accounts\)\. To undo: setx KOSMOS_PRIVATE_DATA_FOLDER 0, restart Kosmos, then run: icacls "D:\\d\\Kosmos" \/inheritance:e/);
  lines.length = 0;
  await rootacl.protectDataRoots({ enforced: true, platform: 'win32', env: {}, base: 'D:\\d\\Kosmos', storeRoot: 'D:\\d\\Kosmos', write,
    ensure: async () => ({ outcome: 'protected', first: false, detail: 'finished making everything in it private' }) });
  assert.doesNotMatch(lines[0], /To undo/, 'control: only the first change carries the undo');
  // ensurePrivateRoot marks its first change, not a resumed one.
  const seq = (...a) => { let i = 0; return async () => a[Math.min(i++, a.length - 1)]; };
  const loose = one([allow(USER), allow('S-1-5-32-545')]);
  const priv = one([allow(USER), allow('S-1-5-18')]);
  const go = (o) => rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', icacls: async () => {}, resetContents: async () => ({ bad: 0, failed: [] }), lstat: NOLINK, ...o });
  assert.equal((await go({ fs: fakeFs(), read: seq(loose, priv) })).first, true);
  assert.equal((await go({ fs: fakeFs({ marker: 'started\n' }), read: seq(priv) })).first, false);
});

const WINDOWS_ONLY = process.platform !== 'win32' && 'Windows only: it reads and sets real access lists with PowerShell and icacls';
const ICACLS = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
/* Review 5 (Homer, on the Windows box): every tool by its full System32 path. A bare name resolves through PATH, where
   Git for Windows puts its own GNU whoami ahead of Windows'. */
const SYS32 = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const WHOAMI = path.win32.join(SYS32, 'whoami.exe');
const CMD = path.win32.join(SYS32, 'cmd.exe');
const icacls = (...args) => { const r = spawnSync(ICACLS, args, { encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, 'icacls ' + args.join(' ') + ': ' + r.stdout + r.stderr); };
const fileVerdict = async (f) => verdict(await recordacl.readAcls([f]));
/* Measured on the GitHub-hosted runner (12-01, run 46748275721 and before): there the runner is the built-in Administrator,
   elevated, and `icacls /inheritance:r` keeps the inherited entries as explicit ones, so the person's own copied (OI)(CI)
   entry swallows a narrower grant made in the same or a later call: the fixture never builds its scenario, and the
   guard is (rightly) satisfied. So the narrow entry is made in steps, the person's own copy removed first, and read back
   exactly as the walk's guard reads it: a fixture that cannot build its scenario fails here, loudly, instead of testing
   something else. */
const PS = path.win32.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
function personRules(dir, sid) {
  const script = "$a = (New-Object System.IO.DirectoryInfo $env:K_DIR).GetAccessControl(); "
    + "foreach ($r in $a.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) { "
    + "if ($r.IdentityReference.Value -eq $env:K_SID) { [Console]::Out.WriteLine([string]$r.AccessControlType + '|' + [string]$r.InheritanceFlags + '|' + [string]$r.PropagationFlags) } }";
  const r = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, env: { ...process.env, K_DIR: dir, K_SID: sid } });
  return String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean);
}
function narrowGrant(dir, sid, grant, expect) {
  icacls(dir, '/inheritance:r');
  // Administrators too: on an elevated admin host its copied entry would let the person read everything anyway, and the
  // arm's "shut out" read could then never fail.
  icacls(dir, '/remove:g', `*${sid}`, '*S-1-5-32-544');
  icacls(dir, '/grant:r', `*${sid}:${grant}F`, '*S-1-5-18:(OI)(CI)F');
  assert.deepEqual(personRules(dir, sid), [expect], 'the fixture did not build its scenario: the person\'s entries on the folder are not exactly ' + expect);
}

test('#8439: a data folder under a loose parent: secrets in it are readable by Users, then the person\'s own', { skip: WINDOWS_ONLY }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    icacls(base, '/grant', '*S-1-5-32-545:(OI)(CI)RX');   // a parent like C:\tmp: Users may read everything made under it
    const root = path.join(base, 'Kosmos');
    fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
    const before = path.join(root, 'board.token');
    fs.writeFileSync(before, 'x'.repeat(48), { mode: 0o600 });
    const own = path.join(root, 'sub', 'own.key');
    fs.writeFileSync(own, 'k');
    icacls(own, '/grant', '*S-1-5-11:(R)');   // review 1: a child with its own entry for another account
    assert.equal(await fileVerdict(before), 'protect', 'control: mode 0o600 means nothing on Windows, so this was readable');
    assert.equal(await fileVerdict(own), 'protect', 'control: the child\'s own entry');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'protected', JSON.stringify(r));
    assert.equal(await fileVerdict(before), 'private', 'the secret already there still lets Users in');
    assert.equal(await fileVerdict(own), 'private', 'the child kept its own entry for another account');
    const after = path.join(root, 'after.key');
    fs.writeFileSync(after, 'y');
    assert.equal(await fileVerdict(after), 'private', 'a secret written after still lets Users in');
    fs.appendFileSync(path.join(root, 'appended.log'), 'z');
    assert.equal(await fileVerdict(path.join(root, 'appended.log')), 'private', 'an appended file still lets Users in');
    assert.deepEqual(await rootacl.ensurePrivateRoot(root), { outcome: 'private', detail: null }, 'a second run has nothing to do');
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('#8439: an explicit entry for another account on the folder itself is removed, not left half-changed', { skip: WINDOWS_ONLY }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    const root = path.join(base, 'Kosmos');
    fs.mkdirSync(root);
    icacls(root, '/grant', '*S-1-5-11:(OI)(CI)RX');   // review 1: reproduced; /grant:r alone left it there
    fs.writeFileSync(path.join(root, 'k'), 'k');
    assert.equal(await fileVerdict(root), 'protect', 'control');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'protected', JSON.stringify(r));
    assert.equal(await fileVerdict(root), 'private');
    assert.equal(await fileVerdict(path.join(root, 'k')), 'private');
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('#8439: a junction inside the data folder is never followed out of it', { skip: WINDOWS_ONLY }, async () => {
  /* Review 3, reproduced by the reviewer: icacls /T (and /L) followed a junction and reset a file outside the data folder.
     The walk never enters a reparse point, so a folder outside, locked down on purpose, keeps its own list. */
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    icacls(base, '/grant', '*S-1-5-32-545:(OI)(CI)RX');
    const root = path.join(base, 'Kosmos');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(path.join(root, 'in'), { recursive: true });
    fs.mkdirSync(outside);
    const theirs = path.join(outside, 'theirs.txt');
    fs.writeFileSync(theirs, 'not Kosmos\'s');
    icacls(theirs, '/grant', '*S-1-5-11:(R)');   // its own entry, made on purpose by someone else
    const link = spawnSync(CMD, ['/c', 'mklink', '/J', path.join(root, 'in', 'link'), outside], { encoding: 'utf8', windowsHide: true });
    assert.equal(link.status, 0, 'could not make the junction: ' + link.stdout + link.stderr);
    assert.equal(fs.readFileSync(path.join(root, 'in', 'link', 'theirs.txt'), 'utf8'), 'not Kosmos\'s', 'control: the junction leads out');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'protected', JSON.stringify(r));
    const outsideAcl = await recordacl.readAcls([theirs]);
    const dirs = [].concat(outsideAcl.dirs);
    assert.ok([].concat(dirs[0].rules).some((x) => x.sid === 'S-1-5-11' && x.allow), 'the file outside lost its own entry: the junction was followed');
    // Review 4: and the folder's own propagation (icacls on the folder, no /T) did not carry the new list through the
    // junction either: the outside folder still inherits Users from its parent, as before.
    assert.equal(await fileVerdict(outside), 'protect', 'the outside folder was made private: the propagation went through the junction');
    assert.ok([].concat([].concat(outsideAcl.dirs)[0].rules).some((x) => x.sid === 'S-1-5-32-545' && x.allow), 'the file outside lost Users: the propagation went through the junction');
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('#8439 review 4: a data folder that does not pass the person\'s own access down is never walked', { skip: WINDOWS_ONLY }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    const root = path.join(base, 'Kosmos');
    fs.mkdirSync(root);
    const me = spawnSync(WHOAMI, ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(',').pop().replace(/"/g, '');
    assert.match(me, /^S-1-5-/, 'control: could read the person\'s SID');
    // Review 5: the file sits in a subfolder whose access to the person is the subfolder's OWN entry. Made to inherit
    // only, the subfolder would get nothing for the person from the folder above (no (CI)), so they would be shut out:
    // without the walk's guard the read below fails, which is what makes this test able to fail.
    const sub = path.join(root, 'members');
    fs.mkdirSync(sub);
    const child = path.join(sub, 'member.key');
    fs.writeFileSync(child, 'secret');
    icacls(sub, '/inheritance:r', '/grant:r', `*${me}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F');
    // The folder: the person for files directly in it only ((OI)(NP): the board's probe file works), SYSTEM for
    // everything. It reads as private and lets the person in, but does not pass their access down to folders.
    narrowGrant(root, me, '(OI)(NP)', 'Allow|ObjectInherit|NoPropagateInherit');
    fs.writeFileSync(path.join(root, rootacl.MARKER), 'started\n');   // a start that died part way
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'failed', JSON.stringify(r));
    assert.match(r.detail, /does not pass your own access down/);
    assert.equal(fs.readFileSync(child, 'utf8'), 'secret', 'the person was shut out of their own file');
  } finally {
    spawnSync(ICACLS, [base, '/reset', '/T', '/C', '/Q'], { windowsHide: true });
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('#8439 review 4: a data folder that is a junction is reported, and the folder it leads to is not changed', { skip: WINDOWS_ONLY }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    icacls(base, '/grant', '*S-1-5-32-545:(OI)(CI)RX');
    const target = path.join(base, 'real');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'k'), 'k');
    const root = path.join(base, 'Kosmos');
    const link = spawnSync(CMD, ['/c', 'mklink', '/J', root, target], { encoding: 'utf8', windowsHide: true });
    assert.equal(link.status, 0, 'could not make the junction: ' + link.stdout + link.stderr);
    assert.equal(await fileVerdict(target), 'protect', 'control: the folder it leads to is loose');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'failed', JSON.stringify(r));
    assert.match(r.detail, /leads through a link/);
    assert.equal(await fileVerdict(target), 'protect', 'the folder the junction leads to was changed');
    assert.equal(await fileVerdict(path.join(target, 'k')), 'protect');
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('#8439 review 6: an entry for the person that stops one level down ((OI)(CI)(NP)) does not pass access down: nothing inside is walked', { skip: WINDOWS_ONLY }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    const root = path.join(base, 'Kosmos');
    const deep = path.join(root, 'worlds', 'w1');
    fs.mkdirSync(deep, { recursive: true });
    const me = spawnSync(WHOAMI, ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(',').pop().replace(/"/g, '');
    assert.match(me, /^S-1-5-/, 'control: could read the person\'s SID');
    const child = path.join(deep, 'member.key');
    fs.writeFileSync(child, 'secret');
    // Two levels down, the person's access is the folder's own entry. Made to inherit only, it would get nothing from
    // an (NP) entry above, so without the guard the read below fails.
    icacls(deep, '/inheritance:r', '/grant:r', `*${me}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F');
    narrowGrant(root, me, '(OI)(CI)(NP)', 'Allow|ContainerInherit, ObjectInherit|NoPropagateInherit');
    fs.writeFileSync(path.join(root, rootacl.MARKER), 'started\n');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.equal(r.outcome, 'failed', JSON.stringify(r));
    assert.match(r.detail, /does not pass your own access down/);
    assert.equal(fs.readFileSync(child, 'utf8'), 'secret', 'the person was shut out of a file two levels down');
  } finally {
    spawnSync(ICACLS, [base, '/reset', '/T', '/C', '/Q'], { windowsHide: true });
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
