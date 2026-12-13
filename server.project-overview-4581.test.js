'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4581: GET /api/projects/overview and GET /api/project/<id>/overview, which `kosmos project list` and
 * `kosmos project show` print. Pins: each member's model family, the brief's goal and "done" as written,
 * each member's summary freshness (current / older than the rhythm / none), the task counts, an exact id
 * lookup, and that an agent reaches both with ONLY its own token (#4491) while the page's /api/projects
 * stays board-token only (CONTROL: this change opened the two new reads and nothing else).
 *
 * Harness: server.agent-token-gate-4491.test.js's (a fully sandboxed board, enforcement flipped on in memory).
 */
const SKIP_POSIX_MODES = require('./test-support/skip-on-win32').skipOnWin32('it makes a file or folder unreadable or unwritable with chmod, which Windows does not enforce, so the failing read or write cannot be made there');   // kosmos#8378
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-projectview-4581-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const projectsEngine = require('./engine/projects');
const create = require('./engine/create');

const BOARD = 'BOARDTOKEN_test_4581_0123456789abcdef';
const GATE_REFUSAL = /this board belongs to the account that started it/;
const CODEX_IDLE = '› Ask Codex to do anything\n  gpt-5.6-sol default · ~/projects/ff';
const FOLDER = path.join(SANDBOX, 'five-families');
let base;
let agentToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const minted = sendertoken.mint('mark');
  assert.ok(minted.ok, 'could not mint an agent token: ' + minted.because);
  agentToken = minted.token;
  fs.mkdirSync(FOLDER, { recursive: true });
  /* #4583: done is written through the stub's own `done` (the seeded placeholder is no longer one bare prompt line). */
  fs.writeFileSync(path.join(FOLDER, 'BRIEF.md'), projectsEngine.briefStubContent({ name: 'Five Families', description: 'Ask one agent per model family how to make Kosmos better.', done: 'A combined ranking Josh has read.' }));
  /* mark wrote a summary 30 minutes ago; sam's newest is 6 hours old; nobody else has one. */
  const now = Date.now();
  for (const [who, ageMin, name] of [['mark', 30, '2026-09-29-11.md'], ['sam', 360, '2026-09-29-05.md']]) {
    const dir = path.join(create.workerDir(who), 'summaries');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, name);
    fs.writeFileSync(f, 'what moved\n');
    const t = new Date(now - ageMin * 60000);
    fs.utimesSync(f, t, t);
  }
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(p, headers) {
  const res = await fetch(base + p, { headers: { ...(headers || {}) }, redirect: 'manual' });
  const text = await res.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { code: res.status, text, json };
}
const asAgent = () => ({ 'x-kosmos-agent-token': agentToken });
const asBoard = () => ({ 'x-kosmos-board-token': BOARD });

function withProject(t) {
  const board = fleet.install([
    fleet.agent('mark', { state: 'idle' }),
    fleet.agent('sam', { state: 'idle', runner: 'codex', command: 'node', screen: CODEX_IDLE }),
    fleet.agent('stranger', { state: 'idle' }),
  ]);
  /* A real record in the sandboxed store: projects.list reads the store directly, so a stubbed export
     would never reach the route. Restored after each test. */
  const before = projectsEngine.readAll();
  projectsEngine.writeAll([
    { id: 'ff', name: 'Five Families', folder: FOLDER, agents: ['mark', 'sam', 'ghost'],
      tasks: [{ number: 1, sentence: 'rank', state: 'open' }, { number: 2, sentence: 'draft', state: 'closed', closedAt: '2026-09-29T15:00:00Z' }] },
    { id: 'quiet', name: 'Quiet one', folder: path.join(SANDBOX, 'nowhere'), agents: [], tasks: [] },
  ]);
  t.after(() => { projectsEngine.writeAll(before); board.restore(); });
}

test('CONTROL: with no credential, both new reads are refused at the gate', async () => {
  for (const p of ['/api/projects/overview', '/api/project/ff/overview']) {
    const r = await call(p);
    assert.ok(r.code === 403 && GATE_REFUSAL.test(r.text), p + ' was not refused: ' + r.code);
  }
});

test('CONTROL: the agent token did not open the page\'s own /api/projects (only the two new reads)', async () => {
  const r = await call('/api/projects', asAgent());
  assert.ok(r.code === 403 && GATE_REFUSAL.test(r.text), 'an agent token now reads /api/projects: ' + r.code);
});

test('#4581 list: every project, members, families, tasks, with only the agent\'s own token', async (t) => {
  withProject(t);
  const r = await call('/api/projects/overview', asAgent());
  assert.equal(r.code, 200, r.text);
  const ff = r.json.projects.find((p) => p.id === 'ff');
  assert.ok(ff, r.text);
  assert.equal(ff.members, 3);
  assert.deepEqual(ff.families.slice().sort(), ['Claude', 'OpenAI']);
  assert.equal(ff.tasks.total, 2);
  assert.ok(r.json.projects.find((p) => p.id === 'quiet'), 'a project with nobody on it is listed too');
  assert.equal((await call('/api/projects/overview', asBoard())).code, 200, 'the board token reads it too');
});

/* kosmos#11008: mine=1 is the projects the agent its OWN token names is a member of (`kosmos project list --mine`). */
test('kosmos#11008 list mine=1: only the caller\'s projects, said as mine and for whom; control: without it, every project', async (t) => {
  withProject(t);
  for (const headers of [asAgent(), { ...asAgent(), ...asBoard() }]) {   // the Mac CLI sends both tokens
    const r = await call('/api/projects/overview?mine=1', headers);
    assert.equal(r.code, 200, r.text);
    assert.deepEqual(r.json.projects.map((p) => p.id), ['ff'], 'mark is on ff only: ' + r.text);
    assert.equal(r.json.mine, true);
    assert.equal(r.json.memberAs, 'mark');
    assert.equal(r.json.projects[0].members, 3, 'the same row as the full list');
  }
  const all = await call('/api/projects/overview', asAgent());
  assert.deepEqual(all.json.projects.map((p) => p.id).sort(), ['ff', 'quiet'], 'control: without mine=1, every project');
  assert.equal(all.json.mine, undefined, 'control: the full list does not say mine');
  /* An agent on no project: an empty list, still said as mine, not an error. */
  const lone = sendertoken.mint('stranger');
  assert.ok(lone.ok, lone.because);
  const none = await call('/api/projects/overview?mine=1', { 'x-kosmos-agent-token': lone.token });
  assert.equal(none.code, 200, none.text);
  assert.deepEqual(none.json.projects, []);
  assert.equal(none.json.mine, true);
  assert.equal(none.json.memberAs, 'stranger');
});
test('kosmos#11008 review 1: a project stored twice is the agent\'s only when EVERY record lists it (task list --all\'s rule)', async (t) => {
  withProject(t);
  const stored = projectsEngine.readAll();
  projectsEngine.writeAll([...stored,
    { id: 'dup', name: 'Twice, mark on one', folder: path.join(SANDBOX, 'dup'), agents: ['mark'], tasks: [] },
    { id: 'dup', name: 'Twice, mark on one', folder: path.join(SANDBOX, 'dup'), agents: ['sam'], tasks: [] },
    { id: 'both', name: 'Twice, mark on both', folder: path.join(SANDBOX, 'both'), agents: ['mark'], tasks: [] },
    { id: 'both', name: 'Twice, mark on both', folder: path.join(SANDBOX, 'both'), agents: ['mark', 'sam'], tasks: [] },
  ]);
  const r = await call('/api/projects/overview?mine=1', asAgent());
  assert.equal(r.code, 200, r.text);
  const ids = [...new Set(r.json.projects.map((p) => p.id))].sort();
  assert.deepEqual(ids, ['both', 'ff'], 'dup lists mark on one record only, so it is not his: ' + r.text);
});
test('kosmos#11008 review 2: an old key-only token lists its projects by key; one whose key a twin shares is refused', async (t) => {
  withProject(t);
  const real = sendertoken.resolveName;
  const KEYONLY = 'cd'.repeat(32); const TWIN = 'ef'.repeat(32);
  sendertoken.resolveName = (tok) => (tok === KEYONLY ? { ok: true, key: 'mark', name: null, twins: false, instance: null }
    : tok === TWIN ? { ok: true, key: 'mark', name: null, twins: true, instance: null } : real(tok));
  t.after(() => { sendertoken.resolveName = real; });
  const k = await call('/api/projects/overview?mine=1', { ...asBoard(), 'x-kosmos-agent-token': KEYONLY });
  assert.equal(k.code, 200, k.text);
  assert.deepEqual(k.json.projects.map((p) => p.id), ['ff'], 'mark\'s project, by key: ' + k.text);
  assert.equal(k.json.memberAs, 'mark');
  const tw = await call('/api/projects/overview?mine=1', { ...asBoard(), 'x-kosmos-agent-token': TWIN });
  assert.equal(tw.code, 403, 'a key two agents share names nobody, so nothing is listed as anyone\'s: ' + tw.text);
});
test('kosmos#11008 list mine=1: refused, never ignored, without a token that names an agent', async (t) => {
  withProject(t);
  const board = await call('/api/projects/overview?mine=1', asBoard());
  assert.equal(board.code, 403, 'the board token alone names nobody: ' + board.text);
  assert.match(board.json.error, /could not tell which agent/);
  const unknown = await call('/api/projects/overview?mine=1', { ...asBoard(), 'x-kosmos-agent-token': 'ab'.repeat(32) });
  assert.equal(unknown.code, 403, 'a token that names nobody: ' + unknown.text);
  assert.equal((await call('/api/projects/overview?mine=0', asBoard())).code, 200, 'control: mine=0 is the full list');
  for (const v of ['true', 'yes', '', '2']) {
    const r = await call('/api/projects/overview?mine=' + v, asAgent());
    assert.equal(r.code, 400, 'mine=' + v + ' must be refused, never read as the full list: ' + r.text);
  }
});

test('#4581 show: folder, goal and done as written, tasks, and each member\'s family and summary', async (t) => {
  withProject(t);
  const r = await call('/api/project/ff/overview', asAgent());
  assert.equal(r.code, 200, r.text);
  const p = r.json.project;
  assert.equal(p.folder, FOLDER);
  assert.equal(p.goal, 'Ask one agent per model family how to make Kosmos better.');
  assert.equal(p.done, 'A combined ranking Josh has read.');
  assert.equal(p.briefFound, true);
  assert.deepEqual({ open: p.tasks.open, total: p.tasks.total }, { open: 1, total: 2 });
  const by = Object.fromEntries(p.members.map((m) => [m.sessionName, m]));
  assert.equal(by.mark.family, 'Claude');
  assert.equal(by.sam.family, 'OpenAI');
  assert.equal(by.mark.summary.state, 'current', JSON.stringify(by.mark.summary));
  assert.equal(by.mark.summary.file, 'summaries/2026-09-29-11.md');
  assert.equal(by.sam.summary.state, 'stale', JSON.stringify(by.sam.summary));
  assert.ok(by.sam.summary.ageMinutes >= 359, JSON.stringify(by.sam.summary));
  assert.equal(by.ghost.present, false, 'a member that is not running is said so');
  assert.equal(by.ghost.family, null);
  assert.equal(by.ghost.summary.state, 'nofolder', 'a member we cannot place is not "wrote nothing"');
});

test('#4581 show: an id is looked up exactly; a garbled or unknown one names no project', async (t) => {
  withProject(t);
  for (const id of ['nope', 'ff!!!', 'FF', encodeURIComponent('ff/x')]) {
    const r = await call('/api/project/' + id + '/overview', asAgent());
    assert.equal(r.code, 404, id + ': ' + r.code + ' ' + r.text);
    assert.match(r.text, /there is no project by that name/);
  }
});

test('#4581 show: a folder with no brief says so, rather than "not filled in"', async (t) => {
  withProject(t);
  const r = await call('/api/project/quiet/overview', asAgent());
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.project.briefFound, false);
  assert.equal(r.json.project.goal, null);
  assert.deepEqual(r.json.project.members, []);
});

test('round 1: the reads are GET only, so a HEAD cannot answer differently from the gate', async (t) => {
  withProject(t);
  const res = await fetch(base + '/api/projects/overview', { method: 'HEAD', headers: asBoard() });
  assert.notEqual(res.status, 200, 'HEAD is no longer served by the overview handler');
});

test('#4581 round 5: an unreadable projects store is a 500, never an empty list', { skip: SKIP_POSIX_MODES }, async (t) => {
  withProject(t);
  const file = projectsEngine.file();
  fs.chmodSync(file, 0o000);
  try {
    for (const p of ['/api/projects/overview', '/api/project/ff/overview']) {
      const r = await call(p, asAgent());
      assert.equal(r.code, 500, p + ': ' + r.code + ' ' + r.text);
      assert.equal(r.json && r.json.projectsUnreadable, true, p);
    }
  } finally {
    /* Readable again, and read once: the store latches a failed read and (rightly) refuses to write until a read
       succeeds, which withProject's restore would otherwise hit. */
    fs.chmodSync(file, 0o600);
    projectsEngine.readAll();
  }
});

test('#4581 round 5: a view that fails to build is answered with a 500, not left hanging', async (t) => {
  withProject(t);
  const pv = require('./engine/projectview');
  const realList = pv.listOf, realOver = pv.overviewOf;
  pv.listOf = () => { throw new Error('boom'); };
  pv.overviewOf = () => { throw new Error('boom'); };
  t.after(() => { pv.listOf = realList; pv.overviewOf = realOver; });
  for (const p of ['/api/projects/overview', '/api/project/ff/overview']) {
    const r = await call(p, asAgent());
    assert.equal(r.code, 500, p + ': ' + r.code);
    assert.match(r.text, /could not put/);
  }
});
