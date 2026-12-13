'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10968 (from #10942 item 5): a done-when set or clear that replaces checks the task already had says what they
 * were, numbered, and how many reports made against them were dropped. A first set and a set of the same list say
 * nothing extra; a one-check change (--check) names its own check already and adds nothing. The board puts the sentence
 * in its answer (replacedSaid) and both CLIs print it.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-donewhenwas-data-'));
const PROJ = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-donewhenwas-proj-'));
process.env.AGENT_WORKFORCE_DATA = DATA;
process.env.AGENT_WORKFORCE_PROJECTS = PROJ;

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const wincli = require('../tools/windows/kosmos-cli');
const realHook = require('./kosmos-report-hook');
const SKIP_POSIX_SHELL = require('../test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

const homes = [];
test.after(() => {
  for (const d of [DATA, PROJ, ...homes]) fs.rmSync(d, { recursive: true, force: true });
});

const freshProject = () => projects.create({ name: 'Was ' + Math.random().toString(36).slice(2) }).id;
function setWith(id, n, list) { const said = {}; tasks.setDoneWhen(id, n, list, { by: 'mara', said }); return tasks.replacedSentence(said); }

test('#10968 replacing checks names them and the reports dropped with them; a first set and the same list say nothing', () => {
  const id = freshProject();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  assert.equal(setWith(id, n, ['the page loads', 'the "test" passes']), '', 'a first set replaced nothing');
  assert.equal(setWith(id, n, ['the page loads', 'the "test" passes']), '', 'the same list again replaced nothing');
  tasks.setCheckResult(id, n, 1, true, 'opened it', { by: 'otto' });
  assert.equal(setWith(id, n, ['the page loads fast']),
    "It replaced 1. 'the page loads'; 2. 'the 'test' passes'. 1 report made against them was dropped.");
  assert.equal(setWith(id, n, ['a', 'b']), "It replaced 1. 'the page loads fast'.", 'CONTROL: no report, so no dropped clause');
  tasks.setCheckResult(id, n, 1, true, 'x', { by: 'otto' });
  tasks.setCheckResult(id, n, 2, false, 'y', { by: 'otto' });
  assert.equal(setWith(id, n, null), "Its checks were 1. 'a'; 2. 'b'. 2 reports made against them were dropped.");
});

test('#10968 a one-check change adds nothing (it names its own check already)', () => {
  const id = freshProject();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  tasks.setDoneWhen(id, n, ['one', 'two'], { by: 'mara' });   // an agent's checks, which an agent may change
  const said = {};
  tasks.setDoneWhenCheck(id, n, 2, 'two, reworded', { by: 'mara', said });
  assert.equal(tasks.replacedSentence(said), '');
});

/* Both CLIs print the board's sentence after their own; with none in the answer they print exactly what they did. */
/* Review 1: a backslash in a check reaches the CLIs JSON-escaped; both must print it once. */
const WAS = "It replaced 1. 'old check in C:\\temp'. 1 report made against them was dropped.";
function stub(answer, fn) {
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      req.on('data', () => {});
      req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer)); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => server.listen(0, '127.0.0.1', async () => {
    let failure = null;
    try { await fn(server.address().port); } catch (e) { failure = e; }
    server.close(() => (failure ? reject(failure) : resolve()));
  }));
}
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-donewhenwas-cli-'));
  homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), 'boardtoken10968');
  return home;
}
function sh(port, home, args) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: 'ab'.repeat(32) };
  delete env.KOSMOS_AGENT_TOKEN_ONLY;
  return new Promise((resolve, reject) => execFile(path.join(__dirname, '..', 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
    if (err && typeof err.code !== 'number') { reject(err); return; }
    resolve({ code: err ? err.code : 0, out: String(stdout) + String(stderr) });
  }));
}
async function win(argv, answer) {
  const out = []; const err = [];
  const code = await wincli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: 'ab'.repeat(32) },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async () => ({ status: 200, text: async () => JSON.stringify(answer) }),
  });
  return { code, out: out.join('\n') + err.join('\n') };
}
const SET = ['task', 'done-when', 'p10968', '3', 'new check'];
const CLEAR = ['task', 'done-when', 'p10968', '3', '--clear'];
const EXPECT = {
  set: 'Task 3 on p10968 is done when its checks are met. ' + WAS + ' See them with: kosmos task list p10968',
  clear: 'Took the done-when checks off task 3 on p10968. ' + WAS,
  plainSet: 'Task 3 on p10968 is done when its checks are met. See them with: kosmos task list p10968',
  plainClear: 'Took the done-when checks off task 3 on p10968.',
};
const TASK = { number: 3, sentence: 'x', who: null };

test('#10968 Windows CLI prints what a set or a clear replaced, and nothing more when the board says none', async () => {
  assert.equal((await win(SET, { task: TASK, replacedSaid: WAS })).out, EXPECT.set);
  assert.equal((await win(CLEAR, { task: TASK, replacedSaid: WAS })).out, EXPECT.clear);
  assert.equal((await win(SET, { task: TASK })).out, EXPECT.plainSet, 'CONTROL: no sentence, the line as before');
  assert.equal((await win(CLEAR, { task: TASK })).out, EXPECT.plainClear);
});

test('#10968 install/kosmos prints the same lines', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  for (const [args, answer, want] of [[SET, { task: TASK, replacedSaid: WAS }, EXPECT.set], [CLEAR, { task: TASK, replacedSaid: WAS }, EXPECT.clear],
    [SET, { task: TASK }, EXPECT.plainSet], [CLEAR, { task: TASK }, EXPECT.plainClear]]) {
    await stub(answer, async (port) => {
      const r = await sh(port, home, args);
      assert.equal(r.code, 0, r.out);
      assert.equal(r.out.trim(), want);   // say() indents by two spaces
    });
  }
});
