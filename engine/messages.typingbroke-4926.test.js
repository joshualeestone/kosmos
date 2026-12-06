'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4926: a room post that reached its members must never be answered as a failure. A member whose typing path THREW
 * (not one that answered could_not) used to throw the whole post after every other member had been typed into and
 * before the row was written, so the sender read "refused", posted again, and with no row the retry was not folded:
 * every other member got it twice. Now that member is unconfirmed, the row is written, and a retry folds into it.
 *
 *   node --test engine/messages.typingbroke-4926.test.js
 */
const os = require('node:os');
const path = require('node:path');
// Sandboxed BEFORE any engine require: this writes a message log under store.ROOT.
const SANDBOX = path.join(os.tmpdir(), 'kosmos-messages-typingbroke-4926-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const chat = require('./chat');
const messages = require('./messages');
const fleet = require('../test-support/fleet');

process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const MEMBERS = ['ava', 'bix', 'cy', 'dee'];

function arm() {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => new Promise((r) => setTimeout(r, 2)));
  return calls;
}
const enters = (calls) => calls.filter((a) => a[0] === 'send-keys' && a[a.length - 1] === 'Enter').map((a) => a[a.indexOf('-t') + 1]);

async function withRoom(fn) {
  const board = fleet.install(MEMBERS.map((n) => fleet.agent(n, { state: 'idle' })));
  try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ }
  try {
    return await fn(board.snapshot ? board.snapshot() : board.roster);
  } finally {
    board.restore();
    chat.resetForTests();
    if (typeof messages.resetForTests === 'function') messages.resetForTests();
    require('./roomloop').resetForTests();   // kosmos#7246 slice 2: the per-project agent-wake cap starts empty each test
  }
}

/* The agent ava posts to the room; its members are the other three. One of them (cy) has a typing path that throws. */
function breakOne(roster, name, how) {
  const real = { a: chat.deliverAsync, s: chat.deliver, aa: chat.deliverAutomaticAsync, sa: chat.deliverAutomatic };
  const boom = (n, ...rest) => { if (n === name) { if (how === 'reject') return Promise.reject(new Error('typing into ' + n + ' broke')); throw new Error('typing into ' + n + ' broke'); } return null; };
  chat.deliverAsync = (n, ...rest) => boom(n) || real.a(n, ...rest);
  chat.deliverAutomaticAsync = (n, ...rest) => boom(n) || real.aa(n, ...rest);
  chat.deliver = (n, ...rest) => boom(n) || real.s(n, ...rest);
  chat.deliverAutomatic = (n, ...rest) => boom(n) || real.sa(n, ...rest);
  return () => Object.assign(chat, { deliverAsync: real.a, deliver: real.s, deliverAutomaticAsync: real.aa, deliverAutomatic: real.sa });
}
const agentPost = (roster, text, sync) => {
  const sender = { ok: true, card: roster.find((c) => c.sessionName === 'ava') };
  const members = roster.map((c) => c.sessionName);
  const input = { sender, project: 'room4926', projectName: 'Room', text };
  return sync ? messages.sendPost(input, roster, members) : messages.sendPostAsync(input, roster, members);
};
const rows = () => messages.list().filter((r) => r.kind === 'post' && r.project === 'room4926');

for (const how of ['reject', 'throw']) {
  test('#4926 (' + how + '): a post that reached the room is recorded and answered unconfirmed, never refused; a retry folds into it', async () => {
    await withRoom(async (roster) => {
      const calls = arm();
      const restore = breakOne(roster, 'cy', how);
      try {
        // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
        const d = await agentPost(roster, '@all the build is green', false);
        assert.ok(!d.because || d.state !== chat.DELIVERY.COULD_NOT, 'refused: ' + d.because);
        assert.equal(d.state, chat.DELIVERY.UNCONFIRMED, 'a post that reached two of three members was answered ' + d.state);
        assert.equal(d.outcomes.cy, chat.DELIVERY.UNCONFIRMED);
        assert.equal(rows().length, 1, 'the post was not recorded');
        const first = enters(calls).length;
        assert.equal(first, 2, 'fixture: bix and dee were not both typed into');
        // The sender, told "unconfirmed, do not re-post", posts it again anyway: the twin folds, nobody is typed into twice.
        const again = await agentPost(roster, '@all the build is green', false);
        assert.equal(again.duplicate, true, 'the retry was posted a second time');
        assert.equal(enters(calls).length, first, 'a member was typed into twice');
        assert.equal(rows().length, 1, 'the retry was recorded as a second post');
      } finally { restore(); }
    });
  });
}

test('#4926: the synchronous path (outbox drain) records a post whose one member\'s typing threw, too', async () => {
  await withRoom(async (roster) => {
    arm();
    chat.setPauser(() => {});
    const restore = breakOne(roster, 'cy', 'throw');
    try {
      // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
      const d = await agentPost(roster, '@all sync post', true);
      assert.equal(d.state, chat.DELIVERY.UNCONFIRMED, 'answered ' + d.state + (d.because ? ': ' + d.because : ''));
      assert.equal(rows().length, 1, 'the post was not recorded');
    } finally { restore(); }
  });
});

test('#4926: a post where EVERY member\'s typing threw is recorded unconfirmed too (each may have been typed), so it is never re-posted blind', async () => {
  await withRoom(async (roster) => {
    arm();
    const restores = ['bix', 'cy', 'dee'].map((n) => breakOne(roster, n, 'throw'));
    try {
      // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
      const d = await agentPost(roster, '@all nobody', false);
      // Each member's throw is "may have reached", so the post is recorded unconfirmed and the sender told not to re-post.
      assert.equal(d.state, chat.DELIVERY.UNCONFIRMED);
      assert.equal(rows().length, 1);
    } finally { restores.reverse().forEach((r) => r()); }
  });
});

const roomhold = require('./roomhold');
const withDeliverAuto = (fn) => { const real = { a: chat.deliverAutomaticAsync }; chat.deliverAutomaticAsync = fn(real.a); return () => { chat.deliverAutomaticAsync = real.a; }; };
const postAs = (roster, who, text, extra) => messages.sendPostAsync(Object.assign({ sender: { ok: true, card: roster.find((c) => c.sessionName === who) }, project: 'room4926', projectName: 'Room', text }, extra || {}), roster, roster.map((c) => c.sessionName));

test('#4926 review 1 (Opus): an answer to the member\'s OWN post held on the quota is kept as asking it (not dropped as stale; under a day, unanswered)', async () => {
  await withRoom(async (roster) => {
    arm();
    roomhold.forget('bix');
    // kosmos#7246 slice 2: bix's question asks cy, so a reply to it wakes bix (a post that asked no one would not).
    const mine = await postAs(roster, 'bix', '@cy which branch should I use?');
    assert.ok(mine.id, 'fixture: bix\'s question was not posted');
    // bix is now held on the shared quota: its automatic deliveries answer held.
    const restore = withDeliverAuto((real) => (n, ...rest) => (n === 'bix' ? Promise.resolve({ state: chat.DELIVERY.COULD_NOT, held: true }) : real(n, ...rest)));
    try {
      const ans = await postAs(roster, 'cy', 'use main', { replyTo: mine.id });
      assert.equal(ans.outcomes && ans.outcomes.bix, roomhold.HELD, 'fixture: the answer was not held for bix');
      assert.deepEqual(roomhold.heldIn('bix', 'room4926'), [roomhold.addressedId(ans.id)], 'the answer to bix\'s own question was held unmarked');
      // CONTROL: a plain post (no answer, no @) held on the quota is kept unmarked.
      // kosmos#7246 slice 2: an unaddressed member is quiet now: a plain post never reaches bix's quota hold, so it is
      // quiet and nothing is held for it, marked or not.
      const plain = await postAs(roster, 'cy', 'unrelated note');
      assert.equal(plain.outcomes && plain.outcomes.bix, roomhold.QUIET, 'control: a plain post was not quiet for bix');
      assert.ok(!roomhold.heldIn('bix', 'room4926').some((h) => h === plain.id || h === roomhold.addressedId(plain.id)), 'control: a quiet post was held');
    } finally { restore(); roomhold.forget('bix'); }
  });
});

test('#4926 review 1 (Opus): the held line riding a typed arrival leaves out a stale post and names a fresh one', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    roomhold.forget('dee');
    const before = await postAs(roster, 'cy', 'before the stop');   // real rows, so the record reader keeps them
    /* kosmos#7432: reported flaky under load, assertion text not kept. staleHeld's rule is strictly-after
       (stoppedAt > at), and a stop stamped "now" could share the earlier post's millisecond (a stop stamped AT it fails
       every run). That tie is likelier on an idle machine than a loaded one, so it may not be the reported flake; it is
       closed here regardless: the stop is 1 ms after the earlier post, and the later post is posted 2 ms or more past
       the stop. The assert below names a later post at or before the stop (only a wall clock stepping back) by name. */
    const stopAt = Date.parse(before.at) + 1;
    fs.appendFileSync(messages.LOG, JSON.stringify({ kind: 'valve', from: 'cy', to: 'room4926', project: 'room4926', at: new Date(stopAt).toISOString(), because: 'loop', stopped: true }) + '\n');
    while (Date.now() <= stopAt + 1) await new Promise((r) => setTimeout(r, 2));
    const after = await postAs(roster, 'cy', 'after the stop');
    assert.ok(Date.parse(after.at) > stopAt, 'fixture: the later post is not after the stop');
    roomhold.forget('dee');
    roomhold.hold('dee', 'room4926', before.id); roomhold.hold('dee', 'room4926', after.id);
    assert.deepEqual([...messages.staleHeld('room4926', [before.id, after.id])], [before.id], 'fixture: the stop did not make only the earlier post stale');
    calls.length = 0;
    await postAs(roster, 'ava', '@dee a question for you');
    const typed = calls.map((a) => a.join(' ')).join('\n');
    assert.ok(typed.includes('(' + after.id + ')'), 'fixture: the typed arrival carried no held line naming the fresh post (cannot see the drop)');
    assert.ok(!new RegExp('\\b' + before.id + '\\b').test(typed), 'a stale held post rode the arrival');
    roomhold.forget('dee');
  });
});

test('#4926 R2: the held line riding a typed arrival leaves out an ask the member answered, and names one it did not', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    roomhold.forget('dee');
    const asked = await postAs(roster, 'cy', '@dee which file?');
    const open = await postAs(roster, 'cy', '@dee and which branch?');
    await postAs(roster, 'dee', 'hello.txt', { replyTo: asked.id });   // dee answered the first in the room
    roomhold.forget('dee');
    roomhold.hold('dee', 'room4926', roomhold.addressedId(asked.id)); roomhold.hold('dee', 'room4926', roomhold.addressedId(open.id));
    calls.length = 0;
    await postAs(roster, 'ava', '@dee one more');
    const typed = calls.map((a) => a.join(' ')).join('\n');
    assert.ok(new RegExp('\\b' + open.id + '\\b').test(typed), 'fixture: the typed arrival carried no held line naming the unanswered ask');
    assert.ok(!new RegExp('\\b' + asked.id + '\\b').test(typed), 'an ask the member had answered rode the arrival');
    roomhold.forget('dee');
  });
});

test('#4926 review 1 (Opus): a post the members got but the record could not take is answered unconfirmed, not refused', async () => {
  await withRoom(async (roster) => {
    arm();
    const real = fs.appendFileSync;
    fs.appendFileSync = (f, ...rest) => { if (f === messages.LOG) throw new Error('ENOSPC: no space left'); return real(f, ...rest); };
    let d;
    try { d = await agentPost(roster, 'cannot be recorded', false); } finally { fs.appendFileSync = real; }
    assert.equal(d.state, chat.DELIVERY.UNCONFIRMED, 'answered ' + d.state);
    assert.match(String(d.because), /could not be recorded/);
    /* kosmos#7414: install/kosmos finds the mark by its place in the board's answer (right after the reason), so a
       reordered answer would read as "the post is in the room" for a post the room never recorded. Pinned here on the
       real answer, as the CLI reads it (server.js sends { delivery } as is). */
    assert.equal(d.unrecorded, true);
    assert.match(JSON.stringify({ delivery: d }), /^\{"delivery":\{"state":"unconfirmed","because":"[^"]*","unrecorded":true[,}]/);
  });
});

test('#4926 review 2 (Sonnet): a throw BEFORE the typing path (nothing typed) is could_not; every member that way is refused, no row', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    const real = roomhold.shouldHold;
    let broken = ['cy'];
    roomhold.shouldHold = (o) => { if (broken.includes(o.name)) throw new Error('lookup broke'); return real(o); };
    try {
      // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
      const d = await agentPost(roster, '@all one member unreachable', false);
      assert.equal(d.outcomes.cy, chat.DELIVERY.COULD_NOT, 'a member nothing was typed into was recorded as maybe reached');
      assert.equal(enters(calls).length, 2, 'fixture: the other two were not typed into');
      assert.equal(rows().length, 1);
      broken = ['bix', 'cy', 'dee'];
      const none = await agentPost(roster, '@all nobody reachable', false);
      assert.equal(none.state, chat.DELIVERY.COULD_NOT, 'a post typed to nobody was not refused: ' + none.state);
      assert.equal(rows().filter((r) => r.text && r.text.includes('nobody reachable')).length, 0, 'a post typed to nobody was recorded');
    } finally { roomhold.shouldHold = real; }
  });
});

test('#4926 review 2 (Sonnet): a re-post of a post that reached the room but could not be recorded folds; nobody is typed into twice', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    const real = fs.appendFileSync;
    fs.appendFileSync = (f, ...rest) => { if (f === messages.LOG) throw new Error('ENOSPC'); return real(f, ...rest); };
    try {
      const d = await agentPost(roster, 'unrecorded once', false);
      assert.equal(d.state, chat.DELIVERY.UNCONFIRMED);
      const typed = enters(calls).length;
      const again = await agentPost(roster, 'unrecorded once', false);
      assert.equal(again.duplicate, true, 'the re-post was sent again');
      // kosmos#7414: the folded twin keeps the mark in its place too, so the CLI says the same for it.
      assert.match(JSON.stringify({ delivery: again }), /^\{"delivery":\{"state":"unconfirmed","because":"[^"]*","unrecorded":true[,}]/);
      assert.equal(enters(calls).length, typed, 'a member was typed into twice');
    } finally { fs.appendFileSync = real; }
  });
});

test('#4926 review 2 (Sonnet): a throw from the quoted-words pass after delivery does not turn a landed post into "refused"', async () => {
  await withRoom(async (roster) => {
    arm();
    const earlier = 'an earlier post by cy whose words the quote pass will read back';
    await postAs(roster, 'cy', earlier);
    const real = chat.cleanMessage;
    chat.cleanMessage = (t) => { if (t === earlier) throw new Error('quote pass broke'); return real(t); };
    let d;
    try { d = await agentPost(roster, 'a later post by ava', false); } finally { chat.cleanMessage = real; }
    assert.equal(d.state, chat.DELIVERY.PLACED, 'a landed post was answered ' + d.state);
    assert.ok(rows().some((r) => r.text === 'a later post by ava'), 'the post was not recorded');
  });
});

const opPost = (roster, text) => messages.sendPostAsync({ operator: true, project: 'room4926', projectName: 'Room', text }, roster, roster.map((c) => c.sessionName));
const failLogOnce = () => {
  const real = fs.appendFileSync;
  let failed = false;
  fs.appendFileSync = (f, ...rest) => { if (f === messages.LOG && !failed) { failed = true; throw new Error('ENOSPC'); } return real(f, ...rest); };
  return () => { fs.appendFileSync = real; };
};

test('#4926 review 4 (Sonnet): the PERSON\'s post that could not be recorded is NOT folded: a repeat is delivered (never swallowed)', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    const restore = failLogOnce();
    try {
      const d = await opPost(roster, 'from the person');
      assert.equal(d.state, chat.DELIVERY.UNCONFIRMED);
      const typed = enters(calls).length;
      const again = await opPost(roster, 'from the person');
      assert.ok(!again.duplicate, 'the person\'s repeat was swallowed (the page would say "Posted." for a post the room never shows)');
      assert.ok(enters(calls).length > typed, 'the person\'s repeat was not delivered');
    } finally { restore(); }
  });
});

test('#4926 review 3 (Opus): an unrecorded post\'s twin is forgotten once the room has spoken since, and after the window', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    let restore = failLogOnce();
    // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
    try { await agentPost(roster, '@all said once', false); } finally { restore(); }
    await postAs(roster, 'cy', 'someone else spoke');   // recorded
    const before = enters(calls).length;
    const again = await agentPost(roster, '@all said once', false);
    assert.ok(!again.duplicate, 'a repeat after the room spoke was folded');
    assert.ok(enters(calls).length > before, 'the repeat was not typed');
    // The window: past SEND_DEDUP_WINDOW_MS the twin is gone.
    restore = failLogOnce();
    try { await agentPost(roster, '@all said twice', false); } finally { restore(); }
    const realNow = Date.now;
    Date.now = () => realNow() + messages.SEND_DEDUP_WINDOW_MS + 1000;
    let late;
    try { late = await agentPost(roster, '@all said twice', false); } finally { Date.now = realNow; }
    assert.ok(!late.duplicate, 'a twin outlived the dedup window');
  });
});

/* #6065 review 1: the room's spill now sits immediately before typing (it is decided on the member's whole line), so a
   failure "after the spill but before typing" has nothing left to throw from; #4926 review 3's case is gone by design.
   What can fail there now is the spill itself, and that member must keep no file and get its taken held posts back. */
test('#6065 review 1: a member whose spill cannot be written is not reached, keeps no file, and gets its held posts back', async () => {
  await withRoom(async (roster) => {
    arm();
    for (const n of MEMBERS) fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, n), { recursive: true });   // a spill needs the agent's own folder
    fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'cy', 'Inbox'), 'not a folder');   // cy's spill is refused
    const realStale = roomhold.withoutStale;
    roomhold.withoutStale = (p, ids) => ids;   // keep the seeded id, which no real post backs
    assert.ok(roomhold.hold('cy', 'room4926', 'p-held-before'), 'premise: a held post for cy');
    let d;
    try {
      // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
      try { d = await agentPost(roster, '@all ' + 'long '.repeat(2200), false); } finally { roomhold.withoutStale = realStale; }
      assert.equal(d.outcomes.cy, chat.DELIVERY.COULD_NOT, JSON.stringify(d.outcomes));
      assert.deepEqual(roomhold.heldIn('cy', 'room4926'), ['p-held-before'], 'cy\'s held post was lost when its spill failed');
      const bixInbox = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'bix', 'Inbox');
      assert.ok(fs.existsSync(bixInbox) && fs.readdirSync(bixInbox).includes(d.id + '.txt'), 'CONTROL: the post spilled for a member with a folder');
    } finally {
      // Review 2: leave nothing for a neighbour (the plain file where cy's Inbox goes, and the seeded held post).
      fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'cy', 'Inbox'), { recursive: true, force: true });
      roomhold.forgetProject('cy', 'room4926');
    }
  });
});

test('#4926 review 4 (Sonnet): a post that began while the unrecorded one was still being typed breaks its quiet', async () => {
  await withRoom(async (roster) => {
    arm();
    chat.setPauser(() => new Promise((r) => setTimeout(r, 80)));   // the post takes a while to type
    const t0 = Date.now();
    let restore = failLogOnce();
    let d;
    // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
    try { d = await agentPost(roster, '@all slow one', false); } finally { restore(); }
    const tEnd = Date.now();
    assert.ok(tEnd - t0 >= 60, 'fixture: the post was not slow enough to start something during it');
    // Review 7: timed from OUR clock (t0), not from d.at, so a wrong d.at (the send's end) cannot move the row with it.
    const between = new Date(t0 + 30).toISOString();
    fs.appendFileSync(messages.LOG, JSON.stringify({ kind: 'post', id: 'm77', project: 'room4926', from: 'cy', to: ['ava'], text: 'meanwhile', at: between, outcomes: { ava: 'placed' } }) + '\n');
    assert.ok(messages.list().some((r) => r.id === 'm77'), 'fixture: the record reader dropped the meanwhile row');
    assert.ok(Date.parse(d.at) <= t0 + 30, 'the unrecorded post\'s own time is not its start');
    chat.setPauser(() => Promise.resolve());
    const again = await agentPost(roster, '@all slow one', false);
    assert.ok(!again.duplicate, 'a repeat after a post that began meanwhile was folded');
  });
});

test('#4926 review 5 (Opus): the unrecorded twin\'s quiet: only this room breaks it; an outside party\'s reply does; the same millisecond does', async () => {
  await withRoom(async (roster) => {
    arm();
    const addRow = (row) => fs.appendFileSync(messages.LOG, JSON.stringify(row) + '\n');
    for (const [label, row, folds] of [
      ['another room', (at) => ({ kind: 'post', id: 'm81', project: 'elsewhere', from: 'cy', to: ['ava'], text: 'x', at, outcomes: { ava: 'placed' } }), true],
      ['the same millisecond', (at) => ({ kind: 'post', id: 'm82', project: 'room4926', from: 'cy', to: ['ava'], text: 'x', at, outcomes: { ava: 'placed' } }), false],
    ]) {
      const restore = failLogOnce();
      let d;
      try { d = await agentPost(roster, 'twin ' + label, false); } finally { restore(); }
      addRow(row(d.at));
      assert.ok(messages.list().some((r) => r.text === 'x' && r.at === d.at), 'fixture: the ' + label + ' row was dropped by the reader');
      const again = await agentPost(roster, 'twin ' + label, false);
      assert.equal(Boolean(again.duplicate), folds, label + ': the fold went the wrong way');
    }
  });
});

test('#4926 review 5 (Opus): an outside party\'s reply (an external row) in the room breaks the unrecorded twin\'s quiet', () => {
  const src = fs.readFileSync(path.join(__dirname, 'messages.js'), 'utf8');
  const at = src.indexOf('function unrecordedTwin(');
  assert.match(src.slice(at, at + 1200), /r\.kind === 'post' \|\| r\.kind === 'external'/, 'the twin\'s quiet no longer counts an outside party\'s reply');
});

test('#4926 review 6 (Sonnet): a member that throws AFTER its held ids were taken but before typing gets them back', async () => {
  await withRoom(async (roster) => {
    arm();
    roomhold.forget('cy');
    roomhold.hold('cy', 'room4926', 'm55');   // a held id, not in the record (never stale)
    const real = roomhold.clauseFor;
    roomhold.clauseFor = (...a) => { throw new Error('clause broke'); };
    let d;
    try { d = await agentPost(roster, '@cy a question', false); } finally { roomhold.clauseFor = real; }
    assert.equal(d.outcomes.cy, chat.DELIVERY.COULD_NOT, 'fixture: cy did not fail before typing');
    assert.deepEqual(roomhold.heldIn('cy', 'room4926'), ['m55'], 'the held id taken for a line cy never got was lost');
    roomhold.forget('cy');
  });
});

test('#4926 review 7 (Opus): with the record failing THROUGHOUT, a post in between (the person\'s or a colleague\'s) still breaks the twin\'s quiet', async () => {
  for (const who of ['person', 'colleague']) {
    await withRoom(async (roster) => {
      const calls = arm();
      const real = fs.appendFileSync;
      fs.appendFileSync = (f, ...rest) => { if (f === messages.LOG) throw new Error('ENOSPC'); return real(f, ...rest); };
      try {
        // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
        await agentPost(roster, '@all yes', false);
        if (who === 'person') await opPost(roster, 'ava, please say that again?'); else await postAs(roster, 'cy', 'say that again?');
        const before = enters(calls).length;
        const again = await agentPost(roster, '@all yes', false);
        assert.ok(!again.duplicate, who + ': a real repeat after another post was swallowed');
        assert.ok(enters(calls).length > before, who + ': the repeat was not typed');
      } finally { fs.appendFileSync = real; }
    });
  }
});

test('#4926 review 7 (Opus): on the typed arrival, a quota hold is aged from the pause\'s end (a 3 h old post released 10 min ago is told)', async () => {
  await withRoom(async (roster) => {
    const calls = arm();
    roomhold.forget('cy');
    const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    const released = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    fs.mkdirSync(path.dirname(messages.LOG), { recursive: true });
    fs.appendFileSync(messages.LOG, JSON.stringify({ kind: 'post', id: 'm91', project: 'room4926', from: 'bix', to: ['cy'], text: 'while you were paused', at: old, outcomes: { cy: 'held' }, heldUntil: { cy: released } }) + '\n');
    assert.ok(messages.list().some((r) => r.id === 'm91'), 'fixture: the record reader dropped the row');
    roomhold.hold('cy', 'room4926', 'm91');
    calls.length = 0;
    await postAs(roster, 'ava', '@cy a question');
    const typed = calls.map((a) => a.join(' ')).join('\n');
    assert.ok(typed.includes('(m91)'), 'a quota hold released 10 min ago was dropped as stale on the typed arrival');
    roomhold.forget('cy');
  });
});

test('#6065 review 1: the held-posts line counts toward the limit, so a post that fits alone but not with it is spilled, never refused', async () => {
  await withRoom(async (roster) => {
    arm();
    for (const n of MEMBERS) fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, n), { recursive: true });
    // Message ids restart per test while the sandbox's folders persist, so start from empty Inboxes (sandbox only).
    for (const n of MEMBERS) fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, n, 'Inbox'), { recursive: true, force: true });
    const realStale = roomhold.withoutStale;
    const realClause = roomhold.clauseFor;
    roomhold.withoutStale = (p, ids) => ids;
    // bix's held-posts line is 5000 characters: the post fits alone (by thousands), but not with it.
    roomhold.clauseFor = (p, shown, ids) => (ids.includes('p-bix-held') ? '[' + 'h'.repeat(4998) + ']' : realClause(p, shown, ids));
    assert.ok(roomhold.hold('bix', 'room4926', 'p-bix-held'));
    // kosmos#7246 slice 2: the post says @all so every member is tried (an agent's unaddressed post is quiet for all).
    const text = '@all ' + 'x'.repeat(messages.spillLimit() - 4000);
    let d;
    try { d = await agentPost(roster, text, false); } finally { roomhold.withoutStale = realStale; roomhold.clauseFor = realClause; roomhold.forgetProject('bix', 'room4926'); }
    assert.notEqual(d.outcomes.bix, chat.DELIVERY.COULD_NOT, 'chat refused a line the held-posts line pushed past its limit: ' + JSON.stringify(d.outcomes));
    const bixInbox = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'bix', 'Inbox');
    assert.ok(fs.existsSync(bixInbox) && fs.readdirSync(bixInbox).includes(d.id + '.txt'), 'bix\'s post was not spilled');
    // CONTROL: a member with no held line gets the same post whole (no file), and was really delivered to.
    assert.ok([chat.DELIVERY.PLACED, chat.DELIVERY.UNCONFIRMED].includes(d.outcomes.dee), 'premise: dee was not delivered to: ' + JSON.stringify(d.outcomes));
    const dee = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'dee', 'Inbox');
    assert.ok(!fs.existsSync(dee) || !fs.readdirSync(dee).includes(d.id + '.txt'), 'dee was spilled though its line fits');
  });
});
