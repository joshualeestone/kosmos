'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11297: kosmos task message --file <path> puts files in a task's conversation, from both commands (Mac
 * install/kosmos, Windows tools/windows/kosmos-cli.js), against a real board and the real task engine. The route's own
 * rules (which files may go, all or nothing) are server.task-message-file-11297.test.js's; these arms hold what each
 * command reads and sends, and what it says.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-message-file-11297.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-cli-')));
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
const dmfiles = require('./engine/dmfiles');
const fleet = require('./test-support/fleet');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let projectId;
let board;
let FILES;
test.before(async () => {
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'MsgFile' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara', 'otto'] }));
  FILES = dmfiles.filesDir('mara');
  assert.ok(FILES && FILES.startsWith(SANDBOX + path.sep), 'the Files folder must be inside the sandbox: ' + FILES);
  fs.mkdirSync(FILES, { recursive: true });
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  try { board.restore(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const token = (name) => sendertoken.mint(name).token;
async function win(argv, agentToken = null, url = base, input = null) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url,
    ...(input === null ? {} : { readStdin: async () => ({ text: input, ended: true, overflow: false }) }),   // kosmos#11294
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, text: out.concat(err).join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, agentToken = '', port = server.address().port, input = '') {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: agentToken };
  return new Promise((resolve, reject) => {
    const child = execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, text: (stdout || '') + (stderr || '') });
    });
    child.stdin.end(input);   // kosmos#11294: an empty stdin unless a test pipes words in
  });
}
const BOTH = [['Windows', win], ['Mac', mac]];
const CLIS = BOTH.filter(([label]) => !(label === 'Mac' && SKIP_POSIX_SHELL));

const said = (n) => taskchat.read(projectId, n).filter((x) => x.kind === 'said');
const make = (label) => tasks.create(projectId, { sentence: 'Files for ' + label }).number;
const put = (name, bytes = 'png') => { const p = path.join(FILES, name); fs.writeFileSync(p, bytes); return p; };

/* kosmos#11294 with kosmos#11297: --stdin and --file together. The words come on stdin and the files with them; typed words
   beside --stdin are still refused, files or not. Each CLI's input goes in its own last argument. */
const piped = (label, run, argv, input) => (label === 'Windows' ? run(argv, token('mara'), base, input) : run(argv, token('mara'), server.address().port, input));
for (const [label, run] of CLIS) {
  test(`${label}: --file and --stdin together send the piped words and the file`, async () => {
    const n = make(label + ' piped');
    const pic = put(label + '-piped.png');
    const r = await piped(label, run, ['task', 'message', projectId, String(n), '--file', pic, '--stdin'], 'piped words with `ticks` and $HOME\n');
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Attached: 1 file/, r.text);
    const row = said(n).at(-1);
    assert.equal(row.text, 'piped words with `ticks` and $HOME');
    assert.deepEqual((row.attachments || []).map((f) => f.name), [label + '-piped.png']);
  });
  test(`${label}: typed words beside --stdin are refused even with --file, and nothing is recorded`, async () => {
    const n = make(label + ' both');
    const pic = put(label + '-both.png');
    const r = await piped(label, run, ['task', 'message', projectId, String(n), '--file', pic, '--stdin', 'typed'], 'piped');
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, /Give the message on stdin OR as arguments, not both/, r.text);
    assert.equal(said(n).length, 0);
  });
  /* kosmos#11665: --no-reply beside --file is an FYI with its file; right after --file it is the missing path, not the flag. */
  test(`${label}: kosmos#11665, --no-reply beside --file sends an FYI with the file, and right after --file it is the path`, async () => {
    const n = make(label + ' fyi');
    const pic = put(label + '-fyi.png');
    const r = await run(['task', 'message', projectId, String(n), '--file', pic, '--no-reply', 'the photo, nothing needed'], token('mara'));
    assert.equal(r.code, 0, r.text);
    const row = said(n).at(-1);
    assert.equal(row.text, 'the photo, nothing needed');
    assert.equal(row.reply_expected, false, 'not sent as an FYI: ' + JSON.stringify(row));
    assert.deepEqual((row.attachments || []).map((f) => f.name), [label + '-fyi.png']);
    const m = make(label + ' fyipath');
    const r2 = await run(['task', 'message', projectId, String(m), '--file', '--no-reply', 'hello'], token('mara'));
    assert.equal(r2.code, 2, r2.text);
    assert.match(r2.text, /--file needs the path of the file to attach, so nothing was sent/, r2.text);
    assert.equal(said(m).length, 0);
  });
  test(`${label}: review 4, --stdin right after --file is the missing path, not the flag, so the next word is not attached`, async () => {
    const n = make(label + ' pathless');
    put('hello');
    const r = await piped(label, run, ['task', 'message', projectId, String(n), '--file', '--stdin', 'hello'], 'piped');
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, /--file needs the path of the file to attach, so nothing was sent/, r.text);
    assert.equal(said(n).length, 0);
  });
}

for (const [label, run] of CLIS) {
  test(`${label}: --file puts a picture in the task's conversation, and says so`, async () => {
    const n = make(label + ' one');
    const pic = put(label + '-hinge.png');
    const r = await run(['task', 'message', projectId, String(n), '--file', pic, 'the cracked hinge'], token('mara'));
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Message recorded on task/);
    assert.match(r.text, /Attached: 1 file, shown in the task's conversation\./);
    const row = said(n).at(-1);
    assert.equal(row.text, 'the cracked hinge');
    assert.deepEqual((row.attachments || []).map((f) => f.name), [label + '-hinge.png']);
  });

  test(`${label}: files alone are a message, and --file may be given more than once, in any place before --`, async () => {
    const n = make(label + ' two');
    const a = put(label + '-before.jpg');
    const b = put(label + '-after.jpg');
    const r = await run(['task', 'message', projectId, String(n), '--file', a, '--to', 'otto', '--file=' + b], token('mara'));
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Attached: 2 files/);
    const row = said(n).at(-1);
    assert.equal(row.text, label + '-before.jpg, ' + label + '-after.jpg', 'the names stand in for the words');
    assert.deepEqual(row.attachments.map((f) => f.name), [label + '-before.jpg', label + '-after.jpg']);
    // Past --, --file is words.
    const words = await run(['task', 'message', projectId, String(n), '--', '--file', 'is', 'a', 'flag'], token('mara'));
    assert.equal(words.code, 0, words.text);
    assert.equal(said(n).at(-1).text, '--file is a flag');
    assert.equal('attachments' in said(n).at(-1), false);
  });

  test(`${label}: a bad --file is refused before anything is sent`, async () => {
    const n = make(label + ' three');
    const ok = put(label + '-ok.png');
    const before = said(n).length;
    for (const [argv, re] of [
      [['--file'], /--file needs the path of the file to attach, so nothing was sent/],
      [['--file', '--to', 'otto', 'hi'], /--file needs the path of the file to attach/],
      [['--file', ok, '--file', ok, 'hi'], /named .*-ok\.png twice, so nothing was sent/],
      [Array.from({ length: 11 }, (_, i) => ['--file', put(label + '-many' + i + '.png')]).flat(), /More than 10 files, so nothing was sent/],
      [['--file', path.join(FILES, 'bad\nname.png'), 'hi'], /control character/],
    ]) {
      const r = await run(['task', 'message', projectId, String(n), ...argv], token('mara'));
      assert.equal(r.code, 2, label + ' ' + JSON.stringify(argv) + ': ' + r.text);
      assert.match(r.text, re, r.text);
    }
    assert.equal(said(n).length, before, 'a refused --file was recorded');
  });

  test(`${label}: the board's refusal of a file is said, and nothing is recorded`, async () => {
    const n = make(label + ' four');
    const outside = path.join(SANDBOX, 'outside-' + label + '.png');
    fs.writeFileSync(outside, 'png');
    const r = await run(['task', 'message', projectId, String(n), '--file', outside, 'look'], token('mara'));
    assert.equal(r.code, 1, r.text);
    assert.match(r.text, /Kosmos refused that message: .*so that message was not recorded/);
    assert.equal(said(n).length, 0);
  });

  /* A board from before #11297 reads no "files": it records the words and drops them unread. The command says so, and
     exits 0 (the words WERE recorded; a failing exit would invite a resend that records them twice). */
  test(`${label}: a board that does not take files is said, not passed off as attached`, async () => {
    let got = null;
    const old = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        // The Mac command asks /api/health first, as it asks any board.
        if (req.url === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"app":"kosmos"}'); return; }
        got = JSON.parse(raw || 'null');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, delivered: [], summary: 'Nobody else is assigned to it, so nobody was told.' }));
      });
    });
    await new Promise((r) => old.listen(0, '127.0.0.1', r));
    try {
      const port = old.address().port;
      const pic = put(label + '-old.png');
      const argv = ['task', 'message', 'proj', '3', '--file', pic, 'look'];
      const r = label === 'Mac' ? await run(argv, token('mara'), port) : await run(argv, token('mara'), `http://127.0.0.1:${port}`);
      assert.equal(r.code, 0, r.text);
      assert.deepEqual(got && got.files, [pic], 'the files were not sent as a list');
      assert.match(r.text, /This Kosmos does not take files with a task message yet, so your words were recorded without them/);
      assert.doesNotMatch(r.text, /Attached:/);
    } finally { old.close(); }
  });
}

/* kosmos#11689: a message refused for its length says, in the refusal, how to send it anyway (attach the full text with
   --file). Both refusing paths: the engine's (words alone) and the server's own check before files are copied. Another
   refusal never carries the line. */
const TOO_LONG_HOW = /To send it anyway, save the full text in a file directly in your Files folder \(or in the folder of a project you are on\) and attach it with --file <path>, with a short summary as the message/;
for (const [label, run] of CLIS) {
  test(`${label}: kosmos#11689, a message refused as too long says to attach the text with --file`, async () => {
    const n = make(label + ' long');
    const long = 'x'.repeat(tasks.MESSAGE_MAX + 5);
    const alone = await run(['task', 'message', projectId, String(n), long], token('mara'));
    assert.equal(alone.code, 1, alone.text);
    assert.match(alone.text, /Kosmos refused that message: keep the message to \d+ characters or fewer/, alone.text);
    assert.match(alone.text, TOO_LONG_HOW, alone.text);
    const withFile = await run(['task', 'message', projectId, String(n), '--file', put(label + '-long.txt', 'report'), long], token('mara'));
    assert.equal(withFile.code, 1, withFile.text);
    assert.match(withFile.text, /so that message was not recorded/, withFile.text);
    assert.match(withFile.text, TOO_LONG_HOW, withFile.text);
    assert.equal(said(n).length, 0, 'an over-long message was recorded');
    const other = await run(['task', 'message', projectId, '99999', 'hello'], token('mara'));
    assert.equal(other.code, 1, other.text);
    assert.match(other.text, /Kosmos refused that message: /, other.text);
    assert.doesNotMatch(other.text, TOO_LONG_HOW, 'the --file line went with a refusal that is not about length');
  });
}

test('kosmos#11689: the Mac and Linux CLI and the Windows CLI say the same too-long line', () => {
  const mac = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8').match(/^TASK_MSG_TOO_LONG_HOW="([^"]+)"$/m);
  const win = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8').match(/^const TASK_MSG_TOO_LONG_HOW = '([^']+)';$/m);
  assert.ok(mac && win, 'a CLI lost its TASK_MSG_TOO_LONG_HOW');
  assert.equal(win[1], mac[1]);
  assert.match(mac[1], TOO_LONG_HOW);
});
