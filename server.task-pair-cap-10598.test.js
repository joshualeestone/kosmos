'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10598: two agents on one task stop waking each other with task notes past the direct messages' pair limit
 * (engine/limits.js: the person's per-pair number, on or off), counted per task. A user's report: two blocked agents
 * on one task woke each other all night, about 155 notes an hour each, under the per-agent limit (#9936).
 *
 *   node --test server.task-pair-cap-10598.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskpaircap-'));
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
const limits = require('./engine/limits');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const win32job = require('./engine/win32job');

let base;
let projectId;
let loopTask;
let otherTask;
const tok = {};
test.before(async () => {
  win32job.setRunner(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.', code: 1 }));   // as server.task-msg-valve-768
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install(['amy', 'bob', 'cleo'].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
  const p = projects.create({ name: 'Loop' });
  for (const n of ['amy', 'bob', 'cleo']) projects.addAgent(p.id, n, roster);
  projectId = p.id;
  loopTask = tasks.create(p.id, { sentence: 'A repeating check', who: 'amy' }, roster).number;
  tasks.addPart(p.id, loopTask, { sentence: 'Bob side', who: 'bob' });
  tasks.addPart(p.id, loopTask, { sentence: 'Cleo side', who: 'cleo' });
  otherTask = tasks.create(p.id, { sentence: 'Another task', who: 'amy' }, roster).number;
  tasks.addPart(p.id, otherTask, { sentence: 'Bob side', who: 'bob' });
  for (const n of ['amy', 'bob', 'cleo']) tok[n] = sendertoken.mint(n).token;
});

const say = async (who, task, text, screen = false) => {
  const headers = { 'content-type': 'application/json', ...(screen ? { 'sec-fetch-site': 'same-origin', origin: base } : who ? { 'x-kosmos-agent-token': tok[who] } : {}) };
  const r = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${task}/message`, { method: 'POST', headers, body: JSON.stringify({ text }) });
  assert.equal(r.status, 200, `${who}'s note was refused: ${r.status}`);
  return (await r.json()).delivered;
};
const capped = (delivered, agent) => {
  const d = delivered.find((x) => x.agent === agent);
  assert.ok(d, `${agent} is missing from delivered`);
  return / is held on this task: /.test(String(d.because || ''));
};

// The tests share one project and task, in order: the second and third read what the first left on it.
test('two agents on one task stop waking each other past the pair limit; a third assignee, the person and another task are not held', async () => {
  const cap = limits.caps().pairPerWindow;
  assert.equal(cap, limits.DEFAULTS.perHour, 'the person has not set a limit here, so the default applies');
  // Up to the limit, each note reaches the other, worded differently each time as in the report.
  for (let i = 1; i <= cap; i += 1) {
    const from = i % 2 ? 'amy' : 'bob';
    const to = i % 2 ? 'bob' : 'amy';
    assert.equal(capped(await say(from, loopTask, `still blocked, check ${i}`), to), false, `note ${i} from ${from} did not reach ${to}`);
  }
  // One past it: not typed into the other, told why, and still on the task for the person.
  const over = await say('amy', loopTask, 'still blocked, one more');
  assert.equal(capped(over, 'bob'), true, 'the note past the limit still woke bob');
  // Held means not typed: bob has one entry, the hold, and no delivery after it.
  assert.equal(over.filter((x) => x.agent === 'bob').length, 1, 'the held note was also delivered to bob');
  const toBob = over.find((x) => x.agent === 'bob');
  assert.equal(toBob.state, 'could_not');
  assert.match(toBob.because, new RegExp(`^bob is held on this task: you and bob have answered each other more than ${cap} times on it in the last hour, so this one stays on the task for the person\\.`));
  const kept = require('./engine/taskchat').read(projectId, loopTask).filter((r) => r.kind === 'said' && r.text === 'still blocked, one more');
  assert.equal(kept.length, 1, 'the held note is not on the task');
  // The other way round too.
  assert.equal(capped(await say('bob', loopTask, 'still blocked from my side'), 'amy'), true, 'bob still woke amy');
  // A third assignee is a different pair, both ways, however long the loop runs (the report's case: the loop must not
  // silence a quiet colleague). Run the loop on well past the limit first.
  let lastLoop = [];
  for (let i = 0; i < cap; i += 1) lastLoop = await say(i % 2 ? 'bob' : 'amy', loopTask, `looping on, ${i}`);
  assert.equal(capped(lastLoop, 'cleo'), false, 'cleo, a third assignee, was held by the looping pair');
  const fromCleo = await say('cleo', loopTask, 'one question from cleo');
  assert.equal(capped(fromCleo, 'amy') || capped(fromCleo, 'bob'), false, 'cleo could not wake the looping pair');
  const toCleo = await say('amy', loopTask, 'amy answers cleo');
  assert.equal(capped(toCleo, 'cleo'), false, 'a looping agent could not answer cleo');
  assert.equal(capped(toCleo, 'bob'), true, 'the loop reopened after a third agent spoke');
  // The person is never held, and the person's notes count for no pair.
  const person = await say(null, loopTask, 'from the person', true);
  assert.equal(capped(person, 'amy') || capped(person, 'bob'), false, 'the person was held');
  // A sender nobody could name (no token, no screen) is no pair, so is not held either.
  const unnamed = await say(null, loopTask, 'from a terminal');
  assert.equal(capped(unnamed, 'amy') || capped(unnamed, 'bob'), false, 'a sender nobody could name was held');
  // Per task: the same two on another task still reach each other.
  assert.equal(capped(await say('amy', otherTask, 'on the other task'), 'bob'), false, 'the limit on one task held another');
  // One agent writing alone, well past the limit, is not a pair answering each other (the per-agent limit covers it).
  for (let i = 0; i <= cap + 2; i += 1) {
    assert.equal(capped(await say('amy', otherTask, `progress ${i}`), 'bob'), false, `amy writing alone was held at note ${i}`);
  }
});

test('with the limit turned off, the pair is not held (the same setting as direct messages)', async () => {
  const before = limits.read();
  limits.write({ on: false, perHour: before.perHour });
  try {
    assert.equal(capped(await say('amy', loopTask, 'with the limit off'), 'bob'), false, 'the pair was held with the limit off');
  } finally {
    limits.write({ on: before.on, perHour: before.perHour });
  }
  assert.equal(capped(await say('amy', loopTask, 'with the limit back on'), 'bob'), true, 'the limit did not come back');
});

test('pairSaidCounts counts each pair\'s turns on that task only, none of the person\'s or an unnamed sender\'s notes', () => {
  const since = Date.now() - limits.caps().windowMs;
  const counts = tasks.pairSaidCounts(projectId, loopTask, 'amy', ['bob', 'cleo'], since);
  const rows = require('./engine/taskchat').read(projectId, loopTask).filter((r) => r.kind === 'said');
  // Worked out independently here: the pair's notes in order, a run by one writer counting once.
  const turns = (a, b) => {
    let n = 0;
    let last = null;
    for (const r of rows) {
      if (r.person === true || (r.by !== a && r.by !== b)) continue;
      if (r.by !== last) n += 1;
      last = r.by;
    }
    return n;
  };
  assert.equal(counts.get('bob'), turns('amy', 'bob'));
  assert.equal(counts.get('cleo'), turns('amy', 'cleo'));
  assert.ok(counts.get('bob') > limits.caps().pairPerWindow && counts.get('cleo') <= 3, `bob ${counts.get('bob')}, cleo ${counts.get('cleo')}: the fixture does not have the loop and the quiet third agent`);
  assert.ok(rows.some((r) => r.person === true), 'the fixture has no note from the person, so this proves nothing about them');
  assert.ok(rows.some((r) => r.person !== true && !r.by), 'the fixture has no unnamed note, so this proves nothing about one');
  assert.equal(tasks.pairSaidCounts(projectId, loopTask, 'amy', ['bob'], Date.now() + 60000).get('bob'), 0, 'a note older than the window was counted');
  assert.equal(tasks.pairSaidCounts(projectId, loopTask, '', ['bob'], since).get('bob'), 0, 'a sender with no name was counted');
});

test.after(() => { win32job.setRunner(null); try { server.close(); } catch { /* already down */ } });
