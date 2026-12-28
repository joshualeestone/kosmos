'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11899: `kosmos task message --to <agent> --due <when>` asks the named agents to answer by then: each gets an ask in
 * its own reminders (engine/reminders.js addAsk). Driven from both CLIs against a real board, and at the route. Controls:
 * without --due nothing is set; a bad --due, one without --to, and a past time record nothing.
 *
 * Setup follows cli.task-message-noreply-11665.test.js.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-message-due-11899.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskdue-'));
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
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let projectId;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'DueAsk' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara', 'otto'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  try { board.restore(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const token = (name) => sendertoken.mint(name).token;
async function win(argv, agentToken = null) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, text: out.concat(err).join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, agentToken = '') {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: agentToken };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, text: (stdout || '') + (stderr || '') });
    });
  });
}
const CLIS = [['Windows', win], ['Mac', mac]].filter(([label]) => !(label === 'Mac' && SKIP_POSIX_SHELL));

const reminders = require('./engine/reminders');
test.beforeEach(() => { fs.rmSync(reminders.fileFor(), { force: true }); });   // each test's asks start from none (MAX_ASKS_FROM)
const said = (n) => taskchat.read(projectId, n).filter((x) => x.kind === 'said');
const make = (label) => tasks.create(projectId, { sentence: 'Due ' + label, who: 'otto' }).number;
const asksFor = (name, n) => reminders.listFor(name).filter((r) => r.ask && r.ask.task === n);

for (const [label, run] of CLIS) {
  test(`kosmos#11899 ${label}: --to otto --due 30m records the message and sets otto one ask; the sender none`, async () => {
    const n = make(label + ' ok');
    const before = Date.now();
    const r = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due', '30m', 'post the script path'], token('mara'));
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Kosmos reminds otto at \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(this computer's clock\) unless they write in this task first\./, r.text);
    const a = asksFor('otto', n);
    assert.equal(a.length, 1, JSON.stringify(reminders.listFor('otto')));
    assert.deepEqual(a[0].ask, { from: 'mara', project: projectId, task: n });
    const due = Date.parse(a[0].at) - before;
    assert.ok(due > 29 * 60e3 && due < 31 * 60e3, 'due in about 30 minutes: ' + due);
    assert.deepEqual(asksFor('mara', n), []);
    assert.equal(said(n).at(-1).text, 'post the script path');
  });

  test(`kosmos#11899 ${label}: --due with no --to, and a bad --due, are refused and record nothing`, async () => {
    const n = make(label + ' refused');
    const none = await run(['task', 'message', projectId, String(n), '--due', '30m', 'hello'], token('mara'));
    assert.equal(none.code, 2, none.text);
    assert.match(none.text, /--due asks the agents you name with --to/);
    const bad = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due', 'soon', 'hello'], token('mara'));
    assert.equal(bad.code, 2, bad.text);
    assert.match(bad.text, /--due needs a time like 30m/);
    assert.equal(said(n).length, 0, 'a refused message was recorded');
    assert.deepEqual(asksFor('otto', n), []);
  });

  test(`kosmos#11899 ${label}: --due takes a date and time of day, on this computer's clock`, async () => {
    const n = make(label + ' date');
    const t = new Date(Date.now() + 3 * 3600e3);
    const p2 = (v) => String(v).padStart(2, '0');
    const local = t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + 'T' + p2(t.getHours()) + ':' + p2(t.getMinutes());
    const r = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due', local, 'by then please'], token('mara'));
    assert.equal(r.code, 0, r.text);
    const a = asksFor('otto', n);
    assert.equal(a.length, 1, JSON.stringify(reminders.listFor('otto')));
    const at = new Date(a[0].at);
    assert.equal(at.getHours() + ':' + at.getMinutes(), t.getHours() + ':' + t.getMinutes());
  });

  test(`kosmos#11899 ${label}: --due twice and --due=30m are refused; after -- it is a word`, async () => {
    const n = make(label + ' shapes');
    const twice = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due', '30m', '--due', '2h', 'hello'], token('mara'));
    assert.equal(twice.code, 2, twice.text);
    assert.match(twice.text, /Give --due once/);
    const eq = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due=30m', 'hello'], token('mara'));
    assert.equal(eq.code, 2, eq.text);
    assert.match(eq.text, /Write it as --due <when>, with a space\./);
    assert.equal(said(n).length, 0, 'a refused message was recorded');
    const word = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--', '--due', '30m'], token('mara'));
    assert.equal(word.code, 0, word.text);
    assert.equal(said(n).at(-1).text, '--due 30m');
    assert.deepEqual(asksFor('otto', n), []);
  });

  // kosmos#11944: --due with --no-reply is an argument refusal like the others, so it exits 2 from the CLI (its own
  // sentence, "Nothing was sent.") instead of 1 from the board's 400 ("that message was not recorded"). Both spellings.
  test(`kosmos#11944 ${label}: --due with --no-reply exits 2 from the CLI, leading or among the options, and records nothing`, async () => {
    const n = make(label + ' noreply');
    const lead = await run(['task', 'message', '--no-reply', projectId, String(n), '--to', 'otto', '--due', '30m', 'hello'], token('mara'));
    assert.equal(lead.code, 2, lead.text);
    assert.match(lead.text, /--due asks for an answer and --no-reply says none is needed, so use one or the other\. Nothing was sent\./);
    assert.doesNotMatch(lead.text, /not recorded/, 'refused by the board, not the CLI');
    const among = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--due', '30m', '--no-reply', 'hello'], token('mara'));
    assert.equal(among.code, 2, among.text);
    assert.match(among.text, /Nothing was sent\./);
    assert.doesNotMatch(among.text, /not recorded/, 'refused by the board, not the CLI');
    assert.equal(said(n).length, 0, 'a refused message was recorded');
    assert.deepEqual(asksFor('otto', n), []);
    // Control: --no-reply alone still sends.
    const fyi = await run(['task', 'message', projectId, String(n), '--to', 'otto', '--no-reply', 'fyi only'], token('mara'));
    assert.equal(fyi.code, 0, fyi.text);
    assert.equal(said(n).at(-1).text, 'fyi only');
  });

  test(`kosmos#11899 ${label} control: the same message without --due sets no ask`, async () => {
    const n = make(label + ' control');
    const r = await run(['task', 'message', projectId, String(n), '--to', 'otto', 'post the script path'], token('mara'));
    assert.equal(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /reminds/);
    assert.deepEqual(asksFor('otto', n), []);
  });
}

const post = (n, body) => fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${n}/message`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('mara') }, body: JSON.stringify(body),
});
test('kosmos#11899 route: a past due time is refused before anything is recorded', async () => {
  const n = make('route past');
  const res = await post(n, { text: 'late', to: ['otto'], due: { at: '2020-01-01T00:00Z' } });
  const json = await res.json();
  assert.equal(res.status, 400, JSON.stringify(json));
  assert.match(json.error, /^the due time: that time has already passed, so that message was not recorded/);
  assert.equal(said(n).length, 0);
  assert.deepEqual(asksFor('otto', n), []);
});

test('kosmos#11899 route: a due time with reply_expected false is refused before anything is recorded', async () => {
  const n = make('route noreply');
  const res = await post(n, { text: 'fyi', to: ['otto'], due: { in: '30m' }, reply_expected: false });
  const json = await res.json();
  assert.equal(res.status, 400, JSON.stringify(json));
  assert.match(json.error, /--no-reply says none is needed/);
  assert.equal(said(n).length, 0);
  assert.deepEqual(asksFor('otto', n), []);
});

test('kosmos#11899 route: a project that holds the agent by key keeps the ask under the running agent\'s own name', async () => {
  const other = projects.create({ name: 'DueAskKeyed' }).id;
  projects.mutate(other, (p) => ({ ...p, agents: ['mara', 'Otto'] }));
  const n = tasks.create(other, { sentence: 'Due keyed', who: 'mara' }).number;
  const res = await fetch(`${base}/api/project/${encodeURIComponent(other)}/task/${n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('mara') },
    body: JSON.stringify({ text: 'keyed', to: ['Otto'], due: { in: '30m' } }),
  });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.equal(reminders.listFor('otto').filter((r) => r.ask && r.ask.project === other).length, 1, JSON.stringify(reminders.listFor('otto')));
  assert.deepEqual(reminders.listFor('Otto').filter((r) => r.ask && r.ask.project === other), []);
});

test('kosmos#11899 the sweep\'s answered check: not answered until the asked agent writes in the task, then answered', async () => {
  const { _askAnsweredForTest: askAnswered } = require('./server');
  assert.match(fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), /^\s*answered: askAnswered,/m, 'the reminders sweep in start() passes askAnswered');
  const n = make('answered');
  const set = await post(n, { text: 'answer me', to: ['otto'], due: { in: '30m' } });
  assert.equal(set.status, 200, await set.text());
  const ask = asksFor('otto', n)[0];
  assert.ok(ask, 'an ask was set');
  assert.equal(askAnswered('otto', ask), false, 'answered before otto wrote');
  const reply = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('otto') }, body: JSON.stringify({ text: 'here it is' }),
  });
  assert.equal(reply.status, 200, await reply.text());
  assert.equal(askAnswered('otto', ask), true, 'not answered after otto wrote');
  assert.equal(askAnswered('mara', ask), false, 'the sender\'s own words answered the ask');
});

test('kosmos#11899 route: an agent that is not running is still asked under a key-form name, and refused under any other; the message is recorded', async () => {
  const other = projects.create({ name: 'DueAskGhost' }).id;
  projects.mutate(other, (p) => ({ ...p, agents: ['mara', 'ghost', 'Spook'] }));
  const n = tasks.create(other, { sentence: 'Due ghost', who: 'mara' }).number;
  const res = await fetch(`${base}/api/project/${encodeURIComponent(other)}/task/${n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('mara') },
    body: JSON.stringify({ text: 'hello', to: ['ghost', 'Spook'], due: { in: '30m' } }),
  });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.match(json.summary, /Kosmos reminds ghost at /);
  assert.equal(reminders.listFor('ghost').filter((r) => r.ask && r.ask.project === other).length, 1);
  assert.match(json.summary, /Spook will not be reminded: it is not running on this computer, and Kosmos needs its running name to remind it\./);
  assert.deepEqual(reminders.listFor('Spook'), []);
  assert.equal(taskchat.read(other, n).filter((x) => x.kind === 'said').length, 1);
});

test('kosmos#11899 route: naming only yourself with a due time says nobody will be reminded', async () => {
  const n = make('self only');
  const res = await post(n, { text: 'note to self', to: ['mara'], due: { in: '30m' } });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.match(json.summary, /Nobody will be reminded: the only agent named is you\./);
  assert.deepEqual(asksFor('mara', n), []);
});

/* The typed text, as cli.task-message-noreply-11665.test.js reads it: set-buffer chunks up to each Enter. */
function pastedMessages(calls) {
  const msgs = [];
  let cur = '';
  let has = false;
  for (const a of calls) {
    if (a[0] === 'set-buffer') { cur += a[a.length - 1]; has = true; }
    else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && has) { msgs.push(cur); cur = ''; has = false; }
  }
  if (has) msgs.push(cur);
  return msgs;
}
async function typedFor(n, body) {
  const sends = [];
  try {
    chat.setRunner((args) => {
      sends.push(args);
      if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
      return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    });
    chat.setDryRun(false);
    const res = await post(n, body);
    const json = await res.json();
    assert.equal(res.status, 200, JSON.stringify(json));
    return { json, typed: pastedMessages(sends) };
  } finally {
    chat.resetForTests();
  }
}

test('kosmos#11899 route: the asked agent\'s line says when to answer by; without a due time it does not', async () => {
  const n = make('typed due');
  const { typed } = await typedFor(n, { text: 'post the path', to: ['otto'], due: { in: '30m' } });
  assert.equal(typed.length, 1, JSON.stringify(typed));
  const at = new Date(asksFor('otto', n)[0].at);
  const p2 = (v) => String(v).padStart(2, '0');
  const words = at.getFullYear() + '-' + p2(at.getMonth() + 1) + '-' + p2(at.getDate()) + ' ' + p2(at.getHours()) + ':' + p2(at.getMinutes());
  assert.ok(typed[0].includes(' Answer by ' + words + ' (this computer\'s clock).'), typed[0]);
  const c = make('typed control');
  const control = await typedFor(c, { text: 'post the path', to: ['otto'] });
  assert.equal(control.typed.length, 1);
  assert.doesNotMatch(control.typed[0], /Answer by/);
});

test('kosmos#11899 route: an agent switched off in this project is not asked, and the answer says so', async () => {
  const other = projects.create({ name: 'DueAskOff' }).id;
  projects.mutate(other, (p) => ({ ...p, agents: ['mara', 'otto'], swarmOff: ['otto'] }));
  const n = tasks.create(other, { sentence: 'Due off', who: 'mara' }).number;
  const res = await fetch(`${base}/api/project/${encodeURIComponent(other)}/task/${n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('mara') },
    body: JSON.stringify({ text: 'hello', to: ['otto'], due: { in: '30m' } }),
  });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.match(json.summary, /otto will not be reminded: it is switched off in this project\./);
  assert.deepEqual(reminders.listFor('otto').filter((r) => r.ask && r.ask.project === other), []);
});

test('kosmos#11899 route: an agent held by the pair limit on this task is not asked, and the answer says so', async () => {
  const limits = require('./engine/limits');
  const was = limits.read();
  try {
    assert.equal(limits.write({ on: true, perHour: 10 }).ok, true);
    const n = make('pair');
    for (let i = 0; i < 12; i += 1) {
      tasks.say(projectId, n, 'turn ' + i, { by: 'mara' });
      tasks.say(projectId, n, 'turn ' + i, { by: 'otto' });
    }
    const res = await post(n, { text: 'and again', to: ['otto'], due: { in: '30m' } });
    const json = await res.json();
    assert.equal(res.status, 200, JSON.stringify(json));
    assert.match(json.summary, /otto will not be reminded: it is held on this task by the limit on two agents answering each other\./, json.summary);
    assert.deepEqual(asksFor('otto', n), []);
  } finally {
    limits.write({ on: was.on, perHour: was.perHour });
  }
});

test('kosmos#11899 route: past the per-asker limit, an ask the agent has answered makes room for the next', async () => {
  const ns = [];
  for (let i = 0; i < reminders.MAX_ASKS_FROM; i += 1) {
    const n = make('cap ' + i);
    ns.push(n);
    const res = await post(n, { text: 'q' + i, to: ['otto'], due: { in: '30m' } });
    assert.equal(res.status, 200, await res.text());
  }
  const n = make('cap over');
  const over = await (await post(n, { text: 'one more', to: ['otto'], due: { in: '30m' } })).json();
  assert.match(over.summary, /otto will not be reminded: otto already has 5 asks from mara waiting\./, over.summary);
  const reply = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${ns[0]}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token('otto') }, body: JSON.stringify({ text: 'answered' }),
  });
  assert.equal(reply.status, 200, await reply.text());
  const again = await (await post(n, { text: 'one more', to: ['otto'], due: { in: '30m' } })).json();
  assert.match(again.summary, /Kosmos reminds otto at /, again.summary);
  assert.deepEqual(asksFor('otto', ns[0]), [], 'the answered ask is still there');
});

test('kosmos#11899 the sweep\'s checks: a paused project holds an ask; an archived one, a removed agent or a gone task means it is no longer owed', async () => {
  const { _askAnsweredForTest: askAnswered, _askHeldForTest: askHeld } = require('./server');
  assert.match(fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), /^\s*held: askHeld,/m, 'the reminders sweep in start() passes askHeld');
  const other = projects.create({ name: 'DueAskPlace' }).id;
  projects.mutate(other, (p) => ({ ...p, agents: ['mara', 'otto'] }));
  const n = tasks.create(other, { sentence: 'Due place', who: 'mara' }).number;
  const ask = { setAt: new Date(Date.now() - 1000).toISOString(), ask: { from: 'mara', project: other, task: n } };
  assert.equal(askHeld('otto', ask), false, 'live project held');
  assert.equal(askAnswered('otto', ask), false, 'live project, nothing written, counted answered');
  projects.mutate(other, (p) => ({ ...p, paused: true }));
  assert.equal(askHeld('otto', ask), true, 'paused project not held');
  assert.equal(askAnswered('otto', ask), false, 'a pause dropped the ask');
  projects.mutate(other, (p) => ({ ...p, paused: false, swarmOff: ['otto'] }));
  assert.equal(askHeld('otto', ask), true, 'an agent switched off after the ask was not held');
  assert.equal(askHeld('mara', ask), false, 'another agent was held by otto being switched off');
  projects.mutate(other, (p) => ({ ...p, swarmOff: [], archived: true }));
  assert.equal(askAnswered('otto', ask), true, 'archived project still owed');
  projects.mutate(other, (p) => ({ ...p, archived: false, agents: ['mara'] }));
  assert.equal(askAnswered('otto', ask), true, 'removed agent still owed');
  projects.mutate(other, (p) => ({ ...p, agents: ['mara', 'otto'] }));
  assert.equal(askAnswered('otto', { ...ask, ask: { ...ask.ask, task: 9999 } }), true, 'gone task still owed');
  assert.equal(askAnswered('otto', ask), false, 'control: back on the project, owed again');
});

test('kosmos#11899 the board logs each ask the sweep took out, and nothing else', () => {
  const { _askDropLinesForTest: askDropLines } = require('./server');
  assert.match(fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), /askDropLines\(swept && swept\.results\)/, 'the reminders tick logs the dropped asks');
  assert.deepEqual(askDropLines([
    { name: 'otto', id: 'r3', act: 'answered', dropped: true },
    { name: 'otto', id: 'r4', act: 'answered', dropped: false },
    { name: 'mara', id: 'r1', act: 'tell' },
  ]), ['reminder: r3 to otto taken out: answered in its task, or no longer owed\n']);
  assert.deepEqual(askDropLines(undefined), []);
});
