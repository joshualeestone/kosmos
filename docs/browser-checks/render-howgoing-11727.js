// Browser-check-surface: d-hfprog d-hfbar hfbar has-hf d-busy
'use strict';
/**
 * kosmos#11727 (#11642 slice 2, step 2): "How is it going?" in Talk mode's bar on the Mac. While the agent works, a
 * press asks GET /api/agent/:name/progress (#11697) for one sentence and speaks it, with the microphone closed, then
 * Talk goes back to the person's turn. It only reads: nothing is posted to the agent.
 *
 * Harness: as render-talkmode-11651.js (file://, fetch answered here, the app's dictation bridge and speechSynthesis
 * recording stand-ins, the page's 250 ms tick called by hand). The working line is drawn by the page's own paintBusy.
 *   G0 Talk on, the agent idle: no button
 *   G1 the agent working: the button shows in Talk's bar, before End
 *   G2 a press closes the microphone, reads the progress route once with a GET, posts nothing, and speaks its sentence
 *   G3 when the reading ends the microphone opens again (back to listening)
 *   G4 a refusal from the route reads no sentence of its own, says it could not find out, then Talk listens again
 *   G5 an answer that lands after End is not spoken
 *   G6 the agent stops working: the button goes at the next tick
 *   G8 typing while the answer is on its way: after the reading the words stay typed, never counted down or sent (review 1)
 *   G9 a card that comes during the ask: once answered, typed words are not sent, and the late answer is not read (review 1 BLOCKER)
 *   G10 a failure is spoken too (the bar has no live region), then Talk listens again (review 1)
 *   G11 a route that never answers: Talk gives up after 8 s, says so aloud, and listens again (review 1)
 *   G12 no button while dictated words wait in the box; a keyboard press hands focus to the bar's line, not End (review 2)
 *   G13 the conversation is left (the box hidden) while the answer is on its way: Talk ends, nothing is read (review 3)
 *   G7 no page errors
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-howgoing-11727.js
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
const SENTENCE = 'April has been running a shell command for 12 minutes.';

function harness() {
  return () => {
    window.setInterval = () => 0;   // the check calls hfTick itself
    window.__spoken = [];
    window.__utts = [];
    const voices = [{ name: 'Samantha', lang: 'en-US', localService: true, default: true }];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => voices,
      speak: (u) => { window.__spoken.push(u.text); window.__utts.push(u); },
      cancel: () => { window.__utts = []; },
      addEventListener: () => {},
    } });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    window.__endReading = () => { const us = window.__utts.splice(0); us.forEach((u) => { if (u.onend) u.onend(); }); };
    window.__voice = [];
    let lastId = null;
    window.webkit = { messageHandlers: { kosmosVoice: { postMessage: (m) => {
      window.__voice.push(m);
      if (m.op === 'start') lastId = m.id;
      if (m.op === 'cancel') { const id = lastId; setTimeout(() => window.kosmosVoiceEvent && window.kosmosVoiceEvent({ kind: 'stopped', id }), 0); }
    } } } };
    window.__calls = [];
    window.__prog = { status: 200, body: { ok: true, name: 'april', state: 'working', sentence: '' } };
    window.__hold = null;   // a promise the progress answer waits on (G5)
    const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url, init) => {
      const u = String(url);
      window.__calls.push({ url: u, method: (init && init.method) || 'GET' });
      if (u.includes('/progress')) {
        if (window.__hold) await window.__hold;
        return enc(window.__prog.body, window.__prog.status);
      }
      return u.includes('/thread') ? enc({ messages: [{ from: 'april', at: '2026-12-22T18:00:00Z', text: 'On it.' }], presence: 'on' }) : enc({});
    };
  };
}
const state = (page) => page.evaluate(() => {
  const b = document.getElementById('d-hfprog');
  const bar = document.getElementById('d-hfbar');
  const kids = Array.from(bar.querySelectorAll('button')).map((x) => x.id);
  return {
    phase: HF.phase,
    line: document.getElementById('d-hfline').textContent,
    shown: !!b && !b.hidden && getComputedStyle(b).display !== 'none',
    inBar: !!b && b.parentElement === bar,
    beforeEnd: kids.indexOf('d-hfprog') !== -1 && kids.indexOf('d-hfprog') < kids.indexOf('d-hfend'),
    listening: VOICE.btn === document.getElementById('d-mic'),
    progCalls: window.__calls.filter((c) => c.url.includes('/progress')),
    nonGet: window.__calls.filter((c) => c.method !== 'GET').length,   // the page's own load makes some: compared to a baseline
    posts: window.__calls.filter((c) => c.method !== 'GET' && /\/(thread|send|input|keys)/.test(c.url)).length,
    spoken: window.__spoken.slice(),
  };
});
const working = (page, on) => page.evaluate((w) => {
  paintBusy(w ? { sessionName: 'april', name: 'April', state: 'working' } : { sessionName: 'april', name: 'April', state: 'idle' }, 'April');
  hfTick();
}, on);

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const errs = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(harness());
    await page.goto(PAGE);
    await page.evaluate(() => {
      CURRENT = { sessionName: 'april', name: 'April' };
      LAST = [{ sessionName: 'april', name: 'April', state: 'idle', presence: 'on' }];
      document.getElementById('panel-detail').hidden = false;
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
    });
    await page.evaluate(() => paintTalk('april', 'April'));
    await page.waitForTimeout(150);
    await page.evaluate((s) => { window.__prog.body.sentence = s; }, SENTENCE);

    await page.click('#d-hf');
    await working(page, false);
    let s = await state(page);
    chk(s.phase === 'listening' && s.listening && !s.shown, 'G0 Talk on, the agent idle: no button', JSON.stringify(s));

    await working(page, true);
    s = await state(page);
    chk(s.shown && s.inBar && s.beforeEnd, 'G1 the agent working: the button shows in Talk\u2019s bar, before End', JSON.stringify(s));

    const base = s.nonGet;
    // Review 4: held, so the mic is seen closed BEFORE the answer (hfSpeak would close it anyway once it lands).
    await page.evaluate(() => { window.__hold = new Promise((r) => { window.__release = r; }); });
    await page.click('#d-hfprog');
    const asking = await state(page);
    await page.evaluate(() => { window.__release(); window.__hold = null; });
    await page.waitForTimeout(150);
    s = await state(page);
    chk(asking.phase === 'progress' && !asking.listening && /^Asking how April is doing/.test(asking.line) && !s.listening && s.phase === 'reading' && s.progCalls.length === 1 && s.progCalls[0].url.endsWith('/api/agent/april/progress')
      && s.nonGet === base && s.posts === 0 && s.spoken.join(' ') === SENTENCE && s.line === 'Reading how April is doing',
    'G2 a press closes the mic, reads the route once with a GET, sends nothing else, and speaks its sentence (the bar says what is read)', JSON.stringify(s));

    await page.evaluate(() => window.__endReading());
    await page.waitForTimeout(100);
    s = await state(page);
    chk(s.phase === 'listening' && s.listening && s.nonGet === base && s.posts === 0, 'G3 when the reading ends the microphone opens again', JSON.stringify(s));

    await page.evaluate(() => { window.__prog = { status: 404, body: { ok: false, because: 'we could not find one agent by that name on this computer' } }; window.__spoken = []; });
    await page.click('#d-hfprog');
    await page.waitForTimeout(150);
    s = await state(page);
    const g4 = s;
    await page.evaluate(() => window.__endReading());
    await page.waitForTimeout(100);
    s = await state(page);
    chk(!g4.spoken.includes(SENTENCE) && /Could not find out how April is doing/.test(g4.spoken.join(' ')) && /Could not find out how April is doing/.test(s.line) && s.phase === 'listening' && s.listening,
      'G4 a refusal reads no sentence of its own, says it could not find out, and Talk listens again', JSON.stringify({ spoken: g4.spoken, line: s.line, phase: s.phase }));

    await page.evaluate((snt) => {
      window.__prog = { status: 200, body: { ok: true, sentence: snt } };
      window.__spoken = [];
      window.__hold = new Promise((r) => { window.__release = r; });
    }, SENTENCE);
    await page.click('#d-hfprog');
    await page.click('#d-hfend');
    await page.evaluate(() => window.__release());
    await page.waitForTimeout(150);
    s = await state(page);
    chk(s.phase === 'off' && s.spoken.length === 0 && !s.listening, 'G5 an answer that lands after End is not spoken', JSON.stringify(s));
    await page.evaluate(() => { window.__hold = null; });

    await page.click('#d-hf');
    await working(page, true);
    const on = await state(page);
    await working(page, false);
    s = await state(page);
    chk(on.shown && !s.shown, 'G6 the agent stops working: the button goes at the next tick', JSON.stringify({ before: on.shown, after: s.shown }));
    await page.click('#d-hfend');

    const clean = () => page.evaluate((snt) => {
      window.__prog = { status: 200, body: { ok: true, sentence: snt } }; window.__spoken = []; window.__hold = null;
      const b = document.getElementById('d-say'); b.value = '';
    }, SENTENCE);
    const type = (t) => page.evaluate((x) => { const b = document.getElementById('d-say'); b.value = x; b.dispatchEvent(new Event('input', { bubbles: true })); }, t);
    const posts = () => page.evaluate(() => window.__calls.filter((x) => x.method !== 'GET' && /\/(thread|send|input|keys)/.test(x.url)).length);
    const tick = (ms) => page.evaluate((m) => { const real = Date.now; const t0 = real(); Date.now = () => t0 + m; try { hfTick(); } finally { Date.now = real; } }, ms);

    // G8: typing during the ask.
    await clean();
    await page.click('#d-hf');
    await working(page, true);
    await page.evaluate(() => { window.__hold = new Promise((r) => { window.__release = r; }); });
    await page.click('#d-hfprog');
    await type('my own words');
    await page.evaluate(() => window.__release());
    await page.waitForTimeout(150);
    const g8read = await state(page);
    await page.evaluate(() => window.__endReading());
    await page.waitForTimeout(100);
    await tick(9000);
    await page.waitForTimeout(2800);   // review 4: a send waits up to 2.5 s for the recognizer's stop
    s = await state(page);
    const p8 = await posts();
    chk(g8read.spoken.join(' ') === SENTENCE && s.phase === 'typing' && p8 === 0 && (await page.evaluate(() => document.getElementById('d-say').value)) === 'my own words',
      'G8 typing during the ask stays typed after the reading: no countdown, no send', JSON.stringify({ phase: s.phase, posts: p8 }));
    await page.click('#d-hfend');

    // G9: a card during the ask, with typed words already in the box.
    await clean();
    await page.click('#d-hf');
    await working(page, true);
    await type('a typed draft');
    await page.evaluate(() => { window.__hold = new Promise((r) => { window.__release = r; }); });
    await page.click('#d-hfprog');
    await page.evaluate(() => { DM_CHOICES = { session: 'april', request: 'r9', head: 'May I run the tests?' }; hfFollow(); });
    const g9ask = await state(page);
    await page.evaluate(() => window.__endReading());
    await page.evaluate(() => { DM_CHOICES = null; hfFollow(); window.__release(); });
    await page.waitForTimeout(150);
    await tick(9000);
    await page.waitForTimeout(2800);
    s = await state(page);
    const p9 = await posts();
    chk(g9ask.phase === 'ask' && p9 === 0 && s.phase === 'typing' && !s.spoken.includes(SENTENCE),
      'G9 a card during the ask: typed words are not sent after it, and the late answer is not read', JSON.stringify({ ask: g9ask.phase, phase: s.phase, posts: p9, spoken: s.spoken }));
    await page.click('#d-hfend');

    // G10: a failure is spoken.
    await clean();
    await page.evaluate(() => { window.__prog = { status: 500, body: { ok: false, because: 'we could not read the agents just now' } }; });
    await page.click('#d-hf');
    await working(page, true);
    await page.click('#d-hfprog');
    await page.waitForTimeout(150);
    const g10 = await state(page);
    await page.evaluate(() => window.__endReading());
    await page.waitForTimeout(100);
    s = await state(page);
    chk(/Could not find out how April is doing/.test(g10.spoken.join(' ')) && /Could not find out/.test(g10.line) && s.phase === 'listening' && s.listening,
      'G10 a failure is spoken and shown, then Talk listens again', JSON.stringify({ spoken: g10.spoken, line: g10.line, after: s.phase }));
    await page.click('#d-hfend');

    // G11: a route that never answers.
    await clean();
    await page.evaluate(() => { window.__hold = new Promise(() => {}); });
    await page.click('#d-hf');
    await working(page, true);
    await page.click('#d-hfprog');
    await page.waitForTimeout(8400);
    const g11 = await state(page);
    await page.evaluate(() => window.__endReading());
    await page.waitForTimeout(100);
    s = await state(page);
    chk(/Could not find out/.test(g11.spoken.join(' ')) && s.phase === 'listening' && s.listening,
      'G11 a route that never answers: Talk gives up after 8 s, says so, and listens again', JSON.stringify({ spoken: g11.spoken, at8: g11.phase, after: s.phase }));
    await page.click('#d-hfend');

    // G12: dictated words in the box, then a keyboard press.
    await clean();
    await page.click('#d-hf');
    await working(page, true);
    await page.evaluate(() => { window.kosmosVoiceEvent({ kind: 'listening' }); window.kosmosVoiceEvent({ kind: 'partial', text: 'deploy the' }); hfTick(); });
    const dictating = await state(page);
    await page.evaluate(() => { voiceCancel(); const b = document.getElementById('d-say'); b.value = ''; hfListen(true); hfTick(); });
    const clear = await state(page);
    await page.focus('#d-hfprog');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const focus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    const spokeIt = (await state(page)).spoken.includes(SENTENCE);
    chk(!dictating.shown && clear.shown && focus === 'd-hfline' && spokeIt,
      'G12 no button over dictated words; a keyboard press speaks and hands focus to the bar\u2019s line, not End', JSON.stringify({ dictating: dictating.shown, clear: clear.shown, focus, spokeIt }));
    await page.evaluate(() => window.__endReading());
    await page.click('#d-hfend');

    // G13: the box hidden while the answer is on its way (no tick runs in between).
    await clean();
    await page.click('#d-hf');
    await working(page, true);
    await page.evaluate(() => { window.__hold = new Promise((r) => { window.__release = r; }); });
    await page.click('#d-hfprog');
    await page.evaluate(() => { document.getElementById('d-sec-talk').hidden = true; window.__release(); });
    await page.waitForTimeout(150);
    s = await state(page);
    await page.evaluate(() => { document.getElementById('d-sec-talk').hidden = false; });
    chk(s.phase === 'off' && s.spoken.length === 0 && !s.listening, 'G13 the conversation left while the answer is on its way: Talk ends, nothing is read', JSON.stringify({ phase: s.phase, spoken: s.spoken }));
  } finally {
    await browser.close();
  }
  chk(errs.length === 0, 'G7 no page errors', errs.join(' | '));
  if (fail.length) { console.log('\nFAILED: ' + fail.join('; ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
