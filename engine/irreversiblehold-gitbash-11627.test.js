'use strict';
/**
 * kosmos#11627: on Windows the agent's shell is Git Bash, so a folder written /c/Users/x is drive C. The hold must ask
 * git about that folder, not about \c\Users\x on whatever drive Node runs from, or a push to main there goes through
 * unheld (found by Mona Lisa's reviewer on #11708). These run on any OS: the platform and git are passed in.
 *
 *   node --test engine/irreversiblehold-gitbash-11627.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const { heldBecause, answer } = require('./kosmos-irreversible-hold');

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
  assert.deepEqual(h.asked, ['C:\\Users\\x\\repo']);
});

test('Windows: a Git Bash folder given as the starting folder is drive C too', () => {
  const h = on('win32');
  assert.equal(h.run('git push', '/c/work/repo'), PUSH);
  assert.deepEqual(h.asked, ['C:\\work\\repo']);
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

test('Windows: any other leading / may be a Git Bash mount and is not guessed at', () => {
  const h = on('win32');
  assert.equal(h.run('cd /tmp/repo && git push', 'C:\\work'), null);
  assert.equal(h.run('git -C /usr/src push', 'C:\\work'), null);
  assert.deepEqual(h.asked, [], 'git is never asked about a folder that cannot be known');
  // A push that names main is held whatever the folder, so the unknown folder only matters for a bare push.
  assert.equal(h.run('cd /tmp/repo && git push origin main', 'C:\\work'), PUSH);
});

test('Windows Git Bash: more folder shapes', () => {
  const h = on('win32');
  assert.equal(h.run('cd /c && git push', 'D:\\work'), PUSH);                       // a bare drive is its root
  assert.equal(h.run('cd /C/Repo && git push', 'D:\\work'), PUSH);                  // an upper-case drive letter
  assert.equal(h.run('cd /d/a && git -C sub push', 'C:\\x'), PUSH);                 // git -C relative to a drive folder
  assert.equal(h.run('git -C ~/x push', 'D:\\work'), PUSH);                         // git -C under the home folder
  assert.deepEqual(h.asked, ['C:\\', 'C:\\Repo', 'D:\\a\\sub', 'C:\\Users\\x\\x']);
});

test('Windows: a known folder after an unknown one is used again', () => {
  const h = on('win32');
  assert.equal(h.run('cd /tmp && git push', 'C:\\work'), null);
  assert.equal(h.run('cd /tmp && cd /c/x && git push', 'C:\\work'), PUSH);
  assert.equal(h.run('cd /tmp && cd sub && git push', 'C:\\work'), null);   // relative to an unknown folder stays unknown
  assert.deepEqual(h.asked, ['C:\\x']);
});

test('Windows: a network share is used as it is, as a starting folder or a cd, in both spellings', () => {
  const h = on('win32');
  assert.equal(h.run('git push', '\\\\srv\\share\\repo'), PUSH);            // held as main held it
  assert.equal(h.run('cd //srv/share/repo && git push', 'C:\\work'), PUSH);  // Git Bash's spelling
  assert.equal(h.run('cd sub && git push', '\\\\srv\\share'), PUSH);         // relative to a share
  assert.equal(h.run('cd && git push', null), PUSH);                         // a bare cd is the home folder
  assert.deepEqual(h.asked, ['\\\\srv\\share\\repo', '\\\\srv\\share\\repo', '\\\\srv\\share\\sub', 'C:\\Users\\x']);
});

test('Windows: a $ that is part of a name is not a variable; the starting folder is taken as written', () => {
  const h = on('win32');
  assert.equal(h.run('git push', '\\\\srv\\c$\\repo'), PUSH);              // an administrative share, as main held it
  assert.equal(h.run('git -C C:/Users/Bob$/repo push', 'C:\\work'), PUSH);
  assert.equal(h.run('git -C $HOME/x push', 'C:\\work'), null);             // a variable is not guessed at
  assert.equal(h.run('git -C ${X}/y push', 'C:\\work'), null);
  assert.deepEqual(h.asked, ['\\\\srv\\c$\\repo', 'C:\\Users\\Bob$\\repo']);
});

test('Windows PowerShell: a leading \\ on a network share is the share\'s root', () => {
  const asked = [];
  const deps = { platform: 'win32', homedir: () => 'C:\\Users\\x', exec: (cmd, args) => { asked.push(args[1]); return 'main\n'; } };
  const ask = (command, cwd) => answer({ tool_name: 'PowerShell', tool_input: { command }, cwd }, deps);
  assert.ok(ask('cd \\foo; git push', '\\\\srv\\share\\a'), 'not held on the share');
  assert.deepEqual(asked, ['\\\\srv\\share\\foo']);
});

test('Windows: a $ in a cd follows the same rule; $1-style variables and a server with no share are unknown', () => {
  const h = on('win32');
  assert.equal(h.run('cd \\\\srv\\c$\\repo && git push', 'C:\\work'), PUSH);
  assert.equal(h.run('cd $HOME/x && git push', 'C:\\work'), null);
  assert.equal(h.run('git -C $1 push', 'C:\\work'), null);
  assert.equal(h.run('cd //srv && git push', 'C:\\work'), null);
  assert.equal(h.run('cd \\\\srv && git push', 'C:\\work'), null);
  assert.deepEqual(h.asked, ['\\\\srv\\c$\\repo']);
});

test('Windows: a drive-relative folder is known only on the drive we are on', () => {
  const h = on('win32');
  assert.equal(h.run('cd C: && git push', 'D:\\work'), null);      // C:'s own current folder, which only the shell knows
  assert.equal(h.run('cd C:repo && git push', 'D:\\work'), null);
  assert.equal(h.run('cd C:repo && git push', null), null);
  assert.equal(h.run('git push', '/tmp'), null);                     // a Git Bash mount as the starting folder
  assert.equal(h.run('cd ~other && git push', 'C:\\work'), null);   // another user's home is not guessed at
  assert.deepEqual(h.asked, []);
  assert.equal(h.run('cd c:repo && git push', 'C:\\work'), PUSH);  // the drive we are on (letters ignore case; Node keeps the c: it was given)
  assert.deepEqual(h.asked, ['c:\\work\\repo']);
});

test('Windows PowerShell: a leading / is the root of the current drive, as Windows reads it', () => {
  const asked = [];
  const deps = { platform: 'win32', homedir: () => 'C:\\Users\\x', exec: (cmd, args) => { asked.push(args[1]); return 'main\n'; } };
  const ask = (tool, command) => answer({ tool_name: tool, tool_input: { command }, cwd: 'C:\\work' }, deps);
  assert.ok(ask('PowerShell', 'cd /Users/x/repo; git push'), 'PowerShell: held');
  assert.ok(ask('PowerShell', 'git -C /c/repo push'), 'PowerShell: /c/repo is \\c\\repo on the current drive');
  assert.ok(ask('PowerShell', 'cd ~\\repo; git push'), 'PowerShell: ~\\repo is under the home folder');
  assert.ok(ask('Bash', 'cd /c/Users/x/repo && git push'), 'Bash through the same entry point: drive C');
  assert.equal(ask('Bash', 'cd /Users/x/repo && git push'), null, 'Bash: /Users is a Git Bash mount, not guessed at');
  assert.deepEqual(asked, ['C:\\Users\\x\\repo', 'C:\\c\\repo', 'C:\\Users\\x\\repo', 'C:\\Users\\x\\repo']);
});

test('control: on a Mac the same folders are used as written', () => {
  const h = on('darwin');
  assert.equal(h.run('cd /c/Users/x/repo && git push', '/work'), PUSH);
  assert.equal(h.run('git -C /tmp/repo push', '/work'), PUSH);
  assert.equal(h.run('cd ~/repo && git push', null), PUSH);
  assert.deepEqual(h.asked, ['/c/Users/x/repo', '/tmp/repo', '/Users/x/repo']);
});
