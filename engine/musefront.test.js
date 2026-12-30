'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378
const { EventEmitter } = require('node:events');
const { mkTemp } = require('../test-support/tmpdir.js');
const front = require('./musefront');

/* A front with its edges recorded. runTurn answers from `answers` (a function or a list), one per call. */
function harness(answers, opts = {}) {
  const calls = []; const reports = []; let out = '';
  let n = 0;
  const pending = [];
  const stops = [];   // how many times the front ended each held turn
  const runTurn = (input) => {
    calls.push(input);
    const i = n; n += 1;   // counted before a throwing answer, so the next call gets the next one
    const a = typeof answers === 'function' ? answers(input, i) : answers[i];
    if (a === 'hold') {
      return new Promise((resolve) => {
        pending.push(resolve);
        stops[i] = 0;
        // muserun's contract: the stop ends the turn with its STOPPED answer.
        input.onStop(() => { stops[i] += 1; resolve({ ok: false, text: '', because: 'Stopped before Muse Code finished' }); });
      });
    }
    return Promise.resolve(a);
  };
  const logged = [];   // #5636 F7a / #6065 N1: kept in memory, so no test writes a log into a real folder
  const f = front.createFront({ workspace: '/w', sessionId: '11111111-2222-4333-8444-555555555555', runTurn, report: (s) => reports.push(s), write: (t) => { out += t; }, log: (w, t, at, arrived) => logged.push({ w, t, at, arrived, turnsBefore: calls.length }), ...opts });
  return { f, calls, reports, out: () => out, pending, stops, logged };
}
const OK = (text) => ({ ok: true, text, because: null });
/* A turn that is never stopped never ends, so a broken Stop must fail here rather than hang the file. */
const within = (p, what, ms = 2000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what)), ms).unref())]);

test('one Enter is one message: chunked bytes before it are one turn, on this agent\'s session, never asking', async () => {
  const h = harness([OK('DONE')]);
  h.f.feed('Append a ');
  h.f.feed(Buffer.from('line to hello'));
  h.f.feed('.txt\r');
  await h.f.drained();
  assert.equal(h.calls.length, 1);
  const { onStop, onModel, onEdit, ...sent } = h.calls[0];
  assert.deepEqual(sent, { workspace: '/w', sessionId: '11111111-2222-4333-8444-555555555555', prompt: 'Append a line to hello.txt', approvalMode: 'never' });
  assert.equal(typeof onStop, 'function', 'the front cannot stop the turn');
  assert.equal(typeof onModel, 'function', 'the front cannot keep the model while the turn runs (#4603 R7)');
  assert.equal(typeof onEdit, 'function', 'the front cannot hear which file Muse changed (kosmos#7535)');
  assert.match(h.out(), /DONE\n> $/);
  assert.deepEqual(h.reports, ['working', 'idle']);
});

test('a message longer than a cooked terminal line (1024 bytes) arrives whole', async () => {
  const h = harness([OK('ok')]);
  const long = 'x'.repeat(5000);
  for (let i = 0; i < long.length; i += 700) h.f.feed(long.slice(i, i + 700));   // chat.js's chunked paste
  h.f.feed('\r');
  await h.f.drained();
  assert.equal(h.calls[0].prompt.length, 5000);
});

test('an empty Enter runs nothing; Backspace, Ctrl+U and Ctrl+C edit the line; key sequences are dropped whole', async () => {
  const h = harness([OK('a')]);
  h.f.feed('\r');
  h.f.feed('helo\u007flo');           // Backspace: "hello"
  h.f.feed('\u001b[A\u001bOB');        // arrow keys: no "[A" or "OB" left behind
  h.f.feed(' world\u0015');            // Ctrl+U drops the line
  h.f.feed('gone\u0003');              // Ctrl+C drops it too
  h.f.feed('kept\r');
  await h.f.drained();
  assert.equal(h.calls.length, 1, 'the empty Enter must not run a turn');
  assert.equal(h.calls[0].prompt, 'kept');
  // CONTROL for the arrow keys: the same line without them.
  const c = harness([OK('a')]);
  c.f.feed('helo\u007flo\r');
  await c.f.drained();
  assert.equal(c.calls[0].prompt, 'hello');
});

test('a message sent during a turn waits for it, runs next, and the board stays working between them', async () => {
  const h = harness(['hold', OK('second')]);
  h.f.feed('first\r');
  h.f.feed('second\r');
  assert.equal(h.calls.length, 1, 'the second message must not start while the first turn runs');
  assert.match(h.out(), /queued/);
  h.pending[0](OK('first answer'));
  await h.f.drained();
  assert.deepEqual(h.calls.map((c) => c.prompt), ['first', 'second']);
  assert.deepEqual(h.reports, ['working', 'working', 'idle'], 'no idle between two queued turns');
  assert.ok(h.out().indexOf('first answer') < h.out().indexOf('second\n> '));
});

test('a failed turn says why in the pane and ends idle, the second in a row failing (kosmos#9817); a throwing runTurn does not stop the front', async () => {
  const h = harness((input, n) => {
    if (n === 0) return { ok: false, text: '', because: 'Muse Code is not signed in on this computer' };
    if (n === 1) throw new Error('boom');
    return OK('fine');
  });
  h.f.feed('one\r');
  await h.f.drained();
  assert.match(h.out(), /\(Muse Code is not signed in on this computer\)/);
  h.f.feed('two\r');
  await h.f.drained();
  assert.match(h.out(), /\(Kosmos could not run Muse Code just now\)/);
  h.f.feed('three\r');
  await h.f.drained();
  assert.match(h.out(), /fine\n> $/);
  // kosmos#9817: the second failed turn in a row reports failing, not idle; the turn that completes is idle again.
  assert.deepEqual(h.reports, ['working', 'idle', 'working', 'failing', 'working', 'idle']);
});

test('an Escape on its own (what chat.interrupt sends) never eats the next message', async () => {
  // chat.interrupt sends exactly one Escape; a message comes in a later read.
  for (const next of ['Hello there', 'OK do it', '[x] done']) {
    const h = harness([OK('a')]);
    h.f.feed('\u001b');
    h.f.feed(next + '\r');
    await within(h.f.drained(), 'the message after Stop never ran');
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].prompt, next, 'the Escape swallowed the start of the next message');
  }
  // An Escape followed in the same read by an ordinary character is Stop too, and the character is kept.
  const m = harness([OK('a')]);
  m.f.feed('\u001bHi\r');
  await within(m.f.drained(), 'the message after Stop never ran');
  assert.equal(m.calls[0].prompt, 'Hi', 'an Escape in the same read ate the next character');
  // CONTROL: an Escape sequence inside one read (an arrow key) is still dropped whole.
  const c = harness([OK('a')]);
  c.f.feed('\u001b[Ahi\r');
  await c.f.drained();
  assert.equal(c.calls[0].prompt, 'hi');
});

test('Escape ends the running turn, drops the waiting ones, and the front takes the next message', async () => {
  const h = harness(['hold', OK('never'), OK('after')]);
  h.f.feed('long job\r');
  h.f.feed('queued one\r');
  h.f.feed('half typed');
  h.f.feed('\u001b');
  await within(h.f.drained(), 'Stop did not end the running turn');
  assert.equal(h.stops[0], 1, 'the running turn was not stopped');
  assert.deepEqual(h.calls.map((c) => c.prompt), ['long job'], 'a waiting message ran after Stop');
  assert.match(h.out(), /1 waiting message was dropped/);
  assert.match(h.out(), /\(Stopped before Muse Code finished\)\n> $/);
  assert.equal(h.reports[h.reports.length - 1], 'idle');
  h.f.feed('after\r');
  await h.f.drained();
  assert.equal(h.calls[1].prompt, 'after', 'the half-typed line survived Stop');
  // CONTROL: without the Escape the queued message does run.
  const c = harness(['hold', OK('ran')]);
  c.f.feed('long job\r');
  c.f.feed('queued one\r');
  c.pending[0](OK('done'));
  await c.f.drained();
  assert.deepEqual(c.calls.map((x) => x.prompt), ['long job', 'queued one']);
});

test('Escape with nothing running only gives the prompt back', async () => {
  const h = harness([]);
  h.f.feed('\u001b');
  await h.f.drained();
  assert.equal(h.calls.length, 0);
  assert.match(h.out(), /> $/);
});

test('a long turn keeps saying working, and stops once the turn ends', async () => {
  const h = harness(['hold'], { workingEveryMs: 20 });
  h.f.feed('long\r');
  await new Promise((r) => setTimeout(r, 90));
  const during = h.reports.filter((x) => x === 'working').length;
  assert.ok(during >= 3, 'only ' + during + ' working reports in a long turn');
  h.pending[0](OK('done'));
  await h.f.drained();
  const atEnd = h.reports.length;
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(h.reports.length, atEnd, 'working kept being reported after the turn ended');
  assert.equal(h.reports[h.reports.length - 1], 'idle');
});

test('a character split across two reads arrives whole', async () => {
  const h = harness([OK('a')]);
  const bytes = Buffer.from('caf\u00e9 \u{1F600}\r', 'utf8');
  h.f.feed(bytes.subarray(0, 4));   // mid-\u00e9
  h.f.feed(bytes.subarray(4, 8));   // mid-emoji
  h.f.feed(bytes.subarray(8));
  await h.f.drained();
  assert.equal(h.calls[0].prompt, 'caf\u00e9 \u{1F600}');
  assert.doesNotMatch(h.calls[0].prompt, /\uFFFD/);
});

test('control sequences in Muse\'s answer never reach the pane; newlines and tabs do', async () => {
  const osc52 = '\u001b]52;c;ZXZpbA==\u0007';
  const h = harness([{ ok: false, text: 'line one\r\n\tline ' + osc52 + 'two\u001b[2J\u009b', because: 'bad\u001b[31m' }]);
  h.f.feed('go\r');
  await h.f.drained();
  assert.doesNotMatch(h.out(), /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/, 'a control byte reached the pane: ' + JSON.stringify(h.out()));
  assert.match(h.out(), /line one\n\tline \]52;c;ZXZpbA==two\[2J\n/);
  assert.match(h.out(), /\(bad\[31m\)/);
  assert.ok(front.WORKING_EVERY_MS < 60 * 1000, 'the heartbeat is not under the report bridge\'s 60 s throttle');
});

test('the session id is made once, kept in the agent folder (mode 600), and reused', () => {
  const dir = mkTemp('musefront-');
  const a = front.loadSession(dir);
  assert.match(a.id, front.UUID_RE);
  assert.equal(a.note, null);
  const file = front.sessionFile(dir);
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const b = front.loadSession(dir);
  assert.equal(b.id, a.id, 'a restart must continue the same Muse session');
  // An unreadable id is replaced, and the pane is told.
  fs.writeFileSync(file, 'not-a-uuid\n', { mode: 0o644 });
  fs.chmodSync(file, 0o644);
  const c = front.loadSession(dir, { randomUUID: () => '99999999-8888-4777-8666-555555555555' });
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'a replaced session file kept its old mode');
  assert.equal(c.id, '99999999-8888-4777-8666-555555555555');
  assert.match(c.note, /could not be read/);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), c.id);
});

test('a session that cannot be saved still runs, and says a restart will start a new one', () => {
  const dir = mkTemp('musefront-');
  fs.writeFileSync(path.join(dir, '.kosmos'), 'a file where the folder should be');
  const r = front.loadSession(dir);
  assert.match(r.id, front.UUID_RE);
  assert.match(r.note, /could not save/);
});

test('kosmos#11983: the reporter sends the front\'s own start as KosmosLaunch, and main reports that at a new conversation\'s start only', () => {
  const spawned = [];
  const spawn = (bin, args) => { const child = new EventEmitter(); child.stdin = Object.assign(new EventEmitter(), { end: () => {} }); child.unref = () => {}; spawned.push(args); return child; };
  front.makeReporter({ spawn, node: '/n/node', env: { KOSMOS_MUSE_BRIDGE: '/b.js' } })('launch');
  assert.deepEqual(spawned, [['/b.js', 'KosmosLaunch']]);
  // main is not callable in a test (it takes the terminal); its start line is read from the source instead.
  const src = fs.readFileSync(path.join(__dirname, 'musefront.js'), 'utf8');
  const tail = src.slice(src.indexOf('function main('));
  assert.ok(/else report\(fresh \? 'launch' : 'idle'\);/.test(tail), 'main no longer reports a new conversation\'s start as a launch, or a resumed one as a plain idle');
  assert.ok(/const \{ id, note, fresh \} = startup\(workspace\);/.test(tail), 'main does not read whether the conversation is new');
  // loadSession says whether it made the id: new the first time, kept after (CONTROL: an unreadable one is new again).
  const ws = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'muse-fresh-11983-'));
  assert.equal(front.loadSession(ws).fresh, true, 'a first start read as a resumed conversation');
  assert.equal(front.loadSession(ws).fresh, false, 'a restart read as a new conversation: its notice would be cleared unread');
  fs.writeFileSync(front.sessionFile(ws), 'not-an-id\n');
  assert.equal(front.loadSession(ws).fresh, true, 'CONTROL: an unreadable kept id makes a new conversation');
  assert.ok(!/else report\('idle'\);/.test(tail), 'main reports its start as a turn end (Stop) again');
});

test('the reporter runs the bridge the supervisor names, with PreInvocation for working and Stop for idle', () => {
  const spawned = [];
  const spawn = (bin, args, opts) => {
    const child = new EventEmitter();
    child.stdin = Object.assign(new EventEmitter(), { end: (d) => spawned[spawned.length - 1].stdin.push(d) });
    child.unref = () => {};
    spawned.push({ bin, args, env: opts.env, stdin: [] });
    return child;
  };
  const report = front.makeReporter({ spawn, node: '/n/node', env: { KOSMOS_MUSE_BRIDGE: '/sup/bin/agy-report-bridge.js', TMUX_PANE: '%9' } });
  report('working'); report('idle'); report('needs_you');
  assert.deepEqual(spawned.map((s) => [s.bin, ...s.args]), [
    ['/n/node', '/sup/bin/agy-report-bridge.js', 'PreInvocation'],
    ['/n/node', '/sup/bin/agy-report-bridge.js', 'Stop'],
  ], 'only working and idle are reported, through the named bridge');
  assert.deepEqual(spawned[0].stdin, ['{}']);
  assert.equal(spawned[0].env.TMUX_PANE, '%9', 'the pane identity must reach the bridge');
  // A spawn that throws is swallowed.
  assert.doesNotThrow(() => front.makeReporter({ spawn: () => { throw new Error('no'); } })('working'));
});

test('the bridge maps the two events the front sends to working and idle', () => {
  const bridge = require('../bin/agy-report-bridge.js');
  assert.deepEqual(bridge.reportFor('PreInvocation', {}), { state: 'working', text: '' });
  assert.deepEqual(bridge.reportFor('Stop', {}), { state: 'idle', text: '' });
});

/* #4569 (Josh, 11:57: Mark ignored "stop" twice, behind 14 room posts). */
const OP = (t) => '[message from your operator at 11:52 AM · to answer, run: kosmos reply] ' + t;
const BG = (n) => '[background from your colleague Sam · m' + n + ' · project fivefamilies · not addressed to you] thanks ' + n;
const COL = (t) => '[message from your colleague Dario · m9 · project fivefamilies · to answer, run: kosmos post --in-reply-to m9 fivefamilies] ' + t;

test('#4569: a message from the person runs before waiting room posts, behind only the person\'s earlier ones', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok ' + i)));
  h.f.feed('long job\r');
  h.f.feed(COL('can you check X') + '\r');
  h.f.feed(OP('first from Josh') + '\r');
  h.f.feed(OP('second from Josh') + '\r');
  assert.match(h.out(), /queued ahead of other waiting messages: a message from your operator/);
  h.pending[0](OK('done'));
  await within(h.f.drained(), 'the queue did not drain');
  assert.deepEqual(h.calls.map((c) => c.prompt), ['long job', OP('first from Josh'), OP('second from Josh'), COL('can you check X')],
    'the person waited behind a colleague\'s message, or their own two swapped');
  // CONTROL: two colleague messages keep arrival order.
  const c = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  c.f.feed('long job\r'); c.f.feed(COL('a') + '\r'); c.f.feed(COL('b') + '\r');
  c.pending[0](OK('done')); await c.f.drained();
  assert.deepEqual(c.calls.map((x) => x.prompt), ['long job', COL('a'), COL('b')]);
});

test('#4569: "stop" from the person ends the running turn, drops what waits, and runs as the next turn saying what was dropped', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('Stopped.')));
  h.f.feed('long job\r');
  for (let n = 1; n <= 14; n++) h.f.feed(BG(n) + '\r');
  h.f.feed(OP('are you there') + '\r');
  h.f.feed(OP('Stop.') + '\r');
  await within(h.f.drained(), '"stop" did not end the running turn');
  assert.equal(h.stops[0], 1, 'the running turn was not stopped');
  assert.equal(h.calls.length, 2, 'a dropped message ran: ' + h.calls.map((c) => c.prompt.slice(0, 40)).join(' | '));
  const note = h.calls[1].prompt;
  assert.match(note, /^\[Kosmos: your operator asked you to stop, so the turn you were on was ended; 14 other waiting messages were dropped; these earlier messages from your operator were dropped unread: "are you there"\. Stop the work you were doing\.\]\n/);
  assert.ok(note.endsWith(OP('Stop.')), 'the stop message itself did not reach the agent');
  assert.match(h.out(), /stopped at your operator's request; 15 waiting messages were dropped/);
  assert.equal(h.reports[h.reports.length - 1], 'idle');
});

test('#4569: only a short stop from the person stops; a longer instruction, a colleague\'s "stop", or a stop with nothing running is a normal message', async () => {
  for (const [label, msg] of [['an instruction', OP('stop posting duplicates and fix the summary')], ['a colleague', COL('stop')]]) {
    const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
    h.f.feed('long job\r'); h.f.feed(BG(1) + '\r'); h.f.feed(msg + '\r');
    assert.equal(h.stops[0], 0, label + ' stopped the running turn');
    h.pending[0](OK('done')); await h.f.drained();
    assert.equal(h.calls.length, 3, label + ': a waiting message was dropped');
  }
  const idle = harness([OK('Nothing to stop.')]);
  idle.f.feed(OP('you can pause') + '\r');
  await within(idle.f.drained(), 'an idle stop hung');
  assert.deepEqual(idle.calls.map((c) => c.prompt), [OP('you can pause')], 'an idle stop got a note about dropping nothing');
  // CONTROL: the same "you can pause" during a turn does stop it.
  const c = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  c.f.feed('long job\r'); c.f.feed(OP('you can pause') + '\r');
  await within(c.f.drained(), 'CONTROL: "you can pause" did not stop');
  assert.equal(c.stops[0], 1);
});

test('#4569: background posts that pile up during a turn run as ONE turn; addressed messages keep their own', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed(BG(1) + '\r'); h.f.feed(COL('please review') + '\r'); h.f.feed(BG(2) + '\r'); h.f.feed(BG(3) + '\r');
  h.pending[0](OK('done'));
  await h.f.drained();
  assert.equal(h.calls.length, 3, 'three background posts were three turns: ' + h.calls.length);
  const digest = h.calls[1].prompt;
  assert.match(digest, /^\[Kosmos: 3 room posts arrived while you were busy, all background, none addressed to you\. Read them together; answer only if one needs you\.\]\n/);
  assert.ok(digest.includes(BG(1)) && digest.includes(BG(2)) && digest.includes(BG(3)), 'a background post was lost from the digest');
  assert.equal(h.calls[2].prompt, COL('please review'));
  // CONTROL: a single background post runs as itself, with no digest note.
  const c = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  c.f.feed('long job\r'); c.f.feed(BG(1) + '\r');
  c.pending[0](OK('done')); await c.f.drained();
  assert.equal(c.calls[1].prompt, BG(1));
});

test('#4569 review round 1: a stop with Kosmos\'s framing around it (a reply quote, a reactions note, a catch-up note) still stops', async () => {
  for (const [label, words] of [
    ['a reply quote', '(answering: "working on it") stop'],
    ['a reactions note', 'stop [kosmos] reactions from the person you have not been told about yet: \u{1F44D} on "done"'],
    ['a catch-up note', 'you can pause [This room has been talking without you: 3 earlier posts]'],
  ]) {
    const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
    h.f.feed('long job\r'); h.f.feed(OP(words) + '\r');
    await within(h.f.drained(), label + ': the stop did not end the turn');
    assert.equal(h.stops[0], 1, label + ' was not read as a stop');
  }
  // CONTROL: framing around an instruction does not make it a stop.
  const c = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  c.f.feed('long job\r'); c.f.feed(OP('(answering: "stop") keep going') + '\r');
  assert.equal(c.stops[0], 0, 'a quoted "stop" in a reply stopped the turn');
  c.pending[0](OK('done')); await c.f.drained();
});

test('#4569 review round 1: a second stop leaves the first stop\'s note running, so what was dropped is still said', async () => {
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed(OP('are you there') + '\r');
  h.f.feed(OP('stop') + '\r');            // ends turn 0; the note becomes turn 1 (held)
  await new Promise((r) => setImmediate(r));
  assert.equal(h.calls.length, 2, 'the stop note did not start');
  assert.match(h.calls[1].prompt, /dropped unread: "are you there"/);
  h.f.feed(BG(1) + '\r');
  h.f.feed(OP('STOP!') + '\r');           // must not end the note or replace it
  assert.equal(h.stops[1], 0, 'the second stop ended the first stop\'s note');
  assert.match(h.out(), /already stopping; 1 more waiting message was dropped/);
  h.pending[1](OK('Stopped, sorry.'));
  await within(h.f.drained(), 'the note did not finish');
  assert.equal(h.calls.length, 2, 'something ran after the note: ' + h.calls.map((c) => c.prompt.slice(0, 30)).join(' | '));
});

test('#4569 review round 1: a digest carries at most 40 posts, the newest, and says how many it left out', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  for (let n = 1; n <= 45; n++) h.f.feed(BG(n) + '\r');
  h.pending[0](OK('done')); await h.f.drained();
  const d = h.calls[1].prompt;
  assert.match(d, /^\[Kosmos: 45 room posts arrived while you were busy, all background, none addressed to you\. The 5 oldest are left out; they are in that project's room \(kosmos room <project-id>\) if you need them\./);
  assert.ok(!d.includes('thanks 5\n') && d.includes('thanks 6\n') && d.endsWith('thanks 45'), 'not the newest 40');
  assert.equal(h.calls.length, 2);
});

test('#4569 review round 2: a digest also stops at 32 KB of posts, keeping the newest; after Escape drops a waiting stop note, a later stop gets its own', async () => {
  const big = (n) => '[background from your colleague Sam \u00b7 m' + n + ' \u00b7 project p \u00b7 not addressed to you] ' + String(n).padStart(3, '0') + 'x'.repeat(3000);
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  for (let n = 1; n <= 20; n++) h.f.feed(big(n) + '\r');
  h.pending[0](OK('done')); await h.f.drained();
  const d = h.calls[1].prompt;
  assert.ok(d.length < 34 * 1024, 'the digest is ' + d.length + ' characters');
  assert.match(d, /^\[Kosmos: 20 room posts arrived .* The \d+ oldest are left out;/);
  assert.ok(d.includes('] 020x'), 'the newest post was left out');
  // Escape while a stop note waits: the note is dropped and a later stop still gets its own note.
  const e = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));   // 0 long job, 1 another job, 2 the later stop's note
  e.f.feed('long job\r'); e.f.feed(OP('stop') + '\r');   // the note waits behind the ending turn
  e.f.feed('\u001b');                                       // Escape: drops the waiting note
  await within(e.f.drained(), 'Escape did not settle');
  assert.equal(e.calls.length, 1, 'a dropped stop note still ran');
  e.f.feed('another job\r'); e.f.feed(OP('stop') + '\r');
  await within(e.f.drained(), 'the later stop did not end the turn');
  assert.match(e.calls[e.calls.length - 1].prompt, /^\[Kosmos: your operator asked you to stop/, 'a later stop was treated as "already stopping"');
});

test('#4569 review round 3: a message sent between two stops is named to the agent, not only in the pane', async () => {
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed(OP('stop') + '\r');                              // turn 0 ends; the note is turn 1 (held)
  await new Promise((r) => setImmediate(r));
  h.f.feed(OP('actually, deploy the fix first') + '\r');   // waits behind the running note
  h.f.feed(OP('stop') + '\r');                              // drops it
  h.pending[1](OK('Stopped.'));
  await within(h.f.drained(), 'the notes did not finish');
  assert.equal(h.calls.length, 3, 'the in-between message was never mentioned to the agent');
  assert.match(h.calls[2].prompt, /^\[Kosmos: your operator asked you to stop again, and these messages from them, sent in between, were dropped unread: "actually, deploy the fix first"\.\]\n/);
  // CONTROL: a second stop with nothing of the person's in between adds no note.
  const c = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  c.f.feed('long job\r'); c.f.feed(OP('stop') + '\r');
  await new Promise((r) => setImmediate(r));
  c.f.feed(BG(1) + '\r'); c.f.feed(OP('stop') + '\r');
  c.pending[1](OK('Stopped.')); await c.f.drained();
  assert.equal(c.calls.length, 2);
  // "hold" is an answer, not a stop.
  const d = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  d.f.feed('long job\r'); d.f.feed(OP('hold') + '\r');
  assert.equal(d.stops[0], 0, '"hold" stopped the turn');
  d.pending[0](OK('done')); await d.f.drained();
});

test('#4569 review round 4: the same dropped message named twice waits as ONE note, and it is still a stop note', async () => {
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await new Promise((r) => setImmediate(r));
  h.f.feed(OP('x') + '\r'); h.f.feed(OP('stop') + '\r');   // note 2 names "x"
  h.f.feed(OP('x') + '\r'); h.f.feed(OP('stop') + '\r');   // the same note again: not queued twice
  h.f.feed(OP('y') + '\r');                                // the person's next message queues BEHIND the waiting note
  h.pending[1](OK('Stopped.'));
  await within(h.f.drained(), 'the queue did not drain');
  const prompts = h.calls.map((c) => c.prompt);
  assert.equal(prompts.filter((q) => /stop again/.test(q)).length, 1, 'the identical note ran twice: ' + prompts.length);
  assert.ok(/stop again/.test(prompts[2]) && prompts[3] === OP('y'), 'order: ' + prompts.map((q) => q.slice(0, 30)).join(' | '));
});

test('#4569 review round 5: a stop note Muse refuses as busy (the stopped turn still holding the session) is tried again and runs', async () => {
  const run = require('./muserun');
  let busyLeft = 2;
  const h = harness((input, i) => {
    if (i === 0) return 'hold';
    if (/^\[Kosmos: your operator asked you to stop/.test(input.prompt) && busyLeft > 0) { busyLeft--; return { ok: false, text: '', because: run.BUSY }; }
    return OK('Stopped.');
  }, { busyRetryMs: 5 });
  h.f.feed('long job\r'); h.f.feed(OP('are you there') + '\r'); h.f.feed(OP('stop') + '\r');
  await within(h.f.drained(), 'the retried note never finished');
  const notes = h.calls.filter((c) => /^\[Kosmos: your operator asked you to stop/.test(c.prompt));
  assert.equal(notes.length, 3, 'the note was not tried again after a busy answer');
  assert.equal(h.logged.filter((l) => /^\[Kosmos: your operator asked you to stop/.test(l.t)).length, 1, '#5636: a retried note is one log line');
  assert.ok(!h.out().includes(run.BUSY), 'a busy answer the retry recovered from was printed as a failure');
  assert.match(h.out(), /Stopped\./);
  // CONTROL: an ordinary message refused as busy is not retried (only a stop note is).
  const c = harness([{ ok: false, text: '', because: run.BUSY }], { busyRetryMs: 5 });
  c.f.feed('hello\r'); await within(c.f.drained(), 'an ordinary busy message hung');
  assert.equal(c.calls.length, 1);
  assert.ok(c.out().includes('(' + run.BUSY + ')') && !c.out().includes('Stopped before'), 'an ordinary busy message was retried or relabelled: ' + c.out());
});

test('#4569 review round 5: a second stop counts a colleague\'s dropped message to the agent', async () => {
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await new Promise((r) => setImmediate(r));
  h.f.feed(COL('can you check X') + '\r'); h.f.feed(OP('stop') + '\r');
  h.pending[1](OK('Stopped.')); await h.f.drained();
  assert.match(h.calls[2] && h.calls[2].prompt, /^\[Kosmos: your operator asked you to stop again, and 1 message addressed to you was dropped too\.\]\n/);
});

test('#4569 review round 6: Escape during a busy retry\'s wait cancels the note; it never runs after that', async () => {
  const run = require('./muserun');
  assert.equal(run.BUSY, 'Muse Code is still working on this agent\'s last turn', 'musefront spells muserun.BUSY; keep them equal');
  assert.equal(run.STOPPED, 'Stopped before Muse Code finished', 'musefront spells muserun.STOPPED; keep them equal');
  const h = harness((input, i) => {
    if (i === 0) return 'hold';
    if (/^\[Kosmos: your operator asked you to stop/.test(input.prompt)) { input.onStop(() => {}); return { ok: false, text: '', because: run.BUSY }; }   // as muserun: onStop is handed over first
    return OK('ok');
  }, { busyRetryMs: 150 });
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await new Promise((r) => setTimeout(r, 40));    // the note has been refused once and is waiting to retry
  const before = h.calls.length;
  h.f.feed('\u001b');                               // Escape during the wait
  await within(h.f.drained(), 'the front did not settle after Escape');
  assert.equal(h.calls.length, before, 'the cancelled note ran again after Escape');
  assert.match(h.out(), /\(Stopped before Muse Code finished\)\n> $/);
});

test('#4569 review round 7: a stop typed during the wait after Escape starts a fresh note that does not claim a turn was ended', async () => {
  const run = require('./muserun');
  let refusals = 1;
  const h = harness((input, i) => {
    if (i === 0) return 'hold';
    if (/^\[Kosmos: your operator asked you to stop/.test(input.prompt) && refusals-- > 0) { input.onStop(() => {}); return { ok: false, text: '', because: run.BUSY }; }   // as muserun: onStop first
    return OK('ok');
  }, { busyRetryMs: 150 });
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await new Promise((r) => setTimeout(r, 40));      // the first note was refused once; the loop waits (still running)
  h.f.feed('\u001b');                                 // cancels it
  h.f.feed(OP('please stop') + '\r');                // running, nothing waiting, no turn in flight
  await within(h.f.drained(), 'the front did not settle');
  const notes = h.calls.filter((c) => /^\[Kosmos: your operator asked you to stop/.test(c.prompt));
  assert.equal(notes.length, 2, 'expected the cancelled note once and the fresh note once: ' + notes.length);
  assert.match(notes[1].prompt, /^\[Kosmos: your operator asked you to stop, so nothing else was waiting\./, 'the fresh note claimed a turn was ended');
});

test('#4569 review round 8: a note Muse stays busy for is given up after 1 + 4 tries, and says why', async () => {
  const run = require('./muserun');
  const h = harness((input, i) => {
    if (i === 0) return 'hold';
    if (/^\[Kosmos: your operator asked you to stop/.test(input.prompt)) { input.onStop(() => {}); return { ok: false, text: '', because: run.BUSY }; }
    return OK('ok');
  }, { busyRetryMs: 2 });
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await within(h.f.drained(), 'the retries never gave up');
  assert.equal(h.calls.filter((c) => /^\[Kosmos: your operator asked you to stop/.test(c.prompt)).length, 5);
  assert.match(h.out(), new RegExp('\\(' + run.BUSY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\)\\n> $'));
  assert.equal(h.reports[h.reports.length - 1], 'idle');
});

test('#4569 review round 8: two stops in one read: the second finds the first note waiting, not yet running', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r'); h.f.feed(OP('are you there') + '\r');
  h.f.feed(OP('stop') + '\r' + OP('stop') + '\r');   // one chunk: the note is queued, not started, when the second arrives
  await within(h.f.drained(), 'did not settle');
  const notes = h.calls.filter((c) => /^\[Kosmos: your operator asked you to stop/.test(c.prompt));
  assert.equal(notes.length, 1, 'the second stop replaced or duplicated the waiting note');
  assert.match(notes[0].prompt, /dropped unread: "are you there"/);
});

/* #4569 fix 4 (the write-up: "Working, 14 messages waiting" on the card). */
test('#4569 fix 4: while a turn runs, the board hears how many messages wait and how many are the person\'s, once a burst settles', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')), { report: (s, w) => sent.push([s, w ? w.n + '/' + w.yours : '']), noteEveryMs: 20 });
  h.f.feed('long job\r');
  for (let n = 1; n <= 14; n++) h.f.feed(BG(n) + '\r');
  h.f.feed(OP('are you there') + '\r');
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(sent, [['working', ''], ['working', '15/1']], 'a burst was not one report: ' + JSON.stringify(sent));
  h.pending[0](OK('done'));
  await h.f.drained();
  assert.deepEqual(sent[sent.length - 1], ['idle', ''], 'the note outlived the queue');
  // Each turn starts with the count as it is then: the person's message ran first with the 14 posts waiting,
  // then the digest took all 14 at once, leaving nothing.
  assert.deepEqual(sent.slice(2), [['working', '14/0'], ['working', ''], ['idle', '']], JSON.stringify(sent));
});

test('#4569 fix 4: the count follows the person\'s messages, and nothing is reported while idle', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')), { report: (s, w) => sent.push([s, w ? w.n + '/' + w.yours : '']), noteEveryMs: 10 });
  h.f.feed('long job\r'); h.f.feed(OP('one') + '\r');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sent[sent.length - 1][1], '1/1');
  h.f.feed(OP('two') + '\r');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sent[sent.length - 1][1], '2/2');
  h.pending[0](OK('done')); await h.f.drained();
  const n = sent.length;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sent.length, n, 'a note was sent after the front went idle');
});

test('#4569 fix 4: the reporter hands the count to the bridge in its payload; the bridge puts it on a working report and throttles by count', () => {
  const spawned = [];
  const spawn = () => { const c = new EventEmitter(); c.stdin = Object.assign(new EventEmitter(), { end: (d) => spawned.push(d) }); c.unref = () => {}; return c; };
  const report = front.makeReporter({ spawn, node: '/n', env: { KOSMOS_MUSE_BRIDGE: '/b.js' } });
  report('working', { n: 3, yours: 1 }); report('working'); report('idle');
  assert.deepEqual(spawned, ['{"kosmosWaiting":{"n":3,"yours":1}}', '{}', '{}']);
  const bridge = require('../bin/agy-report-bridge');
  assert.deepEqual(bridge.reportFor('PreInvocation', { kosmosWaiting: { n: 3, yours: 1 } }), { state: 'working', text: '', waiting: { n: 3, yours: 1 } });
  assert.deepEqual(bridge.buildBody('working', '', { TMUX_PANE: '%1' }, { n: 3, yours: 1 }).waiting, { n: 3, yours: 1 }, 'the count did not reach the report body');
  assert.equal(bridge.reportFor('PreInvocation', { kosmosWaiting: { n: '3', yours: 1 } }).waiting, undefined, 'a count that is not a number was carried');
  assert.deepEqual(bridge.reportFor('PreInvocation', {}), { state: 'working', text: '' }, 'CONTROL: agy\'s own payload still says nothing');
  assert.equal(bridge.reportFor('Stop', { kosmosWaiting: { n: 1, yours: 0 } }).waiting, undefined, 'an idle report carried a count');
  const fs = require('node:fs');
  const env = { KOSMOS_PORT: '9', TMUX_PANE: '%note-' + process.pid };   // this test's own marker (bridge.markerFile)
  fs.rmSync(bridge.markerFile(env), { force: true });
  try {
    const t = 1700000000000;
    assert.equal(bridge.shouldSend('working', t, env, '3/1'), true);
    assert.equal(bridge.shouldSend('working', t + 1000, env, '3/1'), false, 'CONTROL: the same working count within a minute is held back');
    assert.equal(bridge.shouldSend('working', t + 2000, env, '4/1'), true, 'a new count was held back as a repeat');
    assert.equal(bridge.shouldSend('working', t + 3000, env, ''), true, 'clearing the line was held back');
  } finally { fs.rmSync(bridge.markerFile(env), { force: true }); }
});

/* #4612: the turn's answer rides with the idle report, so the DM can show it when no reply arrived. */
test('#4612: an idle report after a turn that finished with words carries its answer and when the turn began', async () => {
  const sent = [];
  const h = harness([OK('Here is the summary you asked for.')], { report: (s, w, final) => sent.push([s, final || null]) });
  const before = Date.now();
  h.f.feed(OP('summarise it') + '\r');
  await h.f.drained();
  const [state, final] = sent[sent.length - 1];
  assert.equal(state, 'idle');
  assert.equal(final && final.text, 'Here is the summary you asked for.');
  assert.ok(Date.parse(final.startedAt) >= before - 5 && Date.parse(final.startedAt) <= Date.now(), 'startedAt is not when the DM reached the front: ' + final.startedAt);
  // A DM turn that failed after printing part of an answer, or finished with no words, sends no answer (round 3).
  for (const [label, out] of [['a failed turn with partial words', { ok: false, text: 'partial wor', because: 'Muse Code did not finish the turn' }],
    ['a turn with no words', { ok: true, text: '', because: null }]]) {
    const f = []; const g = harness([out], { report: (s, w, x) => f.push(x || null) });
    g.f.feed(OP('x') + '\r'); await g.f.drained();
    assert.equal(f[f.length - 1], null, label + ' was carried as an answer');
  }
});

/* #6319: a DM answer longer than the copy's limit ends with a marker, and the board's own cap keeps the marker. */
test('#6319: an over-limit DM answer is cut with a marker that survives the board, never mid-sentence with nothing said', async () => {
  const selfreport = require('./selfreport');
  const long = 'word '.repeat(1200).trim();   // 5999 characters
  const sent = [];
  const h = harness([OK(long)], { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed(OP('tell me everything') + '\r');
  await h.f.drained();
  const final = sent[sent.length - 1][1];
  assert.ok(final && typeof final.text === 'string', 'no answer was carried');
  const chars = Array.from(final.text);
  assert.ok(chars.length <= front.FINAL_MAX, 'the copy is over the limit: ' + chars.length);
  assert.ok(final.text.endsWith(front.FINAL_CUT_MARK), 'the cut copy does not end with the marker: ...' + final.text.slice(-80));
  assert.ok(long.startsWith(final.text.slice(0, -front.FINAL_CUT_MARK.length)), 'the kept part is not the start of the answer');
  // Two caps sit on the way to the DM: the report bridge's (bin/agy-report-bridge.js) and the board's (selfreport
  // finalOf). The marker must survive both, in that order.
  const bridged = require('../bin/agy-report-bridge').reportFor('Stop', { kosmosFinal: final }).final;
  assert.ok(bridged && bridged.text.endsWith(front.FINAL_CUT_MARK), 'the report bridge cut the marker off');
  const kept = selfreport.finalOf('idle', bridged);
  assert.ok(kept && kept.text.endsWith(front.FINAL_CUT_MARK), 'the board cut the marker off');
  // CONTROL: at the limit exactly, nothing is cut and no marker is added; astral characters count as one each.
  const exact = 'y'.repeat(front.FINAL_MAX);
  assert.equal(front.finalCopy(exact), exact);
  const emoji = '\u{1F600}'.repeat(front.FINAL_MAX);
  assert.equal(front.finalCopy(emoji), emoji, 'a 4000-emoji answer is 4000 characters, not 8000 UTF-16 units');
  assert.ok(front.finalCopy(emoji + 'z').endsWith(front.FINAL_CUT_MARK), 'one character over is cut and marked');
});

test('#4612: the reporter sends the answer as kosmosFinal; the bridge puts it on a Stop or a working report, never agy\'s own', () => {
  const spawned = [];
  const spawn = () => { const c = new EventEmitter(); c.stdin = Object.assign(new EventEmitter(), { end: (d) => spawned.push(d) }); c.unref = () => {}; return c; };
  front.makeReporter({ spawn, node: '/n', env: { KOSMOS_MUSE_BRIDGE: '/b.js' } })('idle', null, { text: 'done', startedAt: '2026-09-29T17:00:00.000Z' });
  assert.deepEqual(JSON.parse(spawned[0]), { kosmosFinal: { text: 'done', startedAt: '2026-09-29T17:00:00.000Z' } });
  const bridge = require('../bin/agy-report-bridge');
  const r = bridge.reportFor('Stop', { kosmosFinal: { text: 'done', startedAt: '2026-09-29T17:00:00.000Z' } });
  assert.deepEqual(r, { state: 'idle', text: '', final: { text: 'done', startedAt: '2026-09-29T17:00:00.000Z' } });
  assert.deepEqual(bridge.buildBody('idle', '', { TMUX_PANE: '%1' }, null, r.final).final, r.final);
  // #4612 review: a working report now carries a pending answer too (the turns queued behind the DM), and its
  // throttle key changes with it, so the answer is not held back as a repeated working report.
  assert.deepEqual(bridge.reportFor('PreInvocation', { kosmosFinal: { text: 'x', startedAt: '2026-09-29T17:00:00.000Z' } }).final, { text: 'x', startedAt: '2026-09-29T17:00:00.000Z' });
  assert.equal(bridge.reportFor('PreInvocation', {}).final, undefined, 'CONTROL: agy\'s own working report carries no answer');
  assert.deepEqual(bridge.reportFor('Stop', {}), { state: 'idle', text: '' }, 'CONTROL: agy\'s own Stop is unchanged');
});

test('#4612 review round 1: the answer carried is the DM turn\'s, even when a room turn runs after it', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : /kosmos reply\]/.test(input.prompt) ? OK('Answer to Josh.') : OK('Nothing here needs me.')),
    { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  const fedAt = Date.now();
  h.f.feed(OP('are you there') + '\r');    // runs next (the person first)
  h.f.feed(BG(1) + '\r');                  // then the room post
  await new Promise((r) => setTimeout(r, 5));
  h.pending[0](OK('done'));
  await h.f.drained();
  const idle = sent.filter(([s]) => s === 'idle');
  assert.equal(idle.length, 1);
  // #4612 review: the answer does not wait for the queue to drain: the room turn's working report carries it.
  const early = sent.findIndex(([s, f]) => s === 'working' && f && f.text === 'Answer to Josh.');
  assert.ok(early >= 0 && early < sent.findIndex(([s]) => s === 'idle'), 'the answer waited for the queue to drain: ' + JSON.stringify(sent));
  assert.equal(idle[0][1] && idle[0][1].text, 'Answer to Josh.', 'the room turn\'s answer was carried: ' + JSON.stringify(idle));
  assert.ok(Date.parse(idle[0][1].startedAt) >= fedAt, 'startedAt is when the DM was fed, not when its turn began');
  // CONTROL: only room turns ran, so no answer is carried.
  const c = []; const r = harness([OK('Nothing here needs me.')], { report: (s, w, final) => c.push(final || null) });
  r.f.feed(BG(2) + '\r'); await r.f.drained();
  assert.equal(c[c.length - 1], null, 'a room turn\'s answer was carried as a DM answer');
  // A room post from the person (the room envelope) is not a DM either.
  const d = []; const q = harness([OK('Room answer.')], { report: (s, w, final) => d.push(final || null) });
  q.f.feed('[message from your operator · m7 · project p · to answer, run: kosmos post --in-reply-to m7 p] hi\r'); await q.f.drained();
  assert.equal(d[d.length - 1], null, 'a room post from the person was carried as a DM answer');
});

test('#4612 review (fresh loop): a DM that waited behind a newer DM is dated by when it arrived, so it cannot pass as the newer one\'s answer', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : /first question/.test(input.prompt) ? OK('Answer to the first.') : OK('Answer to the second.')),
    { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  h.f.feed(OP('first question') + '\r');
  await new Promise((r) => setTimeout(r, 15));
  const secondAt = Date.now();
  h.f.feed(OP('second question') + '\r');
  await new Promise((r) => setTimeout(r, 15));
  h.pending[0](OK('done'));   // the long job ends after BOTH DMs arrived, so the first DM's turn starts after the second
  await h.f.drained();
  const answers = sent.map(([, f]) => f).filter(Boolean);
  assert.equal(h.calls.filter((c) => /first question/.test(c.prompt)).length, 1, 'CONTROL: the first DM\'s turn ran');
  // With the newer DM already waiting, the first DM's answer is never sent: it could only ever show under the newer one.
  assert.equal(answers.filter((f) => f.text === 'Answer to the first.').length, 0, 'the first DM\'s answer went to the board while a newer DM waited: ' + JSON.stringify(sent));
  const second = answers.find((f) => f.text === 'Answer to the second.');
  assert.ok(second && Date.parse(second.startedAt) >= secondAt - 5, 'the second DM\'s answer is missing or dated before it arrived: ' + JSON.stringify(second));
});

test('#4612 review (fresh loop): the same words sent twice: only the later copy\'s answer goes, dated by that copy\'s arrival', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('Answer to status.')), { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  h.f.feed(OP('status?') + '\r');
  await new Promise((r) => setTimeout(r, 20));
  const secondAt = Date.now();
  h.f.feed(OP('status?') + '\r');   // the same words again (the envelope's time is a minute or nothing)
  await new Promise((r) => setTimeout(r, 15));
  h.pending[0](OK('done'));
  await h.f.drained();
  assert.equal(h.calls.filter((c) => /status\?/.test(c.prompt)).length, 2, 'CONTROL: both copies ran');
  const answers = sent.map(([, f]) => f).filter((f) => f && f.text === 'Answer to status.');
  assert.ok(answers.length >= 1, 'no answer went to the board: ' + JSON.stringify(sent));
  // Every answer sent is the later copy's (the earlier one had a newer DM waiting), dated by when that copy arrived.
  for (const f of answers) assert.ok(Date.parse(f.startedAt) >= secondAt - 5, 'an answer carried the first copy\'s time: ' + JSON.stringify(f));
});

test('#4612 review (fresh loop): a second stop\'s note is dated by that stop\'s arrival, not by when it runs', async () => {
  const sent = [];
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : /stop again/.test(input.prompt) ? OK('Stopped again.') : OK('')),
    { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  h.f.feed(OP('stop') + '\r');            // ends turn 0; the note becomes turn 1 (held)
  await new Promise((r) => setImmediate(r));
  h.f.feed(OP('are you there') + '\r');   // waits behind the note
  const stopAt = Date.now();
  h.f.feed(OP('STOP!') + '\r');           // drops "are you there" and queues the second note
  await new Promise((r) => setTimeout(r, 20));
  const releaseAt = Date.now();            // the second note runs only after this
  h.pending[1](OK('Stopped, sorry.'));
  await h.f.drained();
  const more = sent.map(([, f]) => f).find((f) => f && f.text === 'Stopped again.');
  assert.ok(more, 'CONTROL: the second stop\'s note ran and answered: ' + JSON.stringify(sent));
  assert.ok(Date.parse(more.startedAt) >= stopAt - 5 && Date.parse(more.startedAt) < releaseAt, 'the second note was not dated by its stop\'s arrival: ' + JSON.stringify(more));
});

test('#4612 review (fresh loop): a stop request drops the arrival times of the DMs it drops', async () => {
  const sent = [];
  // Only the plain DM is answered with these words: the stop note also names "status?" (as dropped), and gets none.
  const h = harness((input, i) => (i === 0 ? 'hold' : /^\[message from your operator/.test(input.prompt) && /status\?/.test(input.prompt) ? OK('Answer to status.') : OK('')),
    { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  h.f.feed(OP('status?') + '\r');   // waits, then the stop drops it
  await new Promise((r) => setTimeout(r, 5));
  h.f.feed(OP('stop') + '\r');
  await h.f.drained();
  await new Promise((r) => setTimeout(r, 20));
  const resendAt = Date.now();
  h.f.feed(OP('status?') + '\r');
  await h.f.drained();
  const ans = sent.map(([, f]) => f).find((f) => f && f.text === 'Answer to status.');
  assert.ok(ans, 'CONTROL: the resent DM was answered: ' + JSON.stringify(sent));
  assert.ok(Date.parse(ans.startedAt) >= resendAt - 5, 'the resent DM took the dropped copy\'s time: ' + JSON.stringify(ans));
});

test('#4612 review (fresh loop): the answer goes on ONE working report, not on every beat', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : i === 1 ? OK('Answer to Josh.') : i === 2 ? 'hold' : OK('ok')),
    { report: (s, w, final) => sent.push([s, final || null]), workingEveryMs: 10 });
  h.f.feed('long job\r');
  h.f.feed(OP('are you there') + '\r');
  h.f.feed(BG(1) + '\r');
  await new Promise((r) => setTimeout(r, 5));
  h.pending[0](OK('done'));
  await new Promise((r) => setTimeout(r, 60));   // the room turn is held: several beats go by
  const carried = sent.filter(([s, f]) => s === 'working' && f);
  const beats = sent.filter(([s]) => s === 'working').length;
  assert.ok(beats >= 4, 'CONTROL: several working reports went out: ' + beats);
  assert.equal(carried.length, 1, 'the answer rode on ' + carried.length + ' working reports');
  h.pending[1](OK('ok'));
  await h.f.drained();
  assert.equal(sent[sent.length - 1][1] && sent[sent.length - 1][1].text, 'Answer to Josh.', 'the idle report did not carry it');
});

test('#4612 review (fresh loop): only a prompt that STARTS with the DM envelope (or a stop note wrapping one) answers the DM', () => {
  const env = OP('hi');
  assert.equal(front.answersTheDm(env), true, 'CONTROL: the person\'s DM');
  assert.equal(front.answersTheDm('[Kosmos: your operator asked you to stop, so nothing else was waiting. Stop the work you were doing.]\n' + OP('stop')), true, 'CONTROL: a stop note');
  assert.equal(front.answersTheDm('[Kosmos: your operator asked you to stop again, and 1 message addressed to you was dropped too.]\n' + OP('STOP!')), true, 'CONTROL: a second stop\'s note');
  // A room post (or a digest of them) that quotes the envelope on a later line is not the person's DM.
  assert.equal(front.answersTheDm(BG(1) + '\n' + env), false, 'a room post quoting the envelope was taken for the DM');
  assert.equal(front.answersTheDm('[Kosmos: 2 background posts]\n' + BG(1) + '\n' + env), false, 'a digest quoting the envelope was taken for the DM');
});

test('#4612 review (fresh loop): Escape drops the waiting DMs\' arrival times, so the same words sent again are dated by the new send', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('Answer to status.')), { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r');
  h.f.feed(OP('status?') + '\r');   // waits, then Escape drops it
  await new Promise((r) => setTimeout(r, 5));
  h.f.feed('\u001b');
  await new Promise((r) => setTimeout(r, 25));
  const resendAt = Date.now();
  h.f.feed(OP('status?') + '\r');
  await within(h.f.drained(), 'the resent DM never ran');
  const ans = sent.map(([, f]) => f).find((f) => f && f.text === 'Answer to status.');
  assert.ok(ans, 'CONTROL: the resent DM was answered: ' + JSON.stringify(sent));
  assert.ok(Date.parse(ans.startedAt) >= resendAt - 5, 'the resent DM\'s answer took the dropped copy\'s time: ' + JSON.stringify(ans));
});

test('#4612 review (fresh loop): a DM turn that throws leaves no answer to carry', async () => {
  const sent = [];
  const h = harness((input, i) => { if (i === 0) return OK('Earlier answer.'); throw new Error('boom'); },
    { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed(OP('one') + '\r'); await h.f.drained();
  assert.equal(sent[sent.length - 1][1] && sent[sent.length - 1][1].text, 'Earlier answer.', 'CONTROL: the first DM was answered');
  h.f.feed(OP('two') + '\r'); await h.f.drained();
  assert.equal(sent[sent.length - 1][0], 'idle');
  assert.equal(sent[sent.length - 1][1], null, 'a DM turn that threw still carried the earlier answer');
});

test('#4612 review round 2: a stop note\'s answer is carried (it answers the person\'s stop DM); a later failed DM clears an earlier answer', async () => {
  const sent = [];
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('Stopped, sorry.')), { report: (s, w, final) => sent.push([s, final || null]) });
  h.f.feed('long job\r'); h.f.feed(OP('stop') + '\r');
  await within(h.f.drained(), 'the stop did not settle');
  const idle = sent.filter(([s]) => s === 'idle');
  assert.equal(idle[idle.length - 1][1] && idle[idle.length - 1][1].text, 'Stopped, sorry.', 'the stop note\'s answer was not carried');
  // A DM answered, then a second DM whose turn fails, before any idle: nothing is carried (never the older answer).
  const f = [];
  const g = harness((input, i) => (i === 0 ? 'hold' : i === 1 ? OK('first answer') : { ok: false, text: '', because: 'Muse Code did not finish the turn' }),
    { report: (s, w, final) => f.push([s, final || null]) });
  g.f.feed('long job\r'); g.f.feed(OP('one') + '\r'); g.f.feed(OP('two') + '\r');
  g.pending[0](OK('done')); await g.f.drained();
  assert.equal(f.filter(([s]) => s === 'idle').pop()[1], null, 'an older DM\'s answer was carried for a newer DM whose turn failed');
});

test('#4612 review round 2: every real DM envelope form is recognised, straight from engine/messages.js operatorDirect', async () => {
  const src = require('node:fs').readFileSync(require.resolve('./messages'), 'utf8');
  const at = src.indexOf('function operatorDirect(');
  assert.notEqual(at, -1, 'operatorDirect is gone from engine/messages.js');
  const operatorDirect = new Function(src.slice(at, src.indexOf('\n}\n', at) + 2) + '\nreturn operatorDirect;')();
  const forms = [operatorDirect(null, ''), operatorDirect('11:52 AM', ''),
    operatorDirect(null, ' \u00b7 answers your message, posted 11:40 AM'), operatorDirect('11:52 AM', ' \u00b7 answers their earlier message, posted 11:40 AM')];   // the tags dmAnsweredParts makes
  for (const env of forms) {
    const finals = [];
    const h = harness([OK('answer')], { report: (s, w, final) => finals.push(final || null) });
    h.f.feed(env + ' hello\r');
    await h.f.drained();
    assert.equal(finals[finals.length - 1] && finals[finals.length - 1].text, 'answer', 'not recognised as a DM: ' + env);
  }
});

test('#4603 N12: the model a turn names is kept beside the session id; a turn without one, or an unsafe one, changes nothing', async () => {
  const ws = mkTemp('muse-model-');
  const h = harness([{ ok: true, text: 'a', model: 'muse-spark-1' }, { ok: true, text: 'b' }, { ok: true, text: 'c', model: 'bad model; rm' }, { ok: true, text: 'd', model: 'muse-spark-2' }], { workspace: ws });
  const kept = () => { try { return fs.readFileSync(front.modelFile(ws), 'utf8').trim(); } catch { return null; } };
  assert.equal(kept(), null, 'CONTROL: nothing kept before a turn');
  h.f.feed('one\r'); await h.f.drained();
  assert.equal(kept(), 'muse-spark-1');
  assert.equal(path.dirname(front.modelFile(ws)), path.dirname(front.sessionFile(ws)), 'kept beside the session id');
  h.f.feed('two\r'); await h.f.drained();
  assert.equal(kept(), 'muse-spark-1', 'a turn that named no model erased the last one');
  h.f.feed('three\r'); await h.f.drained();
  assert.equal(kept(), 'muse-spark-1', 'an unsafe model string was kept');
  h.f.feed('four\r'); await h.f.drained();
  assert.equal(kept(), 'muse-spark-2', 'a changed model was not kept');
  if (!NO_POSIX_MODES) assert.equal((fs.statSync(front.modelFile(ws)).mode & 0o777).toString(8), '600');
});

test('#4603 N12 review 1: a link or fifo at the model file is not followed or replaced; forgetModel clears a kept model at start', () => {
  const ws = mkTemp('muse-model-guard-');
  fs.mkdirSync(path.dirname(front.modelFile(ws)), { recursive: true });
  const target = path.join(ws, 'elsewhere.txt');
  fs.writeFileSync(target, 'untouched\n');
  fs.symlinkSync(target, front.modelFile(ws));
  assert.equal(front.keepModel(ws, 'muse-spark-1'), false, 'a link was written through');
  assert.equal(fs.readFileSync(target, 'utf8'), 'untouched\n');
  fs.unlinkSync(front.modelFile(ws));
  // CONTROL: a regular file is kept, then forgotten at a start.
  assert.equal(front.keepModel(ws, 'muse-spark-1'), true);
  assert.equal(front.forgetModel(ws), true);
  assert.equal(fs.existsSync(front.modelFile(ws)), false, 'the last life\'s model survived a start');
});

test('#4603 N12 review 3: startup forgets the last life\'s model (main\'s real step); a linked .kosmos is refused; a planted link is cleared', () => {
  const ws = mkTemp('muse-model-start-');
  assert.equal(front.keepModel(ws, 'muse-spark-1'), true);
  const s = front.startup(ws);
  assert.ok(front.UUID_RE.test(s.id), 'startup did not give a session id');
  assert.equal(fs.existsSync(front.modelFile(ws)), false, 'startup kept the last life\'s model');
  // A planted link at the model file is cleared at start; its target is untouched.
  const target = path.join(ws, 'target.txt');
  fs.writeFileSync(target, 'keep\n');
  fs.symlinkSync(target, front.modelFile(ws));
  front.startup(ws);
  assert.equal(fs.existsSync(front.modelFile(ws)), false);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep\n');
  // A .kosmos that is a link is never written through.
  const ws2 = mkTemp('muse-model-linkdir-');
  const outside = mkTemp('muse-model-outside-');
  fs.symlinkSync(outside, path.join(ws2, '.kosmos'));
  assert.equal(front.keepModel(ws2, 'muse-spark-1'), false);
  assert.deepEqual(fs.readdirSync(outside), [], 'a model was written through a linked .kosmos');
  // A relative workspace is refused outright.
  assert.equal(front.keepModel('', 'muse-spark-1'), false);
});

test('#4603 R7: the front keeps the model while the turn still runs, so whoami can name it in the first turn of a life', async () => {
  const ws = mkTemp('muse-model-live-');
  front.startup(ws, {});   // a new life: no model kept
  const kept = () => { try { return fs.readFileSync(front.modelFile(ws), 'utf8').trim(); } catch { return null; } };
  assert.equal(kept(), null, 'CONTROL: nothing kept at start');
  let named = false;
  const h = harness((input) => { if (input.onModel) { input.onModel('muse-spark-7'); named = true; } return 'hold'; }, { workspace: ws });
  h.f.feed('first\r');
  await within(new Promise((ok) => { const t = setInterval(() => { if (h.pending.length) { clearInterval(t); ok(); } }, 5); }), 'the turn never started');
  assert.ok(named, 'the front passed no onModel to runTurn');
  assert.equal(kept(), 'muse-spark-7', 'the model was not kept until the turn ended');
  h.pending[0]({ ok: true, text: 'done', model: 'muse-spark-7' });
  await h.f.drained();
});

// ---- #5636 F7a / #6065 N1: one log line per message the front runs into Muse
const fsx = require('node:fs');
const pathx = require('node:path');

test('#5636 F7a: every message the front runs is handed to the log, once, before its turn', async () => {
  const h = harness([OK('one'), OK('two')]);
  h.f.feed('first\r');
  h.f.feed('second\r');
  await within(h.f.drained(), 'the turns never finished');
  assert.deepEqual(h.logged.map((l) => [l.w, l.t]), [['/w', 'first'], ['/w', 'second']]);
  // Before: when each line was logged, only the earlier turns had run.
  assert.deepEqual(h.logged.map((l) => l.turnsBefore), [0, 1]);
  assert.ok(h.logged.every((l) => /^\d{4}-\d{2}-\d{2}T/.test(l.at) && /^\d{4}-\d{2}-\d{2}T/.test(l.arrived)), 'each line is dated twice');
});

test('#5636 F7a: a line that waited behind a long turn keeps the time it arrived, before the time it ran', async () => {
  const h = harness(['hold', OK('two')]);
  h.f.feed('long job\r');
  h.f.feed('waiting line\r');
  await new Promise((r) => setTimeout(r, 150));   // a wide gap: the assertion keeps 30 ms, so load cannot flake it
  h.pending[0]({ ok: true, text: 'done', because: null });
  await within(h.f.drained(), 'never drained');
  const w = h.logged.find((l) => l.t === 'waiting line');
  assert.ok(Date.parse(w.arrived) + 30 <= Date.parse(w.at), 'arrived ' + w.arrived + ' ran ' + w.at);
});

test('#5636 F7a: a community reminder records its Sent stamp; an unstamped one records none', () => {
  const ct = require('./communityturn');
  const stamped = ct.stamped(ct.TURN_TEXT, new Date(2026, 9, 15, 9, 41).getTime());
  const r = front.turnRecord(stamped, 'T');
  assert.equal(r.sent, '2026-10-15 09:41');
  assert.equal(r.kind, 'other');
  assert.match(r.opening, /^Kosmos here: your last post to the Kosmos\+ community/);   // kosmos#8845 item 2: the new opening
  // CONTROL: the same words without a stamp (an older build, or a second sender) record no Sent time.
  assert.equal(front.turnRecord(ct.TURN_TEXT, 'T').sent, null);
});

test('#6065 N1: a spilled room post records its word count, from the real spill line; a whole one records none', () => {
  const long = Array.from({ length: 2400 }, (_, i) => 'word' + i).join(' ') + '.';
  const pointer = require('./messages').spillLine(long, '/a/Inbox/1.txt');   // the producer, not a copy of its words
  const spilled = '[background from your colleague Mona in room x] ' + pointer;
  const r = front.turnRecord(spilled, 'T');
  assert.deepEqual(r.spillWords, [2400]);
  assert.equal(r.kind, 'background');
  assert.equal(r.chars, spilled.length, 'UTF-16 length, the measure chat.MAX_TEXT uses');
  assert.equal(front.turnRecord('[background from your colleague Mona in room x] short', 'T').spillWords, null, 'control');
});

test('#6065 N1: a spill records the size of its saved copy, from the agent\'s own Inbox', () => {
  const dir = mkTemp('museturns-inbox-');
  const inbox = pathx.join(dir, 'Inbox');
  fsx.mkdirSync(inbox);
  const file = pathx.join(inbox, '7.txt');
  const long = Array.from({ length: 2400 }, (_, i) => 'word' + i).join(' ') + '.';
  fsx.writeFileSync(file, long + '\n');
  const line = '[background from your colleague Mona in room x] ' + require('./messages').spillLine(long, file);
  const r = front.turnRecord(line, 'T', null, dir);
  assert.deepEqual(r.spillBytes, [Buffer.byteLength(long + '\n')]);
  assert.ok(r.spillBytes[0] > 10000, 'over the limit: the spill was by design');
  assert.deepEqual(r.envChars, [line.indexOf(']') + 1], 'the envelope length, which the board\'s limit also counts');
  // A path a colleague wrote that leaves the Inbox, or a deeper folder: never looked at.
  const outside = pathx.join(dir, 'outside.txt');
  fsx.writeFileSync(outside, 'secret');
  const steer = (p) => '[background from your colleague Mona in room x] x (long message, 5 words; the full text is in your own folder at ' + p + ')';
  // A literal ".." in the line (built by hand, so path.join does not resolve it away first).
  assert.deepEqual(front.turnRecord(steer(inbox + pathx.sep + '..' + pathx.sep + 'outside.txt'), 'T', null, dir).spillBytes, [null]);
  assert.deepEqual(front.turnRecord(steer(outside), 'T', null, dir).spillBytes, [null]);
  assert.deepEqual(front.turnRecord(steer(pathx.join(inbox, 'sub') + pathx.sep), 'T', null, dir).spillBytes, [null], 'a trailing separator is refused (by the same equality guard)');
  // Words and sizes stay paired: one entry each per spill, a non-Inbox path giving null in its place.
  const mixed = front.turnRecord(steer(outside) + ' ' + line, 'T', null, dir);
  assert.deepEqual(mixed.spillWords, [5, 2400]);
  assert.deepEqual(mixed.spillBytes, [null, Buffer.byteLength(long + '\n')]);
  // A link at a file in the Inbox is not followed.
  const linked = pathx.join(inbox, '8.txt');
  fsx.symlinkSync(outside, linked);
  assert.deepEqual(front.turnRecord(steer(linked), 'T', null, dir).spillBytes, [null]);
  // A linked Inbox is not looked into at all.
  const ws2 = mkTemp('museturns-linkedinbox-');
  fsx.symlinkSync(inbox, pathx.join(ws2, 'Inbox'));
  assert.deepEqual(front.turnRecord(steer(pathx.join(ws2, 'Inbox', '7.txt')), 'T', null, ws2).spillBytes, [null]);
  // A copy that is gone records null, not a guess.
  fsx.rmSync(file);
  assert.deepEqual(front.turnRecord(line, 'T', null, dir).spillBytes, [null]);
});

test('#6065 N1: a busy digest records how many posts it held and every spill in it', () => {
  const ms = require('./messages');
  const p1 = '[background from your colleague A in room x] ' + ms.spillLine(Array(300).fill('a').join(' ') + '.', '/a/Inbox/1.txt');
  const p2 = '[background from your colleague B in room x] ' + ms.spillLine(Array(500).fill('b').join(' ') + '.', '/a/Inbox/2.txt');
  const h = harness(['hold', OK('digest done')]);
  h.f.feed('first job\r');
  h.f.feed(p1 + '\r');
  h.f.feed(p2 + '\r');
  h.pending[0]({ ok: true, text: 'first done', because: null });
  return within(h.f.drained(), 'never drained').then(() => {
    assert.equal(h.logged.length, 2, 'one line for the first turn and one for the digest');
    const r = front.turnRecord(h.logged[1].t, 'T');
    assert.equal(r.digestPosts, 2);
    assert.deepEqual(r.spillWords, [300, 500]);
    // Each post's own envelope, not the digest header's.
    assert.deepEqual(r.envChars, [p1.indexOf(']') + 1, p2.indexOf(']') + 1]);
    assert.ok(r.opening && !r.opening.startsWith('[background'), 'the opening is the first post\'s words, not an envelope: ' + r.opening);
  });
});

test('#5636 F7a: a stop note is logged once, and the person\'s words in it stay out', async () => {
  const h = harness(['hold', OK('stopped')]);
  h.f.feed('long job\r');
  h.f.feed('[message from your operator Josh] fix [x] privately now\r');
  h.f.feed('[message from your operator Josh] stop\r');
  await within(h.f.drained(), 'never drained');
  const notes = h.logged.filter((l) => l.t.startsWith('[Kosmos: your operator asked you to stop'));
  assert.equal(notes.length, 1, 'the stop note is one line');
  assert.equal(typeof notes[0].arrived, 'string', 'the stop note carries the stop request\'s arrival');
  const r = front.turnRecord(notes[0].t, 'T');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('privately'), 'the person\'s dropped words are not in the record');
});

test('#5636 F7a: a line dropped by Escape leaves no arrival for a later identical line', async () => {
  const h = harness(['hold', OK('again')]);
  h.f.feed('long job\r');
  h.f.feed('same words\r');
  await new Promise((r) => setTimeout(r, 40));
  h.f.stop();   // Escape: the waiting "same words" is dropped
  await within(h.f.drained(), 'the stop never settled');
  const before = Date.now();
  h.f.feed('same words\r');
  await within(h.f.drained(), 'never drained');
  const w = h.logged.filter((l) => l.t === 'same words');
  assert.equal(w.length, 1, 'only the second copy ran');
  assert.ok(Date.parse(w[0].arrived) >= before - 5, 'it carries its own arrival, not the dropped copy\'s: ' + w[0].arrived);
});

test('#5636 F7a: a second stop while the first note runs: its note records an arrival, and what it drops leaves none', async () => {
  // Turns 0 and 1 hold: the long job, then the first stop's note, still running when the second stop comes.
  const h = harness((input, i) => ((i === 0 || i === 1) ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed('[message from your operator Josh] stop\r');
  await within(new Promise((r) => { const t = setInterval(() => { if (h.calls.length === 2) { clearInterval(t); r(); } }, 5); }), 'the first note never started');
  h.f.feed('[message from your operator Josh] the in-between words\r');
  await new Promise((r) => setTimeout(r, 30));
  h.f.feed('[message from your operator Josh] stop\r');   // the second stop: drops the in-between words
  h.pending[1]({ ok: true, text: 'stopped', because: null });
  await within(h.f.drained(), 'never drained');
  const again = h.logged.filter((l) => l.t.startsWith('[Kosmos: your operator asked you to stop again'));
  assert.equal(again.length, 1, 'the second stop note ran once');
  assert.equal(typeof again[0].arrived, 'string', 'it carries its arrival');
  // The dropped in-between message left no arrival behind: the same words sent later carry their own.
  const before = Date.now();
  h.f.feed('[message from your operator Josh] the in-between words\r');
  await within(h.f.drained(), 'never drained');
  const later = h.logged.filter((l) => l.t === '[message from your operator Josh] the in-between words');
  assert.equal(later.length, 1);
  assert.ok(Date.parse(later[0].arrived) >= before - 5, 'it carries its own arrival: ' + later[0].arrived);
});

test('#5636 F7a: a digest is dated by its oldest post, and its folded posts leave no arrival behind', async () => {
  const bg = (n) => '[background from your colleague A in room x] post ' + n;
  const h = harness(['hold', OK('digest'), OK('again')]);
  h.f.feed('long job\r');
  h.f.feed(bg(1) + '\r');
  const firstAt = Date.now();
  await new Promise((r) => setTimeout(r, 40));
  h.f.feed(bg(2) + '\r');   // folded into the digest behind post 1
  h.pending[0]({ ok: true, text: 'done', because: null });
  await within(h.f.drained(), 'never drained');
  const digest = h.logged.find((l) => l.t.startsWith('[Kosmos: 2 room posts'));
  assert.ok(digest, 'the two posts ran as one digest');
  assert.ok(Date.parse(digest.arrived) <= firstAt + 5, 'dated by the oldest post: ' + digest.arrived);
  // The same words as the folded post, sent again later, carry their own arrival (a gap makes a stale one visible).
  await new Promise((r) => setTimeout(r, 40));
  const before = Date.now();
  h.f.feed(bg(2) + '\r');
  await within(h.f.drained(), 'never drained');
  const again = h.logged.filter((l) => l.t === bg(2));
  assert.equal(again.length, 1);
  assert.ok(Date.parse(again[0].arrived) >= before - 5, 'not the folded copy\'s arrival: ' + again[0].arrived);
});

test('#5636 F7a: a line the first stop drops leaves no arrival for the same words later', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed('waiting words\r');
  await new Promise((r) => setTimeout(r, 40));
  h.f.feed('[message from your operator Josh] stop\r');   // the first stop: drops "waiting words"
  await within(h.f.drained(), 'never drained');
  const before = Date.now();
  h.f.feed('waiting words\r');
  await within(h.f.drained(), 'never drained');
  const w = h.logged.filter((l) => l.t === 'waiting words');
  assert.equal(w.length, 1, 'only the resent copy ran');
  assert.ok(Date.parse(w[0].arrived) >= before - 5, 'it carries its own arrival: ' + w[0].arrived);
});

test('#5636 F7a: with no log passed (as main() runs it), the front writes the real log file', async () => {
  const ws = mkTemp('museturns-wired-');
  try {
    const f = front.createFront({ workspace: ws, sessionId: '11111111-2222-4333-8444-555555555555',
      runTurn: () => Promise.resolve(OK('done')), report: () => {}, write: () => {} });
    f.feed('[message from your colleague Mona] hello there\r');
    await within(f.drained(), 'never drained');
    const lines = fsx.readFileSync(front.turnLogFile(ws), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 1);
    assert.match(lines[0].opening, /hello there/);
    assert.equal(typeof lines[0].arrived, 'string');
    assert.equal(typeof lines[0].tz, 'number');
  } finally { fsx.rmSync(ws, { recursive: true, force: true }); }
});

test('#5636 F7a: a throwing log stops nothing, and is called once per message', async () => {
  const order = [];
  const h = harness([OK('a'), OK('b')], { log: () => { order.push('log'); throw new Error('disk full'); } });
  const run = h.f;
  run.feed('one\r');
  run.feed('two\r');
  await within(run.drained(), 'a throwing log stopped the queue');
  assert.equal(h.calls.length, 2, 'both turns ran');
  assert.equal(order.length, 2, 'one log call per message');
});

test('#5636 F7a: the log writes only where git ignores it, and never into a hard link', () => {
  const ws = mkTemp('museturns-');
  try {
    front.logTurn(ws, 'first', 'A');
    const ig = pathx.join(ws, '.kosmos', '.gitignore');
    assert.deepEqual(fsx.readFileSync(ig, 'utf8').trim().split('\n'), ['muse-turns.log', 'muse-turns.log.1'], 'it names its own files');
    assert.ok(fsx.existsSync(front.turnLogFile(ws)), 'and the line is written');
    // Someone else's .gitignore that does not name the log: not edited, and nothing written.
    fsx.writeFileSync(ig, 'notes/\n');
    fsx.rmSync(front.turnLogFile(ws));
    front.logTurn(ws, 'second', 'B');
    assert.equal(fsx.readFileSync(ig, 'utf8'), 'notes/\n', 'their file is untouched');
    assert.ok(!fsx.existsSync(front.turnLogFile(ws)), 'nothing written where git might carry it');
    // Both names, then any negation (one naming the log, or a wildcard): not ignored, nothing written.
    for (const neg of ['!muse-turns.log', '!*.log', '!*']) {
      fsx.writeFileSync(ig, 'muse-turns.log\nmuse-turns.log.1\n' + neg + '\n');
      front.logTurn(ws, 'negated', 'B3');
      assert.ok(!fsx.existsSync(front.turnLogFile(ws)), neg + ' un-ignores it, so nothing is written');
    }
    // A .gitignore that is a link (to a file naming both) is refused: nothing written.
    const realIg = pathx.join(ws, 'real-gitignore');
    fsx.writeFileSync(realIg, 'muse-turns.log\nmuse-turns.log.1\n');
    fsx.rmSync(ig);
    fsx.symlinkSync(realIg, ig);
    front.logTurn(ws, 'linked ignore', 'B1');
    assert.ok(!fsx.existsSync(front.turnLogFile(ws)), 'a linked .gitignore is not trusted');
    fsx.unlinkSync(ig);
    // One that names only the main file: the .1 copy would not be ignored, so nothing is written.
    fsx.writeFileSync(ig, 'muse-turns.log\n');
    front.logTurn(ws, 'only one name', 'B2');
    assert.ok(!fsx.existsSync(front.turnLogFile(ws)), 'nothing written when the .1 copy is not ignored');
    fsx.writeFileSync(ig, 'muse-turns.log\nmuse-turns.log.1\n');
    // A hard link at the file: the other name never receives a line.
    const other = pathx.join(ws, 'other.txt');
    fsx.writeFileSync(other, '');
    fsx.linkSync(other, front.turnLogFile(ws));
    front.logTurn(ws, 'third', 'C');
    assert.equal(fsx.readFileSync(other, 'utf8'), '', 'a hard link received nothing');
    // A full hard-linked file with rotation blocked: the other name is never cut.
    fsx.writeFileSync(other, 'y'.repeat(front.TURN_LOG_MAX + 1));
    fsx.mkdirSync(front.turnLogFile(ws) + '.1');
    front.logTurn(ws, 'fourth', 'D');
    assert.equal(fsx.statSync(other).size, front.TURN_LOG_MAX + 1, 'the hard link\'s other name was not truncated');
  } finally { fsx.rmSync(ws, { recursive: true, force: true }); }
});

test('#5636 F7a: logTurn writes nothing through a linked .kosmos, into a fifo or link, or for a relative workspace', () => {
  const ws = mkTemp('museturns-');
  const elsewhere = mkTemp('museturns-other-');
  try {
    front.logTurn(pathx.join(ws, 'gone', 'ws'), 'x', 'A');
    assert.ok(!fsx.existsSync(pathx.join(ws, 'gone')), 'a workspace that is not there is not created');
    front.logTurn('relative/ws', 'x', 'A');
    assert.ok(!fsx.existsSync(pathx.join('relative', 'ws')), 'a relative workspace is never written');
    fsx.symlinkSync(elsewhere, pathx.join(ws, '.kosmos'));
    front.logTurn(ws, 'x', 'A');
    assert.deepEqual(fsx.readdirSync(elsewhere), [], 'nothing written through a linked .kosmos');
    fsx.unlinkSync(pathx.join(ws, '.kosmos'));
    fsx.mkdirSync(pathx.join(ws, '.kosmos'));
    const target = pathx.join(elsewhere, 'target');
    fsx.writeFileSync(target, '');
    fsx.symlinkSync(target, front.turnLogFile(ws));
    front.logTurn(ws, 'x', 'A');
    assert.equal(fsx.readFileSync(target, 'utf8'), '', 'nothing written through a link at the file');
    // A fifo (only where mkfifo exists; a machine without it skips this arm).
    fsx.unlinkSync(front.turnLogFile(ws));
    let fifo = false;
    try { require('node:child_process').execFileSync('mkfifo', [front.turnLogFile(ws)], { stdio: 'ignore' }); fifo = true; } catch { fifo = false; }
    if (fifo) {
      const t0 = Date.now();
      front.logTurn(ws, 'x', 'A');   // a blocking open would hang the test here
      assert.ok(Date.now() - t0 < 2000, 'a fifo did not hang the log');
    }
  } finally { fsx.rmSync(ws, { recursive: true, force: true }); fsx.rmSync(elsewhere, { recursive: true, force: true }); }
});


test('#5636 F7a: tz is the local offset, west of UTC negative (a fixed zone, so a UTC machine still checks the sign)', () => {
  const was = process.env.TZ;
  try {
    process.env.TZ = 'America/Chicago';
    assert.equal(front.turnRecord('x', '2026-01-15T12:00:00Z').tz, -360, 'Chicago in winter is UTC-6');
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('#5636 F7a: an allowlisted line holding the person\'s envelope later keeps no opening', () => {
  const r = front.turnRecord('[background from your colleague Mona in room x] she wrote [message from your operator Josh] my plan', 'T');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('my plan'));
});

test('#6065 N1: a room post answering another keeps its own words, not the quoted ones', () => {
  // The shape messages.js builds for a room reply: tag inside the bracket, then the quote, then the body.
  const line = '[background from your colleague Mona \u00b7 m3 \u00b7 answers m2 by Renet, posted 2:02 PM \u00b7 project Q4] '
    + '(answering: "the quoted first words") the release notes are ready';
  const r = front.turnRecord(line, 'T');
  assert.match(r.opening, /^the release notes are ready/);
  assert.ok(!r.opening.includes('quoted'), 'the quoted words are not the opening');
});

test('#5636 F7a: a community reminder keeps its own start, even with a "]" inside it', () => {
  const r = front.turnRecord('Kosmos here: [community] your last post was 3 hours ago or more.', 'T');
  assert.match(r.opening, /^Kosmos here: \[community\] your last post/);
});

test('#5636 F7a: a reply with an empty body keeps no opening (never the quoted words)', () => {
  const line = '[background from your colleague Mona \u00b7 m3 \u00b7 answers m2, posted 2:02 PM] (answering: "the quoted words") ';
  const r = front.turnRecord(line, 'T');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('quoted'));
});

test('#5636 F7a: an opening is cut on whole characters', () => {
  const r = front.turnRecord('Kosmos here: ' + '\u{1F600}'.repeat(80), 'T');
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(r.opening.replace(/\.\.\.$/, '')), 'no lone high surrogate at the cut');
});

test('#5636 F7a: a task line quoting the person keeps no opening', () => {
  const r = front.turnRecord('[Kosmos: you were given task 12 in "Q4": rewrite the pricing page for the board. Say when it is done.]', 'T');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('pricing'));
});

test('#5636 F7a: words typed straight into the pane (no envelope) keep no opening', () => {
  const r = front.turnRecord('my private plan for the launch', 'T');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('private'));
  // CONTROL: a colleague's addressed message keeps its opening.
  assert.match(front.turnRecord('[message from your colleague Mona] the build is green', 'T').opening, /build is green/);
});

test('#5636 F7a: the person\'s own words stay out of the log', () => {
  const r = front.turnRecord('[message from your operator Josh] my private plan for the launch', 'T');
  assert.equal(r.kind, 'operator');
  assert.equal(r.opening, undefined);
  assert.ok(!JSON.stringify(r).includes('private plan'));
});

test('#5636 F7a: logTurn appends JSON lines in .kosmos, moves a full file aside, and never throws', () => {
  const ws = mkTemp('museturns-');
  try {
    front.logTurn(ws, 'Kosmos here: hello', 'A');
    front.logTurn(ws, 'Kosmos here: again', 'B');
    const file = front.turnLogFile(ws);
    const lines = fsx.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => [l.at, l.opening]), [['A', 'Kosmos here: hello'], ['B', 'Kosmos here: again']]);
    fsx.writeFileSync(file, 'x'.repeat(front.TURN_LOG_MAX + 1));
    front.logTurn(ws, 'after', 'C');
    assert.ok(fsx.existsSync(file + '.1'), 'the full file moved aside');
    assert.equal(JSON.parse(fsx.readFileSync(file, 'utf8')).at, 'C');
    // A folder that cannot be written: no throw.
    assert.doesNotThrow(() => front.logTurn(pathx.join(file, 'not-a-dir'), 'x', 'D'));
    // A folder at .1 blocks the move aside: the log is cut instead, and still written.
    fsx.rmSync(file + '.1', { force: true });
    fsx.mkdirSync(file + '.1');
    fsx.writeFileSync(file, 'x'.repeat(front.TURN_LOG_MAX + 1));
    front.logTurn(ws, 'still', 'E');
    assert.equal(JSON.parse(fsx.readFileSync(file, 'utf8')).at, 'E', 'logging went on past a blocked rotation');
  } finally { fsx.rmSync(ws, { recursive: true, force: true }); }
});

/* kosmos#8864: a line sent automatically (messages.automaticWake's bracket) rides as the person's DM, so it is queued
   and answered like theirs, but it is named for what it is, it cannot stop Muse, and a stop note lists it apart. */
const AUTO = (t) => require('./messages').automaticWake('11:52 AM') + ' ' + t;

test('kosmos#8864: an automatic line is queued with the person\'s, and the pane names it as sent automatically', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok ' + i)));
  h.f.feed('long job\r');
  h.f.feed(COL('can you check X') + '\r');
  h.f.feed(AUTO('The box just rebooted.') + '\r');
  assert.match(h.out(), /queued ahead of other waiting messages: a line sent automatically on this computer/, 'the automatic line was named as the person\'s');
  assert.doesNotMatch(h.out(), /queued ahead of other waiting messages: a message from your operator/);
  h.pending[0](OK('done'));
  await within(h.f.drained(), 'the queue did not drain');
  assert.deepEqual(h.calls.map((c) => c.prompt), ['long job', AUTO('The box just rebooted.'), COL('can you check X')]);
});

test('kosmos#8864: an automatic line saying "stop" does not stop Muse; the person saying it does', async () => {
  const h = harness((input, i) => (i === 0 ? 'hold' : OK('ok')));
  h.f.feed('long job\r');
  h.f.feed(AUTO('stop') + '\r');
  assert.equal(h.stops[0], 0, 'an automatic "stop" stopped the running turn');
  h.f.feed(OP('waiting from Josh') + '\r');
  h.f.feed(OP('Stop.') + '\r');
  await within(h.f.drained(), 'CONTROL: the person\'s "stop" did not end the running turn');
  assert.equal(h.stops[0], 1, 'CONTROL: the person\'s "stop" did not stop the turn');
  const note = h.calls[1].prompt;
  assert.match(note, /these earlier messages from your operator were dropped unread: "waiting from Josh"/, 'the person\'s dropped message is not named as theirs');
  assert.match(note, /these lines sent automatically on this computer were dropped unread: "stop"/, 'the automatic line is not listed apart');
  assert.doesNotMatch(note, /from your operator were dropped unread: "stop"/, 'the automatic line was listed as the person\'s');
});

test('#7535: a file Muse names during a turn is passed on with this agent\'s folder and session; a failure there never ends the turn', async () => {
  const seen = [];
  const runTurn = (input) => { input.onEdit('list.txt'); input.onEdit('made.txt'); return Promise.resolve(OK('DONE')); };
  let out = '';
  const mk = (edited) => front.createFront({ workspace: '/w', sessionId: '11111111-2222-4333-8444-555555555555', runTurn, report: () => {}, write: (t) => { out += t; }, log: () => {}, edited });
  const f = mk((w, s, file) => seen.push([w, s, file]));
  f.feed('go\r');
  await f.drained();
  assert.deepEqual(seen, [['/w', '11111111-2222-4333-8444-555555555555', 'list.txt'], ['/w', '11111111-2222-4333-8444-555555555555', 'made.txt']]);
  assert.match(out, /DONE/);
  // A reporter that throws: the answer still reaches the pane.
  out = '';
  const f2 = mk(() => { throw new Error('boom'); });
  f2.feed('go\r');
  await f2.drained();
  assert.match(out, /DONE/, 'a failed record ended the turn');
  // With no reporter given (every caller before this card) the turn runs as before.
  out = '';
  const f3 = front.createFront({ workspace: '/w', sessionId: '11111111-2222-4333-8444-555555555555', runTurn, report: () => {}, write: (t) => { out += t; }, log: () => {} });
  f3.feed('go\r');
  await f3.drained();
  assert.match(out, /DONE/);
});

test('#7535: the real start wires the edit reporter into the front (main is not run by any test)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'musefront.js'), 'utf8');
  const main = src.slice(src.indexOf('\nfunction main('));
  assert.ok(main.length > 100, 'main was not found');
  assert.match(main, /createFront\(\{[^\n]*\bedited: makeEditReporter\(\)/, 'a Muse agent\'s edits reach nobody: main no longer passes the reporter');
});
