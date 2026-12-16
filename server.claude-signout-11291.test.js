'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* kosmos#11291 through the real DELETE route on one sandboxed board: "Also sign Claude out" is the person's alone, signs out
   BEFORE the account is removed, and removes it only once Claude answers that it is signed out. Claude is a stand-in for
   both the status check and the logout; the real logout is never run. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;

function drive(steps) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-signout-11291-'));
  const home = nodePath.join(sb, 'home');
  const bin = nodePath.join(sb, 'bin');
  for (const d of [home, bin, nodePath.join(home, '.claude'), nodePath.join(home, '.claude-second')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const cfg = nodePath.join(home, '.claude.json');
  const signIn = JSON.stringify({ oauthAccount: { emailAddress: 'owner@example.com' }, keep: 1 });
  fs.writeFileSync(cfg, signIn);
  fs.writeFileSync(nodePath.join(home, '.claude-second', '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'second@example.com' } }));
  const script = `
    const http = require('node:http');
    const fs = require('node:fs');
    const sub = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'subscription.js'))});
    const so = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'claudesignout.js'))});
    const cfg = process.env.DEF_CFG;
    const listed = () => { try { return Boolean(JSON.parse(fs.readFileSync(cfg, 'utf8')).oauthAccount); } catch { return false; } };
    let signedIn = true, works = true, clears = false, logouts = 0, listedAtLogout = null, agents = [], agentsAfter = null;
    sub.setRunner(() => ({ stdout: JSON.stringify({ loggedIn: signedIn }), err: null }));
    so.setRunner(() => {
      logouts += 1; listedAtLogout = listed();
      if (works) signedIn = false;
      if (clears) fs.writeFileSync(cfg, JSON.stringify({ keep: 1 }));   // Claude's logout drops the account's details itself
      if (agentsAfter) agents = agentsAfter;
      return { err: null };
    });
    /* Agents on the main folder, as their launch files would say. */
    const create = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'create.js'))});
    const register = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'register.js'))});
    const realKnown = register.known, realJob = create.readJob;
    register.known = () => { const k = realKnown(); return { ...k, names: [...((k && k.names) || []), ...agents] }; };
    create.readJob = (n) => (agents.includes(n) ? { runner: 'claude', configDir: null } : realJob(n));
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    const DIR = process.env.DEF_DIR, SECOND = process.env.SECOND_DIR, SIGN_IN = process.env.SIGN_IN;
    const del = (body, headers) => new Promise((resolve) => {
      const data = JSON.stringify(body);
      const req = http.request({ host: '127.0.0.1', port: srv.address().port, path: '/api/accounts/claude', method: 'DELETE',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} 
          resolve({ code: res.statusCode, json: j, logouts, listedAtLogout, listed: listed(), signedIn }); });
      });
      req.on('error', (e) => resolve({ code: null, json: { error: String(e.message) } }));
      req.end(data);
    });
    const PERSON = { 'sec-fetch-site': 'same-origin' };
    const hidden = () => Boolean(require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accounts.js'))}).hiddenDefault());
    srv.listen(0, '127.0.0.1', async () => {
      const out = {};
      ${steps}
      process.stdout.write(JSON.stringify(out));
      srv.close(); process.exit(0);
    });
  `;
  return JSON.parse(execFileSync(process.execPath, [...require('./test-support/faketmux-win').childArgs(), '-e', script], {
    encoding: 'utf8', timeout: 60000,
    env: {
      ...process.env,
      PATH: `${bin}${nodePath.delimiter}${process.env.PATH}`,
      DEF_DIR: nodePath.join(home, '.claude'), SECOND_DIR: nodePath.join(home, '.claude-second'), DEF_CFG: cfg, SIGN_IN: signIn,
      AGENT_WORKFORCE_DRY_RUN: '1',
      AGENT_WORKFORCE_HOME: home,
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
    },
  }));
}

test('kosmos#11291: only the person, and only the main account, can sign Claude out', () => {
  const o = drive(`
    out.agent = await del({ dir: DIR, signOut: true }, { ...PERSON, 'x-kosmos-agent-token': 'a-token' });
    out.bodyToken = await del({ dir: DIR, signOut: true, token: 'a-token' }, PERSON);
    out.process = await del({ dir: DIR, signOut: true }, {});
    out.second = await del({ dir: SECOND, signOut: true }, PERSON);
  `);
  for (const k of ['agent', 'bodyToken', 'process']) {
    assert.equal(o[k].code, 403, k);
    assert.match(o[k].json.error, /only you can sign Claude out/, k);
    assert.equal(o[k].logouts, 0, k + ' ran a logout');
    assert.equal(o[k].listed, true, k + ' removed the account');
  }
  assert.deepEqual([o.second.code, o.second.logouts], [400, 0]);
  assert.match(o.second.json.error, /Only the main Claude account/);
});

test('kosmos#11291: without the choice nothing is signed out; with it, the sign-out comes first and the answer says so', () => {
  const o = drive(`
    out.plain = await del({ dir: DIR }, PERSON);
    fs.writeFileSync(cfg, SIGN_IN); require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accounts.js'))}).clearRemovedDefault();
    out.both = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.plain.code, o.plain.logouts, o.plain.signedIn, o.plain.json.signedOut], [200, 0, true, undefined]);
  assert.match(o.plain.json.because, /This does not sign Claude out/);
  assert.deepEqual([o.both.code, o.both.logouts, o.both.signedIn, o.both.listed, o.both.json.signedOut], [200, 1, false, false, true]);
  assert.equal(o.both.listedAtLogout, true, 'the account must still be listed while the sign-out runs');
  assert.match(o.both.json.because, /Claude is signed out on the computer running Kosmos too/);
  assert.doesNotMatch(o.both.json.because, /does not sign Claude out/);
});

test('kosmos#11291: a sign-out that did not happen leaves the account listed, and a second try works', () => {
  const o = drive(`
    works = false;
    out.failed = await del({ dir: DIR, signOut: true }, PERSON);
    works = true;
    out.again = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.failed.code, o.failed.listed, o.failed.json.signOut, o.failed.json.unlisted], [400, true, 'still', undefined]);
  assert.match(o.failed.json.error, /still signed in on this computer\. So this account was not removed\. To try again, press Remove and choose to sign Claude out once more/);
  assert.deepEqual([o.again.code, o.again.listed], [200, false]);
});

test('kosmos#11291: the removal is still remembered when the logout itself cleared the account\'s details', () => {
  const o = drive(`
    clears = true;
    out.gone = await del({ dir: DIR, signOut: true }, PERSON);
    fs.writeFileSync(cfg, SIGN_IN);      // signed in again outside Kosmos
    out.hidden = hidden();
  `);
  assert.deepEqual([o.gone.code, o.gone.listed, o.hidden], [200, false, true]);
});

test('kosmos#11291: with an agent on the main account nothing is signed out, and the refusal names it', () => {
  const o = drive(`
    agents = ['ada'];
    out.refused = await del({ dir: DIR, signOut: true }, PERSON);
    agents = [];
    out.control = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.refused.code, o.refused.logouts, o.refused.signedIn, o.refused.listed], [400, 0, true, true]);
  assert.deepEqual(o.refused.json.usedBy, ['ada']);
  assert.deepEqual([o.control.code, o.control.logouts], [200, 1], 'CONTROL: the same request with no agent signs out');
});

test('kosmos#11291: an agent put on the main folder during the sign-out is named in the answer', () => {
  const o = drive(`
    agentsAfter = ['ada'];
    out.r = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.r.code, o.r.listed, o.r.json.signedOut], [200, false, true]);
  assert.match(o.r.json.because, /ada is on the main Claude folder, so give it another Claude account\./);
});

test('kosmos#11291: a second try after an unconfirmed sign-out still remembers the removal; with nothing to remember, no promise', () => {
  const o = drive(`
    clears = true; works = false;        // the details went, the sign-in did not
    out.first = await del({ dir: DIR, signOut: true }, PERSON);
    works = true;
    out.second = await del({ dir: DIR, signOut: true }, PERSON);
    fs.writeFileSync(cfg, SIGN_IN);
    out.hidden = hidden();
    require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accounts.js'))}).clearRemovedDefault();
    fs.writeFileSync(cfg, JSON.stringify({ keep: 1 }));
    out.nobody = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.first.code, o.first.json.signOut, o.second.code, o.hidden], [400, 'still', 200, true]);
  assert.deepEqual([o.first.listed, o.first.json.unlisted], [false, true]);
  assert.match(o.first.json.error, /no longer lists it\. To finish signing out, run claude auth logout/);
  assert.doesNotMatch(o.first.json.error, /press Remove/);
  assert.match(o.second.json.because, /stays hidden until you press Show it/);
  assert.equal(o.nobody.code, 200);
  assert.doesNotMatch(o.nobody.json.because, /stays hidden/);
});

test('kosmos#11291: the Delete door signs out the same way', () => {
  const o = drive(`
    out.r = await del({ dir: DIR, remove: true, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.r.code, o.r.logouts, o.r.json.removed, o.r.json.signedOut, o.r.listed], [200, 1, true, true, false]);
  assert.match(o.r.json.because, /Claude is signed out on the computer running Kosmos too/);
});

test('kosmos#11291: a removal that fails after the sign-out says Claude is signed out, on both doors', () => {
  const o = drive(`
    const acc = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accounts.js'))});
    acc.forgetAccount = () => ({ ok: false, forgotten: false, because: 'stub: could not write' });
    acc.removeAccount = () => ({ ok: false, removed: false, because: 'stub: could not write' });
    out.plain = await del({ dir: DIR }, PERSON);
    out.forget = await del({ dir: DIR, signOut: true }, PERSON);
    out.remove = await del({ dir: DIR, remove: true, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.plain.code, o.plain.json.error, o.plain.json.signOut], [400, 'stub: could not write', undefined], 'CONTROL');
  for (const k of ['forget', 'remove']) {
    assert.deepEqual([o[k].code, o[k].json.signOut], [400, 'signed_out'], k);
    assert.equal(o[k].json.error, 'Claude is signed out, but this account was not removed from Kosmos: stub: could not write', k);
  }
});

test('kosmos#11291: something thrown after the sign-out still says Claude is signed out', () => {
  const o = drive(`
    const acc = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accounts.js'))});
    acc.forgetAccount = () => { throw new Error('stub'); };
    out.plain = await del({ dir: DIR }, PERSON);
    out.r = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.plain.code, o.plain.json.error], [400, 'we could not read that request'], 'CONTROL');
  assert.deepEqual([o.r.code, o.r.json.signOut], [400, 'signed_out']);
  assert.match(o.r.json.error, /^Claude is signed out, but something went wrong/);
});

test('kosmos#11291: details kept from an unconfirmed sign-out are not used once they are old', () => {
  const o = drive(`
    clears = true; works = false;
    out.first = await del({ dir: DIR, signOut: true }, PERSON);
    works = true;
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60 * 1000;
    out.late = await del({ dir: DIR, signOut: true }, PERSON);
    Date.now = realNow;
    fs.writeFileSync(cfg, SIGN_IN);
    out.hidden = hidden();
  `);
  assert.deepEqual([o.first.code, o.late.code, o.hidden], [400, 200, false]);
  assert.doesNotMatch(o.late.json.because, /stays hidden/);
});
