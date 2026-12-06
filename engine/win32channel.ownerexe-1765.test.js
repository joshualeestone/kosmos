'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1765 item 1: the owner check runs as a small native program (tools/windows/owner/KosmosPipeOwner.cs,
 * shipped as <zip>\bin\kosmos-pipe-owner.exe) instead of Windows PowerShell, for the same answer in about a
 * fifth of the time. Where it is not (an older folder, a checkout that never built it), PowerShell runs as
 * before. The finder runs everywhere; the real checks are Windows-only.
 *
 *   node --test engine/win32channel.ownerexe-1765.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'woe1765-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const channel = require('./win32channel');

const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'asks Windows about a real named pipe' };
const REPO_EXE = path.join(__dirname, '..', 'tools', 'windows', 'owner', channel.OWNER_EXE);
const NEEDS_EXE = { skip: (process.platform !== 'win32' && 'Windows only') || (!fs.existsSync(REPO_EXE) && 'the native check is not built here') };

test('the finder takes the layout it is in: the zip\'s bin beside app, or a checkout\'s own copy, never a guess', () => {
  const zipDir = path.resolve(SANDBOX, 'Kosmos', 'app', 'engine');
  const zipRoot = path.resolve(zipDir, '..', '..');
  const zipExe = path.join(zipRoot, 'bin', channel.OWNER_EXE);
  const shape = (p) => p === path.join(zipRoot, 'Kosmos.exe') || p === path.join(zipRoot, 'runtime', 'node.exe');
  assert.equal(channel.ownerExePath({ dir: zipDir, exists: (p) => shape(p) || p === path.resolve(zipExe) }), path.resolve(zipExe), 'the shipped layout');
  assert.equal(channel.ownerExePath({ dir: zipDir, exists: (p) => shape(p) }), null, 'shipped without it: PowerShell runs');
  // Review 2: a folder named app is not enough; without Kosmos.exe and its runtime beside it, it is a checkout.
  assert.equal(channel.ownerExePath({ dir: zipDir, exists: (p) => p === path.resolve(zipExe) }), null, 'named app, not shaped like the zip');
  // Review 1: a checkout at C:\kosmos never looks in C:\bin, which another account could have made.
  const coDir = path.resolve(SANDBOX, 'kosmos', 'engine');   // review 5: an absolute path, not a drive-relative one
  const coOutside = path.join(coDir, '..', '..', 'bin', channel.OWNER_EXE);
  const coOwn = path.join(coDir, '..', 'tools', 'windows', 'owner', channel.OWNER_EXE);
  assert.equal(channel.ownerExePath({ dir: coDir, exists: (p) => p === coOutside || p === coOwn }), coOwn, 'its own copy, not the one outside it');
  assert.equal(channel.ownerExePath({ dir: coDir, exists: (p) => p === coOutside }), null, 'a bin outside the checkout never counts');
  if (process.platform === 'win32') {
    // A checkout cloned to C:\app: the zip's shape is checked, and a drive root is never a zip root.
    const atRoot = 'C:\\app\\engine';
    const everything = () => true;
    assert.equal(channel.ownerExePath({ dir: atRoot, exists: everything }), path.join(atRoot, '..', 'tools', 'windows', 'owner', channel.OWNER_EXE), 'C:\\app is a checkout, never the zip');
  }
});

let seq = 0;
const open = [];
test.after(() => { for (const s of open) { try { s.close(); } catch { /* gone */ } } });
async function pipeOfMine() {
  seq += 1;
  const addr = '\\\\.\\pipe\\kosmos-test-ownerexe-' + process.pid + '-' + seq;
  const srv = net.createServer((s) => { s.on('error', () => {}); s.end(); });
  await new Promise((res) => srv.listen(addr, res));
  open.push(srv);
  return addr;
}
async function timed(fn) { const t0 = process.hrtime.bigint(); const v = await fn(); return { v, ms: Number(process.hrtime.bigint() - t0) / 1e6 }; }

test('the native check and Windows PowerShell give the same answer, and the native one is faster', NEEDS_EXE, async () => {
  const addr = await pipeOfMine();
  const nat = []; const ps = [];
  for (let i = 0; i < 3; i += 1) {
    nat.push(await timed(() => channel.serverOwnerOf(addr, 7000, null, { ownerExe: REPO_EXE })));
    ps.push(await timed(() => channel.serverOwnerOf(addr, 7000, null, { ownerExe: null })));
  }
  for (const r of nat.concat(ps)) assert.match(r.v.owner, /^S-1-5-/);
  assert.deepEqual(nat[0].v, ps[0].v, 'the same owner and account');
  assert.equal(channel.ownerRefusal(nat[0].v), null, 'a pipe this account made is its own');
  const best = (xs) => Math.min(...xs.map((x) => x.ms));
  assert.ok(best(nat) < best(ps), 'native ' + best(nat).toFixed(0) + ' ms against PowerShell ' + best(ps).toFixed(0) + ' ms');
});

test('a native check that is missing writes nothing and says so', WINDOWS_ONLY, async () => {
  const addr = await pipeOfMine();
  const got = [];
  const sq = net.createServer((s) => { s.on('error', () => {}); s.on('data', (c) => got.push(String(c))); });
  const sqAddr = addr + '-sq';
  await new Promise((res) => sq.listen(sqAddr, res));
  open.push(sq);
  const r = await new Promise((resolve) => channel.clientMain('noexe', 'hello', {
    pipe: sqAddr, timeoutMs: 2000, ownerExe: path.join(SANDBOX, 'nowhere', channel.OWNER_EXE), onDone: resolve,
  }));
  assert.equal(r.ok, false);
  assert.notEqual(r.unsure, true);
  assert.match(r.because, /could not find its owner check program/);
  await new Promise((res) => setTimeout(res, 100));
  assert.deepEqual(got, []);
});

test('the native check words a failure as the PowerShell one did (a pipe nobody opened)', NEEDS_EXE, async () => {
  await assert.rejects(channel.serverOwnerOf('\\\\.\\pipe\\kosmos-test-nobody-' + process.pid, 1500, null, { ownerExe: REPO_EXE }),
    // Review 1: the detail proves the sentence came from the program's own words, not from node killing a hang.
    (e) => /did not say in time|closed before Windows could say/.test(e.message) && /^(TimeoutException|IOException|FileNotFoundException):/.test(String(e.detail)));
});

test('Windows refusing to start the check (here: a file that is not a program) is said in its own words', WINDOWS_ONLY, async () => {
  const bad = path.join(SANDBOX, 'bad-' + process.pid, channel.OWNER_EXE);
  fs.mkdirSync(path.dirname(bad), { recursive: true });
  fs.writeFileSync(bad, 'not a program');
  const addr = await pipeOfMine();
  const e = await channel.serverOwnerOf(addr, 3000, null, { ownerExe: bad }).then(() => null, (x) => x);
  assert.ok(e, 'the check must not pass');
  assert.match(e.message, /would not start Kosmos's owner check program/);
  assert.match(String(e.detail), /^starting kosmos-pipe-owner\.exe failed \(/);
  const r = await new Promise((resolve) => channel.clientMain('badexe', 'hello', { pipe: addr, timeoutMs: 2000, ownerExe: bad, onDone: resolve }));
  assert.equal(r.ok, false);
  assert.notEqual(r.unsure, true);
  assert.match(r.because, /would not start Kosmos's owner check program/);
  assert.ok(!/spawn|UNKNOWN|EPERM/.test(r.because), 'node\'s own words never reach the person: ' + r.because);
});

test('half the zip\'s shape is not the shape: Kosmos.exe alone, or the runtime alone, is a checkout', () => {
  const zipDir = path.resolve(SANDBOX, 'Half', 'app', 'engine');
  const root = path.resolve(zipDir, '..', '..');
  const exe = path.resolve(root, 'bin', channel.OWNER_EXE);
  for (const only of [path.join(root, 'Kosmos.exe'), path.join(root, 'runtime', 'node.exe')]) {
    assert.equal(channel.ownerExePath({ dir: zipDir, exists: (p) => p === only || p === exe }), null, 'only ' + only);
  }
});

test('a refusal that comes back through the callback (EACCES) is worded the same as a thrown one', WINDOWS_ONLY, async () => {
  const cp = require('node:child_process');
  const real = cp.execFile;
  cp.execFile = (file, args, opts, cb) => { setImmediate(() => cb(Object.assign(new Error('denied'), { code: 'EACCES' }), '', '')); return { kill() {} }; };
  let e;
  try { e = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-eacces`, 3000, null, { ownerExe: REPO_EXE }).then(() => null, (x) => x); }
  finally { cp.execFile = real; }
  assert.ok(e);
  assert.match(e.message, /would not start Kosmos's owner check program/);
  assert.equal(e.detail, 'starting kosmos-pipe-owner.exe failed (EACCES)');
});

test('an exe the finder saw that is gone when started falls back to PowerShell for that delivery', NEEDS_EXE, async () => {
  const cp = require('node:child_process');
  const real = cp.execFile;
  const seen = [];
  cp.execFile = (file, args, opts, cb) => {
    seen.push(path.basename(file).toLowerCase());
    if (seen.length === 1) { setImmediate(() => cb(Object.assign(new Error('gone'), { code: 'ENOENT' }), '', '')); return { kill() {} }; }
    setImmediate(() => cb(null, '{"owner":"S-1-5-21-1-2-3-1001","me":"S-1-5-21-1-2-3-1001"}', '')); return { kill() {} };
  };
  let r;
  try { r = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-vanish`, 3000, null); }   // no ownerExe: the finder's choice
  finally { cp.execFile = real; }
  assert.equal(seen[0], channel.OWNER_EXE, 'the native one was tried first (the repo copy is built here)');
  assert.equal(seen[1], 'powershell.exe', 'then PowerShell');
  assert.equal(r.owner, 'S-1-5-21-1-2-3-1001');
});

test('a found check Windows will not start falls back to PowerShell; a named one is refused', NEEDS_EXE, async () => {
  const cp = require('node:child_process');
  const real = cp.execFile;
  const seen = [];
  cp.execFile = (file, args, opts, cb) => {
    seen.push(path.basename(file).toLowerCase());
    if (path.basename(file).toLowerCase() === channel.OWNER_EXE) { setImmediate(() => cb(Object.assign(new Error('blocked'), { code: 'EPERM' }), '', '')); return { kill() {} }; }
    setImmediate(() => cb(null, '{"owner":"S-1-5-21-1-2-3-1001","me":"S-1-5-21-1-2-3-1001"}', '')); return { kill() {} };
  };
  let found; let namedErr;
  try {
    found = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-policy`, 3000, null);
    namedErr = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-policy`, 3000, null, { ownerExe: REPO_EXE }).then(() => null, (x) => x);
  } finally { cp.execFile = real; }
  assert.equal(found.owner, 'S-1-5-21-1-2-3-1001', 'the found one fell back');
  assert.deepEqual(seen.slice(0, 2), [channel.OWNER_EXE, 'powershell.exe']);
  assert.match(String(namedErr && namedErr.message), /would not start Kosmos's owner check program/);
});

test('review 6: a block that node THROWS (as a real policy block does) falls back to PowerShell too', NEEDS_EXE, async () => {
  const cp = require('node:child_process');
  const real = cp.execFile;
  const seen = [];
  cp.execFile = (file, args, opts, cb) => {
    seen.push(path.basename(file).toLowerCase());
    if (path.basename(file).toLowerCase() === channel.OWNER_EXE) throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' });
    setImmediate(() => cb(null, '{"owner":"S-1-5-21-1-2-3-1001","me":"S-1-5-21-1-2-3-1001"}', '')); return { kill() {} };
  };
  let found; let namedErr;
  try {
    found = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-thrown`, 3000, null);
    namedErr = await channel.serverOwnerOf(String.raw`\\.\pipe\kosmos-test-thrown`, 3000, null, { ownerExe: REPO_EXE }).then(() => null, (x) => x);
  } finally { cp.execFile = real; }
  assert.equal(found.owner, 'S-1-5-21-1-2-3-1001');
  assert.deepEqual(seen.slice(0, 2), [channel.OWNER_EXE, 'powershell.exe']);
  assert.match(String(namedErr && namedErr.message), /would not start Kosmos's owner check program/);
  assert.ok(!/UNKNOWN|spawn/.test(namedErr.message), 'node\'s words stay in the detail');
});

test('review 7: a delivery with no ownerExe of its own (production) runs the native check first', NEEDS_EXE, async () => {
  const cp = require('node:child_process');
  const real = cp.execFile;
  const seen = [];
  cp.execFile = (file, args, opts, cb) => {
    seen.push(path.basename(file).toLowerCase());
    setImmediate(() => cb(null, '{"owner":"S-1-5-21-1-2-3-1001","me":"S-1-5-21-1-2-3-1002"}', '')); return { kill() {} };
  };
  let r;
  const addr = await pipeOfMine();
  try {
    // A deliberately foreign owner, so the delivery stops at the check and nothing is written.
    r = await new Promise((resolve) => channel.clientMain('defaultroute', 'hello', { pipe: addr, timeoutMs: 2000, onDone: resolve }));
  } finally { cp.execFile = real; }
  assert.equal(seen[0], channel.OWNER_EXE, 'the native check ran: ' + seen.join(','));
  assert.equal(r.ok, false);
});
