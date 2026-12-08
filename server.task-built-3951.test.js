'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #3951: POST /api/project/:id/task/:n/built, and `kosmos task built` on Mac (install/kosmos) and Windows
 * (tools/windows/kosmos-cli.js). The engine rules (clearing on close and on a new part, the state order) are proven
 * in engine/tasks.built-3951.test.js; this proves the surfaces: who is named as the builder, the note, --clear, the
 * refusals, and that the Tasks view reads the state.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.task-built-3951.test.js
 */
const SKIP_MAC_CLI = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-built-srv-'));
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
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: fake tmux's reads, served in process on Windows
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const win32job = require('./engine/win32job');
const cli = require('./tools/windows/kosmos-cli');

let base;
let projectId;
test.before(async () => {
  win32job.setRunner(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.', code: 1 }));
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  /* `fixture`: the test fake-tmux answers every pane's session_name as fixture-discord, which ties to it. */
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('zed', { state: 'idle' }), fleet.agent('fixture', { state: 'idle' })]).agents;
  const p = projects.create({ name: 'Alpha' });
  projects.addAgent(p.id, 'mona', roster);
  projects.addAgent(p.id, 'fixture', roster);
  projectId = p.id;
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const newTask = (sentence) => tasks.create(projectId, { sentence, who: 'mona' }).number;
const stored = (n) => tasks.byNumber(projects.readAll().find((x) => x.id === projectId), n);
/* A process post (no sec-fetch-site, no allowed Origin) is an agent's CLI; a screen post carries sec-fetch-site. */
const post = async (p, body, headers = {}) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const screen = { 'sec-fetch-site': 'same-origin' };

test('an agent token names the agent as the builder; the note is kept and the history says built', async () => {
  const n = newTask('Ship the invite page');
  const minted = sendertoken.mint('mona');
  assert.equal(minted.ok, true, minted.because);
  const r = await post(`/api/project/${projectId}/task/${n}/built`, { note: 'waiting on the release' }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const t = stored(n);
  assert.equal(t.builtBy, 'mona');
  assert.equal(t.builtNote, 'waiting on the release');
  assert.ok(taskchat.read(projectId, n).some((e) => e.kind === 'built' && e.by === 'mona'));
});

test('from the screen the builder is the person; clear takes the mark off', async () => {
  const n = newTask('Write the launch post');
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, {}, screen)).status, 200);
  assert.equal(stored(n).builtByPerson, true);
  const c = await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, screen);
  assert.equal(c.status, 200);
  assert.equal('builtAt' in stored(n), false);
});

test('a token that does not resolve is refused (403) and marks nothing', async () => {
  const n = newTask('Refused mark');
  const r = await post(`/api/project/${projectId}/task/${n}/built`, {}, { 'x-kosmos-agent-token': 'f'.repeat(64) });
  assert.equal(r.status, 403, JSON.stringify(r.json));
  assert.equal('builtAt' in stored(n), false);
});

test('a closed task is 409, a missing task or project 404, a body that is not an object 400', async () => {
  const n = newTask('Already closed');
  tasks.close(projectId, n);
  const closed = await post(`/api/project/${projectId}/task/${n}/built`, {}, screen);
  assert.equal(closed.status, 409);
  assert.match(closed.json.error, /closed already/);
  assert.equal((await post(`/api/project/${projectId}/task/9999/built`, {}, screen)).status, 404);
  assert.equal((await post('/api/project/no-such-project/task/1/built', {}, screen)).status, 404);
  assert.equal((await post(`/api/project/${projectId}/task/${newTask('x')}/built`, [1], screen)).status, 400);
});

test('the Tasks view reads the state: a marked task is "built", with who and the note on its row', async () => {
  const n = newTask('Shown as built');
  await post(`/api/project/${projectId}/task/${n}/built`, { note: 'needs a release' }, screen);
  const rows = (await (await fetch(`${base}/api/tasks?view=tasks`)).json()).tasks;
  const row = rows.find((t) => t.projectId === projectId && t.number === n);
  assert.equal(row.state, 'built');
  assert.equal(row.builtByPerson, true);
  assert.equal(row.builtNote, 'needs a release');
});

async function win(argv, agentToken = null) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('Windows `task built` marks with the agent token and a note; --clear takes it off; bad input exits 2', async () => {
  const n = newTask('Windows marks it');
  const minted = sendertoken.mint('mona');
  const r = await win(['task', 'built', projectId, String(n), 'waiting', 'on', 'QA'], minted.token);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /built, waiting to be released or checked/);
  assert.equal(stored(n).builtBy, 'mona');
  assert.equal(stored(n).builtNote, 'waiting on QA', 'the note lost a word');
  const c = await win(['task', 'built', projectId, String(n), '--clear'], minted.token);
  assert.equal(c.code, 0, c.err);
  assert.match(c.out, /Took the built mark off/);
  assert.equal('builtAt' in stored(n), false);
  assert.equal((await win(['task', 'built', projectId])).code, 2);
  assert.equal((await win(['task', 'built', projectId, String(n), '--clear', 'a note'], minted.token)).code, 2, '--clear with a note is refused');
  assert.equal((await win(['task', 'built', projectId, 'two'])).code, 2);
  tasks.close(projectId, n);
  const refused = await win(['task', 'built', projectId, String(n)], minted.token);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /closed already/);
});

const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, extra = {}) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '', ...extra };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

test('Mac `kosmos task built` marks with the agent token and a quoted note; --clear takes it off; bad input exits 2', { skip: SKIP_MAC_CLI }, async () => {
  const n = newTask('Mac marks it');
  const minted = sendertoken.mint('mona');
  const r = await mac(['task', 'built', projectId, String(n), 'waiting on "the" release'], { KOSMOS_AGENT_TOKEN: minted.token });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /built, waiting to be released or checked/);
  assert.equal(stored(n).builtBy, 'mona');
  assert.equal(stored(n).builtNote, 'waiting on "the" release', 'the quote in the note did not survive the JSON');
  const c = await mac(['task', 'built', projectId, String(n), '--clear'], { KOSMOS_AGENT_TOKEN: minted.token });
  assert.equal(c.code, 0, c.out);
  assert.equal('builtAt' in stored(n), false);
  assert.equal((await mac(['task', 'built', projectId])).code, 2);
  assert.equal((await mac(['task', 'built', projectId, 'two'])).code, 2);
  /* Review round 1: a control byte in the note is dropped, not a broken request; --clear takes no note. */
  const ctl = await mac(['task', 'built', projectId, String(n), 'colour\u0001ed \u001b[0mout\fput'], { KOSMOS_AGENT_TOKEN: minted.token });
  assert.equal(ctl.code, 0, ctl.out);
  assert.equal(stored(n).builtNote, 'coloured [0moutput');
  const both = await mac(['task', 'built', projectId, String(n), '--clear', 'a note'], { KOSMOS_AGENT_TOKEN: minted.token });
  assert.equal(both.code, 2);
  assert.ok('builtAt' in stored(n), 'a refused --clear with a note took the mark off');
  /* Review round 3: an agent can see its mark in `task list`. */
  const m2 = newTask('Listed as finished');   // kosmos#9188: a title with no list mark word ("built" is one)
  tasks.setBuilt(projectId, m2, { by: 'mona' });
  const list = await mac(['task', 'list', projectId]);
  // kosmos#10425: this Mac CLI runs with no engine folder, so it prints its own fallback tag, without the time (exactly).
  // cli.task-list-minebuilt-10425.test.js runs it with the engine and pins the time.
  assert.ok(!fs.existsSync(path.join(MAC_HOME, 'app', 'engine')) && !fs.existsSync(path.join(MAC_HOME, 'engine')), 'premise: no engine folder');
  assert.match(list.out, new RegExp('\\[' + m2 + '\\] \\[built\\] Listed as finished'), list.out);
  const wlist = await win(['task', 'list', projectId]);
  assert.match(wlist.out, new RegExp('\\[' + m2 + '\\] \\[built since [^\\]]+\\] Listed as finished'), wlist.out);
  const help = await mac(['task']);
  assert.match(help.out, /kosmos task built <project-id> <task-number>/);
});

test('an agent that is not on the project is refused (403); the person\'s mark is cleared only from the screen (review round 5)', async () => {
  const n = newTask('Guarded');
  const zed = sendertoken.mint('zed');
  assert.equal(zed.ok, true, zed.because);
  const outsider = await post(`/api/project/${projectId}/task/${n}/built`, {}, { 'x-kosmos-agent-token': zed.token });
  assert.equal(outsider.status, 403, JSON.stringify(outsider.json));
  assert.match(outsider.json.error, /not on this project/, 'the 403 came from another refusal');
  assert.equal('builtAt' in stored(n), false);
  await post(`/api/project/${projectId}/task/${n}/built`, {}, screen);
  const mona = sendertoken.mint('mona');
  const agentClear = await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(agentClear.status, 403, JSON.stringify(agentClear.json));
  assert.equal(stored(n).builtByPerson, true, 'an agent took the person\'s mark off');
  /* Review round 7: nor can it re-mark the person's mark as its own (then clear that). */
  const overwrite = await post(`/api/project/${projectId}/task/${n}/built`, { note: 'mine' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(overwrite.status, 403, JSON.stringify(overwrite.json));
  assert.equal(stored(n).builtByPerson, true, 'an agent overwrote the person\'s mark');
  /* CONTROLS: the screen can clear the person's mark; an agent can clear its own. */
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, screen)).status, 200);
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, {}, { 'x-kosmos-agent-token': mona.token })).status, 200);
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, { 'x-kosmos-agent-token': mona.token })).status, 200);
  assert.equal('builtAt' in stored(n), false, 'CONTROL: an agent could not clear its own mark');
  const again = await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, screen);
  assert.equal(again.json.changed, false, 'clearing an unmarked task claimed a change');
});

test('#4491: an agent token plus the screen\'s own header is still an agent: it cannot clear or take over the person\'s mark', async () => {
  /* The gate now admits /built with only an agent token, so the one escalation to rule out is a token caller that
     also sends Sec-Fetch-Site (what the screen sends) to be taken as the person. isViaScreen is false whenever a
     token is presented. */
  const n = newTask('Person marked');
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, {}, screen)).status, 200);
  assert.equal(stored(n).builtByPerson, true, 'setup: the screen did not mark it');
  const mona = sendertoken.mint('mona');
  const asScreen = { 'x-kosmos-agent-token': mona.token, ...screen };
  const clear = await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, asScreen);
  assert.equal(clear.status, 403, 'a token caller with the screen header cleared the person\'s mark: ' + JSON.stringify(clear.json));
  const take = await post(`/api/project/${projectId}/task/${n}/built`, { note: 'mine now' }, asScreen);
  assert.equal(take.status, 403, 'a token caller with the screen header took over the person\'s mark: ' + JSON.stringify(take.json));
  assert.equal(stored(n).builtByPerson, true, 'the person\'s mark changed');
  /* CONTROL: the same clear from the screen alone (no token) is the person, and works. */
  assert.equal((await post(`/api/project/${projectId}/task/${n}/built`, { clear: true }, screen)).status, 200);
  assert.equal('builtAt' in stored(n), false, 'CONTROL: the screen could not clear its own mark');
});


test('with the roster unreadable, a pane-named mark is 503, not an unnamed mark (review round 11)', async () => {
  const status = require('./engine/status');
  const n = newTask('Roster down');
  status.setPaneSource(() => { throw new Error('roster unreadable (test)'); });
  try {
    const r = await post(`/api/project/${projectId}/task/${n}/built`, { from_pane: 'mona-pane:0.0' });
    assert.equal(r.status, 503, JSON.stringify(r.json));
    assert.equal('builtAt' in stored(n), false);
  } finally {
    /* Put the fleet stub back, not null: null would leave every later test reading the fake tmux's empty board. */
    fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('zed', { state: 'idle' }), fleet.agent('fixture', { state: 'idle' })]);
  }
});

test('a Mac agent with no token is named from its %N pane, as /api/post names it (review round 13)', async () => {
  const n = newTask('Pane named');
  const r = await post(`/api/project/${projectId}/task/${n}/built`, { note: 'from the pane', from_pane: '%7' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stored(n).builtBy, 'fixture', 'the %N pane did not name its agent: ' + JSON.stringify(stored(n)));
  assert.deepEqual(stored(n).builtWho, ['fixture']);
});

test('#5705: an agent marks a checked task built only with a note; the person from the screen never needs one', { skip: SKIP_MAC_CLI }, async () => {
  const n = tasks.create(projectId, { sentence: 'Ship the checked thing', who: 'mona', doneWhen: ['the page loads', 'the form sends'] }).number;
  const mona = sendertoken.mint('mona');
  const bare = await post(`/api/project/${projectId}/task/${n}/built`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(bare.status, 400, JSON.stringify(bare.json));
  assert.match(bare.json.error, /this task has 2 done-when checks, so report each one first \(kosmos task check \S+ \d+ 1 met '<how you checked it>'\), or mark it built with a note saying how each went \(kosmos task built \S+ \d+ '1 met\. 2 not met: <why>'\)$/);
  assert.equal('builtAt' in stored(n), false, 'a refused mark wrote the task');
  assert.ok(!taskchat.read(projectId, n).some((e) => e.kind === 'built'), 'a refused mark wrote a history line');
  const blank = await post(`/api/project/${projectId}/task/${n}/built`, { note: '   ' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(blank.status, 400, 'a note of only spaces is no note');
  const said = await post(`/api/project/${projectId}/task/${n}/built`, { note: '1 met. 2 met.' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(said.status, 200, JSON.stringify(said.json));
  assert.equal(stored(n).builtNote, '1 met. 2 met.');
  const p = tasks.create(projectId, { sentence: 'Checked, marked by the person', who: 'mona', doneWhen: ['it works'] }).number;
  assert.equal((await post(`/api/project/${projectId}/task/${p}/built`, {}, screen)).status, 200, 'the person was refused a bare mark');
  // Review 1: the Mac command reads the error with sed up to the first double quote; the whole sentence reaches the agent.
  const m = tasks.create(projectId, { sentence: 'Checked, marked from a Mac', who: 'mona', doneWhen: ['it works'] }).number;
  const macOut = await mac(['task', 'built', projectId, String(m)], { KOSMOS_AGENT_TOKEN: mona.token });
  assert.notEqual(macOut.code, 0, macOut.out);
  assert.match(macOut.out, /so report it first \(kosmos task check \S+ \d+ 1 met .<how you checked it>.\), or mark it built with a note saying how it went \(kosmos task built \S+ \d+ '1 met\.'\)/, macOut.out);
  // Review 2: the Windows command shows the whole sentence too, and exits 1.
  const w = tasks.create(projectId, { sentence: 'Checked, marked from Windows', who: 'mona', doneWhen: ['a', 'b'] }).number;
  const winOut = await win(['task', 'built', projectId, String(w)], mona.token);
  assert.equal(winOut.code, 1, winOut.err);
  assert.match(winOut.err, /so report each one first \(kosmos task check \S+ \d+ 1 met .<how you checked it>.\), or mark it built with a note saying how each went \(kosmos task built \S+ \d+ '1 met\. 2 not met: <why>'\)/, winOut.err);
  assert.equal('builtAt' in stored(w), false);
  // CONTROL: a task with no checks still takes a bare agent mark, as before.
  const plain = newTask('No checks on this one');
  assert.equal((await post(`/api/project/${projectId}/task/${plain}/built`, {}, { 'x-kosmos-agent-token': mona.token })).status, 200);
});
