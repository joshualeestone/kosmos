'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* kosmos#10943, through the real routes on one sandboxed board: remove the default Claude account, a Claude session
   writes the same sign-in back, GET /api/accounts keeps it hidden and reports it as hidden, POST
   /api/accounts/claude/default/show brings it back. Josh, 12-12: "when we hit disconnect on my Claude account, it
   won't go away." */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;

test('kosmos#10943 routes: removed default stays hidden through a write-back until Show it', () => {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-defremoved-10943-'));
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
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    const call = (method, path, body) => new Promise((resolve) => {
      const data = body ? JSON.stringify(body) : '';
      const req = http.request({ host: '127.0.0.1', port: srv.address().port, path, method,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ code: res.statusCode, json: j }); });
      });
      req.on('error', (e) => resolve({ code: null, json: { error: String(e.message) } }));
      req.end(data);
    });
    const brief = (r) => ({ code: r.code, emails: ((r.json && r.json.accounts) || []).filter((a) => a.provider === 'anthropic').map((a) => (a.isDefault ? 'D:' : '') + a.email), hidden: (r.json && r.json.claudeDefaultHidden) || null });
    srv.listen(0, '127.0.0.1', async () => {
      const out = {};
      out.before = brief(await call('GET', '/api/accounts'));
      out.del = await call('DELETE', '/api/accounts/claude', { dir: process.env.DEF_DIR });
      out.afterRemove = brief(await call('GET', '/api/accounts'));
      fs.writeFileSync(process.env.DEF_CFG, process.env.SIGN_IN);   // a Claude session writes its sign-in back
      out.writtenBack = brief(await call('GET', '/api/accounts'));
      out.show = await call('POST', '/api/accounts/claude/default/show');
      out.afterShow = brief(await call('GET', '/api/accounts'));
      process.stdout.write(JSON.stringify(out));
      srv.close(); process.exit(0);
    });
  `;
  const raw = execFileSync(process.execPath, [...require('./test-support/faketmux-win').childArgs(), '-e', script], {   // kosmos#10913: fake tmux's reads on Windows
    encoding: 'utf8', timeout: 60000,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      DEF_DIR: nodePath.join(home, '.claude'), DEF_CFG: cfg, SIGN_IN: signIn,
      AGENT_WORKFORCE_DRY_RUN: '1',
      AGENT_WORKFORCE_HOME: home,
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
    },
  });
  const o = JSON.parse(raw);
  assert.deepEqual(o.before.emails, ['D:owner@example.com', 'second@example.com'], 'CONTROL: both rows listed first');
  assert.equal(o.before.hidden, null);
  assert.equal(o.del.code, 200, JSON.stringify(o.del.json));
  assert.equal(o.del.json.forgotten, true);
  assert.deepEqual(o.afterRemove.emails, ['second@example.com']);
  assert.equal(o.afterRemove.hidden, null, 'nothing signed in behind the removal: nothing hidden, no Show it');
  assert.deepEqual(o.writtenBack.emails, ['second@example.com'], 'the written-back sign-in stays hidden');
  assert.equal(o.writtenBack.hidden && o.writtenBack.hidden.email, 'owner@example.com', 'and is reported as hidden, for Show it');
  assert.equal(o.show.code, 200);
  assert.equal(o.show.json.ok, true);
  assert.deepEqual(o.afterShow.emails, ['D:owner@example.com', 'second@example.com'], 'Show it brings it back');
  assert.equal(o.afterShow.hidden, null);
  assert.ok(JSON.parse(fs.readFileSync(cfg, 'utf8')).keep === 1, 'the rest of the Claude config is untouched');
});

/* kosmos#10943 review 5: the Claude DELETE route refuses to remove the default while an account move runs, and while an
   agent moved off it still runs on it; the sign-in stays. Driven through the real route, with only the two module
   reads it consults stood in (accountmove.busy, and accountmoving's notes and session judgement). CONTROL: with both
   clear, the same request removes it. */
test('kosmos#10943 review 5: no removal of the default while a move runs or a moved agent still runs on it', () => {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-defmoving-10943-'));
  const home = nodePath.join(sb, 'home');
  const bin = nodePath.join(sb, 'bin');
  for (const d of [home, bin, nodePath.join(home, '.claude')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const cfg = nodePath.join(home, '.claude.json');
  fs.writeFileSync(cfg, JSON.stringify({ oauthAccount: { emailAddress: 'owner@example.com' } }));
  const script = `
    const http = require('node:http');
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const mover = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accountmove.js'))});
    const am = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'accountmoving.js'))});
    const srv = app.server || app;
    const call = (method, path, body) => new Promise((resolve) => {
      const data = body ? JSON.stringify(body) : '';
      const req = http.request({ host: '127.0.0.1', port: srv.address().port, path, method,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ code: res.statusCode, json: j }); });
      });
      req.on('error', (e) => resolve({ code: null, json: { error: String(e.message) } }));
      req.end(data);
    });
    const del = () => call('DELETE', '/api/accounts/claude', { dir: process.env.DEF_DIR });
    srv.listen(0, '127.0.0.1', async () => {
      const out = {};
      const realBusy = mover.busy, realNotes = am.notes, realMoving = am.isMoving;
      mover.busy = () => true;
      out.busy = await del();
      mover.busy = realBusy;
      am.notes = () => ({ ada: { started: 1, from: null } });
      am.isMoving = () => true;
      out.moving = await del();
      am.notes = realNotes; am.isMoving = realMoving;
      out.signedInAfterRefusals = require('node:fs').readFileSync(process.env.DEF_CFG, 'utf8').includes('owner@example.com');
      out.control = await del();
      process.stdout.write(JSON.stringify(out));
      srv.close(); process.exit(0);
    });
  `;
  const raw = execFileSync(process.execPath, [...require('./test-support/faketmux-win').childArgs(), '-e', script], {   // kosmos#10913: fake tmux's reads on Windows
    encoding: 'utf8', timeout: 60000,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      DEF_DIR: nodePath.join(home, '.claude'), DEF_CFG: cfg,
      AGENT_WORKFORCE_DRY_RUN: '1',
      AGENT_WORKFORCE_HOME: home,
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
    },
  });
  const o = JSON.parse(raw);
  assert.equal(o.busy.code, 400, JSON.stringify(o.busy.json));
  assert.equal(o.busy.json.moveRunning, true);
  assert.equal(o.moving.code, 400, JSON.stringify(o.moving.json));
  assert.deepEqual(o.moving.json.stillMoving, ['ada']);
  assert.match(o.moving.json.error, /^ada was moved to another account but is still running on this one/);
  assert.equal(o.signedInAfterRefusals, true, 'a refusal must leave the sign-in in place');
  assert.equal(o.control.code, 200, 'CONTROL: with no move and no moved agent, the same request removes it: ' + JSON.stringify(o.control.json));
});
