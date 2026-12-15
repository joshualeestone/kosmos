'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11143 (found in the review of #11139): `kosmos reply --file a.pdf < words.md`, and the same for post, sent the
 * file and dropped the text on stdin without a word: text on stdin is read only with --stdin, and with a file attached
 * the command is not "given no message", so #11139's line never showed. Now a reply or post that went with a file and
 * no words says so, then names --stdin with the command that sends both. Nothing looks at stdin (kosmos#9734 review 2:
 * an agent's open, empty socket cannot be told from a pipe), so the same lines come for a `< file`, an open empty pipe
 * and /dev/null, and none of them says that text was found.
 *
 * Every case runs the shipped command against a stand-in board that records what is posted to it. CONTROLS: a file
 * with words on the command line gets no such line, and the command the line names sends the words with the file.
 *
 *   node --test cli.file-nowords-11143.test.js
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
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-nowords-11143-'));
const HOME = path.join(ROOT, 'kosmos-home');
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));
const WORDS = 'the words that were meant to go with the file';
const WORDS_FILE = path.join(ROOT, 'words.md');
fs.writeFileSync(WORDS_FILE, WORDS + '\n');
const ATTACH = path.join(ROOT, 'report.pdf');
fs.writeFileSync(ATTACH, '%PDF-1.4 not really\n');

const SAID = 'No words went with it.';
const LAST = 'Text on stdin (a pipe, a < file or a heredoc) is read only with --stdin: ';
const VERBS = [
  { name: 'reply', args: ['reply', '--file', ATTACH], how: 'kosmos reply --stdin --file <path>', send: ['reply', '--stdin', '--file', ATTACH],
    words: ['reply', '--file', ATTACH, 'here', 'it', 'is'], went: /Sent, with report\.pdf attached\./ },
  { name: 'post', args: ['post', '--file', ATTACH, 'p1'], how: 'kosmos post --stdin --file <path> <project-id>', send: ['post', '--stdin', '--file', ATTACH, 'p1'],
    words: ['post', '--file', ATTACH, 'p1', 'here', 'it', 'is'], went: /Posted to p1\./ },
];

async function board() {
  const posted = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      let body = null;
      if (req.method === 'POST') {
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = { _unparsable: true }; }
        posted.push({ url: req.url, body });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.startsWith('/api/health')) res.end('{"ok":true,"app":"kosmos"}');
      else if (req.url.startsWith('/api/reply')) res.end('{"kept":true,"attached":"report.pdf"}');
      else res.end('{"delivery":{"state":"placed","id":"m1","outcomes":{"Ana":"placed"}}}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { posted, port: srv.address().port, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

function envFor(port) {
  const env = { ...process.env, HOME: ROOT, USERPROFILE: ROOT, KOSMOS_HOME: HOME, AGENT_WORKFORCE_HOME: ROOT, AGENT_WORKFORCE_DATA: path.join(ROOT, 'data'),
    KOSMOS_PORT: String(port), KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '', CLAUDE_CODE_MESSAGING_TOKEN: '', NOWORDS_FILE: WORDS_FILE };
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
    child.on('close', (code, signal) => (typeof code === 'number' ? resolve({ code, out }) : reject(new Error('no exit code (' + signal + '): ' + out))));
    if (stdin === 'pipe') { child.stdin.on('error', () => { /* it never reads */ }); child.stdin.end(input); }
  });
}

/* It went, with the file and no words, and the output says so and names --stdin. */
function checkNoWords(v, r, posted, name) {
  assert.equal(r.code, 0, name + ': ' + r.out);
  assert.match(r.out, v.went, name + ': it does not say the file went');
  const lines = r.out.trim().split('\n').map((l) => l.trim());
  const at = lines.indexOf(SAID);
  assert.ok(at >= 0, name + ': it does not say that no words went: ' + r.out);
  assert.ok(lines[at + 1].startsWith(LAST + v.how), name + ': the next line does not name --stdin: ' + lines[at + 1]);
  assert.ok(!r.out.includes(WORDS), name + ': the text on stdin was printed');
  assert.equal(posted.length, 1, name + ': not one send');
  assert.ok(String(posted[0].body.file || '').endsWith('report.pdf'), name + ': the file did not go: ' + JSON.stringify(posted[0].body));
  assert.ok(!JSON.stringify(posted[0].body).includes(WORDS), name + ': the words went after all');
}
/* CONTROL: words went with the file (on the command line, or on stdin with --stdin), so there is no such line. */
function checkWords(v, r, posted, name, words) {
  assert.equal(r.code, 0, name + ': ' + r.out);
  assert.match(r.out, v.went, name);
  assert.ok(!r.out.includes(SAID), name + ': it says no words went when they did: ' + r.out);
  assert.ok(!r.out.includes(LAST), name + ': it names --stdin when the words went');
  assert.equal(posted.length, 1, name + ': not one send');
  assert.ok(String(posted[0].body.file || '').endsWith('report.pdf'), name + ': the file did not go');
  assert.equal(String(posted[0].body.text || '').trim(), words, name + ': not these words');
}

const SHAPES = {
  'a < file': '"$@" < "$NOWORDS_FILE"',
  'a heredoc': `"$@" <<'END'\n${WORDS}\nEND`,
  'an open, empty pipe': 'sleep 1 | "$@"',
  '< /dev/null': '"$@" < /dev/null',
};
const SHELLS = ['/bin/sh', '/bin/zsh'].filter((s) => fs.existsSync(s));   // zsh writes a heredoc to a temporary file

for (const v of VERBS) {
  test(`#11143 Mac: ${v.name} --file with text on stdin and no --stdin says no words went, and names --stdin`, { skip: SKIP }, async () => {
    const b = await board();
    try {
      for (const shell of SHELLS) {
        for (const [shape, line] of Object.entries(SHAPES)) {
          b.posted.length = 0;
          checkNoWords(v, await run(shell, ['-c', line, 'sh', MAC_CLI, ...v.args], b.port, 'ignore'), b.posted, `${v.name}, ${shape}, ${shell}`);
        }
      }
      b.posted.length = 0;
      checkWords(v, await run(MAC_CLI, v.words, b.port, 'ignore'), b.posted, v.name + ', CONTROL words on the command line', 'here it is');
      b.posted.length = 0;
      checkWords(v, await run('/bin/sh', ['-c', SHAPES['a < file'], 'sh', MAC_CLI, ...v.send], b.port, 'ignore'), b.posted, v.name + ', CONTROL the command the line names', WORDS);
    } finally { await b.close(); }
  });

  test(`#11143 Windows CLI: ${v.name} --file with text on stdin and no --stdin says no words went, and names --stdin`, async () => {
    const b = await board();
    try {
      const node = (args, stdin, input) => run(process.execPath, [WIN_CLI, ...args], b.port, stdin, input);
      const fromFile = async (args) => { const fd = fs.openSync(WORDS_FILE, 'r'); try { return await node(args, fd); } finally { fs.closeSync(fd); } };
      checkNoWords(v, await node(v.args, 'pipe', WORDS), b.posted, v.name + ', a pipe');
      b.posted.length = 0;
      checkNoWords(v, await fromFile(v.args), b.posted, v.name + ', a < file');   // also what a heredoc is there, in Git Bash or zsh
      b.posted.length = 0;
      checkNoWords(v, await node(v.args, 'ignore'), b.posted, v.name + ', the null device');
      b.posted.length = 0;
      checkWords(v, await node(v.words, 'ignore'), b.posted, v.name + ', CONTROL words on the command line', 'here it is');
      b.posted.length = 0;
      checkWords(v, await fromFile(v.send), b.posted, v.name + ', CONTROL the command the line names', WORDS);
    } finally { await b.close(); }
  });
}

test('#11143 Windows CLI: from PowerShell, where piped text never arrives, the line gives the here-string and not --stdin', async () => {
  const cli = require('./tools/windows/kosmos-cli');
  const b = await board();
  try {
    for (const v of VERBS) {
      b.posted.length = 0;
      const file = path.join(ROOT, 'argv.json');
      fs.writeFileSync(file, JSON.stringify(v.args));
      const said = [];
      const url = 'http://127.0.0.1:' + b.port;
      const code = await cli.main([cli.ARGV_FILE_FLAG, file, '--kosmos-ps-pipeline'], {
        env: {}, url, hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null },
        out: (s) => said.push(s), err: (s) => said.push(s),
      });
      assert.equal(code, 0, v.name + ': ' + said.join('\n'));
      const at = said.indexOf(SAID);
      assert.ok(at >= 0, v.name + ': it does not say that no words went: ' + said.join('\n'));
      assert.match(said[at + 1], /in PowerShell does not reach kosmos\. Give the text as one single-quoted here-string/, v.name);
      assert.ok(!said.join('\n').includes(LAST), v.name + ': it sends a PowerShell caller to --stdin');
    }
  } finally { await b.close(); }
});
