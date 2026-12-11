'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10797: Codex, Gemini and Grok. "Delivered" used to mean "typed, and Enter pressed". Now the prompt is looked at after the
   Enter, and a line kept back because a question opened is sent from there once the question has closed, by itself and
   once. The pane here is a small model of these programs: it keeps what is typed, draws it as they do (recorded screens:
   test-support/<provider>-screens/prompt-*), and takes it on an Enter unless told not to. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-typedline-10797-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const fleet = require('../test-support/fleet');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'test-support', ...p), 'utf8');
const MSG = '[from bob] please read the two files and say which one is newer';
const NEXT = '[from eve] a second line, about something else';
const wrap = (text) => { const rows = ['']; for (const w of text.split(' ')) { if ((rows[rows.length - 1] + ' ' + w).length > 74) rows.push(w); else rows[rows.length - 1] += (rows[rows.length - 1] ? ' ' : '') + w; } return rows; };
// Of a long text Codex and Gemini draw the end only; Codex says so with an arrow.
const codexRows = (text) => { const all = wrap(text); const rows = all.slice(-12); return rows.map((r, i) => (i ? '  ' : '\x1b[1m›\x1b[0m ') + r + (i || all.length <= 12 ? '' : ' \x1b[2m\u2191\x1b[0m')); };
const DRAW = {
  codex: (text, sent) => [...sent.flatMap((l) => ['\x1b[1m›\x1b[0m ' + l, '', '• Noted.', '']), ...(text ? codexRows(text) : ['\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m']), '', '  \x1b[33mgpt-5.4 default\x1b[39m · /proj', ''].join('\n'),
  gemini: (text, sent) => [...sent.flatMap((l) => ['▄'.repeat(80), ' > ' + l, '▀'.repeat(80), '✦ Noted.', '']), ' YOLO Ctrl+Y', '▄'.repeat(80),
    ...(text ? wrap(text).slice(-10).map((r, i) => (i ? '   ' : ' * ') + r) : [' *   Type your message or @path/to/file']), '▀'.repeat(80), ' workspace (/directory)', ' /proj', ''].join('\n'),
  // After a turn Grok offers a next message of its own in the empty box, in italics.
  grok: (text, sent) => [...sent.flatMap((l) => ['     \u276f ' + l, '     Noted.', '']), '  \u256d' + '\u2500'.repeat(78) + '\u256e',
    ...(text ? wrap(text) : [sent.length ? '\x1b[3mGo on, please.\x1b[0m' : '']).map((r, i) => '  \u2502 ' + (i ? '  ' : '\u276f ') + r + ' \u2502'), '  \u2570' + '\u2500'.repeat(70) + ' Grok \u2500\u256f', '  Shift+Tab:mode', ''].join('\n'),
};
const COMMAND = { codex: 'codex', gemini: 'node', grok: 'grok' };
const QUESTION = { codex: read('codex-screens', 'hook-review-table-trusted-80cols-0.169.0.txt'), gemini: read('gemini-screens', 'question-0.61.0.txt'), grok: read('grok-screens', 'question-1.0.41.txt') };

async function on(runner, opts, fn) {
  chat.resetForTests();
  const pane = { text: '', sent: [], enters: 0, deaf: 0, asking: false, askAfterPaste: false, ...opts };
  const screen = () => (pane.asking ? pane.drawn || QUESTION[runner] : DRAW[runner](pane.text, pane.sent));
  const board = fleet.install([fleet.agent('al', { state: runner === 'codex' ? 'idle' : 'unknown', runner, command: COMMAND[runner], screen: runner === 'codex' ? '\u203a Ask Codex to do anything\n  gpt-5.4\n' : DRAW[runner]('', []) })]);
  let buffer = '';
  chat.setRunner((args) => {
    const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });
    if (args[0] === 'display-message') return ok((pane.shell ? 'zsh' : COMMAND[runner]) + '\t\t0\n');
    // The real ones draw that they took a line some milliseconds after the Enter: `slow` looks still see it.
    if (args[0] === 'capture-pane' && args.includes('-e') && pane.due !== undefined) { if (pane.due > 0) pane.due -= 1; else { pane.sent.push(pane.text); pane.text = ''; pane.due = undefined; } }
    if (args[0] === 'capture-pane' && pane.onLook) pane.onLook(args.includes('-e'));
    if (args[0] === 'capture-pane') return ok(args.includes('-e') ? screen() : screen().replace(/\x1b\[[0-9;]*m/g, ''));
    if (args[0] === 'set-buffer') buffer = args[args.length - 1];
    if (pane.answering && pane.answering(args)) return ok();
    if (args[0] === 'paste-buffer') { pane.pastes = (pane.pastes || 0) + 1; if (pane.asking) pane.into = true; else pane.text += buffer; if (pane.pastes === pane.askAfter) pane.asking = true; if (pane.askAfterPaste) { pane.asking = true; pane.askAfterPaste = false; } }
    if (args[0] === 'send-keys' && args[args.length - 1] === 'Enter') {
      pane.enters += 1;
      if (pane.askOnEnter) { pane.asking = true; pane.askOnEnter = false; if (!pane.deaf) { pane.sent.push(pane.text); pane.text = ''; } return ok(); }
      if (pane.asking) pane.answered = true; else if (pane.deaf > 0) pane.deaf -= 1; else if (pane.slow) pane.due = pane.slow; else if (pane.text) { pane.sent.push(pane.text); pane.text = ''; }
    }
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  const retries = [];
  chat.setUnsentRetryScheduler((ms, go) => retries.push(go));
  chat.setRosterSource(() => board.agents);
  const flush = async () => { for (let i = 0; i < 40; i += 1) await new Promise((r) => setImmediate(r)); };
  try { await fn({ pane, roster: board.agents, retries, retry: async () => { assert.ok(retries.length, 'no later try was set'); retries.shift()(); await flush(); } }); } finally { board.restore(); }
}
test.after(() => { chat.setRunner(null); chat.setUnsentRetryScheduler(null); chat.resetForTests(); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

for (const runner of ['codex', 'gemini', 'grok']) {
  test(`#10797 ${runner}: a line it takes is delivered after one Enter, and said to be seen`, () => on(runner, {}, async ({ pane, roster }) => {
    for (const how of ['deliverAsync', 'deliver']) {
      pane.sent = []; pane.enters = 0;
      const v = await chat[how]('al', MSG, roster);
      assert.deepEqual([v.state, v.confirm, pane.enters, pane.sent], [chat.DELIVERY.PLACED, 'sent', 1, [MSG]], how + ' ' + JSON.stringify(v));
    }
  }));

  test(`#10797 ${runner}: an Enter that did not take is pressed once more, and the line goes once`, () => on(runner, { deaf: 1 }, async ({ pane, roster }) => {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([v.state, v.enterRetried, pane.enters, pane.sent], [chat.DELIVERY.PLACED, true, 2, [MSG]], JSON.stringify(v));
  }));

  test(`#10797 ${runner}: a line that stays in the prompt is never called delivered, and goes later by itself`, () => on(runner, { deaf: 99 }, async ({ pane, roster, retry }) => {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([v.state, v.unsubmitted, v.confirm, pane.sent], [chat.DELIVERY.UNCONFIRMED, true, 'unsent', []], JSON.stringify(v));
    pane.deaf = 0;
    await retry();
    assert.deepEqual([pane.sent, pane.text], [[MSG], '']);
  }));

  test(`#10797 ${runner}: a line kept back by a question is sent after it closes, never into it`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster, retry }) => {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([v.state, v.confirm, pane.enters], [chat.DELIVERY.UNCONFIRMED, 'question', 0], JSON.stringify(v));
    await retry();
    assert.equal(pane.enters, 0, 'pressed into the open question');
    pane.asking = false;
    await retry();
    assert.deepEqual([pane.sent, pane.text, pane.answered], [[MSG], '', undefined]);
  }));

  test(`#10797 ${runner}: the next line never goes behind a kept one: the kept one is sent first, by itself`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster }) => {
    const kept = await chat.deliverAsync('al', MSG, roster);
    pane.asking = false;
    const told = [];
    chat.setEarlierSubmittedHook((seq) => told.push(seq));
    let v;
    try { v = await chat.deliverAsync('al', NEXT, roster); } finally { chat.setEarlierSubmittedHook(null); }
    assert.deepEqual(pane.sent, [MSG, NEXT]);
    assert.ok(kept.unsentSeq != null);
    assert.deepEqual(told, [kept.unsentSeq], 'the one who sent the kept line is not told that it went');
    assert.deepEqual([v.state, v.earlierSubmitted], [chat.DELIVERY.PLACED, true], JSON.stringify(v));
    // And when it cannot be sent, the next is refused with nothing typed.
    pane.askAfterPaste = true;
    await chat.deliverAsync('al', MSG, roster);
    pane.asking = false; pane.deaf = 99;
    const w = await chat.deliverAsync('al', NEXT, roster);
    assert.deepEqual([w.state, w.inputHeld, pane.text], [chat.DELIVERY.COULD_NOT, true, MSG], JSON.stringify(w));
    // What waits behind it is let go as soon as ours is gone, whatever a person has begun to type there (round 1).
    const { isReleased } = require('./limitqueue').sweepHooks({ chat, messages: {} });
    const held = () => isReleased(roster[0], roster, [{ input: true }]);
    assert.equal(held(), false, 'let go while the kept line still stands there');
    pane.text = 'my own half written note';
    assert.equal(held(), true);
    pane.text = '';
    assert.equal(held(), true);
    pane.asking = true;
    assert.equal(held(), false, 'let go into a question');
  }));

  test(`#10797 ${runner}: a question that opens on the Enter of the kept line gets nothing typed into it`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster }) => {
    for (const deaf of [0, 1]) {
      Object.assign(pane, { text: '', asking: false, askAfterPaste: true, deaf: 0 });
      await chat.deliverAsync('al', MSG, roster);
      Object.assign(pane, { asking: false, askOnEnter: true, deaf, pastes: 0 });
      const v = await chat.deliverAsync('al', NEXT, roster);
      assert.deepEqual([v.state, v.menuOpen, pane.pastes, pane.into], [chat.DELIVERY.COULD_NOT, true, 0, undefined], JSON.stringify(v));
    }
  }));

  test(`#10797 ${runner}: the prompt is read again right before the Enter on a kept line`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster }) => {
    const added = MSG + ' and something I added';
    await chat.deliverAsync('al', MSG, roster);
    Object.assign(pane, { asking: false, enters: 0 });
    let looks = 0;
    pane.onLook = (colours) => { if (colours) looks += 1; if (looks === 2) pane.text = added; };
    const v = await chat.deliverAsync('al', NEXT, roster);
    assert.deepEqual([v.state, pane.enters, pane.text], [chat.DELIVERY.COULD_NOT, 0, added], JSON.stringify(v));
  }));

  test(`#10797 ${runner}: the prompt is read again right before a second Enter`, () => on(runner, { deaf: 1 }, async ({ pane, roster }) => {
    const added = MSG + ' and something I added';
    let last = 0;   // 25 looks wait for the line to go, the 26th ends the wait, the 27th is the one before the Enter
    pane.onLook = (colours) => { if (!colours || !pane.enters) return; last += 1; if (last === 27) pane.text = added; };
    const w = await chat.deliverAsync('al', MSG, roster);
    assert.ok(last >= 27, 'CONTROL: the last look was reached: ' + last);
    assert.deepEqual([w.state, pane.enters, pane.sent], [chat.DELIVERY.UNCONFIRMED, 1, []], JSON.stringify(w));
  }));

  test(`#10797 ${runner}: a room post held back by a question stays untold`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster }) => {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.equal(v.untold, true, JSON.stringify(v));
  }));

  test(`#10797 ${runner}: a text the program draws as a pasted mark is said to be unread, not seen to be sent`, () => on(runner, { deaf: 99 }, async ({ pane, roster, retries }) => {
    pane.onLook = () => { if (pane.enters) pane.text = '[Pasted Content 1250 chars]'; };
    const w = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([w.state, w.confirm, pane.enters], [chat.DELIVERY.PLACED, 'unread', 1], JSON.stringify(w));
    assert.equal(retries.length, 0, 'a later try was set for a line nobody saw stay');
  }));

  test(`#10797 ${runner}: no Enter on a kept line for a paused agent, nor into a window that is a shell by then`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster }) => {
    await chat.deliverAsync('al', MSG, roster);
    Object.assign(pane, { asking: false, enters: 0 });
    let looks = 0;
    pane.onLook = (colours) => { if (colours && (looks += 1) === 1) pane.shell = true; };
    await chat.deliverAsync('al', NEXT, roster);
    assert.deepEqual([pane.enters, pane.text], [0, MSG], 'pressed into a shell');
    Object.assign(pane, { shell: false, onLook: null });
    roster[0].swarm = { active: false, pausedBecause: 'paused for the night' };
    const v = await chat.deliverAsync('al', '/compact', roster);   // a bare command passes the pause, the kept line does not
    assert.deepEqual([v.inputHeld, pane.enters, pane.text], [true, 0, MSG], JSON.stringify(v));
  }));

  test(`#10797 ${runner}: a kept line the person shortened is not sent`, () => on(runner, { deaf: 99 }, async ({ pane, roster }) => {
    const long = '[from bob] ' + Array.from({ length: 70 }, (_, i) => 'word' + i).join(' ');   // under 10 rows, so all of it shows
    await chat.deliverAsync('al', long, roster);
    assert.equal(pane.text, long, 'CONTROL: all of it stands there');
    Object.assign(pane, { deaf: 0, enters: 0, text: long.slice(60) });
    const v = await chat.deliverAsync('al', NEXT, roster);
    assert.ok(!pane.sent.includes(long.slice(60)), JSON.stringify([v.state, pane.sent]));
  }));

  test(`#10797 ${runner}: a person's own words in the prompt are never sent for a kept line`, () => on(runner, { askAfterPaste: true }, async ({ pane, retry, roster }) => {
    await chat.deliverAsync('al', MSG, roster);
    pane.asking = false;
    for (const text of ['my own half written note', MSG + ' and something I added']) { pane.text = text; await retry(); assert.deepEqual([pane.enters, pane.text], [0, text]); }
  }));

  test(`#10797 ${runner}: a line taken together with other text in the prompt is not called unsent`, () => on(runner, { slow: 1 }, async ({ pane, roster }) => {
    pane.text = 'my own half written note ';
    for (const how of ['deliverAsync', 'deliver']) {
      const v = await chat[how]('al', MSG, roster);
      assert.deepEqual([v.state, v.confirm, pane.enters, pane.sent.pop().endsWith(MSG)], [chat.DELIVERY.PLACED, 'sent', 1, true], how + ' ' + JSON.stringify(v));
      Object.assign(pane, { text: 'another note ', enters: 0 });
    }
    // CONTROL: when both really stay there, it is said, and Enter is not pressed again on a person's words.
    Object.assign(pane, { slow: 0, deaf: 99 });
    const w = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([w.state, w.confirm, pane.enters], [chat.DELIVERY.UNCONFIRMED, 'other', 1], JSON.stringify(w));
  }));

  test(`#10797 ${runner}: a question open when the second Enter is due gets no Enter`, () => on(runner, { deaf: 99 }, async ({ pane, roster }) => {
    // The prompt still shows under the question, so only the question itself can stop the Enter.
    pane.onLook = (colours) => { if (!colours && pane.enters) pane.asking = true; else if (colours) pane.asking = false; };
    const w = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([w.state, pane.enters, pane.answered], [chat.DELIVERY.UNCONFIRMED, 1, undefined], JSON.stringify(w));
  }));

  test(`#10797 ${runner}: after a restart the minute sweep sets the later tries of a kept line again, once`, () => on(runner, { askAfterPaste: true }, async ({ pane, roster, retries, retry }) => {
    await chat.deliverAsync('al', MSG, roster);
    pane.asking = false; retries.length = 0;
    chat.restartUnsentForTests();
    const sweep = require('./stuckinput').makeTick({ allowed: () => true, roster: () => roster, again: chat.keptAgain, recover: async () => null, stuckMs: 1, log: () => {} });
    await sweep();
    const set = retries.length;
    assert.ok(set > 0, 'no later try was set');
    await sweep();
    assert.equal(retries.length, set, 'a second set of tries for the same line');
    await retry();
    assert.deepEqual([pane.sent, pane.text], [[MSG], '']);
  }));

  test(`#10797 ${runner}: a question that opens in the middle of a long text gets no more of it, and no Enter`, () => on(runner, { askAfter: 2 }, async ({ pane, roster }) => {
    const long = '[from bob] ' + 'some more words of a long text '.repeat(40);
    for (const how of ['deliverAsync', 'deliver']) {
      Object.assign(pane, { text: '', pastes: 0, asking: false, into: false });
      const v = await chat[how]('al', long, roster);
      assert.deepEqual([v.state, v.confirm, v.unsubmitted, pane.pastes, pane.into, pane.enters], [chat.DELIVERY.UNCONFIRMED, 'question', true, 2, false, 0], how + ' ' + JSON.stringify(v));
      assert.equal(v.untold, true, 'a kept room post would count as told');
      assert.match(v.because, /the rest was not typed and it was not sent/);
    }
    Object.assign(pane, { text: '', pastes: 0, asking: false, askAfter: 0 });   // CONTROL: with no question all of it goes
    const ok = await chat.deliverAsync('al', long, roster);
    assert.deepEqual([ok.state, pane.enters, pane.pastes > 4, pane.sent], [chat.DELIVERY.PLACED, 1, true, [long.trim()]], JSON.stringify(ok));
  }));
}

for (const runner of ['codex', 'gemini']) {
  test(`#10797 ${runner}: a long kept line of which the prompt shows only the end goes by itself too`, () => on(runner, {}, async ({ pane, roster, retry }) => {
    const long = '[from bob] ' + Array.from({ length: 300 }, (_, i) => 'word' + i).join(' ');
    await chat.deliverAsync('al', long, roster);
    Object.assign(pane, { askAfter: pane.pastes, pastes: 0, sent: [] });   // a question, after its last piece
    const v = await chat.deliverAsync('al', long, roster);
    assert.deepEqual([v.confirm, pane.text], ['question', long], JSON.stringify(v));
    Object.assign(pane, { asking: false, enters: 0, text: long + ' and something I added' });
    await retry();
    assert.equal(pane.enters, 0, 'sent a person\'s words');
    pane.text = long;
    await retry();
    assert.deepEqual([pane.sent, pane.text], [[long], '']);
  }));
}

test('#10797 grok: an answer in words leaves the line kept behind its question alone, and that line goes by itself later', () => on('grok', { askAfterPaste: true }, async ({ pane, roster, retry }) => {
  await chat.deliverAsync('al', MSG, roster);
  assert.equal(pane.text, MSG, 'CONTROL: it stands behind the question');
  pane.answering = (args) => {
    if (!pane.asking) return false;
    if (args[0] === 'send-keys' && args.includes('-l')) pane.drawn = read('grok-screens', 'question-field-open-1.0.41.txt');
    else if (args[0] === 'paste-buffer') pane.drawn = read('grok-screens', 'question-answer-typed-1.0.41.txt');
    else if (args[0] === 'send-keys') { pane.drawn = null; pane.asking = false; pane.given = true; } else return false;
    return true;
  };
  const v = await chat.deliverAsync('al', 'the second one', roster, '[from Josh]', undefined, { mayAnswer: true });
  assert.deepEqual([v.state, pane.given, pane.text], [chat.DELIVERY.PLACED, true, MSG], JSON.stringify(v));
  await retry();
  assert.deepEqual([pane.sent, pane.text], [[MSG], '']);
}));

test('#10797 grok: an answer by its number is not followed, whatever stands there next', () => on('grok', { asking: true }, async ({ pane, roster }) => {
  const v = await chat.deliverAsync('al', '1', roster, '[from Josh]', undefined, { mayAnswer: true });
  assert.deepEqual([v.state, v.confirm, pane.pastes, pane.enters], [chat.DELIVERY.PLACED, undefined, 1, 0], JSON.stringify(v));   // another question stands there
}));

test('#10797 codex: a line read as sent to an agent that never took a turn is not remembered', () => on('codex', {}, async ({ pane, roster, retries }) => {
  const selfreport = require('./selfreport');
  const real = selfreport.turnTakenOf;
  selfreport.turnTakenOf = () => false;
  try {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual([v.confirm, pane.sent, retries.length], ['sent', [MSG], 0], JSON.stringify(v));
  } finally { selfreport.turnTakenOf = real; }
}));

test('#10797: the board hands its minute sweep the way to set those tries again', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = server.indexOf("require('./engine/stuckinput').makeTick({");
  assert.match(server.slice(at, server.indexOf('\n      });', at)), /\n\s+again: \(card\) => chat\.keptAgain\(card\),/);
});
