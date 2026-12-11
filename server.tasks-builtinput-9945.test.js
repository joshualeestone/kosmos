'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9945, the board's half: POST /api/project/:id/task/:n/message records who wrote the message (the person for
 * the screen, the identified agent otherwise, nobody for a caller it could not identify), and GET /api/tasks?view=tasks
 * gives every open row that carries a built mark `builtInputAt` when input that is not its builder's has arrived since the
 * mark, whatever group the row is shown in (built, on hold, needs your decision: the page draws the "Marked built" line
 * on all of them), and leaves the field out of every other row. Any mark that restamps the built time clears it,
 * whoever makes it; a wait-only correction does not restamp and does not clear.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.tasks-builtinput-9945.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtinput-9945-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');

let base;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('rex', { state: 'idle' }), fleet.agent('april', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { board.restore(); } catch { /* restored */ } try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const SCREEN = { 'sec-fetch-site': 'same-origin' };
const asAgent = (name) => ({ 'x-kosmos-agent-token': sendertoken.mint(name).token });
const tick = () => new Promise((r) => setTimeout(r, 5));   // so a mark and a message never share a millisecond
let seq = 0;
/* A project with rex and april on it, and one task rex holds; marked built by rex unless `built` is false. */
async function fresh(built = true) {
  const p = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(p.id, 'rex', board.agents);
  projects.addAgent(p.id, 'april', board.agents);
  const t = tasks.create(p.id, { sentence: 'Ship the thing', who: 'rex' }, board.agents);
  if (built) assert.equal(tasks.setBuilt(p.id, t.number, { by: 'rex', note: 'first cut' }).ok, true);
  await tick();
  return { id: p.id, n: t.number };
}
async function message(at, headers, text) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(at.id)}/task/${at.n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ text }),
  });
  const body = await res.text();
  assert.equal(res.status, 200, body);
}
const lastSaid = (at) => taskchat.read(at.id, at.n).filter((e) => e.kind === 'said').pop();
async function rowOf(at) {
  const body = await (await fetch(`${base}/api/tasks?view=tasks&project=${encodeURIComponent(at.id)}`)).json();
  const row = body.tasks.find((t) => t.number === at.n);
  assert.ok(row, 'the task is not in the Tasks view');
  return row;
}

test('a fresh built row carries no builtInputAt; the person\'s message from the screen gives it that message\'s time', async () => {
  const at = await fresh();
  const before = await rowOf(at);
  assert.equal(before.state, 'built');
  assert.equal('builtInputAt' in before, false, 'a fresh mark already carries the field');
  await message(at, SCREEN, 'please also cover the phone');
  const said = lastSaid(at);
  assert.equal(said.person, true, 'the screen\'s message did not record the person: ' + JSON.stringify(said));
  assert.equal('by' in said, false);
  const after = await rowOf(at);
  assert.equal(after.state, 'built', 'it left the Built but waiting group');
  assert.equal(after.builtInputAt, said.at);
  assert.equal(after.lastActivityAt, said.at, 'the last activity, read from the same rows, is the message too');
});

test('the builder\'s own message does not light it; another agent\'s does', async () => {
  const at = await fresh();
  await message(at, asAgent('rex'), 'the file is in the folder');
  const own = lastSaid(at);
  assert.equal(own.by, 'rex', 'an identified agent\'s message did not record it: ' + JSON.stringify(own));
  assert.equal('person' in own, false);
  const quiet = await rowOf(at);
  assert.equal('builtInputAt' in quiet, false, 'the builder\'s own note read as new input');
  assert.equal(quiet.lastActivityAt, own.at, 'CONTROL: the message was read (it is the last activity)');
  await message(at, asAgent('april'), 'the brief changed: two columns now');
  const other = lastSaid(at);
  assert.equal(other.by, 'april');
  assert.equal((await rowOf(at)).builtInputAt, other.at);
});

test('a caller nobody could identify records no writer, and proves nothing', async () => {
  const at = await fresh();
  await message(at, {}, 'a word from somewhere');
  const said = lastSaid(at);
  assert.equal(said.text, 'a word from somewhere');
  assert.equal('by' in said || 'person' in said, false, 'an unidentified caller was given a writer: ' + JSON.stringify(said));
  assert.equal('builtInputAt' in (await rowOf(at)), false);
});

test('marking it built again clears the field; a row with no mark, and a closed one, never carry it', async () => {
  const at = await fresh();
  await message(at, SCREEN, 'one more thing');
  assert.ok((await rowOf(at)).builtInputAt, 'CONTROL: it was set');
  await tick();
  assert.equal(tasks.setBuilt(at.id, at.n, { by: 'rex', note: 'second cut' }).ok, true);
  const again = await rowOf(at);
  assert.equal(again.state, 'built');
  assert.equal('builtInputAt' in again, false, 'a new mark did not clear it');

  const open = await fresh(false);
  await message(open, SCREEN, 'a message on a task nobody marked built');
  const plain = await rowOf(open);
  assert.notEqual(plain.state, 'built');
  assert.equal('builtInputAt' in plain, false);

  const done = await fresh();
  await message(done, SCREEN, 'the price on the last page is wrong');
  assert.ok((await rowOf(done)).builtInputAt, 'CONTROL: it was set before the close');
  tasks.close(done.id, done.n);
  const closed = await rowOf(done);
  assert.equal(closed.state, 'closed');
  assert.equal('builtInputAt' in closed, false);
});

/* Review 1: a marked task reads decision (a hold for the person) or held (its own hold) before it reads built, and its
   row still shows "Marked built by ... Undo", so the board sends the field for those rows too. */
test('a built task that is on hold, for the person or by them, carries the field too; one with no input does not', async () => {
  const forYou = await fresh();
  tasks.setOnHold(forYou.id, forYou.n, true, { forPerson: true, because: 'needs your yes on the price' });
  const parked = await fresh();
  tasks.setOnHold(parked.id, parked.n, true, { viaScreen: true });
  const quiet = await fresh();
  tasks.setOnHold(quiet.id, quiet.n, true, { forPerson: true, because: 'needs your yes on the colour' });
  await tick();
  await message(forYou, SCREEN, 'yes, and the price is 40 now');
  await message(parked, SCREEN, 'parked: the brief is changing');
  const a = await rowOf(forYou);
  assert.equal(a.state, 'decision', 'premise: a built task on hold for the person is shown under Needs your decision');
  assert.ok(a.builtAt, 'premise: the hold kept the built mark');
  assert.equal(a.builtInputAt, lastSaid(forYou).at, 'a built row under Needs your decision did not carry the field');
  assert.equal(a.lastActivityAt, lastSaid(forYou).at, 'the last activity, read from the same rows');
  const b = await rowOf(parked);
  assert.equal(b.state, 'held', 'premise: a built task the person parked is shown on hold');
  assert.equal(b.builtInputAt, lastSaid(parked).at, 'a built row on hold did not carry the field');
  const c = await rowOf(quiet);
  assert.equal(c.state, 'decision');
  assert.ok(c.builtAt);
  assert.equal('builtInputAt' in c, false, 'CONTROL: a built row on hold with no input since the mark carried the field');
  assert.ok(c.lastActivityAt, 'its last activity is still worked out');
});

async function edit(at, headers, fields) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(at.id)}/task/${at.n}/text`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(fields),
  });
  const body = await res.text();
  assert.equal(res.status, 200, body);
}
const lastEdited = (at) => taskchat.read(at.id, at.n).filter((e) => e.kind === 'edited').pop();

test('the person editing the title after an agent\'s mark lights it, through the edit route; the builder\'s own edit does not', async () => {
  // The builder's own task: an agent rewords only a task an agent wrote (setText refuses the person's words).
  const mine = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(mine.id, 'rex', board.agents);
  const own = { id: mine.id, n: tasks.create(mine.id, { sentence: 'Ship the thing', who: 'rex', made: { via: 'process', by: 'rex' } }, board.agents).number };
  assert.equal(tasks.setBuilt(own.id, own.n, { by: 'rex', note: 'first cut' }).ok, true);
  await tick();
  await edit(own, asAgent('rex'), { sentence: 'Ship the thing, tidied' });
  assert.equal(lastEdited(own).by, 'rex', 'premise: the route records the agent that edited: ' + JSON.stringify(lastEdited(own)));
  const quiet = await rowOf(own);
  assert.equal(quiet.sentence, 'Ship the thing, tidied', 'CONTROL: the edit landed');
  assert.equal('builtInputAt' in quiet, false, 'the builder\'s own edit read as new input');

  const at = await fresh();
  await edit(at, SCREEN, { sentence: 'Ship the thing on the phone too' });
  const row = lastEdited(at);
  assert.equal(row.person, true, 'the screen\'s edit did not record the person: ' + JSON.stringify(row));
  const after = await rowOf(at);
  assert.equal(after.sentence, 'Ship the thing on the phone too');
  assert.equal(after.state, 'built');
  assert.equal(after.builtInputAt, row.at);
});

/* Review 3: the same mark again, recorded because new input arrived since the mark, clears the row and tells nobody
   (as a wait-only correction tells nobody). Two agents writing on a task were otherwise told of one unchanged mark
   every round. `delivered` in the answer is the route's own record of who it tried to tell. */
async function mark(at, name, fields) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(at.id)}/task/${at.n}/built`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...asAgent(name) }, body: JSON.stringify(fields),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text);
}
test('the same mark again after another agent\'s message is recorded, clears the field and tells nobody; a changed note does tell', async () => {
  // april holds the task, rex (on the project) marks it built: april is who the work goes to, so a new mark tells her.
  const p = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(p.id, 'rex', board.agents);
  projects.addAgent(p.id, 'april', board.agents);
  const at = { id: p.id, n: tasks.create(p.id, { sentence: 'Ship the thing', who: 'april' }, board.agents).number };
  const builtRows = () => taskchat.read(at.id, at.n).filter((e) => e.kind === 'built').length;
  /* Review 4: the phone buzz and the community prompt are watched where the route hands them over: phonenotify.happened
     (the `ready` event) and communitytaskdone.promptOnTaskDoneAsync (the prompt runs after the 200, on its own chain,
     so it is waited for). Both are the board's own module objects, put back in `finally`. */
  const phonenotify = require('./engine/phonenotify');
  const communitytaskdone = require('./engine/communitytaskdone');
  const realHappened = phonenotify.happened;
  const realPrompt = communitytaskdone.promptOnTaskDoneAsync;
  const buzzes = [];
  const prompts = [];
  phonenotify.happened = (ev) => { buzzes.push(ev); };
  communitytaskdone.promptOnTaskDoneAsync = async (o) => { prompts.push({ trigger: o.trigger, taskNumber: o.taskNumber, session: o.session }); return null; };
  const mine = (list) => list.filter((x) => x && (x.kind === 'ready' ? String(x.id).startsWith('built:' + at.id + ':' + at.n + ':') : Number(x.taskNumber) === at.n && x.session === 'rex'));
  const settle = async () => { for (let i = 0; i < 20; i += 1) await tick(); };   // the prompt's chain, after the answer
  try {
    const first = await mark(at, 'rex', { note: 'first cut' });
    await settle();
    assert.equal(first.changed, true);
    assert.equal(mine(buzzes).length, 1, 'CONTROL: a new mark did not ask for the ready buzz: ' + JSON.stringify(buzzes));
    assert.equal(mine(prompts).length, 1, 'CONTROL: a new mark did not ask for the community prompt: ' + JSON.stringify(prompts));
    assert.equal(mine(prompts)[0].trigger, 'built');
    assert.ok(Array.isArray(first.delivered) && first.delivered.length >= 1, 'premise: a new mark tells the holder: ' + JSON.stringify(first));
    const idle = await mark(at, 'rex', { note: 'first cut' });
    assert.equal(idle.changed, false, 'CONTROL: the same mark with no input since it is not recorded');
    await tick();
    await message(at, asAgent('april'), 'I will look at page two tomorrow');
    assert.equal((await rowOf(at)).builtInputAt, lastSaid(at).at, 'premise: april\'s message lit the row');
    const markAt = (await rowOf(at)).builtAt;
    const rowsBefore = builtRows();
    await tick();
    buzzes.length = 0;
    prompts.length = 0;
    const again = await mark(at, 'rex', { note: 'first cut' });
    await settle();
    assert.equal(again.changed, true, 'the same mark after new input was not recorded: ' + JSON.stringify(again));
    assert.equal(mine(buzzes).length, 0, 'the same mark again asked for a ready buzz: ' + JSON.stringify(buzzes));
    assert.equal(mine(prompts).length, 0, 'the same mark again asked for a community prompt: ' + JSON.stringify(prompts));
    assert.equal('delivered' in again, false, 'the same mark again told someone: ' + JSON.stringify(again.delivered));
    assert.equal('summary' in again, false, 'the same mark again said it told someone: ' + JSON.stringify(again.summary));
    const after = await rowOf(at);
    assert.equal('builtInputAt' in after, false, 'the recorded same mark did not clear the field');
    assert.ok(Date.parse(after.builtAt) > Date.parse(markAt), 'builtAt did not move');
    assert.equal(builtRows(), rowsBefore + 1, 'the built row was not written');
    // CONTROL: the same sequence with a CHANGED note is new work, and does tell.
    await tick();
    await message(at, asAgent('april'), 'page two has the old price');
    await tick();
    const changed = await mark(at, 'rex', { note: 'second cut, price fixed' });
    assert.equal(changed.changed, true);
    await settle();
    assert.ok(Array.isArray(changed.delivered) && changed.delivered.length >= 1, 'CONTROL: a changed note told nobody: ' + JSON.stringify(changed));
    assert.equal(mine(buzzes).length, 1, 'CONTROL: a changed note did not ask for the ready buzz');
    assert.equal(mine(prompts).length, 1, 'CONTROL: a changed note did not ask for the community prompt');
    assert.equal('builtInputAt' in (await rowOf(at)), false);
  } finally { phonenotify.happened = realHappened; communitytaskdone.promptOnTaskDoneAsync = realPrompt; }
});

test('the plain list (no view, no state, no all) carries the field on no row: the long list does not pay for it', async () => {
  const at = await fresh();
  await message(at, SCREEN, 'one more thing');
  const body = await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(at.id)}`)).json();
  assert.ok(body.tasks.length >= 1);
  assert.ok(body.tasks.every((t) => !('builtInputAt' in t)));
  // Slice 2: nor the long list as `kosmos task list <project>` asks for it (order=state, every group).
  const ordered = await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(at.id)}&order=state`)).json();
  assert.ok(ordered.tasks.some((t) => t.number === at.n), 'CONTROL: the task is in the ordered list');
  assert.ok(ordered.tasks.every((t) => !('builtInputAt' in t)), 'the ordered long list paid for a transcript read');
});

/* Slice 2: the lists an agent prints. `q` is the query after the project. */
async function listRow(at, q) {
  const body = await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(at.id)}${q}`)).json();
  assert.ok(Array.isArray(body.tasks), JSON.stringify(body));
  return { body, row: body.tasks.find((t) => t.number === at.n && t.projectId === at.id) };
}

test('slice 2: the built list (order=state, state=built) carries the field on a row with new input, and on no other', async () => {
  const at = await fresh();
  const idle = await listRow(at, '&order=state&state=built');
  assert.equal(idle.body.listState, 'built');
  assert.ok(idle.row, 'CONTROL: the built task is in the built list');
  assert.equal('builtInputAt' in idle.row, false, 'a fresh mark already carries the field');
  await message(at, asAgent('rex'), 'the file is in the folder');
  assert.equal('builtInputAt' in (await listRow(at, '&order=state&state=built')).row, false, 'the builder\'s own note read as new input');
  await message(at, SCREEN, 'please also cover the phone');
  const said = lastSaid(at);
  const lit = await listRow(at, '&order=state&state=built');
  assert.equal(lit.row.builtInputAt, said.at);
  assert.equal(lit.row.builtInputAt, (await rowOf(at)).builtInputAt, 'the list and the Tasks view disagree');
  // review 1: `kosmos task files` asks for state=built with no order, prints none of it, and so pays nothing.
  const files = await listRow(at, '&state=built');
  assert.ok(files.row, 'CONTROL: the task is in the files list');
  assert.equal('builtInputAt' in files.row, false, 'task files paid for a transcript read');
  // review 1: --mine --built, with the holder's own token.
  const mine = await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(at.id)}&mine=1&order=state&state=built`, { headers: asAgent('rex') })).json();
  assert.equal(mine.mine, true, JSON.stringify(mine).slice(0, 300));
  assert.equal(mine.tasks.find((t) => t.number === at.n).builtInputAt, said.at);
  // The next mark clears it here as on the Tasks view.
  await tick();
  assert.equal(tasks.setBuilt(at.id, at.n, { by: 'rex', note: 'second cut' }).ok, true);
  assert.equal('builtInputAt' in (await listRow(at, '&order=state&state=built')).row, false, 'a new mark did not clear it on the list');
});

test('slice 2: the across list (all=1, order=state) carries it on a built row, with the last activity from the same read', async () => {
  const at = await fresh();
  const open = await fresh(false);
  await message(open, SCREEN, 'a message on a task nobody marked built');
  await message(at, asAgent('april'), 'the brief changed: two columns now');
  const said = lastSaid(at);
  const built = await (await fetch(`${base}/api/tasks?all=1&order=state&state=built`)).json();
  assert.equal(built.all, true);
  const row = built.tasks.find((t) => t.projectId === at.id && t.number === at.n);
  assert.ok(row, 'CONTROL: the built task is in the across list');
  assert.equal(row.builtInputAt, said.at);
  assert.equal(row.lastActivityAt, said.at, 'the last activity is not the message read for the field');
  const every = await (await fetch(`${base}/api/tasks?all=1&order=state`)).json();
  const plain = every.tasks.find((t) => t.projectId === open.id && t.number === open.n);
  assert.ok(plain, 'CONTROL: the unmarked task is in the across list');
  assert.equal('builtInputAt' in plain, false, 'a task nobody marked built carries the field');
  assert.equal(plain.lastActivityAt, lastSaid(open).at, 'CONTROL: an unmarked row\'s last activity is still read');
  assert.equal(every.tasks.find((t) => t.projectId === at.id && t.number === at.n).builtInputAt, said.at, 'the marked row lost it in the every-group across list');
});

test('slice 2 review 1: a task both held and marked built carries it on the held list; an across row\'s transcript is read once', async () => {
  const at = await fresh();
  tasks.setOnHold(at.id, at.n, true, { viaScreen: true });
  await message(at, SCREEN, 'the paper size changed');
  const said = lastSaid(at);
  const held = await listRow(at, '&order=state&state=held');
  assert.equal(held.body.listState, 'held');
  assert.equal(held.row.builtInputAt, said.at);
  const real = taskchat.read;
  let reads = 0;
  taskchat.read = (pid, n) => { if (pid === at.id && n === at.n) reads++; return real(pid, n); };
  try {
    const across = await (await fetch(`${base}/api/tasks?all=1&order=state&state=held`)).json();
    const row = across.tasks.find((t) => t.projectId === at.id && t.number === at.n);
    assert.equal(row.builtInputAt, said.at);
    assert.equal(row.lastActivityAt, said.at);
    assert.equal(reads, 1, 'the marked row\'s transcript was read ' + reads + ' times for one answer');
  } finally { taskchat.read = real; }
});

test('slice 2 review 3: a mark that does not cover the caller sends no field on its own list', async () => {
  const p = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(p.id, 'rex', board.agents);
  projects.addAgent(p.id, 'april', board.agents);
  const t = tasks.create(p.id, { sentence: 'Two halves' }, board.agents);
  tasks.addPart(p.id, t.number, { sentence: 'the front', who: 'rex' });
  tasks.addPart(p.id, t.number, { sentence: 'the back', who: 'april' });
  assert.equal(tasks.setBuilt(p.id, t.number, { by: 'rex', note: 'my half' }).ok, true);
  await tick();
  const at = { id: p.id, n: t.number };
  await message(at, SCREEN, 'april, yours needs the new logo');
  const q = `${base}/api/tasks?project=${encodeURIComponent(p.id)}&mine=1&order=state`;
  const aprils = (await (await fetch(q, { headers: asAgent('april') })).json()).tasks.find((x) => x.number === t.number);
  assert.ok(aprils, 'CONTROL: april holds it');
  assert.equal(aprils.builtForCaller, false, 'CONTROL: the mark does not cover april: ' + JSON.stringify(aprils).slice(0, 400));
  assert.equal('builtInputAt' in aprils, false, 'the field was sent beside builtForCaller false');
  assert.equal(aprils.lastActivityAt, lastSaid(at).at, 'its last activity is still read');
  const rexs = (await (await fetch(q, { headers: asAgent('rex') })).json()).tasks.find((x) => x.number === t.number);
  assert.equal(rexs.builtInputAt, lastSaid(at).at, 'CONTROL: the marker\'s own row carries it');
});

test('slice 2 review 4: on its own list a caller is not told of its own message, though a later marker\'s mark covers it', async () => {
  const p = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(p.id, 'rex', board.agents);
  projects.addAgent(p.id, 'april', board.agents);
  const t = tasks.create(p.id, { sentence: 'Two halves again' }, board.agents);
  tasks.addPart(p.id, t.number, { sentence: 'the front', who: 'rex' });
  tasks.addPart(p.id, t.number, { sentence: 'the back', who: 'april' });
  assert.equal(tasks.setBuilt(p.id, t.number, { by: 'april', note: 'the back' }).ok, true);
  await tick();
  assert.equal(tasks.setBuilt(p.id, t.number, { by: 'rex', note: 'the front' }).ok, true);
  await tick();
  const at = { id: p.id, n: t.number };
  await message(at, asAgent('april'), 'pushed the fix to the back');
  const said = lastSaid(at);
  assert.equal(said.by, 'april');
  const q = `${base}/api/tasks?project=${encodeURIComponent(p.id)}&mine=1&order=state&state=built`;
  const row = async (who) => (await (await fetch(q, { headers: asAgent(who) })).json()).tasks.find((x) => x.number === t.number);
  const aprils = await row('april');
  assert.ok(aprils, 'CONTROL: the task is on april\'s built list');
  assert.notEqual(aprils.builtForCaller, false, 'CONTROL: the mark covers april');
  assert.equal('builtInputAt' in aprils, false, 'april was told of her own message');
  assert.equal((await row('rex')).builtInputAt, said.at, 'CONTROL: the other holder is told of it');
  assert.equal((await rowOf(at)).builtInputAt, said.at, 'CONTROL: the person\'s Tasks view still shows it');
  // review 5: the same on the lists she reads with her token that are not mine=1 (--built, --all --built); a caller
  // the token does not name (the person's terminal) is told of every message.
  const builtQ = `${base}/api/tasks?project=${encodeURIComponent(p.id)}&order=state&state=built`;
  const one = async (url, headers) => (await (await fetch(url, { headers })).json()).tasks.find((x) => x.projectId === p.id && x.number === t.number);
  assert.equal('builtInputAt' in (await one(builtQ, asAgent('april'))), false, 'april was told of her own message on --built');
  assert.equal('builtInputAt' in (await one(`${base}/api/tasks?all=1&order=state&state=built`, asAgent('april'))), false, 'and on --all --built');
  assert.equal((await one(builtQ, asAgent('rex'))).builtInputAt, said.at, 'CONTROL: rex is told on --built');
  assert.equal((await one(builtQ, {})).builtInputAt, said.at, 'CONTROL: a caller with no token is told');
  await message(at, SCREEN, 'and the spine, please');
  assert.equal((await row('april')).builtInputAt, lastSaid(at).at, 'the person\'s later message did not reach april\'s list');
});

test('slice 2: closing a task takes it off the built list and leaves no field, or mark, on its done row', async () => {
  const done = await fresh();
  await message(done, SCREEN, 'the price on the last page is wrong');
  assert.ok((await listRow(done, '&order=state&state=built')).row.builtInputAt, 'CONTROL: it was set before the close');
  tasks.close(done.id, done.n);
  assert.equal((await listRow(done, '&order=state&state=built')).row, undefined, 'CONTROL: it left the built list');
  const closed = (await listRow(done, '&order=state&state=done')).row;
  assert.ok(closed, 'CONTROL: it is in the done list');
  assert.equal('builtInputAt' in closed, false);
  // review 2: closing drops the mark itself (no builtAt on the closed row), so the list's own closed guard has no
  // state here that reaches it; it is kept as a second guard and is not claimed as tested.
  assert.equal('builtAt' in closed && !!closed.builtAt, false, 'a closed row kept its mark: the closed guard in inputOf now matters and needs a counted read here');
});
