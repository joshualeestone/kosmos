'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11291: "signed out" is said only when Claude itself answers that it is not signed in. Claude is a stand-in
   throughout; the real logout is never run. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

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

test('kosmos#11291: a Claude Code that could not be started was not asked; one that ran and failed was', async () => {
  for (const code of ['EACCES', 'EINVAL']) {
    claude([silent], { err: Object.assign(new Error('x'), { code }) });
    const r = await so.signOutMain();
    assert.equal(r.state, 'refused', code);
    assert.match(r.because, /could not start Claude Code/, code);
  }
  claude([silent], { err: Object.assign(new Error('x'), { code: 1 }) });
  assert.equal((await so.signOutMain()).state, 'unknown', 'CONTROL: it ran, so it may have signed out');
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

test('kosmos#11291: with no stand-in, a test never reaches Claude at all', async () => {
  let checks = 0;
  sub.setRunner(() => { checks += 1; return said(true); });
  const r = await so.signOutMain();
  assert.deepEqual([r.state, checks], ['refused', 0]);
});

/* Only the question is asked here, in a child process, never the sign-out itself. */
test('kosmos#11291: only a board started for real, on this account\'s own home and data, may run the real logout', () => {
  const ask = (extra, live = true) => {
    const e = { ...process.env, HOME: os.userInfo().homedir, USERPROFILE: os.userInfo().homedir };
    for (const k of Object.keys(e)) if (/^(NODE_TEST_CONTEXT|AGENT_WORKFORCE_.*|KOSMOS_.*)$/i.test(k)) delete e[k];
    const script = `${live ? `require(${JSON.stringify(path.join(__dirname, 'live-execution.js'))}).allowLiveExecution();` : ''}
      process.stdout.write(String(require(${JSON.stringify(path.join(__dirname, 'claudesignout.js'))}).mayRunForReal()));`;
    return execFileSync(process.execPath, ['-e', script], { encoding: 'utf8', env: { ...e, ...extra } });
  };
  assert.equal(ask({}), 'true', 'CONTROL: the product itself may');
  assert.equal(ask({}, false), 'false', 'not started for real');
  for (const [why, extra] of Object.entries({
    'its own data folder and the real home': { AGENT_WORKFORCE_DATA: path.join(SANDBOX, 'data') },
    'its own home': { AGENT_WORKFORCE_HOME: SANDBOX },
    'a changed HOME': { HOME: SANDBOX, USERPROFILE: SANDBOX },
    'a home that does not exist': { AGENT_WORKFORCE_HOME: path.join(SANDBOX, 'nowhere') },
    'its own Claude config': { AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(SANDBOX, 'c.json') },
    'a dry run': { AGENT_WORKFORCE_DRY_RUN: '1' },
    'the test runner': { NODE_TEST_CONTEXT: 'child-v8' },
  })) assert.equal(ask(extra), 'false', why);
});
