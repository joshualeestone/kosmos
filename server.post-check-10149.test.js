'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10149 at the route: a real `/api/post` with `check: true` answers what the post would do and posts nothing,
 * and the CLI's own reads of that answer (the sed expressions, lifted from install/kosmos and run by the real sed)
 * find the note and the names. Harness as in server.post-ambiguous-4653.test.js.
 *
 *   node --test server.post-check-10149.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-post-check-10149-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-post-check-10149-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const TMPS = [];
const tmp = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-post-check-10149-' + tag + '-')); TMPS.push(d); return d; };
process.env.AGENT_WORKFORCE_WORKERS = tmp('work');
process.env.AGENT_WORKFORCE_PROJECTS = tmp('proj');
process.env.AGENT_WORKFORCE_LAUNCH = tmp('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, drainOutboxNow } = require('./server');
const outbox = require('./engine/outbox');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const messagesEngine = require('./engine/messages');
const chatEngine = require('./engine/chat');
const projects = require('./engine/projects');

/* The CLI's reads of a check's answer, exactly as install/kosmos has them. */
const CLI_SRC = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
const SED_NOTE = (/_cnote=\$\(printf '%s' "\$body" \| sed -n '([^']+)'\)/.exec(CLI_SRC) || [])[1];
const SED_WAKE = (/_cwake=\$\(printf '%s' "\$body" \| sed -n '([^']+)' \|/.exec(CLI_SRC) || [])[1];

let board;
test.before(async () => {
  await start(0);
  board = fleet.install([
    fleet.agent('leo', { state: 'idle' }),
    fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
    fleet.agent('frost', { state: 'idle', displayName: 'Sub Zero' }),
  ]);
  chatEngine.setRunner((args) => {
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chatEngine.setDryRun(false);
});
test.after(() => {
  messagesEngine.resetForTests(); chatEngine.setRunner(null); chatEngine.setDryRun(true);
  if (board) board.restore();
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, ...TMPS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

let PID = null;
async function call(text, extra) {
  if (!PID) { const p = projects.create({ name: 'Check 10149' }); for (const a of ['leo', 'subzero', 'frost']) projects.addAgent(p.id, a); PID = p.id; }
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/post`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('leo').token },
    body: JSON.stringify({ project: PID, text, from_pane: '', ...extra }),
  });
  return { status: res.status, raw: await res.text() };
}
const sed = (expr, raw) => execFileSync('sed', ['-n', expr], { input: raw, encoding: 'utf8' }).trim();
const roomRows = () => messagesEngine.list().filter((m) => m && m.project === PID);

test('the CLI reads were found in install/kosmos (the lifts are not vacuous)', () => {
  assert.ok(SED_NOTE && SED_NOTE.includes('ambiguousNote'), 'could not lift the note read');
  assert.ok(SED_WAKE && SED_WAKE.includes('wouldWake'), 'could not lift the names read');
});

test('a real check answers checked, with the note where kosmos post reads it, and posts nothing', async () => {
  const { raw } = await call('@Sub-Zero please look', { check: true });
  const d = JSON.parse(raw).delivery;
  assert.equal(d.state, 'checked', raw.slice(0, 300));
  assert.match(d.ambiguousNote, /^@Sub-Zero could mean Sub Zero \(@frost\) or Sub-Zero \(@subzero\), so it reached neither/);
  assert.equal(sed(SED_NOTE, raw), d.ambiguousNote);
  assert.ok(raw.startsWith('{"delivery":{"state":"checked"'), 'the CLI matches the answer by this opening');
  assert.equal(roomRows().length, 0, 'nothing is in the room');
});

test('a real check names who would be woken, where kosmos post reads them', async () => {
  const { raw } = await call('Leo -> subzero: please look', { check: true });
  const d = JSON.parse(raw).delivery;
  assert.equal(d.state, 'checked');
  assert.deepEqual(d.wouldWake, ['subzero']);
  assert.equal(sed(SED_WAKE, raw), '"subzero"');
  assert.equal(sed(SED_NOTE, raw), '');
  assert.equal(roomRows().length, 0);
});

test('CONTROL: the same post without check is in the room; check: false too', async () => {
  const sent = JSON.parse((await call('Leo -> subzero: please look')).raw).delivery;
  assert.ok(['placed', 'unconfirmed'].includes(sent.state));
  assert.equal(roomRows().length, 1);
  const f = JSON.parse((await call('Leo -> frost: and you', { check: false })).raw).delivery;
  assert.ok(['placed', 'unconfirmed'].includes(f.state));
  assert.equal(roomRows().length, 2);
});

test('check must be true or false: anything else is refused and posts nothing', async () => {
  const before = roomRows().length;
  for (const v of ['true', 1, null, {}]) {
    const r = await call('Leo -> subzero: value', { check: v });
    assert.equal(r.status, 400, JSON.stringify(v));
    assert.match(r.raw, /check must be true or false/);
  }
  assert.equal(roomRows().length, before);
});

test('a check with a file copies no file and is checked under the file\'s name', async () => {
  const before = roomRows().length;
  const d = JSON.parse((await call('', { check: true, file: '/nonexistent/folder/report.md' })).raw).delivery;
  assert.equal(d.state, 'checked', JSON.stringify(d));
  assert.equal(roomRows().length, before);
});

/* ---- review round 1: the hold is decided in the send ---- */
test('hold_unreached: a real post that names two members by one @-word is not posted, and says why', async () => {
  const before = roomRows().length;
  const { raw } = await call('@Sub-Zero please look', { hold_unreached: true });
  const d = JSON.parse(raw).delivery;
  assert.equal(d.state, 'checked', raw.slice(0, 300));
  assert.equal(d.held, true);
  assert.equal(sed(SED_NOTE, raw), d.ambiguousNote);
  assert.ok(raw.startsWith('{"delivery":{"state":"checked"'));
  assert.equal(roomRows().length, before, 'nothing joined the room');
});

test('hold_unreached CONTROL: a post that reaches the one it names is posted; a bad value is refused', async () => {
  const before = roomRows().length;
  const d = JSON.parse((await call('Leo -> frost: held or not', { hold_unreached: true })).raw).delivery;
  assert.ok(['placed', 'unconfirmed'].includes(d.state), JSON.stringify(d));
  assert.equal(roomRows().length, before + 1);
  const bad = await call('Leo -> frost: x', { hold_unreached: 'yes' });
  assert.equal(bad.status, 400);
  assert.match(bad.raw, /hold_unreached must be true or false/);
});

test('a refused check through the route leaves no row for the person to see', async () => {
  const p = projects.create({ name: 'Check 10149 other' });
  projects.addAgent(p.id, 'subzero');
  const rows = () => messagesEngine.list().length;
  const before = rows();
  const post = (extra) => fetch(`http://127.0.0.1:${server.address().port}/api/post`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('leo').token },
    body: JSON.stringify({ project: p.id, text: 'hello', from_pane: '', ...extra }) }).then((r) => r.json());
  const c = await post({ check: true });
  assert.equal(c.delivery.state, 'could_not', JSON.stringify(c));
  assert.equal(rows(), before, 'a check by an agent who is not on the project wrote nothing');
  const real = await post({});
  assert.equal(real.delivery.state, 'could_not');
  assert.equal(rows(), before + 1, 'CONTROL: the real refusal is recorded');
});

test('an @-word two members share holds the post even when a member is woken', async () => {
  const before = roomRows().length;
  const d = JSON.parse((await call('Leo -> frost: and @Sub-Zero please look', { hold_unreached: true })).raw).delivery;
  assert.equal(d.state, 'checked', JSON.stringify(d));
  assert.equal(d.held, true);
  assert.equal(roomRows().length, before);
});

test('a check that reached the outbox is dropped by the drain, never posted; CONTROL: a kept post is posted', async () => {
  await call('Leo -> frost: make the room', {});
  for (const e of outbox.list()) outbox.finish ? outbox.finish(e.id, null) : null;
  const before = roomRows().length;
  outbox.keep({ verb: 'post', body: { project: PID, text: 'Leo -> frost: a kept check', from_pane: '', check: true }, from: 'leo' });
  drainOutboxNow();
  assert.equal(roomRows().length, before, 'the check was not posted');
  assert.equal(outbox.list().length, 0, 'and it does not wait to be tried again');
  outbox.keep({ verb: 'post', body: { project: PID, text: 'Leo -> frost: a kept post', from_pane: '' }, from: 'leo' });
  drainOutboxNow();
  assert.equal(roomRows().length, before + 1, 'CONTROL: the same entry without the mark is posted');
});
