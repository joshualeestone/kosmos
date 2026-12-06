'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10272: an agent in the token-only sandbox could not save its daily report, and `kosmos feedback day` could not
 * tell who was asking, while `kosmos whoami` knew it. Both verbs worked from files the sandbox refuses (the token
 * folder to learn who is asking, Kosmos's data folder to save). POST /api/feedback/run runs the agent's own feedback
 * verbs on the board, for the agent its token names.
 *
 * Same harness as server.agent-writes-4491.test.js: the board boots fully sandboxed, then enforcement is flipped on in
 * memory. Reports are written into the sandbox's own data folder; nothing is sent (feedbacksend refuses a real address
 * under test).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-feedbackrun-10272-'));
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
const feedback = require('./engine/feedback');

const BOARD = 'BOARDTOKEN_test_10272_feedback_0123456789abcdef';
const GATE_REFUSAL = /this board belongs to the account that started it/;
let base;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function run(verb, input, headers = {}, extra = {}) {
  const res = await fetch(base + '/api/feedback/run', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ verb, input, ...extra }),
  });
  const text = await res.text().catch(() => '');
  let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, j };
}
const asAgent = (t) => ({ 'x-kosmos-agent-token': t });

function world(t) {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' }), fleet.agent('nina', { state: 'idle' })]);
  t.after(() => board.restore());
  // nina never writes a report in this file: she is the agent with nothing saved.
  return { mara: sendertoken.mint('mara').token, otto: sendertoken.mint('otto').token, nina: sendertoken.mint('nina').token };
}

test('#10272 an agent saves its report with its own token alone, and it is filed as that agent\'s', async (t) => {
  const w = world(t);
  const r = await run('write', { body: 'mara made-up report body 10272' }, asAgent(w.mara));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.j.code, 0, r.text);
  assert.match(r.j.out, /^SAVED\n/, 'the save line the CLI reads as proof');
  assert.equal(r.j.err, '');
  // On disk, under mara's name: what an agent outside the sandbox would have written.
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara made-up report body 10272/);
  // A second agent's write is its own section and does not replace mara's.
  const o = await run('write', { body: 'otto made-up report body 10272' }, asAgent(w.otto));
  assert.equal(o.j.code, 0, o.text);
  const shownToMara = await run('show', { argv: [] }, asAgent(w.mara));
  assert.equal(shownToMara.j.code, 0);
  assert.match(shownToMara.j.out, /mara made-up report body 10272/);
  assert.doesNotMatch(shownToMara.j.out, /otto made-up report body/, 'show prints the asker\'s own report');
  const shownToOtto = await run('show', { argv: [] }, asAgent(w.otto));
  assert.match(shownToOtto.j.out, /otto made-up report body 10272/);
  assert.doesNotMatch(shownToOtto.j.out, /mara made-up report body/);
});

test('#10272 feedback day knows who is asking from the token', async (t) => {
  const w = world(t);
  const r = await run('day', { argv: [] }, asAgent(w.mara));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.j.code, 0, r.text);
  assert.doesNotMatch(r.j.out + r.j.err, /cannot tell which agent is asking/);
  assert.ok(r.j.out.length > 0, 'a day is printed');
  // A bad argument is the verb's own usage answer, carried back with its code.
  const bad = await run('day', { argv: ['--nonsense'] }, asAgent(w.mara));
  assert.equal(bad.j.code, 2, bad.text);
  assert.ok(bad.j.err.length > 0);
});

test('#10272 a note, and write --unchanged, go through the same way', async (t) => {
  const w = world(t);
  assert.equal((await run('write', { body: 'mara base report' }, asAgent(w.mara))).j.code, 0);
  const n = await run('note', { body: 'mara added line 10272' }, asAgent(w.mara));
  assert.equal(n.j.code, 0, n.text);
  assert.match(n.j.out, /^SAVED \d{4}-\d{2}-\d{2}\n/);
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara added line 10272/);
  // nina has no report today: the note is refused with the verb's own code, and nothing of mara's is touched.
  const none = await run('note', { body: 'nina line' }, asAgent(w.nina));
  assert.equal(none.j.code, 4, none.text);
  // --unchanged on a day that already has a report: the verb's own refusal (5).
  const u = await run('unchanged', { note: '' }, asAgent(w.mara));
  assert.equal(u.j.code, 5, u.text);
});

test('#10272 nobody is named by the request: no token, a token in the body, a wrong or ended token are all refused', async (t) => {
  const w = world(t);
  const none = await run('day', { argv: [] });
  assert.equal(none.status, 403, none.text);
  assert.match(none.text, GATE_REFUSAL, 'with no token the gate refuses, as for any agent route');
  // The board token alone opens the gate, and the route still names nobody without the agent's own token.
  const person = await run('write', { body: 'x' }, { 'x-kosmos-board-token': BOARD });
  assert.equal(person.status, 403, person.text);
  assert.doesNotMatch(person.text, GATE_REFUSAL);
  // A token in the BODY is not read: the caller cannot be named by a field.
  const inBody = await run('write', { body: 'x' }, { 'x-kosmos-board-token': BOARD }, { token: w.mara, agent: 'mara' });
  assert.equal(inBody.status, 403, inBody.text);
  const junk = await run('day', { argv: [] }, { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': 'NOT-HEX' });
  assert.equal(junk.status, 403, junk.text);
  const never = await run('day', { argv: [] }, { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': 'ab'.repeat(32) });
  assert.equal(never.status, 403, never.text);
  sendertoken.revoke('otto');
  const ended = await run('write', { body: 'otto after the end' }, { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': w.otto });
  assert.equal(ended.status, 403, ended.text);
  assert.doesNotMatch(feedback.showText(feedback.today(), 'otto', true), /otto after the end/);
});

test('#10272 another site cannot use an agent\'s token to write its report', async (t) => {
  const w = world(t);
  const r = await run('write', { body: 'from another site 10272' }, { ...asAgent(w.nina), origin: 'https://example.invalid', 'sec-fetch-site': 'cross-site' });
  assert.equal(r.status, 403, r.text);
  assert.doesNotMatch(feedback.showText(feedback.today(), 'nina', true), /from another site 10272/);
});

test('#10272 an unknown verb and a malformed request are answered, never run', async (t) => {
  const w = world(t);
  const unknown = await run('pull', {}, asAgent(w.mara));
  assert.equal(unknown.status, 200);
  assert.equal(unknown.j.code, 2);
  const proto = await run('constructor', {}, asAgent(w.mara));
  assert.equal(proto.j.code, 2, 'a name from the object prototype is not a verb');
  const res = await fetch(base + '/api/feedback/run', { method: 'POST', headers: { 'content-type': 'application/json', ...asAgent(w.mara) }, body: '{"verb":7}' });
  assert.equal(res.status, 400);
});

/* The report on the card, end to end. A session in the sandbox cannot read the token folder; here that is a session
   whose data folder is an EMPTY one, so the token it holds is in no file it can see. Run as its own process, as the
   CLI runs it. */
function cli(verb, input, env) {
  const script = 'require(process.argv[1]).main(process.argv[2], JSON.parse(process.argv[3])).then((c) => { process.exitCode = c; });';
  // Not spawnSync: the board answering it lives in THIS process, and a blocked event loop cannot answer.
  return new Promise((resolve) => {
    execFile(process.execPath, ['-e', script, path.join(__dirname, 'engine', 'feedbackverbs.js'), verb, JSON.stringify(input)],
      { env: { PATH: process.env.PATH, HOME: path.join(SANDBOX, 'home'), ...env }, encoding: 'utf8', timeout: 60000 },
      (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : null) : 0, out: stdout, err: stderr }));
  });
}

test('#10272 a session that cannot see the token folder: refused on its own, served through the board', async (t) => {
  const w = world(t);
  const blind = path.join(SANDBOX, 'blind-data'); fs.mkdirSync(blind, { recursive: true });
  const seen = { AGENT_WORKFORCE_DATA: blind, KOSMOS_AGENT_TOKEN: w.mara, KOSMOS_FEEDBACK_URL: base };
  // CONTROL, the card's symptom: without the token-only switch the verb runs here, finds no token file, and gives up.
  const alone = await cli('day', { argv: [] }, seen);
  assert.equal(alone.code, 1, alone.err);
  assert.match(alone.err, /cannot tell which agent is asking/);
  // With the switch (the sessions the sandbox is locked for), the same command is answered by the board.
  const served = await cli('day', { argv: [] }, { ...seen, KOSMOS_AGENT_TOKEN_ONLY: '1' });
  assert.equal(served.code, 0, served.err);
  assert.doesNotMatch(served.out + served.err, /cannot tell which agent is asking/);
  const wrote = await cli('write', { body: 'mara from the sandbox 10272' }, { ...seen, KOSMOS_AGENT_TOKEN_ONLY: '1' });
  assert.equal(wrote.code, 0, wrote.err);
  assert.match(wrote.out, /^SAVED\n/);
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara from the sandbox 10272/, 'saved in the BOARD\'s data folder');
  assert.equal(fs.readdirSync(blind).filter((f) => /feedback/.test(f)).length, 0, 'and nothing was written where the session cannot write');
  // A board that does not answer: the save says so, with the code the CLI reads as "not saved".
  const down = await cli('write', { body: 'x' }, { ...seen, KOSMOS_AGENT_TOKEN_ONLY: '1', KOSMOS_FEEDBACK_URL: 'http://127.0.0.1:9' });
  assert.equal(down.code, 3);
  assert.match(down.err, /^Nothing was saved: the Kosmos board did not answer/);
});
