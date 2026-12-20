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
  // --all (every agent's report) is not handed to a caller on the board; its own report still is.
  const all = await run('show', { argv: ['--all'] }, asAgent(w.mara));
  assert.equal(all.j.code, 2, all.text);
  assert.equal(all.j.out, '', 'not one line of any report');
  assert.match(all.j.err, /prints your own report/);
  // A write names no day but today (or yesterday, for a midnight between --unchanged and the save).
  for (const day of ['9999-12-31', '0100-01-01', new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)]) {
    const far = await run('write', { body: 'another day 10272', day }, asAgent(w.mara));
    assert.equal(far.j.code, 3, day + ' ' + far.text);
    assert.equal(fs.existsSync(path.join(feedback.dir(), day + '.md')), false, day + ': no file made');
  }
  assert.equal((await run('write', { body: 'mara made-up report body 10272', day: feedback.today() }, asAgent(w.mara))).j.code, 0, 'today, named, is today');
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
  // --unchanged through to success: nina has a report on an earlier day and none today.
  const earlier = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  feedback.write('nina earlier report 10272', { from: 'nina', date: earlier });   // seeded on disk: the route writes no earlier day
  // A note on an earlier day goes only onto a report the caller already has there (note --date, as for every agent).
  const back = await run('note', { body: 'nina earlier note 10272', day: earlier }, asAgent(w.nina));
  assert.equal(back.j.code, 0, back.text);
  assert.match(feedback.showText(earlier, 'nina', false), /nina earlier note 10272/);
  const notHers = await run('note', { body: 'mara earlier note 10272', day: earlier }, asAgent(w.mara));
  assert.equal(notHers.j.code, 4, 'mara has no report that day: refused, and no section is made for her');
  assert.doesNotMatch(feedback.showText(earlier, 'mara', true), /mara earlier note 10272/);
  assert.equal((await run('note', { body: 'x', day: '9999-12-31' }, asAgent(w.nina))).j.code, 6, 'a day after today is refused');
  const un = await run('unchanged', { note: 'one new thing' }, asAgent(w.nina));
  assert.equal(un.j.code, 0, un.text);
  assert.match(un.j.out, /^\d{4}-\d{2}-\d{2}\n[\s\S]*one new thing/, 'the day pointed back to, then the body to save');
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

test('#10272 another site, or a remote session, cannot use an agent\'s token here', async (t) => {
  const w = world(t);
  // Only the header a browser sets for a request from another site: the ROUTE's own refusal, in its own words. (An
  // Origin header as well is refused earlier, by the board's general rule, and would pass with this check deleted.)
  const site = await run('write', { body: 'from another site 10272' }, { ...asAgent(w.nina), 'sec-fetch-site': 'cross-site' });
  assert.equal(site.status, 403, site.text);
  assert.match(site.text, /will not run a feedback command for another site/);
  const remote = await run('write', { body: 'from a remote session 10272' }, { ...asAgent(w.nina), 'x-forwarded-for': '203.0.113.9' });
  assert.equal(remote.status, 403, remote.text);
  assert.match(remote.text, /only from this computer/);
  assert.doesNotMatch(feedback.showText(feedback.today(), 'nina', true), /from another site|from a remote session/);
  // CONTROL: the same request with neither header is served.
  assert.equal((await run('day', { argv: [] }, asAgent(w.nina))).status, 200);
});

test('#10272 a token that was made for an agent that is not running names nobody', async (t) => {
  world(t);
  const ghost = sendertoken.mint('ghost10272').token;
  const r = await run('write', { body: 'ghost report 10272' }, asAgent(ghost));
  assert.equal(r.status, 403, r.text);
});

test('#10272 a long day note arrives whole', async (t) => {
  const w = world(t);
  const words = Array.from({ length: 30 }, (_, i) => 'word' + i);
  const r = await run('daynote', { argv: words }, asAgent(w.mara));
  assert.equal(r.j.code, 0, r.text);
  const day = await run('day', { argv: [] }, asAgent(w.mara));
  assert.match(day.j.out, /word0 .*word29/, 'the last word is there, not only the first sixteen');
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

/* The report on the card, end to end, through the real CLI (install/kosmos, bash). A session in the sandbox cannot
   read the token folder or write the data folder; here that is a session whose data folder is an EMPTY one, so the
   token it holds is in no file it can see, and nothing it saves there is the board's. */
const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script), which Windows cannot do');
function cli(args, env, input) {
  const home = path.join(SANDBOX, 'cli-home');
  if (!fs.existsSync(home)) {
    fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
    fs.mkdirSync(path.join(home, 'app'), { recursive: true });
    fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
    fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  }
  // Not spawnSync: the board answering it lives in THIS process, and a blocked event loop cannot answer.
  return new Promise((resolve) => {
    const child = execFile('bash', [CLI, ...args],
      { env: { PATH: process.env.PATH, HOME: path.join(SANDBOX, 'home'), TMPDIR: os.tmpdir(), KOSMOS_HOME: home, TMUX_PANE: '', ...env }, encoding: 'utf8', timeout: 60000 },
      (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : null) : 0, out: stdout, err: stderr }));
    child.stdin.end(input || '');
  });
}

test('#10272 the CLI in a session that cannot see the token folder: refused on its own, served through the board', { skip: SKIP_POSIX_SHELL }, async (t) => {
  const w = world(t);
  const blind = path.join(SANDBOX, 'blind-data'); fs.mkdirSync(blind, { recursive: true });
  const port = String(server.address().port);
  const seen = { AGENT_WORKFORCE_DATA: blind, KOSMOS_AGENT_TOKEN: w.mara, KOSMOS_PORT: port };
  const only = { ...seen, KOSMOS_AGENT_TOKEN_ONLY: '1' };
  // CONTROL, the card's symptom: without the token-only switch the verb runs here, finds no token file, and gives up.
  const alone = await cli(['feedback', 'day'], seen);
  assert.equal(alone.code, 1, alone.err);
  assert.match(alone.err, /cannot tell which agent is asking/);
  // With the switch (the sessions the sandbox is locked for), the same command is answered by the board.
  const served = await cli(['feedback', 'day'], only);
  assert.equal(served.code, 0, served.err + served.out);
  assert.doesNotMatch(served.out + served.err, /cannot tell which agent is asking/);
  assert.ok(served.out.length > 0);
  const wrote = await cli(['feedback', 'write', 'mara from the sandbox 10272'], only);
  assert.equal(wrote.code, 0, wrote.err + wrote.out);
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara from the sandbox 10272/, 'saved in the BOARD\'s data folder');
  assert.equal(fs.readdirSync(blind).filter((f) => /feedback/.test(f)).length, 0, 'and nothing was written where the session cannot write');
  const noted = await cli(['feedback', 'note', 'mara sandbox note 10272'], only);
  assert.equal(noted.code, 0, noted.err + noted.out);
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara sandbox note 10272/);
  const shown = await cli(['feedback', 'show'], only);
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /mara from the sandbox 10272/);
  const dn = await cli(['feedback', 'day', 'note', 'a', 'sandbox', 'day', 'note', '10272'], only);
  assert.equal(dn.code, 0, dn.err + dn.out);
  assert.match((await cli(['feedback', 'day'], only)).out, /a sandbox day note 10272/);
  // A verb's own refusal keeps its code and its words through the board (a bad argument is 2, not 0 and not 1).
  const badArg = await cli(['feedback', 'day', '--nonsense'], only);
  assert.equal(badArg.code, 2, badArg.err + badArg.out);
  assert.ok(badArg.err.trim().length > 0);
  // A token no board file holds is stopped before the route, at the CLI's proof step: nothing sent, nothing saved.
  const stranger = await cli(['feedback', 'write', 'stranger report 10272'], { ...only, KOSMOS_AGENT_TOKEN: 'cd'.repeat(32) });
  assert.equal(stranger.code, 1, stranger.err + stranger.out);
  assert.doesNotMatch(stranger.out + stranger.err, /Saved/);
  // A token the board holds for an agent that is not running reaches the ROUTE and is refused there, in the board's
  // words, once, for every verb: never exit 0, never "Saved", never a second sentence.
  const ghost = { ...only, KOSMOS_AGENT_TOKEN: sendertoken.mint('ghostcli10272').token };
  for (const args of [['feedback', 'write', 'ghost report 10272'], ['feedback', 'note', 'ghost note'], ['feedback', 'show'], ['feedback', 'day'], ['feedback', 'day', 'note', 'ghost'], ['feedback', 'write', '--unchanged']]) {
    const g = await cli(args, ghost);
    assert.equal(g.code, 1, args.join(' ') + ': ' + g.err + g.out);
    assert.match(g.out + g.err, /Kosmos said: /, args.join(' '));
    assert.doesNotMatch(g.out + g.err, /Saved|Added the note|We could not (save|add|read)/, args.join(' '));
  }
  assert.doesNotMatch(feedback.showText(feedback.today(), 'mara', true), /stranger report 10272|ghost report 10272/);
});

test('#10272 the CLI with no board listening: the save is refused in words, and the token is not sent', { skip: SKIP_POSIX_SHELL }, async (t) => {
  const w = world(t);
  // A listener that is not a Kosmos board: it must never be handed the agent's token.
  const got = [];
  const squat = require('node:http').createServer((req, res) => { got.push(req.headers['x-kosmos-agent-token']); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"code":0,"out":"SAVED\\n","err":""}'); });
  await new Promise((r) => squat.listen(0, '127.0.0.1', r));
  t.after(() => squat.close());
  const r = await cli(['feedback', 'write', 'x'], { AGENT_WORKFORCE_DATA: path.join(SANDBOX, 'blind-data'), KOSMOS_AGENT_TOKEN: w.mara, KOSMOS_AGENT_TOKEN_ONLY: '1', KOSMOS_PORT: String(squat.address().port) });
  assert.equal(r.code, 1, r.out + r.err);
  assert.doesNotMatch(r.out + r.err, /Saved the/);
  assert.ok((r.out + r.err).trim().length > 0, 'it says why');
  assert.doesNotMatch(r.out + r.err, /We could not save that report/, 'one account of what happened, not two that disagree');
  assert.equal(got.filter(Boolean).length, 0, 'the listener never saw the token');
});

test('#11560 a withdrawal goes through the same way, and only ever touches the caller\'s own section', async (t) => {
  const w = world(t);
  assert.equal((await run('write', { body: 'mara keeps this\nmara shared words 11560' }, asAgent(w.mara))).j.code, 0);
  assert.equal((await run('write', { body: 'nina shared words 11560' }, asAgent(w.nina))).j.code, 0);
  const r = await run('withdraw', { start: 'nina shared' }, asAgent(w.mara));
  assert.equal(r.j.code, 7, 'mara has no line starting so: another agent\'s line is not hers to withdraw');
  assert.match(feedback.showText(feedback.today(), 'nina', false), /nina shared words 11560/, 'CONTROL: nina\'s line is untouched');
  const ok = await run('withdraw', { start: 'mara shared' }, asAgent(w.mara));
  assert.equal(ok.j.code, 0, ok.text);
  assert.match(ok.j.out, /^SAVED \d{4}-\d{2}-\d{2}\n/);
  assert.doesNotMatch(feedback.showText(feedback.today(), 'mara', false), /mara shared words/);
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara keeps this/);
  const nobody = await run('withdraw', { start: 'mara keeps' }, {});
  assert.notEqual(nobody.j && nobody.j.code, 0, 'no token: nobody is named, nothing is withdrawn');
  assert.match(feedback.showText(feedback.today(), 'mara', false), /mara keeps this/);
});
