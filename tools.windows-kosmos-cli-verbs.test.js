'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * win32-cli-verbs: the verbs the Windows agent's `kosmos` gained, end to end.
 *
 * `task message` and `room reopen` run through the real CLI against the REAL
 * server.js on a local port, in a sandboxed data root, with a stub fleet (no tmux,
 * no live agent). The one boundary replaced is chat.deliver, the call that types a
 * line into an agent's session: it records instead, so the test can read the line
 * each assignee would have received. The `feedback` verbs run the shipped CLI file
 * as a child process on its own sandboxed root, piped stdin included.
 *
 *   node --test tools.windows-kosmos-cli-verbs.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-win-cli-verbs-'));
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
const store = require('./engine/store');
const chat = require('./engine/chat');
const fleet = require('./test-support/fleet');
const cli = require('./tools/windows/kosmos-cli');
const win32job = require('./engine/win32job');

const CLI_FILE = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');

let base;
let projectId;
let taskNumber;
const tokens = {};
const typedInto = [];
let requestsSeen = 0;

test.before(async () => {
  /* On Windows the board asks Task Scheduler whether each agent has a task
     (engine/win32job presence). This fleet is a stub, and the live fleet shares this
     account, so the question never leaves the process: every agent reads as having
     no task (review round 1: the suite's schtasks guard caught `Kosmos\agent-mona`). */
  win32job.setRunner(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.', code: 1 }));
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  server.on('request', () => { requestsSeen += 1; });
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('leo', { state: 'idle' }), fleet.agent('max power', { state: 'idle' })]).agents;
  const alpha = projects.create({ name: 'Alpha' });
  projects.addAgent(alpha.id, 'mona', roster);
  projects.addAgent(alpha.id, 'leo', roster);
  projects.addAgent(alpha.id, 'max power', roster);   // kosmos#9515: a name that is not one shell word
  projectId = alpha.id;
  taskNumber = tasks.create(alpha.id, { sentence: 'Ship the Windows verbs', who: 'mona' }, roster).number;
  for (const name of ['mona', 'leo', 'max power']) tokens[name] = sendertoken.mint(name).token;
  /* The typing boundary: record what each assignee would have been sent. */
  chat.deliverAsync = async (sessionName, line) => { typedInto.push({ sessionName, line }); return { state: 'placed' }; };
});
test.after(() => {
  win32job.setRunner(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

/* The real CLI against the real board. The hook stub supplies only the url and the
   agent token from this test's env, so nothing reads a real board-token file. */
async function kosmos(argv, agentToken) {
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: agentToken ? { KOSMOS_AGENT_TOKEN: agentToken } : {},
    url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: (env) => env.KOSMOS_AGENT_TOKEN || null },
    out: (s) => out.push(s),
    err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const messagesOnTask = () => JSON.stringify(taskchat.read(projectId, taskNumber));

// ── task message ─────────────────────────────────────────────────────────────

test('task message from a Windows agent (token, no pane) is recorded, reaches the assignee NAMED as that agent, and exits 0', async () => {
  typedInto.length = 0;
  const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'the', 'verbs', 'are', 'in'], tokens.leo);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith('Message recorded on task ' + taskNumber + ' of ' + projectId + '. '), r.out);
  assert.match(r.out, /mona/, '#4540: the board\'s sentence did not name the assignee it reached: ' + r.out);
  assert.doesNotMatch(r.out, /were notified/, '#4540: the old blanket claim came back');
  assert.match(messagesOnTask(), /the verbs are in/, 'the words were not recorded on the task');
  assert.deepEqual(typedInto.map((d) => d.sessionName), ['mona']);
  assert.match(typedInto[0].line, /leo said: "the verbs are in"/, 'the assignee cannot see which colleague spoke: ' + typedInto[0].line);
  // kosmos#9515: leo is not assigned, so the reply the line gives names leo; the task would not tell leo otherwise.
  assert.ok(typedInto[0].line.endsWith('kosmos task message ' + projectId + ' ' + taskNumber + ' --to leo "..."'), typedInto[0].line);
});

/* kosmos#9515 review 1: only a name --to would take as one agent on the project. */
test('kosmos#9515: no name in the reply when --to would not take it: two members share it by key, or it is not one word; a refused --to says how to say it anyway', async () => {
  const at = projects.readAll().find((p) => p.id === projectId).agents.slice();
  const last = () => { const l = typedInto[0].line; return l.slice(l.lastIndexOf('reply in the task: ')); };
  const sayAs = async (who) => { typedInto.length = 0; const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'a word'], tokens[who]); assert.equal(r.code, 0, r.err); return last(); };
  try {
    assert.match(await sayAs('leo'), / --to leo "/, 'CONTROL: one member by that key is named');
    const spaced = await sayAs('max power');
    assert.match(typedInto[0].line, /max power said: "a word"/, 'premise: the sender was not named');
    assert.doesNotMatch(spaced, /--to/, 'a name of two words was given');
    projects.mutate(projectId, (p) => ({ ...p, agents: [...at, 'l.eo'] }));   // the same store key as leo
    assert.doesNotMatch(await sayAs('leo'), /--to/, 'a name two members share by key was given');
  } finally { projects.mutate(projectId, (p) => ({ ...p, agents: at })) }
  // A name --to cannot take is refused with the way to say it anyway, and nothing is recorded.
  const before = messagesOnTask();
  const gone = await kosmos(['task', 'message', projectId, String(taskNumber), '--to', 'left', 'hello'], tokens.mona);
  assert.equal(gone.code, 1);
  assert.match(gone.err, /left is not on this project .* Without --to it is recorded, and the agents assigned to the task are told/);
  assert.equal(messagesOnTask(), before);
});

/* kosmos#9515 (feedback: a reply to a reviewer was recorded and reached nobody until a second message named it). */
test('kosmos#9515: the reply a line gives reaches its author; it names nobody the task tells anyway, nor the person', async () => {
  const give = (line) => line.slice(line.lastIndexOf('reply in the task: ') + 'reply in the task: '.length);
  typedInto.length = 0;
  assert.equal((await kosmos(['task', 'message', projectId, String(taskNumber), 'please check the edge'], tokens.leo)).code, 0);
  // Run as given: the reviewer (leo, not assigned) is reached by the first reply.
  const argv = give(typedInto[0].line).split(' ').slice(1).map((w) => (w === '"..."' ? 'checked, it holds' : w));
  typedInto.length = 0;
  assert.equal((await kosmos(argv, tokens.mona)).code, 0);
  assert.deepEqual(typedInto.map((d) => d.sessionName), ['leo'], 'the reviewer was not told');
  // mona is assigned, so the task tells mona anyway: no --to, as before.
  assert.ok(typedInto[0].line.endsWith('kosmos task message ' + projectId + ' ' + taskNumber + ' "..."'), typedInto[0].line);
  // CONTROL: without it (the line as it was) the same reply reaches nobody.
  typedInto.length = 0;
  assert.equal((await kosmos(['task', 'message', projectId, String(taskNumber), 'checked, it holds'], tokens.mona)).code, 0);
  assert.deepEqual(typedInto, [], 'CONTROL: the reply reached someone with no name in it');
  // The person, and a sender nobody could name, are never named.
  typedInto.length = 0;
  const screen = await fetch(base + '/api/project/' + encodeURIComponent(projectId) + '/task/' + taskNumber + '/message', {
    method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: base }, body: JSON.stringify({ text: 'how is it going?' }) });
  assert.equal(screen.status, 200);
  assert.equal((await kosmos(['task', 'message', projectId, String(taskNumber), 'no token'])).code, 0);
  assert.equal(typedInto.length, 2);
  for (const d of typedInto) assert.ok(d.line.endsWith('kosmos task message ' + projectId + ' ' + taskNumber + ' "..."'), d.line);
});

test('review round 1: a valid agent token plus Sec-Fetch-Site is still that AGENT ("leo said"), never "The person said"', async () => {
  typedInto.length = 0;
  const r = await fetch(base + '/api/project/' + encodeURIComponent(projectId) + '/task/' + taskNumber + '/message', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tokens.leo, 'sec-fetch-site': 'same-origin', origin: base },
    body: JSON.stringify({ text: 'dressed as the screen' }),
  });
  assert.equal(r.status, 200);
  assert.equal(typedInto.length, 1);
  assert.match(typedInto[0].line, /leo said: "dressed as the screen"/, 'an agent token with a browser header took the screen posture: ' + typedInto[0].line);
});

test('review round 2: a token in the BODY counts too: with Sec-Fetch-Site it is still that agent ("leo said")', async () => {
  typedInto.length = 0;
  const r = await fetch(base + '/api/project/' + encodeURIComponent(projectId) + '/task/' + taskNumber + '/message', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: base },
    body: JSON.stringify({ text: 'body token', token: tokens.leo }),
  });
  assert.equal(r.status, 200);
  assert.equal(typedInto.length, 1);
  assert.match(typedInto[0].line, /leo said: "body token"/, 'a body token with a browser header took the screen posture: ' + typedInto[0].line);
});

test('task message from the assignee itself is not typed back to it', async () => {
  typedInto.length = 0;
  const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'done on my side'], tokens.mona);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(typedInto, [], 'the sender was notified about its own message');
});

test('a presented token that does not resolve is REFUSED before anything is recorded or typed', async () => {
  typedInto.length = 0;
  const before = messagesOnTask();
  const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'forged'], 'ef'.repeat(32));
  assert.equal(r.code, 1);
  assert.match(r.err, /^Kosmos refused that message: /);
  assert.equal(messagesOnTask(), before, 'a refused message was recorded');
  assert.deepEqual(typedInto, []);
});

test('with no token the route is the pane path it always was: recorded, sent as "An agent"', async () => {
  typedInto.length = 0;
  const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'paneless and tokenless']);
  assert.equal(r.code, 0, r.err);
  assert.match(typedInto[0].line, /An agent said: "paneless and tokenless"/);
});

test('task message to a task that does not exist says the board\'s words and exits 1', async () => {
  const r = await kosmos(['task', 'message', projectId, '999', 'hello'], tokens.leo);
  assert.equal(r.code, 1);
  assert.match(r.err, /^Kosmos refused that message: .*no task by that number/);
});

test('review round 1: with a roster nobody can read, a presented token is told THAT, not refused as a bad token, and nothing is recorded', async () => {
  const before = messagesOnTask();
  fleet.refuses();
  try {
    const r = await kosmos(['task', 'message', projectId, String(taskNumber), 'unseen roster'], tokens.leo);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Kosmos refused that message: we could not check which agents are running, so that message was not recorded.');
    assert.equal(messagesOnTask(), before);
  } finally {
    fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('leo', { state: 'idle' })]);
  }
});

// ── room reopen ─────────────────────────────────────────────────────────────

test('room reopen writes the reopen marker the loop-guard honours, and exits 0 with the Mac\'s sentence', async () => {
  const r = await kosmos(['room', 'reopen', projectId]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'Reopened ' + projectId + '. The loop-guard hold is cleared; the next post to that room will land.');
  const log = fs.readFileSync(path.join(store.ROOT, 'messages.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(log.some((row) => row.kind === 'reopen' && row.project === projectId), 'no reopen marker was written');
});

test('room reopen of a project that does not exist exits 1 and says so', async () => {
  const r = await kosmos(['room', 'reopen', 'no-such-project']);
  assert.equal(r.code, 1);
  assert.equal(r.err, 'There is no project called "no-such-project", so there is no room to reopen.');
});

// ── --help against a board that is listening ────────────────────────────────

test('#1674: `kosmos reply --help` (and every verb\'s --help) reaches a LISTENING board with zero requests', async () => {
  const before = requestsSeen;
  for (const argv of [['reply', '--help'], ['reply', 'hello', '--help'], ['msg', 'mona', '-h'], ['post', projectId, 'hi', '--help'], ['report', 'blocked', '--help'], ['whoami', '--help'], ['task', 'message', projectId, '1', 'x', '--help'], ['room', 'reopen', projectId, '-h']]) {
    const r = await kosmos(argv, tokens.leo);
    assert.equal(r.code, 0, argv.join(' '));
    assert.equal(r.out, cli.helpFor(argv[0]));   // #6726: the other verbs' real text; reply's is pinned in tools.windows-kosmos-cli-reply-file-6726 (helpFor here is routing)
  }
  assert.equal(requestsSeen, before, '--help sent something to the board');
  const control = await kosmos(['whoami'], tokens.leo);
  assert.ok(requestsSeen > before, 'the request counter never counts, so the zero above proves nothing: ' + control.err);
});

// ── feedback: the shipped file, as a process, on its own data root ──────────

function feedbackCli(args, input) {
  const root = feedbackCli.root || (feedbackCli.root = fs.mkdtempSync(path.join(SANDBOX, 'feedback-')));
  // #5294 review 1: write now SENDS, so these writes go to a DEAD loopback, never installkosmos.com, even run
  // without `node --test`.
  const env = Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: root, AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback' });
  delete env.KOSMOS_WORLD;
  const r = cp.spawnSync(process.execPath, [CLI_FILE, ...args], { env, input: input === undefined ? '' : input, encoding: 'utf8', timeout: 60000 });
  return { code: r.status, out: String(r.stdout).replace(/\r?\n$/, ''), err: String(r.stderr).replace(/\r?\n$/, ''), root };
}

test('kosmos#8462: feedback list with no report at all says so on stdout, exit 0, nothing on stderr', () => {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'feedback-empty-'));
  const env = Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: root, AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback' });
  delete env.KOSMOS_WORLD;
  const r = cp.spawnSync(process.execPath, [CLI_FILE, 'feedback', 'list'], { env, input: '', encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(String(r.stdout).trim(), require('./engine/feedback').noReportsWords());
  assert.equal(String(r.stderr), '', 'PowerShell would show this as a red error record');
});

test('kosmos#8698: feedback list --mine prints only the asking agent\'s own days, on stdout; anything else is refused', () => {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'feedback-mine-'));
  const env = Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: root, AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback' });
  delete env.KOSMOS_WORLD;
  const cli = (args) => cp.spawnSync(process.execPath, [CLI_FILE, ...args], { env, input: '', encoding: 'utf8', timeout: 60000 });
  const plant = cp.spawnSync(process.execPath, ['-e', 'require(process.argv[1]).write("someone else saw a bug", { from: "other-agent-8698", date: "2001-01-02" })', path.join(__dirname, 'engine', 'feedback')], { env, encoding: 'utf8' });
  assert.equal(plant.status, 0, plant.stderr);
  const none = cli(['feedback', 'list', '--mine']);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(String(none.stderr), '');
  assert.equal(String(none.stdout).trim(), require('./engine/feedback').noneOfYoursWords());
  assert.equal(cli(['feedback', 'write', 'my note']).status, 0, 'the write saved (its send to the dead loopback fails, which is not a failed save)');
  assert.match(String(cli(['feedback', 'list']).stdout), /^2001-01-02\r?$/m, 'CONTROL: the plain list shows the other agent\'s day');
  const mine = String(cli(['feedback', 'list', '--mine']).stdout).trim().split(/\r?\n/);
  assert.equal(mine.length, 1, JSON.stringify(mine));
  assert.match(mine[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(mine[0], '2001-01-02');
  const bad = cli(['feedback', 'list', '--all']);
  assert.equal(bad.status, 2);
  assert.match(String(bad.stderr), /Usage: kosmos feedback list \[--mine\]/);
  assert.equal(String(bad.stdout), '');
  fs.mkdirSync(path.join(root, fs.readdirSync(root)[0], 'feedback', '2001-01-03.md'));   // read() throws on a directory
  const broken = cli(['feedback', 'list', '--mine']);
  assert.equal(broken.status, 1, String(broken.stderr));
  assert.equal(String(broken.stderr).trim(), require('./engine/feedback').unreadableWords());
});

test('#5294 feedback write SENDS the report now to the collector (a loopback stub) and says so', async () => {
  const http = require('node:http');
  const posts = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { posts.push(b); res.writeHead(200); res.end('{"ok":true}'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const root = fs.mkdtempSync(path.join(SANDBOX, 'feedback-send-'));
    const env = Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: root, AGENT_WORKFORCE_WORKERS: path.join(root, 'workers'),
      AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:' + srv.address().port + '/api/feedback' });
    delete env.KOSMOS_WORLD;
    const r = await new Promise((resolve, reject) => cp.execFile(process.execPath, [CLI_FILE, 'feedback', 'write', 'The', 'verbs', 'were', 'missing.'],
      { env, timeout: 60000 }, (err, stdout, stderr) => {
        // #3628: a kill or a timeout gives no exit code; that fails the test, never reads as a number.
        if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
        resolve({ code: err ? err.code : 0, out: String(stdout).trim(), err: String(stderr) });
      }));
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, require('./engine/feedbacksend').writeMessage('sent'));
    assert.equal(posts.length, 1, 'the collector did not receive exactly one POST');
    assert.match(JSON.parse(posts[0]).body, /verbs were missing/);
  } finally { await new Promise((r) => srv.close(r)); }
});

test('feedback write saves today\'s report in THIS Kosmos\'s store; show reads it back; list names the day', () => {
  const w = feedbackCli(['feedback', 'write', 'The', 'task', 'verbs', 'were', 'missing.']);
  assert.equal(w.code, 0, w.err);
  /* kosmos#5294: the harness aims writes at a dead loopback, so the send fails and the CLI says it was not sent. */
  assert.equal(w.out, require('./engine/feedbacksend').writeMessage('failed'));
  /* The store root is AGENT_WORKFORCE_DATA plus the app's own folder (store.js
     dataRootFor), so the report is looked for one level down, and only there. */
  const appDirs = fs.readdirSync(w.root);
  assert.equal(appDirs.length, 1, 'expected one app folder under the sandboxed data root: ' + appDirs.join(', '));
  const days = fs.readdirSync(path.join(w.root, appDirs[0], 'feedback'));
  assert.equal(days.length, 1, 'the report did not land in the sandboxed store');
  const day = days[0].replace(/\.md$/, '');
  const show = feedbackCli(['feedback', 'show']);
  assert.equal(show.code, 0, show.err);
  assert.match(show.out, /^(Your|Every) product-feedback report[^\n]*:\n\n(## From [^\n]*\n\n)?The task verbs were missing\.$/);   // kosmos#9495: whose it is comes first
  const listed = feedbackCli(['feedback', 'list']);   // kosmos#8462: the dates, a blank line, then the note, all on stdout
  const parts = listed.out.split('\n\n');
  assert.equal(parts[0], day, 'the dates before the blank line');
  assert.equal(parts.length, 2, 'no blank line and note after the dates: ' + JSON.stringify(listed.out));
  assert.match(parts[1], /^These are the days with a report on this computer, from every agent here\./);
  assert.equal(listed.err, '');
  const none = feedbackCli(['feedback', 'show', '1999-01-01']);   // kosmos#8260: no report yet is an answer
  assert.equal(none.code, 0, none.err);
  assert.equal(none.out, 'No product-feedback report for 1999-01-01 yet.', 'kosmos#8462: the answer is on stdout');
  assert.equal(none.err, '', 'kosmos#8462: nothing on stderr, which PowerShell shows as a red error record');
  fs.mkdirSync(path.join(feedbackCli.root, 'Kosmos', 'feedback', '1999-01-02.md'), { recursive: true });
  const unreadable = feedbackCli(['feedback', 'show', '1999-01-02']);   // kosmos#8260: a report that cannot be read is not "none yet"
  assert.notEqual(unreadable.code, 0, unreadable.err);
  assert.doesNotMatch(unreadable.err, /No product-feedback report/);
  assert.equal(feedbackCli(['feedback', 'show', 'yesterday']).code, 2);
});

test('feedback write with no text reads piped stdin, non-ASCII intact; with neither it writes nothing and exits 2', () => {
  const piped = feedbackCli(['feedback', 'write'], 'Piped in é ✓\nsecond line\n');
  assert.equal(piped.code, 0, piped.err);
  assert.match(feedbackCli(['feedback', 'show']).out, /\n\nPiped in é ✓\nsecond line$/);
  const empty = feedbackCli(['feedback', 'write'], '  \n');
  assert.equal(empty.code, 2);
  assert.match(empty.err, /^Nothing to write/);
});

test('feedback triage --dir prints the engine digest; a bad flag or --since exits 2; an unknown feedback subcommand exits 2', () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'reports-'));
  fs.writeFileSync(path.join(dir, '2026-09-01.md'), '---\ndate: 2026-09-01\n---\n- The export button label overlaps the icon.\n');
  const r = feedbackCli(['feedback', 'triage', '--dir', dir]);
  assert.equal(r.code, 0, r.err);
  const tri = require('./engine/feedback-triage');
  const fb = require('./engine/feedback');
  assert.equal(r.out, tri.digestFor(fb.reportsForTriage({ dir }).reports, ''), 'the Windows digest is not the engine\'s digest');
  assert.equal(feedbackCli(['feedback', 'triage', '--bogus']).code, 2);
  assert.equal(feedbackCli(['feedback', 'triage', '--dir', dir, '--since', 'not-a-date']).code, 2);
  const unknown = feedbackCli(['feedback', 'publish']);
  assert.equal(unknown.code, 2);
  assert.equal(unknown.err, 'Unknown: kosmos feedback publish. Try: write | note | withdraw | show | list | day | pull | triage');
});
