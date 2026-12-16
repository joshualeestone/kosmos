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
    const move = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accountmove.js'))});
    const cfg = process.env.DEF_CFG;
    const listed = () => { try { return Boolean(JSON.parse(fs.readFileSync(cfg, 'utf8')).oauthAccount); } catch { return false; } };
    let signedIn = true, works = true, clears = false, logouts = 0, listedAtLogout = null, moving = false, movesAfter = false;
    sub.setRunner(() => ({ stdout: JSON.stringify({ loggedIn: signedIn }), err: null }));
    so.setRunner(() => {
      logouts += 1; listedAtLogout = listed();
      if (works) signedIn = false;
      if (clears) fs.writeFileSync(cfg, JSON.stringify({ keep: 1 }));   // Claude's logout drops the account's details itself
      if (movesAfter) moving = true;
      return { err: null };
    });
    move.busy = () => moving;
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
    assert.ok(o[k].code === 403 || o[k].code === 401, k + ' was answered ' + o[k].code);
    assert.equal(o[k].logouts, 0, k + ' ran a logout');
    assert.equal(o[k].listed, true, k + ' removed the account');
  }
  assert.equal(o.process.code, 403);
  assert.match(o.process.json.error, /only you can sign Claude out/);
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
  assert.deepEqual([o.failed.code, o.failed.listed, o.failed.json.signOut], [400, true, 'still']);
  assert.match(o.failed.json.error, /still signed in on this computer\. So this account was not removed\. Try again/);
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

test('kosmos#11291: an account move that started during the sign-out still stops the removal, and the answer says both', () => {
  const o = drive(`
    movesAfter = true;
    out.r = await del({ dir: DIR, signOut: true }, PERSON);
  `);
  assert.deepEqual([o.r.code, o.r.listed, o.r.json.signOut], [400, true, 'signed_out']);
  assert.match(o.r.json.error, /Claude is signed out, but this account was not removed from Kosmos, because an account move started/);
});
