'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4466, the Windows half: a board that takes the connection but does not answer in time is BUSY,
 * not off. The Windows `kosmos` has no health pre-check and no start/stop/restart verbs for agents
 * (the board runs from Kosmos.exe; the verbs-parity test exempts those as person verbs), so its one
 * way to send an agent toward a restart is the "could not reach Kosmos ... Is it running?" sentence
 * on a timeout. Both arms go through main() with a fetch seam: a timeout says busy and "does not
 * need a restart"; a board never reached keeps the "Is it running" sentence (the control that shows
 * the two are told apart, not both rewritten).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cli = require('./tools/windows/kosmos-cli');

function harness(throws) {
  const lines = { out: [], err: [] };
  const io = {
    env: { TMUX_PANE: '%42' },
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'ab'.repeat(16), readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async () => { throw throws; },
  };
  return { io, err: () => lines.err.join('\n') };
}

test('#4466 Windows: a board that times out is BUSY, with no hint that it is off or needs a restart', async () => {
  const h = harness(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
  assert.equal(await cli.main(['room', 'proj'], h.io), 1);
  assert.match(h.err(), /^Kosmos is running but too busy to answer, so we could not read that room\. It does not need a restart\.$/);
  assert.doesNotMatch(h.err(), /Is it running|kosmos start|restart it|try again|may still have happened/, 'a read changes nothing: no "it may have happened"');
});

test('#4466 Windows: a WRITE that times out says it may still have happened, and still no retry advice', async () => {
  const h = harness(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
  assert.equal(await cli.main(['report', 'working', 'on it'], h.io), 3);   // kosmos#11125: a maybe, never 1
  assert.match(h.err(), /^Kosmos is running but too busy to answer, so we could not .+\. It may still have happened: check before doing it again\. It does not need a restart\.$/);
  assert.doesNotMatch(h.err(), /Is it running|kosmos start|restart it|try again/, 'no retry advice: after a timeout a write may already have landed');
});

test('#4466 Windows CONTROL: a board never reached (a name that does not resolve) still asks whether Kosmos is running', async () => {
  // kosmos#11123: a board that cannot be reached at all (no address); a bare fetch failure with no cause is now a maybe.
  const h = harness(Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }));
  assert.equal(await cli.main(['room', 'proj'], h.io), 1);
  assert.match(h.err(), /^We could not reach Kosmos to read that room\. Is it running at http:\/\/127\.0\.0\.1:16180\?$/);
});

/* #4580: a send whose reply is cut may have been kept by the board; the CLI asks ONCE more (the board keeps one
   copy of the same send inside five minutes) and reports the receipt instead of a failure. */
function sequence(steps) {
  const lines = { out: [], err: [] };
  let calls = 0;
  const io = {
    env: { TMUX_PANE: '%42', KOSMOS_RETRY_PAUSE_MS: '0' },
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'ab'.repeat(16), readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async () => { const s = steps[Math.min(calls, steps.length - 1)]; calls++; if (s instanceof Error) throw s; return { status: 200, text: async () => s }; },
  };
  return { io, out: () => lines.out.join('\n'), err: () => lines.err.join('\n'), calls: () => calls };
}
const reset = () => Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: { code: 'ECONNRESET' } });
const refusedErr = () => Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: { code: 'ECONNREFUSED' } });
const kept = '{"delivery":{"state":"placed","because":null,"id":"m1","duplicate":true}}';

test('#4580 Windows: a msg whose reply is cut is asked once more, and the receipt says it arrived', async () => {
  const h = sequence([reset(), kept]);
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], h.io), 0, h.err());
  // kosmos#9243: the duplicate prints its id too, since this retry's first attempt printed none.
  assert.match(h.out(), /^Placed with mara \(it had arrived the first time; it was not sent twice\)\.\nIts id is m1: kosmos msg --status m1 says later/);
  assert.match(h.err(), /asking once more/, 'the retry says so, on the captured stderr');
  assert.equal(h.calls(), 2);
});

/* kosmos#9243: each direct-message outcome that may have arrived, run through the CLI: exit 3 (a maybe), and words that
   point at the receipt or at waiting, never at checking with them. */
const timeoutErr = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
test('#9243 Windows: a timed-out msg says wait for their answer (no id), exit 3, and is not sent again', async () => {
  const h = sequence([timeoutErr(), timeoutErr()]);   // the CLI asks once more after a timeout; that times out too
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], h.io), 3, h.out() + h.err());
  assert.equal(h.calls(), 2, 'one retry, then stop');
  assert.match(h.err(), /with no id, kosmos msg --status cannot check it, so wait for their answer before sending it again\./);
  assert.doesNotMatch(h.err() + h.out(), /check with them/);
});
test('#9243 Windows: an unconfirmed msg says do not send it again, exit 3, and prints its id', async () => {
  const h = sequence(['{"delivery":{"state":"unconfirmed","because":"the text may be in their composer","id":"m7"}}']);
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], h.io), 3, h.out() + h.err());
  assert.match(h.err(), /^Not confirmed: the text may be in their composer\. Do not send it again: if an id is shown, kosmos msg --status says later whether they read it; if not, wait for their answer\.$/m);
  assert.match(h.out(), /^Its id is m7: kosmos msg --status m7 says later/m);
  assert.doesNotMatch(h.err() + h.out(), /check with them/);
});

test('#10797 Windows: typed but not sent, and perhaps lost: says not told, exit 3, and never to wait for an answer', async () => {
  const h = sequence([JSON.stringify({ delivery: { state: 'unconfirmed', unsubmitted: true, because: 'it was not sent: ask whether it arrived before you send it again', id: 'm8' } })]);
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], h.io), 3, h.out() + h.err());
  assert.ok(h.err().includes('Not told: it was not sent: ask whether it arrived before you send it again.'), h.err());
  assert.doesNotMatch(h.err() + h.out(), /wait for their answer|Not confirmed/);
});

test('#9243 Windows: with --no-reply, a timed-out or unconfirmed msg says do not send it again, never wait for an answer', async () => {
  const t = sequence([timeoutErr(), timeoutErr()]);
  assert.equal(await cli.main(['msg', '--no-reply', 'mara', 'fyi'], t.io), 3, t.out() + t.err());
  assert.match(t.err(), /with no id, kosmos msg --status cannot check it, and you asked for no reply, so do not send it again\./);
  assert.doesNotMatch(t.err(), /wait for their answer/);
  const u = sequence(['{"delivery":{"state":"unconfirmed","because":"the text may be in their composer","id":"m7"}}']);
  assert.equal(await cli.main(['msg', '--no-reply', 'mara', 'fyi'], u.io), 3, u.out() + u.err());
  assert.match(u.err(), /^Not confirmed: the text may be in their composer\. Do not send it again: if an id is shown, kosmos msg --status says later whether they read it\.$/m);
  assert.doesNotMatch(u.err(), /wait for their answer/);
  // The asked-once-more branch: a cut reply, then a retry that fails without a timeout.
  const r = sequence([reset(), reset()]);
  assert.equal(await cli.main(['msg', '--no-reply', 'mara', 'fyi'], r.io), 3, r.out() + r.err());
  assert.match(r.err(), /did not answer when asked once more\. The message may have been delivered; with no id, kosmos msg --status cannot check it, and you asked for no reply, so do not send it again\./);
});

test('#4580 Windows: a post whose reply is cut is asked once more too', async () => {
  const h = sequence([reset(), kept]);
  assert.equal(await cli.main(['post', 'proj', 'draft is in the folder'], h.io), 0, h.err());
  assert.match(h.out(), /it was not posted twice/);
  assert.equal(h.calls(), 2);
});

test('#4934 Windows: a post whose reply is cut and whose retry the loop guard refuses never says "nothing was sent"', async () => {
  const h = sequence([reset(), '{"delivery":{"state":"could_not","code":"room_held","because":"held","id":null}}']);
  assert.equal(await cli.main(['post', 'proj', 'draft is in the folder'], h.io), 1, h.err());
  assert.equal(h.calls(), 2, 'CONTROL: the retry was asked');
  assert.doesNotMatch(h.err(), /Nothing was sent to anyone/);
  assert.match(h.err(), /Not posted this time: .*Your first try may have reached the room before that: check kosmos room proj before posting it again\./);

  // --stdin case (#4934 review 2)
  const h2 = sequence([reset(), '{"delivery":{"state":"could_not","code":"room_held","because":"held","id":null}}']);
  h2.io.readStdin = async () => ({ text: 'piped draft in the folder', ended: true });
  assert.equal(await cli.main(['post', '--stdin', 'proj'], h2.io), 1, h2.err());
  assert.equal(h2.calls(), 2, 'CONTROL: the retry was asked for piped post too');
  assert.doesNotMatch(h2.err(), /The piped message was not sent;/);
  assert.doesNotMatch(h2.err(), /Nothing was sent to anyone/);
  const m = h2.err().match(/The piped message may not have been sent; a copy is saved at ([^\s,]+), so nothing is lost if it did not arrive\./);
  assert.ok(m, h2.err());
  assert.equal(fs.readFileSync(m[1], 'utf8'), 'piped draft in the folder');
  fs.rmSync(path.dirname(m[1]), { recursive: true, force: true });
});

test('#4580 Windows CONTROL: msg adds no second ask of its own for a refused connection (call() asks once more, #6970), and a post timeout is not retried', async () => {
  // kosmos#6970: call() asks a refused connection once more (nothing arrived, so it is safe for a send).
  const once = sequence([refusedErr(), kept]);
  assert.equal(await cli.main(['msg', 'mara', 'hi'], once.io), 0, 'a send refused once and then taken goes through');
  assert.equal(once.calls(), 2);
  // Refused twice: call()'s own retry, and msg adds no ask of its own on top (a refusal proves nothing arrived).
  const r = sequence([refusedErr(), refusedErr(), kept]);
  assert.notEqual(await cli.main(['msg', 'mara', 'hi'], r.io), 0);
  assert.equal(r.calls(), 2, 'a refused send is asked once more by call() and no more');
  const t = sequence([Object.assign(new Error('aborted'), { name: 'TimeoutError' }), kept]);
  assert.notEqual(await cli.main(['post', 'proj', 'hi'], t.io), 0);
  assert.equal(t.calls(), 1, 'a post that timed out is still being delivered: no second ask');
});

test('#4580 Windows: a timed-out msg whose retry is REFUSED keeps "may have been delivered" (the first may have landed)', async () => {
  const h = sequence([Object.assign(new Error('aborted'), { name: 'TimeoutError' }), refusedErr()]);
  assert.notEqual(await cli.main(['msg', 'mara', 'signed'], h.io), 0);
  assert.equal(h.calls(), 2);
  assert.match(h.err(), /may have been delivered/, h.err());
  assert.doesNotMatch(h.err(), /Is it running/);
});

test('#4580 Windows: a RESET first attempt then a failed retry (refused, or reset again) keeps "may have been delivered"', async () => {
  for (const [label, second] of [['refused', refusedErr()], ['reset', reset()]]) {
    for (const verb of [['msg', 'mara', 'signed'], ['post', 'proj', 'signed']]) {
      const h = sequence([reset(), second]);
      assert.equal(await cli.main(verb, h.io), 3, verb[0] + ' ' + label + ': ' + h.err());
      assert.equal(h.calls(), 2);
      assert.match(h.err(), /may have been delivered/, verb[0] + ' ' + label);
      assert.doesNotMatch(h.err(), /Is it running/, verb[0] + ' ' + label);
    }
  }
});

/* kosmos#9637, as install/kosmos: in an installed Kosmos (a home with app/), a message carries a send id kept on this
   computer until the board answers, so the same message sent again carries the same id and the board keeps one copy. */
function withSendIds(steps, home) {
  const h = sequence(steps);
  h.io.env = { ...h.io.env, KOSMOS_HOME: home };
  const bodies = [];
  const inner = h.io.fetch;
  h.io.fetch = async (url, opts) => { if (String(url).includes('/api/msg')) bodies.push(JSON.parse(String((opts && opts.body) || '{}'))); return inner(url, opts); };
  return { ...h, sids: () => bodies.map((b) => b.send_id || null) };
}
function installedHome() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kosmos-win-9637-'));
  fs.mkdirSync(path.join(home, 'app'));
  return home;
}
test('#9637 Windows: an unanswered msg says its send id and that sending again is safe; again carries the same id', async () => {
  const home = installedHome();
  const a = withSendIds([reset(), reset()], home);
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], a.io), 3, a.out() + a.err());
  const said = (a.err().match(/Its send id is ([0-9a-f]{32}):/) || [])[1];
  assert.ok(said, a.err());
  assert.match(a.err(), /did not answer when asked once more, so this computer cannot tell yet whether the message was delivered\. Its send id is ([0-9a-f]{32}): kosmos msg --status \1 says whether it arrived\. Sending the same message again is safe: Kosmos keeps one copy of a send id, unless it restarted while sending this one\./);
  assert.doesNotMatch(a.err(), /may have been delivered/);
  assert.deepEqual(a.sids(), [said, said]);
  const t = withSendIds([timeoutErr(), timeoutErr()], home);
  assert.equal(await cli.main(['msg', 'mara', 'the lease is signed'], t.io), 3);
  assert.match(t.err(), /^Kosmos was slow to answer and we stopped waiting, so this computer cannot tell yet/m);
  assert.deepEqual(t.sids(), [said, said], 'the same message sent again carries the same id');
  const o = withSendIds([kept], home);
  await cli.main(['msg', 'mara', 'other words'], o.io);
  assert.match(o.sids()[0], /^[0-9a-f]{32}$/);
  assert.notEqual(o.sids()[0], said, 'CONTROL: other words are another id');
});
test('#9637 Windows: an answered msg lets its id go; no installed Kosmos sends none', async () => {
  const home = installedHome();
  const h = withSendIds([reset(), kept], home);
  assert.equal(await cli.main(['msg', 'mara', 'standup in five'], h.io), 0, h.err());
  assert.match(h.sids()[0], /^[0-9a-f]{32}$/);
  assert.equal(h.sids()[1], h.sids()[0]);
  assert.deepEqual(fs.readdirSync(path.join(home, 'state', 'msg-pending')), []);
  const bare = withSendIds([kept], fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kosmos-win-noapp-9637-')));
  await cli.main(['msg', 'mara', 'plain'], bare.io);
  assert.deepEqual(bare.sids(), [null]);
});

/* kosmos#11123: a reset after connecting (fetch's cause ECONNRESET) is not "is it running?" on any verb. A read says try
   again (it changed nothing); a write may have landed, so it is a maybe (exit 3) that says check first. */

test('#11123 Windows: a READ whose answer is cut says try again, exit 1, never "Is it running?"', async () => {
  const h = harness(reset());
  assert.equal(await cli.main(['room', 'proj'], h.io), 1);
  assert.match(h.err(), /^Kosmos did not finish answering, so we could not read that room\. Try again in a minute\.$/);
  assert.doesNotMatch(h.err(), /Is it running|may still have happened/);
});

for (const [verb, argv] of [['report', ['report', 'working', 'on it']], ['react', ['react', 'proj', 'm3', 'thumbsup']]]) {
  test('#11123 Windows: a WRITE (' + verb + ') whose answer is cut is a maybe: exit 3, check first, never "Is it running?"', async () => {
    const h = harness(reset());
    assert.equal(await cli.main(argv, h.io), 3, h.err());
    assert.match(h.err(), /^Kosmos did not finish answering, so we could not .+\. It may still have happened: check before doing it again\.$/m);
    assert.doesNotMatch(h.err(), /Is it running/);
  });
}

/* kosmos#11123: closing several tasks, one cut after it went: the same words and exit as a single close cut the same
   way (a maybe, exit 3), naming the rest not tried. CONTROL: the same close timed out keeps its exit 1. */
test('#11123 #11125 Windows: task close of several, one cut or timed out: a maybe (exit 3), never "Is it running?"', async () => {
  const closed = '{"ok":true,"task":{"number":4,"status":"closed"}}';
  const s = sequence([closed, reset()]);
  const code = await cli.main(['task', 'close', 'proj', '4', '5', '6'], s.io);
  assert.equal(code, 3, s.out() + '\n' + s.err());
  assert.match(s.err(), /could not close task 5\. It may still have happened: check before doing it again\./);   // the Mac's words (#7412)
  assert.match(s.err(), /Not tried: 6\./);
  assert.doesNotMatch(s.err(), /Is it running/);
  const hang = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const t = sequence([closed, hang]);
  assert.equal(await cli.main(['task', 'close', 'proj', '4', '5', '6'], t.io), 3, t.err());   // kosmos#11125: a timed-out close may have happened
  assert.match(t.err(), /did not answer in time, so we could not close task 5/);
});

/* kosmos#11123 (review round 2): a verb whose timeout says a rerun is safe says so after a cut too; a claim cut is a
   maybe that says to ask again (it says whose the post is); msg --status is a read; a cut close beside a refused one is
   still a maybe. */
test('#11123 Windows: a cut keeps each verb\'s own rerun advice (reply-channel, claim), a read stays a read (msg --status)', async () => {
  const rc = sequence([reset()]);
  assert.equal(await cli.main(['reply-channel', 'Discord'], rc.io), 3, rc.err());
  assert.match(rc.err(), /did not finish answering, so we could not set your reply channel\. It may have been done; running it again is safe\./);
  const cl = sequence([reset()]);
  assert.equal(await cli.main(['claim', 'proj', 'm3'], cl.io), 3, cl.err());
  assert.match(cl.err(), /did not finish answering\. Run the same command again: it is safe/);
  assert.doesNotMatch(cl.err(), /check before doing it again|Is it running/);
  const st = sequence([reset()]);
  assert.equal(await cli.main(['msg', '--status', 'm12'], st.io), 1, st.err());
  assert.match(st.err(), /could not check that message\. Try again in a minute\./);
});

test('#11123 Windows: a cut close beside a refused one is still a maybe (exit 3)', async () => {
  const refused = '{"ok":false,"error":"no such task"}';
  const s = sequence([refused, reset()]);
  assert.equal(await cli.main(['task', 'close', 'proj', '4', '5'], s.io), 3, s.err());
  assert.match(s.err(), /Could not close task 4: no such task\./);
  assert.match(s.err(), /could not close task 5\. It may still have happened/);   // a maybe even beside a refusal
});
