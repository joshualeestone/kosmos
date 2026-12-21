'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11665: `kosmos task message --no-reply` marks a task message an FYI, as `kosmos msg --no-reply` (#7893) and
 * `kosmos post --no-reply` (#2908) do. Driven from both commands (Mac install/kosmos, Windows tools/windows/kosmos-cli.js)
 * against a real board and the real task engine, and at the route itself: the row keeps reply_expected:false, and the
 * line each recipient is woken with says "FYI, no reply requested" where it would say how to reply. Every arm has a
 * control: the same message without the flag carries the reply line and no reply_expected.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-message-noreply-11665.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasknoreply-'));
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
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let projectId;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'NoReply' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara', 'otto'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  try { board.restore(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const token = (name) => sendertoken.mint(name).token;
async function win(argv, agentToken = null) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, text: out.concat(err).join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, agentToken = '') {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: agentToken };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, text: (stdout || '') + (stderr || '') });
    });
  });
}
const CLIS = [['Windows', win], ['Mac', mac]].filter(([label]) => !(label === 'Mac' && SKIP_POSIX_SHELL));

const said = (n) => taskchat.read(projectId, n).filter((x) => x.kind === 'said');
const make = (label) => tasks.create(projectId, { sentence: 'No reply ' + label, who: 'otto' }).number;
const post = (n, body) => fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${n}/message`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('mara') }, body: JSON.stringify(body),
});

/* The typed text, as server.builttell-6330.test.js reads it: set-buffer chunks up to each Enter. */
function pastedMessages(calls) {
  const msgs = [];
  let cur = '';
  let has = false;
  for (const a of calls) {
    if (a[0] === 'set-buffer') { cur += a[a.length - 1]; has = true; }
    else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && has) { msgs.push(cur); cur = ''; has = false; }
  }
  if (has) msgs.push(cur);
  return msgs;
}
async function typedFor(body) {
  const sends = [];
  try {
    chat.setRunner((args) => {
      sends.push(args);
      if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
      return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    });
    chat.setDryRun(false);
    const n = make('typed');
    const res = await post(n, body);
    const json = await res.json();
    assert.equal(res.status, 200, JSON.stringify(json));
    const typed = pastedMessages(sends);
    assert.equal(typed.length, 1, 'one line, for otto: ' + JSON.stringify(typed));
    return { n, line: typed[0] };
  } finally {
    chat.resetForTests();
  }
}

test('kosmos#11665: reply_expected false wakes the assignee with "FYI, no reply requested" in place of how to reply', async () => {
  const { n, line } = await typedFor({ text: 'merged, nothing needed', reply_expected: false });
  assert.match(line, /mara said: "merged, nothing needed" - FYI, no reply requested/, line);
  assert.doesNotMatch(line, /reply in the task/, 'an FYI still asks for a reply: ' + line);
  assert.equal(said(n).at(-1).reply_expected, false, 'the row does not say no reply was asked for');
});

test('kosmos#11665 control: a plain message, and reply_expected true, still say how to reply and store nothing', async () => {
  for (const body of [{ text: 'what do you think?' }, { text: 'what do you think?', reply_expected: true }]) {
    const { n, line } = await typedFor(body);
    assert.match(line, new RegExp(`- reply in the task: kosmos task message ${projectId} ${n}( --to mara)? "\\.\\.\\."`), line);
    assert.doesNotMatch(line, /FYI/, line);
    assert.ok(!('reply_expected' in said(n).at(-1)), 'a message asking for a reply stored reply_expected: ' + JSON.stringify(said(n).at(-1)));
  }
});

test('kosmos#11665: reply_expected that is not true or false is refused, and nothing is recorded', async () => {
  for (const bad of ['false', 0, null, 'no']) {
    const n = make('bad');
    const res = await post(n, { text: 'hello', reply_expected: bad });
    const json = await res.json();
    assert.equal(res.status, 400, JSON.stringify(bad) + ': ' + JSON.stringify(json));
    assert.match(json.error, /reply_expected must be true or false/);
    assert.equal(said(n).length, 0, JSON.stringify(bad) + ': recorded anyway');
  }
});

test('kosmos#11665: either command takes --no-reply first, or among the message options, and sends reply_expected false', async () => {
  for (const [label, run] of CLIS) {
    for (const args of [['--no-reply', projectId, 'N', 'got', 'it'], [projectId, 'N', '--to', 'mara', '--no-reply', 'got', 'it'], [projectId, 'N', '--no-reply', '--no-reply', 'got it']]) {
      const n = make(label);
      const argv = ['task', 'message', ...args.map((a) => (a === 'N' ? String(n) : a))];
      const r = await run(argv, token('mara'));
      assert.equal(r.code, 0, label + ' ' + argv.join(' ') + ': ' + r.text);
      assert.equal(said(n).length, 1, label + ': not recorded once');
      assert.equal(said(n)[0].text, 'got it', label + ': the flag became part of the words: ' + said(n)[0].text);
      assert.equal(said(n)[0].reply_expected, false, label + ' ' + argv.join(' ') + ': not sent as an FYI');
    }
  }
});

test('kosmos#11665 control: without the flag, and after --, either command asks for a reply as before', async () => {
  for (const [label, run] of CLIS) {
    const plain = make(label + ' plain');
    const r1 = await run(['task', 'message', projectId, String(plain), 'got it'], token('mara'));
    assert.equal(r1.code, 0, label + ': ' + r1.text);
    assert.ok(!('reply_expected' in said(plain)[0]), label + ': a plain message was sent as an FYI');
    const escaped = make(label + ' escaped');
    const r2 = await run(['task', 'message', projectId, String(escaped), '--', '--no-reply', 'is a flag'], token('mara'));
    assert.equal(r2.code, 0, label + ': ' + r2.text);
    assert.equal(said(escaped)[0].text, '--no-reply is a flag', label + ': words after -- were read as options');
    assert.ok(!('reply_expected' in said(escaped)[0]), label + ': --no-reply after -- was read as the flag');
  }
});

test('kosmos#11665: both usage lines name the flag', async () => {
  for (const [label, run] of CLIS) {
    const r = await run(['task', 'message'], token('mara'));
    assert.equal(r.code, 2, label + ': ' + r.text);
    assert.match(r.text, /Usage: kosmos task message \[--no-reply\] <project-id> <task-number>/, label + ': ' + r.text);
  }
});
