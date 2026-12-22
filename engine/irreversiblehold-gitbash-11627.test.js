'use strict';
/**
 * kosmos#11627: on Windows the agent's shell is Git Bash, so a folder written /c/Users/x is drive C. The hold must ask
 * git about that folder, not about \c\Users\x on whatever drive Node runs from, or a push to main there goes through
 * unheld (found by Mona Lisa's reviewer on #11708). These run on any OS: the platform and git are passed in.
 *
 *   node --test engine/irreversiblehold-gitbash-11627.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { heldBecause } = require('./kosmos-irreversible-hold');

const PUSH = 'a push to a default branch';

// A git that answers "main" for every folder and records which folder it was asked about.
function on(platform) {
  const asked = [];
  const deps = {
    platform,
    homedir: () => (platform === 'win32' ? 'C:\\Users\\x' : '/Users/x'),
    exec: (cmd, args) => { asked.push(args[1]); return 'main\n'; },
  };
  return { asked, run: (command, cwd) => heldBecause(command, cwd, deps) };
}

test('Windows: cd /c/... is drive C, so a bare push to main there is held', () => {
  const h = on('win32');
  assert.equal(h.run('cd /c/Users/x/repo && git push', 'D:\\work'), PUSH);
  assert.deepEqual(h.asked, ['C:\\Users\\x\\repo']);
});

test('Windows: git -C /c/... asks git about drive C', () => {
  const h = on('win32');
  assert.equal(h.run('git -C /c/Users/x/repo push', 'D:\\work'), PUSH);
  assert.deepEqual(h.asked, ['C:/Users/x/repo']);
});

test('Windows: a Git Bash folder given as the starting folder is drive C too', () => {
  const h = on('win32');
  assert.equal(h.run('git push', '/c/work/repo'), PUSH);
  assert.deepEqual(h.asked, ['C:/work/repo']);
});

test('Windows: a relative cd after a drive folder stays on that drive', () => {
  const h = on('win32');
  assert.equal(h.run('cd /d/a && cd b && git push', 'C:\\x'), PUSH);
  assert.deepEqual(h.asked, ['D:\\a\\b']);
});

test('Windows: a written drive folder and ~ resolve as Windows paths', () => {
  const h = on('win32');
  assert.equal(h.run('cd C:/Users/x/repo && git push', null), PUSH);
  assert.equal(h.run('cd ~/repo && git push', null), PUSH);
  assert.deepEqual(h.asked, ['C:\\Users\\x\\repo', 'C:\\Users\\x\\repo']);
});

test('Windows: any other leading / is inside Git\'s own folder and is not guessed at', () => {
  const h = on('win32');
  assert.equal(h.run('cd /tmp/repo && git push', 'C:\\work'), null);
  assert.equal(h.run('git -C /usr/src push', 'C:\\work'), null);
  assert.deepEqual(h.asked, [], 'git is never asked about a folder that cannot be known');
  // A push that names main is held whatever the folder, so the unknown folder only matters for a bare push.
  assert.equal(h.run('cd /tmp/repo && git push origin main', 'C:\\work'), PUSH);
});

test('control: on a Mac the same folders are used as written', () => {
  const h = on('darwin');
  assert.equal(h.run('cd /c/Users/x/repo && git push', '/work'), PUSH);
  assert.equal(h.run('git -C /tmp/repo push', '/work'), PUSH);
  assert.equal(h.run('cd ~/repo && git push', null), PUSH);
  assert.deepEqual(h.asked, ['/c/Users/x/repo', '/tmp/repo', '/Users/x/repo']);
});
