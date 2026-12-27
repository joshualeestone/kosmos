'use strict';

/**
 * kosmos#11910 review 7: a relay kept while its sender's Kosmos was not the open one is dropped by the outbox drain when
 * its recipient already has the post (it would only repeat what they have), and its sender, told it would be
 * delivered, is told in its own pane that it was not sent and why. Control: an ordinary kept message is not dropped.
 *
 *   node --test server.relayfold-11910.test.js
 */

require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-relayfold-11910-'));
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
const { start, server } = app;
const status = require('./engine/status');
const create = require('./engine/create');
const chat = require('./engine/chat');
const messages = require('./engine/messages');
const outbox = require('./engine/outbox');
const fleet = require('./test-support/fleet');

const NAMES = ['kai', 'mara', 'leo'];

test.before(async () => {
  status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
  await start(0);
  for (const n of NAMES) fs.mkdirSync(create.workerDir(n), { recursive: true });
});
test.after(() => { server.close(); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('a kept relay to the agent who holds the post is dropped and its sender told; control: a kept plain message is not dropped', async () => {
  fs.mkdirSync(path.dirname(messages.LOG), { recursive: true });
  fs.appendFileSync(messages.LOG, JSON.stringify({ kind: 'post', id: 'm900', project: 'p', from: 'you', operator: true, to: NAMES, text: 'can someone fix the login page', outcomes: {}, at: new Date().toISOString() }) + '\n');
  assert.equal(messages.react({ project: 'p', of: 'm900', from: 'mara', members: NAMES, claim: 'claim' }).ok, true);
  const told = [];
  const real = chat.deliverAutomaticAsync;
  chat.deliverAutomaticAsync = async (to, line) => { told.push({ to, line }); return { state: chat.DELIVERY.PLACED }; };
  try {
    assert.equal(outbox.keep({ verb: 'msg', body: { to: 'mara', text: 'this one is yours', in_reply_to: 'm900' }, from: 'kai' }).ok, true);
    const first = app.drainOutboxNow();
    assert.equal(first.delivered, 0, JSON.stringify(first));
    assert.equal(first.waiting, 0, 'the refused relay was kept for another try: ' + JSON.stringify(first));
    assert.equal(app.drainOutboxNow().waiting, 0, 'the dropped relay came back');
    await new Promise((r) => setImmediate(r));
    assert.equal(told.length, 1, 'its sender was not told: ' + JSON.stringify(told));
    assert.equal(told[0].to, 'kai');
    assert.match(told[0].line, /^\[from Kosmos\] Your kept message to mara was not sent: mara already claimed m900 \(just now\), so nothing was sent: it is theirs\. If this is something else they need, not a relay, send it again without --in-reply-to;/);
    assert.ok(!messages.record().rows.some((r) => r.kind === 'message' && r.from === 'kai' && r.to === 'mara'), 'the relay was typed anyway');

    // CONTROL: the same kept message without the citation passes this card's check and reaches the typing step. This
    // sandbox cannot type into a pane (AGENT_WORKFORCE_DRY_RUN), so it is kept for another try, never dropped.
    assert.equal(outbox.keep({ verb: 'msg', body: { to: 'mara', text: 'this one is yours' }, from: 'kai' }).ok, true);
    const ctl = app.drainOutboxNow();
    assert.equal(ctl.waiting, 1, 'CONTROL: a kept plain message was dropped: ' + JSON.stringify(ctl));
    const last = messages.record().rows.filter((r) => r.kind === 'refused' && r.from === 'kai').pop();
    assert.doesNotMatch(last.because, /already claimed/, 'CONTROL: a plain message was refused as a relay');
    assert.equal(told.length, 1, 'CONTROL: a message kept for another try told its sender it was not sent');
  } finally { chat.deliverAutomaticAsync = real; }
});
