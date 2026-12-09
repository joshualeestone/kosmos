'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10591 slice 2b: `kosmos msg --corrects <id> <words>` (messages.correctAsync): new words for a message the
 * sender sent, to the agents it went to, each envelope saying "corrects <id>"; neither counted against nor refused by
 * the hourly limit, and capped at CORRECTIONS_MAX per message instead.
 *
 *   node --test engine/groupcorrects-10591.test.js
 */

const os = require('node:os');
const path = require('node:path');

// Sandboxed BEFORE any engine require: this writes a message log (and the limit setting) under store.ROOT.
const SANDBOX = path.join(os.tmpdir(), 'kosmos-groupcorrects-10591-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'Projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const chat = require('./chat');
const messages = require('./messages');
const limits = require('./limits');
const fleet = require('../test-support/fleet');

test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/** A tmux that answers every call as healthy, and the messages it was asked to paste, with their targets. */
function arm() {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  return {
    pasted() {
      const out = [];
      let cur = '';
      let target = null;
      for (const a of calls) {
        if (a[0] === 'set-buffer') cur += a[a.length - 1];
        else if (a[0] === 'paste-buffer') target = a[a.length - 1];
        else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && cur) { out.push({ text: cur, target }); cur = ''; }
      }
      return out;
    },
  };
}
const armSender = (session) => messages.setRunner(() => ({ ok: true, session }));
const rows = () => {
  try { return fs.readFileSync(messages.LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
};
async function withFleet(names, fn) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })));
  try { return await fn(board.agents); } finally { board.restore(); }
}

test.beforeEach(() => {
  chat.resetForTests();
  messages.resetForTests();
  require('./roomloop').resetForTests();
  try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ }
  try { fs.rmSync(limits.FILE, { force: true }); } catch { /* fresh */ }
});

test('kosmos#10591: correcting a group sends the new words to its agents, each envelope citing the group', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const g = await messages.sendGroupAsync({ fromPane: '%7', to: ['mara', 'raph'], text: 'the release is at 3pm' }, agents);
    assert.equal(g.id, 'm1');
    const c = await messages.correctAsync({ fromPane: '%7', corrects: 'm1', text: 'the release is at 4pm' }, agents);
    assert.ok(c.group, JSON.stringify(c));
    assert.equal(c.group.outcome, 'all');
    const groupRows = rows().filter((r) => r.kind === 'group');
    assert.deepEqual(groupRows.map((r) => [r.id, r.corrects || null]), [['m1', null], [c.group.id, 'm1']]);
    assert.deepEqual(rows().filter((r) => r.kind === 'message' && r.group === c.group.id).map((r) => [r.to, r.corrects]), [['mara', 'm1'], ['raph', 'm1']]);
    const sent = tmux.pasted().slice(2);
    assert.equal(sent.length, 2);
    for (const s of sent) assert.match(s.text, /^\[message from your colleague leo · m\d+ · corrects m1 · also to \w+ · to answer/);
    assert.match(sent[0].text, /\] the release is at 4pm$/);
  });
});

test('kosmos#10591: correcting a message to one agent goes to that agent, citing it', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    const c = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 4' }, agents);
    assert.equal(c.delivery.state, 'placed', JSON.stringify(c));
    assert.equal(rows().find((r) => r.id === c.delivery.id).corrects, d.id);
    assert.match(tmux.pasted()[1].text, new RegExp('· ' + c.delivery.id + ' · corrects ' + d.id + ' · '));
  });
});

test('kosmos#10591: a correction is neither refused nor counted by the hourly limit', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    arm();
    assert.equal(limits.write({ on: true, perHour: 10 }).ok, true);
    const first = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    for (let i = 0; i < 9; i++) await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'note ' + i }, agents);
    // Control: the pair is at its limit, so one more plain message is refused.
    const over = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'one more' }, agents);
    assert.equal(over.state, 'could_not');
    assert.match(over.because, /exchanged 10 messages in the last hour/);
    const c = await messages.correctAsync({ fromPane: '%7', corrects: first.id, text: 'meet at 4' }, agents);
    assert.equal(c.delivery.state, 'placed', JSON.stringify(c));
  });
});

test('kosmos#10591: one message is corrected at most CORRECTIONS_MAX times, a correction of a correction counting', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    const c1 = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 4' }, agents);
    // A correction of the correction cites the first message.
    const c2 = await messages.correctAsync({ fromPane: '%7', corrects: c1.delivery.id, text: 'meet at 5' }, agents);
    assert.equal(rows().find((r) => r.id === c2.delivery.id).corrects, d.id);
    assert.match(tmux.pasted()[2].text, new RegExp('· corrects ' + d.id + ' · '));
    const sid = 'b'.repeat(32);
    const c3 = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 6', sendId: sid }, agents);
    assert.equal(c3.delivery.state, 'placed');
    assert.equal(messages.CORRECTIONS_MAX, 3);
    const c4 = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 7' }, agents);
    assert.equal(c4.delivery.state, 'could_not');
    assert.equal(c4.delivery.because, d.id + ' has been corrected 3 times already, so nothing was sent; to change it again, send a new message');
    // The third correction sent again (its send id) is that correction, not a fourth: it is answered, not refused.
    const again = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 6', sendId: sid }, agents);
    assert.notEqual(again.delivery.state, 'could_not', JSON.stringify(again));
    assert.equal(again.delivery.id, c3.delivery.id);
    assert.equal(tmux.pasted().length, 4);
  });
});

test('kosmos#10591: only the sender can correct, refused with the same words as an id that does not exist', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    armSender('raph-discord');
    const theirs = await messages.correctAsync({ fromPane: '%9', corrects: d.id, text: 'meet at 4' }, agents);
    const none = await messages.correctAsync({ fromPane: '%9', corrects: 'm99', text: 'meet at 4' }, agents);
    assert.equal(theirs.delivery.state, 'could_not');
    assert.equal(theirs.delivery.because, 'there is no message ' + d.id + ' sent by you to correct');
    assert.equal(none.delivery.because, 'there is no message m99 sent by you to correct');
    assert.equal(rows().filter((r) => r.corrects).length, 0);
    // A refusal is an event, attributed to the one who asked.
    assert.ok(rows().some((r) => r.kind !== 'message' && r.kind !== 'group' && JSON.stringify(r).includes('sent by you to correct')));
  });
});

test('kosmos#10591: a correction with the same words as the message is still sent, not folded into it', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    const c = await messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at 3' }, agents);
    assert.equal(c.delivery.state, 'placed');
    assert.notEqual(c.delivery.id, d.id);
    assert.equal(tmux.pasted().length, 2);
  });
});

test('kosmos#10591: a malformed id is refused before anything is read', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    arm();
    const c = await messages.correctAsync({ fromPane: '%7', corrects: 'yesterday', text: 'x' }, agents);
    assert.equal(c.delivery.because, '--corrects takes a message id like m12');
  });
});
