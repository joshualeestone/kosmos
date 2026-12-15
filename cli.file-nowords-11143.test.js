'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11143 (found in the review of #11139): `kosmos reply --file a.pdf < words.md`, and the same for post, sent the
 * file and dropped the text on stdin without a word: text on stdin is read only with --stdin, and with a file attached
 * the command is not "given no message", so #11139's line never showed. Now a reply or post that went with a file and
 * no words says so, then names --stdin with the command that sends the words alone. Nothing looks at stdin (kosmos#9734
 * review 2: an agent's open, empty socket cannot be told from a pipe), so the same lines come for a `< file`, an open
 * empty pipe and /dev/null, and none of them says that text was found.
 *
 * Every case runs the shipped command against a stand-in board that records what is posted to it, once for each place
 * a file can go out from (one file, several taken, several on an older board, a post placed, a post not everyone
 * confirmed), and checks the lines are on the stream the confirmation went to. CONTROLS: a file with words on the
 * command line gets no such line, the command the line names sends the words alone (the file has gone, so naming
 * --file would send it again), and --stdin with --file sends both.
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
const ATTACH2 = path.join(ROOT, 'notes.txt');
fs.writeFileSync(ATTACH2, 'notes\n');

const SAID = 'No words went with it. What you attached has gone, so do not attach it again.';
/* The cause only, and no command: a post not everyone confirmed says, in its own lines, not to re-post, and where not
   every file is known to have gone the lines before say to send those again. */
const SAID_UNSURE = 'No words went with it: text on stdin (a pipe, a < file or a heredoc) is read only with --stdin.';
const LAST = 'Text on stdin (a pipe, a < file or a heredoc) is read only with --stdin: ';
/* What the board answers. Each case reaches a different place a file can go out from, in both CLIs. */
const ONE = '{"kept":true,"attached":"report.pdf"}';
const ALL = '{"kept":true,"attached":"report.pdf","attachedAll":["report.pdf","notes.txt"]}';
const PINNED = '{"kept":true,"attached":"report.pdf","pinned":{"ok":true}}';   // reply --pin (kosmos#11115)
const PINNED_ALL = '{"kept":true,"attached":"report.pdf","attachedAll":["report.pdf","notes.txt"],"pinned":{"ok":true}}';
const OLDER = '{"kept":true,"attached":"report.pdf"}';   // an older board: several files sent, one taken
const PLACED = '{"delivery":{"state":"placed","id":"m1","outcomes":{"Ana":"placed"}}}';
const PLACED_ALL = '{"delivery":{"state":"placed","id":"m1","outcomes":{"Ana":"placed"}},"attachedAll":["report.pdf","notes.txt"]}';
const PLACED_UNREAD = '{"delivery":{"state":"placed","id":"m1","outcomes":{"Ana":"placed"}},"attachedAll":[]}';   // posted, files not confirmed
const PIN_REFUSED = '{"kept":true,"attached":"report.pdf","pinned":{"ok":false,"because":"the pin could not be saved"}}';
const PLACED_PINNED = '{"delivery":{"state":"placed","id":"m1","outcomes":{"Ana":"placed"}},"pinned":{"kind":"decision"}}';   // post --pin (kosmos#11035)
const UNSURE = '{"delivery":{"state":"unconfirmed","because":"a member did not answer","outcomes":{"Ana":"unconfirmed"}}}';

const REPLY_HOW = 'kosmos reply --stdin';
const REPLY_PIN_HOW = 'kosmos reply --stdin --pin';   // --pin kept, or the file with no words stays pinned as the decision
const POST_PIN_HOW = 'kosmos post --stdin --pin decision p1';
const POST_HOW = 'kosmos post --stdin p1';   // the project the post went to, so the command works as written
/* `winErr`: on Windows the lines follow the confirmation, which a not-everyone-confirmed post writes to stderr. The Mac
   CLI writes all of it to stdout. `code`: the exit status, 3 when not everyone is confirmed. */
const CASES = [
  { name: 'reply, one file', args: ['reply', '--file', ATTACH], answer: ONE, how: REPLY_HOW, went: /Sent, with report\.pdf attached\./ },
  { name: 'reply, two files, all taken', args: ['reply', '--file', ATTACH, '--file', ATTACH2], answer: ALL, how: REPLY_HOW, went: /Sent, with 2 files attached in one message\./ },
  { name: 'reply, two files, an older board', args: ['reply', '--file', ATTACH, '--file', ATTACH2], answer: OLDER, how: null, went: /Sent, but with only report\.pdf attached/ },
  { name: 'reply --pin, one file', args: ['reply', '--pin', '--file', ATTACH], answer: PINNED, how: REPLY_PIN_HOW, went: /Sent, with report\.pdf attached\./, after: 'Pinned as the current decision, above your conversation with them.' },
  { name: 'reply --pin, two files, all taken', args: ['reply', '--pin', '--file', ATTACH, '--file', ATTACH2], answer: PINNED_ALL, how: REPLY_PIN_HOW, went: /Sent, with 2 files attached in one message\./, after: 'Pinned as the current decision, above your conversation with them.' },
  { name: 'reply --pin, the pin refused', args: ['reply', '--pin', '--file', ATTACH], answer: PIN_REFUSED, how: REPLY_PIN_HOW, went: /Sent, with report\.pdf attached\./, after: 'It was not pinned: the pin could not be saved. The reply itself was sent.' },
  { name: 'reply --pin, a board older than --pin', args: ['reply', '--pin', '--file', ATTACH], answer: ONE, how: REPLY_PIN_HOW, went: /Sent, with report\.pdf attached\./, after: 'It was not pinned: this Kosmos is older than --pin. Update Kosmos to pin replies.' },
  { name: 'post --pin, placed', args: ['post', '--pin', 'decision', '--file', ATTACH, 'p1'], answer: PLACED_PINNED, how: POST_PIN_HOW, went: /Posted to p1\./, after: 'Pinned as decision: kosmos room p1 shows it first.' },
  { name: 'post --pin with a word no board pins by, an older board', args: ['post', '--pin', 'a;b', '--file', ATTACH, 'p1'], answer: PLACED, how: POST_HOW, went: /Posted to p1\./ },
  { name: 'post, placed', args: ['post', '--file', ATTACH, 'p1'], answer: PLACED, how: POST_HOW, went: /Posted to p1\./ },
  { name: 'post, two files, all on it', args: ['post', '--file', ATTACH, '--file', ATTACH2, 'p1'], answer: PLACED_ALL, how: POST_HOW, went: /All 2 files went with it, in one post\./ },
  { name: 'post, two files, an older board', args: ['post', '--file', ATTACH, '--file', ATTACH2, 'p1'], answer: PLACED, how: null, went: /Only report\.pdf went with it/ },
  { name: 'post, two files, not confirmed on it', args: ['post', '--file', ATTACH, '--file', ATTACH2, 'p1'], answer: PLACED_UNREAD, how: null, went: /could not confirm which files are on it/ },
  { name: 'post, not everyone confirmed', args: ['post', '--file', ATTACH, 'p1'], answer: UNSURE, how: null, went: /Posted, but not everyone is confirmed/, winErr: true, code: 3 },
];

const caseOf = (name) => { const c = CASES.find((x) => x.name === name); assert.ok(c, 'no case ' + name); return c; };

async function board(answer) {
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
      else res.end(answer || (req.url.startsWith('/api/reply') ? ONE : PLACED));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { posted, port: srv.address().port, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

function envFor(port) {
  const e = { ...process.env, HOME: ROOT, USERPROFILE: ROOT, KOSMOS_HOME: HOME, AGENT_WORKFORCE_HOME: ROOT, AGENT_WORKFORCE_DATA: path.join(ROOT, 'data'),
    KOSMOS_PORT: String(port), KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '', CLAUDE_CODE_MESSAGING_TOKEN: '', NOWORDS_FILE: WORDS_FILE };
  delete e.TMUX; delete e.TMUX_PANE;
  return e;
}
/* Run to the end; stdin is 'ignore' (/dev/null), an open file descriptor, or 'pipe' with `input` written and closed.
   stdout and stderr are kept apart, so the stream each line goes to is checked. */
function run(cmd, args, port, stdin, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: envFor(port), stdio: [stdin, 'pipe', 'pipe'], timeout: 30000 });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (exitCode, signal) => {
      const r = { code: exitCode, out, err, all: out + err };
      if (typeof r.code !== 'number') { reject(new Error('no exit code (' + signal + '): ' + out + err)); return; }   // #3628
      resolve(r);
    });
    if (stdin === 'pipe') { child.stdin.on('error', () => { /* it never reads */ }); child.stdin.end(input); }
  });
}

/* It went, with the file and no words, and the stream the confirmation went to says so and names the words-only command. */
function checkNoWords(c, r, posted, name, stream) {
  assert.equal(r.code, c.code || 0, name + ': ' + r.all);
  assert.match(r.all, c.went, name + ': it does not say the file went: ' + r.all);
  const lines = r[stream].trim().split('\n').map((l) => l.trim());
  if (!c.how) {
    assert.ok(lines.includes(SAID_UNSURE), name + ': ' + stream + ' does not give the cause: [' + r.out + '] [' + r.err + ']');
    assert.ok(!r.all.includes(SAID) && !r.all.includes(LAST), name + ': it names a command to post again: ' + r.all);
  } else {
    const at = lines.indexOf(SAID);
    assert.ok(at >= 0, name + ': ' + stream + ' does not say that no words went: [' + r.out + '] [' + r.err + ']');
    assert.ok(String(lines[at + 1]).startsWith(LAST + c.how), name + ': the next line does not name ' + c.how + ': ' + lines[at + 1]);
    assert.ok(!lines[at + 1].includes('--file'), name + ': the line would send the file again: ' + lines[at + 1]);
    assert.equal(lines[at + 1].includes('--pin'), c.how.includes('--pin'), name + ': --pin in the command is not as it was given: ' + lines[at + 1]);
    if (c.after) assert.equal(lines[at + 2], c.after, name + ': what the pin did does not come last');
  }
  assert.ok(!r.all.includes(WORDS), name + ': the text on stdin was printed');
  assert.equal(posted.length, 1, name + ': not one send');
  assert.ok(String(posted[0].body.file || '').endsWith('report.pdf'), name + ': the file did not go: ' + JSON.stringify(posted[0].body));
  assert.ok(!JSON.stringify(posted[0].body).includes(WORDS), name + ': the words went after all');
}
/* CONTROL: words went (on the command line, or on stdin with --stdin), so there is no such line. */
function checkWords(r, posted, name, words, withFile) {
  assert.equal(r.code, 0, name + ': ' + r.all);
  assert.ok(!r.all.includes(SAID), name + ': it says no words went when they did: ' + r.all);
  assert.ok(!r.all.includes(LAST), name + ': it names --stdin when the words went');
  assert.equal(posted.length, 1, name + ': not one send');
  assert.equal(String(posted[0].body.text || '').trim(), words, name + ': not these words');
  assert.equal(String(posted[0].body.file || '').endsWith('report.pdf'), withFile, name + ': the file ' + (withFile ? 'did not go' : 'went'));
}
const CONTROLS = [
  { verb: 'reply', words: ['reply', '--file', ATTACH, 'here', 'it', 'is'], how: ['reply', '--stdin'], both: ['reply', '--stdin', '--file', ATTACH] },
  { verb: 'reply --pin', words: ['reply', '--pin', '--file', ATTACH, 'here', 'it', 'is'], how: ['reply', '--stdin', '--pin'], both: ['reply', '--stdin', '--pin', '--file', ATTACH], pin: true },
  { verb: 'post --pin', words: ['post', '--pin', 'decision', '--file', ATTACH, 'p1', 'here', 'it', 'is'], how: ['post', '--stdin', '--pin', 'decision', 'p1'], both: ['post', '--stdin', '--pin', 'decision', '--file', ATTACH, 'p1'], pin: 'decision' },
  { verb: 'post', words: ['post', '--file', ATTACH, 'p1', 'here', 'it', 'is'], how: ['post', '--stdin', 'p1'], both: ['post', '--stdin', '--file', ATTACH, 'p1'] },
];

const SHAPES = {
  'a < file': '"$@" < "$NOWORDS_FILE"',
  'a heredoc': `"$@" <<'END'\n${WORDS}\nEND`,
  'an open, empty pipe': 'sleep 1 | "$@"',
  '< /dev/null': '"$@" < /dev/null',
};
const SHELLS = ['/bin/sh', '/bin/zsh'].filter((s) => fs.existsSync(s));   // zsh writes a heredoc to a temporary file

for (const c of CASES) {
  test(`#11143 Mac: ${c.name}: a file with text on stdin and no --stdin says no words went, and names --stdin`, { skip: SKIP }, async () => {
    const b = await board(c.answer);
    try {
      // Every shape and shell for one case of each verb; a < file for the rest, which differ only in what the board answers.
      const shapes = c === caseOf('reply, one file') || c === caseOf('post, placed') ? Object.entries(SHAPES) : [['a < file', SHAPES['a < file']]];
      for (const shell of SHELLS) {
        for (const [shape, line] of shapes) {
          b.posted.length = 0;
          checkNoWords(c, await run(shell, ['-c', line, 'sh', MAC_CLI, ...c.args], b.port, 'ignore'), b.posted, `${c.name}, ${shape}, ${shell}`, 'out');
        }
      }
    } finally { await b.close(); }
  });

  test(`#11143 Windows CLI: ${c.name}: a file with text on stdin and no --stdin says no words went, and names --stdin`, async () => {
    const b = await board(c.answer);
    try {
      const node = (args, stdin, input) => run(process.execPath, [WIN_CLI, ...args], b.port, stdin, input);
      const stream = c.winErr ? 'err' : 'out';
      checkNoWords(c, await node(c.args, 'pipe', WORDS), b.posted, c.name + ', a pipe', stream);
      b.posted.length = 0;
      const fd = fs.openSync(WORDS_FILE, 'r');
      try { checkNoWords(c, await node(c.args, fd), b.posted, c.name + ', a < file', stream); } finally { fs.closeSync(fd); }   // also what a heredoc is there
      b.posted.length = 0;
      checkNoWords(c, await node(c.args, 'ignore'), b.posted, c.name + ', the null device', stream);
    } finally { await b.close(); }
  });
}

for (const k of CONTROLS) {
  test(`#11143 CONTROLS, ${k.verb}: words on the command line, the command the line names, and --stdin with --file get no such line`, async () => {
    const b = await board();
    try {
      const clis = SKIP ? [['Windows', [WIN_CLI]]] : [['Mac', []], ['Windows', [WIN_CLI]]];
      for (const [cli, pre] of clis) {
        const exe = cli === 'Mac' ? MAC_CLI : process.execPath;
        const fromFile = async (args) => { const fd = fs.openSync(WORDS_FILE, 'r'); try { return await run(exe, [...pre, ...args], b.port, fd); } finally { fs.closeSync(fd); } };
        b.posted.length = 0;
        checkWords(await run(exe, [...pre, ...k.words], b.port, 'ignore'), b.posted, cli + ' ' + k.verb + ', words on the command line', 'here it is', true);
        b.posted.length = 0;
        checkWords(await fromFile(k.how), b.posted, cli + ' ' + k.verb + ', the command the line names', WORDS, false);
        assert.equal(b.posted[0].body.pin, k.pin, cli + ' ' + k.verb + ': the command the line names did not ask for the pin as given');
        b.posted.length = 0;
        checkWords(await fromFile(k.both), b.posted, cli + ' ' + k.verb + ', --stdin with --file', WORDS, true);
      }
    } finally { await b.close(); }
  });
}

test('#11143 Windows CLI: from PowerShell, where piped text never arrives, the line gives the here-string and not --stdin', async () => {
  const cli = require('./tools/windows/kosmos-cli');
  for (const c of ['reply, one file', 'reply --pin, one file', 'post, placed', 'post --pin, placed', 'post, not everyone confirmed'].map(caseOf)) {
    const b = await board(c.answer);
    try {
      const file = path.join(ROOT, 'argv.json');
      fs.writeFileSync(file, JSON.stringify(c.args));
      const said = [];
      const url = 'http://127.0.0.1:' + b.port;
      const code = await cli.main([cli.ARGV_FILE_FLAG, file, '--kosmos-ps-pipeline'], {
        env: {}, url, hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null },
        out: (s) => said.push(s), err: (s) => said.push(s),
      });
      assert.equal(code, c.code || 0, c.name + ': ' + said.join('\n'));
      if (!c.how) {
        assert.ok(said.includes('No words went with it: a message piped in PowerShell does not reach kosmos.'), c.name + ': ' + said.join('\n'));
        assert.ok(!said.includes(SAID), c.name + ': it names a command to send again');
        continue;
      }
      const at = said.indexOf(SAID);
      assert.ok(at >= 0, c.name + ': it does not say that no words went: ' + said.join('\n'));
      assert.match(said[at + 1], /in PowerShell does not reach kosmos\. To send the words alone, run kosmos (reply|reply --pin|post p1|post --pin decision p1) with no --file\. Give the text as one single-quoted here-string/, c.name);
      assert.equal(said[at + 1].includes(' --pin '), c.how.includes(' --pin'), c.name + ': --pin in the command is not as it was given');
      assert.ok(!said.join('\n').includes(LAST), c.name + ': it sends a PowerShell caller to --stdin');
    } finally { await b.close(); }
  }
});
