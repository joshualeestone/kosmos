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

test('kosmos#10141: removedOtherCase finds a removed agent in other capitals, both ways round; isRemoved stays exact', () => {
  removed(['leo', 'Ada']);
  assert.equal(remove.removedOtherCase('Leo'), 'leo', 'Leo is not the removed leo');
  assert.equal(remove.removedOtherCase('LEO'), 'leo');
  assert.equal(remove.removedOtherCase('ada'), 'Ada', 'ada is not the removed Ada');
  assert.equal(remove.removedOtherCase('leon'), null, 'CONTROL: another name read as removed');
  /* Review 2: isRemoved stays exact. Kosmos wrote capital records for agents still running in lowercase before #8112 and
     #8177; read caseless, such a live agent would be treated as removed (win32inbox would skip its messages). */
  assert.equal(remove.isRemoved('Leo'), false, 'isRemoved folds case: an old capital record would hide a live agent');
  assert.equal(remove.isRemoved('leo'), true);
});

test('kosmos#10141: creation refuses a name a removed agent holds in other capitals, naming that spelling', () => {
  removed(['Leo']);
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /^Leo is on your removed list, and names that differ only by capitals/);
});

test('kosmos#10141: a worker folder in other capitals holds the name, without asking the disk to fold case', () => {
  fs.mkdirSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, 'Leo'), { recursive: true });
  assert.equal(create.folderOtherCase('leo'), 'Leo', 'an adopted Leo did not hold leo');
  assert.equal(create.folderOtherCase('LEO'), 'Leo');
  assert.equal(create.folderOtherCase('Leo'), null, 'the folder itself is not "another" case (existsSync answers that)');
  assert.equal(create.folderOtherCase('leon'), null, 'CONTROL: another name held');
  assert.equal(create.nameHeld('leo').folder, true);
  fs.rmSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, 'Leo'), { recursive: true, force: true });
  assert.equal(create.folderOtherCase('leo'), null, 'CONTROL: nothing there, still held');
});

test('kosmos#10141 review 2: creating leo beside an agent folder Leo is refused, naming Leo', () => {
  const root = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(nodePath.join(root, 'Leo'), { recursive: true });
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  fs.rmSync(nodePath.join(root, 'Leo'), { recursive: true, force: true });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  // Review 3: the same sentence on every disk (the folder's own spelling comes from the listing, not from existsSync).
  assert.match(out.because, /^there is already an agent folder called Leo, and names that differ only by capitals/);
});

test('kosmos#10141 review 4: an old capital record (Leo) beside a live folder leo: creating leo speaks of leo, not the removed list', () => {
  const root = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(nodePath.join(root, 'leo'), { recursive: true });
  removed(['Leo']);
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  fs.rmSync(nodePath.join(root, 'leo'), { recursive: true, force: true });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /^there is already a folder for an agent called leo/, out.because);
  assert.equal(remove.removedOtherCase('Leo'), null, 'removedOtherCase answered the exact name');
});

test('kosmos#10141 review 5: a live Leo (folder and startup job) answers leo with the other-capitals sentence, not "no folder"', () => {
  const root = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(nodePath.join(root, 'Leo'), { recursive: true });
  const plist = create.plistPath('Leo');
  fs.mkdirSync(nodePath.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, '<plist/>');
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  fs.rmSync(nodePath.join(root, 'Leo'), { recursive: true, force: true });
  fs.rmSync(plist, { force: true });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /^there is already an agent folder called Leo, and names that differ only by capitals/, out.because);
});

test('kosmos#10141 review 6: a removed Leo that kept its folder answers leo with the removed-list sentence and its way out', () => {
  const root = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(nodePath.join(root, 'Leo'), { recursive: true });
  removed(['Leo']);
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  fs.rmSync(nodePath.join(root, 'Leo'), { recursive: true, force: true });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /^Leo is on your removed list, and names that differ only by capitals .* delete what was left of it there/, out.because);
});

/* kosmos#9689: the job here is a plist and a systemd unit written by hand. On Windows the job is a Scheduled Task,
   whose file Task Scheduler keeps where a test cannot write, so no job exists there and create rightly gives the
   removed-list words (red on the nightly Windows run, both tries). The job half is skipped on Windows, said in the
   run's output; a real leftover task holding its name there is engine/create.win32-namehold-8466.test.js's. The
   stray-file half reads only the workers folder and runs everywhere, as a test of its own. */
test('kosmos#10141 review 7: leo with its own leftover job beside a removed Leo gets the job words', { skip: process.platform === 'win32' && 'the job is a hand-written plist and unit, which Windows does not read (kosmos#9689)' }, () => {
  removed(['Leo']);
  const plist = create.plistPath('leo');
  const unit = require('./linuxjob').unitPath('leo');
  for (const f of [plist, unit]) { fs.mkdirSync(nodePath.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); }
  const out = create.createAgent({ claudeBin: '/bin/echo', tmuxBin: '/bin/echo', name: 'leo', role: 'personal' });
  for (const f of [plist, unit]) fs.rmSync(f, { force: true });
  assert.equal(out.outcome, create.OUTCOME.REFUSED, JSON.stringify(out));
  assert.match(out.because, /^something called leo is still set to start/, out.because);
});

test('kosmos#10141 review 7: a stray FILE called Leo holds nothing', () => {
  const root = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(nodePath.join(root, 'Leo'), 'not a folder');
  assert.equal(create.folderOtherCase('leo'), null, 'a stray file held the name');
  fs.rmSync(nodePath.join(root, 'Leo'), { force: true });
});
