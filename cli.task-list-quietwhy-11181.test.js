'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11181 (one agent's daily feedback, 2026-12-15): three changes to the task list agents read.
 *  1. `--stale` rows say why a task is quiet: the first line of its last message and who wrote it (the board's lastSaid).
 *  2. An open task whose title names a YYYY-MM-DD date that has passed is marked, as a suggestion only.
 *  3. The plain one-project list leaves finished tasks out and says how many; `--all` and `--state done` list them.
 * Both CLIs (Mac install/kosmos, Windows tools/windows/kosmos-cli.js) print the words engine/tasklist.js makes.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-list-quietwhy-11181.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-quietwhy-11181-'));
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
const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const tasklist = require('./engine/tasklist');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

const DAY = 86400000;
const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
const PAST = '2020-01-02';
const FUTURE = '2999-01-01';
const MARK = (day) => '[its title names ' + day + ', which has passed: if that was its deadline, close it or restate it with kosmos task edit]';

let base;
let quietId;   // open tasks made long ago: talked about, never talked about, and one with only a non-message note
let mixId;     // open, built, held and finished tasks, for the plain list
let doneId;    // every task finished
let otherId;   // a project mara is not on
const Q = {};
const M = {};
/* Moves a task's createdAt back, so the board reads it as quiet (lastActivityOf reads createdAt and the transcript). */
const backdate = (pid, n, days) => projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n ? { ...t, createdAt: ago(days) } : t)) }));

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;

  quietId = projects.create({ name: 'Quiet' }).id;
  /* Born long ago: a transcript row older than its project is not the project's (kosmos#7185, engine/projectborn.js). */
  projects.mutate(quietId, (p) => ({ ...p, agents: ['mara'], createdAt: ago(60) }));
  for (const k of ['talked', 'silent', 'person']) Q[k] = tasks.create(quietId, { sentence: 'Task ' + k, who: 'mara' }).number;
  for (const [k, d] of [['talked', 30], ['silent', 20], ['person', 25]]) backdate(quietId, Q[k], d);
  /* Old messages, written straight into the transcript: taskchat.record stamps every row with the time now, which
     would make the task fresh. The last message is what the row must quote. */
  const said = (n, at, extra) => {
    const file = taskchat.taskChatFile(quietId, n);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ at, ...extra }) + '\n');
  };
  /* tasks.create wrote its own row stamped now; these tasks' transcripts start over with only old rows. */
  for (const k of ['talked', 'silent', 'person']) fs.rmSync(taskchat.taskChatFile(quietId, Q[k]), { force: true });
  said(Q.talked, ago(12), { kind: 'said', text: 'first word', by: 'otto' });
  said(Q.talked, ago(10), { kind: 'said', text: '   waiting on "the" [export] from finance', by: 'mara' });
  /* A later note that is not a message must not replace the message as the reason (nor count as activity). */
  said(Q.talked, ago(9), { kind: 'missed', text: 'a run was missed' });
  said(Q.person, ago(11), { kind: 'said', text: 'please hold until the contract is signed', person: true });
  assert.equal(taskchat.read(quietId, Q.talked).length, 3, 'the transcript written by hand was not read back');

  /* A project mara is NOT on, with a quiet task and a message on it: an agent's --every-project list shows the row
     (marked not a member) but must not carry its message. */
  otherId = projects.create({ name: 'Not hers' }).id;
  projects.mutate(otherId, (p) => ({ ...p, agents: ['otto'], createdAt: ago(60) }));
  Q.other = tasks.create(otherId, { sentence: 'Task other', who: 'otto' }).number;
  backdate(otherId, Q.other, 30);
  const otherFile = taskchat.taskChatFile(otherId, Q.other);
  fs.rmSync(otherFile, { force: true });
  fs.mkdirSync(path.dirname(otherFile), { recursive: true });
  fs.appendFileSync(otherFile, JSON.stringify({ at: ago(12), kind: 'said', text: 'the private word on it', by: 'otto' }) + '\n');

  mixId = projects.create({ name: 'Mixed' }).id;
  projects.mutate(mixId, (p) => ({ ...p, agents: ['mara'] }));
  for (const k of ['open', 'built', 'held', 'done', 'dropped', 'dated']) {
    M[k] = tasks.create(mixId, { sentence: k === 'dated' ? 'Task dated: notes from the ' + PAST + ' call' : 'Task ' + k, who: 'mara' }).number;
  }
  assert.ok(tasks.setBuilt(mixId, M.built, { by: 'mara' }).ok);
  tasks.setOnHold(mixId, M.held, true);
  tasks.close(mixId, M.done);
  tasks.close(mixId, M.dropped);

  doneId = projects.create({ name: 'All done' }).id;
  projects.mutate(doneId, (p) => ({ ...p, agents: ['mara'] }));
  tasks.close(doneId, tasks.create(doneId, { sentence: 'Task finished one', who: 'mara' }).number);
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const rowOf = (out, k) => out.split('\n').find((l) => l.includes('Task ' + k)) || '';

// ── engine/tasklist.js ──────────────────────────────────────────────────────
test('engine: titleDateWords marks an open task when every real date in its title has passed, naming the latest', () => {
  const NOW = Date.parse('2026-12-15T12:00:00Z');
  const w = (sentence, more = {}) => tasklist.titleDateWords({ sentence, ...more }, NOW);
  assert.equal(w('notes from the 2026-12-10 call'), ' ' + MARK('2026-12-10'));
  assert.equal(w('move 2026-11-01 work to 2026-12-01'), ' ' + MARK('2026-12-01'), 'the latest date is named');
  assert.equal(w('move 2026-12-01 work to 2027-01-05'), '', 'a title still naming a day to come is not marked');
  assert.equal(w('due ' + FUTURE), '');
  assert.equal(w('no date here'), '');
  assert.equal(w('not a day: 2026-02-30'), '', 'an impossible date is not a date');
  assert.equal(w('build 12026-12-10 or 2026-12-101'), '', 'digits running on are not a date');
  assert.equal(w('the 2026-12-10 call', { isClosed: true }), '', 'a closed task is not marked');
  assert.equal(w('the 2026-12-10 call', { dueDate: '2026-12-20' }), '', 'a task with its own due date is left to the due words');
  /* Closing these is not the reader's call. */
  assert.equal(w('the 2026-12-10 call', { onHold: true }), '', 'a held task is not marked');
  assert.equal(w('the 2026-12-10 call', { builtAt: '2026-12-11T00:00:00Z' }), '', 'a built task is not marked');
  assert.equal(w('the 2026-12-10 call', { repeat: { every: 'week' } }), '', 'a repeating task is not marked');
  assert.equal(w('the 2026-12-10 call', { notMember: true }), '', 'a task of a project the reader is not on is not marked');
  assert.equal(w('the 2026-12-10 call', { addedVia: 'webhook' }), '', 'a task a webhook added is not marked');
  /* CONTROL: added by an agent's process, it is marked. */
  assert.equal(w('the 2026-12-10 call', { addedVia: 'process' }), ' ' + MARK('2026-12-10'));
  /* CONTROL: built by another holder, the reader's part is still open, so it is marked. */
  assert.equal(w('the 2026-12-10 call', { builtAt: '2026-12-11T00:00:00Z', builtForCaller: false }), ' ' + MARK('2026-12-10'));
  assert.equal(tasklist.titleDateWords({}, NOW), '');
  assert.equal(tasklist.titleDateWords(null, NOW), '');
  /* CONTROL: the same title with the date moved into the future is unmarked, so the mark follows the clock, not the text. */
  assert.equal(tasklist.titleDateWords({ sentence: 'the 2026-12-10 call' }, Date.parse('2026-12-09T12:00:00Z')), '');
  assert.deepEqual(tasklist.titleDatesOf('a 2026-01-31 b 2026-02-29 c 2028-02-29'), ['2026-01-31', '2028-02-29']);
});

test('engine: lastSaidWords quotes the start of the last message, folded onto one line, cut, and says who', () => {
  const w = (lastSaid) => tasklist.lastSaidWords({ lastSaid });
  assert.equal(w({ text: '  waiting on "the" [export]\n more', by: 'rex' }), ', last message from rex: "waiting on \'the\' (export) more"');
  assert.equal(w({ text: 'hold it', person: true }), ', last message from the person: "hold it"');
  assert.equal(w({ text: 'hello' }), ', last message from someone: "hello"');
  const long = 'x'.repeat(200);
  assert.equal(w({ text: long, by: 'rex' }), ', last message from rex: "' + 'x'.repeat(120) + '..."');
  assert.equal(w({ text: 'x'.repeat(120), by: 'rex' }), ', last message from rex: "' + 'x'.repeat(120) + '"', 'exactly the limit is not cut');
  assert.equal(w({ text: '   \n  ', by: 'rex' }), '', 'a blank message says nothing');
  assert.equal(w(undefined), '', 'an older board sends no lastSaid');
  assert.equal(w({ by: 'rex' }), '');
  /* Only a plain name is printed: a name with a space, a mark or a quote cannot pose as the person or print a mark. */
  assert.equal(w({ text: 'ok', by: 'the person' }), ', last message from someone: "ok"');
  assert.equal(w({ text: 'ok', by: 'a [done] b' }), ', last message from someone: "ok"');
  assert.equal(w({ text: 'ok', by: 'rex"' }), ', last message from someone: "ok"');
  /* CONTROL: an ordinary agent name is printed as it is. */
  assert.equal(w({ text: 'ok', by: 'pigeon-pete_2.b' }), ', last message from pigeon-pete_2.b: "ok"');
});

test('engine: a title that uses the new marks\' words prints quoted, as every other mark (engine/markwords.js)', () => {
  const markwords = require('./engine/markwords');
  assert.equal(markwords.usesListMarkWord('fix ' + MARK(PAST) + ' now'), true);
  assert.equal(markwords.usesListMarkWord('see (quiet 3 days, last message from otto: "x")'), true);
  assert.equal(markwords.usesListMarkWord('read the last message from finance'), true, 'the cost, as every list phrase: such a title prints quoted');
  /* CONTROL: a title with a date and none of the words is not quoted. */
  assert.equal(markwords.usesListMarkWord('notes from the ' + PAST + ' call'), false);
});

test('engine: finishedNote says how many finished tasks were left out, and how to see them', () => {
  assert.equal(tasklist.finishedNote(0, 3, 'web'), '');
  assert.equal(tasklist.finishedNote(1, 2, 'web'), '1 finished task not shown. Every task: kosmos task list web --all');
  assert.equal(tasklist.finishedNote(4, 2, 'web'), '4 finished tasks not shown. Every task: kosmos task list web --all');
  assert.equal(tasklist.finishedNote(2, 0, 'web'), 'Every task in this project is finished (2 finished tasks). Every task: kosmos task list web --all');
});

test('engine: the quiet and compact rows carry the new words; a row without them prints as before', () => {
  const NOW = Date.parse('2026-12-15T12:00:00Z');
  const body = { listState: 'open', quietDays: 7, count: 2, tasks: [
    { projectId: 'web', number: 5, sentence: 'Quiet one', lastActivityAt: '2026-12-05T11:00:00Z', lastSaid: { text: 'waiting on review', by: 'otto' } },
    { projectId: 'web', number: 6, sentence: 'The 2026-12-01 report', lastActivityAt: '2026-12-01T11:00:00Z' },
  ] };
  assert.deepEqual(tasklist.acrossLines(body, 'stale', { project: 'web', days: 7, now: NOW }).lines, [
    '#5  open  nobody  Quiet one  (quiet 10 days, last message from otto: "waiting on review")',
    '#6  open  nobody  The 2026-12-01 report ' + MARK('2026-12-01') + '  (quiet 14 days)',
    '2 open tasks quiet for 7 days or more in web.',
    'Tasks listed under built, held or done, and open ones active more recently, are not on this list: kosmos task list web --all',   // kosmos#11664
  ]);
  const compact = tasklist.compactLines({ listState: 'open', count: 1, tasks: [{ number: 2, sentence: 'Ship by ' + PAST }] }, 'open', 'web');
  assert.deepEqual(compact.lines, ['#2  open  nobody  Ship by ' + PAST + ' ' + MARK(PAST), '1 open task in web.']);
});

// ── the board's route ───────────────────────────────────────────────────────
const read = async (pid, q) => (await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(pid)}${q}`)).json());

test('route: a quiet row carries its last message as lastSaid, after any later note that is not a message', async () => {
  const body = await read(quietId, '&order=state&state=open&quietDays=7');
  const by = (k) => body.tasks.find((x) => x.number === Q[k]);
  assert.equal(body.tasks.length, 3, JSON.stringify(body));
  assert.deepEqual(by('talked').lastSaid, { text: '   waiting on "the" [export] from finance', by: 'mara' });
  assert.deepEqual(by('person').lastSaid, { text: 'please hold until the contract is signed', person: true });
  assert.equal(by('silent').lastSaid, undefined, 'a task with no message got a lastSaid');
  /* The message is still activity: talked (made 30 days ago, last said 10 days ago) is less quiet than silent (20). */
  assert.equal(Date.parse(by('talked').lastActivityAt) > Date.parse(by('silent').lastActivityAt), true, 'the transcript was not read for activity');
  /* CONTROL: the plain list sends no lastSaid; it is the quiet list's alone. */
  const plain = await read(quietId, '&order=state');
  assert.ok(plain.tasks.every((x) => x.lastSaid === undefined), 'the plain list carried lastSaid');
});

test('route: an agent\'s --every-project quiet list carries the message only on rows of its own projects', async (t) => {
  const BOARD = 'BOARDTOKEN_test_11181_quietwhy_0123456789abcdef';
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const minted = sendertoken.mint('mara');
  t.after(() => { boardAuthState.on = was.on; boardAuthState.token = was.token; });
  assert.ok(minted.ok, 'could not mint mara\'s token');
  const get = async (q, headers) => { const r = await fetch(`${base}/api/tasks?${q}`, { headers }); return { code: r.status, json: await r.json() }; };
  const both = { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': minted.token };
  const res = await get('all=1&order=state&state=open&quietDays=7&every=1', both);
  assert.equal(res.code, 200, JSON.stringify(res.json));
  const row = (body, pid, n) => body.tasks.find((x) => x.projectId === pid && x.number === n);
  const other = row(res.json, otherId, Q.other);
  assert.ok(other, 'the other project\'s quiet task was not listed, so nothing below is tested: ' + JSON.stringify(res.json.tasks.map((x) => x.sentence)));
  assert.equal(other.notMember, true);
  assert.equal(other.lastSaid, undefined, 'a project the agent is not on gave away its last message');
  assert.ok(!JSON.stringify(res.json).includes('the private word'), 'the message text reached the answer');
  /* CONTROL: its own project's row, in the same answer, carries its message. */
  assert.deepEqual(row(res.json, quietId, Q.talked).lastSaid, { text: '   waiting on "the" [export] from finance', by: 'mara' });
  /* CONTROL: the person (the board token alone) reads every project, so the same row carries its message there. */
  const person = await get('all=1&order=state&state=open&quietDays=7', { 'x-kosmos-board-token': BOARD });
  assert.equal(person.code, 200, JSON.stringify(person.json));
  assert.deepEqual(row(person.json, otherId, Q.other).lastSaid, { text: 'the private word on it', by: 'otto' });
});

// ── Windows: tools/windows/kosmos-cli.js ────────────────────────────────────
async function win(argv, url = base) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url,
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

// ── Mac: install/kosmos (bash 3.2), with the engine folder beside it so it prints the engine's words ──
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.mkdirSync(path.join(MAC_HOME, 'app'), { recursive: true });
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'app', 'engine'));
function mac(args, port = server.address().port) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

const ARMS = [['Windows', win, {}], ['Mac', mac, { skip: SKIP_POSIX_SHELL }]];
for (const [name, run, opts] of ARMS) {
  test(name + ': --stale says why each quiet task is quiet', opts, async () => {
    const r = await run(['task', 'list', quietId, '--stale']);
    assert.equal(r.code, 0, r.out + (r.err || ''));
    assert.match(rowOf(r.out, 'talked'), /\(quiet 10 days, last message from mara: "waiting on 'the' \(export\) from finance"\)$/, r.out);
    assert.match(rowOf(r.out, 'person'), /\(quiet 11 days, last message from the person: "please hold until the contract is signed"\)$/, r.out);
    assert.match(rowOf(r.out, 'silent'), /\(quiet 20 days\)$/, 'a task with no message prints as before: ' + r.out);
  });

  test(name + ': the plain list leaves finished tasks out and says how many; --all and --state done list them', opts, async () => {
    const plain = await run(['task', 'list', mixId]);
    assert.equal(plain.code, 0, plain.out + (plain.err || ''));
    for (const k of ['open', 'built', 'held', 'dated']) assert.ok(rowOf(plain.out, k), k + ' is not finished and was left out: ' + plain.out);
    for (const k of ['done', 'dropped']) assert.equal(rowOf(plain.out, k), '', k + ' is finished and was listed: ' + plain.out);
    assert.equal(plain.out.trim().split('\n').pop(), '2 finished tasks not shown. Every task: kosmos task list ' + mixId + ' --all', plain.out);
    assert.ok(rowOf(plain.out, 'dated').endsWith(' ' + MARK(PAST)), 'the passed date was not marked: ' + plain.out);
    assert.ok(!rowOf(plain.out, 'open').includes('its title names'), 'an undated title was marked');
    /* --all: every task, as before, and no count line. */
    const all = await run(['task', 'list', mixId, '--all']);
    assert.equal(all.code, 0, all.out + (all.err || ''));
    for (const k of ['open', 'built', 'held', 'dated', 'done', 'dropped']) assert.ok(rowOf(all.out, k), k + ' missing from --all: ' + all.out);
    assert.doesNotMatch(all.out, /not shown/);
    assert.doesNotMatch(rowOf(all.out, 'done'), /its title names/);
    /* --state done: the finished ones, and no count line. */
    const done = await run(['task', 'list', mixId, '--state', 'done']);
    assert.equal(done.code, 0, done.out + (done.err || ''));
    assert.ok(rowOf(done.out, 'done') && rowOf(done.out, 'dropped'), done.out);
    assert.doesNotMatch(done.out, /not shown/);
  });

  test(name + ': a project whose every task is finished says so, never "no tasks yet"', opts, async () => {
    const r = await run(['task', 'list', doneId]);
    assert.equal(r.code, 0, r.out + (r.err || ''));
    assert.equal(r.out.trim(), 'Every task in this project is finished (1 finished task). Every task: kosmos task list ' + doneId + ' --all');
    /* CONTROL: a project with no tasks at all still says so. */
    const empty = projects.create({ name: 'Empty ' + name }).id;
    const none = await run(['task', 'list', empty]);
    assert.match(none.out, /No tasks for this project yet/);
  });
}

/* An older board: no lastSaid on its quiet rows. Both CLIs print the row as before. */
test('both: an older board that sends no lastSaid prints the quiet row as before', async () => {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.startsWith('/api/health')) { res.end('{"ok":true,"app":"kosmos"}'); return; }
      res.end(JSON.stringify({ listState: 'open', quietDays: 7, count: 1, project: 'p1', tasks: [{ projectId: 'p1', number: 1, sentence: 'Task old', lastActivityAt: ago(9) }] }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const w = await win(['task', 'list', 'p1', '--stale'], `http://127.0.0.1:${srv.address().port}`);
    assert.equal(w.code, 0, w.err);
    assert.equal(rowOf(w.out, 'old'), '#1  open  nobody  Task old  (quiet 9 days)');
    if (!SKIP_POSIX_SHELL) {
      const m = await mac(['task', 'list', 'p1', '--stale'], srv.address().port);
      assert.equal(m.code, 0, m.out);
      assert.equal(rowOf(m.out, 'old'), '#1  open  nobody  Task old  (quiet 9 days)');
    }
  } finally { srv.close(); }
});
