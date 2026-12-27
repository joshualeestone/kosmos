'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11294: kosmos task message --stdin takes the words from standard input, as post, msg and reply do, from both
 * commands (Mac install/kosmos, Windows tools/windows/kosmos-cli.js), against a real board and the real task engine.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-message-stdin-11294.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgstdin-cli-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

let base;
let projectId;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' }), fleet.agent('kai', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'MsgStdin' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara', 'otto'] }));   // kai is NOT on it
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  try { board.restore(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const taskOf = (n) => tasks.byNumber(projects.readAll().find((p) => p.id === projectId), n);
const isDone = (n) => tasks.progressOf(taskOf(n)).closed;
const token = (name) => sendertoken.mint(name).token;

async function win(argv, agentToken = null, input = '', url = base) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url, readStdin: async () => ({ text: input, ended: true, overflow: false }),
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, text: out.concat(err).join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, agentToken = '', input = '', port = server.address().port) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: agentToken };
  return new Promise((resolve, reject) => {
    const child = execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, text: (stdout || '') + (stderr || '') });
    });
    child.stdin.end(input);
  });
}
const BOTH = [['Windows', win], ['Mac', mac]];
/* kosmos#8378: on Windows the Mac CLI (install/kosmos) runs by its shebang line, which Windows cannot do, so the
   tests that loop over both commands drive only the Windows CLI there. Everywhere else CLIS is BOTH. */
const CLIS = BOTH.filter(([label]) => !(label === 'Mac' && SKIP_POSIX_SHELL));

const said = (n) => taskchat.read(projectId, n).filter((x) => x.kind === 'said');
const make = (label, who) => tasks.create(projectId, { sentence: 'Message to ' + label, ...(who ? { who } : {}) }).number;
/* Review 2: delivery reached otto's window. This board is a dry run that types into no window, so a delivery that got
   that far reads "Not told: otto (we could not check its window ...)"; any earlier stop (off the project, switched off)
   gives another reason, and a dropped name gives no otto at all. */
const REACHED_OTTO = /(\bTold [^.]*\botto\b|Not told: otto \(we could not check its window)/;


/* Backticks, $, both quotes, a backslash and two lines: what a double-quoted argument would mangle. */
const RICH = 'run `kosmos whoami` and $HOME, "quoted" and \'single\', a back\\slash\nsecond line';

test('#11294: --stdin records the words verbatim, from either command', async () => {
  for (const [label, run] of CLIS) {
    const n = make('rich ' + label);
    const r = await run(['task', 'message', projectId, String(n), '--stdin'], token('mara'), RICH + '\n');
    assert.equal(r.code, 0, label + ': ' + r.text);
    assert.match(r.text, /Message recorded on task/, label + ': ' + r.text);
    assert.equal(said(n).length, 1, label);
    /* kosmos#11358: the task's record keeps a line break inside the words (JSON writes it as \n, so a row never splits). */
    assert.equal(said(n)[0].text, RICH, label + ': the words arrive as written, with the trailing newline trimmed');
  }
});

test('#11294: --stdin sits anywhere among the options, beside --to', async () => {
  for (const [label, run] of CLIS) {
    const a = make('before ' + label);
    const ra = await run(['task', 'message', projectId, String(a), '--stdin', '--to', 'otto'], token('mara'), 'to otto, piped');
    assert.equal(ra.code, 0, label + ': ' + ra.text);
    assert.match(ra.text, REACHED_OTTO, label + ': --to still names otto: ' + ra.text);
    assert.equal(said(a)[0].text, 'to otto, piped', label);
    const b = make('after ' + label);
    const rb = await run(['task', 'message', projectId, String(b), '--to', 'otto', '--stdin'], token('mara'), 'after the to');
    assert.equal(rb.code, 0, label + ': ' + rb.text);
    assert.equal(said(b)[0].text, 'after the to', label);
  }
});

/* kosmos#11665: --no-reply with --stdin, both orders, from either command: the piped words are the message and it is an FYI. */
test('kosmos#11665: --no-reply beside --stdin sends the piped words as an FYI', async () => {
  for (const [label, run] of CLIS) {
    for (const opts of [['--no-reply', '--stdin'], ['--stdin', '--no-reply']]) {
      const n = make('fyi ' + label);
      const r = await run(['task', 'message', projectId, String(n), ...opts], token('mara'), 'piped, no answer needed\n');
      assert.equal(r.code, 0, label + ' ' + opts.join(' ') + ': ' + r.text);
      assert.equal(said(n).length, 1, label);
      assert.equal(said(n)[0].text, 'piped, no answer needed', label + ': the flag was read as words');
      assert.equal(said(n)[0].reply_expected, false, label + ' ' + opts.join(' ') + ': not sent as an FYI');
    }
  }
});

test('#11294: words beside --stdin are refused and nothing is recorded', async () => {
  for (const [label, run] of CLIS) {
    const n = make('both ' + label);
    const r = await run(['task', 'message', projectId, String(n), '--stdin', 'typed', 'words'], token('mara'), 'piped words');
    assert.equal(r.code, 2, label + ': ' + r.text);
    assert.match(r.text, /Give the message on stdin OR as arguments, not both: kosmos task message <project-id> <task-number> \[--to <agent> \.\.\.\] --stdin < message\.md/, label + ': ' + r.text);
    assert.equal(said(n).length, 0, label + ': recorded anyway');
  }
});

test('#11294: past -- the word --stdin is the message, and stdin is not read', async () => {
  for (const [label, run] of CLIS) {
    const n = make('dashdash ' + label);
    const r = await run(['task', 'message', projectId, String(n), '--', '--stdin'], token('mara'), 'must not be read');
    assert.equal(r.code, 0, label + ': ' + r.text);
    assert.equal(said(n).length, 1, label);
    assert.equal(said(n)[0].text, '--stdin', label);
  }
});

test('#11294: blank stdin is refused, and no words without --stdin names it', async () => {
  for (const [label, run] of CLIS) {
    const n = make('blank ' + label);
    const r = await run(['task', 'message', projectId, String(n), '--stdin'], token('mara'), '\n\n');
    assert.equal(r.code, 2, label + ': ' + r.text);
    assert.match(r.text, /--stdin reads the message from a pipe or file, and nothing was piped in/, label + ': ' + r.text);
    const r2 = await run(['task', 'message', projectId, String(n), '--'], token('mara'), 'text a caller forgot to flag');
    assert.equal(r2.code, 2, label + ': ' + r2.text);
    assert.match(r2.text, /Text on stdin \(a pipe, a < file or a heredoc\) is read only with --stdin: kosmos task message/, label + ': ' + r2.text);
    assert.equal(said(n).length, 0, label + ': recorded anyway');
  }
});

test('#11294: a piped message the board refuses is kept in a private file', async () => {
  for (const [label, run] of CLIS) {
    const n = make('kept ' + label);
    const words = 'piped for kai ' + label;
    const r = await run(['task', 'message', projectId, String(n), '--to', 'kai', '--stdin'], token('mara'), words);
    assert.equal(r.code, 1, label + ': ' + r.text);
    assert.match(r.text, /kai is not on this project/, label + ': ' + r.text);
    const m = r.text.match(/The piped message was not sent; it is saved at (\S+)/);
    assert.ok(m, label + ': no saved path: ' + r.text);
    assert.equal((r.text.match(/saved at/g) || []).length, 1, label + ': kept exactly once: ' + r.text);
    assert.equal(fs.readFileSync(m[1], 'utf8'), words, label + ': the copy holds the words');
    fs.rmSync(m[1], { force: true });
    assert.equal(said(n).length, 0, label);
  }
});

test('#11294: the 2000-character limit applies to piped words as it does to typed ones', async () => {
  for (const [label, run] of CLIS) {
    const n = make('long ' + label);
    const long = 'x'.repeat(2001);
    const typed = await run(['task', 'message', projectId, String(n), long], token('mara'));
    const piped = await run(['task', 'message', projectId, String(n), '--stdin'], token('mara'), long);
    assert.notEqual(typed.code, 0, label + ': the premise: 2001 typed characters are refused: ' + typed.text);
    assert.equal(piped.code, typed.code, label + ': piped ' + piped.text + ' / typed ' + typed.text);
    assert.match(piped.text, /The piped message was not sent; it is saved at/, label + ': the refused piped words are kept: ' + piped.text);
    assert.equal(said(n).length, typed.code === 0 ? 2 : 0, label);
  }
});

/* Review 1: a port nothing listens on, so either command finds Kosmos down. */
async function deadPort() {
  const net = require('node:net');
  const srv = net.createServer();
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const port = srv.address().port;
  await new Promise((res) => srv.close(res));
  return port;
}

test('#11294 review 1: with Kosmos down, piped words are read and kept once, from either command', async () => {
  const port = await deadPort();
  const runs = [['Windows', (input) => win(['task', 'message', projectId, '3', '--stdin'], token('mara'), input, 'http://127.0.0.1:' + port)],
    ['Mac', (input) => mac(['task', 'message', projectId, '3', '--stdin'], token('mara'), input, port)]]
    .filter(([label]) => !(label === 'Mac' && SKIP_POSIX_SHELL));
  for (const [label, run] of runs) {
    const words = 'kept while down ' + label;
    const r = await run(words);
    /* Review 2: nothing listens, so it surely did not arrive: exit 1 and "was not sent", never the maybe. */
    assert.equal(r.code, 1, label + ': ' + r.text);
    const m = r.text.match(/The piped message was not sent; it is saved at (\S+)/);
    assert.ok(m, label + ': no saved copy while down: ' + r.text);
    assert.equal((r.text.match(/saved at/g) || []).length, 1, label + ': kept exactly once: ' + r.text);
    assert.equal(fs.readFileSync(m[1], 'utf8'), words, label + ': the copy holds the words');
    assert.ok(r.text.trim().indexOf('The piped message') > 0, label + ': the reason comes before the copy: ' + r.text);
    fs.rmSync(m[1], { force: true });
  }
});

test('#11294 review 1: no message at all is the usage error and names --stdin, the same from either command', async () => {
  for (const [label, run] of CLIS) {
    for (const argv of [['task', 'message', projectId, 'x'], ['task', 'message', projectId], ['task', 'message']]) {
      const r = await run(argv, token('mara'));
      assert.equal(r.code, 2, label + ' ' + argv.join(' ') + ': ' + r.text);
      assert.match(r.text, /Usage: kosmos task message \[--no-reply\] <project-id> <task-number> \[--to <agent> \.\.\. \[--due <when>\]\] \[--file <path> \.\.\.\] \[--stdin\]/, label + ' ' + argv.join(' ') + ': ' + r.text);
      assert.match(r.text, /is read only with --stdin: kosmos task message/, label + ' ' + argv.join(' ') + ': ' + r.text);
    }
  }
});
