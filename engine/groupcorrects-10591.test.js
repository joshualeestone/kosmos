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
    // Each agent is told which message it got: its own copy's id, the one its envelope showed (m2, m3), not the group's.
    const firstIds = Object.fromEntries(g.results.map((r) => [r.to, r.id]));
    assert.deepEqual(firstIds, { mara: 'm2', raph: 'm3' });
    const sent = tmux.pasted().slice(2);
    assert.equal(sent.length, 2);
    for (const s of sent) {
      const who = s.target.startsWith('=mara-') ? 'mara' : 'raph';
      assert.match(s.text, new RegExp('^\\[message from your colleague leo · m\\d+ · corrects ' + firstIds[who] + ' · also to \\w+ · to answer'), s.text);
    }
    assert.match(sent[0].text, /\] the release is at 4pm$/);
    assert.deepEqual(rows().filter((r) => r.kind === 'message' && r.group === c.group.id).map((r) => r.cites), ['m2', 'm3']);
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

test('kosmos#10591: correcting one copy of a group goes to that agent alone, cites its copy, and counts against the group', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const g = await messages.sendGroupAsync({ fromPane: '%7', to: ['mara', 'raph'], text: 'the release is at 3pm' }, agents);
    const maraCopy = g.results.find((r) => r.to === 'mara').id;
    const c = await messages.correctAsync({ fromPane: '%7', corrects: maraCopy, text: 'mara: 4pm for you' }, agents);
    assert.equal(c.delivery.state, 'placed', JSON.stringify(c));
    const row = rows().find((r) => r.id === c.delivery.id);
    assert.equal(row.to, 'mara');
    assert.equal(row.corrects, g.id);
    assert.match(tmux.pasted()[2].text, new RegExp('· corrects ' + maraCopy + ' · '));
    await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'two' }, agents);
    await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'three' }, agents);
    const over = await messages.correctAsync({ fromPane: '%7', corrects: maraCopy, text: 'four' }, agents);
    assert.equal(over.delivery.state, 'could_not');
    assert.match(over.delivery.because, new RegExp('^' + g.id + ' has been corrected 3 times'));
  });
});

test('kosmos#10591: corrections sent at the same moment still stop at the cap', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    const all = await Promise.all([4, 5, 6, 7, 8].map((h) => messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at ' + h }, agents)));
    assert.equal(all.filter((x) => x.delivery.state === 'could_not').length, 2, JSON.stringify(all));
    assert.equal(tmux.pasted().length, 1 + 3);
  });
});

test('kosmos#10591: a message that never reached its agent is not corrected, and a group copy that never arrived gets none', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const lost = await messages.sendAsync({ fromPane: '%7', to: 'nobody-here', text: 'x' }, agents);
    assert.equal(lost.state, 'could_not');
    // A refused send has no row a correction can name; a message row marked could_not is refused in the same words.
    fs.appendFileSync(messages.LOG, JSON.stringify({ kind: 'message', id: 'm90', from: 'leo', to: 'mara', text: 'x', at: new Date().toISOString(), state: 'could_not' }) + '\n');
    const c = await messages.correctAsync({ fromPane: '%7', corrects: 'm90', text: 'y' }, agents);
    assert.equal(c.delivery.because, 'm90 never reached mara, so there is nothing to correct; send it again instead');
    assert.equal(tmux.pasted().length, 0);
  });
});

test('kosmos#10591: in-flight corrections sharing a send id count once, and neither frees the other\'s place early', async () => {
  await withFleet(['leo', 'mara'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const d = await messages.sendAsync({ fromPane: '%7', to: 'mara', text: 'meet at 3' }, agents);
    const A = 'a'.repeat(32);
    const B = 'b'.repeat(32);
    const C = 'c'.repeat(32);
    const D = 'd'.repeat(32);
    const all = await Promise.all([A, A, B, C, D].map((sid) => messages.correctAsync({ fromPane: '%7', corrects: d.id, text: 'meet at ' + sid[0], sendId: sid }, agents)));
    const refused = all.map((x, i) => [i, x.delivery.state]).filter(([, st]) => st === 'could_not').map(([i]) => i);
    // A (twice, one correction), B and C fill the cap; only D is refused.
    assert.deepEqual(refused, [4], JSON.stringify(all));
    assert.equal(rows().filter((r) => r.corrects === d.id).length, 3);
    assert.equal(tmux.pasted().length, 1 + 3);
  });
});

test('kosmos#10591: an agent with no copy of the first message on record is left out, never shown the group id', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const g = await messages.sendGroupAsync({ fromPane: '%7', to: ['mara', 'raph'], text: 'the release is at 3pm' }, agents);
    const c1 = await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at 4pm' }, agents);
    // Edit the log so raph's copy of the first message is gone; correcting the correction must not cite g.id to raph.
    const kept = rows().filter((r) => !(r.kind === 'message' && r.group === g.id && r.to === 'raph'));
    fs.writeFileSync(messages.LOG, kept.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const before = tmux.pasted().length;
    const c2 = await messages.correctAsync({ fromPane: '%7', corrects: c1.group.id, text: 'at 5pm' }, agents);
    const sent = tmux.pasted().slice(before);
    assert.equal(sent.length, 1, JSON.stringify(c2));
    assert.ok(sent[0].target.startsWith('=mara-'), sent[0].target);
    for (const s of tmux.pasted()) assert.doesNotMatch(s.text, new RegExp('corrects ' + g.id + ' '));
  });
});

test('kosmos#10591: group corrections sent at the same moment each count once, so three go and the fourth is refused', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const g = await messages.sendGroupAsync({ fromPane: '%7', to: ['mara', 'raph'], text: 'the release is at 3pm' }, agents);
    const all = await Promise.all(['4pm', '5pm', '6pm'].map((t) => messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at ' + t }, agents)));
    assert.deepEqual(all.map((x) => (x.group ? x.group.outcome : x.delivery.state)), ['all', 'all', 'all'], JSON.stringify(all));
    const fourth = await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at 7pm' }, agents);
    assert.equal(fourth.delivery.state, 'could_not');
    assert.equal(tmux.pasted().length, 2 + 6);
  });
});

test('kosmos#10591: one send id with new words is a new group correction, counted, so the fourth is refused', async () => {
  await withFleet(['leo', 'mara', 'raph'], async (agents) => {
    armSender('leo-discord');
    const tmux = arm();
    const g = await messages.sendGroupAsync({ fromPane: '%7', to: ['mara', 'raph'], text: 'the release is at 3pm' }, agents);
    const sid = 'e'.repeat(32);
    for (const t of ['4pm', '5pm', '6pm']) {
      const c = await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at ' + t, sendId: sid }, agents);
      assert.equal(c.group && c.group.outcome, 'all', JSON.stringify(c));
    }
    const fourth = await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at 7pm', sendId: sid }, agents);
    assert.equal(fourth.delivery && fourth.delivery.state, 'could_not', JSON.stringify(fourth));
    // Control: the third sent again, same words and send id, is that correction, not refused.
    const again = await messages.correctAsync({ fromPane: '%7', corrects: g.id, text: 'at 6pm', sendId: sid }, agents);
    assert.ok(again.group, JSON.stringify(again));
    assert.equal(tmux.pasted().length, 2 + 6);
  });
});
