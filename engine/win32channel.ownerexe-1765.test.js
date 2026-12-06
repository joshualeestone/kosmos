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

test('the finder looks beside the installed app first, then in a source checkout, else none', () => {
  const dir = path.join('C:', 'K', 'app', 'engine');
  const zip = path.join(dir, '..', '..', 'bin', channel.OWNER_EXE);
  const src = path.join(dir, '..', 'tools', 'windows', 'owner', channel.OWNER_EXE);
  assert.equal(channel.ownerExePath({ dir, exists: (p) => p === zip || p === src }), zip, 'the shipped one wins');
  assert.equal(channel.ownerExePath({ dir, exists: (p) => p === src }), src);
  assert.equal(channel.ownerExePath({ dir, exists: () => false }), null, 'none: PowerShell runs');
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
    (e) => /did not say in time|closed before Windows could say/.test(e.message));
});
