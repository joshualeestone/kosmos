'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9486 slice 15: deliverAsync's line pastes off the board's thread. pasteWire (synchronous) and pasteWireAsync
   drive one set of steps (pasteWireSteps), so they send the same tmux calls in the same order and decide the same,
   failures included; and the real call (tmuxExecAsync) answers in tmux()'s shape without holding the thread.
   (The deliver path through the async paste is run by 23 existing tests: chipshapes-6249, composer-6249 and others,
   each of which fails when pasteWireAsync is broken.) */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SKIP_POSIX = require('../test-support/skip-on-win32').skipOnWin32('it fakes tmux with a #!/bin/sh script');
const chat = require('./chat');
const { pasteWire, pasteWireAsync, pasteWireSteps, tmuxExecAsync } = chat._pasteForTest;

const LONG = 'word '.repeat(150).trim();   // three chunks or more

function scripted(failAt) {
  const calls = [];
  const fn = (args) => {
    calls.push(args.filter((a) => !/^kosmos-msg-/.test(a)).join(' ').slice(0, 40));
    if (failAt !== null && calls.length === failAt) return { ran: true, spawnFailed: false, status: 1, out: '', err: 'no' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  };
  return { calls, fn };
}

test('kosmos#9486 slice 15: the async paste sends the same calls and decides the same as the synchronous one, failures included', async () => {
  for (const failAt of [null, 1, 2, 3, 4]) {
    const a = scripted(failAt);
    chat.setRunner(a.fn);
    const sync = pasteWire('s:0.0', LONG);
    const b = scripted(failAt);
    chat.setRunner(b.fn);
    const got = await pasteWireAsync('s:0.0', LONG);
    chat.setRunner(null);
    assert.deepEqual(b.calls, a.calls, `failing at call ${failAt}: the async paste sent other calls`);
    assert.deepEqual({ ...got }, { ...sync }, `failing at call ${failAt}: the async paste decided otherwise`);
  }
  // A failed set or paste cleans its buffer up (the steps are shared, so parity alone cannot see one dropped).
  for (const failAt of [1, 2]) {
    const c = scripted(failAt); chat.setRunner(c.fn); pasteWire('s:0.0', LONG); chat.setRunner(null);
    assert.deepEqual(c.calls.slice(failAt), ['delete-buffer -b'], `failing at call ${failAt}: no clean-up of its buffer`);
  }
  // CONTROL: the cases differ (a later failure leaves part of it pasted, a first one nothing).
  const first = scripted(1); chat.setRunner(first.fn); const f1 = pasteWire('s:0.0', LONG);
  const later = scripted(3); chat.setRunner(later.fn); const f3 = pasteWire('s:0.0', LONG);
  chat.setRunner(null);
  assert.equal(f1.pastedAny, false);
  assert.equal(f3.pastedAny, true, 'CONTROL: a failure after a landed chunk did not say part of it landed');
});

test('kosmos#9486 slice 15: the real call answers in tmux()\'s shape (ran, refused, never started, timed out)', { skip: SKIP_POSIX, timeout: 20000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asyncpaste-9486-'));
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, '#!/bin/sh\ncase "$1" in refuse) echo nope >&2; exit 1 ;; esac\nprintf ok\nexit 0\n', { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  try {
    process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
    assert.deepEqual(await tmuxExecAsync(['list-sessions']), { ran: true, spawnFailed: false, status: 0, out: 'ok', err: '' });
    const refused = await tmuxExecAsync(['refuse']);
    assert.equal(refused.ran, true); assert.equal(refused.status, 1); assert.equal(refused.spawnFailed, false);
    assert.match(refused.err, /nope/);
    // Review 1: an argument execFile refuses outright (a NUL byte) is "never started", as tmux() reads the same throw.
    const nul = await tmuxExecAsync(['set-buffer', '--', 'a\u0000b']);
    assert.equal(nul.ran, false); assert.equal(nul.spawnFailed, true, 'a refused argument rejected or read as "did not answer"');
    // Review 1 NIT: a timeout is "ran, did not answer" (UNCONFIRMED), never "never started".
    const slow = path.join(dir, 'slow-tmux');
    fs.writeFileSync(slow, '#!/bin/sh\nsleep 7\n', { mode: 0o755 });
    process.env.AGENT_WORKFORCE_TMUX_BIN = slow;
    const late = await tmuxExecAsync(['list-sessions']);
    assert.equal(late.ran, false); assert.equal(late.spawnFailed, false, 'a timed-out call read as never started (re-sending would double it)');
    process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(dir, 'no-such-tmux');
    const gone = await tmuxExecAsync(['list-sessions']);
    assert.equal(gone.ran, false); assert.equal(gone.spawnFailed, true, 'a tmux that never started read as "did not answer"');
  } finally {
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kosmos#9486 slice 15: a slow tmux pasting a long line does not hold the board\'s thread', { skip: SKIP_POSIX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asyncpaste-slow-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh\nprintf x >> '${count}'\nsleep 0.25\nexit 0\n`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  let longest = 0, last = 0, running = true;
  const spin = () => { const t = Date.now(); if (last) longest = Math.max(longest, t - last); last = t; if (running) setImmediate(spin); };
  try {
    setImmediate(spin);
    while (!last) await new Promise((r) => setImmediate(r));
    const began = Date.now();
    // The async driver over the real call, as pasteWireAsync drives it in production.
    const steps = pasteWireSteps('s:0.0', LONG);
    let step = steps.next();
    while (!step.done) step = steps.next(await tmuxExecAsync(step.value));
    running = false;
    const calls = fs.readFileSync(count, 'utf8').length;
    assert.equal(step.value.status, 0);
    assert.ok(calls >= 6, `CONTROL: only ${calls} tmux calls, so the line was not long`);
    assert.ok(Date.now() - began >= calls * 200, 'CONTROL: the slow tmux was not waited on');
    assert.ok(longest < 200, `the board's thread was held ${longest} ms by the paste`);
  } finally {
    running = false;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kosmos#9486 slice 15: deliverAsync\'s line takes the async paste; every other caller the synchronous one', () => {
  /* The 23 deliver tests that run through pasteWireAsync would still pass if the async path pasted synchronously (they
     do not time the thread), so the choice itself is pinned here. */
  const src = fs.readFileSync(path.join(__dirname, 'chat.js'), 'utf8');
  const at = src.indexOf('function deliverWithGap(');
  const end = src.indexOf('\n}\n', at);
  const body = src.slice(at, end);
  assert.match(body, /if \(asynchronousGap && deliveryQueues\.has\(target\) && \(pauser \|\| !runner\)\) return pasteWireAsync\(target, wire, marked, openedBetween\)\.then\(afterPaste\);/, 'deliverAsync\'s line does not paste off the thread');
  assert.match(body, /return afterPaste\(pasteWire\(target, wire, marked, openedBetween\)\);\s*$/, 'the other callers do not paste synchronously at the end');
  assert.equal((body.match(/pasteWire(Async)?\(target, wire\b/g) || []).length, 2, 'CONTROL: another paste was added to deliverWithGap');
});
