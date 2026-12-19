'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#4275: a Claude sign-in start that answers with a phase that has ALREADY ENDED
 * (stuck, interrupted, idle) must not leave the 1s /api/connect poll running.
 *
 *   node --test web.flowpoll-4275.test.js
 *
 * The defect: acctAddStart painted the answer (the ended branch stops the timer), then
 * always started the watch. Every later poll read the same phase and reason and returned
 * at acctFlowPaint's dedup check before it reached acctFlowStop, so the page polled once
 * a second until some later flow ended differently.
 *
 * These RUN the page's own acctAddStart, acctFlowPaint, acctFlowWatch and acctFlowStop
 * against a stub DOM, a fake fetch and a fake interval, and count the polls.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { scriptOf, lift } = require('./test-support/page');

const SCRIPT = scriptOf(fs.readFileSync(require('node:path').join(__dirname, 'web', 'index.html'), 'utf8'));

function el(id) {
  return {
    id, textContent: '', innerHTML: '', hidden: false, disabled: false, value: 'claude', attrs: {},
    classList: { add() {}, remove() {} },
    focus() {}, setAttribute(k, v) { this.attrs[k] = v; },
    contains() { return false; }, getClientRects() { return [1]; },
    parentElement: null,
  };
}

/**
 * The page's flow functions sharing one scope, as they do in the page, with the
 * interval and fetch faked. `connect` is what GET /api/connect answers; `start` is
 * what POST /api/connect/start answers.
 */
function harness({ start, connect, cloud = false, words = false, gate = {} }) {
  const els = new Map();
  const document = {
    activeElement: null,
    getElementById(id) { if (!els.has(id)) els.set(id, el(id)); return els.get(id); },
  };
  const timers = new Map();
  let nextId = 1;
  const polls = { n: 0 };
  const fetch = async (url) => {
    if (url === '/api/connect/start') return { ok: true, json: async () => start };
    if (url === '/api/connect') {
      polls.n += 1;
      const snap = { ...connect };   // what the engine said when the poll was asked
      if (gate.hold) await gate.hold;   // kosmos#11265: a test can hold an answer in flight
      return { ok: true, json: async () => snap };
    }
    throw new Error('unexpected fetch ' + url);
  };
  const setInterval = (fn) => { const id = nextId++; timers.set(id, fn); return id; };
  const clearInterval = (id) => { timers.delete(id); };
  const src = [
    'let ACCT_FLOW_TIMER = null; let ACCT_FLOW_LAST = null; let ACCT_FLOW_SEQ = 0; let ACCT_FLOW_START = 0; const ACCT_REAUTH_DIR = null;',
    // #3939 slice 3c-2: acctFlowPaint's flow-ended point also clears the Meta Muse "under way" line.
    "const MUSE_BUSY = 'busy'; const acctAddPickSay = () => {};",
    lift(SCRIPT, 'frConnActive'), lift(SCRIPT, 'acctFlowStop'), lift(SCRIPT, 'acctFocusAfterFlow'),
    // kosmos#4903 S5: the page's cloud-machine reader, stubbed; absent unless asked (the page then keeps the Mac words).
    cloud ? 'function onCloudMachine() { return true; }\n' : '',
    // kosmos#8728: `words` lifts the sign-in wording on a Mac too (no onCloudMachine: the helper reads it as false).
    cloud || words ? SCRIPT.match(/const CLOUD_SIGNIN_SAY = \{[^}]*\};/)[0] + '\n' + lift(SCRIPT, 'signinSay') + '\n' + lift(SCRIPT, 'frCloudSigninDetail') : '',
    // kosmos#8728: acctClaudePaintUrl and signinSay ask this whether no browser opens here (cloud, or a remote start).
    lift(SCRIPT, 'signinOpensNoBrowserHere'),
    lift(SCRIPT, 'acctClaudePaintUrl'),
    lift(SCRIPT, 'acctFlowPaint'), lift(SCRIPT, 'acctFlowWatch'), lift(SCRIPT, 'acctAddStart'),
    // kosmos#11265: what the Stop handler leaves behind (its two writes are pinned by source below).
    'return { acctAddStart, acctFlowWatch, acctFlowPaint, bumpSeq: () => { ACCT_FLOW_SEQ += 1; }, forgetLast: () => { ACCT_FLOW_LAST = null; } };',
  ].join('\n');
  const page = new Function(
    'document', 'fetch', 'setInterval', 'clearInterval', 'ACCT_FLOW_SAY', 'acctPick', 'acctClaudeShowSub',
    'paintAccounts', 'acctShowSuccess', 'pjSentence', 'frClaudeConfirmSentence', src,
  )(document, fetch, setInterval, clearInterval, {}, () => {}, () => {}, () => {}, () => {}, (s) => s, () => '');
  /** Fire every live interval once, as a second passing would, and let its fetch settle. */
  async function tick() {
    for (const fn of [...timers.values()]) await fn();
  }
  return { page, timers, polls, tick, document };
}

for (const phase of ['stuck', 'interrupted', 'idle']) {
  test(`#4275: a start answering "${phase}" leaves no poll running`, async () => {
    const answer = { phase, because: phase === 'stuck' ? 'It stopped answering.' : undefined };
    const h = harness({ start: answer, connect: answer });
    await h.page.acctAddStart(true);
    // Zero, not "at most one": the dedup guard below would stop a stray watch after one
    // poll, so only zero pins the start's own guard (an ended flow has nothing to watch).
    assert.equal(h.timers.size, 0, 'an ended start began the poll');
    for (let i = 0; i < 5; i++) await h.tick();
    assert.equal(h.polls.n, 0, `polled ${h.polls.n} times after an ended start`);
  });
}

test('#4275 control: a start answering an ACTIVE phase keeps polling until the flow ends', async () => {
  const connect = { phase: 'signin-browser-open' };
  const h = harness({ start: { phase: 'signin-launching' }, connect });
  await h.page.acctAddStart(true);
  for (let i = 0; i < 3; i++) await h.tick();
  assert.equal(h.timers.size, 1, 'an active sign-in lost its poll, so it can never show its outcome');
  assert.equal(h.polls.n, 3, 'the active flow was not polled once per tick');
  connect.phase = 'connected';
  await h.tick();
  assert.equal(h.timers.size, 0, 'the poll kept running after the flow connected');
});

test('#4275: a watch started over an already-painted ENDED phase stops on its first poll', async () => {
  // Any watch, not only the start's (the code and cancel handlers start one too): the dedup
  // check must not hide an ending.
  const ended = { phase: 'interrupted' };
  const h = harness({ start: ended, connect: ended });
  h.page.acctFlowPaint(ended);
  h.page.acctFlowWatch();
  assert.equal(h.timers.size, 1);
  await h.tick();
  await h.tick();
  assert.equal(h.timers.size, 0, 'a repeated ended phase did not stop the poll');
  assert.equal(h.polls.n, 1);
});

test('#4275: the code and cancel handlers reset the dedup key AND make sure a poll runs to read it', () => {
  // Resetting ACCT_FLOW_LAST only helps if something polls; they must not rely on the start having left one running.
  for (const id of ['acct-code-go', 'acct-cancel']) {
    const at = SCRIPT.indexOf(`getElementById('${id}').addEventListener`);
    assert.ok(at > -1, `the ${id} handler moved; restate this pin`);
    const end = SCRIPT.indexOf('\n});', at);
    // Code only: a call named in a comment must not satisfy this.
    const handler = SCRIPT.slice(at, end).split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    assert.match(handler, /ACCT_FLOW_LAST = null;[\s\S]*^\s*acctFlowWatch\(\);/m, `the ${id} handler resets the key without making sure a poll runs`);
  }
});

test('kosmos#4903 S5: Settings\' Claude sign-in on a cloud machine shows the sign-in page\'s link, and says to open it', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true';
  const h = harness({ start: {}, connect: {}, cloud: true });
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: URL });
  const row = h.document.getElementById('acct-claude-open-row');
  assert.equal(row.hidden, false, 'a cloud machine got no link: nothing opens a browser there');
  assert.equal(h.document.getElementById('acct-claude-open').href, URL);
  assert.match(h.document.getElementById('acct-flow-say').textContent, /Open the Claude sign-in page below/);
  // Not before Claude has printed a link, and never a link that is not https.
  const early = harness({ start: {}, connect: {}, cloud: true });
  early.page.acctFlowPaint({ phase: 'signin-browser-open', url: null });
  assert.equal(early.document.getElementById('acct-claude-open-row').hidden, true, 'a link row with no link');
  // S5 design review: with no link yet it says one is coming, never "below".
  assert.match(early.document.getElementById('acct-flow-say').textContent, /Its link appears here in a moment/);
  assert.doesNotMatch(early.document.getElementById('acct-flow-say').textContent, /below/);
  const odd = harness({ start: {}, connect: {}, cloud: true });
  odd.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: 'javascript:alert(1)' });
  assert.equal(odd.document.getElementById('acct-claude-open-row').hidden, true, 'a non-https link was offered');
  assert.equal(h.document.getElementById('acct-claude-open').className, 'btn uprime', 'the way in is the primary button');
  assert.equal(h.document.getElementById('acct-claude-open-hint').hidden, true, 'nothing was to open here, so nothing failed to');
});

test('kosmos#8728: on a Mac, a Settings sign-in started from a remote session shows the link and says to open it; a local one does not', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true';
  const remote = harness({ start: {}, connect: {}, words: true });
  remote.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: URL, noOpener: true });
  assert.equal(remote.document.getElementById('acct-claude-open-row').hidden, false, 'no browser opened anywhere, so the link is the only way');
  assert.equal(remote.document.getElementById('acct-claude-open').href, URL);
  assert.match(remote.document.getElementById('acct-flow-say').textContent, /Open the Claude sign-in page below/);
  assert.doesNotMatch(remote.document.getElementById('acct-flow-say').textContent, /just opened|has opened/);
  // The same Mac, a sign-in started at the computer: the quiet fallback (kosmos#9469), and the open-it words are absent.
  const local = harness({ start: {}, connect: {}, words: true });
  local.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: URL, noOpener: false });
  assert.equal(local.document.getElementById('acct-claude-open').className, 'btn', 'a local sign-in got the remote link');
  assert.doesNotMatch(local.document.getElementById('acct-flow-say').textContent, /Open the Claude sign-in page below/);
});

test('kosmos#9469: a sign-in at the computer shows its link too, under "Browser did not open?", until Claude is finishing', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true';
  const get = (h, id) => h.document.getElementById(id);
  const h = harness({ start: {}, connect: {}, words: true });
  h.page.acctFlowPaint({ phase: 'signin-browser-open', url: null });
  assert.equal(get(h, 'acct-claude-open-row').hidden, true, 'a link row with no link');
  assert.equal(get(h, 'acct-claude-open-hint').hidden, true);
  for (const phase of ['signin-browser-open', 'signin-awaiting-code']) {
    h.page.acctFlowPaint({ phase, url: URL });
    assert.equal(get(h, 'acct-claude-open-row').hidden, false, phase + ': the browser did not open and there is nothing to press');
    assert.equal(get(h, 'acct-claude-open-hint').hidden, false, phase);
    assert.equal(get(h, 'acct-claude-open').href, URL);
    assert.equal(get(h, 'acct-claude-open').className, 'btn', phase + ': a fallback is not the primary button');
  }
  const odd = harness({ start: {}, connect: {}, words: true });
  odd.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: 'javascript:alert(1)' });
  assert.equal(get(odd, 'acct-claude-open-row').hidden, true, 'a non-https link was offered');
  get(h, 'acct-claude-copy-say').hidden = false;
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: URL + '&again=1' });
  assert.equal(get(h, 'acct-claude-copy-say').hidden, true, '"Copied" stayed beside a different link');
  for (const phase of ['signin-completing', 'connected', 'stuck', 'idle']) {
    h.page.acctFlowPaint({ phase, url: URL });
    assert.equal(get(h, 'acct-claude-open-row').hidden, true, phase + ' kept the link');
    assert.equal(get(h, 'acct-claude-open-hint').hidden, true, phase + ' kept the hint');
  }
});

test('kosmos#9469: Copy the link copies the link on screen and says so; a refusal says what to do', async () => {
  const run = async (answer, href) => {
    const els = new Map(['acct-claude-copy', 'acct-claude-copy-say', 'acct-claude-open', 'acct-claude-open-row'].map((id) => [id, el(id)]));
    els.get('acct-claude-open').href = href;
    els.get('acct-claude-copy-say').hidden = true;
    const asked = [];
    const go = new Function('document', 'copyTextOrdered', lift(SCRIPT, 'acctClaudeCopyLink') + '\nreturn acctClaudeCopyLink;')(
      { getElementById: (id) => els.get(id) }, async (text, b, late) => { asked.push(text); if (typeof answer === 'function') return answer(els, late); return answer; });
    await go();
    return { asked, say: els.get('acct-claude-copy-say') };
  };
  const ok = await run('exec', 'https://claude.com/x');
  assert.deepEqual(ok.asked, ['https://claude.com/x']);
  assert.match(ok.say.textContent, /^Copied\./);
  assert.equal(ok.say.hidden, false);
  assert.match((await run(false, 'https://claude.com/x')).say.textContent, /could not copy it/);
  assert.deepEqual((await run('exec', '#')).asked, [], 'nothing to copy before there is a link');
  const gone = await run((els) => { els.get('acct-claude-open-row').hidden = true; return 'clip'; }, 'https://claude.com/x');
  assert.equal(gone.say.hidden, true, 'a late answer wrote into a panel that had gone');
  const late = await run((els, onLate) => { setImmediate(onLate); return false; }, 'https://claude.com/x');
  await new Promise((r) => setImmediate(r));
  assert.match(late.say.textContent, /^Copied\./, 'a copy that landed late kept the refusal');
});

test('kosmos#4903 S5 review 1: a link that arrives on the SAME phase still lands in Settings, and a changed one replaces it', () => {
  const h = harness({ start: {}, connect: {}, cloud: true });
  const row = () => h.document.getElementById('acct-claude-open-row');
  const href = () => h.document.getElementById('acct-claude-open').href;
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: null });
  assert.equal(row().hidden, true, 'PRE-CONTROL: no link yet');
  h.document.getElementById('acct-code').value = 'typed-so-far';
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: 'https://claude.com/oauth?state=one' });
  assert.equal(row().hidden, false, 'the late link never appeared (the repeat check dropped it)');
  assert.equal(href(), 'https://claude.com/oauth?state=one');
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: 'https://claude.com/oauth?state=two' });
  assert.equal(href(), 'https://claude.com/oauth?state=two', 'a changed link kept the stale one');
  assert.equal(h.document.getElementById('acct-code').value, 'typed-so-far', 'the code field was rebuilt under the person');
  // S5 design review: the sentence above the link follows it, inside the phase.
  assert.match(h.document.getElementById('acct-flow-say').textContent, /sign-in page below/, 'the late link left the sentence saying it is coming');
  // Review 2 (W2): a reason on screen is never replaced by the generic sentence when the link changes.
  const reason = 'That code did not work. If Claude gave you a code, paste it here to try again.';   // the shape of the page's own reasons
  h.document.getElementById('acct-flow-say').textContent = reason;
  h.page.acctFlowPaint({ phase: 'signin-awaiting-code', url: null });
  assert.equal(h.document.getElementById('acct-flow-say').textContent, reason, 'the link going away replaced the reason a code failed');
  h.page.acctFlowPaint({ phase: 'signin-completing', url: 'https://claude.com/oauth?state=two' });
  assert.equal(row().hidden, true, 'review 2: the link stayed while Claude was finishing (a second press starts a second sign-in)');
  h.page.acctFlowPaint({ phase: 'connected', url: 'https://claude.com/oauth?state=two' });
  assert.equal(row().hidden, true, 'the link stayed after the sign-in ended');
});

/* kosmos#11265: a poll answer asked for before a Stop and read after it. A live-step answer is dropped (read as current,
   it cleared the could-not-confirm line); a connected one still lands. (kosmos#11529 widens the drop after a Stop to
   every answer but connected; its arms are at the end of this file.) */
const UNSURE = 'Kosmos could not confirm the sign-in stopped. What shows here next is where it really is.';
async function heldPoll({ bump }) {
  const gate = {};
  const connect = { phase: 'signin-awaiting-code' };
  const h = harness({ start: { phase: 'signin-awaiting-code' }, connect, gate });
  await h.page.acctAddStart(true);
  assert.equal(h.timers.size, 1, 'the live sign-in is polled');
  let release;
  gate.hold = new Promise((ok) => { release = ok; });
  const inFlight = h.tick();          // asked now, answered later
  await new Promise((ok) => setImmediate(ok));
  gate.hold = null;
  if (bump) h.page.bumpSeq();
  h.page.forgetLast();                // the Stop handler resets the key in both cases
  h.document.getElementById('acct-add-note').textContent = UNSURE;
  release();
  await inFlight;
  return h;
}

test('kosmos#11265: a live-step answer asked for before a Stop does not clear the could-not-confirm line', async () => {
  const h = await heldPoll({ bump: true });
  assert.equal(h.document.getElementById('acct-add-note').textContent, UNSURE);
});

test('kosmos#11265 CONTROL: without the Stop, the same held answer is read as current and clears the line', async () => {
  const h = await heldPoll({ bump: false });
  assert.equal(h.document.getElementById('acct-add-note').textContent, '');
});

test('kosmos#11265: a connected answer asked for before a Stop still lands', async () => {
  const gate = {};
  const connect = { phase: 'signin-awaiting-code' };
  const h = harness({ start: { phase: 'signin-awaiting-code' }, connect, gate });
  await h.page.acctAddStart(true);
  connect.phase = 'connected';        // asked after the sign-in finished, answered after the Stop
  let release;
  gate.hold = new Promise((ok) => { release = ok; });
  const inFlight = h.tick();
  await new Promise((ok) => setImmediate(ok));
  gate.hold = null;
  h.page.bumpSeq();
  h.page.forgetLast();
  release();
  await inFlight;
  assert.match(h.document.getElementById('acct-add-note').innerHTML, /Connected/);
});

test('kosmos#11265: a live-step answer asked for while the Stop was out is dropped when the sequence moves in flight', async () => {
  const gate = {};
  const connect = { phase: 'signin-awaiting-code' };
  const h = harness({ start: { phase: 'signin-awaiting-code' }, connect, gate });
  await h.page.acctAddStart(true);
  h.page.bumpSeq();                   // the first bump: the Stop is sent
  let release;
  gate.hold = new Promise((ok) => { release = ok; });
  const inFlight = h.tick();          // asked while the Stop is out
  await new Promise((ok) => setImmediate(ok));
  gate.hold = null;
  h.page.bumpSeq();                   // the second bump: the Stop's answer is in
  h.page.forgetLast();
  h.document.getElementById('acct-add-note').textContent = UNSURE;
  release();
  await inFlight;
  assert.equal(h.document.getElementById('acct-add-note').textContent, UNSURE);
});

test('kosmos#11265: the Stop handler bumps ACCT_FLOW_SEQ before sending and again after the answer', () => {
  const at = SCRIPT.indexOf("getElementById('acct-cancel').addEventListener");
  assert.ok(at > 0, 'the Stop handler was not found');
  const body = SCRIPT.slice(at, SCRIPT.indexOf('\n});', at));
  const send = body.indexOf("fetch('/api/connect/cancel'");
  const bumps = [...body.matchAll(/ACCT_FLOW_SEQ \+= 1/g)].map((m) => m.index);
  assert.equal(bumps.length, 2, 'expected two bumps, found ' + bumps.length);
  assert.ok(bumps[0] < send && bumps[1] > send, 'one bump before the request and one after it');
});

/* kosmos#11529: an answer asked for during an earlier sign-in, read after the person started a new one or after a Stop
   another Kosmos window refused, must not end the sign-in that is live now. After a new start nothing late lands, not
   even connected (the new sign-in cannot have connected before it began); after a Stop a late connected still lands. */

/** The first sign-in ends while one of its polls is out (the reachable case: Start is disabled while a sign-in runs),
 *  then a new one starts; the held answer is read last. Returns the harness after one more tick. */
async function lateAfterNewStart(heldPhase) {
  const gate = {};
  const connect = { phase: 'signin-awaiting-code' };
  const h = harness({ start: { phase: 'signin-awaiting-code' }, connect, gate });
  await h.page.acctAddStart(true);
  connect.phase = heldPhase;          // what the engine said when the held poll was asked
  let release;
  gate.hold = new Promise((ok) => { release = ok; });
  const inFlight = h.tick();
  await new Promise((ok) => setImmediate(ok));
  gate.hold = null;
  h.page.acctFlowPaint({ phase: 'idle' });   // the first sign-in ends: its panel goes and its poll stops
  assert.equal(h.timers.size, 0, 'setup: the first sign-in ended');
  connect.phase = 'signin-awaiting-code';
  await h.page.acctAddStart(true);    // the new sign-in, with its own poll
  assert.equal(h.timers.size, 1, 'setup: the new sign-in is polled');
  release();
  await inFlight;
  h.connect = connect;   // the arms set what the next poll reads
  return h;
}

test('kosmos#11529: an idle answer from the earlier sign-in does not end the new one', async () => {
  const h = await lateAfterNewStart('idle');
  assert.equal(h.document.getElementById('acct-flow').hidden, false, 'the new sign-in lost its panel');
  assert.equal(h.timers.size, 1, 'the new sign-in lost its poll');
  h.connect.phase = 'idle';           // the next answer, asked now, is read as current: it ends the flow
  await h.tick();
  assert.equal(h.document.getElementById('acct-flow').hidden, true, 'a fresh answer after the start was dropped too');
  assert.equal(h.timers.size, 0);
});

test('kosmos#11529: a connected answer from the earlier sign-in does not claim the new one connected', async () => {
  const h = await lateAfterNewStart('connected');
  assert.doesNotMatch(h.document.getElementById('acct-add-note').innerHTML, /Connected/, 'a false Connected');
  assert.equal(h.document.getElementById('acct-flow').hidden, false, 'the new sign-in lost its panel');
  assert.equal(h.timers.size, 1, 'the new sign-in lost its poll');
});

/** A live sign-in, one poll held, a Stop another Kosmos window refused (the handler's two bumps and its key reset),
 *  then the held answer is read. */
async function lateAfterRefusedStop(heldPhase, { stop = true } = {}) {
  const gate = {};
  const connect = { phase: 'signin-awaiting-code' };
  const h = harness({ start: { phase: 'signin-awaiting-code' }, connect, gate });
  await h.page.acctAddStart(true);
  connect.phase = heldPhase;
  let release;
  gate.hold = new Promise((ok) => { release = ok; });
  const inFlight = h.tick();
  await new Promise((ok) => setImmediate(ok));
  gate.hold = null;
  connect.phase = 'signin-awaiting-code';   // still live: the Stop was refused
  if (stop) { h.page.bumpSeq(); h.page.bumpSeq(); }
  h.page.forgetLast();
  release();
  await inFlight;
  h.connect = connect;   // the arms set what the next poll reads
  return h;
}

test('kosmos#11529: an idle answer asked for before a refused Stop does not end the live sign-in', async () => {
  const h = await lateAfterRefusedStop('idle');
  assert.equal(h.document.getElementById('acct-flow').hidden, false, 'the live sign-in lost its panel');
  assert.equal(h.timers.size, 1, 'the live sign-in lost its poll');
  h.connect.phase = 'idle';           // the next answer, asked after the Stop, is read as current: it ends the flow
  await h.tick();
  assert.equal(h.document.getElementById('acct-flow').hidden, true, 'a fresh answer after the Stop was dropped too');
  assert.equal(h.timers.size, 0);
});

test('kosmos#11529 CONTROL: with no Stop, the same held idle answer ends the flow', async () => {
  const h = await lateAfterRefusedStop('idle', { stop: false });
  assert.equal(h.document.getElementById('acct-flow').hidden, true);
  assert.equal(h.timers.size, 0);
});

test('kosmos#11529: a start bumps ACCT_FLOW_START (not the Stop counter) before its request and again after the answer', () => {
  // Comments stripped, so a comment naming the bump cannot satisfy the pin.
  const body = lift(SCRIPT, 'acctAddStart').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const req = body.indexOf("fetch('/api/connect/start'");
  const first = body.indexOf('ACCT_FLOW_START += 1');
  const second = body.indexOf('ACCT_FLOW_START += 1', first + 1);
  assert.ok(first > 0 && first < req, 'acctAddStart must bump ACCT_FLOW_START before the start request');
  assert.ok(second > body.indexOf('needsInstallConfirm') && second < body.indexOf('acctFlowPaint(started)'),
    'and again after the answer, past its early returns and before the start is painted');
  assert.equal(body.includes('ACCT_FLOW_SEQ += 1'), false, 'a start must not bump the Stop counter');
});
