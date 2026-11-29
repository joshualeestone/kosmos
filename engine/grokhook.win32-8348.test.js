'use strict';

/* kosmos#8348: a Grok agent's edits on Windows record their writer and keep an undo copy. engine/groksettings.js now
   writes the PreToolUse hook into the win32 hook file too, in the unquoted `<node> <bridge>` form its lifecycle hooks
   already run there (#4010). grok 1.0.41 runs a Windows hook through whichever shell it finds on that box (GROK_SHELL,
   else pwsh, else Git Bash, else powershell.exe; cmd only by override), so this runs the command the file holds
   under each of those shells that is present, with grok's PreToolUse payload on stdin, as far as the board's keep
   call, against a stub board. Only on win32: on any other host the command is the posix form, which
   grokkeep-5812.test.js drives.

   What this does NOT prove, and the card names it: that a REAL signed-in Windows grok sends this payload. The payload
   here is the shape grok 1.0.41 sends on a Mac (card comment 6222103286), with a Windows cwd. */

require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { answerProof, boardTokens } = require('../test-support/boardproof-stub');

/* #4796: the bridge gets a data root of its own, so the live board token never travels to the stub board. */
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-grokhook-8348-data-'));
const settings = require('./groksettings');
const BRIDGE = path.join(__dirname, '..', 'bin', 'grok-report-bridge.js');
const WIN = process.platform === 'win32';
const TOKEN = 'abc123';

function stubBoard() {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (answerProof(req, res, () => boardTokens(process.env.AGENT_WORKFORCE_DATA, TOKEN))) return;
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      seen.push({ url: req.url, body: (() => { try { return JSON.parse(b); } catch { return null; } })() });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"kept":false,"because":"off"}');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })));
}

/* The shells grok picks from on Windows, each as it would run a command string. Only the ones on this box. */
function shells() {
  const out = [{ name: 'cmd', bin: process.env.ComSpec || 'cmd.exe', args: (c) => ['/d', '/c', c] },
    { name: 'powershell.exe', bin: 'powershell.exe', args: (c) => ['-NoProfile', '-NonInteractive', '-Command', c] }];
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const gitBash = path.join(pf, 'Git', 'bin', 'bash.exe');
  if (fs.existsSync(gitBash)) out.push({ name: 'Git Bash', bin: gitBash, args: (c) => ['-c', c] });
  const pwsh = path.join(pf, 'PowerShell', '7', 'pwsh.exe');
  if (fs.existsSync(pwsh)) out.push({ name: 'pwsh', bin: pwsh, args: (c) => ['-NoProfile', '-NonInteractive', '-Command', c] });
  return out;
}

function run(sh, command, payload, port) {
  return new Promise((resolve) => {
    const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_AGENT_TOKEN: TOKEN };
    const child = spawn(sh.bin, sh.args(command), { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const timer = setTimeout(() => child.kill(), 20000);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.stdin.end(JSON.stringify(payload));
  });
}

/* The command carries node and the bridge unquoted, so a path outside the allowlist is refused by design (a node under
   "Program Files", an 8.3 `~`). Such a box cannot run this; say so rather than fail on the box, not the change. */
const UNSAFE_HERE = WIN && [process.execPath, BRIDGE].some((p) => settings.unsafeForCommand(p, 'win32'))
  && 'this node or checkout path cannot ride unquoted in a Windows hook command (groksettings.unsafeForCommand)';

test('the win32 hook file runs the bridge on a Grok edit under every Windows shell grok picks, as far as the keep', { skip: WIN ? UNSAFE_HERE : 'needs Windows shells' }, async () => {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-grokhook-8348-')));
  const file = path.join(home, 'hooks', 'kosmos-report-bridge.json');
  const r = settings.ensurePrepared(file, BRIDGE);
  assert.equal(r.prepared, true, r.because);
  const written = JSON.parse(fs.readFileSync(file, 'utf8')).hooks;
  assert.equal(written.PreToolUse[0].matcher, '^(search_replace|write)$');
  const command = written.PreToolUse[0].hooks[0].command;
  assert.equal(command, written.Stop[0].hooks[0].command, 'the edit hook runs the lifecycle hooks\' measured command');

  const work = path.join(home, 'work');
  fs.mkdirSync(work);
  const board = await stubBoard();
  try {
    const list = shells();
    assert.ok(list.some((sh) => sh.name === 'cmd') && list.some((sh) => sh.name === 'powershell.exe'), 'cmd and powershell.exe are always tried');
    for (const sh of list) {
      // An edit grok sends with a path relative to its folder: the board is asked to keep the absolute one.
      board.seen.length = 0;
      const edit = { hook_event_name: 'PreToolUse', tool_name: 'search_replace', cwd: work, session_id: 's1',
        tool_input: { file_path: 'a.txt', old_string: 'x', new_string: 'y' } };
      const got = await run(sh, command, edit, board.port);
      assert.equal(got.code, 0, `${sh.name}: exit ${got.code} ${got.stderr}`);
      assert.equal(got.stdout, '', `${sh.name}: the bridge prints nothing, so grok runs the edit`);
      const keeps = board.seen.filter((s) => s.url === '/api/undo/keep');
      assert.deepEqual(keeps.map((s) => s.body), [{ path: path.join(work, 'a.txt'), cwd: work, session: 's1' }], `${sh.name}: one keep, for the file`);

      // A write, which grok sends with an absolute Windows path.
      board.seen.length = 0;
      const abs = path.join(work, 'b.md');
      const wrote = await run(sh, command, { ...edit, tool_name: 'write', tool_input: { file_path: abs, content: 'z' } }, board.port);
      assert.equal(wrote.code, 0, `${sh.name}: exit ${wrote.code} ${wrote.stderr}`);
      assert.deepEqual(board.seen.filter((s) => s.url === '/api/undo/keep').map((s) => s.body), [{ path: abs, cwd: work, session: 's1' }], `${sh.name}: one keep, for the absolute path`);

      // The control: a read is not kept, so the stub can show an absence. The same run also sends a Stop through the same
      // command and expects its report, so "no keep" cannot mean the bridge never started under this shell.
      board.seen.length = 0;
      const read = { ...edit, tool_name: 'read_file' };
      const none = await run(sh, command, read, board.port);
      assert.equal(none.code, 0, `${sh.name}: exit ${none.code} ${none.stderr}`);
      const stop = await run(sh, command, { hook_event_name: 'Stop', reason: 'end_turn', cwd: work, session_id: 's1' }, board.port);
      assert.equal(stop.code, 0, `${sh.name}: exit ${stop.code} ${stop.stderr}`);
      assert.deepEqual(board.seen.filter((s) => s.url === '/api/undo/keep'), [], `${sh.name}: no keep for a read`);
      assert.equal(board.seen.filter((s) => s.url === '/api/report').length, 1, `${sh.name}: the Stop reached the board, so the bridge ran`);
    }
  } finally { board.server.close(); }
});
