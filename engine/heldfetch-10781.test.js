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
const MANIFEST = (v = '2.1.351', extra = {}) => ({ version: v, platforms: { [KEY]: { checksum: SHA, size: PROGRAM.length, ...extra } } });
// A stand-in fetch: the passed file, Claude Code's manifest and the program, as given; every URL asked is kept.
function stand({ latest = null, passed = { version: '2.1.351' }, passedStatus = 200, manifest = MANIFEST(), manifestStatus = 200, manifestFor = {}, program = PROGRAM, programStatus = 200, throws = false, programThrows = false, cutAfter = null, stall = false } = {}) {
  const asked = [];
  const body = (text) => (async function* () { yield Buffer.from(text); })();
  const get = async (url, o = {}) => {
    asked.push(url);
    if (url !== hf.PASSED_URL && o.redirect !== 'error') throw new Error('a request to Claude Code\'s host would follow a redirect: ' + url);
    if (throws) throw new Error('offline');
    if (url === `${hf.HOST}/latest`) return latest === null ? { ok: false, status: 404, body: body('') } : { ok: true, status: 200, body: body(latest) };   // slice 3a
    if (url === hf.PASSED_URL) return { ok: passedStatus === 200, status: passedStatus, body: body(typeof passed === 'string' ? passed : JSON.stringify(passed)) };
    const mv = url.endsWith('/manifest.json') ? url.slice(hf.HOST.length + 1).split('/')[0] : null;
    if (mv && manifestFor[mv]) return { ok: true, status: 200, body: body(JSON.stringify(manifestFor[mv])) };   // a manifest for one version only
    if (url.endsWith('/manifest.json')) return { ok: manifestStatus === 200, status: manifestStatus, body: body(JSON.stringify(manifest)) };
    if (programThrows) throw new Error('reset');
    return { ok: programStatus === 200, status: programStatus, body: (async function* () { yield program.subarray(0, 5); if (cutAfter !== null) throw new Error('connection cut'); if (stall) await new Promise(() => {}); yield program.subarray(5); })() };
  };
  return { get, asked };
}
const refresh = (r, s, extra = {}) => hf.refresh({ root: r, get: s.get, key: KEY, verify: () => true, starts: () => true, now: 1765000000000, ...extra });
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
  const out = await refresh(r, s, { starts: undefined });   // the real --version check, on the fixture program
  assert.equal(out.done, true, JSON.stringify(out));
  assert.deepEqual(fs.readdirSync(path.join(r, '2.1.351')), ['claude'], 'the --version check left its empty home behind');
  assert.deepEqual(s.asked, [hf.PASSED_URL, `${hf.HOST}/2.1.351/manifest.json`, `${hf.HOST}/2.1.351/${KEY}/claude`], 'a refresh asked for something other than the passed file, that version\'s manifest and its program');
  assert.ok(hf.HOST.startsWith('https://downloads.claude.ai/'), 'the program does not come from Claude Code\'s own host');
  assert.deepEqual(fs.readFileSync(path.join(r, '2.1.351', 'claude')), PROGRAM);
  assert.equal(fs.statSync(path.join(r, '2.1.351', 'claude')).mode & 0o111, 0o111, 'the fetched program is not runnable');
  assert.equal(held.currentVersion(r), '2.1.351');
  assert.equal(held.pick('/own/claude', { root: r }).bin, path.join(r, '2.1.351', 'claude'), 'the next start would not run the fetched copy');
  assert.ok(fs.existsSync(path.join(r, '2.1.341', 'claude')), 'the version it replaced was not kept');
  assert.deepEqual(leftovers(r), []);
  assert.deepEqual({ ...noted(r), at: null }, { at: null, done: true, why: hf.WHY.DONE, version: '2.1.351', was: '2.1.341', repaired: false });
});

test('#10781 2a: only the new and the replaced version are kept when no agent uses another, and only version folders are ever removed', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.349', versions: ['2.1.347', '2.1.348', '2.1.349'] });
  fs.mkdirSync(path.join(r, 'agents')); fs.writeFileSync(path.join(r, 'agents', 'ann.json'), '{}');
  assert.equal((await refresh(r, stand())).done, true);
  assert.deepEqual(fs.readdirSync(r).filter((x) => /^\d/.test(x)).sort(), ['2.1.349', '2.1.351']);
  assert.ok(fs.existsSync(path.join(r, 'agents', 'ann.json')), 'a refresh removed something that is not a version folder');
  assert.ok(fs.existsSync(path.join(r, 'settings.json')));
});

test('#10781 2a: a version an agent started on is kept while its record says so', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.349', versions: ['2.1.347', '2.1.348', '2.1.349'] });
  fs.mkdirSync(path.join(r, 'agents'));
  fs.writeFileSync(path.join(r, 'agents', 'ann.json'), JSON.stringify({ copy: 'held', version: '2.1.347' }));
  fs.writeFileSync(path.join(r, 'agents', 'bob.json'), JSON.stringify({ copy: 'own', version: '2.1.348' }));   // not running a held copy
  assert.equal((await refresh(r, stand())).done, true);
  assert.deepEqual(fs.readdirSync(r).filter((x) => /^\d/.test(x)).sort(), ['2.1.347', '2.1.349', '2.1.351'], 'a version a running agent started on was removed, or an unused one kept');
});

test('#10781 2a: never older, and the same version only when its program is gone', { skip: HOLD_OFFERED }, async () => {
  const newer = board({ current: '2.1.352', versions: ['2.1.352'] });
  const s1 = stand();
  assert.equal((await refresh(newer, s1)).why, hf.WHY.HAVE);
  assert.equal(held.currentVersion(newer), '2.1.352', 'a refresh moved the hold to an older version');
  assert.deepEqual(s1.asked, [hf.PASSED_URL, `${hf.HOST}/latest`], 'an older passed version was downloaded');
  const same = board({ current: '2.1.351', versions: ['2.1.351'] });
  assert.equal((await refresh(same, stand())).why, hf.WHY.HAVE, 'CONTROL: the held version, whole, is not fetched again');
  const gone = board({ current: '2.1.351' });   // `current` names it, its program is not there
  assert.equal((await refresh(gone, stand())).done, true, 'a held version whose program is gone was not fetched again');
  assert.deepEqual(fs.readFileSync(path.join(gone, '2.1.351', 'claude')), PROGRAM);
  // A damaged program in a folder an agent started from: only the program is replaced, and the folder's other files stay.
  const damaged = board({ current: '2.1.351' });
  fs.mkdirSync(path.join(damaged, '2.1.351'));
  fs.writeFileSync(path.join(damaged, '2.1.351', 'claude'), 'half', { mode: 0o644 });   // not runnable
  fs.writeFileSync(path.join(damaged, '2.1.351', 'keep'), 'x');
  assert.equal((await refresh(damaged, stand())).done, true, 'a damaged held program was not replaced');
  assert.deepEqual(fs.readFileSync(path.join(damaged, '2.1.351', 'claude')), PROGRAM);
  assert.ok(fs.existsSync(path.join(damaged, '2.1.351', 'keep')), 'the repair removed the folder an agent may be running from');
  assert.deepEqual(leftovers(damaged), []);
  // ...and when the passed version is older than a held one whose program is gone, the held one is fetched again.
  const lost = board({ current: '2.1.352' });
  const sl = stand({ manifest: MANIFEST('2.1.352') });
  assert.equal((await refresh(lost, sl)).done, true, 'a held version whose program is gone was left broken because the passed one is older');
  assert.equal(held.currentVersion(lost), '2.1.352', 'the repair moved the hold to an older version');
  assert.deepEqual(sl.asked.slice(1), [`${hf.HOST}/2.1.352/manifest.json`, `${hf.HOST}/2.1.352/${KEY}/claude`]);
  assert.equal(noted(lost).repaired, true, 'refresh.json does not say it was a repair');
});

test('#10781 2a: a wrong checksum, a failed download or a missing signature changes nothing and leaves nothing', { skip: HOLD_OFFERED }, async () => {
  const cases = [
    ['checksum', stand({ program: Buffer.from('#!/bin/sh\necho evil\n') }), {}, hf.WHY.CHECKSUM],   // same size, other bytes
    ['longer than the manifest says', stand({ program: Buffer.concat([PROGRAM, Buffer.from('more')]) }), {}, hf.WHY.DOWNLOAD],
    ['shorter than the manifest says', stand({ program: PROGRAM.subarray(0, 10) }), {}, hf.WHY.DOWNLOAD],
    ['404', stand({ programStatus: 404 }), {}, hf.WHY.DOWNLOAD],
    ['the program request fails', stand({ programThrows: true }), {}, hf.WHY.DOWNLOAD],
    ['cut mid-download', stand({ cutAfter: 5 }), {}, hf.WHY.DOWNLOAD],
    ['offline', stand({ throws: true }), {}, hf.WHY.NO_PASSED],
    ['no manifest', stand({ manifestStatus: 404 }), {}, hf.WHY.NO_MANIFEST],
    ['a manifest for another version', stand({ manifest: MANIFEST('2.1.350') }), {}, hf.WHY.NO_MANIFEST],
    ['a manifest with no build for this computer', stand({ manifest: { version: '2.1.351', platforms: { 'linux-x64': { checksum: SHA, size: PROGRAM.length } } } }), {}, hf.WHY.NO_PLATFORM],
    ['a manifest size past the limit', stand({ manifest: MANIFEST('2.1.351', { size: 2 * 1024 * 1024 * 1024 }) }), {}, hf.WHY.NO_PLATFORM],
    ['stalls after the first bytes', stand({ stall: true }), { idleMs: 50 }, hf.WHY.DOWNLOAD],
    ['unsigned', stand(), { verify: () => false }, hf.WHY.UNSIGNED],
    ['unsigned, asynchronously', stand(), { verify: async () => false }, hf.WHY.UNSIGNED],
    ['checked, but it does not start here', stand(), { starts: async () => false }, hf.WHY.WONT_RUN],
    ['checked, but the real --version check fails', stand({ program: Buffer.from('#!/bin/sh\nexit 3\n'), manifest: MANIFEST('2.1.351', { checksum: require('crypto').createHash('sha256').update('#!/bin/sh\nexit 3\n').digest('hex'), size: 17 }) }), { starts: undefined }, hf.WHY.WONT_RUN],
    ['the signature check fails outright', stand(), { verify: async () => { throw new Error('codesign gone'); } }, hf.WHY.UNSIGNED],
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
    ['a path for a version', { version: '../../x' }, hf.WHY.BAD_PASSED],
    ['a version that is not a string', { version: ['2.1.351'] }, hf.WHY.BAD_PASSED],
    ['a version that is a number', { version: 2.1 }, hf.WHY.BAD_PASSED],
    ['too big to be a passed file', JSON.stringify({ version: '2.1.351', pad: 'x'.repeat(300 * 1024) }), hf.WHY.NO_PASSED],
  ];
  for (const [label, passed, why] of cases) {
    const r = board({ current: '2.1.341', versions: ['2.1.341'] });
    const s = stand({ passed });
    assert.equal((await refresh(r, s)).why, why, label);
    assert.deepEqual(s.asked, [hf.PASSED_URL, `${hf.HOST}/latest`], label + ': a program was asked for');   // latest: slice 3a's constant URL
  }
  const nokey = board({ current: '2.1.341', versions: ['2.1.341'] });
  const sk = stand();
  assert.equal((await refresh(nokey, sk, { key: null })).why, hf.WHY.NO_PLATFORM, 'a computer with no build in the list');
  assert.deepEqual(sk.asked, [hf.PASSED_URL]);
  const r = board();
  const s = stand({ passedStatus: 404 });
  assert.equal((await refresh(r, s)).why, hf.WHY.NO_PASSED, 'a passed file not published yet');
  assert.equal(noted(r).status, 404);
});

test('#10781 2a: a temp folder a stopped refresh left is removed once stale, and a fresh one is left alone', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  const now = 1765000000000;
  for (const [n, age] of [['.fetch-old', hf.STALE_MS + 60000], ['.fetch-live', 1000]]) {
    fs.mkdirSync(path.join(r, n)); fs.writeFileSync(path.join(r, n, 'claude'), 'part');
    const t = (now - age) / 1000;
    fs.utimesSync(path.join(r, n, 'claude'), t, t); fs.utimesSync(path.join(r, n), t, t);
  }
  assert.equal((await refresh(r, stand(), { now })).why, hf.WHY.HAVE, 'CONTROL: nothing to fetch, so only the sweep can act');
  assert.deepEqual(fs.readdirSync(r).filter((x) => x.startsWith('.fetch-')), ['.fetch-live'], 'the stale temp folder stayed, or a live one was removed');
});

test('#10781 2a: turned off during the download, the refresh changes nothing', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const out = await refresh(r, stand(), { verify: () => { fs.writeFileSync(path.join(r, 'settings.json'), '{"on":false}'); return true; } });
  assert.equal(out.why, hf.WHY.OFF);
  assert.equal(held.currentVersion(r), '2.1.341');
  assert.equal(fs.existsSync(path.join(r, '2.1.351')), false);
  assert.deepEqual(leftovers(r), []);
});

test('#10781 2a: a lasting failure is not downloaded again for a day, and its attempts are counted', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const bad = { program: Buffer.from('#!/bin/sh\necho evil\n') };
  const now = 1765000000000;
  assert.equal((await refresh(r, stand(bad), { now })).why, hf.WHY.CHECKSUM);
  const s2 = stand(bad);
  const again = await refresh(r, s2, { now: now + 60000 });
  assert.equal(again.waiting, true, 'a version that failed its checksum was downloaded again a minute later');
  assert.deepEqual(s2.asked, [hf.PASSED_URL, `${hf.HOST}/latest`], 'a waiting refresh asked for more than the passed file and latest (slice 3a)');
  assert.equal(noted(r).attempts, 1);
  const s3 = stand(bad);
  assert.equal((await refresh(r, s3, { now: now + hf.RETRY_MS + 1 })).why, hf.WHY.CHECKSUM, 'CONTROL: a day later it is tried again');
  assert.deepEqual(s3.asked, [hf.PASSED_URL, `${hf.HOST}/latest`, `${hf.HOST}/2.1.351/manifest.json`, `${hf.HOST}/2.1.351/${KEY}/claude`], 'a retry after a failure asks latest once, then the passed version');
  assert.equal(noted(r).attempts, 2, 'the repeated failure was not counted');
  // A failure of another kind in between does not end the day's wait.
  assert.equal((await refresh(r, stand({ passedStatus: 404 }), { now: now + hf.RETRY_MS + 3 })).why, hf.WHY.NO_PASSED);
  const s5 = stand(bad);
  assert.equal((await refresh(r, s5, { now: now + hf.RETRY_MS + 4 })).waiting, true, 'an unreadable passed file in between let the bad version download again');
  const s4 = stand({ passed: { version: '2.1.352' }, manifest: MANIFEST('2.1.352') });
  assert.equal((await refresh(r, s4, { now: now + hf.RETRY_MS + 5 })).done, true, 'a newer passed version waited on the older one\'s failure');
  assert.equal(noted(r).lasting, undefined, 'a successful fetch kept the old failure');
});

test('#10781 2a: attempts count repeated failures only, with or without a version', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  await refresh(r, stand({ passedStatus: 404 }));
  await refresh(r, stand({ passedStatus: 404 }));
  assert.equal(noted(r).attempts, 2, 'an unpublished passed file is not counted');
  await refresh(r, stand());
  await refresh(r, stand());
  assert.equal(noted(r).why, hf.WHY.HAVE);
  assert.equal(noted(r).attempts, undefined, 'holding the checked version is counted as a failure');
});

test('#10781 2a: the passed file is never read off https', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const s = stand();
  const get = async (url, o) => { const res = await s.get(url, o); if (url === hf.PASSED_URL) res.url = 'http://elsewhere.example/claude-passed.json'; return res; };
  assert.equal((await hf.refresh({ root: r, get, key: KEY, verify: () => true, starts: () => true })).why, hf.WHY.NO_PASSED);
  assert.deepEqual(s.asked, [hf.PASSED_URL, `${hf.HOST}/latest`]);
});

test('#10781 2a: the timer runs one refresh at a time and stops', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  let inFlight = 0; let most = 0; let calls = 0;
  const slow = async () => { calls++; inFlight++; most = Math.max(most, inFlight); await new Promise((d) => setTimeout(d, 40)); inFlight--; return { ok: false, status: 404 }; };
  const t = hf.start({ root: r, get: slow, key: KEY, every: 5 });
  try {
    await new Promise((d) => setTimeout(d, 150));
    assert.ok(calls >= 2, 'the timer did not refresh again: ' + calls);
    assert.equal(most, 1, 'two refreshes ran at once');
  } finally { t.stop(); }
  const after = calls;
  await new Promise((d) => setTimeout(d, 80));
  assert.ok(calls <= after + 1, 'the timer kept running after stop');
});

test('#10781 2a: on a Mac the signature check is the default, elsewhere none', () => {
  assert.equal(hf.defaultVerify('darwin'), hf.signedByAnthropic);
  assert.notEqual(hf.defaultVerify('linux'), hf.signedByAnthropic);
});

test('#10781 2a: this computer\'s build name, from a fixed list', () => {
  assert.equal(hf.platformKey('darwin', 'arm64'), 'darwin-arm64');
  assert.equal(hf.platformKey('linux', 'x64', false), 'linux-x64');
  assert.equal(hf.platformKey('win32', 'x64'), null, 'the hold is not offered on Windows');
  assert.equal(hf.platformKey('linux', 'x64', true), 'linux-x64-musl');

  assert.equal(hf.platformKey('linux', 'ia32', false), null);
});

test('#10781 2a: the board starts the refresh timer, off Windows only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(process\.platform !== 'win32'\) \{ try \{ require\('\.\/engine\/heldfetch'\)\.start\(\); \}/, 'the board does not start the held-copy refresh');
});

/* kosmos#10781 slice 3a: the 3-day limit. NOW is the refresh helper's clock; DAY steps it. */
const NOW = 1765000000000;
const DAY = 24 * 60 * 60 * 1000;
const newerOf = (r) => { try { return JSON.parse(fs.readFileSync(path.join(r, 'newer.json'), 'utf8')); } catch { return null; } };

test('#10781 3a: a newer Claude Code is only noted for 3 days, then the version out 3 days is fetched and said', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  const both = { '2.1.355': MANIFEST('2.1.355'), '2.1.356': MANIFEST('2.1.356') };
  const s1 = stand({ latest: '2.1.355\n', manifestFor: both });
  assert.equal((await refresh(r, s1)).why, hf.WHY.HAVE, 'day 0: the board moved before the 3 days');
  assert.deepEqual(s1.asked, [hf.PASSED_URL, `${hf.HOST}/latest`]);
  assert.deepEqual(newerOf(r), { version: '2.1.355', since: new Date(NOW).toISOString() }, 'the first sighting was not recorded');
  const s2 = stand({ latest: '2.1.356', manifestFor: both });
  assert.equal((await refresh(r, s2, { now: NOW + 3 * DAY - 1 })).why, hf.WHY.HAVE, 'CONTROL: one millisecond short of 3 days moved the board');
  assert.equal(newerOf(r).since, new Date(NOW).toISOString(), 'a newer newest restarted the 3 days');
  const s3 = stand({ latest: '2.1.356', manifestFor: both });
  const out = await refresh(r, s3, { now: NOW + 3 * DAY });
  assert.equal(out.done, true, JSON.stringify(out));
  assert.equal(held.currentVersion(r), '2.1.355', 'the limit did not move to the version out 3 days (2.1.356 is an hour old)');
  assert.deepEqual(s3.asked, [hf.PASSED_URL, `${hf.HOST}/latest`, `${hf.HOST}/2.1.355/manifest.json`, `${hf.HOST}/2.1.355/${KEY}/claude`], 'it was not fetched through the checked path');
  assert.deepEqual({ ...noted(r), at: null }, { at: null, done: true, why: hf.WHY.LIMIT, version: '2.1.355', was: '2.1.351', passed: '2.1.351' });
  assert.ok(fs.existsSync(path.join(r, '2.1.351', 'claude')), 'the version it replaced was not kept');
  // The next newest gets its own 3 days, counted from when the board first saw it above what it holds.
  assert.equal((await refresh(r, stand({ latest: '2.1.356', manifestFor: both }), { now: NOW + 3 * DAY + 1 })).why, hf.WHY.HAVE);
  assert.deepEqual(newerOf(r), { version: '2.1.356', since: new Date(NOW + 3 * DAY + 1).toISOString() }, 'the next count did not start');
  assert.equal((await refresh(r, stand({ latest: '2.1.356', manifestFor: both }), { now: NOW + 6 * DAY + 1 })).why, hf.WHY.LIMIT);
  assert.equal(held.currentVersion(r), '2.1.356');
  assert.equal((await refresh(r, stand({ latest: '2.1.356' }), { now: NOW + 6 * DAY + 2 })).why, hf.WHY.HAVE);
  assert.equal(newerOf(r), null, 'newer.json outlived current catching up');
});

test('#10781 3a: a pulled release is never fetched: the limit takes latest when it is lower than the first sighting', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 4 * DAY).toISOString() }));
  const s = stand({ latest: '2.1.355', manifestFor: { '2.1.355': MANIFEST('2.1.355') } });
  assert.equal((await refresh(r, s)).why, hf.WHY.LIMIT);
  assert.equal(held.currentVersion(r), '2.1.355', 'a release pulled from latest was fetched');
  assert.equal(s.asked.some((u) => u.includes('/2.1.356/')), false);
});

test('#10781 3a: an unreadable or not-newer latest moves nothing and starts no count', { skip: HOLD_OFFERED }, async () => {
  for (const [label, latest] of [['missing', null], ['junk', 'v2.1.400 beta'], ['older', '2.1.340'], ['the same', '2.1.351']]) {
    const r = board({ current: '2.1.351', versions: ['2.1.351'] });
    if (label === 'older' || label === 'the same') fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW).toISOString() }));   // a pulled release clears it
    const s = stand({ latest });
    assert.equal((await refresh(r, s, { now: NOW + 10 * DAY })).why, hf.WHY.HAVE, label);
    assert.equal(held.currentVersion(r), '2.1.351', label + ': the hold moved');
    assert.equal(newerOf(r), null, label + ': a count was started or kept');
    assert.equal(s.asked.some((u) => u.endsWith('/manifest.json')), false, label + ': a manifest was asked for');
  }
  // An unreadable latest keeps a sighting already recorded: a day offline does not restart the 3 days.
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  await refresh(r, stand({ latest: '2.1.355' }));
  await refresh(r, stand({ latest: null }), { now: NOW + DAY });
  assert.equal(newerOf(r).since, new Date(NOW).toISOString(), 'an unreadable latest forgot the first sighting');
});

test('#10781 3a: a passed version above the held one wins on day 0, and asks nothing of latest', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const s = stand({ latest: '2.1.360' });
  const out = await refresh(r, s);
  assert.equal(out.why, hf.WHY.DONE, JSON.stringify(out));
  assert.equal(held.currentVersion(r), '2.1.351');
  assert.equal(s.asked.includes(`${hf.HOST}/latest`), false, 'latest was read though the passed version moved the board');
});

test('#10781 3a: a newest that fails its checks waits a day like any version, and the hold stays', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 4 * DAY).toISOString() }));
  const bad = stand({ latest: '2.1.356', manifest: { version: '2.1.356', platforms: { [KEY]: { checksum: 'f'.repeat(64), size: PROGRAM.length } } } });
  assert.equal((await refresh(r, bad)).why, hf.WHY.CHECKSUM);
  assert.equal(held.currentVersion(r), '2.1.351', 'a newest with the wrong bytes was put in place');
  const again = stand({ latest: '2.1.356', manifest: MANIFEST('2.1.356') });
  const out = await refresh(r, again, { now: NOW + DAY - 1 });
  assert.equal(out.waiting, true, 'the failed newest was fetched again within its day');
  const later = await refresh(r, stand({ latest: '2.1.356', manifest: MANIFEST('2.1.356') }), { now: NOW + hf.RETRY_MS + 1 });
  assert.equal(later.why, hf.WHY.LIMIT, 'CONTROL: the failed newest was never tried again after its day: ' + JSON.stringify(later));
  assert.equal(held.currentVersion(r), '2.1.356');
});

test('#10781 3a: a sighting the hold has since reached restarts the count, though a newer latest is out', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.356', versions: ['2.1.356'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW - 4 * DAY).toISOString() }));
  const s = stand({ passed: { version: '2.1.356' }, latest: '2.1.357', manifest: MANIFEST('2.1.357') });
  assert.equal((await refresh(r, s)).why, hf.WHY.HAVE, 'a stale sighting moved the board at once');
  assert.deepEqual(newerOf(r), { version: '2.1.357', since: new Date(NOW).toISOString() }, 'the count did not restart');
  // A since in the future (a clock that was wrong) is rewritten with now, so the 3 days are not pushed out.
  const f = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(f, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW + 30 * DAY).toISOString() }));
  await refresh(f, stand({ latest: '2.1.355' }));
  assert.equal(newerOf(f).since, new Date(NOW).toISOString(), 'a since in the future was kept');
});

test('#10781 3a: an unusable passed file does not stop the limit', { skip: HOLD_OFFERED }, async () => {
  for (const [label, extra] of [['unreadable', { passedStatus: 404 }], ['not understood', { passed: 'nope' }]]) {
    const r = board({ current: '2.1.351', versions: ['2.1.351'] });
    fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 3 * DAY).toISOString() }));
    const out = await refresh(r, stand({ latest: '2.1.356', manifest: MANIFEST('2.1.356'), ...extra }));
    assert.equal(out.why, hf.WHY.LIMIT, label + ': ' + JSON.stringify(out));
    assert.equal(held.currentVersion(r), '2.1.356', label);
    assert.equal(noted(r).passed, null, label + ': refresh.json named a passed version it never read');
    assert.equal(noted(r).passedWhy, label === 'unreadable' ? hf.WHY.NO_PASSED : hf.WHY.BAD_PASSED, label + ': refresh.json lost why the passed file was unusable');
  }
  const early = board({ current: '2.1.351', versions: ['2.1.351'] });
  assert.equal((await refresh(early, stand({ passedStatus: 404, latest: '2.1.356' }))).why, hf.WHY.NO_PASSED, 'CONTROL: before the 3 days the unreadable passed file is still what refresh says');
  assert.equal(held.currentVersion(early), '2.1.351');
});

test('#10781 3a: a passed version that keeps failing does not hold the board past the limit', { skip: HOLD_OFFERED }, async () => {
  const bad = { version: '2.1.351', platforms: { [KEY]: { checksum: 'f'.repeat(64), size: PROGRAM.length } } };
  const setUp = (sinceAgo) => {
    const r = board({ current: '2.1.341', versions: ['2.1.341'] });
    return refresh(r, stand({ latest: '2.1.356', manifest: bad })).then((o) => {
      assert.equal(o.why, hf.WHY.CHECKSUM, 'the passed version did not fail');
      fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - sinceAgo).toISOString() }));
      return r;
    });
  };
  const early = await setUp(DAY);
  const wait = await refresh(early, stand({ latest: '2.1.356', manifest: MANIFEST('2.1.356') }), { now: NOW + 1 });
  assert.equal(wait.waiting, true, 'CONTROL: before 3 days the failed passed version is simply waited on: ' + JSON.stringify(wait));
  assert.equal(held.currentVersion(early), '2.1.341');
  const due = await setUp(3 * DAY);
  const moved = await refresh(due, stand({ latest: '2.1.356', manifest: MANIFEST('2.1.356') }), { now: NOW + 1 });
  assert.equal(moved.why, hf.WHY.LIMIT, 'a failing passed version held the board past the limit: ' + JSON.stringify(moved));
  assert.equal(held.currentVersion(due), '2.1.356');
  assert.equal(noted(due).passed, '2.1.351', 'refresh.json lost the passed version that kept failing');
});

test('#10781 3a: a passed version missing from the host also starts the count, and moves after 3 days', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const gone = { manifestStatus: 404, latest: '2.1.356' };
  assert.equal((await refresh(r, stand(gone))).why, hf.WHY.NO_MANIFEST, 'the passed version was not missing');
  assert.equal(newerOf(r), null, 'CONTROL: the first failure already read latest');
  assert.equal((await refresh(r, stand(gone), { now: NOW + 1 })).why, hf.WHY.NO_MANIFEST);
  assert.deepEqual(newerOf(r), { version: '2.1.356', since: new Date(NOW + 1).toISOString() }, 'a repeat failure did not start the count');
  const moved = await refresh(r, stand({ ...gone, manifestFor: { '2.1.356': MANIFEST('2.1.356') } }), { now: NOW + 1 + 3 * DAY });
  assert.equal(moved.why, hf.WHY.LIMIT, 'a missing passed version held the board past the limit: ' + JSON.stringify(moved));
  assert.equal(held.currentVersion(r), '2.1.356');
});

test('#10781 3a: the rescue holds when the last failure was another version, and a held note does not trigger it', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 3 * DAY).toISOString() }));
  fs.writeFileSync(path.join(r, 'refresh.json'), JSON.stringify({ at: new Date(NOW - 60000).toISOString(), done: false, why: hf.WHY.DOWNLOAD, version: '2.1.356', attempts: 1 }));
  const moved = await refresh(r, stand({ manifestStatus: 404, latest: '2.1.356', manifestFor: { '2.1.356': MANIFEST('2.1.356') } }));
  assert.equal(moved.why, hf.WHY.LIMIT, 'a failure note naming another version stopped the rescue: ' + JSON.stringify(moved));
  // CONTROL: after a refresh that held (already-held, not a failure) a newer passed version is fetched first, latest unread.
  const h = board({ current: '2.1.341', versions: ['2.1.341'] });
  fs.writeFileSync(path.join(h, 'refresh.json'), JSON.stringify({ at: new Date(NOW - 60000).toISOString(), done: false, why: hf.WHY.HAVE, version: '2.1.341' }));
  const s = stand({ latest: '2.1.360' });
  assert.equal((await refresh(h, s)).why, hf.WHY.DONE);
  assert.equal(s.asked.includes(`${hf.HOST}/latest`), false, 'a held note read latest');
});

test('#10781 3a: when the passed version and the newest both fail for a lasting reason, each waits its own day', { skip: HOLD_OFFERED }, async () => {
  const H = 6 * 60 * 60 * 1000;
  const bad = (v) => ({ version: v, platforms: { [KEY]: { checksum: 'f'.repeat(64), size: PROGRAM.length } } });
  const both = { '2.1.351': bad('2.1.351'), '2.1.356': bad('2.1.356') };
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 4 * DAY).toISOString() }));
  assert.equal((await refresh(r, stand({ latest: '2.1.356', manifestFor: both }))).version, '2.1.351');
  const r2 = await refresh(r, stand({ latest: '2.1.356', manifestFor: both }), { now: NOW + H });
  assert.deepEqual([r2.why, r2.version], [hf.WHY.CHECKSUM, '2.1.356'], 'the limit did not try the newest: ' + JSON.stringify(r2));
  const s3 = stand({ latest: '2.1.356', manifestFor: both });
  const r3 = await refresh(r, s3, { now: NOW + 2 * H });
  assert.equal(r3.waiting, true, 'one failure ended the other version\'s day: ' + JSON.stringify(r3));
  assert.equal(s3.asked.some((u) => u.endsWith('/claude')), false, 'a program that failed its checksum was downloaded again within its day');
  const s4 = stand({ latest: '2.1.356', manifestFor: both });
  await refresh(r, s4, { now: NOW + hf.RETRY_MS + 1 });
  assert.equal(s4.asked.some((u) => u.endsWith('/claude')), true, 'CONTROL: after its day neither version was tried again');
});

test('#10781 3a: after a failed refresh a newer passed version is not traded for an older limit version', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW - 4 * DAY).toISOString() }));
  fs.writeFileSync(path.join(r, 'refresh.json'), JSON.stringify({ at: new Date(NOW - 60000).toISOString(), done: false, why: hf.WHY.DOWNLOAD, version: '2.1.341', attempts: 1 }));
  const out = await refresh(r, stand({ passed: { version: '2.1.358' }, latest: '2.1.360', manifestFor: { '2.1.358': MANIFEST('2.1.358'), '2.1.355': MANIFEST('2.1.355') } }));
  assert.deepEqual([out.why, held.currentVersion(r)], [hf.WHY.DONE, '2.1.358'], 'the older limit version was fetched instead: ' + JSON.stringify(out));
});

test('#10781 3a: a version out 3 days that cannot be had gives way to latest', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW - 4 * DAY).toISOString() }));
  const st = () => stand({ latest: '2.1.358', manifestFor: { '2.1.358': MANIFEST('2.1.358') }, manifestStatus: 404 });   // 2.1.355 was pulled
  assert.deepEqual(Object.values((({ why, version }) => ({ why, version }))(await refresh(r, st()))), [hf.WHY.NO_MANIFEST, '2.1.355'], 'CONTROL: the first try is the version out 3 days');
  const out = await refresh(r, st(), { now: NOW + 1 });
  assert.equal(out.why, hf.WHY.LIMIT, 'a pulled version out 3 days held the board: ' + JSON.stringify(out));
  assert.equal(held.currentVersion(r), '2.1.358');
});

test('#10781 3a: a held program whose repair keeps failing is rescued by a due limit', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351' });   // its program is gone
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 4 * DAY).toISOString() }));
  const st = () => stand({ latest: '2.1.356', manifestFor: { '2.1.356': MANIFEST('2.1.356') }, manifestStatus: 404 });
  const first = await refresh(r, st());
  assert.deepEqual([first.why, first.version], [hf.WHY.NO_MANIFEST, '2.1.351'], 'CONTROL: the repair is tried first');
  const out = await refresh(r, st(), { now: NOW + 1 });
  assert.equal(out.why, hf.WHY.LIMIT, 'a failing repair held the board: ' + JSON.stringify(out));
  assert.equal(held.currentVersion(r), '2.1.356');
});

test('#10781 3a: a lasting-failure record dated in the future does not hold a version', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  const at = new Date(NOW + 30 * DAY).toISOString();
  fs.writeFileSync(path.join(r, 'refresh.json'), JSON.stringify({ at, done: false, why: hf.WHY.CHECKSUM, version: '2.1.351', lasting: { version: '2.1.351', why: hf.WHY.CHECKSUM, at }, lastingBy: { '2.1.351': { why: hf.WHY.CHECKSUM, at } } }));
  const out = await refresh(r, stand());
  assert.equal(out.done, true, 'a future-dated wait held the version: ' + JSON.stringify(out));
});

test('#10781 3a: a pulled passed version above latest does not hold the board past the limit', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.356', since: new Date(NOW - 4 * DAY).toISOString() }));
  const st = () => stand({ passed: { version: '2.1.358' }, latest: '2.1.356', manifestFor: { '2.1.356': MANIFEST('2.1.356') }, manifestStatus: 404 });
  const first = await refresh(r, st());
  assert.deepEqual([first.why, first.version], [hf.WHY.NO_MANIFEST, '2.1.358'], 'CONTROL: the passed version is tried first');
  const out = await refresh(r, st(), { now: NOW + 1 });
  assert.equal(out.why, hf.WHY.LIMIT, 'a pulled passed version above latest held the board: ' + JSON.stringify(out));
  assert.equal(held.currentVersion(r), '2.1.356');
});

test('#10781 3a: one failed download of the version out 3 days does not send the board to latest', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(r, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW - 4 * DAY).toISOString() }));
  const both = { '2.1.355': MANIFEST('2.1.355'), '2.1.358': MANIFEST('2.1.358') };
  assert.equal((await refresh(r, stand({ latest: '2.1.358', manifestFor: both, programStatus: 500 }))).why, hf.WHY.DOWNLOAD);
  const out = await refresh(r, stand({ latest: '2.1.358', manifestFor: both }), { now: NOW + 1 });
  assert.deepEqual([out.why, held.currentVersion(r)], [hf.WHY.LIMIT, '2.1.355'], 'a network blip sent the board to latest: ' + JSON.stringify(out));
  // CONTROL: the same failure twice running counts as cannot be had.
  const t = board({ current: '2.1.351', versions: ['2.1.351'] });
  fs.writeFileSync(path.join(t, 'newer.json'), JSON.stringify({ version: '2.1.355', since: new Date(NOW - 4 * DAY).toISOString() }));
  await refresh(t, stand({ latest: '2.1.358', manifestFor: both, programStatus: 500 }));
  await refresh(t, stand({ latest: '2.1.358', manifestFor: both, programStatus: 500 }), { now: NOW + 1 });
  assert.equal(noted(t).attempts, 2);
  await refresh(t, stand({ latest: '2.1.358', manifestFor: both }), { now: NOW + 2 });
  assert.equal(held.currentVersion(t), '2.1.358', 'two failures running did not give way to latest');
});

test('#10781 3a: with the hold off, latest is never asked', async () => {
  const r = board({ on: false, current: '2.1.351', versions: ['2.1.351'] });
  const s = stand({ latest: '2.1.400' });
  assert.equal((await refresh(r, s, { now: NOW + 30 * DAY })).why, hf.WHY.OFF);
  assert.deepEqual(s.asked, []);
  assert.equal(newerOf(r), null);
});

/* Slice 3b: Anthropic refused the held version (heldclaude.markRequired wrote required.json). */
const MAN = (v) => ({ [v]: MANIFEST(v) });
test('#10781 3b: a refused held version moves at once to latest when latest is high enough, with no 3-day wait', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  const ctl = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.362') }));
  assert.equal(ctl.why, hf.WHY.HAVE, 'CONTROL: before the refusal, nothing moves (the limit has not run 3 days)');
  held.markRequired(r, '2.1.360');
  const s = stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.362') });
  const out = await refresh(r, s);
  assert.deepEqual([out.done, out.why, out.version, out.was, out.required, out.passed], [true, hf.WHY.REQUIRED, '2.1.362', '2.1.353', '2.1.360', '2.1.353'], JSON.stringify(out));
  assert.deepEqual(s.asked, [hf.PASSED_URL, `${hf.HOST}/latest`, `${hf.HOST}/2.1.362/manifest.json`, `${hf.HOST}/2.1.362/${KEY}/claude`]);
  assert.equal(held.currentVersion(r), '2.1.362');
  assert.equal(held.pick('/own/claude', { root: r }).copy, 'held', 'the next start runs the new held copy');
});

test('#10781 3b: the passed version is taken when it is high enough; the version asked for when latest is not', { skip: HOLD_OFFERED }, async () => {
  const a = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(a, '2.1.360');
  const sa = stand({ latest: '2.1.365', passed: { version: '2.1.361' }, manifestFor: MAN('2.1.361') });
  assert.equal((await refresh(a, sa)).version, '2.1.361');
  assert.equal(sa.asked.includes(`${hf.HOST}/latest`), false, 'a high-enough passed version needs no latest');
  const b = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(b, '2.1.360');
  const out = await refresh(b, stand({ latest: '2.1.358', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.360') }));
  assert.equal(out.version, '2.1.360', 'latest below the ask (a stale answer) is never fetched');
  const c = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(c, '2.1.360');
  const oc = await refresh(c, stand({ latest: '2.1.362', passed: 'not json', manifestFor: MAN('2.1.362') }));
  assert.deepEqual([oc.done, oc.version, oc.passedWhy], [true, '2.1.362', hf.WHY.BAD_PASSED], 'an unusable passed file does not stop it');
});

test('#10781 3b: once the held version is at or above the ask, the record goes and the refresh is ordinary again', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.360', versions: ['2.1.360'] });
  fs.writeFileSync(path.join(r, 'required.json'), JSON.stringify({ version: '2.1.360', at: new Date().toISOString() }));
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.360' } }));
  assert.equal(out.why, hf.WHY.HAVE);
  assert.equal(fs.existsSync(path.join(r, 'required.json')), false);
});

test('#10781 3b: a failed required download keeps the agents on the person\'s own copy, and is tried again', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '2.1.360');
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.362'), programStatus: 500 }));
  assert.equal(out.done, false);
  assert.equal(held.currentVersion(r), '2.1.353');
  assert.equal(held.pick('/own/claude', { root: r }).why, held.WHY.BELOW_REQUIRED);
  const again = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.362') }));
  assert.equal(again.why, hf.WHY.REQUIRED);
});

test('#10781 3b: latest waiting out a failed day is passed over for the version asked for', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '2.1.360');
  const bad = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.362') }), { verify: () => false });
  assert.equal(bad.why, hf.WHY.UNSIGNED, 'CONTROL: latest failed for a lasting reason');
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestFor: MAN('2.1.360') }));
  assert.deepEqual([out.done, out.why, out.version], [true, hf.WHY.REQUIRED, '2.1.360'], JSON.stringify(out));
});

test('#10781 3b: an ask whose version is not offered yet is kept (agents stay off the refused copy) and asked for again', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '2.1.360');
  const out = await refresh(r, stand({ latest: null, passed: { version: '2.1.353' }, manifestStatus: 404 }));
  assert.deepEqual([out.why, out.version], [hf.WHY.NO_MANIFEST, '2.1.360'], 'CONTROL: the refresh asked for the version asked for');
  assert.equal(held.requiredVersion(r), '2.1.360');
  assert.equal(held.pick('/own/claude', { root: r }).why, held.WHY.BELOW_REQUIRED, 'the refused copy is still not started');
  const again = await refresh(r, stand({ latest: null, passed: { version: '2.1.353' }, manifestFor: MAN('2.1.360') }));
  assert.equal(again.why, hf.WHY.REQUIRED, 'once offered, it is fetched');
});

test('#10781 3b: a passed version high enough but failing for a lasting reason is passed over, like latest', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '2.1.360');
  const bad = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.361' }, manifestFor: MAN('2.1.361') }), { verify: () => false });
  assert.deepEqual([bad.why, bad.version], [hf.WHY.UNSIGNED, '2.1.361'], 'CONTROL: the passed version was tried and failed');
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.361' }, manifestFor: MAN('2.1.362') }));
  assert.deepEqual([out.done, out.why, out.version], [true, hf.WHY.REQUIRED, '2.1.362'], JSON.stringify(out));
});

test('#10781 3b: an ask above Claude Code\'s readable latest with no manifest is removed (a misread screen)', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '999.0.0');
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestStatus: 404 }));
  assert.deepEqual([out.why, out.version], [hf.WHY.NO_MANIFEST, '999.0.0'], 'CONTROL: it asked for the version asked for');
  assert.equal(held.requiredVersion(r), null);
  const err = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(err, '999.0.0');
  await refresh(err, stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestStatus: 503 }));
  assert.equal(held.requiredVersion(err), '999.0.0', 'only a 404 says the version is not offered; a host error removes nothing');
  const real = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(real, '2.1.360');
  const k = await refresh(real, stand({ latest: null, passed: { version: '2.1.353' }, manifestStatus: 404 }));
  assert.deepEqual([k.why, k.version], [hf.WHY.NO_MANIFEST, '2.1.360'], 'CONTROL: the ask itself was not offered');
  assert.equal(held.requiredVersion(real), '2.1.360', 'with latest unreadable, an ask not offered yet is kept');
});

test('#10781 3b: a higher ask recorded while a refresh runs survives that refresh\'s drop', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  held.markRequired(r, '999.0.0');
  const s = stand({ latest: '2.1.362', passed: { version: '2.1.353' }, manifestStatus: 404 });
  const get = async (url, o) => {
    if (url.endsWith('/999.0.0/manifest.json')) held.markRequired(r, '999.1.0');   // a supervisor, mid-refresh
    return s.get(url, o);
  };
  const out = await refresh(r, { get });
  assert.deepEqual([out.why, out.version], [hf.WHY.NO_MANIFEST, '999.0.0'], 'CONTROL: the drop path was taken');
  assert.equal(held.requiredVersion(r), '999.1.0');
});

test('#10781 3b: a refresh removes an expired ask', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.353', versions: ['2.1.353'] });
  const f = path.join(r, 'required.json');
  fs.writeFileSync(f, JSON.stringify({ version: '2.1.360', at: new Date(Date.now() - 8 * 86400000).toISOString() }));
  const out = await refresh(r, stand({ latest: '2.1.362', passed: { version: '2.1.353' } }));
  assert.notEqual(out.why, hf.WHY.REQUIRED, 'CONTROL: the expired ask was not acted on');
  assert.equal(fs.existsSync(f), false);
});

test('#10781 4b: kick after the hold is turned on runs a fresh refresh, even while one that read it off is running', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  held.setOn(false, { root: r });
  let calls = 0;
  const get = async () => { calls++; return { ok: false, status: 404 }; };
  assert.equal(hf.kick(), null, 'CONTROL: before the timer starts, kick does nothing');
  const t = hf.start({ root: r, get, key: KEY, every: 2 ** 31 - 1 });
  try {
    await new Promise((d) => setTimeout(d, 20));   // the timer's own first pass runs and ends here, with the hold off
    assert.equal(calls, 0, 'CONTROL: with the hold off a pass fetches nothing, so any fetch below is the kick\'s');
    const first = t.once();   // the timer's pass: it reads the switch, off, before it is turned on
    held.setOn(true, { root: r });
    await hf.kick();
    await first;
    assert.ok(calls >= 1, 'turning it on during a pass that read it off fetched nothing');
  } finally { t.stop(); }
  assert.equal(hf.kick(), null, 'after stop, kick does nothing again');
  const after = calls;
  await new Promise((d) => setTimeout(d, 20));
  assert.equal(calls, after, 'nothing ran on after stop');
});

test('#10781 4b: a kick waiting on a running pass does nothing once the timer has stopped', { skip: HOLD_OFFERED }, async () => {
  const r = board({ current: '2.1.341', versions: ['2.1.341'] });
  held.setOn(false, { root: r });
  let calls = 0;
  const get = async () => { calls++; return { ok: false, status: 404 }; };
  const t = hf.start({ root: r, get, key: KEY, every: 2 ** 31 - 1 });
  const first = t.once();
  held.setOn(true, { root: r });
  const waiting = hf.kick();
  t.stop();
  await waiting;
  await first;
  await new Promise((d) => setTimeout(d, 20));   // past the timer's own first pass, which stop() must also cancel
  assert.equal(calls, 0, 'a refresh ran after the timer stopped');
});
