'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10640 (follow-up to kosmos#10624): `kosmos task list <project>`, read on an agent's own token, groups a shared
 * task another holder marked built as OPEN for an agent whose own part is still open, as its --mine list does (#9177),
 * and says why on the row; so the list and `kosmos task show` agree. The person's list (board token alone) is unchanged.
 * Harness as server.task-show-yourpart-10624.test.js.
 *
 *   node --test server.task-list-reader-10640.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasklist-reader-10640-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const projectsEngine = require('./engine/projects');
const tasklist = require('./engine/tasklist');

const BOARD = 'BOARDTOKEN_test_10640_listreader_0123456789';
let base;
let readerToken;
let otherToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const r = sendertoken.mint('reader-agent');
  const o = sendertoken.mint('other-agent');
  assert.ok(r.ok && o.ok, 'could not mint the agent tokens for the test');
  readerToken = r.token;
  otherToken = o.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function get(p, headers) {
  const res = await fetch(base + p, { headers });
  return { code: res.status, text: await res.text() };
}
const AT = '2026-12-09T12:00:00.000Z';
const both = () => [{ id: 1, who: 'reader-agent' }, { id: 2, who: 'other-agent' }];
/* 1 marked by other-agent (the reader's part open); 2 by the person; 3 by reader-agent; 4 by other-agent with the reader's
   part closed; 5 unmarked; 6 on hold, marked by other-agent; 7 marked by other-agent, the reader not on it at all. */
function withProject(t) {
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [
    { id: 'projS', name: 'projS', agents: ['reader-agent', 'other-agent'], tasks: [
      { number: 1, sentence: 'delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
      { number: 2, sentence: 'person-marked', parts: both(), builtAt: AT, builtByPerson: true, builtWho: [], builtFreesAll: true },
      { number: 3, sentence: 'reader-marked', parts: both(), builtAt: AT, builtBy: 'reader-agent', builtWho: ['reader-agent'] },
      { number: 4, sentence: 'reader finished', parts: [{ id: 1, who: 'reader-agent', closedAt: AT }, { id: 2, who: 'other-agent' }],
        builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
      { number: 5, sentence: 'unmarked', parts: both() },
      { number: 6, sentence: 'held, delivered by other', parts: both(), onHold: true, builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
      { number: 7, sentence: 'other only', parts: [{ id: 2, who: 'other-agent' }], builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
    ] },
  ];
  t.after(() => { projectsEngine.readAll = realAll; });
}
const nums = (text) => (JSON.parse(text).tasks || []).map((x) => x.number).sort((a, b) => a - b);
const marked = (text) => (JSON.parse(text).tasks || []).filter((x) => x.builtForCaller === false).map((x) => x.number).sort((a, b) => a - b);
// What both CLIs send for `kosmos task list <project>`: the board token and the agent's own token.
const asReader = () => ({ 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': readerToken });   // read when called: the token is minted in before()

test('#10640: the reader\'s open and built groups on its own project list', async (t) => {
  withProject(t);
  const open = await get('/api/tasks?project=projS&order=state&state=open', asReader());
  assert.equal(open.code, 200, open.text.slice(0, 300));
  assert.deepEqual(nums(open.text), [1, 5], open.text.slice(0, 400));
  assert.deepEqual(marked(open.text), [1]);
  const built = await get('/api/tasks?project=projS&order=state&state=built', asReader());
  assert.equal(built.code, 200, built.text.slice(0, 300));
  assert.deepEqual(nums(built.text), [2, 3, 4, 7], built.text.slice(0, 400));
  assert.deepEqual(marked(built.text), []);
  // The whole list: every row, the reader's rows marked (the held one too).
  const all = await get('/api/tasks?project=projS&order=state', asReader());
  assert.equal(all.code, 200, all.text.slice(0, 300));
  assert.deepEqual(nums(all.text), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(marked(all.text), [1, 6]);
  // The other holder's mirror image: its mark covers it; task 3 (the reader's mark) is open for it.
  const otherOpen = await get('/api/tasks?project=projS&order=state&state=open', { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': otherToken });
  assert.deepEqual(nums(otherOpen.text), [3, 5]);
  // The person (board token alone): any mark is built, as before.
  const person = await get('/api/tasks?project=projS&order=state&state=open', { 'x-kosmos-board-token': BOARD });
  assert.equal(person.code, 200, person.text.slice(0, 300));
  assert.deepEqual(nums(person.text), [5]);
  assert.deepEqual(marked(person.text), []);
});

test('#10640: the rows say why, in both list forms', async (t) => {
  withProject(t);
  const open = await get('/api/tasks?project=projS&order=state&state=open', asReader());
  const lines = tasklist.compactLines(JSON.parse(open.text), 'open', 'projS').lines;
  const one = lines.find((l) => l.startsWith('#1 '));
  assert.ok(one && one.endsWith('  (marked built, but not for you: your part is still open)'), lines.join('\n'));
  const five = lines.find((l) => l.startsWith('#5 '));
  assert.ok(five && !five.includes('not for you'), lines.join('\n'));
  // The plain list's tag (both CLIs print tasklist.builtTag).
  const all = JSON.parse((await get('/api/tasks?project=projS&order=state', asReader())).text).tasks;
  assert.equal(tasklist.builtTag(all.find((x) => x.number === 1)), '[your part still open, though marked built] ');
  assert.equal(tasklist.builtTag(all.find((x) => x.number === 6)), '[your part still open, though marked built] ', 'the held row prints it after [on hold]');
  assert.ok(!tasklist.builtTag(all.find((x) => x.number === 3)).includes('not for you'));
  // The person's tag is unchanged.
  const person = JSON.parse((await get('/api/tasks?project=projS&order=state', { 'x-kosmos-board-token': BOARD })).text).tasks;
  assert.ok(!tasklist.builtTag(person.find((x) => x.number === 1)).includes('not for you'));
});

test('#10640: --all reads for the agent too; task files keeps every delivered task', async (t) => {
  withProject(t);
  const open = await get('/api/tasks?all=1&order=state&state=open', asReader());
  assert.equal(open.code, 200, open.text.slice(0, 300));
  assert.deepEqual(nums(open.text), [1, 5], open.text.slice(0, 400));
  assert.deepEqual(marked(open.text), [1]);
  const built = await get('/api/tasks?all=1&order=state&state=built', asReader());
  assert.deepEqual(nums(built.text), [2, 3, 4, 7]);
  // kosmos task files <project> (state=built, no order): a colleague's delivery is listed whoever's part is open.
  const files = await get('/api/tasks?project=projS&state=built', asReader());
  assert.equal(files.code, 200, files.text.slice(0, 300));
  assert.deepEqual(nums(files.text), [1, 2, 3, 4, 7], files.text.slice(0, 400));
  assert.deepEqual(marked(files.text), []);
});

test('#10640: a token that names nobody, beside the board token, reads the person\'s view', async (t) => {
  withProject(t);
  const r = await get('/api/tasks?project=projS&order=state&state=open', { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': 'f'.repeat(64) });
  assert.equal(r.code, 200, r.text.slice(0, 300));
  assert.deepEqual(nums(r.text), [5]);
  assert.deepEqual(marked(r.text), []);
});

test('#10640: in a paused project the reader\'s row is on hold, and its first mark says so', async (t) => {
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [{ id: 'projP', name: 'projP', agents: ['reader-agent', 'other-agent'], paused: true, tasks: [
    { number: 1, sentence: 'paused, delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
  ] }];
  t.after(() => { projectsEngine.readAll = realAll; });
  const held = await get('/api/tasks?project=projP&order=state&state=held', asReader());
  assert.equal(held.code, 200, held.text.slice(0, 300));
  assert.deepEqual(nums(held.text), [1]);
  const row = JSON.parse(held.text).tasks[0];
  // kosmos#10625: held only by its paused project, the first mark is [project paused], not [on hold].
  assert.equal(tasklist.builtTag(row), '[project paused] [your part still open, though marked built] ');
  // A task with its own hold: the list prints [on hold] first, so the tag adds no second mark.
  assert.equal(tasklist.builtTag({ ...row, onHold: true }), '[your part still open, though marked built] ');
  const lines = tasklist.compactLines(JSON.parse(held.text), 'blocked', 'projP').lines;
  assert.ok(lines[0].endsWith('  (marked built, but not for you: your part is still open)'), lines.join('\n'));
});

test('#10640: the stale list keeps the reader\'s open row', async (t) => {
  withProject(t);
  const quiet = await get('/api/tasks?project=projS&quietDays=1', asReader());
  assert.equal(quiet.code, 200, quiet.text.slice(0, 300));
  assert.deepEqual(nums(quiet.text), [1, 5], quiet.text.slice(0, 400));
  assert.deepEqual(marked(quiet.text), [1]);
});

/* kosmos#10625 with #10640: through the Windows CLI's own printer, a paused-project row regrouped for the reader leads with
   [project paused] (held only by the pause) and prints it once; with its own hold it leads with [on hold]. */
test('#10640 Windows CLI: a paused row regrouped for the reader prints [project paused] first, once', async (t) => {
  const cli = require('./tools/windows/kosmos-cli');
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [{ id: 'projQ', name: 'projQ', agents: ['reader-agent', 'other-agent'], paused: true, tasks: [
    { number: 1, sentence: 'paused, delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
    { number: 2, sentence: 'paused and held, delivered by other', parts: both(), onHold: true, builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
  ] }];
  t.after(() => { projectsEngine.readAll = realAll; });
  const out = []; const err = [];
  const code = await cli.main(['task', 'list', 'projQ'], {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => readerToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  const text = out.join('\n');
  assert.equal(code, 0, err.join('\n'));
  const line = (k) => text.split('\n').find((x) => x.includes(k)) || '';
  assert.match(line('paused, delivered'), /^\[1\] \[project paused\] \[your part still open, though marked built\] /, text);
  assert.equal(line('paused, delivered').split('[project paused]').length - 1, 1, 'printed once: ' + text);
  assert.match(line('paused and held'), /^\[2\] \[on hold\] \[your part still open, though marked built\] /, text);
  assert.doesNotMatch(line('paused and held'), /\[project paused\]/, text);
});

/* The Mac CLI (install/kosmos) with no engine folder, so its own fallback tag and its printer's once-only [project paused]
   are what print (as cli.task-list-state-5705.test.js runs it). */
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
test('#10640 Mac CLI, fallback tag: a paused row regrouped for the reader prints [project paused] first, once', { skip: SKIP_POSIX_SHELL }, async (t) => {
  const { execFile } = require('node:child_process');
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [{ id: 'projQ', name: 'projQ', agents: ['reader-agent', 'other-agent'], paused: true, tasks: [
    { number: 1, sentence: 'paused, delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
    { number: 2, sentence: 'paused and held, delivered by other', parts: both(), onHold: true, builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
  ] }, { id: 'projS2', name: 'projS2', agents: ['reader-agent', 'other-agent'], tasks: [
    { number: 1, sentence: 'open, delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
  ] }];
  t.after(() => { projectsEngine.readAll = realAll; });
  const home = path.join(SANDBOX, 'kosmos-home');
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  try { fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node')); } catch { /* made by an earlier run */ }
  assert.ok(!fs.existsSync(path.join(home, 'app', 'engine')) && !fs.existsSync(path.join(home, 'engine')), 'premise: no engine folder, so the fallback tag prints');
  const mac = (args) => new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: readerToken };
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
  const r = await mac(['task', 'list', 'projQ']);
  assert.equal(r.code, 0, r.out);
  const line = (text, k) => text.split('\n').find((x) => x.includes(k)) || '';
  assert.match(line(r.out, 'paused, delivered'), /^\[1\] \[project paused\] \[your part still open, though marked built\] /, r.out);
  assert.equal(line(r.out, 'paused, delivered').split('[project paused]').length - 1, 1, 'printed once: ' + r.out);
  assert.match(line(r.out, 'paused and held'), /^\[2\] \[on hold\] \[your part still open, though marked built\] /, r.out);
  const o = await mac(['task', 'list', 'projS2']);
  assert.equal(o.code, 0, o.out);
  assert.match(line(o.out, 'open, delivered'), /^\[1\] \[your part still open, though marked built\] /, o.out);
});
