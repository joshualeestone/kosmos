'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11281: a Kosmos made by a restore does not open on the first-run welcome. The worlds are made by the real
   createWorld and prepareRestoreWorld, and the answer is read in a child that has that world open, as a board has. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'firstrun-restored-'));
process.env.AGENT_WORKFORCE_DATA = BASE;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(BASE, 'launch-jobs');
process.env.AGENT_WORKFORCE_WORKERS = path.join(BASE, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(BASE, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(BASE, 'claude.json');
const worlds = require('./worlds');
const restoreworld = require('./restoreworld');

const NOW = Date.UTC(2026, 11, 16, 17, 2);
const baseRoot = path.join(BASE, 'Kosmos');
fs.mkdirSync(baseRoot, { recursive: true });
/* firstrun.seen() and where it looked, as a board with `world` open answers it. */
const ask = (world, then = '') => {
  const env = worlds.applyWorldEnv({ ...process.env }, baseRoot, world);
  return JSON.parse(execFileSync(process.execPath, ['-e',
    `const f = require(${JSON.stringify(path.join(__dirname, 'firstrun.js'))}); ${then}; console.log(JSON.stringify({ ...f.seen(), root: require(${JSON.stringify(path.join(__dirname, 'store.js'))}).ROOT }));`],
  { env, encoding: 'utf8' }));
};
const restore = () => {
  const r = restoreworld.prepareRestoreWorld(baseRoot, { member: 'Sam', now: NOW });
  assert.equal(r.ok, true, r.because);
  return r;
};

test('#11281: a restored Kosmos counts as set up, from the day it was restored; a new one does not', () => {
  const fresh = worlds.createWorld(baseRoot, 'Second');
  const f = ask(fresh);
  assert.equal(path.dirname(f.root), worlds.worldBaseDir(baseRoot, fresh), 'the child has that Kosmos open');
  assert.deepEqual([f.known, f.done], [true, false], 'a new, empty Kosmos still opens on the welcome');
  const r = restore();
  const a = ask(r.world);
  assert.equal(path.dirname(a.root), r.dir, 'the child has the restored Kosmos open');
  assert.deepEqual([a.known, a.done, a.at], [true, true, new Date(NOW).toISOString()]);
  assert.equal(fs.existsSync(path.join(a.root, 'first-run.json')), false, 'asking writes nothing');
});

test('#11281: the mark counts whatever it holds, and only when it is a file', () => {
  const r = restore();
  const mark = path.join(r.dir, restoreworld.RESTORED_MARK);
  fs.writeFileSync(mark, 'not json');
  const a = ask(r.world);
  assert.deepEqual([a.known, a.done, a.at], [true, true, undefined]);
  fs.rmSync(mark);
  fs.mkdirSync(mark);
  assert.equal(ask(r.world).done, false);
});

test('#11281: finishing setup in a restored Kosmos is still saved, and then that answer is the one read', () => {
  const r = restore();
  const a = ask(r.world, 'f.complete()');
  assert.equal(a.done, true);
  assert.notEqual(a.at, new Date(NOW).toISOString());
});

test('#11281: a restored Kosmos arms its own setup guide at start, as finishing the welcome did; a new one waits for the welcome', () => {
  const arm = (world) => {
    const env = worlds.applyWorldEnv({ ...process.env }, baseRoot, world);
    return JSON.parse(execFileSync(process.execPath, ['-e',
      `const f = require(${JSON.stringify(path.join(__dirname, 'firstrun.js'))}); console.log(JSON.stringify(require(${JSON.stringify(path.join(__dirname, 'setup-assistant.js'))}).armExistingInstall({ firstRunSeen: f.seen })));`],
    { env, encoding: 'utf8' }));
  };
  assert.deepEqual(arm(restore().world), { armed: true });
  assert.deepEqual(arm(worlds.createWorld(baseRoot, 'Third')), { armed: false, reason: 'first run not finished' });
});
