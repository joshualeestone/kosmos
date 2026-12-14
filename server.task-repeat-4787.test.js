'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#4787: the repeat and ran routes through the real server (setup as server.task-built-3951.test.js).
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-repeat-srv-'));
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
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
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

/* kosmos#4787: the repeat and ran routes. An agent on the project sets a rule and records runs by its token; the page
   reads the rule's words and next run off GET /api/tasks; a non-member, an unidentified process, a bad rule and a run on
   a one-off task are each refused with a sentence. */
test('#4787: an agent on the project makes its task repeat, records runs, and the tasks list says the rule and the next run', async () => {
  const n = newTask('Hourly listings check');
  const minted = sendertoken.mint('mona');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly', at: ':15' }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(stored(n).repeat, { every: 'hour', minute: 15 });
  assert.equal(r.json.words, 'every hour at :15');
  r = await post(`/api/project/${projectId}/task/${n}/ran`, { note: 'found 3 new listings' }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stored(n).lastRunBy, 'mona');
  assert.equal(stored(n).lastRunNote, 'found 3 new listings');
  // The agents' plain list carries the words and the next run too (kosmos task list reads it).
  const plain = await (await fetch(base + '/api/tasks?project=' + encodeURIComponent(projectId), { headers: screen })).json();
  assert.equal(plain.tasks.find((t) => t.number === n).repeatWords, 'every hour at :15');
  const list = await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json();
  const row = list.tasks.find((t) => t.number === n);
  assert.equal(row.repeatWords, 'every hour at :15');
  assert.ok(Number.isFinite(row.repeatNextAt) && row.repeatNextAt > Date.now(), 'the next run is in the future');
  assert.equal(new Date(row.repeatNextAt).getMinutes(), 15, 'at :15 local');
  assert.match(row.repeatNextWords, /^(today|tomorrow) at \d{1,2}:15(am|pm)$/, 'the board says the next run in its own time');
});

test('#4787: the person can set a weekly rule and record a run from the screen; clearing stops it', async () => {
  const n = newTask('Weekly report');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'mon', at: '09:30' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.words, 'every Monday at 9:30am');
  r = await post(`/api/project/${projectId}/task/${n}/ran`, {}, screen);
  assert.equal(r.status, 200);
  assert.equal(stored(n).lastRunByPerson, true, 'the person is a flag (review 5)');
  assert.equal('lastRunBy' in stored(n), false);
  const mona = sendertoken.mint('mona');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { clear: true }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 403, 'an agent cannot clear the person\'s rule');
  assert.match(r.json.error, /only they can change it/);
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { clear: true }, screen);
  assert.equal(r.status, 200);
  assert.equal('repeat' in stored(n), false);
});

test('#4787: refusals: a bad rule (400), a run on a one-off task (400), a non-member agent (403), an unidentified process (403)', async () => {
  const n = newTask('One-off');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '9am' }, screen);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /HH:MM/);
  r = await post(`/api/project/${projectId}/task/${n}/ran`, {}, screen);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /does not repeat/);
  const zed = sendertoken.mint('zed');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' }, { 'x-kosmos-agent-token': zed.token });
  assert.equal(r.status, 403, 'zed is not on the project');
  /* kosmos#5752 slice 2: the refusal names its fix, for a rule and for a run (a scheduled run by a non-member). */
  const fix = "that agent is not on this project, so it cannot change its tasks; ask the person to add this agent with the + beside Members on the project's page, then run the same command again";
  assert.equal(r.json.error, fix);
  r = await post(`/api/project/${projectId}/task/${n}/ran`, { note: 'a scheduled run' }, { 'x-kosmos-agent-token': zed.token });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, fix);
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' });   // a process with no token and no pane
  assert.equal(r.status, 403);
  assert.match(r.json.error, /could not tell which agent/);
  assert.equal('repeat' in stored(n), false, 'no refusal stored anything');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' }, screen);
  assert.equal(r.status, 200, 'CONTROL: the same rule from the screen is accepted');
});

test('#4787 review 3: an agent cannot close a task the person set to repeat; the person can (control)', async () => {
  const n = newTask('Morning digest');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '07:00' }, screen);
  assert.equal(r.status, 200);
  const mona = sendertoken.mint('mona');
  r = await post(`/api/project/${projectId}/task/${n}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /only they can close it/);
  assert.ok(stored(n).repeat, 'still repeating');
  r = await post(`/api/project/${projectId}/task/${n}/close`, {}, screen);
  assert.equal(r.status, 200, 'CONTROL: the person closes it');
  assert.equal('repeat' in stored(n), false);
});

test('#4787 review 4: an agent may close a non-last part of the person\'s repeating task, but not the last one', async () => {
  const n = newTask('Weekly sweep');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'fri', at: '16:00' }, screen);
  assert.equal(r.status, 200);
  tasks.addPart(projectId, n, { sentence: 'second half', who: 'mona' });
  const parts = tasks.partsOf(stored(n));
  assert.equal(parts.length, 2, 'precondition: two parts');
  const mona = sendertoken.mint('mona');
  r = await post(`/api/project/${projectId}/task/${n}/part/${parts[0].id}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, 'a part that leaves another open is just work: allowed ' + JSON.stringify(r.json));
  r = await post(`/api/project/${projectId}/task/${n}/part/${parts[1].id}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 409, 'closing the last part would end the person\'s rule');
  assert.ok(stored(n).repeat);
});

test('#4787 review 5: a process closing part "01" is the same part 1: the last-part refusal still holds', async () => {
  const n = newTask('Daily backup check');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '06:00' }, screen);
  assert.equal(r.status, 200);
  const parts = tasks.partsOf(stored(n));
  const mona = sendertoken.mint('mona');
  r = await post(`/api/project/${projectId}/task/${n}/part/0${parts[0].id}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 409);
  assert.ok(stored(n).repeat);
});

test('#4787 slice 1b: the projects list (what the task page reads) carries the board\'s repeat words; a one-off task carries none (control)', async () => {
  const n = newTask('Morning numbers');
  const plain = newTask('One-off');
  const r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'day', at: '08:15' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const res = await fetch(base + '/api/projects', { headers: screen });
  assert.equal(res.status, 200);
  const all = await res.json();
  const list = Array.isArray(all) ? all : all.projects;
  const p = list.find((x) => x.id === projectId);
  const t = p.tasks.find((x) => Number(x.number) === Number(n));
  assert.equal(t.repeatWords, 'every day at 8:15am');
  assert.match(t.repeatNextWords, /8:15am/);
  assert.ok(Number.isFinite(t.repeatNextAt));
  const o = p.tasks.find((x) => Number(x.number) === Number(plain));
  assert.equal('repeatWords' in o, false, 'CONTROL: a task with no rule gets no repeat words');
});

test('#4787 slice 3: the reviewer rides the repeat route: an agent names an agent, only the screen names the person, and a person-reviewed miss is in Needs Your Decision', async () => {
  const n = newTask('Daily digest');
  const mona = sendertoken.mint('mona');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '09:00', reviewer: 'fixture' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stored(n).repeatReviewer, 'fixture');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'me' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 403, 'an agent cannot name the person');
  assert.match(r.json.error, /only the person/);
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'zed' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 400, 'zed is not on the project');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'me' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stored(n).repeatReviewerPerson, true);
  assert.deepEqual(stored(n).repeat, { every: 'day', at: '09:00' }, 'the reviewer alone leaves the rule as it is');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, {}, screen);
  assert.equal(r.status, 400, 'neither a rule nor a reviewer: refused, nothing changed');
  // A miss: rule and reviewer two days back, no run since. The Tasks route puts it in Needs Your Decision.
  const ago = new Date(Date.now() - 2 * 86400000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, repeatReviewerSetAt: ago } : t)) }));
  const list = await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json();
  const row = list.tasks.find((t) => t.number === n);
  assert.ok(row.repeatMissed >= 1, 'precondition: a run is missed');
  assert.equal(row.waitingOnPerson, true);
  assert.equal(row.state, 'decision');
  // CONTROL: the same miss with an agent reviewer is not on the person.
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'fixture' }, screen);
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, repeatReviewerSetAt: ago } : t)) }));
  const list2 = await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json();
  assert.notEqual(list2.tasks.find((t) => t.number === n).state, 'decision');
});

test('#4787 slice 3 review 1: a rule sent with a refused reviewer leaves the rule as it was; a held person-reviewed miss stays On hold', async () => {
  const n = newTask('Weekly sweep');
  const mona = sendertoken.mint('mona');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '08:00' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200);
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'mon', at: '09:00', reviewer: 'bobb' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 400);
  assert.deepEqual(stored(n).repeat, { every: 'day', at: '08:00' }, 'nothing half-applied');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'mon', at: '09:00', reviewer: 'fixture' }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, 'CONTROL: a good reviewer with the rule takes both');
  assert.equal(stored(n).repeat.every, 'week');
  // Held: the person reviews it and a run is missed, but parking it means not now.
  await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'me' }, screen);
  const ago = new Date(Date.now() - 15 * 86400000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, repeatReviewerSetAt: ago } : t)) }));
  const before = (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  assert.equal(before.state, 'decision', 'precondition');
  tasks.setOnHold(projectId, n, true, { viaScreen: true });
  const after = (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  assert.equal(after.state, 'held');
});

test('#4787 slice 3 review 2: a rule and reviewer for a task that does not exist answers 404, as the rule alone does', async () => {
  const r = await post(`/api/project/${projectId}/task/99999/repeat`, { every: 'daily', at: '09:00', reviewer: 'fixture' }, screen);
  assert.equal(r.status, 404, JSON.stringify(r.json));
});

test('#4787 slice 3 review 3: a time or day sent without a frequency is refused, not dropped', async () => {
  const n = newTask('Time without frequency');
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '08:00' }, screen);
  const r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'fixture', at: '10:00' }, screen);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /goes with how often/);
  assert.equal(stored(n).repeatReviewer, undefined, 'nothing applied');
});

test('#4787 slice 3 review 4: a process stopping a task whose reviewer the person chose is refused with 403', async () => {
  const n = newTask('Person-reviewed');
  const mona = sendertoken.mint('mona');
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '09:00' }, { 'x-kosmos-agent-token': mona.token });
  await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'me' }, screen);
  const r = await post(`/api/project/${projectId}/task/${n}/repeat`, { clear: true }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 403);
  assert.match(r.json.error, /only they can stop it repeating/);
});

test('#4787 slice 3 review 6: a process cannot close a task whose reviewer the person chose (it would drop the choice)', async () => {
  const n = newTask('Close guard');
  const mona = sendertoken.mint('mona');
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '09:00' }, { 'x-kosmos-agent-token': mona.token });
  let r = await post(`/api/project/${projectId}/task/${n}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, 'CONTROL: an agent may close a task whose rule it set and whose reviewer nobody chose: ' + JSON.stringify(r.json));
  const m = newTask('Close guard 2');
  await post(`/api/project/${projectId}/task/${m}/repeat`, { every: 'daily', at: '09:00' }, { 'x-kosmos-agent-token': mona.token });
  await post(`/api/project/${projectId}/task/${m}/repeat`, { reviewer: 'fixture' }, screen);
  r = await post(`/api/project/${projectId}/task/${m}/close`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(stored(m).repeatReviewer, 'fixture');
});

/* kosmos#5752: twice a day through the route, the form both CLIs and the screen send (`at` as one comma list). */
test('#5752: an agent sets a twice-daily rule with --at 09:00,21:00, records a run, and a bad time in the list is refused', async () => {
  const n = newTask('Twice-daily price check');
  const minted = sendertoken.mint('mona');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '21:00, 09:00' }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(stored(n).repeat, { every: 'day', at: ['09:00', '21:00'] }, 'stored sorted, as a list');
  assert.equal(r.json.words, 'every day at 9am and 9pm');
  r = await post(`/api/project/${projectId}/task/${n}/ran`, { note: 'prices unchanged', unchanged: true }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(stored(n).lastRunAt, 'the run is recorded');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at: '09:00,25:00' }, { 'x-kosmos-agent-token': minted.token });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /HH:MM/);
  assert.deepEqual(stored(n).repeat, { every: 'day', at: ['09:00', '21:00'] }, 'a refused rule leaves the stored one');
});

/* kosmos#5752 slice 2: every refusal for an agent acting on a project it is not on names the fix, one arm per site. */
test('#5752 slice 2: a non-member agent is told how to be added, on each of its own task writes (the reads: server.agent-reads-4491.test.js)', async () => {
  const n = newTask('A scheduled check');
  const zed = { 'x-kosmos-agent-token': sendertoken.mint('zed').token };
  const fix = "; ask the person to add this agent with the + beside Members on the project's page, then run the same command again";
  const arms = [
    ['add a task (the shared helper)', () => post(`/api/project/${projectId}/tasks`, { sentence: 'not mine' }, zed), 'add tasks to it'],
    ['the built mark', () => post(`/api/project/${projectId}/task/${n}/built`, { note: '1 met.' }, zed), 'mark its tasks'],
    ['a task message', () => post(`/api/project/${projectId}/task/${n}/message`, { text: 'hello' }, zed), 'write in its tasks'],
    ['record a run', () => post(`/api/project/${projectId}/task/${n}/ran`, {}, zed), 'change its tasks'],
  ];
  for (const [what, call, verb] of arms) {
    const r = await call();
    assert.equal(r.status, 403, what + ': ' + JSON.stringify(r.json));
    assert.equal(r.json && r.json.error, 'that agent is not on this project, so it cannot ' + verb + fix, what);
  }
  // Round 1: its own role on the project, and its post into the project's room (the `kosmos post` path).
  let r = await post(`/api/project/${projectId}/role`, { role: 'checker' }, zed);
  assert.equal(r.status, 403, 'role: ' + JSON.stringify(r.json));
  assert.equal(r.json.error, 'that agent is not on this project' + fix, 'role');
  r = await post('/api/project/' + projectId + '/role', { role: 'checker', name: 'zed' }, screen);
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'that agent is not on this project', 'CONTROL: the person setting a role is not told to add anyone');
  // CONTROL: a member's own run is not refused, so the arms above are about membership, not the request.
  const mona = { 'x-kosmos-agent-token': sendertoken.mint('mona').token };
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' }, mona);
  assert.equal((await post(`/api/project/${projectId}/task/${n}/ran`, {}, mona)).status, 200);
});

/* kosmos#5752 slice 3: a refused task write is also a row in the project's room, so the person sees it and can add the
   agent from there. */
test('#5752 slice 3: a non-member\'s refused task writes are room rows saying what it tried, offering the add, once each', async () => {
  /* Its own project, so earlier tests' refusals by zed (logged in the same window) are not in its room. */
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('zed', { state: 'idle' }), fleet.agent('fixture', { state: 'idle' })]).agents;
  const own = projects.create({ name: 'Gamma' });
  projects.addAgent(own.id, 'mona', roster);
  const projectId = own.id;
  const n = tasks.create(projectId, { sentence: 'A scheduled check, slice 3', who: 'mona' }).number;
  const zed = { 'x-kosmos-agent-token': sendertoken.mint('zed').token };
  await post(`/api/project/${projectId}/task/${n}/ran`, {}, zed);
  await post(`/api/project/${projectId}/task/${n}/ran`, {}, zed);   // the same refusal again: still one row
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' }, zed);   // same sentence, another doing: its own row
  await post(`/api/project/${projectId}/task/${n}/built`, { note: '1 met.' }, zed);
  await post(`/api/project/${projectId}/task/${n}/message`, { text: 'hello' }, zed);
  await post(`/api/project/${projectId}/tasks`, { sentence: 'not mine' }, zed);
  await post(`/api/project/${projectId}/role`, { role: 'checker' }, zed);
  const res = await fetch(base + `/api/project/${encodeURIComponent(projectId)}/room`, { headers: screen });
  const room = await res.json();
  const rows = (room.rows || room.messages || room).filter((m) => m && m.kind === 'refused' && m.from === 'zed');
  assert.deepEqual(rows.map((m) => [m.doing, m.addable, m.because]), [
    ['record a run of a task', true, 'that agent is not on this project, so it cannot change its tasks'],
  ], 'zed (named by its token) wants in: ONE row with the add, however many writes were refused; the bare sentence, '
    + 'never the agent-directed fix: ' + JSON.stringify(room).slice(0, 300));
  // The agents' own view of the room says what was tried too.
  const text = await (await fetch(base + `/api/project/${encodeURIComponent(projectId)}/room?as=text`, { headers: screen })).text();
  assert.match(text, /zed tried to record a run of a task here and Kosmos stopped it: that agent is not on this project/);
  // A caller named only by its pane (fake tmux ties every pane to `fixture`, not on this project): the row is kept, with
  // no add offered, since a pane claim is advisory (review 1).
  await post(`/api/project/${projectId}/tasks`, { sentence: 'by pane', from_pane: '%9' });
  const pane = (await (await fetch(base + `/api/project/${encodeURIComponent(projectId)}/room`, { headers: screen })).json()).rows
    .filter((m) => m && m.kind === 'refused' && m.from === 'fixture');
  assert.equal(pane.length, 1, 'precondition: the pane caller\'s refusal is a row: ' + JSON.stringify(pane));
  assert.notEqual(pane[0].addable, true, 'no add on a pane claim');
  // Its own role, refused first on another project: "tried to set its role here" (review 1: it read "here here").
  const delta = projects.create({ name: 'Delta' });
  projects.addAgent(delta.id, 'mona', roster);
  await post(`/api/project/${delta.id}/role`, { role: 'checker' }, zed);
  const dtext = await (await fetch(base + `/api/project/${encodeURIComponent(delta.id)}/room?as=text`, { headers: screen })).text();
  assert.match(dtext, /zed tried to set its role here and Kosmos stopped it: that agent is not on this project/);
  assert.doesNotMatch(dtext, /here here/);
  // CONTROL: a member's own run leaves no refused row.
  const mona = { 'x-kosmos-agent-token': sendertoken.mint('mona').token };
  await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'hourly' }, mona);
  await post(`/api/project/${projectId}/task/${n}/ran`, {}, mona);
  const again = await (await fetch(base + `/api/project/${encodeURIComponent(projectId)}/room`, { headers: screen })).json();
  assert.equal((again.rows || again.messages || again).filter((m) => m && m.kind === 'refused' && m.from === 'mona').length, 0);
});

test('#5752 slice 3 review 2: every refused task write logs its own row (a fresh agent per verb, so the one-row rule hides none)', async () => {
  const names = ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', 'z8', 'z9'];
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('zed', { state: 'idle' }), fleet.agent('fixture', { state: 'idle' }),
    ...names.map((n) => fleet.agent(n, { state: 'idle' }))]).agents;
  const own = projects.create({ name: 'Epsilon' });
  projects.addAgent(own.id, 'mona', roster);
  const n = tasks.create(own.id, { sentence: 'Per-verb check', who: 'mona' }).number;
  const tok = (who) => ({ 'x-kosmos-agent-token': sendertoken.mint(who).token });
  const base5 = `/api/project/${own.id}`;
  const calls = [
    ['z1', `${base5}/tasks`, { sentence: 'not mine' }, 'add a task'],
    ['z2', `${base5}/task/${n}/close`, {}, 'close a task'],
    ['z3', `${base5}/task/${n}/reopen`, {}, 'reopen a task'],
    ['z4', `${base5}/task/${n}/done-when`, { doneWhen: 'it ran' }, 'change a task'],
    ['z5', `${base5}/task/${n}/assign`, { who: 'mona' }, 'move a task'],
    ['z6', `${base5}/task/${n}/repeat`, { every: 'hourly' }, 'set how often a task repeats'],
    ['z7', `${base5}/task/${n}/built`, { note: '1 met.' }, 'mark a task built'],
    ['z8', `${base5}/task/${n}/message`, { text: 'hello' }, 'write in a task'],
    ['z9', `${base5}/role`, { role: 'checker' }, 'set its role'],
  ];
  for (const [who, path, body] of calls) await post(path, body, tok(who));
  const rows = (await (await fetch(base + `/api/project/${encodeURIComponent(own.id)}/room`, { headers: screen })).json()).rows
    .filter((m) => m && m.kind === 'refused');
  for (const [who, , , doing] of calls) {
    const r = rows.filter((m) => m.from === who);
    assert.equal(r.length, 1, who + ' (' + doing + ') left no row: ' + JSON.stringify(rows.map((m) => [m.from, m.doing])));
    assert.deepEqual([r[0].doing, r[0].addable], [doing, true], who);
  }
});

test('kosmos#10146: with no reviewer named, a run missed while Kosmos was not running waits on the person (Tasks and the app icon), until it runs', async () => {
  const boardup = require('./engine/boardup');
  const n = newTask('Morning summary');
  const mona = sendertoken.mint('mona');
  /* Its daily time is three hours ago, local, so the latest missed run is always inside the down time below (which ends
     two hours ago), whatever the hour the suite runs at. A fixed 9am failed between about 9:15 and 11am. */
  const three = new Date(Date.now() - 3 * 3600000);
  const at = String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  /* Set 20 hours ago, so exactly ONE run is missed (today's, three hours ago): kosmos#11034 puts two missed in a row on
     the person whatever Kosmos did, and this test is about one. */
  const ago = new Date(Date.now() - 20 * 3600000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago } : t)) }));
  const rowOf = async () => (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  const iconCount = async () => (await (await fetch(base + '/api/status', { headers: screen })).json()).counts.missedForYou;
  // CONTROL: missed, but Kosmos was running the whole time (no down time kept): left to the owner's nudge, as before.
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(), downs: [] }));
  boardup.atStart(Date.now());
  let row = await rowOf();
  assert.equal(row.repeatMissed, 1, 'precondition: exactly one run is missed');
  assert.notEqual(row.state, 'decision', 'a miss while Kosmos ran was put on the person');
  assert.equal('repeatMissedDown' in row, false);
  assert.equal(await iconCount(), 0);
  // Kosmos was not running for three days, back two hours ago (the computer asleep): the same miss now waits on the person.
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(),
    downs: [{ from: new Date(Date.now() - 3 * 86400000).toISOString(), to: new Date(Date.now() - 2 * 3600000).toISOString() }] }));
  boardup.atStart(Date.now());
  row = await rowOf();
  assert.equal(row.waitingOnPerson, true);
  assert.equal(row.state, 'decision', 'a run missed while asleep is not in Needs Your Decision');
  assert.match(row.repeatMissedLine, /Kosmos was not running/);
  assert.equal(row.repeatMissedDown, true, 'the page is not told why it is on the person');
  assert.equal(await iconCount(), 1, 'the app icon does not count it (one item however many runs were missed)');
  // Nobody on it: the page reads it scheduled, never decision, so the row carries no reason and the icon no count.
  const { parts, who } = stored(n);
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, parts: [], who: undefined } : t)) }));
  row = await rowOf();
  assert.notEqual(row.state, 'decision');
  assert.equal('repeatMissedDown' in row, false, 'the reason is sent on a row that is not in Needs Your Decision');
  assert.equal(await iconCount(), 0);
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, parts, who } : t)) }));
  assert.equal((await rowOf()).repeatMissedDown, true, 'CONTROL: someone on it again');
  // A named agent reviewer is told by missedtell instead: not on the person.
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'fixture' }, screen);
  assert.equal(r.status, 200);
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, repeatReviewerSetAt: ago } : t)) }));
  assert.notEqual((await rowOf()).state, 'decision', 'an agent reviewer’s miss was put on the person');
  assert.equal(await iconCount(), 0);
  // No reviewer again, and on hold: nothing.
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatReviewer: undefined, onHold: true } : t)) }));
  assert.equal(await iconCount(), 0, 'a held task was counted');
  // Off hold, then a run: it leaves Needs Your Decision.
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, onHold: undefined } : t)) }));
  assert.equal(await iconCount(), 1, 'CONTROL: off hold it is counted again');
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, lastRunAt: new Date().toISOString() } : t)) }));
  assert.notEqual((await rowOf()).state, 'decision', 'a task that has run since still waits on the person');
  assert.equal(await iconCount(), 0);
});

test('kosmos#11034: with no reviewer named, two runs missed in a row while Kosmos ran wait on the person (Tasks and the app icon); a fresh sleep is the other reason', async () => {
  const boardup = require('./engine/boardup');
  const n = newTask('Weekly digest');
  const mona = sendertoken.mint('mona');
  /* Daily at the local time three hours ago, set 40 hours back: yesterday's (about 27 hours ago) and today's runs are
     missed, and the day before's (about 51) is not, with an hour of room either side for a clock change. */
  const three = new Date(Date.now() - 3 * 3600000);
  const at = String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const ago = new Date(Date.now() - 40 * 3600000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago } : t)) }));
  const rowOf = async () => (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  const iconCount = async () => (await (await fetch(base + '/api/status', { headers: screen })).json()).counts.missedForYou;
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(), downs: [] }));
  boardup.atStart(Date.now());
  let row = await rowOf();
  assert.equal(row.repeatMissed, 2, 'precondition: two runs are missed');
  assert.equal(row.state, 'decision', 'two runs missed in a row are not in Needs Your Decision');
  assert.equal(row.repeatMissedRow, true, 'the page is not told why it is on the person');
  assert.equal('repeatMissedDown' in row, false);
  assert.equal(await iconCount(), 1, 'the app icon does not count it, once');
  // Kosmos was off for three days and came back ten minutes ago: both runs were in that down time. Not this reason,
  // and not yet the other one (its owner has an hour after the wake): neither the row nor the icon.
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(),
    downs: [{ from: new Date(Date.now() - 3 * 86400000).toISOString(), to: new Date(Date.now() - 10 * 60000).toISOString() }] }));
  boardup.atStart(Date.now());
  row = await rowOf();
  assert.notEqual(row.state, 'decision', 'a fresh wake put the runs it missed on the person');
  assert.equal('repeatMissedRow' in row, false);
  assert.equal(await iconCount(), 0);
  // Back two hours ago instead: the sleep's own reason now (the latest run was in it), and only that one.
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(),
    downs: [{ from: new Date(Date.now() - 3 * 86400000).toISOString(), to: new Date(Date.now() - 2 * 3600000).toISOString() }] }));
  boardup.atStart(Date.now());
  row = await rowOf();
  assert.equal(row.state, 'decision');
  assert.equal(row.repeatMissedDown, true);
  assert.equal('repeatMissedRow' in row, false, 'both reasons were sent');
  assert.equal(await iconCount(), 1);
  // A run clears it.
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(), downs: [] }));
  boardup.atStart(Date.now());
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, lastRunAt: new Date().toISOString() } : t)) }));
  assert.notEqual((await rowOf()).state, 'decision');
  assert.equal(await iconCount(), 0);
});

/* kosmos#10696 part 2: saving a weekly rule whose day the title does not name says so once, in the answer, and the task
   list carries the words for the page; an agreeing title says nothing (control). */
test('#10696 part 2: the repeat answer and the task list say when the title names another weekday; control: the same day', async () => {
  const n = newTask('Monday report');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.title_clash, 'The title says Monday, but it repeats on Fridays.');
  const list = await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json();
  assert.equal(list.tasks.find((t) => t.number === n).repeatTitleClash, 'The title says Monday, but it repeats on Fridays.');
  r = await post(`/api/project/${projectId}/task/${n}/ran`, {}, screen);
  assert.equal(r.status, 200);
  assert.equal(r.json.title_clash, undefined, 'a run is not the rule being saved, so it is not said again');
  r = await post(`/api/project/${projectId}/task/${n}/repeat`, { reviewer: 'mona' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.title_clash, undefined, 'review 1: naming a reviewer saves no rule, so it is not said again');
  const ok = newTask('Friday report');
  r = await post(`/api/project/${projectId}/task/${ok}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(r.status, 200);
  assert.equal(r.json.title_clash, undefined, 'control: the title names the rule\'s day');
});

/* kosmos#10972: beside the clash, the repeat answer carries the fixed title and the line that runs it, and the task
   list carries the fix for the page. Two different days named: the clash, but no fix (control). */
test('kosmos#10972: the repeat answer and the task list carry the title fix; control: two days named, no fix', async () => {
  const n = newTask('Monday report');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.title_fix, 'Friday report');
  // Round 3: the person added this task (the page), so its words are not an agent's to change: the line says ask them.
  assert.equal(r.json.title_fix_line, "To fix the title, change it to: Friday report (ask the person: they wrote this title, and the button on the task's page changes it in one step)");
  const byAgent = tasks.create(projectId, { sentence: 'Monday sync', who: 'mona', made: { via: 'process', by: 'mona' } }).number;
  const ra = await post(`/api/project/${projectId}/task/${byAgent}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(ra.status, 200, JSON.stringify(ra.json));
  assert.equal(ra.json.title_fix_line, `To fix the title (in bash, zsh or PowerShell; in cmd.exe, use double quotes in place of the single quotes): kosmos task edit ${projectId} ${byAgent} --title 'Friday sync'`, 'control: an agent\'s words get the command');
  // After the rebase review: a webhook's title is outside text, so its repeat answer says the clash and offers no line.
  const byHook = tasks.create(projectId, { sentence: 'Monday digest', made: { via: 'webhook', by: 'calendar' } }).number;
  const rh = await post(`/api/project/${projectId}/task/${byHook}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(rh.status, 200, JSON.stringify(rh.json));
  assert.ok(rh.json.title_clash, 'a webhook task: the clash is said');
  assert.equal(rh.json.title_fix, undefined);
  assert.equal(rh.json.title_fix_line, undefined, 'but no fix line for its outside words');
  // Task 63: a person's edit to only its detail leaves the webhook's title outside text: still no line.
  const hw = await post(`/api/project/${projectId}/task/${byHook}/text`, { detail: 'notes from the person' }, screen);
  assert.equal(hw.status, 200, JSON.stringify(hw.json));
  const rw = await post(`/api/project/${projectId}/task/${byHook}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(rw.status, 200, JSON.stringify(rw.json));
  assert.ok(rw.json.title_clash, 'the clash is still said');
  assert.equal(rw.json.title_fix_line, undefined, 'a detail-only edit did not make the webhook title the person\'s');
  const list = await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json();
  assert.equal(list.tasks.find((t) => t.number === n).repeatTitleFix, 'Friday report');
  assert.equal(list.tasks.find((t) => t.number === byHook).addedVia, 'webhook', 'precondition: it is a webhook task');
  assert.equal(list.tasks.find((t) => t.number === byHook).textByPerson, true,
    'task 63 precondition: the detail-only edit set textByPerson, so the no-line check above is the case it was written for');
  assert.equal(list.tasks.find((t) => t.number === n).addedVia, 'screen', 'round 3: the task rows carry addedVia, which kosmos task show reads to say ask the person');
  // Round 1: an edit naming the title it was worked out from is refused once that title has changed.
  r = await post(`/api/project/${projectId}/task/${n}/text`, { sentence: 'Friday report', expect_sentence: 'Monday report (old)' }, screen);
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.match(r.json.error, /the title changed since/);
  // The fix is a title edit like any other: through the route the page uses, the clash and the fix are gone.
  r = await post(`/api/project/${projectId}/task/${n}/text`, { sentence: 'Friday report', expect_sentence: 'Monday report' }, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const after = (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  assert.equal(after.repeatTitleClash, undefined);
  assert.equal(after.repeatTitleFix, undefined);
  const two = newTask('Tuesday and Thursday sync');
  r = await post(`/api/project/${projectId}/task/${two}/repeat`, { every: 'weekly', on: 'fri', at: '09:00' }, screen);
  assert.equal(r.status, 200);
  assert.ok(r.json.title_clash, 'control: the clash is said');
  assert.equal(r.json.title_fix, undefined);
  assert.equal(r.json.title_fix_line, undefined);
});

/* kosmos#10696 part 1: the task list (the page) asks about a holder's room post inside a missed run's window. */
test('#10696 part 1: the task list names a holder\'s post in the missed run\'s window; control: before it is posted, it says missed', async () => {
  const store = require('./engine/store');
  const now = Date.now();
  const slotAt = new Date(now - 2 * 3600000);
  const hhmm = String(slotAt.getHours()).padStart(2, '0') + ':' + String(slotAt.getMinutes()).padStart(2, '0');
  const n = newTask('Daily digest');
  const ago = new Date(now - 3 * 86400000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, createdAt: ago,   // born before the post, or the room log drops it (#7185)
    tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeat: { every: 'day', at: hhmm }, repeatSetAt: ago, lastRunAt: new Date(now - 26 * 3600000).toISOString() } : t)) }));
  const rowOf = async () => (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  const before = await rowOf();
  assert.ok(before.repeatMissed >= 1, 'the run is missed');
  assert.equal(before.repeatRunPost, undefined, 'control: no post yet');
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.appendFileSync(log, JSON.stringify({ kind: 'post', id: 'm910696', from: 'mona', project: projectId, to: [], text: 'digest sent', outcomes: {}, at: new Date(slotAt.getTime() + 5 * 60000).toISOString() }) + '\n');
  const after = await rowOf();
  assert.equal(after.repeatRunPost, 'm910696', 'the post is named');
  assert.equal(after.repeatRunPostFrom, 'mona');
});

test('kosmos#10153: "Leave it" is the person\'s: an agent is refused, the screen clears the row and the icon', async () => {
  const boardup = require('./engine/boardup');
  const n = newTask('Evening summary');
  const mona = sendertoken.mint('mona');
  const three = new Date(Date.now() - 3 * 3600000);
  const at = String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0');
  let r = await post(`/api/project/${projectId}/task/${n}/repeat`, { every: 'daily', at }, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const ago = new Date(Date.now() - 2 * 86400000).toISOString();
  projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, repeatReviewer: undefined, repeatReviewerPerson: undefined } : t)) }));
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(),
    downs: [{ from: new Date(Date.now() - 3 * 86400000).toISOString(), to: new Date(Date.now() - 2 * 3600000).toISOString() }] }));
  boardup.atStart(Date.now());
  const rowOf = async () => (await (await fetch(base + '/api/tasks?view=tasks&project=' + encodeURIComponent(projectId), { headers: screen })).json()).tasks.find((t) => t.number === n);
  assert.equal((await rowOf()).state, 'decision', 'precondition: waiting on the person');
  // Review 3: the icon counts it before the leave and not after (another test's task may count too, so the difference).
  const iconCount = async () => (await (await fetch(base + '/api/status', { headers: screen })).json()).counts.missedForYou;
  const before = await iconCount();
  assert.ok(before >= 1, 'precondition: the icon counts it');
  r = await post(`/api/project/${projectId}/task/${n}/missed-leave`, {}, { 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 403, 'an agent cleared what the person is being told');
  r = await post(`/api/project/${projectId}/task/${n}/missed-leave`, {}, { ...screen, 'x-kosmos-agent-token': mona.token });
  assert.equal(r.status, 403, 'an agent token beside the screen\'s own headers is still an agent');
  assert.equal((await rowOf()).state, 'decision');
  r = await post(`/api/project/${projectId}/task/${n}/missed-leave`, {}, screen);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const row = await rowOf();
  assert.notEqual(row.state, 'decision');
  assert.equal('repeatMissedDown' in row, false);
  assert.equal(row.repeatMissed, undefined, 'the row still says the left run was missed (red)');
  assert.equal(await iconCount(), before - 1, 'the icon still counts it');
  r = await post(`/api/project/${projectId}/task/${n}/missed-leave`, {}, screen);
  assert.equal(r.status, 409, 'nothing waiting now');
  r = await post(`/api/project/${projectId}/task/99999/missed-leave`, {}, screen);
  assert.equal(r.status, 404);
});
