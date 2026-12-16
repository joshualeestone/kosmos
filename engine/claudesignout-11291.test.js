'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11291: "signed out" is said only when Claude itself answers that it is not signed in. Claude is a stand-in
   throughout; the real logout is never run. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-signout-11291-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
const sub = require('./subscription');
const so = require('./claudesignout');

const said = (loggedIn) => ({ stdout: JSON.stringify({ loggedIn }), err: null });
const silent = { stdout: '', err: Object.assign(new Error('x'), { killed: true }) };
/* `answers`: what the status check says, in order. `logout`: what the logout run gives back. */
function claude(answers, logout = { err: null }) {
  const seen = { logouts: [], checks: 0 };
  sub.setRunner(() => { const a = answers[Math.min(seen.checks, answers.length - 1)]; seen.checks += 1; return a; });
  so.setRunner((env) => { seen.logouts.push(env); if (logout instanceof Error) throw logout; return logout; });
  return seen;
}
test.afterEach(() => { sub.setRunner(null); so.setRunner(null); });

test('kosmos#11291: signed out is said when Claude answers that it is', async () => {
  const seen = claude([said(true), said(false)]);
  const r = await so.signOutMain();
  assert.deepEqual([r.state, r.already, seen.logouts.length], ['signed_out', false, 1]);
});

test('kosmos#11291: a logout that ends without an error is not believed on its own', async () => {
  claude([said(true), said(true)]);
  assert.equal((await so.signOutMain()).state, 'still');
});

test('kosmos#11291: a logout that ends with an error but did sign out is signed out', async () => {
  claude([said(true), said(false)], { err: Object.assign(new Error('x'), { code: 1 }) });
  assert.equal((await so.signOutMain()).state, 'signed_out');
});

test('kosmos#11291: no answer afterwards is said as not known, never as signed out', async () => {
  claude([said(true), silent]);
  assert.equal((await so.signOutMain()).state, 'unknown');
  claude([said(true), silent], new Error('boom'));
  assert.equal((await so.signOutMain()).state, 'unknown', 'a thrown run too');
});

test('kosmos#11291: already signed out runs no logout; not knowing beforehand still does', async () => {
  let seen = claude([said(false)]);
  let r = await so.signOutMain();
  assert.deepEqual([r.state, r.already, seen.logouts.length], ['signed_out', true, 0]);
  seen = claude([silent, said(false)]);
  r = await so.signOutMain();
  assert.deepEqual([r.state, r.already, seen.logouts.length], ['signed_out', false, 1]);
});

test('kosmos#11291: no Claude Code on the computer is said, and nothing is claimed', async () => {
  claude([silent], { err: Object.assign(new Error('x'), { code: 'ENOENT' }) });
  const r = await so.signOutMain();
  assert.equal(r.state, 'refused');
  assert.match(r.because, /could not find Claude Code/);
});

test('kosmos#11291: it is the main folder that is signed out, whatever folder this process runs under', async () => {
  const had = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'another-account');
  try {
    const seen = claude([said(true), said(false)]);
    await so.signOutMain();
    assert.equal('CLAUDE_CONFIG_DIR' in seen.logouts[0], false);
  } finally { if (had === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = had; }
});

test('kosmos#11291: two presses run one logout', async () => {
  const seen = claude([said(true), said(false)]);
  const [a, b] = await Promise.all([so.signOutMain(), so.signOutMain()]);
  assert.equal(seen.logouts.length, 1);
  assert.deepEqual(a, b);
});

test('kosmos#11291: a board on a test folder never signs the real Claude out', async () => {
  let checks = 0;
  sub.setRunner(() => { checks += 1; return said(true); });   // and no stand-in for the logout
  const r = await so.signOutMain();
  assert.deepEqual([r.state, checks], ['refused', 0]);
  const ctx = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;                       // the folder alone is enough, without the test runner's mark
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'no-such-claude');   // if the guard fails, nothing real can run
  try { const r2 = await so.signOutMain(); assert.equal(r2.state, 'refused'); assert.match(r2.because, /test folder/); }
  finally { if (ctx !== undefined) process.env.NODE_TEST_CONTEXT = ctx; delete process.env.AGENT_WORKFORCE_CLAUDE_BIN; }
});

test('kosmos#11291: a changed HOME alone is refused too: the real Keychain could still be behind it', async () => {
  const had = { ctx: process.env.NODE_TEST_CONTEXT, home: process.env.HOME, prof: process.env.USERPROFILE, kos: process.env.AGENT_WORKFORCE_HOME };
  const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  sub.setRunner(() => said(true));
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'no-such-claude');   // if the guard fails, nothing real can run
  delete process.env.NODE_TEST_CONTEXT; delete process.env.AGENT_WORKFORCE_HOME;
  process.env.HOME = SANDBOX; process.env.USERPROFILE = SANDBOX;
  try { const r = await so.signOutMain(); assert.equal(r.state, 'refused'); assert.match(r.because, /test folder/); }
  finally { put('NODE_TEST_CONTEXT', had.ctx); put('HOME', had.home); put('USERPROFILE', had.prof); put('AGENT_WORKFORCE_HOME', had.kos); delete process.env.AGENT_WORKFORCE_CLAUDE_BIN; }
});
