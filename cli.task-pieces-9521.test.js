'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9521: `kosmos task add <project> "<parent>" --pieces-stdin` sends one title per line of stdin as `pieces`, in both
 * CLIs; says which tasks the board made; and says so when a board too old for it made only the task. install/kosmos runs
 * against a stub board; tools/windows/kosmos-cli.js gets an injected fetch and stdin (the cli.task-donewhen-5152 harness).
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
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line');
const TOKEN = 'ab'.repeat(32);
const homes = [];
test.after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9521-cli-')); homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), 'boardtoken9521');
  return home;
}
const ANSWER = (old, pieces, who = null) => JSON.stringify({ task: { number: 7, sentence: 'x', who }, told: null, heard: null, ...(old ? {} : { pieces }) });
function withStub(old, fn, who = null) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let raw = ''; req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body; try { body = JSON.parse(raw); } catch { body = { unparseable: raw }; }
        seen.push(body);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(ANSWER(old, Array.isArray(body.pieces) ? body.pieces.map((_, i) => 8 + i) : undefined, who));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => server.listen(0, '127.0.0.1', async () => {
    let failure = null;
    try { await fn(server.address().port, seen); } catch (e) { failure = e; }
    server.close(() => (failure ? reject(failure) : resolve()));
  }));
}
function sh(port, home, args, input) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: TOKEN };
  delete env.KOSMOS_AGENT_TOKEN_ONLY;
  return new Promise((resolve, reject) => {
    const c = execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(err); return; }
      resolve({ code: err ? err.code : 0, out: String(stdout) + String(stderr) });
    });
    c.stdin.on('error', () => {});   // a refusal ends before reading
    c.stdin.end(input);
  });
}
async function win(argv, input, old, { who = null, ended = true } = {}) {
  const calls = []; const out = []; const err = [];
  const code = await wincli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: TOKEN },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
    readStdin: async () => ({ text: input, ended }),
    fetch: async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push(body);
      return { status: 200, text: async () => ANSWER(old, body && Array.isArray(body.pieces) ? body.pieces.map((_, i) => 8 + i) : undefined, who) };
    },
  });
  return { code, calls, out: out.join('\n') + '\n' + err.join('\n') };
}
const ADD = ['task', 'add', 'p9521', 'Build the house', '--pieces-stdin'];
const INPUT = 'Frame "it" \\ now\n\n   \r\nRoof\r\nDoors\there';
const WANT = ['Frame "it" \\ now', 'Roof', 'Doors here'];

test('#9521 install/kosmos: the pieces go to the board, blank lines aside, and the tasks made are said', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    const r = await sh(port, home, ADD, INPUT);
    assert.equal(r.code, 0, r.out);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].unparseable, undefined, 'JSON the board cannot read: ' + seen[0].unparseable);
    assert.deepEqual(seen[0].pieces, WANT);
    assert.match(r.out, /With 3 pieces under it: tasks 8, 9, 10\./);
    const plain = await sh(port, home, ['task', 'add', 'p9521', 'Alone'], '');
    assert.equal(plain.code, 0, plain.out);
    assert.equal('pieces' in seen[1], false, 'a plain add sent pieces');
  });
});
test('#9521 install/kosmos: a board too old for it made only the task, and that is said', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(true, async (port) => {
    const r = await sh(port, home, ADD, INPUT);
    assert.match(r.out, /too old for --pieces-stdin: only the task was made/);
    assert.match(r.out, /--parent 7/);
    assert.equal(r.code, 1, 'half of what was asked exits 0');
  });
});
test('#9521 install/kosmos: an empty list is refused before any request', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    const r = await sh(port, home, ADD, '\n  \n');
    assert.equal(r.code, 2, r.out); assert.match(r.out, /needs at least one piece/); assert.equal(seen.length, 0);
  });
});
test('#9521 the Windows CLI sends the same list and says the same', async () => {
  const r = await win(ADD, INPUT, false);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.calls[0].pieces, WANT);
  assert.match(r.out, /With 3 pieces under it: tasks 8, 9, 10\./);
  assert.equal('pieces' in (await win(['task', 'add', 'p9521', 'Alone'], '', false)).calls[0], false);
  const old = await win(ADD, INPUT, true); assert.match(old.out, /too old for --pieces-stdin: only the task was made/); assert.match(old.out, /--parent 7/); assert.equal(old.code, 1);
  const empty = await win(ADD, '\n \n', false); assert.equal(empty.code, 2); assert.equal(empty.calls.length, 0); assert.match(empty.out, /needs at least one piece/);
});
test('#9521 both CLIs refuse more than 50 pieces and send nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  const many = Array.from({ length: 51 }, (_, i) => 'piece ' + i).join('\n');
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    const r = await sh(port, home, ADD, many);
    assert.equal(r.code, 2, r.out); assert.match(r.out, /more than 50 pieces/); assert.equal(seen.length, 0);
  });
  const w = await win(ADD, many, false); assert.equal(w.code, 2); assert.equal(w.calls.length, 0); assert.match(w.out, /more than 50 pieces/);
});
test('#9521 a line whose bytes are not UTF-8 is kept as a piece, never dropped', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    const r = await sh(port, home, ADD, Buffer.concat([Buffer.from('one\n'), Buffer.from([0xe9]), Buffer.from('tage\ntwo\n')]));
    assert.equal(r.code, 0, r.out); assert.equal(seen[0].pieces.length, 3, JSON.stringify(seen[0].pieces));
  });
});
test('#9521 the Windows CLI refuses a PowerShell pipe, which never reaches it', async () => {
  const calls = []; const err = [];
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9521-argv-')), 'argv.json');
  homes.push(path.dirname(f));
  fs.writeFileSync(f, JSON.stringify(ADD));
  const code = await wincli.main([wincli.ARGV_FILE_FLAG, f, '--kosmos-ps-pipeline'], {
    env: { KOSMOS_AGENT_TOKEN: TOKEN },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: realHook.agentToken },
    out: () => {}, err: (s) => err.push(s), readStdin: async () => ({ text: 'a', ended: true }),
    fetch: async () => { calls.push(1); return { status: 200, text: async () => '{}' }; },
  });
  assert.equal(code, 2, err.join('\n')); assert.equal(calls.length, 0); assert.match(err.join('\n'), /Nothing was made/);
});
test('#9521 install/kosmos: a list that stops without ending is refused, and a stdin nobody writes to never hangs it', { skip: SKIP_POSIX_SHELL }, () => {
  const src = fs.readFileSync(CLI, 'utf8');
  const i = src.indexOf('if [ -n "$_piecing" ]; then\n        local _prc=0');
  assert.ok(i > 0, 'the pieces reader is not where this looks');
  assert.match(src.slice(i, i + 400), /_read_stdin_quiet "\$KOSMOS_STDIN_CARDS_QUIET_S" strict/, 'the reader no longer uses the bounded helper cli.community-quiet-stdin-8905 proves');
});
test('#9521 the flag where the title goes is refused, never filed as a task, in both CLIs', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    for (const bad of [['task', 'add', 'p9521', '--pieces-stdin', 'Build the house'], ['task', 'add', 'p9521', '--pieces-stdin=x']]) {
      const r = await sh(port, home, bad, 'a\nb\n');
      assert.equal(r.code, 2, r.out); assert.match(r.out, /Put what the task is first/);
    }
    assert.equal(seen.length, 0);
  });
  const w = await win(['task', 'add', 'p9521', '--pieces-stdin', 'Build the house'], 'a\nb\n', false);
  assert.equal(w.code, 2); assert.equal(w.calls.length, 0);
});
test('#9521 with --who, both CLIs say all the pieces are for that agent', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port) => {
    const r = await sh(port, home, ['task', 'add', 'p9521', 'House', '--who', 'mara', '--pieces-stdin'], 'a\nb\n');
    assert.equal(r.code, 0, r.out); assert.match(r.out, /With 2 pieces under it: tasks 8, 9\. All for mara\./);
  }, 'mara');
  const w = await win(['task', 'add', 'p9521', 'House', '--who', 'mara', '--pieces-stdin'], 'a\nb\n', false, { who: 'mara' });
  assert.match(w.out, /With 2 pieces under it: tasks 8, 9\. All for mara\./);
});
test('#9521 the Windows CLI refuses a list that went quiet without ending', async () => {
  const w = await win(ADD, 'a\nb', false, { ended: false });
  assert.equal(w.code, 2); assert.equal(w.calls.length, 0); assert.match(w.out, /went quiet before it ended/);
});
test('#9521 install/kosmos: a list too long for one request is refused in words', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(false, async (port, seen) => {
    const r = await sh(port, home, ADD, Array.from({ length: 50 }, () => 'x'.repeat(2100)).join('\n'));
    assert.equal(r.code, 2, r.out.slice(0, 300)); assert.match(r.out, /too long/); assert.equal(seen.length, 0);
  });
});
