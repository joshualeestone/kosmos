'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9950: the report hook's keep call, `POST /api/undo/keep?as=hook`, answers the agent about to write a project
 * file with the hook's PreToolUse JSON when ANOTHER agent wrote it in the last few minutes; every other caller gets the
 * JSON answer as before. Against the real server, and through the real `kosmos keep-copy ... --hook`. Sandboxed as
 * server.tokenwriter-8320.test.js is.
 *   node --test server.samefile-9950.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-samefile-9950-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');

const test = require('node:test');
const { skipOnWin32 } = require('./test-support/skip-on-win32');   // kosmos#8378
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { server.closeAllConnections(); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const store = require('./engine/store');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const mk = (name) => {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, name), { recursive: true });
  store.writeProfile(name, { displayName: name.toUpperCase() });
  return sendertoken.mint(name).token;
};
let seq = 0;
/* A project of its own, with `amy` and `bob` on it, and the folder's real path. */
function project() {
  const id = 'sf-' + (++seq);
  const folder = path.join(process.env.AGENT_WORKFORCE_PROJECTS, id);
  fs.mkdirSync(folder, { recursive: true });
  projects.writeAll([...projects.readAll(), { id, name: 'Out ' + seq, folder, agents: ['amy', 'bob'], tasks: [] }]);
  require('./engine/filewriters').resetForTests();
  return fs.realpathSync(folder);
}
const keep = async (tok, body, query = '?as=hook') => {
  const res = await fetch(base + '/api/undo/keep' + query, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok }, body: JSON.stringify(body) });
  return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
};
/* The keep call, then the edit landing a moment later, as the hook and the edit do. noteWrite runs after the answer. */
const writeAs = async (tok, file, text) => {
  const r = await keep(tok, { path: file, cwd: path.dirname(file), session: 's' });
  await new Promise((done) => setImmediate(done));
  fs.writeFileSync(file, text);
  return r;
};

let amy; let bob;
test.before(() => { amy = mk('amy'); bob = mk('bob'); require('./engine/undo').resetForTests(); });

test('kosmos#9950: the second agent writing a project file the first wrote moments ago gets the PreToolUse notice naming it', async () => {
  const folder = project();
  const file = path.join(folder, 'summary.md');
  const first = await writeAs(amy, file, 'amy\'s summary');
  assert.equal(first.status, 200);
  assert.equal(first.text, '', 'the first writer of a new file was told something');
  const second = await writeAs(bob, file, 'bob\'s summary');
  assert.equal(second.status, 200);
  const got = JSON.parse(second.text);
  assert.equal(got.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(got.hookSpecificOutput.additionalContext, /^Kosmos: another agent, amy, wrote "summary\.md" in this project less than a minute ago, and you are writing it now\./);
  assert.ok(!second.text.includes('\n'), 'the answer must be one line for the hook');
  // The record is bob's now: bob's next edit says nothing, and amy going back over it is told about bob.
  assert.equal((await writeAs(bob, file, 'bob again')).text, '', 'the writer\'s own next edit was told about itself');
  const back = JSON.parse((await keep(amy, { path: file, cwd: folder, session: 's' })).text);
  assert.match(back.hookSpecificOutput.additionalContext, /another agent, bob, wrote "summary\.md"/);
});

test('kosmos#9950: a call with no agent token (the session and folder lookup) is told too, and only another agent is named', async () => {
  // As server.tokenwriter-8320.test.js does: a transcript under the agent's own folder lets agentFor name it by session.
  const session = (name, id) => {
    const flat = fs.realpathSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, name)).replace(/[^A-Za-z0-9]/g, '-');
    fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', flat), { recursive: true });
    fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', flat, id + '.jsonl'), '{}\n');
  };
  session('amy', 'sess-amy-9950');
  session('bob', 'sess-bob-9950');
  require('./engine/undo').resetForTests();
  const folder = project();
  const file = path.join(folder, 'notes.md');
  const keepNoToken = async (sess) => {
    const res = await fetch(base + '/api/undo/keep?as=hook', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: file, cwd: folder, session: sess }) });
    const text = await res.text();
    await new Promise((done) => setImmediate(done));
    return text;
  };
  assert.equal(await keepNoToken('sess-amy-9950'), '');
  fs.writeFileSync(file, 'amy');
  const got = await keepNoToken('sess-bob-9950');
  assert.ok(got, 'the session lookup named no writer, or the notice did not fire');
  assert.match(JSON.parse(got).hookSpecificOutput.additionalContext, /^Kosmos: another agent, amy, wrote "notes\.md"/);
  // CONTROL: a session nobody owns names no writer, so nothing is said.
  fs.writeFileSync(file, 'bob');
  assert.equal(await keepNoToken('sess-nobody'), '');
});

test('kosmos#9950: an agent not on the project gets an empty answer, and an as=hook call still keeps the undo copy', async () => {
  const cyd = mk('cyd');   // has a token, is on no project
  require('./engine/undo').resetForTests();
  const folder = project();
  const file = path.join(folder, 'brief.md');
  await writeAs(amy, file, 'amy');
  // CONTROL first: any keep call moves the record to its caller (as on main), so the member asks before the outsider.
  assert.match((await keep(bob, { path: file, cwd: folder, session: 's' })).text, /another agent, amy/, 'CONTROL: a member is told');
  await new Promise((done) => setImmediate(done));
  assert.equal((await keep(cyd, { path: file, cwd: folder, session: 's' })).text, '', 'a non-member learned who wrote the file');
  // The copy is still kept for an as=hook call while the person's undo switch is on (undo.keep runs before the branch).
  const put = await fetch(base + '/api/undo-setting', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) });
  assert.equal(put.status, 200);
  const index = () => { try { return fs.readFileSync(path.join(store.ROOT, 'undo', 'index.jsonl'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
  // A copy is kept only for a session Kosmos ties to an agent: a transcript under amy's own folder, as the no-token test lays down.
  const flat = fs.realpathSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'amy')).replace(/[^A-Za-z0-9]/g, '-');
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', flat), { recursive: true });
  fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', flat, 'sess-amy-9950.jsonl'), '{}\n');
  require('./engine/undo').resetForTests();
  const before = index();
  const plain = JSON.parse((await keep(amy, { path: file, cwd: folder, session: 'sess-amy-9950' }, '')).text);
  assert.equal(plain.kept, true, 'CONTROL: the plain call kept no copy for this session: ' + JSON.stringify(plain));
  assert.equal(index(), before + 1);
  fs.writeFileSync(file, 'amy again');   // a different content, so the next copy is not the same one again
  await keep(amy, { path: file, cwd: folder, session: 'sess-amy-9950' });
  assert.equal(index(), before + 2, 'an as=hook call kept no copy');
  await fetch(base + '/api/undo-setting', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) });
});

test('kosmos#9950: without as=hook (the bridges, an older hook) the answer is the JSON it always was', async () => {
  const folder = project();
  const file = path.join(folder, 'plan.md');
  await writeAs(amy, file, 'a');
  const r = await keep(bob, { path: file, cwd: folder, session: 's' }, '');
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/json/);
  const body = JSON.parse(r.text);
  assert.ok('kept' in body, 'the keep answer lost its shape: ' + r.text);
  assert.ok(!('hookSpecificOutput' in body));
});

test('kosmos#9950: a file outside every project says nothing, even written by two agents in a row', async () => {
  const dir = fs.realpathSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'amy'));
  const file = path.join(dir, 'own.md');
  await writeAs(amy, file, 'a');
  assert.equal((await writeAs(bob, file, 'b')).text, '');
});

test('kosmos#9950: the real `kosmos keep-copy ... --hook` prints the notice for the second agent, and nothing for the first', { skip: skipOnWin32('it runs install/kosmos, the Mac and Linux CLI') }, async () => {
  const folder = project();
  const file = path.join(folder, 'deck notes.md');
  const { execFile } = require('node:child_process');
  const port = String(server.address().port);
  // kosmos#3628: a killed or unstarted CLI has no numeric exit code, and fails the test rather than reading as one.
  const cli = (tok) => new Promise((resolve, reject) => execFile('bash', [path.join(__dirname, 'install', 'kosmos'), 'keep-copy', file, folder, 's-cli', '--hook'],
    { env: { ...process.env, KOSMOS_PORT: port, KOSMOS_HOME: HOME, TMUX_PANE: '', KOSMOS_AGENT_TOKEN: tok }, timeout: 20000 },
    (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout });
    }));
  const a = await cli(amy);
  assert.deepEqual(a, { code: 0, stdout: '' }, 'the first writer must be told nothing');
  await new Promise((done) => setTimeout(done, 50));
  fs.writeFileSync(file, 'amy');
  const b = await cli(bob);
  assert.equal(b.code, 0, 'keep-copy always exits 0');
  assert.match(b.stdout, /^\{"hookSpecificOutput":\{"hookEventName":"PreToolUse","additionalContext":"Kosmos: another agent, amy, wrote \\"deck notes\.md\\" /);
  assert.ok(b.stdout.endsWith('}\n') && b.stdout.split('\n').length === 2, 'one line of JSON: ' + JSON.stringify(b.stdout));
  // CONTROL: without --hook the CLI prints nothing, as before.
  const quiet = await new Promise((resolve) => execFile('bash', [path.join(__dirname, 'install', 'kosmos'), 'keep-copy', file, folder, 's-cli'],
    { env: { ...process.env, KOSMOS_PORT: port, KOSMOS_HOME: HOME, TMUX_PANE: '', KOSMOS_AGENT_TOKEN: bob }, timeout: 20000 },
    (err, stdout) => resolve(stdout)));
  assert.equal(quiet, '');
});

test('kosmos#9976: the real Windows report hook (engine/kosmos-report-hook.js) prints the board\'s notice for the second agent only', async () => {
  const folder = project();
  const file = path.join(folder, 'plan.md');
  const { spawn } = require('node:child_process');
  const port = String(server.address().port);
  const hookRun = (tok) => new Promise((resolve, reject) => {
    const tmp = fs.mkdtempSync(path.join(SANDBOX, 'hook-'));
    const child = spawn(process.execPath, [path.join(__dirname, 'engine', 'kosmos-report-hook.js')], { stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 20000,   // as the Mac arm's execFile: a regressed backstop fails here as a killed hook, not a hung test
      env: { ...process.env, KOSMOS_PORT: port, KOSMOS_AGENT_TOKEN: tok, KOSMOS_AGENT_TOKEN_ONLY: '1', TEMP: tmp, TMP: tmp, TMPDIR: tmp } });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    // kosmos#3628: a killed hook has no numeric exit code, and fails the test rather than reading as one.
    child.on('close', (code, signal) => (typeof code === 'number' ? resolve({ code, out }) : reject(new Error('the hook was killed (' + signal + '): ' + err))));
    child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file, content: 'x' }, cwd: folder, session_id: 's-win' }));
  });
  const a = await hookRun(amy);
  assert.deepEqual(a, { code: 0, out: '' }, 'the first writer must be told nothing');
  // The board records the first writer just after answering it (noteWrite); a spawned hook takes far longer than this.
  await new Promise((done) => setTimeout(done, 50));
  fs.writeFileSync(file, 'amy');
  const b = await hookRun(bob);
  assert.equal(b.code, 0);
  const lines = b.out.split('\n');
  assert.equal(lines.length, 2, 'one line: ' + JSON.stringify(b.out));
  const got = JSON.parse(lines[0]);
  assert.equal(got.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(got.hookSpecificOutput.additionalContext, /^Kosmos: another agent, amy, wrote "plan\.md" in this project/);
});

/* kosmos#10629: the same answer for an agent ADDING a file beside one another agent wrote moments ago, through the route
   the hook calls; editing a file that is there says nothing. */
test('kosmos#10629: the second agent adding a new file beside the first one\'s gets the notice naming it; an edit does not', async () => {
  const folder = project();
  assert.equal((await writeAs(amy, path.join(folder, 'summary.md'), 'amy\'s summary')).text, '');
  const second = await writeAs(bob, path.join(folder, 'summary-v2.md'), 'bob\'s summary');
  assert.equal(second.status, 200);
  const got = JSON.parse(second.text);
  assert.equal(got.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(got.hookSpecificOutput.additionalContext, /^Kosmos: another agent, amy, wrote "summary\.md" in this project's folder less than a minute ago, and you are adding "summary-v2\.md" beside it\./);
  assert.ok(!second.text.includes('\n'), 'one line for the hook');
  const other = project();
  fs.writeFileSync(path.join(other, 'notes.md'), 'there already');
  assert.equal((await writeAs(amy, path.join(other, 'summary.md'), 'amy')).text, '');
  assert.equal((await writeAs(bob, path.join(other, 'notes.md'), 'bob edits')).text, '', 'CONTROL: an edit of a file that is there was told');
});
