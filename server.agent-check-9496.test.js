'use strict';

/**
 * kosmos#9496: `kosmos agent check` through the real server and both CLIs: every other running agent is sent one message
 * in the asker's name, and what its report hook recorded after it is what the check says.
 *
 *   node --test server.agent-check-9496.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-answercheck-9496-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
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
const app = require('./server');
const { start, server, boardAuthState } = app;
const status = require('./engine/status');
const create = require('./engine/create');
const chat = require('./engine/chat');
const selfreport = require('./engine/selfreport');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

const answercheck = require('./engine/answercheck');

const NAMES = ['writer', 'mara', 'kai'];
const tokens = {};
let base;

test.before(async () => {
  status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const n of NAMES) {
    fs.mkdirSync(create.workerDir(n), { recursive: true });
    const minted = sendertoken.mint(n);
    assert.ok(minted.ok, 'could not mint a token for ' + n + ': ' + minted.because);
    tokens[n] = minted.token;
  }
  // Each agent has reported before (a turn ended earlier), so "no history" is not what these tests meet.
  for (const n of NAMES) assert.equal(selfreport.record(n, { state: 'idle', because: 'finished responding', auto: true }).recorded, true);
  await new Promise((done) => setTimeout(done, 5));
  // Typing is the tmux runner: the check before typing is answered as the agent's own live Claude pane.
  chat.setRunner((args) => {
    if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    const target = String(args[args.indexOf('-t') + 1] || '');
    const session = target.split(':')[0].replace(/^=/, '');
    return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
  });
  chat.setDryRun(false);
});
test.after(() => {
  chat.setRunner(null);
  chat.setDryRun(true);
  status.setPaneSource(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function post(route, from, body) {
  const res = await fetch(base + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tokens[from] },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const hook = (who, state, because) => assert.equal(selfreport.record(who, { state, because, auto: true }).recorded, true);
const tick = () => new Promise((done) => setTimeout(done, 5));   // so a report's time is after the send's


const turnOf = async (who) => { await tick(); hook(who, 'working', 'answering a prompt'); await tick(); hook(who, 'idle', 'finished responding'); };
const pings = () => require('./engine/messages').readLog().filter((r) => r.kind === 'message' && r.from === 'writer' && String(r.text).startsWith('Answer check '));
const sentTo = (id) => pings().filter((r) => r.text.startsWith('Answer check ' + id + ','));
async function until(fn) { for (let i = 0; i < 200; i += 1) { if (await fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never became true'); }

test('#9496 every other running agent is asked, once, as an FYI from the asker; who answered is who finished a new turn', async () => {
  answercheck.resetForTests();
  const r = await post('/api/agents/check', 'writer', {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.asked, 2);
  const id = r.json.id;
  await until(() => sentTo(id).length === 2);
  assert.deepEqual(sentTo(id).map((x) => x.to).sort(), ['kai', 'mara']);
  assert.ok(sentTo(id).every((x) => x.replyExpected === false && x.state === 'placed'), JSON.stringify(sentTo(id)));
  await turnOf('mara');
  let v;
  await until(async () => { v = (await post('/api/agents/check/status', 'writer', { id })).json; return v.agents.every((a) => a.words !== 'being sent'); });
  const by = Object.fromEntries(v.agents.map((a) => [a.session, a]));
  assert.equal(by.mara.kind, 'answered', JSON.stringify(v));
  assert.equal(by.kai.kind, 'waiting');
  assert.equal(v.done, false);
  await turnOf('kai');
  v = (await post('/api/agents/check/status', 'writer', { id })).json;
  assert.equal(v.done, true, JSON.stringify(v));
  // Only the asker reads it, and a second check within a minute is refused.
  assert.equal((await post('/api/agents/check/status', 'kai', { id })).status, 404);
  assert.equal((await post('/api/agents/check', 'kai', {})).status, 429);
});

test('#9496 a page, a caller nobody can name, and (on an enforcing board) a pane claim alone are refused and nothing is sent', async () => {
  answercheck.resetForTests();
  const before = require('./engine/messages').readLog().length;
  const raw = async (body, headers) => {
    const r = await fetch(base + '/api/agents/check', { method: 'POST', headers: { 'content-type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    return { status: r.status, error: (j && j.error) || '', ok: !!(j && j.ok) };
  };
  const messages = require('./engine/messages');
  messages.setRunner(() => ({ ok: true, session: 'writer' }));   // any pane is the writer's
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  try {
    // A page that also claims the pane: refused as a page, in its own words.
    const page = await raw({ from_pane: '%1' }, { origin: base, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' });
    assert.equal(page.status, 403); assert.match(page.error, /only an agent runs this check/);
    const token = await raw({}, { 'x-kosmos-agent-token': 'ab'.repeat(16) });
    assert.equal(token.status, 403);
    boardAuthState.on = true; boardAuthState.token = 'board-token-9496';
    assert.equal((await raw({ from_pane: '%1' })).ok, false, 'a pane claim alone started a check on an enforcing board');
    assert.equal(messages.readLog().length, before, 'a refused caller sent something');
    boardAuthState.on = false;
    // The control: that same pane claim is enough where nothing is enforced.
    assert.equal((await raw({ from_pane: '%1' })).ok, true);
    await until(() => messages.readLog().length >= before + 2);
    answercheck.resetForTests();
    boardAuthState.on = true;
    assert.equal((await post('/api/agents/check', 'writer', {})).status, 200, 'an agent token alone is enough on an enforcing board');
    await until(() => messages.readLog().length >= before + 4);
  } finally { boardAuthState.on = was.on; boardAuthState.token = was.token; messages.setRunner(null); }
  assert.equal((await fetch(base + '/api/agents/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[]' })).status, 400);
});

test('#9496 an agent that is not running, or is not ours, is not asked', async () => {
  answercheck.resetForTests();
  status.setPaneSource(() => [...NAMES.map((n) => fleet.line({ session: n, claim: n })),
    fleet.line({ session: 'quit', claim: 'quit', command: 'zsh' }), fleet.line({ session: 'stranger' })].join('\n') + '\n');
  // Created and never started: a card with no pane at all.
  status.setCreatedSource(() => ['sleeper']);
  try {
    const names = status.snapshot().agents.map((a) => a.sessionName);
    for (const n of ['quit', 'sleeper']) assert.ok(names.includes(n), 'fixture: ' + n + ' has no card, so this proves nothing: ' + names.join(' '));
    const r = await post('/api/agents/check', 'writer', {});
    assert.equal(r.json.asked, 2, JSON.stringify(r.json));
    await until(() => sentTo(r.json.id).length === 2);
    const v = (await post('/api/agents/check/status', 'writer', { id: r.json.id })).json;
    assert.deepEqual(v.agents.map((a) => a.session).sort(), ['kai', 'mara']);
    assert.deepEqual(v.stopped.slice().sort(), ['quit', 'sleeper'], 'the agents that are not running are not named');
  } finally { status.setCreatedSource(null); status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n'); }
});

test('#9496 a message sent back, or kept and typed now, is not an answer', async () => {
  answercheck.resetForTests();
  const { id } = (await post('/api/agents/check', 'writer', {})).json;
  await until(() => sentTo(id).length === 2);
  await tick();
  await post('/api/msg', 'mara', { to: 'writer', text: 'an older thought' });
  const v = (await post('/api/agents/check/status', 'writer', { id })).json;
  assert.equal(v.agents.find((a) => a.session === 'mara').kind, 'waiting', JSON.stringify(v));
  // And it does not hide the answer that comes after it.
  await turnOf('mara');
  const w = (await post('/api/agents/check/status', 'writer', { id })).json;
  assert.equal(w.agents.find((a) => a.session === 'mara').kind, 'answered', JSON.stringify(w));
});

test('#9496 the bash CLI waits, prints who answered, and exits 1 when one did not', { skip: process.platform === 'win32' }, async () => {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(server.address().port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: tokens.writer };
  env.PATH = path.dirname(process.execPath) + ':' + env.PATH;   // the engine's node
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(HOME, 'engine'));   // as installed: the words are the engine's
  const cli = (args) => run('bash', [path.join(__dirname, 'install', 'kosmos'), 'agent', 'check', ...args], { env, timeout: 60000 })
    .then((r) => ({ code: 0, text: r.stdout + r.stderr }), (e) => ({ code: e.code, text: String(e.stdout) + String(e.stderr) }));
  for (const bad of [['--wait'], ['--wait', '9'], ['--wait=601'], ['--wait', 'x'], ['everyone']]) {
    const r = await cli(bad);
    assert.equal(r.code, 2, bad.join(' ') + ': ' + r.text);
  }
  answercheck.resetForTests();
  const had = pings().length;
  const going = cli(['--wait', '30']);
  await until(() => pings().length >= had + 2);
  await turnOf('mara'); await turnOf('kai');
  let r = await going;
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /Asking 2 running agents to answer; waiting up to 30 s\./);
  assert.match(r.text, /Answered:\s+(?:kai|mara)\s+\d+ s\s+(?:kai|mara)\s+\d+ s\s+2 of 2 running agents answered\./);
  r = await cli([]);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /Kosmos did not start the check: an answer check was started less than a minute ago/);
  answercheck.resetForTests();
  r = await cli(['--wait=10']);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /No answer within 10 s:[\s\S]*no answer: it has not started a turn[\s\S]*0 of 2 running agents answered\./);
});

test('#9496 the Windows CLI does the same', async () => {
  const wincli = require('./tools/windows/kosmos-cli.js');
  const winRun = async (argv, onSleep) => {
    const out = []; const err = [];
    const h = { resolveUrl: () => base, readBoardToken: () => null,
      agentToken: (e) => (/^[0-9a-f]+$/.test(e.KOSMOS_AGENT_TOKEN || '') ? e.KOSMOS_AGENT_TOKEN : null) };
    const code = await wincli.main(['agent', 'check', ...argv], { env: { KOSMOS_AGENT_TOKEN: tokens.writer }, hook: h, url: base,
      sleep: onSleep || (() => new Promise((r) => setTimeout(r, 50))), out: (x) => out.push(x), err: (x) => err.push(x) });
    return { code, out: out.join('\n'), err: err.join('\n') };
  };
  for (const bad of [['--wait'], ['--wait', '9'], ['--wait=601'], ['everyone']]) assert.equal((await winRun(bad)).code, 2, bad.join(' '));
  answercheck.resetForTests();
  let asked = false;
  const had = pings().length;
  const yes = await winRun([], async () => {
    if (!asked) { asked = true; await until(() => pings().length >= had + 2); await turnOf('mara'); await turnOf('kai'); }
  });
  assert.equal(yes.code, 0, yes.out + yes.err);
  assert.match(yes.out, /Asking 2 running agents[\s\S]*2 of 2 running agents answered\./);
  assert.match((await winRun([])).err, /did not start the check: an answer check was started less than a minute ago/);
  answercheck.resetForTests();
  const no = await winRun(['--wait', '10']);
  assert.equal(no.code, 1, no.out + no.err);
  assert.match(no.out, /No answer within 10 s:/);
});

// kosmos#9496, staged on a real board 2026-12-05: five healthy Codex agents all read "No answer", 0 of 5, exit 1, because a
// Codex agent's hook reports no turn ends and the check reads an answer from one. Here the two other agents run on Codex
// and no agent has a report history (the folder is moved away): both CLIs say they cannot tell, under that heading, and
// exit 4, never "No answer" and never 0. Then one of the two is a Claude agent again: it is a missing answer, exit 1.
test('#9496 agents whose runner reports no turn ends are "Cannot tell", exit 4, on both CLIs; a Claude agent is not', async () => {
  const dir = path.join(require('./engine/store').ROOT, 'selfreports');
  const away = dir + '.away';
  assert.ok(fs.existsSync(dir), 'the control: these agents had a report history');
  const panes = (runners, more) => status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, runner: runners[n] || '', ...((more && more[n]) || {}) })).join('\n') + '\n');
  // As before(), and a screen with something on it: a blank Codex screen is one still starting, and is not typed into.
  const typing = (screen) => chat.setRunner((args) => {
    if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'capture-pane' ? screen : '', err: '' };
    const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
    return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
  });
  fs.renameSync(dir, away);
  try {
    typing('Ready.\n');
    panes({ mara: 'codex', kai: 'codex' });
    const wincli = require('./tools/windows/kosmos-cli.js');
    const h = { resolveUrl: () => base, readBoardToken: () => null,
      agentToken: (e) => (/^[0-9a-f]+$/.test(e.KOSMOS_AGENT_TOKEN || '') ? e.KOSMOS_AGENT_TOKEN : null) };
    // `afterSend` runs once, at the CLI's first wait: the check has been started and the pings typed by then.
    const win = async (afterSend) => {
      const out = [];
      let first = true;
      const had = pings().length;
      answercheck.resetForTests();
      const code = await wincli.main(['agent', 'check', '--wait', '10'], { env: { KOSMOS_AGENT_TOKEN: tokens.writer }, hook: h, url: base,
        sleep: async () => { if (first) { first = false; await until(() => pings().length >= had + 2); if (afterSend) afterSend(); } await new Promise((r) => setTimeout(r, 50)); },
        out: (x) => out.push(x), err: (x) => out.push(x) });
      return { code, said: out.join('\n') };
    };
    let r = await win();
    assert.equal(r.code, 4, r.said);
    assert.match(r.said, /Cannot tell \(nothing Kosmos has says whether these answered\):\s+(?:kai|mara)  there is no report history for (?:kai|mara)\s+(?:kai|mara)  there is no report history for (?:kai|mara)\s+0 of 2 running agents answered\. Kosmos cannot tell for 2 of them\./);
    assert.doesNotMatch(r.said, /No answer/);
    if (process.platform !== 'win32') {
      const env = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(server.address().port), TMPDIR: os.tmpdir(),
        AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: tokens.writer };
      if (!fs.existsSync(path.join(HOME, 'engine'))) fs.symlinkSync(path.join(__dirname, 'engine'), path.join(HOME, 'engine'));
      answercheck.resetForTests();
      const b = await run('bash', [path.join(__dirname, 'install', 'kosmos'), 'agent', 'check', '--wait=10'], { env, timeout: 60000 })
        .then((x) => ({ code: 0, text: x.stdout + x.stderr }), (e) => ({ code: e.code, text: String(e.stdout) + String(e.stderr) }));
      assert.equal(b.code, 4, b.text);
      assert.match(b.text, /Cannot tell \(nothing Kosmos has says whether these answered\):[\s\S]*0 of 2 running agents answered\. Kosmos cannot tell for 2 of them\./);
      assert.doesNotMatch(b.text, /No answer/);
    }
    // What the board can see of the window during the wait (the server's own reading of the roster, not a stub).
    // Scrolled back: still a running agent, so still "Cannot tell", exit 4.
    r = await win(() => panes({ mara: 'codex', kai: 'codex' }, { kai: { inMode: '1' } }));
    assert.equal(r.code, 4, r.said);
    assert.doesNotMatch(r.said, /no longer a running agent|No answer/);
    // Its window is a shell now (the agent ended, and this runner reports no session end): a missing answer, exit 1.
    panes({ mara: 'codex', kai: 'codex' });
    r = await win(() => panes({ mara: 'codex', kai: 'codex' }, { kai: { command: 'zsh' } }));
    assert.equal(r.code, 1, r.said);
    assert.match(r.said, /No answer within 10 s:\s+kai  no answer: it is no longer a running agent\s+Cannot tell \(nothing Kosmos has says whether these answered\):\s+mara  /);
    // The control: the same missing history for a Claude agent is a missing answer, and it wins the exit.
    panes({ kai: 'codex' });
    r = await win();
    assert.equal(r.code, 1, r.said);
    assert.match(r.said, /No answer within 10 s:\s+mara  cannot tell: there is no report history for mara\s+Cannot tell \(nothing Kosmos has says whether these answered\):\s+kai  there is no report history for kai\s+0 of 2 running agents answered\. Kosmos cannot tell for 1 of them\./);
  } finally {
    typing('');
    panes({});
    fs.rmSync(dir, { recursive: true, force: true });   // anything written meanwhile; the history from before comes back
    fs.renameSync(away, dir);
  }
});

// The next slice: through the real server, a Codex agent's own session file decides, read from that agent's own Codex home.
test('#9496 a Codex agent is read from its own session file: answered, or has the message and has not finished', async () => {
  const jobfix = require('./test-support/jobfixture');
  const dir = path.join(require('./engine/store').ROOT, 'selfreports');
  const away = dir + '.away2';
  const codexHome = (n) => path.join(SANDBOX, 'codex-home-' + n);
  const jobs = [];
  const rollout = (n, rows) => {
    const day = path.join(codexHome(n), 'sessions', '2026', '12', '05');
    fs.mkdirSync(day, { recursive: true });
    const all = [{ type: 'session_meta', timestamp: '2026-12-05T13:00:00.000Z', payload: { session_id: 's-' + n, cwd: create.workerDir(n), cli_version: '0.149.0', model_provider: 'openai' } }].concat(rows);
    fs.writeFileSync(path.join(day, 'rollout-2026-12-05T13-00-00-' + n + '.jsonl'), all.map((r) => JSON.stringify(r)).join('\n') + '\n');
    require('./engine/codexsession')._resetForTests();
  };
  const given = (text) => ({ type: 'response_item', timestamp: '2026-12-05T13:00:01.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
  const said = { type: 'response_item', timestamp: '2026-12-05T13:00:03.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] } };
  const ended = { type: 'event_msg', timestamp: '2026-12-05T13:00:04.000Z', payload: { type: 'task_complete' } };
  fs.renameSync(dir, away);
  try {
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'capture-pane' ? 'Ready.\n' : '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, runner: n === 'writer' ? '' : 'codex' })).join('\n') + '\n');
    fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
    for (const n of ['mara', 'kai']) {
      fs.writeFileSync(jobfix.jobPath(n), jobfix.jobFor(n, path.join(SANDBOX, 'claude'), path.join(SANDBOX, 'tmux'), null, codexHome(n), 'codex'), 'utf8');
      jobs.push(jobfix.jobPath(n));
    }
    answercheck.resetForTests();
    const r = await post('/api/agents/check', 'writer', {});
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const id = r.json.id;
    await until(() => sentTo(id).length === 2);
    const read = async () => Object.fromEntries((await post('/api/agents/check/status', 'writer', { id })).json.agents.map((a) => [a.session, a]));
    let by;
    await until(async () => { by = await read(); return Object.values(by).every((a) => a.words !== 'being sent'); });
    // The control: with no session file for either, nothing can be told, as before this slice.
    assert.deepEqual([by.mara.unsure, by.kai.unsure], [true, true], JSON.stringify(by));
    // The message as it is typed to an agent (its envelope first), in each one's OWN Codex home.
    const typed = '[message from your colleague writer] ' + sentTo(id)[0].text;
    rollout('mara', [given(typed), said, ended]);
    rollout('kai', [given(typed)]);
    by = await read();
    assert.deepEqual([by.mara.kind, by.mara.words], ['answered', 'answered'], JSON.stringify(by));
    assert.deepEqual([by.kai.kind, by.kai.unsure, by.kai.words], ['waiting', undefined, 'has the message and has not finished its turn'], JSON.stringify(by));
    // Another check's message in kai's session is not this check's; mara's answer, once read, is kept.
    rollout('kai', [given('[message from your colleague writer] Answer check c00000000, another check'), said, ended]);
    by = await read();
    assert.equal(by.kai.words, 'no answer: the message has not reached its session', JSON.stringify(by));
    assert.equal(by.mara.kind, 'answered');
  } finally {
    for (const j of jobs) fs.rmSync(j, { force: true });
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(away, dir);
  }
});

// The Gemini and Grok slice: through the real server and the real report route, with the bodies the two bridges build.
// A Gemini agent (mara) and a Grok agent (kai): the one whose hooks report a turn started and finished after the
// message is answered; the one that only started is a missing answer, not a "cannot tell". The control is the same
// two events with the mark taken off the body (the bridges as they were): no answer is read from them.
test('#9496 a Gemini or Grok agent is read from the turn marks its bridge sends: answered, or started and not finished', async () => {
  const gemini = require('./bin/gemini-report-bridge');
  const grok = require('./bin/grok-report-bridge');
  const dir = path.join(require('./engine/store').ROOT, 'selfreports');
  const away = dir + '.away3';
  const bodyOf = { mara: (ev) => { const r = gemini.reportFor(ev, {}); return gemini.buildBody(r.state, r.text, {}, r.turn); },
    kai: (ev) => { const r = grok.reportFor(ev, {}); return grok.buildBody(r.state, r.text, {}, r.on, r.owner, r.turn); } };
  const EV = { mara: { start: { hook_event_name: 'BeforeAgent', prompt: 'x' }, end: { hook_event_name: 'AfterAgent', prompt_response: 'Nothing to add.' } },
    kai: { start: { hook_event_name: 'UserPromptSubmit', prompt: 'x' }, end: { hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'Nothing to add.' } } };
  // The agent's own hook, as its bridge sends it: its token, and the body the bridge builds.
  const hooked = async (who, edge, unmarked) => {
    await tick();
    const body = bodyOf[who](EV[who][edge]);
    assert.equal(body.turn, edge, 'the bridge marks this edge');
    if (unmarked) delete body.turn;
    const r = await post('/api/report', who, body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.recorded, true, JSON.stringify(r.json));
  };
  fs.renameSync(dir, away);
  try {
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'capture-pane' ? 'Ready.\n' : '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, runner: n === 'mara' ? 'gemini' : n === 'kai' ? 'grok' : '' })).join('\n') + '\n');
    const check = async () => {
      answercheck.resetForTests();
      const r = await post('/api/agents/check', 'writer', {});
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const id = r.json.id;
      await until(() => sentTo(id).length === 2);
      const read = async () => Object.fromEntries((await post('/api/agents/check/status', 'writer', { id })).json.agents.map((a) => [a.session, a]));
      await until(async () => Object.values(await read()).every((a) => a.words !== 'being sent'));
      return read;
    };
    // The control first: both agents start and finish a turn after the message, and their hooks carry no mark.
    let read = await check();
    for (const who of ['mara', 'kai']) { await hooked(who, 'start', true); await hooked(who, 'end', true); }
    let by = await read();
    for (const who of ['mara', 'kai']) assert.notEqual(by[who].kind, 'answered', JSON.stringify(by));
    // With the marks: mara finishes her turn; kai starts his and does not finish.
    read = await check();
    await hooked('mara', 'start'); await hooked('mara', 'end');
    await hooked('kai', 'start');
    by = await read();
    assert.deepEqual([by.mara.kind, by.mara.words], ['answered', 'answered'], JSON.stringify(by));
    assert.equal(by.kai.kind, 'waiting', JSON.stringify(by));
    assert.equal(by.kai.unsure, undefined, 'a missing answer, not a "cannot tell": ' + JSON.stringify(by));
    assert.match(by.kai.words, /^started its turn after \d+ s and has not finished it$/);
    // Then kai finishes too.
    await hooked('kai', 'end');
    by = await read();
    assert.deepEqual([by.kai.kind, by.kai.words], ['answered', 'answered'], JSON.stringify(by));
    // What is on disk for mara: the idle keeps the agent's own last words and the mark beside them.
    const rows = fs.readFileSync(path.join(dir, 'mara.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const last = rows[rows.length - 1];
    assert.deepEqual([last.state, last.because, last.by, last.turn], ['idle', 'Nothing to add.', 'auto', 'end']);
    // An agent's own report (not automatic) carrying the word is kept without it.
    const own = await post('/api/report', 'mara', { state: 'idle', text: 'done for now', turn: 'end' });
    assert.equal(own.json.recorded, true, JSON.stringify(own.json));
    const mine = fs.readFileSync(path.join(dir, 'mara.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop();
    assert.deepEqual([mine.because, mine.by, 'turn' in mine], ['done for now', 'agent', false]);
  } finally {
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(away, dir);
  }
});

// The Antigravity slice, through the real server: kai is an Antigravity agent. He is read from his turn marks only
// while his newest turn end on record was marked (an agy that marks none, or starts only, must not be listed as a
// missing answer); otherwise he is "cannot tell". While it was, a turn he started and did not finish is a missing
// answer. The bodies are the ones the bridge builds from the measured payloads (agy 1.5.25).
// Not on Windows: there every agent is read as reporting its turns whatever the marks say (turnReportsOf, "any
// Windows agent", held for an Antigravity card in engine/turnmarks-9496.test.js), so the rule this test walks is not
// applied, and its first check reads "the message has not reached its session" (seen on PR #10282's Windows run).
test('#9496 an Antigravity agent is read from its turn marks while its newest turn end was marked, and is "cannot tell" otherwise', { skip: process.platform === 'win32' }, async () => {
  const agy = require('./bin/agy-report-bridge');
  const dir = path.join(require('./engine/store').ROOT, 'selfreports');
  const away = dir + '.away4';
  const EV = { start: ['PreInvocation', { invocationNum: 0, initialNumSteps: 1, lastUserInput: 'ok' }],
    end: ['Stop', { fullyIdle: true, error: '', terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0, lastUserInput: 'ok' }] };
  const hooked = async (edge, unmarked) => {
    await tick();
    const r = agy.reportFor(EV[edge][0], EV[edge][1], Date.now());
    const body = agy.buildBody(r.state, r.text, {}, r.waiting, r.final, r.until, r.on, r.owner, r.turn);
    assert.equal(body.turn, edge, 'the bridge marks this edge');
    if (unmarked) delete body.turn;
    const out = await post('/api/report', 'kai', body);
    assert.equal(out.json.recorded, true, JSON.stringify(out.json));
  };
  fs.renameSync(dir, away);
  try {
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'capture-pane' ? 'Ready.\n' : '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, runner: n === 'kai' ? 'antigravity' : '' })).join('\n') + '\n');
    const check = async () => {
      answercheck.resetForTests();
      const r = await post('/api/agents/check', 'mara', {});   // mara asks: the last test counts what writer and kai exchanged
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const id = r.json.id;
      const sent = () => require('./engine/messages').readLog().filter((m) => m.kind === 'message' && m.from === 'mara' && String(m.text).startsWith('Answer check ' + id + ','));
      await until(() => sent().length === 2);
      const read = async () => Object.fromEntries((await post('/api/agents/check/status', 'mara', { id })).json.agents.map((a) => [a.session, a]));
      await until(async () => Object.values(await read()).every((a) => a.words !== 'being sent'));
      return read;
    };
    // His newest turn end on record is not a mark, though marks ARE on record: a whole marked turn, then a whole
    // turn with none (as after a switch to an agy that sends none; review 3). A turn after the message then says
    // nothing, and he is "cannot tell". A read that took "has a history", or "a mark is on record" (the review 1
    // rule), for the rule would read him from marks here and list him as a missing answer.
    await hooked('start'); await hooked('end');
    await hooked('start', true); await hooked('end', true);
    let read = await check();
    await hooked('start', true); await hooked('end', true);
    let by = await read();
    assert.equal(by.kai.kind, 'waiting', JSON.stringify(by));
    assert.equal(by.kai.unsure, true, 'not listed as a missing answer: ' + JSON.stringify(by));
    // His next marked turn is read as the answer, though the check began with him not read from marks.
    await hooked('start'); await hooked('end');
    by = await read();
    assert.deepEqual([by.kai.kind, by.kai.words], ['answered', 'answered'], JSON.stringify(by));
    // His newest turn end is a mark now, so a turn started and not finished is a missing answer, not a "cannot tell".
    read = await check();
    await hooked('start');
    by = await read();
    assert.equal(by.kai.kind, 'waiting', JSON.stringify(by));
    assert.equal(by.kai.unsure, undefined, 'a missing answer: ' + JSON.stringify(by));
    assert.match(by.kai.words, /^started its turn after \d+ s and has not finished it$/);
    await hooked('end');
    by = await read();
    assert.deepEqual([by.kai.kind, by.kai.words], ['answered', 'answered'], JSON.stringify(by));
  } finally {
    chat.setRunner((args) => {
      if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
      const session = String(args[args.indexOf('-t') + 1] || '').split(':')[0].replace(/^=/, '');
      return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
    });
    status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(away, dir);
    /* This test's own pings come out of the message log again: the last test sends between the same agents, and the
       log counts what a pair exchanged in the hour (20 is the cap). */
    const log = path.join(require('./engine/store').ROOT, 'messages.jsonl');
    const mine = (l) => { try { const m = JSON.parse(l); return m.from === 'mara' && String(m.text).startsWith('Answer check '); } catch { return false; } };
    fs.writeFileSync(log, fs.readFileSync(log, 'utf8').split('\n').filter((l) => l && !mine(l)).map((l) => l + '\n').join(''));
  }
});

// Last: it leaves a kept message for kai, which every later send to kai would wait behind.
test('#9496 a ping is never kept to be typed later', async () => {
  const messages = require('./engine/messages');
  const roster = status.snapshot().agents;
  const was = chat.accountHeldVerdict; const wasDeliver = chat.deliverAsync;
  chat.accountHeldVerdict = () => ({ limitReset: new Date(Date.now() + 3600000).toISOString() });
  try {
    const sender = { ok: true, card: roster.find((a) => a.sessionName === 'writer') };
    const kept = await messages.sendAsync({ sender, to: 'kai', text: 'ordinary, kept', replyExpected: false }, roster);
    assert.equal(kept.held, true, 'the control: an ordinary message is kept');
    const ping = await messages.sendAsync({ sender, to: 'kai', text: 'a ping', replyExpected: false, neverHold: true }, roster);
    assert.equal(ping.held, undefined); assert.equal(ping.state, 'could_not'); assert.match(ping.because, /kai is out of usage/);
    assert.equal(require('./engine/limitqueue').list('kai').length, 1);
    // The same when its input box holds text: an ordinary message is kept for it, a ping is refused.
    chat.accountHeldVerdict = () => null;
    chat.deliverAsync = async () => ({ state: 'could_not', inputHeld: true, because: 'its input box holds text' });
    const boxPing = await messages.sendAsync({ sender, to: 'mara', text: 'a ping, box full', replyExpected: false, neverHold: true }, roster);
    assert.notEqual(boxPing.held, true); assert.equal(boxPing.state, 'could_not');
    assert.equal(require('./engine/limitqueue').list('mara').length, 0);
    const boxKept = await messages.sendAsync({ sender, to: 'mara', text: 'ordinary, box full', replyExpected: false }, roster);
    assert.equal(boxKept.held, true, 'the control: ' + JSON.stringify(boxKept));
  } finally { chat.accountHeldVerdict = was; chat.deliverAsync = wasDeliver; }
});

// kosmos#11825: an agent with its own question standing for its person, through the real server and the Windows CLI.
// Kosmos records none of its turn marks while the question stands, so the check used to read "1 of 2", exit 1, for good.
// Its window seen running in the roster: "alive and asking", exit 0 beside mara's answer. Its window a shell: as before.
test('#11825 an agent whose own question stands reads alive and asking while its window runs, and a missing answer once it does not', async () => {
  const wincli = require('./tools/windows/kosmos-cli.js');
  const h = { resolveUrl: () => base, readBoardToken: () => null,
    agentToken: (e) => (/^[0-9a-f]+$/.test(e.KOSMOS_AGENT_TOKEN || '') ? e.KOSMOS_AGENT_TOKEN : null) };
  // `need`: the agents whose ping must be placed before the wait goes on.
  const winRun = async (need, afterSend) => {
    const out = [];
    let first = true;
    const had = pings().length;
    const placed = (n) => pings().slice(had).some((x) => x.to === n);
    answercheck.resetForTests();
    const code = await wincli.main(['agent', 'check', '--wait', '10'], { env: { KOSMOS_AGENT_TOKEN: tokens.writer }, hook: h, url: base,
      sleep: async () => { if (first) { first = false; await until(() => need.every(placed)); if (need.includes('mara')) await turnOf('mara'); if (afterSend) afterSend(); } await new Promise((r) => setTimeout(r, 50)); },
      out: (x) => out.push(x), err: (x) => out.push(x) });
    return { code, said: out.join('\n') };
  };
  const panes = (more) => status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, ...((more && more[n]) || {}) })).join('\n') + '\n');
  // The test above leaves messages kept for kai and mara, and a ping is not typed past kept messages: start without them.
  const limitqueue = require('./engine/limitqueue');
  for (const n of ['kai', 'mara']) for (const e of limitqueue.list(n)) limitqueue.remove(n, e.id);
  // And this file's tests spend the hourly message limit between the writer and each agent: lift it for this test only.
  const limits = require('./engine/limits');
  const hadLimits = fs.existsSync(limits.FILE) ? fs.readFileSync(limits.FILE, 'utf8') : null;
  assert.equal(limits.write({ on: true, perHour: 100 }).ok, true);
  try {
    panes();
    assert.equal(selfreport.record('kai', { state: 'needs_you', because: 'which of the two designs?' }).recorded, true);
    await tick();
    let r = await winRun(['kai', 'mara']);
    assert.equal(r.code, 0, r.said);
    assert.match(r.said, /Alive and asking \(a question of its own stands, so Kosmos cannot see its turns while it does\):\s+kai  its own question for its person has stood since \d{4}-\d\d-\d\dT[\d:.]+Z/);
    assert.match(r.said, /1 of 2 running agents answered\. Of the rest, 1 is alive and asking\./);
    assert.doesNotMatch(r.said, /No answer/);
    // The control: its window is a shell now, so Kosmos does not see it running. A missing answer, exit 1, as before #11825.
    // mara answers here too, so the 1 is kai's alone.
    r = await winRun(['kai', 'mara'], () => panes({ kai: { command: 'zsh' } }));
    assert.equal(r.code, 1, r.said);
    assert.match(r.said, /Answered:\s+mara  /, 'the control: mara answered, so the exit is kai\'s');
    assert.match(r.said, /No answer within 10 s:\s+kai  cannot tell: kai has a question of its own for its person standing since /);
    assert.doesNotMatch(r.said, /alive and asking/i);
  } finally {
    // No assertion here: a throw would hide the test's own failure.
    panes();
    if (hadLimits === null) fs.rmSync(limits.FILE, { force: true }); else fs.writeFileSync(limits.FILE, hadLimits);
    selfreport.record('kai', { state: 'working', because: 'back at it' });   // its own report ends the question
    await tick();
    selfreport.record('kai', { state: 'idle', because: 'finished responding', auto: true });
  }
});

// kosmos#11825: seenIn, the server's seenRunning, over the board's own roster. A running agent's window is seen; a window
// that is a shell is not, and a session missing from the read is not, where the server's runsNow takes one as running.
test('#11825 seenIn sees only a session in the roster read as a running agent', () => {
  const shells = (more) => status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, ...((more && more[n]) || {}) })).join('\n') + '\n');
  try {
    shells({ kai: { command: 'zsh' } });
    const roster = status.snapshot().agents;
    const seen = answercheck.seenIn(roster);
    assert.equal(seen('mara'), true, 'the control: a running agent is seen');
    assert.equal(seen('kai'), false, 'a window that is a shell');
    assert.equal(seen('gone'), false, 'a session missing from the read');
    // A card the roster reads as unable to go on is not alive, though its process is there.
    const mara = roster.find((c) => c.sessionName === 'mara');
    for (const state of ['rate_limited', 'auth_failed', 'connection_lost', 'stopped', 'restarting', 'blocked']) {
      assert.equal(answercheck.seenIn([{ ...mara, state }])('mara'), false, state);
    }
    for (const state of ['idle', 'needs_you', 'working', 'unknown']) assert.equal(answercheck.seenIn([{ ...mara, state }])('mara'), true, state);
    // nor one whose link to Kosmos is lost (#5333), in any state; the roster's own field, false on the control
    assert.equal(mara.linkLost, false, 'CONTROL: the roster carries linkLost, false for a healthy card');
    assert.equal(answercheck.seenIn([{ ...mara, state: 'needs_you', linkLost: true }])('mara'), false, 'a lost link');
    assert.equal(answercheck.seenIn(null)('mara'), false);
  } finally { shells(); }
});

// kosmos#11825: the route hands view() the roster's positive evidence, not runsNow. Through the route the two differ only
// for a session with no card at all on a partial read, which this file's earlier tests make unreachable (an agent with a
// recent beat keeps a paneless card), so the wiring is read from the source here, with a control that can fail.
test('#11825 the check-status route passes answercheck.seenIn(roster) as seenRunning, not runsNow', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf("answercheck.view(body.id, me,");
  assert.ok(at > 0, 'the control: the route calls answercheck.view');
  const call = src.slice(at, src.indexOf('\n      if (!out.ok)', at));
  assert.match(call, /,\s*answercheck\.seenIn\(roster\)\);/, call);
});
