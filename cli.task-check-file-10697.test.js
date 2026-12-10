'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10697: `kosmos task check ... met "<how>" --file <path>` sends one file's whole path with a met check, in both
 * CLIs, and says the name the board kept it under. A file on an unmet check, two files on one check, or a --file with no
 * path is refused before anything is sent. A line without --file sends no file field (the control). The harness is
 * cli.task-check-multi-10650.test.js's: install/kosmos against a stub board, the Windows CLI with an injected fetch.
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
const BOARD = 'boardtoken10697checkfile';
const TOKEN = 'cd'.repeat(32);

/* How the stub board answers: a check whose number is in refuseChecks is refused as the board refuses a check the task
   does not hold; the built mark is refused when refuseBuilt, as the board refuses a bare mark with a check not met. */
function answer(route, body, o) {
  if (route.endsWith('/check')) {
    if (o.refuseChecks.includes(body && body.check)) return [400, { error: 'there is no check ' + body.check + ' on task 3.' }];
    const same = o.unchangedCheck !== null && body && body.check === o.unchangedCheck;
    const rs = [null, null, null];
    if (body && body.check >= 1 && body.check <= 3) rs[body.check - 1] = { met: body.met, how: body.how, by: 'a', ...(body.movedTo !== undefined ? { movedTo: body.movedTo } : {}) };
    // kosmos#10697: as the board answers, the name it kept the file under (o.oldBoard: a board from before --file).
    const kept = body && typeof body.file === 'string' && !o.oldBoard ? { attached: body.file.split(/[\\/]/).pop() } : {};
    return [200, { task: { number: 3, sentence: 'x', who: null, doneWhen: ['a', 'b', 'c'], doneWhenResults: rs }, ...(same ? { changed: false } : {}), ...kept }];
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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10697-cli-'));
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
  const opts = { refuseChecks: o.refuseChecks || [], refuseBuilt: Boolean(o.refuseBuilt), dropCheck: o.dropCheck || null, unchangedCheck: o.unchangedCheck || null, dropBuilt: Boolean(o.dropBuilt), oldBoard: Boolean(o.oldBoard) };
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
  const opts = { refuseChecks: o.refuseChecks || [], refuseBuilt: Boolean(o.refuseBuilt), dropCheck: o.dropCheck || null, unchangedCheck: o.unchangedCheck || null, dropBuilt: Boolean(o.dropBuilt), oldBoard: Boolean(o.oldBoard) };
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
const ABS = process.platform === 'win32' ? 'C:\\Users\\x\\Files\\shot.png' : '/Users/x/Files/shot.png';
const checks = (r) => r.posts.filter((p) => p.route.endsWith('/check'));

for (const [name, run, skip] of CLIS) {
  test(name + ': --file after a met check sends its whole path and says the kept name', { skip }, async () => {
    const r = await run(['p10697', '3', '1', 'met', 'opened it', '--file', ABS, '2', 'met', 'read it']);
    assert.equal(r.code, 0, r.out);
    const c = checks(r);
    assert.equal(c.length, 2, r.out);
    assert.equal(c[0].body.file, ABS);
    assert.equal(c[0].body.met, true);
    assert.equal('file' in c[1].body, false, 'CONTROL: the check without --file sends no file');
    assert.match(r.out, /Reported check 1 on task 3 on p10697 as met, with shot\.png kept as its proof\./);
    assert.match(r.out, /Reported check 2 on task 3 on p10697 as met\. It reads/);
  });

  test(name + ': a relative --file path is made whole before it is sent', { skip }, async () => {
    const r = await run(['p10697', '3', '1', 'met', 'opened it', '--file', 'shot.png']);
    assert.equal(r.code, 0, r.out);
    const f = checks(r)[0].body.file;
    assert.ok(path.isAbsolute(f) || /^[A-Za-z]:/.test(f), 'not made whole: ' + f);
    assert.match(f, /shot\.png$/);
  });

  test(name + ': an older board that keeps no file is said, never passed off as kept', { skip }, async () => {
    const r = await run(['p10697', '3', '1', 'met', 'opened it', '--file', ABS], { oldBoard: true });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /this Kosmos did not keep the file: update Kosmos for --file/);
  });

  for (const [why, args, said] of [
    ['an unmet check', ['1', 'unmet', 'it does not', '--file', ABS], /Only a check reported met can carry a file/],
    ['two files on one check', ['1', 'met', 'looked', '--file', ABS, '--file', ABS], /--file is given twice for check 1/],
    ['--file with an option for its path', ['1', 'met', 'looked', '--file', '--built'], /--file needs the path of the file/],
    ['--file with nothing after it', ['1', 'met', 'looked', '--file'], /Usage: kosmos task check/],
    ['a path with a line break', ['1', 'met', 'looked', '--file', '/a/b\nc.png'], /control character/],
  ]) {
    test(name + ': refused before anything is sent: ' + why, { skip }, async () => {
      const r = await run(['p10697', '3', ...args, '2', 'met', 'read it']);
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, said);
      assert.equal(r.posts.length, 0, 'DANGEROUS: something was sent: ' + JSON.stringify(r.posts));
    });
  }
}
