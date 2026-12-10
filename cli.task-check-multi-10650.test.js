'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10650 (agent feedback): `kosmos task check` takes several checks in one line, and --built last. Both CLIs read
 * the line whole before anything is sent, send each check through the one-check route in turn (so the board writes what
 * as many single commands would), stop at the first refusal saying what was recorded and what was not sent, and with
 * --built make the bare mark `kosmos task built` makes. install/kosmos runs against a stub board; the Windows CLI gets an
 * injected fetch, as cli.task-check-8464.test.js does.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const wincli = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const BOARD = 'boardtoken10650multichk';
const TOKEN = 'cd'.repeat(32);

/* How the stub board answers: a check whose number is in refuseChecks is refused as the board refuses a check the task
   does not hold; the built mark is refused when refuseBuilt, as the board refuses a bare mark with a check not met. */
function answer(route, body, o) {
  if (route.endsWith('/check')) {
    if (o.refuseChecks.includes(body && body.check)) return [400, { error: 'there is no check ' + body.check + ' on task 3.' }];
    const same = o.unchangedCheck !== null && body && body.check === o.unchangedCheck;
    const rs = [null, null, null];
    if (body && body.check >= 1 && body.check <= 3) rs[body.check - 1] = { met: body.met, how: body.how, by: 'a', ...(body.movedTo !== undefined ? { movedTo: body.movedTo } : {}) };
    return [200, { task: { number: 3, sentence: 'x', who: null, doneWhen: ['a', 'b', 'c'], doneWhenResults: rs }, ...(same ? { changed: false } : {}) }];
  }
  if (route.endsWith('/built')) {
    if (o.refuseBuilt) return [400, { error: 'say in the note how each check went: 1 of 3 is not reported met' }];
    return [200, { task: { number: 3, sentence: 'x', builtAt: '2026-12-10T00:00:00Z' } }];
  }
  return [404, { error: 'no such route' }];
}

const homes = [];
test.after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10650-cli-'));
  homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), BOARD);
  return home;
}

/* install/kosmos against a stub board; returns its exit code, its words and the POSTs the board saw, in order. */
function sh(args, o = {}) {
  const opts = { refuseChecks: o.refuseChecks || [], refuseBuilt: Boolean(o.refuseBuilt), dropCheck: o.dropCheck || null, unchangedCheck: o.unchangedCheck || null, dropBuilt: Boolean(o.dropBuilt) };
  const home = makeHome();
  const posts = [];
  const server = http.createServer((req, res) => {
    const route = req.url.split('?')[0];
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body; try { body = JSON.parse(raw); } catch { body = { unparseable: raw }; }
        posts.push({ route, body });
        if (opts.dropCheck !== null && route.endsWith('/check') && body.check === opts.dropCheck) { req.socket.destroy(); return; }
        if (opts.dropBuilt && route.endsWith('/built')) { req.socket.destroy(); return; }
        const [status, json] = answer(route, body, opts);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const env = { ...process.env, KOSMOS_PORT: String(server.address().port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: TOKEN };
      delete env.KOSMOS_AGENT_TOKEN_ONLY;
      execFile(CLI, ['task', 'check', ...args], { env, timeout: 30000 }, (err, stdout, stderr) => {
        server.close();
        if (err && typeof err.code !== 'number') { reject(err); return; }
        resolve({ code: err ? err.code : 0, out: String(stdout) + String(stderr), posts });
      });
    });
  });
}

/* The Windows CLI with an injected fetch; the same return shape. */
async function win(args, o = {}) {
  const opts = { refuseChecks: o.refuseChecks || [], refuseBuilt: Boolean(o.refuseBuilt), dropCheck: o.dropCheck || null, unchangedCheck: o.unchangedCheck || null, dropBuilt: Boolean(o.dropBuilt) };
  const posts = []; const out = [];
  const code = await wincli.main(['task', 'check', ...args], {
    env: { KOSMOS_AGENT_TOKEN: TOKEN },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'ef'.repeat(32), agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => out.push(s),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '').split('?')[0];
      if (init.method !== 'POST') return { status: 200, text: async () => '{}' };
      const body = init.body ? JSON.parse(init.body) : null;
      posts.push({ route, body });
      if (opts.dropCheck !== null && route.endsWith('/check') && body && body.check === opts.dropCheck) throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      if (opts.dropBuilt && route.endsWith('/built')) throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      const [status, json] = answer(route, body, opts);
      return { status, text: async () => JSON.stringify(json) };
    },
  });
  return { code, out: out.join('\n'), posts };
}

const CLIS = [['install/kosmos', sh, SKIP_POSIX_SHELL], ['Windows CLI', win, false]];
const ROUTE = '/api/project/p10650/task/3';
const THREE = ['p10650', '3', '1', 'met', 'node --test: 40 of 40', '2', 'met', 'the page "shows" it', '3', 'met', 'read it back \\ whole'];
// What the board must receive for check n, said on its own, compared field by field (from_pane differs by CLI).
const bodyOf = (b) => ({ check: b.check, met: b.met, how: b.how, movedTo: b.movedTo });

for (const [name, run, skip] of CLIS) {
  test(name + ': three checks and --built send the three single-check bodies in order, then the bare built mark', { skip }, async () => {
    const one = [];
    for (const [n, how] of [['1', THREE[4]], ['2', THREE[7]], ['3', THREE[10]]]) {
      const r = await run(['p10650', '3', n, 'met', how]);
      assert.equal(r.code, 0, r.out);
      assert.equal(r.posts.length, 1);
      one.push(r.posts[0]);
    }
    const r = await run([...THREE, '--built']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.posts.map((p) => p.route), [ROUTE + '/check', ROUTE + '/check', ROUTE + '/check', ROUTE + '/built']);
    // The same events as the one-at-a-time path: each check's body is the single command's body.
    assert.deepEqual(r.posts.slice(0, 3).map((p) => bodyOf(p.body)), one.map((p) => bodyOf(p.body)));
    // --built is the bare mark: no note, not a clear.
    assert.equal(r.posts[3].body.note || '', '');
    assert.notEqual(r.posts[3].body.clear, true);
    assert.equal((r.out.match(/Reported check [123] on task 3 on p10650 as met/g) || []).length, 3, r.out);
    assert.match(r.out, /Marked task 3 on p10650 built/);
  });

  test(name + ': without --built, several checks send no mark; a check moved to another task keeps its link', { skip }, async () => {
    const r = await run(['p10650', '3', '1', 'unmet', 'no Windows box', '--moved-to', '012', '2', 'met', 'ok', '3', 'unmet', 'no Linux box', '--moved-to', '7']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.posts.map((p) => p.route), [ROUTE + '/check', ROUTE + '/check', ROUTE + '/check']);
    assert.deepEqual(r.posts.map((p) => bodyOf(p.body)), [
      { check: 1, met: false, how: 'no Windows box', movedTo: 12 },
      { check: 2, met: true, how: 'ok', movedTo: undefined },
      { check: 3, met: false, how: 'no Linux box', movedTo: 7 },
    ]);
    assert.match(r.out, /moved to task 7\./);
    assert.match(r.out, /moved to task 12\./);
  });

  test(name + ': the first refused check stops the line, says what was recorded and what was not sent, and marks nothing', { skip }, async () => {
    const r = await run([...THREE, '--built'], { refuseChecks: [2] });
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(r.posts.map((p) => [p.route, p.body.check]), [[ROUTE + '/check', 1], [ROUTE + '/check', 2]]);
    assert.match(r.out, /Kosmos did not report check 2 on task 3: there is no check 2 on task 3\. Nothing was recorded for check 2; a check Kosmos already accepted is unchanged\. Recorded before it: check 1\. Not sent: check 3\. Task 3 was not marked built\./);
    // Control: a refused FIRST check has nothing recorded before it.
    const first = await run(THREE, { refuseChecks: [1] });
    assert.equal(first.code, 1);
    assert.equal(first.posts.length, 1);
    assert.match(first.out, /unchanged\. Not sent: check 2, 3\./);
    assert.doesNotMatch(first.out, /Recorded before it|not marked built/);
  });

  test(name + ': a refused built mark keeps the recorded checks and passes on the board\'s reason as the only instruction', { skip }, async () => {
    const r = await run([...THREE, '--built'], { refuseBuilt: true });
    assert.notEqual(r.code, 0, r.out);
    assert.equal(r.posts.length, 4);
    assert.match(r.out, /1 of 3 is not reported met/);
    assert.match(r.out, /The checks above are recorded\./);
    // The board's reason says what to do next; the CLI adds no second instruction of its own.
    assert.doesNotMatch(r.out, /To mark it with a note/);
  });

  test(name + ': a check that gets no answer stops the line, names that check, and says what was recorded and not sent', { skip }, async () => {
    const r = await run([...THREE, '--built'], { dropCheck: 2 });
    assert.notEqual(r.code, 0, r.out);
    assert.deepEqual(r.posts.map((p) => p.body.check), [1, 2]);
    assert.match(r.out, /check 2/);
    assert.match(r.out, /Recorded before it: check 1\. Not sent: check 3\. Task 3 was not marked built\./);
  });

  test(name + ': a check already reported in those words goes on to the next, and to the mark', { skip }, async () => {
    const r = await run([...THREE, '--built'], { unchangedCheck: 2 });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.posts.map((p) => p.route), [ROUTE + '/check', ROUTE + '/check', ROUTE + '/check', ROUTE + '/built']);
    assert.match(r.out, /Check 2 on task 3 was already reported met, in those words\./);
    assert.match(r.out, /Marked task 3 on p10650 built/);
  });

  test(name + ': a mark that gets no answer keeps the recorded checks', { skip }, async () => {
    const r = await run([...THREE, '--built'], { dropBuilt: true });
    assert.notEqual(r.code, 0, r.out);
    assert.equal(r.posts.length, 4);
    assert.equal((r.out.match(/Reported check [123] on task 3/g) || []).length, 3, r.out);
    assert.match(r.out, /The checks above are recorded\./);
    assert.doesNotMatch(r.out, /Marked task 3/);
  });

  test(name + ': one check with --built, refused, says the task was not marked built and sends no mark', { skip }, async () => {
    const r = await run(['p10650', '3', '2', 'met', 'ok', '--built'], { refuseChecks: [2] });
    assert.equal(r.code, 1, r.out);
    assert.equal(r.posts.length, 1);
    assert.match(r.out, /a check Kosmos already accepted is unchanged\. Task 3 was not marked built\./);
    assert.doesNotMatch(r.out, /Recorded before it|Not sent/);
  });

  test(name + ': a malformed single check is refused in the words it had before several checks', { skip }, async () => {
    for (const [args, said, notSaid] of [
      [['p10650', '3', '--x', 'met', 'how'], /The check number must be the one kosmos task list shows/, null],
      [['p10650', '3', '1', 'met', '--built'], /That looks like an option, not how you checked it/, null],
      [['p10650', 'x3', '1', 'met', 'how', 'extra'], /Usage: kosmos task check/, /The task number must be a number/],
    ]) {
      const r = await run(args);
      assert.equal(r.code, 2, args.join(' ') + '\n' + r.out);
      assert.match(r.out, said, args.join(' '));
      if (notSaid) assert.doesNotMatch(r.out, notSaid, args.join(' '));
      assert.equal(r.posts.length, 0);
    }
  });

  test(name + ': a mistake anywhere in the line sends nothing', { skip }, async () => {
    const cases = [
      [['p10650', '3', '1', 'met', 'a', '1', 'unmet', 'b'], /Check 1 is named twice in this line, so nothing was sent/],
      [['p10650', '3', '1', 'met', 'a', '2', 'maybe', 'b'], /Say met or unmet for the check/],
      [['p10650', '3', '1', 'met', 'a', '2', 'met'], /Usage: kosmos task check/],
      [['p10650', '3', '1', 'met', 'a', '2', 'met', 'b', '--moved-to', '9'], /Only an unmet check can be moved to another task/],
      [['p10650', '3', '1', 'met', 'a', '2', 'unmet', 'b', '--moved-to', '0'], /--moved-to needs the number of the task the unmet part went to/],
      [['p10650', '3', '1', 'met', 'a', '--built', '2', 'met', 'b'], /Usage: kosmos task check/],
      // The words before --built are not whole checks, so --built is check 2's "how", refused as an option.
      [['p10650', '3', '1', 'met', 'a', '2', 'met', '--built'], /That looks like an option, not how you checked it/],
      // --built after a check cut short is not the flag: the line is not whole checks, so it is the usage.
      [['p10650', '3', '1', 'met', 'a', '2', '--built'], /Usage: kosmos task check/],
      [['p10650', '3', '1', 'met', 'a', '2', 'met', '--done'], /That looks like an option, not how you checked it/],
      [['p10650', '3', '1', 'met', 'a', '4x', 'met', 'b'], /The check number must be the one kosmos task list shows/],
      [['p10650', '3', '--built'], /Usage: kosmos task check/],
    ];
    for (const [args, said] of cases) {
      const r = await run(args);
      assert.equal(r.code, 2, args.join(' ') + '\n' + r.out);
      assert.match(r.out, said, args.join(' '));
      assert.equal(r.posts.length, 0, args.join(' ') + ': nothing is sent');
    }
  });
}
