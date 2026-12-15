'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11139 (agent feedback): `kosmos msg <agent> < file` with no --stdin sent nothing and printed only the usage, so
 * an agent could believe the message had gone. msg, post and reply given no message now say first that nothing was sent,
 * then the usage, then that text on stdin is read only with --stdin, with the command that works. Nothing looks at stdin
 * (kosmos#9734 review 2: an agent's open, empty socket cannot be told from a pipe), so the same lines come for a pipe, a
 * `< file`, a heredoc, an open empty pipe and < /dev/null, and none of them says that text was found.
 *
 * Every case runs the shipped command against a stand-in board that counts what is posted to it; the CONTROL sends the
 * same file with --stdin and the board gets it, so "nothing was posted" is not a board that cannot hear.
 *
 *   node --test cli.stdin-noflag-11139.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const MAC_CLI = path.join(__dirname, 'install', 'kosmos');
const WIN_CLI = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');
const SKIP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) under /bin/sh');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-noflag-11139-'));
const HOME = path.join(ROOT, 'kosmos-home');
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));
const WORDS = 'the words nobody should see repeated';
const FILE = path.join(ROOT, 'message.md');
fs.writeFileSync(FILE, WORDS + '\n');

const VERBS = [
  { name: 'msg', args: ['msg', 'leo'], said: /^\s*Nothing was sent: kosmos msg needs an agent name, then the message\.$/m, usage: /Usage: kosmos msg \[/, how: 'kosmos msg --stdin <agent>', send: ['msg', '--stdin', 'leo'] },
  { name: 'msg --corrects', args: ['msg', '--corrects', 'm12'], said: /^\s*Nothing was sent: kosmos msg --corrects <id> needs the new words\.$/m, usage: /Usage: kosmos msg \[/, how: 'kosmos msg --corrects <id> --stdin', send: ['msg', '--corrects', 'm12', '--stdin'] },
  { name: 'post', args: ['post', 'p1'], said: /^\s*Nothing was posted: kosmos post needs a project id, then the message\.$/m, usage: /Usage: kosmos post \[/, how: 'kosmos post --stdin <project-id>', send: ['post', '--stdin', 'p1'] },
  { name: 'reply', args: ['reply'], said: /^\s*Nothing was sent: kosmos reply needs the words to send\.$/m, usage: /Usage: kosmos reply \[/, how: 'kosmos reply --stdin', send: ['reply', '--stdin'] },
  { name: 'reply --pin', args: ['reply', '--pin'], said: /^\s*Nothing was sent: kosmos reply needs the words to send\.$/m, usage: /Usage: kosmos reply \[/, how: 'kosmos reply --stdin', send: ['reply', '--pin', '--stdin'] },
];
const LAST = 'Text on stdin (a pipe, a < file or a heredoc) is read only with --stdin: ';

function checkRefusal(v, r, name) {
  assert.equal(r.code, 2, name + ': ' + r.out);
  const lines = r.out.trim().split('\n').map((l) => l.trim());
  assert.match(lines[0], v.said, name + ': the first line does not say that nothing went: ' + lines[0]);
  assert.match(r.out, v.usage, name + ': the usage is gone');
  assert.ok(lines[lines.length - 1].startsWith(LAST + v.how), name + ': the last line does not name --stdin: ' + lines[lines.length - 1]);
  assert.ok(!r.out.includes(WORDS), name + ': the text on stdin was printed');
}

async function board() {
  const posted = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      if (req.method === 'POST') posted.push({ url: req.url, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(req.url.startsWith('/api/health') ? '{"ok":true,"app":"kosmos"}' : '{"kept":true,"delivery":{"state":"placed","id":"m1"}}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { posted, port: srv.address().port, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

function envFor(port) {
  const env = { ...process.env, HOME: ROOT, USERPROFILE: ROOT, KOSMOS_HOME: HOME, AGENT_WORKFORCE_HOME: ROOT, AGENT_WORKFORCE_DATA: path.join(ROOT, 'data'),
    KOSMOS_PORT: String(port), KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '', NOFLAG_FILE: FILE };
  delete env.TMUX; delete env.TMUX_PANE;
  return env;
}
/* Run to the end; stdin is 'ignore' (/dev/null), an open file descriptor, or 'pipe' with `input` written and closed. */
function run(cmd, args, port, stdin, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: envFor(port), stdio: [stdin, 'pipe', 'pipe'], timeout: 30000 });
    let out = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const r = { code, out };
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + signal + '): ' + out)); return; }
      resolve(r);
    });
    if (stdin === 'pipe') { child.stdin.on('error', () => { /* it never reads */ }); child.stdin.end(input); }
  });
}

/* The ways text is put on stdin, as a shell writes them. "$@" is the command; the file comes from the environment. */
const SHAPES = {
  'a pipe': 'cat "$NOFLAG_FILE" | "$@"',
  'a < file': '"$@" < "$NOFLAG_FILE"',
  'a heredoc': `"$@" <<'END'\n${WORDS}\nEND`,
  'an open, empty pipe': 'sleep 1 | "$@"',
  'CONTROL < /dev/null': '"$@" < /dev/null',
};
const SHELLS = ['/bin/sh', '/bin/zsh'].filter((s) => fs.existsSync(s));   // zsh writes a heredoc to a temporary file

for (const v of VERBS) {
  test(`#11139 Mac: ${v.name} with text on stdin and no --stdin sends nothing and names --stdin`, { skip: SKIP }, async () => {
    const b = await board();
    try {
      for (const shell of SHELLS) {
        for (const [shape, line] of Object.entries(SHAPES)) {
          const r = await run(shell, ['-c', line, 'sh', MAC_CLI, ...v.args], b.port, 'ignore');
          checkRefusal(v, r, `${v.name}, ${shape}, ${shell}`);
        }
      }
      assert.deepEqual(b.posted, [], 'something reached the board');
      await run('/bin/sh', ['-c', SHAPES['a < file'], 'sh', MAC_CLI, ...v.send], b.port, 'ignore');
      assert.equal(b.posted.length, 1, 'CONTROL: the command the last line names did not send');
      assert.ok(b.posted[0].body.includes(WORDS), 'CONTROL: the file was not what was sent: ' + b.posted[0].body);
    } finally { await b.close(); }
  });

  test(`#11139 Windows CLI: ${v.name} with text on stdin and no --stdin sends nothing and names --stdin`, async () => {
    const b = await board();
    try {
      const node = (args, stdin, input) => run(process.execPath, [WIN_CLI, ...args], b.port, stdin, input);
      const fromFile = async (args) => { const fd = fs.openSync(FILE, 'r'); try { return await node(args, fd); } finally { fs.closeSync(fd); } };
      checkRefusal(v, await node(v.args, 'pipe', WORDS), v.name + ', a pipe');
      checkRefusal(v, await fromFile(v.args), v.name + ', a < file');   // also what a heredoc is there, in Git Bash or zsh
      checkRefusal(v, await node(v.args, 'ignore'), v.name + ', CONTROL the null device');
      assert.deepEqual(b.posted, [], 'something reached the board');
      await fromFile(v.send);
      assert.equal(b.posted.length, 1, 'CONTROL: the command the last line names did not send');
      assert.ok(b.posted[0].body.includes(WORDS), 'CONTROL: the file was not what was sent: ' + b.posted[0].body);
    } finally { await b.close(); }
  });
}

test('#11139 Mac: --help opens with the usage, not with "Nothing was sent" (the bare verb still says it)', { skip: SKIP }, async () => {
  for (const verb of ['msg', 'post', 'reply']) {
    const help = await run(MAC_CLI, [verb, '--help'], 9, 'ignore');
    assert.equal(help.code, 0, verb + ': ' + help.out);
    assert.match(help.out.trim(), new RegExp('^Usage: kosmos ' + verb + ' '), verb + ' --help');
    assert.doesNotMatch(help.out, /Nothing was (sent|posted)/, verb + ' --help');
    const bare = await run(MAC_CLI, [verb], 9, 'ignore');
    assert.equal(bare.code, 2, verb + ': ' + bare.out);
    assert.match(bare.out.trim(), /^Nothing was (sent|posted): /, verb + ' run bare');
  }
  // kosmos#7980: the help mark left in somebody's environment does not hide the line from a message that did not go.
  const child = await run('/bin/sh', ['-c', 'KOSMOS_HELP_REDISPATCH=1 "$@"', 'sh', MAC_CLI, 'msg', 'leo'], 9, 'ignore');
  assert.match(child.out.trim(), /^Nothing was sent: /);
});

test('#11139 Windows CLI: from PowerShell, where piped text never arrives, the last line gives the here-string and not --stdin', async () => {
  const cli = require('./tools/windows/kosmos-cli');
  for (const v of VERBS) {
    const file = path.join(ROOT, 'argv.json');
    fs.writeFileSync(file, JSON.stringify(v.args));
    const err = [];
    const code = await cli.main([cli.ARGV_FILE_FLAG, file, '--kosmos-ps-pipeline'], {
      env: {}, url: 'http://127.0.0.1:9', hook: { resolveUrl: () => 'http://127.0.0.1:9', readBoardToken: () => null, agentToken: () => null },
      out: (s) => err.push(s), err: (s) => err.push(s),
    });
    assert.equal(code, 2, v.name + ': ' + err.join('\n'));
    assert.match(err[0], v.said, v.name);
    assert.match(err[err.length - 1], /in PowerShell does not reach kosmos\. Give the text as one single-quoted here-string/, v.name);
    assert.ok(!err.join('\n').includes(LAST), v.name + ': it sends a PowerShell caller to --stdin');
  }
});
