'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9486 slice 13: attachPluginReach (GET /api/status, a project's overview) no longer runs sessionccd's two tmux
 * calls on the board's thread at every poll. It reads a kept answer per session (sessionDirsCached), read again off the
 * thread, one read at a time, when it is SESSION_DIRS_TTL_MS old or a session it has not read is asked about. A
 * session not read yet is null (unknown), never '' (the default folder).
 *   node --test server.sessiondirs-cache-9486.test.js
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sessiondirs-9486-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const server = require('./server');
const sd = server._sessionDirsForTest;

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

/* A read the test answers by hand: each call is recorded with the names asked, and waits for the test. */
function heldReads() {
  const calls = [];
  const read = (names) => new Promise((resolve, reject) => { calls.push({ names, resolve, reject }); });
  return { calls, read };
}

test('kosmos#9486 slice 13: the first ask answers unknown at once and starts one read off the thread; its answer is kept', async () => {
  sd.reset();
  const { calls, read } = heldReads();
  const first = sd.cached(['a', 'b'], 1000, read);
  assert.deepEqual([...first], [['a', null], ['b', null]], 'a session not read yet must be unknown, never the default');
  await Promise.resolve();
  assert.equal(calls.length, 1, 'no read started');
  assert.deepEqual(calls[0].names, ['a', 'b']);
  // While it reads, asking again starts no second read.
  sd.cached(['a', 'b'], 1100, read);
  sd.cached(['a', 'b', 'c'], 1200, read);
  await Promise.resolve();
  assert.equal(calls.length, 1, 'a second read ran beside the first');
  calls[0].resolve(new Map([['a', ''], ['b', '/pinned']]));
  await sd.round();
  assert.deepEqual([...sd.cached(['a', 'b'], 2000, read)], [['a', ''], ['b', '/pinned']], 'the read\'s answer was not kept');
  await Promise.resolve();
  assert.equal(calls.length, 1, 'a fresh answer for the same names was read again');
});

test('kosmos#9486 slice 13: a name not read yet, or an answer TTL old, starts the next read; a failed read keeps what it had', async () => {
  sd.reset();
  const { calls, read } = heldReads();
  sd.cached(['a'], 0, read);
  await Promise.resolve();
  calls[0].resolve(new Map([['a', '/x']]));
  await sd.round();
  // A new name: read at once, though the answer is fresh; the known one is answered meanwhile.
  assert.deepEqual([...sd.cached(['a', 'n'], 10, read)], [['a', '/x'], ['n', null]]);
  await Promise.resolve();
  assert.equal(calls.length, 2, 'a new session was not read');
  assert.deepEqual(calls[1].names, ['n'], 'only the session that needs it is read (review 1: each name has its own time)');
  calls[1].reject(new Error('tmux down'));
  await sd.round();
  assert.deepEqual([...sd.cached(['a'], 20, read)], [['a', '/x']], 'a failed read lost the kept answer');
  await Promise.resolve();
  assert.equal(calls.length, 2, 'CONTROL: a fresh known answer started no read');
  // Old: read again.
  sd.cached(['a'], 20 + sd.TTL_MS, read);
  await Promise.resolve();
  assert.equal(calls.length, 3, 'an answer TTL old was not read again');
  calls[2].resolve(new Map([['a', '/y']]));
  await sd.round();
  assert.deepEqual([...sd.cached(['a'], 21 + sd.TTL_MS, read)], [['a', '/y']]);
  // A clock that went backwards reads again rather than trusting a reading from the future.
  sd.cached(['a'], 5, read);
  await Promise.resolve();
  assert.equal(calls.length, 4, 'a reading dated after now was trusted');
  calls[3].resolve(new Map([['a', '/y']]));
  await sd.round();
});

test('kosmos#9486 slice 13: no names asks nothing; a reader that throws at once is caught', async () => {
  sd.reset();
  let n = 0;
  assert.deepEqual([...sd.cached([], 0, () => { n += 1; return new Map(); })], []);
  await Promise.resolve();
  assert.equal(n, 0, 'an empty ask started a read');
  sd.cached(['a'], 0, () => { throw new Error('sync throw'); });
  await sd.round();
  assert.equal(sd.round(), null, 'the read in flight was not cleared after a throw');
  assert.deepEqual([...sd.cached(['a'], 1, () => new Map())], [['a', null]]);
  await sd.round();
});

test('kosmos#9486 slice 13: attachPluginReach reads the kept answer by default, and never sessionccd\'s blocking reader', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('function attachPluginReach(');
  assert.ok(at > 0, 'CONTROL: attachPluginReach not found');
  const body = src.slice(at, src.indexOf('\nfunction ', at + 10));
  assert.match(body, /sessionDirs = o\.sessionDirs \? o\.sessionDirs\(names\) : sessionDirsCached\(names\);/);
  assert.doesNotMatch(src, /sessionccd'\)\.sessionClaudeDirs\(/, 'the blocking reader is still called on the board\'s thread');
});

test('kosmos#9486 slice 13 review 1: two callers asking for different sessions never wipe each other\'s answers', async () => {
  sd.reset();
  const { calls, read } = heldReads();
  const answer = (names) => new Map(names.map((n) => [n, '/' + n]));
  // GET /api/status asks for every card; a project's overview asks for one member.
  sd.cached(['a', 'b', 'c'], 0, read);
  await Promise.resolve();
  calls[0].resolve(answer(calls[0].names));
  await sd.round();
  // Both age out; the overview asks first, for a only.
  sd.cached(['a'], sd.TTL_MS, read);
  await Promise.resolve();
  assert.deepEqual(calls[1].names, ['a']);
  calls[1].resolve(answer(calls[1].names));
  await sd.round();
  const status = sd.cached(['a', 'b', 'c'], sd.TTL_MS + 1, read);
  assert.deepEqual([...status], [['a', '/a'], ['b', '/b'], ['c', '/c']], 'the overview\'s read wiped the status answers to unknown');
  await Promise.resolve();
  assert.equal(calls.length, 3, 'CONTROL: b and c are old, so they are read again');
  assert.deepEqual(calls[2].names, ['b', 'c'], 'a, read a moment ago, was read again');
  calls[2].resolve(answer(calls[2].names));
  await sd.round();
});

test('kosmos#9486 slice 13 review 1: a session nobody asks about is forgotten, one still asked about is kept', async () => {
  sd.reset();
  const { calls, read } = heldReads();
  sd.cached(['a', 'gone'], 0, read);
  await Promise.resolve();
  calls[0].resolve(new Map([['a', ''], ['gone', '']]));
  await sd.round();
  // a is asked on every status poll; gone was removed from the board and is never asked again.
  for (let t = 5000; t < sd.FORGET_MS + 10000; t += 5000) {
    sd.cached(['a'], t, read);
    await Promise.resolve();
    while (calls.length && calls[calls.length - 1].settled !== true) { const c = calls[calls.length - 1]; c.settled = true; c.resolve(new Map(c.names.map((n) => [n, '']))); await sd.round(); }
  }
  assert.equal(sd.kept().has('gone'), false, 'a session not asked about for FORGET_MS is still kept');
  assert.equal(sd.kept().has('a'), true, 'CONTROL: a session still asked about was forgotten');
});

test('kosmos#9486 slice 13 review 2: a fresh unknown replaces a kept folder, and is read again on the next call, not a TTL later', async () => {
  sd.reset();
  const { calls, read } = heldReads();
  sd.cached(['a'], 0, read);
  await Promise.resolve();
  calls[0].resolve(new Map([['a', '/x']]));
  await sd.round();
  sd.cached(['a'], sd.TTL_MS, read);   // aged: read again, and tmux could not be read this time
  await Promise.resolve();
  calls[1].resolve(new Map([['a', null]]));
  await sd.round();
  assert.deepEqual([...sd.cached(['a'], sd.TTL_MS + 1, read)], [['a', null]], 'a kept folder was held over a fresh unknown');
  await Promise.resolve();
  assert.equal(calls.length, 3, 'an unknown was kept for a TTL instead of read again on the next call');
  calls[2].resolve(new Map([['a', '/x']]));
  await sd.round();
  assert.deepEqual([...sd.cached(['a'], sd.TTL_MS + 2, read)], [['a', '/x']], 'CONTROL: the next good read is kept');
  await Promise.resolve();
  assert.equal(calls.length, 3, 'CONTROL: a folder just read is not read again');
});
