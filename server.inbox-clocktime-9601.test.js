'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#9601: `kosmos inbox --since 08:00`, a clock time with no date, is today at that time on this computer's clock
 * (the same local reading as "YYYY-MM-DD HH:MM"). One still ahead today is refused with a sentence that says so, never
 * read as yesterday. An out-of-range one is refused like any other bad time.
 *
 *   node --test server.inbox-clocktime-9601.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9601-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const sendertoken = require('./engine/sendertoken');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, chat.threadFile(chat.DIRECT, 'leo')]);

const WHO = 'leo';
const MIN = 60 * 1000;
let base;
const now = Date.now();
const pad = (n) => String(n).padStart(2, '0');
const clockOf = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
  const placed = { state: chat.DELIVERY.PLACED };
  chat.appendMessage(chat.DIRECT, WHO, { text: 'older one', at: new Date(now - 40 * MIN).toISOString(), delivery: placed });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'newer one', at: new Date(now - 5 * MIN).toISOString(), delivery: placed });
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

async function get(p) {
  const board = fleet.install([fleet.agent(WHO, { state: 'idle' })]);
  const tok = sendertoken.mint(WHO).token;
  try {
    const res = await fetch(base + p, { headers: { 'x-kosmos-agent-token': tok } });
    return { code: res.status, text: await res.text() };
  } finally { sendertoken.revoke(WHO); board.restore(); }
}

test('#9601: --since HH:MM is today at that time on this computer\'s clock', async (t) => {
  const at = now - 20 * MIN;
  if (!sameDay(now - 40 * MIN, now)) { t.skip('within 40 minutes of midnight: the older message is yesterday'); return; }
  const r = await get('/api/inbox?as=text&since=' + encodeURIComponent(clockOf(at)));
  assert.equal(r.code, 200, r.text);
  assert.match(r.text, /newer one/);
  assert.doesNotMatch(r.text, /older one/, 'a bare clock time did not filter: ' + r.text);
  // Control: the same moment written with today's date gives the same answer, so the clock time is read as local today.
  const d = new Date(at);
  const dated = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + clockOf(at);
  const r2 = await get('/api/inbox?as=text&since=' + encodeURIComponent(dated));
  assert.equal(r2.text, r.text);
  // Seconds are read too.
  assert.equal((await get('/api/inbox?as=text&since=' + encodeURIComponent(clockOf(at) + ':00'))).text, r.text);
});

test('#9601: a one-digit hour reads as its two-digit form', async () => {
  const one = await get('/api/inbox?as=text&since=0:00');
  const two = await get('/api/inbox?as=text&since=00:00');
  assert.equal(one.code, 200, one.text);
  assert.equal(one.text, two.text);
});

test('#9601: a clock time still ahead today is refused with a sentence, not read as yesterday', async (t) => {
  const d = new Date(Date.now());
  if (d.getHours() * 60 + d.getMinutes() >= 23 * 60 + 57) { t.skip('within three minutes of 23:59'); return; }
  const r = await get('/api/inbox?as=text&since=23:59');
  assert.equal(r.code, 400, r.text);
  assert.match(r.text, /--since 23:59 is still ahead today on this computer's clock; for an earlier day give the date too/);
  // Control: a time already past today is accepted.
  assert.equal((await get('/api/inbox?as=text&since=00:00')).code, 200);
});

test('#9601: an out-of-range clock time is refused like any bad time, and the sentence names the new form', async () => {
  for (const bad of ['24:00', '8:60', '08:00:61', '123:00', '08']) {
    const r = await get('/api/inbox?as=text&since=' + encodeURIComponent(bad));
    assert.equal(r.code, 400, bad + ': ' + r.text);
    assert.match(r.text, /--since takes a date and a clock time, .* or a clock time alone for today, like 08:00/, bad);
  }
});
