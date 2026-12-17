'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 2a: while the hold is on, a board fetches the Claude Code version our watch checked into its
 * held folder. Nothing here reaches the network: every fetch is a stand-in that answers from memory and records what
 * was asked, so the tests also prove which URLs a refresh may ask for.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows (heldclaude.isOn is false there)');
const held = require('./heldclaude');
const hf = require('./heldfetch');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldfetch-10781-'));
const KEY = 'darwin-arm64';
const PROGRAM = Buffer.from('#!/bin/sh\necho held\n');
const SHA = crypto.createHash('sha256').update(PROGRAM).digest('hex');
let n = 0;

function board({ on = true, current = null, versions = [] } = {}) {
  const r = path.join(SANDBOX, `b${++n}`, held.DIR);
  fs.mkdirSync(r, { recursive: true });
  if (on !== null) fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  for (const v of versions) { fs.mkdirSync(path.join(r, v)); fs.writeFileSync(path.join(r, v, 'claude'), '#!/bin/sh\n', { mode: 0o755 }); }
  if (current) fs.writeFileSync(path.join(r, 'current'), current + '\n');
  return r;
}
// A stand-in fetch: the passed file and the program, as given; every URL asked is kept.
function stand({ passed = { version: '2.1.351', checksums: { [KEY]: SHA } }, passedStatus = 200, program = PROGRAM, programStatus = 200, throws = false } = {}) {
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    if (throws) throw new Error('offline');
    if (url === hf.PASSED_URL) return { ok: passedStatus === 200, status: passedStatus, text: async () => (typeof passed === 'string' ? passed : JSON.stringify(passed)) };
    return { ok: programStatus === 200, status: programStatus, body: (async function* () { yield program.subarray(0, 5); yield program.subarray(5); })() };
  };
  return { get, asked };
}
const refresh = (r, s, extra = {}) => hf.refresh({ root: r, get: s.get, key: KEY, verify: () => true, now: 1765000000000, ...extra });
const leftovers = (r) => fs.readdirSync(r).filter((x) => x.startsWith('.fetch-'));
const noted = (r) => JSON.parse(fs.readFileSync(path.join(r, 'refresh.json'), 'utf8'));

test('#10781 2a: with the hold off a refresh asks for nothing and writes nothing', async () => {
  for (const on of [false, null]) {
    const r = board({ on });
    const before = fs.readdirSync(r).sort();
    const s = stand();
    assert.deepEqual(await refresh(r, s), { done: false, why: hf.WHY.OFF });
    assert.deepEqual(s.asked, [], 'a board with the hold off reached the network');
    assert.deepEqual(fs.readdirSync(r).sort(), before, 'a board with the hold off wrote a file');
  }
});

test('#10781 2a: the checked version is fetched from Claude Code\'s own host, checked, put in place and made current', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const s = stand();
  const out = await refresh(r, s);
  assert.equal(out.done, true, JSON.stringify(out));
  assert.deepEqual(s.asked, [hf.PASSED_URL, `${hf.HOST}/2.1.351/${KEY}/claude`], 'a refresh asked for something other than the passed file and that one program');
  assert.ok(hf.HOST.startsWith('https://downloads.claude.ai/'), 'the program does not come from Claude Code\'s own host');
  assert.deepEqual(fs.readFileSync(path.join(r, '2.1.351', 'claude')), PROGRAM);
  assert.equal(fs.statSync(path.join(r, '2.1.351', 'claude')).mode & 0o111, 0o111, 'the fetched program is not runnable');
  assert.equal(held.currentVersion(r), '2.1.351');
  assert.equal(held.pick('/own/claude', { root: r }).bin, path.join(r, '2.1.351', 'claude'), 'the next start would not run the fetched copy');
  assert.ok(fs.existsSync(path.join(r, '2.1.341', 'claude')), 'the version it replaced was not kept');
  assert.deepEqual(leftovers(r), []);
  assert.deepEqual({ ...noted(r), at: null }, { at: null, done: true, why: hf.WHY.DONE, version: '2.1.351', was: '2.1.341' });
});

test('#10781 2a: at most two versions are kept, and only version folders are ever removed', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.349', versions: ['2.1.347', '2.1.348', '2.1.349'] });
  fs.mkdirSync(path.join(r, 'agents')); fs.writeFileSync(path.join(r, 'agents', 'ann.json'), '{}');
  assert.equal((await refresh(r, stand())).done, true);
  assert.deepEqual(fs.readdirSync(r).filter((x) => /^\d/.test(x)).sort(), ['2.1.349', '2.1.351']);
  assert.ok(fs.existsSync(path.join(r, 'agents', 'ann.json')), 'a refresh removed something that is not a version folder');
  assert.ok(fs.existsSync(path.join(r, 'settings.json')));
});

test('#10781 2a: never older, and the same version only when its program is gone', { skip: HOLD_OFFERED }, async () => {
  const newer = board({ current: '2.1.352', versions: ['2.1.352'] });
  const s1 = stand();
  assert.equal((await refresh(newer, s1)).why, hf.WHY.HAVE);
  assert.equal(held.currentVersion(newer), '2.1.352', 'a refresh moved the hold to an older version');
  assert.equal(s1.asked.length, 1, 'an older passed version was downloaded');
  const same = board({ current: '2.1.351', versions: ['2.1.351'] });
  assert.equal((await refresh(same, stand())).why, hf.WHY.HAVE, 'CONTROL: the held version, whole, is not fetched again');
  const gone = board({ current: '2.1.351' });   // `current` names it, its program is not there
  assert.equal((await refresh(gone, stand())).done, true, 'a held version whose program is gone was not fetched again');
  assert.deepEqual(fs.readFileSync(path.join(gone, '2.1.351', 'claude')), PROGRAM);
});

test('#10781 2a: a wrong checksum, a failed download or a missing signature changes nothing and leaves nothing', { skip: HOLD_OFFERED }, async () => {
  const cases = [
    ['checksum', stand({ program: Buffer.from('not the program') }), {}, hf.WHY.CHECKSUM],
    ['404', stand({ programStatus: 404 }), {}, hf.WHY.DOWNLOAD],
    ['offline', stand({ throws: true }), {}, hf.WHY.NO_PASSED],
    ['unsigned', stand(), { verify: () => false }, hf.WHY.UNSIGNED],
  ];
  for (const [label, s, extra, why] of cases) {
    const r = board({ current: '2.1.341', versions: ['2.1.341'] });
    const out = await refresh(r, s, extra);
    assert.equal(out.why, why, label + ': ' + JSON.stringify(out));
    assert.equal(held.currentVersion(r), '2.1.341', label + ': current moved');
    assert.equal(fs.existsSync(path.join(r, '2.1.351')), false, label + ': a version folder was left');
    assert.deepEqual(leftovers(r), [], label + ': a temp folder was left');
    assert.equal(noted(r).why, why, label + ': refresh.json does not say why');
  }
});

test('#10781 2a: a passed file it cannot use is said, and never builds a URL from its contents', { skip: HOLD_OFFERED }, async () => {
  const cases = [
    ['not json', 'nope', hf.WHY.BAD_PASSED],
    ['a path for a version', { version: '../../x', checksums: { [KEY]: SHA } }, hf.WHY.BAD_PASSED],
    ['no build for this computer', { version: '2.1.351', checksums: { 'linux-x64': SHA } }, hf.WHY.NO_PLATFORM],
    ['a checksum that is not one', { version: '2.1.351', checksums: { [KEY]: 'abc' } }, hf.WHY.NO_PLATFORM],
  ];
  for (const [label, passed, why] of cases) {
    const r = board({ current: '2.1.341', versions: ['2.1.341'] });
    const s = stand({ passed });
    assert.equal((await refresh(r, s)).why, why, label);
    assert.deepEqual(s.asked, [hf.PASSED_URL], label + ': a program was asked for');
  }
  const r = board();
  const s = stand({ passedStatus: 404 });
  assert.equal((await refresh(r, s)).why, hf.WHY.NO_PASSED, 'a passed file not published yet');
  assert.equal(noted(r).status, 404);
});

test('#10781 2a: this computer\'s build name, from a fixed list', () => {
  assert.equal(hf.platformKey('darwin', 'arm64'), 'darwin-arm64');
  assert.equal(hf.platformKey('linux', 'x64', '2.39'), 'linux-x64');
  assert.equal(hf.platformKey('linux', 'x64', undefined), 'linux-x64-musl', 'a Linux without glibc would get a program it cannot run');
  assert.equal(hf.platformKey('win32', 'x64'), null, 'the hold is not offered on Windows');
  assert.equal(hf.platformKey('linux', 'ia32', '2.39'), null);
});

test('#10781 2a: the board starts the refresh timer, off Windows only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(process\.platform !== 'win32'\) \{ try \{ require\('\.\/engine\/heldfetch'\)\.start\(\); \}/, 'the board does not start the held-copy refresh');
});
