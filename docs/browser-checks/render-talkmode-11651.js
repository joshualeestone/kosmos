// Browser-check-surface: d-hf hfbtn d-hfbar hfbar has-hf
'use strict';
/**
 * kosmos#11651 (slice 1 of #11642 on the Mac, after the iPhone's #11644): Talk mode in a direct conversation.
 * Hands-free turns: talk, pause, a visible countdown, the words go through the composer's own Send, the agent's reply
 * is read aloud, then the microphone opens again. A permission is read and waits for a click.
 *
 * Harness: file:// with fetch answered here, the app's dictation bridge a recording stand-in (window.webkit
 * messageHandlers.kosmosVoice, as render-voice-4409.js), speechSynthesis a recording stand-in whose readings end only
 * when the check says so, and a clock the check moves (Date.now), with the page's own 250 ms tick called by hand. A
 * microphone and a voice cannot run in CI; what is under test is the page's half of the seam.
 *   H0 a browser (no app bridge) draws no Talk button
 *   H1 in the app the Talk button is drawn in the header row, not the message box, and starts off
 *   H2 pressing it opens the microphone through the dictation bridge and the bar says it is listening
 *   H3 a draft already in the box is never sent by itself, however long the quiet
 *   H4 words, then 1.5 s of quiet, show "Sending in 2"; talking again cancels the countdown (CONTROL for H5)
 *   H5 at the end of the countdown the recognizer is stopped first, then the words are posted once, through Send
 *   H6 the agent's reply is read aloud with the on-device voice while the microphone is closed, and only when
 *      the reading ends does the microphone open again
 *   H7 a permission is read, says it is answered by a click, and the microphone stays closed until it is answered
 *   H8 Cancel during a countdown puts the box back and sends nothing
 *   H9 End stops the microphone and the reading, and hides the bar
 *   H6b a reply arriving while the microphone is OPEN (nothing said) closes it before the reading (review 1)
 *   H15 two new replies at once: only the newest is read, the older one is not read after it (review 1)
 *   H14 a message's read-aloud button pressed during Talk closes the microphone first (review 1)
 *   H16 Escape in the box ends Talk (a stop would otherwise send what was said) (review 1)
 *   H12 words that come back empty at the stop leave only the old draft, which is not sent (review 1)
 *   H13 another tab of the same agent (the box hidden) ends Talk (review 1)
 *   H11 opening another agent while the last words are awaited sends nothing to it (review 1 BLOCKER)
 *   H17 the quiet microphone writes no spoken "Listening" alert and leaves focus where it was (review 1)
 *   H7b the permission's own row in the thread is not read again as a reply once it is answered (review 2)
 *   H18 typing during Talk pauses it: no countdown and no send; Talk then opens the mic again (review 2)
 *   H19 a "nothing heard" from Talk's quiet mic writes no spoken alert the next mic would type (review 2)
 *   H20 an earlier page loaded above the thread is not read aloud (review 2)
 *   H21 with a reply-to attached, the countdown stops for the person's own Send instead of sending (review 2)
 *   H22 a press (pointerdown) on the mic during Talk ends Talk and opens no mic of its own (review 2)
 *   H23 the composer's own Send during a countdown goes through Talk: posted once, and Talk waits (not "Listening"
 *       with the mic closed) (review 3)
 *   H24 no 'stopped' after the stop: the words still go after the 2.5 s wait (review 3)
 *   H25 a permission answered after an unsure send, or while typing, sends nothing by itself (review 3 BLOCKER)
 *   H26 a choice card with no request id is still asked aloud and answered by a click, with the mic closed (review 4)
 *   H27 a thread repaint during the countdown keeps its number ("Sending in 2", never "undefined") (review 4)
 *   H28 Enter in an empty box during Talk is left to the page: no "Not sent" (review 4)
 *   H29 another microphone opened during Talk ends Talk; Talk never takes it back, nothing is sent (review 5)
 *   H30 words typed while a card is read stay typed after it is answered: no countdown, no send (review 5)
 *   H31 a card that comes up during the stop is asked first; the words are not sent into it (review 5)
 *   H32 a search filter ends Talk (a card could be hidden from it) (review 5)
 *   H33 a read-aloud press on a message outside the conversation ends Talk first, so nothing plays into its mic (review 6)
 *   H34 a write to the box that dictation did not make (an emoji, a draft) is typing: no countdown, no send (review 6)
 *   H35 a send the board keeps in the thread as failed (the box empties) says Not sent, kept above, never "Sent. Waiting" (review 7)
 *   H35b Cancel after it goes back to listening and stays there, two ticks later (review 8)
 *   H36 Try again shows only while the box holds the words that did not go, and hides at once on an edit (review 6, 7)
 *   H10 no page errors
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-talkmode-11651.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const path = require('node:path');
const { chromium } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const T0 = Date.parse('2026-12-21T20:00:00Z');
const at = (i) => new Date(T0 + i * 60000).toISOString();
const agentRow = (i, text) => ({ from: 'april', at: at(i), text });

function harness() {
  return (bridge) => {
    window.setInterval = () => 0;   // the check calls hfTick itself, after moving the clock
    const realNow = Date.now.bind(Date);
    let off = 0;
    Date.now = () => realNow() + off;
    window.__adv = (ms) => { off += ms; };
    window.__spoken = [];
    window.__utts = [];
    const voices = [
      { name: 'Cloud Voice', lang: 'en-US', localService: false, default: true },
      { name: 'Samantha', lang: 'en-US', localService: true, default: false },
    ];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => voices,
      speak: (u) => { window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name }); window.__utts.push(u); },
      cancel: () => { window.__utts = []; window.__spoken.push({ cancel: true }); },
      addEventListener: () => {},
    } });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    window.__endReading = () => { const us = window.__utts.splice(0); us.forEach((u) => { if (u.onend) u.onend(); }); };
    window.__voice = [];
    /* As the app does (main.swift cancel()): a cancel is answered by 'stopped' with the id the session started with,
       a moment later. A stop's 'stopped' is sent by the check itself, after the last words (review 3). */
    let lastId = null;
    if (bridge) window.webkit = { messageHandlers: { kosmosVoice: { postMessage: (m) => {
      window.__voice.push(m);
      if (m.op === 'start') lastId = m.id;
      if (m.op === 'cancel') { const id = lastId; setTimeout(() => window.kosmosVoiceEvent && window.kosmosVoiceEvent({ kind: 'stopped', id }), 0); }
    } } } };
    window.__posts = [];
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url, init) => {
      if (init && init.method === 'POST' && String(url).includes('/thread')) {
        window.__posts.push(JSON.parse(init.body).text);
        if (window.__nextSend) { const r = window.__nextSend; window.__nextSend = null; return enc(r); }   // one send's own answer
        return enc({ recorded: true, delivery: { state: 'placed', paneState: 'idle' } });
      }
      return String(url).includes('/thread') ? enc(window.__fx) : enc({});
    };
  };
}
async function open(page) {
  await page.evaluate(() => {
    CURRENT = { sessionName: 'april', name: 'April' };
    LAST = [{ sessionName: 'april', name: 'April', state: 'idle', presence: 'on' }];
    document.getElementById('panel-detail').hidden = false;
    const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
    document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
  });
}
async function paint(page, msgs) {
  await page.evaluate((m) => { window.__fx = { messages: m, presence: 'on' }; }, msgs);
  await page.evaluate(() => paintTalk('april', 'April'));
  await page.waitForTimeout(150);
}
const state = (page) => page.evaluate(() => ({
  phase: HF.phase,
  line: document.getElementById('d-hfline').textContent,
  bar: !document.getElementById('d-hfbar').hidden,
  listening: VOICE.btn === document.getElementById('d-mic'),
  starts: window.__voice.filter((m) => m.op === 'start').length,
  stops: window.__voice.filter((m) => m.op === 'stop').length,
  posts: window.__posts.slice(),
  box: document.getElementById('d-say').value,
  said: window.__spoken.filter((x) => x.text).map((x) => x.text).join(' '),
  voices: [...new Set(window.__spoken.filter((x) => x.voice).map((x) => x.voice))],
}));
const hear = (page, text) => page.evaluate((t) => { window.kosmosVoiceEvent({ kind: 'listening' }); window.kosmosVoiceEvent({ kind: 'partial', text: t }); }, text);
const quiet = (page, ms) => page.evaluate((m) => { window.__adv(m); hfTick(); }, ms);

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const errs = [];
  try {
    {
      const p0 = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      p0.on('pageerror', (e) => errs.push(e.message));
      await p0.addInitScript(harness(), false);
      await p0.goto(PAGE);
      await open(p0);
      await paint(p0, [agentRow(1, 'Hello.')]);
      const h0 = await p0.evaluate(() => ({ cls: document.documentElement.classList.contains('has-hf'),
        shown: getComputedStyle(document.getElementById('d-hf')).display !== 'none' }));
      chk(!h0.cls && !h0.shown, 'H0 a browser with no app bridge draws no Talk button', JSON.stringify(h0));
      await p0.close();
    }
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(harness(), true);
    await page.goto(PAGE);
    await open(page);
    let thread = [agentRow(1, 'Earlier work, already on screen.')];
    await paint(page, thread);

    const h1 = await page.evaluate(() => {
      const b = document.getElementById('d-hf');
      return { shown: getComputedStyle(b).display !== 'none', inHead: !!b.closest('.d-talk-caprow'),
        inBox: !!b.closest('.composerbox, .dmbar'), pressed: b.getAttribute('aria-pressed'), bar: !document.getElementById('d-hfbar').hidden };
    });
    chk(h1.shown && h1.inHead && !h1.inBox && h1.pressed === 'false' && !h1.bar, 'H1 the Talk button is in the header row, not the message box, and starts off', JSON.stringify(h1));

    // H3 setup: a draft already in the box.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = 'an old draft'; b.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#d-hf');
    let s = await state(page);
    chk(s.phase === 'listening' && s.listening && s.starts === 1 && s.bar && /^Listening/.test(s.line) && s.said === '',
      'H2 pressing Talk opens the microphone through the bridge and the bar says it is listening; nothing on screen is read', JSON.stringify(s));
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'listening' }); window.kosmosVoiceEvent({ kind: 'partial', text: '' }); });
    const h17 = await page.evaluate(() => ({ alert: (document.getElementById('d-say-msg') || {}).textContent || '', focused: document.activeElement && document.activeElement.id }));
    await quiet(page, 9000);
    s = await state(page);
    chk(!/Listening/.test(h17.alert) && h17.focused !== 'd-say', 'H17 the quiet microphone writes no spoken alert and does not focus the box', JSON.stringify(h17));
    chk(s.phase === 'listening' && s.posts.length === 0, 'H3 a draft already in the box is not sent by itself, however long the quiet', JSON.stringify(s));
    // Clear the draft (as the person would) and start a fresh turn.
    await page.evaluate(() => { voiceCancel(); const b = document.getElementById('d-say'); b.value = ''; hfListen(true); });

    await hear(page, 'run the tests');
    await quiet(page, 1400);
    const before = await state(page);
    await quiet(page, 200);
    const counting = await state(page);
    await hear(page, 'run the tests on staging');
    const again = await state(page);
    chk(before.phase === 'listening' && counting.phase === 'counting' && counting.line === 'Sending in 2' && again.phase === 'listening' && again.posts.length === 0,
      'H4 1.5 s of quiet shows "Sending in 2", and talking again cancels it', JSON.stringify({ before: before.phase, counting: counting.line, again: again.phase }));

    await quiet(page, 1600);
    await quiet(page, 2100);
    const sending = await state(page);
    await page.evaluate(() => window.kosmosVoiceEvent({ kind: 'stopped' }));
    await page.waitForTimeout(150);
    s = await state(page);
    chk(sending.phase === 'sending' && sending.stops >= 1 && sending.posts.length === 0 && s.posts.length === 1 && s.posts[0] === 'run the tests on staging'
      && s.phase === 'waiting' && s.line === 'Sent. Waiting for April.',
      'H5 the recognizer is stopped first, then the words are posted once through Send', JSON.stringify({ sending: sending.phase, stops: sending.stops, posts: s.posts, line: s.line, said: s.said }));

    const startsBefore = (await state(page)).starts;
    thread = thread.concat([{ at: at(3), text: 'run the tests on staging', delivery: { state: 'placed', paneState: 'idle' } }, agentRow(4, 'All 40 tests passed.')]);
    await paint(page, thread);
    const reading = await state(page);
    await page.evaluate(() => window.__endReading());
    const after = await state(page);
    chk(reading.phase === 'reading' && !reading.listening && /All 40 tests passed\./.test(reading.said) && !/Earlier work/.test(reading.said)
      && reading.voices.length === 1 && reading.voices[0] === 'Samantha' && reading.starts === startsBefore
      && after.phase === 'listening' && after.listening && after.starts === startsBefore + 1,
      'H6 the reply is read with the on-device voice while the microphone is closed, then the microphone opens again',
      JSON.stringify({ reading: reading.phase, voices: reading.voices, readingStarts: reading.starts, after: after.phase, afterStarts: after.starts }));

    // H6b: the microphone is open (H6 reopened it) and nothing has been said; a reply arrives.
    thread = thread.concat([agentRow(5, 'One more thing: the build is green.')]);
    await paint(page, thread);
    const h6b = await state(page);
    await page.evaluate(() => window.__endReading());
    chk(h6b.phase === 'reading' && !h6b.listening && /the build is green/.test(h6b.said), 'H6b a reply arriving while the microphone is open closes it before the reading', JSON.stringify({ phase: h6b.phase, listening: h6b.listening }));
    // H15: two replies at once.
    await page.evaluate(() => { window.__spoken = []; });
    thread = thread.concat([agentRow(6, 'First of two.'), agentRow(7, 'Second of two.')]);
    await paint(page, thread);
    await page.evaluate(() => window.__endReading());
    await paint(page, thread);
    await page.evaluate(() => window.__endReading());
    const h15 = await state(page);
    chk(/Second of two\./.test(h15.said) && !/First of two\./.test(h15.said) && h15.phase === 'listening', 'H15 two new replies: only the newest is read, the older is not read after it', JSON.stringify({ said: h15.said, phase: h15.phase }));
    // H14: a read-aloud button pressed while Talk listens.
    const h14 = await page.evaluate(() => {
      const b = document.querySelector('#d-dmthread .msg:not(.you) .rxn-speak');
      if (!b) return { button: false };
      const before = VOICE.btn === document.getElementById('d-mic');
      b.click();
      return { button: true, before, listening: VOICE.btn === document.getElementById('d-mic'), phase: HF.phase, utts: window.__utts.length };
    });
    await page.evaluate(() => window.__endReading());
    const h14after = await state(page);
    chk(h14.button && h14.before && !h14.listening && h14.phase === 'reading' && h14.utts > 0 && h14after.listening, 'H14 a read-aloud button during Talk closes the microphone first, then it reopens', JSON.stringify({ h14, after: h14after.phase }));
    thread = thread.concat([agentRow(8, 'Run npm test?')]);
    await paint(page, thread);
    await page.evaluate(() => window.__endReading());
    await page.evaluate(() => { window.__spoken = []; });
    await page.evaluate(() => {
      DM_CHOICES = { session: 'april', options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], asked: 'Run npm test?', head: 'Run npm test?', request: 'a'.repeat(64), gen: 99 };
      hfFollow();
    });
    const asking = await state(page);
    await page.evaluate(() => window.__endReading());
    await quiet(page, 5000);
    const held = await state(page);
    await page.evaluate(() => { DM_CHOICES = null; hfFollow(); });
    const answered = await state(page);
    await paint(page, thread);
    const h7b = await state(page);
    const askedTimes = (h7b.said.match(/Run npm test\?/g) || []).length;
    chk(askedTimes === 1 && h7b.phase === 'listening', 'H7b the permission\'s own row is not read again once answered', JSON.stringify({ askedTimes, phase: h7b.phase, said: h7b.said }));
    chk(asking.phase === 'ask' && !asking.listening && /April is asking permission\. Run npm test\? Answer with a click on the screen\./.test(asking.said)
      && held.phase === 'ask' && !held.listening && held.starts === asking.starts && held.posts.length === 1
      && answered.phase === 'listening' && answered.listening,
      'H7 a permission is read, says to click, and the microphone stays closed until it is answered',
      JSON.stringify({ asking: asking.phase, held: held.phase, heldListening: held.listening, answered: answered.phase }));

    await hear(page, 'never mind');
    await quiet(page, 1600);
    const c = await state(page);
    await page.click('#d-hfcancel');
    const cancelled = await state(page);
    chk(c.phase === 'counting' && cancelled.phase === 'listening' && cancelled.box === '' && cancelled.posts.length === 1,
      'H8 Cancel during a countdown puts the box back and sends nothing', JSON.stringify({ c: c.phase, after: cancelled.phase, box: cancelled.box, posts: cancelled.posts.length }));

    // H18: typing during Talk.
    await page.focus('#d-say');
    await page.keyboard.type('typed by hand');
    const h18a = await state(page);
    await quiet(page, 6000);
    const h18 = await state(page);
    // Emptied as a person would (an input event), so the page's kept draft is emptied too and is not drawn back later.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#d-hftalk');
    const h18c = await state(page);
    chk(h18a.phase === 'typing' && h18.phase === 'typing' && h18.posts.length === 1 && h18c.phase === 'listening' && h18c.listening,
      'H18 typing pauses Talk with no countdown and no send; Talk opens the mic again', JSON.stringify({ a: h18a.phase, after: h18.phase, posts: h18.posts.length, again: h18c.phase }));
    // H19: nothing heard.
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'listening' }); window.kosmosVoiceEvent({ kind: 'error', reason: 'nothing-heard' }); });
    const h19 = await page.evaluate(() => (document.getElementById('d-say-msg') || {}).textContent || '');
    chk(!/Nothing was heard/.test(h19), 'H19 a nothing-heard from Talk\'s mic writes no spoken alert', JSON.stringify(h19));
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'stopped' }); });
    await page.waitForTimeout(50);
    // H20: an earlier page loaded above.
    await page.evaluate(() => { window.__spoken = []; });
    thread = [agentRow(-30, 'An old message from an earlier page.')].concat(thread);
    await paint(page, thread);
    const h20 = await state(page);
    chk(!/earlier page/.test(h20.said) && h20.phase === 'listening', 'H20 an earlier page loaded above is not read aloud', JSON.stringify({ said: h20.said, phase: h20.phase }));
    // H21: a reply-to is attached.
    const h21set = await page.evaluate(() => { try { DM_REPLY['april'] = { at: '2026-12-21T20:01:00.000Z', name: 'April', text: 'Earlier work' }; return !!DM_REPLY['april']; } catch (e) { return String(e); } });
    await page.evaluate(() => { if (VOICE.btn !== document.getElementById('d-mic')) hfListen(true); });
    await hear(page, 'yes do that');
    await quiet(page, 1600);
    await quiet(page, 2100);
    const h21 = await state(page);
    await page.click('#d-hfcancel');
    await page.evaluate(() => { try { delete DM_REPLY['april']; } catch { /* kept */ } });
    const h21c = await state(page);
    chk(h21set === true && h21.phase === 'confirm' && h21.posts.length === 1 && h21c.phase === 'listening' && h21c.box === '',
      'H21 with a reply-to attached, the countdown waits for the person\'s own Send', JSON.stringify({ set: h21set, phase: h21.phase, posts: h21.posts.length, after: h21c.phase, box: h21c.box }));
    // H22: pointerdown on the mic.
    const h22 = await page.evaluate(() => {
      const before = window.__voice.filter((m) => m.op === 'start').length;
      const m = document.getElementById('d-mic');
      m.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, isPrimary: true }));
      m.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, isPrimary: true }));
      m.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1 }));   // a pointer's click
      return { phase: HF.phase, listening: VOICE.btn === m, starts: window.__voice.filter((x) => x.op === 'start').length - before };
    });
    chk(h22.phase === 'off' && !h22.listening && h22.starts === 0, 'H22 a press on the mic during Talk ends Talk and opens no mic', JSON.stringify(h22));
    await page.click('#d-hf');

    // H23: the composer's own Send during a countdown.
    await page.evaluate(() => { if (VOICE.btn !== document.getElementById('d-mic')) hfListen(true); });
    await hear(page, 'send it now');
    await quiet(page, 1600);
    const h23c = await state(page);
    await page.click('#d-send');
    await page.evaluate(() => window.kosmosVoiceEvent({ kind: 'stopped' }));
    await page.waitForTimeout(200);
    await quiet(page, 1500);
    const h23 = await state(page);
    chk(h23c.phase === 'counting' && h23.posts.length === h23c.posts.length + 1 && h23.posts[h23.posts.length - 1] === 'send it now' && h23.phase === 'waiting',
      'H23 the composer\'s Send during a countdown goes through Talk, once, and Talk waits', JSON.stringify({ c: h23c.phase, posts: h23.posts.slice(-2), phase: h23.phase }));

    // H24: no 'stopped' arrives after the stop.
    await page.click('#d-hftalk');
    await hear(page, 'no stop event');
    await quiet(page, 1600);
    await quiet(page, 2100);
    const h24s = await state(page);
    await page.waitForTimeout(2800);
    const h24 = await state(page);
    chk(h24s.phase === 'sending' && h24.posts[h24.posts.length - 1] === 'no stop event' && h24.posts.length === h24s.posts.length + 1,
      'H24 with no stopped after the stop, the words go after the 2.5 s wait', JSON.stringify({ s: h24s.phase, last: h24.posts[h24.posts.length - 1] }));

    // H25: a permission after an unsure send, and while typing, then answered.
    for (const was of ['unsure', 'typing']) {
      const r = await page.evaluate(async (w) => {
        const box = document.getElementById('d-say');
        box.value = 'the words that may have gone';
        HF.lastSent = w === 'unsure' ? box.value : ''; HF.phase = w; HF.heardAt = 0; hfPaint();
        DM_CHOICES = { session: 'april', options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], asked: 'Go on?', head: 'Go on?', request: (w === 'unsure' ? 'b' : 'c').repeat(64), gen: 100 };
        hfFollow();
        const asked = HF.phase;
        window.__endReading();
        DM_CHOICES = null; hfFollow();
        return { asked, after: HF.phase, before: window.__posts.length };
      }, was);
      await quiet(page, 6000);
      const after = await state(page);
      chk(r.asked === 'ask' && r.after === was && after.posts.length === r.before && after.phase === was,
        'H25 a permission answered after ' + (was === 'unsure' ? 'an unsure send' : 'typing') + ' sends nothing by itself', JSON.stringify({ r, phase: after.phase, posts: after.posts.length }));
      await page.evaluate(() => { HF.lastSent = ''; document.getElementById('d-say').value = ''; });
    }

    // H26: a card with no request id.
    await page.evaluate(() => { if (VOICE.btn !== document.getElementById('d-mic')) hfListen(true); window.__spoken = []; });
    const h26 = await page.evaluate(() => {
      DM_CHOICES = { session: 'april', options: [{ n: 1, label: 'Staging' }, { n: 2, label: 'Production' }], asked: 'Which one?', head: 'Which one?', request: null, gen: 101 };
      hfFollow();
      const r = { phase: HF.phase, listening: VOICE.btn === document.getElementById('d-mic') };
      window.__endReading();
      r.held = HF.phase; r.heldListening = VOICE.btn === document.getElementById('d-mic');
      DM_CHOICES = null; hfFollow();
      r.after = HF.phase;
      return r;
    });
    const h26said = (await state(page)).said;
    chk(h26.phase === 'ask' && !h26.listening && h26.held === 'ask' && !h26.heldListening && h26.after === 'listening' && /April is asking\. Which one\? Answer with a click/.test(h26said),
      'H26 a choice card with no request id is asked aloud and answered by a click', JSON.stringify({ h26, said: h26said }));
    // H27: a repaint during the countdown.
    await hear(page, 'count me down');
    await quiet(page, 1600);
    await paint(page, thread);
    const h27 = await state(page);
    chk(h27.phase === 'counting' && h27.line === 'Sending in 2', 'H27 a repaint during the countdown keeps its number', JSON.stringify({ phase: h27.phase, line: h27.line }));
    await page.click('#d-hfcancel');
    // H28: Enter in an empty box.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; });
    await page.focus('#d-say');
    await page.keyboard.press('Enter');
    await quiet(page, 300);
    const h28 = await state(page);
    chk(h28.phase !== 'notsent' && h28.phase !== 'sending', 'H28 Enter in an empty box is left to the page, no Not sent', JSON.stringify({ phase: h28.phase }));

    // H30: typing during a card.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; if (VOICE.btn !== document.getElementById('d-mic')) hfListen(true); });
    const h30b = (await state(page)).posts.length;
    await page.evaluate(() => {
      DM_CHOICES = { session: 'april', options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], asked: 'Proceed?', head: 'Proceed?', request: 'd'.repeat(64), gen: 102 };
      hfFollow();
    });
    await page.focus('#d-say');
    await page.keyboard.type('use the other folder');
    await page.evaluate(() => { window.__endReading(); DM_CHOICES = null; hfFollow(); });
    await quiet(page, 6000);
    const h30 = await state(page);
    chk(h30.phase === 'typing' && h30.posts.length === h30b && !h30.listening, 'H30 words typed during a card stay typed after it is answered', JSON.stringify({ phase: h30.phase, posts: h30.posts.length - h30b }));
    await page.evaluate(() => { document.getElementById('d-say').value = ''; });
    await page.click('#d-hftalk');

    // H31: a card comes up during the stop.
    await hear(page, 'deploy to staging');
    await quiet(page, 1600);
    await quiet(page, 2100);
    const h31s = await state(page);
    await page.evaluate(() => {
      DM_CHOICES = { session: 'april', options: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], asked: 'Allow deploy?', head: 'Allow deploy?', request: 'e'.repeat(64), gen: 103 };
      window.kosmosVoiceEvent({ kind: 'stopped' });
    });
    await page.waitForTimeout(150);
    const h31 = await state(page);
    chk(h31s.phase === 'sending' && h31.phase === 'ask' && h31.posts.length === h31s.posts.length && h31.box === 'deploy to staging' && !h31.listening,
      'H31 a card that comes up during the stop is asked first; the words are kept, not sent into it', JSON.stringify({ s: h31s.phase, phase: h31.phase, posts: h31.posts.length - h31s.posts.length, box: h31.box }));
    await page.evaluate(() => { window.__endReading(); DM_CHOICES = null; hfFollow(); document.getElementById('d-say').value = ''; });

    // H32: a search filter.
    await page.evaluate(() => { if (HF.phase === 'off') hfStart(); document.getElementById('d-talk-search').value = 'deploy'; });
    await quiet(page, 300);
    const h32 = await state(page);
    await page.evaluate(() => { document.getElementById('d-talk-search').value = ''; });
    chk(h32.phase === 'off', 'H32 a search filter ends Talk', JSON.stringify({ phase: h32.phase }));

    // H29: another microphone during Talk.
    await page.click('#d-hf');
    const h29b = (await state(page)).posts.length;
    const h29 = await page.evaluate(async () => {
      // A field mic of the check's own (a dialog field's, as the page has), kept by reference, not by a page id.
      const box = document.createElement('textarea'); box.id = 'zzother' + 'box'; document.body.appendChild(box);
      const mic = document.createElement('button'); mic.className = 'micbtn'; mic.setAttribute('data-voice-for', box.id); document.body.appendChild(mic);
      window.__otherMic = mic; window.__otherBox = box;
      voiceToggle(mic);
      await new Promise((r) => setTimeout(r, 50));
      return { phase: HF.phase, other: VOICE.btn === mic };
    });
    await quiet(page, 1500);
    const h29after = await page.evaluate(() => ({ other: VOICE.btn === window.__otherMic, phase: HF.phase, posts: window.__posts.length }));
    chk(h29.phase === 'off' && h29.other && h29after.other === true && h29after.posts === h29b, 'H29 another microphone ends Talk, which never takes it back', JSON.stringify({ h29, h29after }));
    await page.evaluate(() => { voiceCancel(); window.__otherMic.remove(); window.__otherBox.remove(); });
    await page.click('#d-hf');

    // H34: the box written by something other than dictation, mic open.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; if (HF.phase === 'off') hfStart(); else hfListen(true); });
    const h34b = (await state(page)).posts.length;
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = b.value + ' :)'; b.dispatchEvent(new Event('input', { bubbles: true })); });
    await quiet(page, 5000);
    const h34 = await state(page);
    chk(h34.phase === 'typing' && !h34.listening && h34.posts.length === h34b, 'H34 a write dictation did not make is typing, never sent', JSON.stringify({ phase: h34.phase, listening: h34.listening, posts: h34.posts.length - h34b }));
    await page.evaluate(() => { document.getElementById('d-say').value = ''; });
    await page.click('#d-hftalk');

    // H33: read aloud on a message elsewhere (a Guide-style row outside the conversation).
    const h33 = await page.evaluate(() => {
      const before = { phase: HF.phase, listening: VOICE.btn === document.getElementById('d-mic') };
      const row = document.createElement('div'); row.className = 'asp-m'; row.textContent = 'A guide message.';
      const b = document.createElement('button'); b.className = 'asp-speak'; row.appendChild(b); document.body.appendChild(row);
      window.__otherRow = row;
      b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      return { before, phase: HF.phase, listening: VOICE.btn === document.getElementById('d-mic'), note: document.getElementById('d-hfline') ? document.getElementById('d-hfline').textContent : '' };
    });
    await page.evaluate(() => { window.__otherRow.remove(); });
    chk(h33.before.listening && h33.phase === 'off' && !h33.listening, 'H33 read aloud on a message elsewhere ends Talk first', JSON.stringify(h33));
    await page.click('#d-hf');

    // H35: kept in the thread as failed.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); if (HF.phase === 'off') hfStart(); else hfListen(true);
      window.__nextSend = { recorded: true, retryable: true, delivery: { state: 'could_not', because: 'the pane was busy' } }; });
    await hear(page, 'please retry this');
    await quiet(page, 1600);
    await quiet(page, 2100);
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'stopped' }); });
    await page.waitForTimeout(300);
    await quiet(page, 300);
    const h35 = await state(page);
    chk(h35.posts.includes('please retry this') && h35.phase === 'notsent' && /kept above/.test(h35.line) && h35.box === '',
      'H35 a send kept in the thread as failed says Not sent, kept above', JSON.stringify({ phase: h35.phase, line: h35.line, box: h35.box }));
    await page.click('#d-hfcancel');
    await quiet(page, 300);
    await quiet(page, 300);
    const h35c = await state(page);
    chk(h35c.phase === 'listening' && h35c.listening, 'H35b Cancel after a kept failure goes back to listening and stays there (review 8)', JSON.stringify({ phase: h35c.phase, line: h35c.line }));

    // H36: Try again follows the box.
    const h36 = await page.evaluate(() => {
      const b = document.getElementById('d-say');
      b.value = 'the words that did not go'; HF.lastSent = 'the words that did not go'; HF.kept = false;
      hfSet('notsent');
      const shown = !document.getElementById('d-hfsend').hidden;
      b.value = 'the words that did not go, edited'; b.dispatchEvent(new Event('input', { bubbles: true }));
      const afterEdit = !document.getElementById('d-hfsend').hidden;
      HF.lastSent = ''; b.value = 'words Talk never sent'; hfSet('notsent');
      const ownNotSent = !document.getElementById('d-hfsend').hidden;
      return { shown, afterEdit, ownNotSent };
    });
    chk(h36.shown && !h36.afterEdit && h36.ownNotSent, 'H36 Try again shows only while the box holds the words, and hides on an edit', JSON.stringify(h36));
    await page.click('#d-hfcancel');
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); });

    await page.click('#d-hfend');
    s = await state(page);
    const pressed = await page.evaluate(() => document.getElementById('d-hf').getAttribute('aria-pressed'));
    chk(s.phase === 'off' && !s.listening && !s.bar && pressed === 'false', 'H9 End stops the microphone and hides the bar', JSON.stringify({ phase: s.phase, listening: s.listening, bar: s.bar }));

    // H16: Escape in the box. Send counts from here on are relative to this baseline.
    const baseP = (await state(page)).posts.length;
    await page.click('#d-hf');
    await hear(page, 'stop here');
    await page.focus('#d-say');
    await page.keyboard.press('Escape');
    await quiet(page, 5000);
    s = await state(page);
    chk(s.phase === 'off' && s.posts.length === baseP, 'H16 Escape in the box ends Talk and sends nothing', JSON.stringify({ phase: s.phase, posts: s.posts.length }));

    // H12: only an old draft is left when the last words come back empty.
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = 'hey can you'; b.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#d-hf');
    await hear(page, 'um');
    await quiet(page, 1600);
    await quiet(page, 2100);
    const h12s = await state(page);
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'final', text: '' }); window.kosmosVoiceEvent({ kind: 'stopped' }); });
    await page.waitForTimeout(150);
    s = await state(page);
    chk(h12s.phase === 'sending' && s.posts.length === baseP && s.box === 'hey can you' && s.phase === 'listening',
      'H12 words that come back empty leave the old draft, which is not sent', JSON.stringify({ sending: h12s.phase, posts: s.posts.length, box: s.box, phase: s.phase }));
    await page.click('#d-hfend');
    await page.evaluate(() => { const b = document.getElementById('d-say'); b.value = ''; });

    // H13: another tab of the same agent.
    await page.click('#d-hf');
    await page.evaluate(() => { document.getElementById('d-sec-talk').hidden = true; });
    await quiet(page, 300);
    s = await state(page);
    await page.evaluate(() => { document.getElementById('d-sec-talk').hidden = false; });
    chk(s.phase === 'off' && !s.listening, 'H13 another tab (the box hidden) ends Talk', JSON.stringify({ phase: s.phase, listening: s.listening }));

    // H11: another agent opened while the last words are awaited.
    await page.click('#d-hf');
    await hear(page, 'deploy it');
    await quiet(page, 1600);
    await quiet(page, 2100);
    const h11s = await state(page);
    await page.evaluate(() => {
      CURRENT = { sessionName: 'casey', name: 'Casey' };
      const b = document.getElementById('d-say'); b.value = 'casey draft';
      window.kosmosVoiceEvent({ kind: 'stopped' });
    });
    await page.waitForTimeout(150);
    s = await state(page);
    chk(h11s.phase === 'sending' && s.posts.length === baseP && s.phase === 'off', 'H11 opening another agent while the last words are awaited sends nothing', JSON.stringify({ sending: h11s.phase, posts: s.posts, phase: s.phase }));
  } finally {
    await browser.close();
  }
  chk(errs.length === 0, 'H10 no page errors', errs.join(' | '));
  if (fail.length) { console.log('\nFAILED: ' + fail.join('; ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
