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
    if (bridge) window.webkit = { messageHandlers: { kosmosVoice: { postMessage: (m) => window.__voice.push(m) } } };
    window.__posts = [];
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url, init) => {
      if (init && init.method === 'POST' && String(url).includes('/thread')) {
        window.__posts.push(JSON.parse(init.body).text);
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
    await quiet(page, 9000);
    s = await state(page);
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

    await page.click('#d-hfend');
    s = await state(page);
    const pressed = await page.evaluate(() => document.getElementById('d-hf').getAttribute('aria-pressed'));
    chk(s.phase === 'off' && !s.listening && !s.bar && pressed === 'false', 'H9 End stops the microphone and hides the bar', JSON.stringify({ phase: s.phase, listening: s.listening, bar: s.bar }));
  } finally {
    await browser.close();
  }
  chk(errs.length === 0, 'H10 no page errors', errs.join(' | '));
  if (fail.length) { console.log('\nFAILED: ' + fail.join('; ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
