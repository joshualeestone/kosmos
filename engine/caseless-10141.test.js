'use strict';
/**
 * kosmos#10141 (Splinter, 2026-12-05): an agent's name matches without regard to capitals on every platform, removed
 * agents included. A Mac's and Windows' disks forgave it already; Linux's did not, so "Leo" for a removed "leo" read as
 * "no agent" there, and "leo" could be made beside an adopted "Leo". These checks do not lean on the disk: they hold the
 * same on a case-sensitive one (Linux CI) and on this Mac.
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'caseless-10141-'));
// Each root by name (fixture-discipline.test.js reads these lines as text).
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(SANDBOX, 'systemd-user');
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = nodePath.join(SANDBOX, 'config-root');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const create = require('./create');
const remove = require('./remove');

const removed = (names) => {
  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(remove.REMOVED_FILE, JSON.stringify(names.map((name) => ({ name }))));
};
test.afterEach(() => { fs.rmSync(remove.REMOVED_FILE, { force: true }); });

test('kosmos#10141: a removed agent is removed in any capitals, both ways round', () => {
  removed(['leo', 'Ada']);
  assert.equal(remove.isRemoved('Leo'), true, 'Leo is not the removed leo');
  assert.equal(remove.isRemoved('LEO'), true);
  assert.equal(remove.isRemoved('ada'), true, 'ada is not the removed Ada');
  assert.equal(remove.isRemoved('leon'), false, 'CONTROL: another name read as removed');
});

test('kosmos#10141: creation refuses a name a removed agent holds in other capitals', () => {
  removed(['Leo']);
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /is on your removed list/);
});

test('kosmos#10141: a worker folder in other capitals holds the name, without asking the disk to fold case', () => {
  fs.mkdirSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, 'Leo'), { recursive: true });
  assert.equal(create.folderOtherCase('leo'), true, 'an adopted Leo did not hold leo');
  assert.equal(create.folderOtherCase('LEO'), true);
  assert.equal(create.folderOtherCase('Leo'), false, 'the folder itself is not "another" case (existsSync answers that)');
  assert.equal(create.folderOtherCase('leon'), false, 'CONTROL: another name held');
  assert.equal(create.nameHeld('leo').folder, true);
  fs.rmSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, 'Leo'), { recursive: true, force: true });
  assert.equal(create.folderOtherCase('leo'), false, 'CONTROL: nothing there, still held');
});

test('kosmos#10141 review 1: forgetting one of a pair that differs only by capitals succeeds, and keeps the other', () => {
  removed(['Leo', 'leo']);
  remove.setRunner(() => ({ ok: true, stdout: '' }));   // a runner, so dry-run can be left; forget never runs it
  remove.setDryRun(false);
  assert.equal(remove.forget('Leo'), true, 'the other spelling\'s record read as this forget failing');
  assert.deepEqual(JSON.parse(fs.readFileSync(remove.REMOVED_FILE, 'utf8')).map((x) => x.name), ['leo']);
  remove.setDryRun(true);
});
