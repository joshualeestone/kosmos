'use strict';
/**
 * kosmos#8439: Kosmos's data folder is made the person's own on Windows, so every secret in it inherits that.
 *
 *   node --test engine/win32rootacl-8439.test.js
 *
 * The rule (decide), the icacls arguments, and ensurePrivateRoot's outcomes run on every platform with stand-ins for
 * the reads and icacls. On Windows a real folder is made with a loose inherited list (BUILTIN\Users: read, the shape of
 * a data folder moved under C:\tmp, measured on #8439), a secret is written into it, and ensurePrivateRoot is run for
 * real: the secret already there and one written after are then the person's own, and the control shows the same
 * secret was readable by Users before.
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
const one = (rules, extra = {}) => ({ user: USER, dirs: [{ dir: 'D:\\data\\Kosmos', owner: USER, rules, ...extra }] });
const allow = (sid) => ({ sid, name: null, allow: true });

test('#8439: decide reads a folder as private only when nobody but the person, SYSTEM and Administrators is let in', () => {
  assert.equal(rootacl.decide(one([allow(USER), allow('S-1-5-18'), allow('S-1-5-32-544')])), 'private', 'the profile default');
  assert.equal(rootacl.decide(one([allow(USER), allow('S-1-3-0')])), 'private', 'CREATOR OWNER is whoever creates inside: the person');
  assert.equal(rootacl.decide(one([allow(USER), allow('S-1-5-32-545')])), 'protect', 'BUILTIN\\Users let in');
  assert.equal(rootacl.decide(one([allow(USER), allow('S-1-5-11')])), 'protect', 'Authenticated Users let in');
  assert.equal(rootacl.decide(one([allow(USER), allow('S-1-5-21-9-9-9-1002')])), 'protect', 'another account');
  assert.equal(rootacl.decide(one([allow(USER), { sid: 'S-1-1-0', name: 'Everyone', allow: false }])), 'private', 'a deny entry lets nobody in');
  assert.equal(rootacl.decide(one([], { format: 'exFAT' })), 'fat');
  assert.equal(rootacl.decide({ user: USER, dirs: { dir: 'D:\\x', owner: USER, rules: allow('S-1-5-32-545') } }), 'protect', 'ConvertTo-Json\'s one-item shapes');
  for (const bad of [null, {}, { user: '' , dirs: [] }, { user: USER }, { user: USER, dirs: [] }, { user: USER, dirs: [{ dir: 'x' }] },
    { user: USER, dirs: [{ dir: 'x', rules: [{ allow: true }] }] }, { user: USER, dirs: [one([]).dirs[0], one([]).dirs[0]] }]) {
    assert.equal(rootacl.decide(bad), 'unreadable', JSON.stringify(bad));
  }
});

test('#8439: icacls breaks inheritance and grants exactly the three, for the folder and everything inside, by SID', () => {
  assert.deepEqual(rootacl.icaclsArgs('D:\\data\\Kosmos', USER), ['D:\\data\\Kosmos', '/inheritance:r', '/grant:r',
    `*${USER}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '/Q']);
});

test('#8439: ensurePrivateRoot changes nothing on a private folder, protects a loose one, and says why when it cannot', async () => {
  const calls = [];
  const icacls = async (args) => { calls.push(args); };
  const seq = (...answers) => { let i = 0; return async () => { const a = answers[Math.min(i++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }; };
  const priv = one([allow(USER), allow('S-1-5-18')]);
  const loose = one([allow(USER), allow('S-1-5-32-545')]);
  assert.deepEqual(await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'darwin', read: seq(loose), icacls }), { outcome: 'skipped', detail: 'not Windows' });
  assert.deepEqual(await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', read: seq(priv), icacls }), { outcome: 'private', detail: null });
  assert.equal(calls.length, 0, 'a private folder is never rewritten (the profile default, every start)');
  assert.deepEqual(await rootacl.ensurePrivateRoot('D:\\data\\Kosmos', { platform: 'win32', read: seq(loose, priv), icacls }), { outcome: 'protected', detail: null });
  assert.deepEqual(calls, [rootacl.icaclsArgs('D:\\data\\Kosmos', USER)]);
  const still = await rootacl.ensurePrivateRoot('D:\\x', { platform: 'win32', read: seq(loose, loose), icacls });
  assert.equal(still.outcome, 'failed', 'read again after, and it is still loose');
  assert.match(still.detail, /still reachable by others/);
  const fat = await rootacl.ensurePrivateRoot('E:\\x', { platform: 'win32', read: seq(one([], { format: 'FAT32' })), icacls });
  assert.equal(fat.outcome, 'fat');
  assert.match(fat.detail, /keeps no permissions/);
  const noRead = await rootacl.ensurePrivateRoot('D:\\x', { platform: 'win32', read: seq(new Error('boom')), icacls });
  assert.deepEqual(noRead, { outcome: 'failed', detail: 'could not read its access list (boom)' });
  const noIcacls = await rootacl.ensurePrivateRoot('D:\\x', { platform: 'win32', read: seq(loose), icacls: async () => { throw new Error('Access is denied.'); } });
  assert.deepEqual(noIcacls, { outcome: 'failed', detail: 'could not make it private (Access is denied.)' });
  const unread = await rootacl.ensurePrivateRoot('D:\\x', { platform: 'win32', read: seq({ user: USER }), icacls });
  assert.equal(unread.outcome, 'failed');
});

test('#8439: the board makes its data folder private after it starts listening, on Windows only, and never waits on it', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = server.indexOf("require('./engine/win32rootacl').ensurePrivateRoot(store.ROOT)");
  assert.ok(at > 0, 'server.js no longer makes the data folder private');
  const listening = server.lastIndexOf('const onListening = () => {', at);
  assert.ok(listening > 0 && at - listening < 4000, 'it is not run when the board starts listening');
  const around = server.slice(listening, at);
  assert.match(around, /if \(process\.platform === 'win32'\) \{\s*setImmediate\(\(\) => \{\s*$/, 'not off the boot path, or not Windows-only');
});

const WINDOWS_ONLY = process.platform !== 'win32' && 'Windows only: it reads and sets real access lists with PowerShell and icacls';

test('#8439: a data folder under a loose parent: a secret in it is readable by Users, then the person\'s own', { skip: WINDOWS_ONLY }, async () => {
  const icacls = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-rootacl-'));
  try {
    // A parent like C:\tmp: BUILTIN\Users may read everything made under it (inherited).
    const loose = spawnSync(icacls, [base, '/grant', '*S-1-5-32-545:(OI)(CI)RX'], { encoding: 'utf8', windowsHide: true });
    assert.equal(loose.status, 0, 'could not loosen the test parent: ' + loose.stdout + loose.stderr);
    const root = path.join(base, 'Kosmos');
    fs.mkdirSync(root);
    const before = path.join(root, 'board.token');
    fs.writeFileSync(before, 'x'.repeat(48), { mode: 0o600 });
    const fileDecision = async (f) => rootacl.decide(await recordacl.readAcls([f]));
    // Control: mode 0o600 means nothing on Windows; the file is readable by Users.
    assert.equal(await fileDecision(before), 'protect', 'control: the secret was not readable by others before, so this proves nothing');
    const r = await rootacl.ensurePrivateRoot(root);
    assert.deepEqual(r, { outcome: 'protected', detail: null });
    assert.equal(await fileDecision(before), 'private', 'the secret already there still lets Users in');
    const after = path.join(root, 'after.key');
    fs.writeFileSync(after, 'y');
    assert.equal(await fileDecision(after), 'private', 'a secret written after still lets Users in');
    fs.appendFileSync(path.join(root, 'appended.log'), 'z');
    assert.equal(await fileDecision(path.join(root, 'appended.log')), 'private', 'an appended file still lets Users in');
    // Run again: nothing left to do.
    assert.deepEqual(await rootacl.ensurePrivateRoot(root), { outcome: 'private', detail: null });
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});
