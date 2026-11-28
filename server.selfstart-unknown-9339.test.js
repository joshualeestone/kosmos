'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9339: a stopped agent's offline sentence promised "it starts itself" whenever its startup job was not PROVEN
 * missing, so a job Kosmos could not look at (create.jobPresence 'unknown': an unreadable launch file, a Task Scheduler
 * query that failed) was promised a self-start too. Only a job Kosmos saw ('yes') gets the promise; 'unknown' says
 * Kosmos could not tell; 'no' says neither.
 *
 * The answer jobPresence (and jobMissing, to agree with it) gives is set in the board child itself, the module the board
 * reads it through, so each arm asks the real server for the row and the platform's own job lookup decides nothing here.
 * Not pinned: a job that is unknown AND switched off; the switched-off sentence comes first there, as before this card. server.offline-nextmove
 * covers 'yes' and 'no' through a real job file.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');
const store = require('./engine/store');

const REPO = __dirname;

function stoppedRow(presence) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-9339-'));
  const profiles = nodePath.join(sb, 'data', store.APP, 'profiles');
  const launch = nodePath.join(sb, 'launch');
  fs.mkdirSync(profiles, { recursive: true });
  fs.mkdirSync(launch, { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'workers', 'quiet'), { recursive: true });
  fs.writeFileSync(nodePath.join(profiles, 'quiet.json'), JSON.stringify({ role: 'Researcher', displayName: 'Quiet' }));
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const script = `
    const http = require('node:http');
    const create = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'create.js'))});
    // every job question the board asks through create gets the same answer (jobMissing reads its own module's
    // jobPresence, not this export, so it is set to agree), and none reaches this machine's launchd, systemd or
    // Task Scheduler
    create.jobPresence = () => ${JSON.stringify(presence)};
    create.jobMissing = () => ${JSON.stringify(presence === 'no')};
    create.setRunner(() => ({ ok: true, stdout: '' }));
    require(${JSON.stringify(nodePath.join(REPO, 'engine', 'linuxjob.js'))}).setRunnerForTests(() => ({ ok: false, code: 1, stdout: '', because: 'test child: no real systemd' }));
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    srv.listen(0, '127.0.0.1', () => {
      http.get({ host: '127.0.0.1', port: srv.address().port, path: '/api/status' }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => {
          process.stdout.write(s);
          srv.close(); process.exit(0);
        });
      });
    });
  `;
  try {
    const out = execFileSync(process.execPath, [...require('./test-support/faketmux-win').childArgs(), '-e', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}${nodePath.delimiter}${process.env.PATH}`,
        AGENT_WORKFORCE_DRY_RUN: '1',
        AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
        AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
        AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
        AGENT_WORKFORCE_LAUNCH: launch,
        AGENT_WORKFORCE_SYSTEMD_DIR: nodePath.join(launch, 'systemd', 'user'),
        AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
      },
    });
    const row = (JSON.parse(out).agents || []).find((a) => a.sessionName === 'quiet');
    assert.ok(row, 'the stopped agent fell out of the roster');
    assert.equal(row.running, false);
    return row;
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
}

test('#9339: a job Kosmos could not look at is not promised a self-start, and the sentence says it could not tell', () => {
  const row = stoppedRow('unknown');
  assert.doesNotMatch(row.because, /starts itself when/,
    'a job Kosmos never saw is promised a self-start (the #9339 defect)');
  assert.match(row.because, /could not tell whether it is set to start itself/);
  assert.match(row.because, /if it stays off, look under AI Settings on its page/,
    'the person is told nothing to do next');
});

test('#9339 CONTROL: a job Kosmos saw still gets the promise, so the fix did not take it from everyone', () => {
  assert.match(stoppedRow('yes').because, /starts itself when this computer is on/);
});

test('#9339 CONTROL: no job gets neither the promise nor the could-not-tell sentence', () => {
  const because = stoppedRow('no').because;
  assert.doesNotMatch(because, /starts itself|could not tell/);
  assert.match(because, /nothing on this computer has a session for it/);
});
