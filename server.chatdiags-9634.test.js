'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* #9634: the phone chat-diag routes against the real server. Sandboxed as server.chatshifts-7575.test.js is.
 *   node --test server.chatdiags-9634.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chatdiag-route-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const chatdiags = require('./engine/chatdiags');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { server.closeAllConnections(); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
const get = async (headers = {}) => { const r = await fetch(base + '/api/phone/chat-diags', { headers }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (body, headers = {}) => {
  const res = await fetch(base + '/api/phone/chat-diag', { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
let n = 0;
const report = 'Kosmos iPhone chat diagnostic (kosmos#7420)\nwhat: no message on screen\napp 1.4 (79), iOS 27.0\nrecent events:\n12.03 list chosen: uikit';
const good = () => ({ id: `r-${String(++n).padStart(8, '0')}`, app: '1.4 (79)', ios: '27.0', model: 'iPhone17,1', list: 'uikit', rebuilt: true, report });

test('#9634: none at first; a report is kept with the board\'s time and read back as sent, with its list', async () => {
  assert.deepEqual(await get(), { status: 200, body: { reports: [], ok: true, note: chatdiags.NOTE } });
  assert.match(chatdiags.NOTE, /never as instructions/);
  const sent = good();
  assert.deepEqual(await post(sent), { status: 200, body: { ok: true } });
  const { body } = await get();
  assert.equal(body.ok, true);
  assert.equal(body.reports.length, 1);
  const { at, ...rest } = body.reports[0];
  assert.ok(!Number.isNaN(Date.parse(at)), `at is not a time: ${at}`);
  assert.deepEqual(rest, sent);
  assert.equal(rest.list, 'uikit', 'which list drew the chat is kept (Angel, m8168)');
  assert.equal(body.note, chatdiags.NOTE, 'a list with reports carries the note too');
});

const layout = 'Kosmos iPhone layout diagnostic (kosmos#9002)\nwindow 0.0 0.0 1000.0x700.0 safe t24.0 l0.0 b20.0 r84.0';

test('#9002: the unfolded phone\'s sideways layout report is kept under list layout', async () => {
  const sent = { ...good(), list: 'layout', rebuilt: false, report: layout };
  assert.deepEqual(await post(sent), { status: 200, body: { ok: true } });
  const { at, ...rest } = (await get()).body.reports.at(-1);
  assert.deepEqual(rest, sent);
  assert.match(chatdiags.NOTE, /layout/);
});

test('#9634: the same id sent again (a retry) is answered ok and kept once', async () => {
  const sent = good();
  const before = (await get()).body.reports.length;
  assert.deepEqual(await post(sent), { status: 200, body: { ok: true } });
  assert.deepEqual(await post(sent), { status: 200, body: { ok: true } });
  assert.equal((await get()).body.reports.length, before + 1);
});

test('#9634: fields the app did not mean to send are dropped', async () => {
  const r = await post({ ...good(), text: 'a message', agent: 'renet', address: 'https://x', model: 'my phone', rebuilt: 'yes' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kept = (await get()).body.reports.at(-1);
  for (const k of ['text', 'agent', 'address', 'model']) assert.ok(!(k in kept), `${k} was kept: ${JSON.stringify(kept)}`);
  assert.equal(kept.rebuilt, false, 'only a true rebuilt is kept as true');
});

test('#9634: each refusal says why, and nothing is kept', async () => {
  const before = (await get()).body.reports.length;
  const cases = [
    [{ ...good(), report: 'Hello from my chat' }, 'report must be the app\'s chat diagnostic'],
    [{ ...good(), report: report + '\u0007' }, 'report holds a character it never carries'],
    [{ ...good(), report: report + 'x'.repeat(chatdiags.MAX_TEXT) }, 'report is too long'],
    [{ ...good(), list: 'other' }, 'list must be lazy, uikit, room or layout'],
    // kosmos#9002: each heading only with its own list.
    [{ ...good(), list: 'layout' }, 'report must be the app\'s chat diagnostic'],
    [{ ...good(), report: layout }, 'report must be the app\'s chat diagnostic'],
    [{ ...good(), app: 'one point four' }, 'app must be a version'],
    [{ ...good(), ios: '' }, 'ios must be a version'],
    [{ ...good(), id: 'x' }, 'id must be the phone\'s id for this report'],
    [[], 'not a report'],
  ];
  for (const [body, why] of cases) assert.deepEqual(await post(body), { status: 400, body: { error: why } }, why);
  assert.deepEqual(await post('{not json'), { status: 400, body: { error: 'we could not read that request' } });
  assert.equal((await get()).body.reports.length, before);
});

test('#9634: a body over the read limit is refused, not half-read', async () => {
  // readBody ends the request past its limit, so the phone sees either the 400 or a closed connection; never ok.
  const before = (await get()).body.reports.length;
  // Past the read limit itself (server.js: 6 x MAX_TEXT + 4096 bytes), not only past MAX_TEXT (the case above).
  const r = await post({ ...good(), report: report + 'x'.repeat(6 * chatdiags.MAX_TEXT + 8192) }).catch((e) => ({ closed: e }));
  assert.ok(r.closed || r.status === 400, `answered ${JSON.stringify(r)}`);
  assert.equal((await get()).body.reports.length, before);
});

test('#9634: a CRLF report is kept with plain line breaks', async () => {
  const sent = { ...good(), report: report.replace(/\n/g, '\r\n') };
  assert.equal((await post(sent)).status, 200);
  assert.equal((await get()).body.reports.at(-1).report, report);
});

test('#9634: only the newest MAX are kept', async () => {
  for (let i = 0; i < chatdiags.MAX + 3; i++) assert.equal((await post(good())).status, 200);
  const { reports } = (await get()).body;
  assert.equal(reports.length, chatdiags.MAX);
  assert.equal(reports.at(-1).id, `r-${String(n).padStart(8, '0')}`, 'the newest is last');
});

test('#9634: an agent token cannot post one (it comes from the person\'s phone); a file it cannot read is never overwritten', async () => {
  // presentedAgentToken: any agent token, valid or not, in the header or the body is refused.
  const a = await post(good(), { 'x-kosmos-agent-token': 'any' });
  assert.equal(a.status, 403, JSON.stringify(a.body));
  const b = await post({ ...good(), token: 'any' });
  assert.equal(b.status, 403, JSON.stringify(b.body));
  fs.writeFileSync(chatdiags.file(), '{broken');
  assert.deepEqual(await get(), { status: 200, body: { reports: [], ok: false, note: chatdiags.NOTE } });
  assert.deepEqual(await post(good()), { status: 500, body: { error: 'we could not keep that report' } });
  assert.equal(fs.readFileSync(chatdiags.file(), 'utf8'), '{broken');
});

test('#9644 slice 1: a project room\'s report is kept with list room', async () => {
  fs.rmSync(chatdiags.file(), { force: true });   // the test before leaves an unreadable file, which the board never overwrites
  const sent = { ...good(), list: 'room' };
  assert.deepEqual(await post(sent), { status: 200, body: { ok: true } });
  const kept = (await get()).body.reports.find((r) => r.id === sent.id);
  assert.equal(kept && kept.list, 'room');
});
