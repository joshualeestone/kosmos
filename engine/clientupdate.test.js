'use strict';
/* kosmos#9977 slice 3: the pure half of the Claude Code update reader, and rosterRow's handling of its notice. */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const cu = require('./clientupdate');
const { rosterRow } = require('./clilists');

test('versionFromPath reads only a native-installer version path', () => {
  assert.equal(cu.versionFromPath('/Users/x/.local/share/claude/versions/2.1.337'), '2.1.337');
  assert.equal(cu.versionFromPath('/Users/x/.local/bin/claude'), null, 'the launcher itself is not a version');
  assert.equal(cu.versionFromPath('/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/cli.js'), null, 'an npm install says nothing');
  assert.equal(cu.versionFromPath('/x/claude/versions/2.1.337/extra'), null);
  assert.equal(cu.versionFromPath(null), null);
});

test('compareVersions is numeric part by part', () => {
  assert.equal(cu.compareVersions('2.1.99', '2.1.337'), -1, 'not a string compare');
  assert.equal(cu.compareVersions('2.1.337', '2.1.337'), 0);
  assert.equal(cu.compareVersions('2.2.0', '2.1.999'), 1);
  assert.equal(cu.compareVersions('2.1', '2.1.0'), 0);
});

test('pendingUpdate is only for an OLDER running version', () => {
  assert.deepEqual(cu.pendingUpdate('2.1.336', '2.1.337'), { running: '2.1.336', installed: '2.1.337' });
  assert.equal(cu.pendingUpdate('2.1.337', '2.1.337'), null, 'current');
  assert.equal(cu.pendingUpdate('2.1.338', '2.1.337'), null, 'the launcher was pointed back: not an update waiting');
  assert.equal(cu.pendingUpdate(null, '2.1.337'), null);
});

test('readProcess: launcher resolved through its link against the mapped binary', async () => {
  const lsof = 'p123\nftxt\nn/usr/lib/dyld\nftxt\nn/Users/x/.local/share/claude/versions/2.1.336\n';
  const run = (out) => async (cmd) => (cmd === '/bin/ps' ? { ran: true, status: 0, out: out.ps } : { ran: true, status: 0, out: out.lsof });
  const real = (p) => (p === '/Users/x/.local/bin/claude' ? '/Users/x/.local/share/claude/versions/2.1.337' : p);
  assert.deepEqual(await cu.readProcess('123', run({ ps: '/Users/x/.local/bin/claude\n', lsof }), real), { running: '2.1.336', installed: '2.1.337', launcher: '/Users/x/.local/bin/claude' });
  assert.equal(await cu.readProcess('123', run({ ps: '/Users/x/.local/bin/claude\n', lsof: lsof.replace('2.1.336', '2.1.337') }), real), null, 'CONTROL: current');
  assert.equal(await cu.readProcess('123', run({ ps: '-zsh\n', lsof }), real), null, 'a shell is not read');
  assert.equal(await cu.readProcess('123', run({ ps: '/bin/zsh\n', lsof }), real), null, 'a launcher that is not a version says nothing');
  assert.equal(await cu.readProcess('123', async () => ({ ran: true, status: 1, out: '' }), real), undefined, 'a process ps could not read is unread (asked again sooner), not "nothing waiting"');
  assert.equal(await cu.readProcess('12;3', run({ ps: '/Users/x/.local/bin/claude', lsof }), real), null, 'not a pid');
  assert.equal(await cu.readProcess('123', run({ ps: '/Users/x/.local/bin/claude', lsof }), () => { throw new Error('ENOENT'); }), undefined, 'an unresolvable launcher is unread (asked again sooner)');
});

test('readProcess asks ps and lsof by their macOS paths with the arguments that print the launcher and the mapped binary', async () => {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { ran: true, status: 0, out: cmd === '/bin/ps' ? '/Users/x/.local/bin/claude' : 'n/Users/x/.local/share/claude/versions/2.1.336' }; };
  await cu.readProcess('123', run, () => '/Users/x/.local/share/claude/versions/2.1.337');
  assert.deepEqual(calls, ['/bin/ps -o comm= -p 123', '/usr/sbin/lsof -p 123 -a -d txt -Fn']);
});

test('groupUpdates groups by version pair and drops agents with nothing waiting', () => {
  const g = cu.groupUpdates([['b', { running: '2.1.336', installed: '2.1.337' }], ['c', null], ['a', { running: '2.1.336', installed: '2.1.337' }], ['d', { running: '2.1.99', installed: '2.1.337' }]]);
  assert.deepEqual(g, [{ running: '2.1.99', installed: '2.1.337', agents: ['d'] }, { running: '2.1.336', installed: '2.1.337', agents: ['a', 'b'] }]);
  assert.deepEqual(cu.groupUpdates([]), []);
});

test('rosterRow carries the update for our own card only, and only version strings', () => {
  const u = { running: '2.1.336', installed: '2.1.337' };
  const ours = rosterRow({ name: 'A', isNamedOurs: true, cardWord: 'Idle' }, null, null, undefined, u);
  assert.equal(ours.clientRunning, '2.1.336');
  assert.equal(ours.clientInstalled, '2.1.337');
  assert.equal(rosterRow({ name: 'A', isNamedOurs: false, cardWord: 'Idle' }, null, null, undefined, u).clientRunning, undefined, 'not ours');
  assert.equal(rosterRow({ name: 'A', isNamedOurs: true, cardWord: 'Idle' }, null, null, undefined, { running: '2.1.336\nX', installed: '2.1.337' }).clientRunning, undefined, 'not a version');
  assert.equal(rosterRow({ name: 'A', isNamedOurs: true, cardWord: 'Idle' }, null, null).clientRunning, undefined, 'no notice');
});

test('the installed version is read again when a line is shown, and ps start times are parsed per pid', () => {
  const got = { running: '2.1.336', installed: '2.1.337', launcher: '/Users/x/.local/bin/claude' };
  const at = (v) => () => '/Users/x/.local/share/claude/versions/' + v;
  assert.deepEqual(cu.currentUpdate(got, at('2.1.338')), { ...got, installed: '2.1.338' }, 'a newer install was not named');
  assert.equal(cu.currentUpdate(got, at('2.1.336')), null, 'a rollback to the running version kept the line');
  assert.equal(cu.currentUpdate(got, () => { throw new Error('ENOENT'); }), null, 'an unresolvable launcher kept the line');
  assert.deepEqual(cu.currentUpdate(got, at('2.1.337')), got, 'CONTROL: unchanged');
  const m = cu.parseStarts('  101 Fri Dec  4 10:00:00 2026\n 2202 Thu Nov 19 08:13:29 2026   \n');
  assert.equal(m.get('101'), 'Fri Dec 4 10:00:00 2026');
  assert.equal(m.get('2202'), 'Thu Nov 19 08:13:29 2026');
  assert.equal(m.has('3'), false);
});
