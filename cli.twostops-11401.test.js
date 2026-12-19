'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11401: install/kosmos puts the board's reason into a sentence and adds a full stop, so a reason that
 * already ended in one printed "..". One helper, clause(), takes it off first, as tools/windows/kosmos-cli.js does.
 *   - the refusals of a spread of commands, typed against a stub board;
 *   - the same and a few more from the Windows command, through its injected fetch;
 *   - the helper gives what the Windows clause() gives;
 *   - a sweep of the Windows command for a reason joined to a stop without clause();
 *   - a sweep of install/kosmos as text: a reason read in shell or in inline node is trimmed before a stop is added.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile, execFileSync } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-twostops-11401-'));   // #4796: never the live board's token
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const CLI = path.join(__dirname, 'install', 'kosmos');
const SRC = fs.readFileSync(CLI, 'utf8');
const SKIP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos, a bash script, which Windows cannot do');   // kosmos#8378

const run = (args, env) => new Promise((resolve, reject) => {
  execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
    if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (err.signal || err.code) + ' ' + stderr)); return; }
    resolve({ code: err ? err.code : 0, text: stdout + stderr });
  });
});
async function withBoard(answer, fn) {   // the health page for healthy(), `answer` for everything under /api/ but it
  const server = http.createServer((req, res) => {
    req.resume();
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/health')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce'); return; }
    res.writeHead(answer.code, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer.body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { return await fn({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: 'a'.repeat(64) }); }
  finally { await new Promise((r) => server.close(r)); }
}

const delivery = (because) => ({ code: 200, body: { delivery: { state: 'could_not', because } } });
const error = (because) => ({ code: 400, body: { error: because } });
const REFUSALS = [
  [['msg', 'hive', 'hello'], delivery, 'Not delivered: '],
  [['task', 'reopen', 'p', '3'], error, 'Kosmos could not reopen that task: '],
  [['agent', 'list'], error, 'Kosmos could not list the agents: '],
  [['room', 'pin', 'p', 'm3'], error, 'Kosmos did not pin that post: '],
  [['community', 'home'], error, 'Nothing was read: '],
  [['remind', 'list'], error, 'Kosmos could not list your reminders: '],
  [['records', 'p'], error, 'Kosmos could not read its records: '],
  [['agent', 'teams'], error, 'Could not list the teams: '],
];
test('a refusal ends in one full stop, whether or not its reason had one', { skip: SKIP }, async () => {
  for (const [args, shape, lead] of REFUSALS) {
    for (const end of ['.', '', '. ', '..']) {
      const out = await withBoard(shape('hive is paused. Set it to Active' + end), (env) => run(args, env));
      assert.ok(out.text.includes(lead + 'hive is paused. Set it to Active.\n'), args.join(' ') + ' with ' + JSON.stringify(end) + ' said: ' + out.text);
      assert.notEqual(out.code, 0, args.join(' ') + ' was refused, so it must not exit 0');
    }
  }
});

const CLOSE = ['task', 'close', 'p', '3', '--with-built'];
const stopped = (why) => ({ code: 200, body: { task: { n: 3, status: 'closed', closedWith: [], builtLeft: [4], builtLeftWhy: why } } });
const because = (more) => (why) => ({ code: 200, body: { ...more, because: why } });
const WINDOWS = [
  ...REFUSALS,
  [['msg', 'team', 'hello'], (why) => ({ code: 200, body: { group: { refused: why } } }), 'Nothing was sent: '],
  [['remind', 'cancel', 'r1'], because({ ok: true, cancelled: false }), 'Nothing cancelled: '],
  [['connections', 'found', 'github', 'read', 'works'], because({ recorded: false }), 'Not recorded: '],
  [['notice', '--from', 'job', '--stdin', 'p'], error, 'The notice was not written: '],
  [CLOSE, stopped, 'Kosmos stopped closing them: '],
  [['post', 'p', 'words'], (why) => ({ code: 200, body: { delivery: { state: 'placed', outcomes: { hive: 'quiet' }, because: why } } }), 'Note: '],
];
test('a reason that is nothing but a full stop is still a refusal', { skip: SKIP }, async () => {
  const out = await withBoard(stopped('.'), (env) => run(CLOSE, env));
  assert.match(out.text, /Kosmos stopped closing them: it did not say why\.\n/);
  assert.equal(out.code, 1);
});

test('the Windows command ends them in one full stop too', async () => {
  const win = require('./tools/windows/kosmos-cli.js');
  const url = 'http://127.0.0.1:16180';
  for (const [args, shape, lead] of WINDOWS) {
    for (const end of ['.', '', '. ', '..']) {
      const said = [];
      const answer = shape('hive is paused. Set it to Active' + end);
      await win.main(args, {
        env: { AGENT_WORKFORCE_DATA: DATA }, url, out: (l) => said.push(l), err: (l) => said.push(l),
        readStdin: async () => ({ text: 'words', ended: true }),
        hook: { agentToken: () => (args[0] === 'notice' ? '' : 'a'.repeat(64)),   // a notice is for a job, not an agent
              readBoardToken: () => 'board-tok', resolveUrl: () => url },
        fetch: async () => ({ status: answer.code, text: async () => JSON.stringify(answer.body) }),
      });
      const text = said.join('\n') + '\n';
      assert.match(text, new RegExp(lead + 'hive is paused\\. Set it to Active\\.(?![.])'), args.join(' ') + ' with ' + JSON.stringify(end) + ' said: ' + text);
    }
  }
});

test('the Windows command trims a reason it reads straight from an answer (refusedBy trims the rest)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.match(src, /refusedBy: \(r\) => .*\? clause\(r\.json\.error\) : null,/);
  const JOIN = /\.(?:because|refused|error|builtLeftWhy)\b(?:\.\w+\([^;]*?\))*(?: \|\| '[^']*')?(?: : '[^']*')?\)? \+ '\./;
  const raw = (text) => text.split('\n').filter((l) => JOIN.test(l) && !/clause\([^;]*\.(?:because|refused|error|builtLeftWhy)/.test(l));
  assert.deepEqual(raw(src), []);
  const before = src.replace("(clause(p.because) || 'we could not tell why')", 'p.because').replace('clause(g.refused)', 'g.refused').replace("(clause(r.json.task.builtLeftWhy) || 'it did not say why')", "r.json.task.builtLeftWhy.replace(/\\.$/, '')");
  assert.equal(raw(before).length, 3, 'CONTROL: each untrimmed join is seen');
});

test('clause() gives what the Windows clause() gives', { skip: SKIP }, () => {
  const bash = /\nclause\(\) \{[\s\S]*?\n\}\n/.exec(SRC);
  assert.ok(bash, 'install/kosmos has no clause()');
  const win = /\nfunction clause\(s\) \{.*\}\n/.exec(fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8'));
  assert.ok(win, 'tools/windows/kosmos-cli.js has no clause()');
  const windows = new Function(win[0] + 'return clause;')();
  for (const s of ['', '.', 'one', 'one.', 'one. Two.', 'one.. ', 'one?', 'one!', '(one.)', 'a  b .\n', '-n.', '%s\\n.', '$(x)*.']) {
    const got = execFileSync('/bin/bash', ['-euo', 'pipefail', '-c', bash[0] + 'v="$1"; clause v; printf "%s" "$v"', 'x', s], { encoding: 'utf8' });
    assert.equal(got, windows(s), JSON.stringify(s));
  }
});

/* A reason: a variable read from a board field that carries one, or named as one. From each read of it, clause must
   come before the first line that joins it to a full stop. A second read starts over, so a read in one arm of a case
   can hide a missing clause for a later arm: give each thing read its own variable. */
const NAMED = /(?:because|why)$/;
const FIELD = /([A-Za-z_]\w*)=\$\(.*(?:"(?:error|because|refused|builtLeftWhy)":|\bj\.(?:error|because)\b)/;
const INLINE = /\bj\.(?:error|because)\b(?! ===)[^;{]*?\+ ?"\./g;   // in node: a reason, then + "." or + ". And more"
function untrimmed(src) {
  const lines = src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l));
  const reasons = new Set(lines.map((l) => FIELD.exec(l)).filter(Boolean).map((m) => m[1]));
  const bad = []; let reads = 0; let trimmed = 0;
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/(?:^|[\s;])([A-Za-z_]\w*)="?\$\(/g)) {
      const v = m[1];
      if (!NAMED.test(v) && !reasons.has(v)) continue;
      reads += 1;
      const step = new RegExp('(\\bclause ' + v + '\\b)|(\\$\\{?' + v + '(?::[-+][^}]*)?\\}?\\.(?=["\\s$]))|((?:^|[\\s;])' + v + '="?\\$\\()|(^\\}$)', 'm');
      const rest = [l.slice(m.index + m[0].length), ...lines.slice(i + 1)].join('\n');
      const next = step.exec(rest);
      if (next && next[1]) trimmed += 1;
      if (next && next[2]) bad.push((i + 1) + ' ' + v + ': ' + l.trim().slice(0, 120));
    }
  });
  let inline = 0;
  lines.forEach((l, i) => {
    for (const m of l.matchAll(INLINE)) { inline += 1; if (!m[0].includes('.replace(/[.\\s]+$/, "")')) bad.push((i + 1) + ' node: ' + m[0].slice(0, 120)); }
  });
  return { bad, reads, trimmed, inline };
}
test('every reason that a line joins to a full stop is trimmed where it is read', () => {
  const r = untrimmed(SRC);
  assert.ok(r.reads > 50 && r.trimmed > 50 && r.inline > 8, 'the sweep read too little to mean anything: ' + JSON.stringify(r));
  assert.deepEqual(r.bad, [], 'run clause on each of these, or a reason that ends in a full stop prints two');
});
test('CONTROL: the sweep sees a read whose clause is gone, and a new join under any name', () => {
  for (const gone of ['; clause _ckerr', 'clause _bwhy; ', '\n  clause out', '.replace(/[.\\s]+$/, "")']) {
    const one = SRC.replace(gone, '');
    assert.notEqual(one, SRC, gone);
    assert.equal(untrimmed(one).bad.length, 1, gone);
  }
  const fresh = SRC + '\n_said=$(printf \'%s\' "$body" | sed -n \'s/.*"error":"\\([^"]*\\)".*/\\1/p\')\nsay "No: ${_said:-it did not say why}."\n';
  assert.deepEqual(untrimmed(fresh).bad.map((b) => b.split(' ')[1]), ['_said:']);
  assert.deepEqual(untrimmed(SRC + '\nconsole.log("No: " + j.error + ". Try again."); process.exit(1);\n').bad.map((b) => b.split(' ')[1]), ['node:']);
});
