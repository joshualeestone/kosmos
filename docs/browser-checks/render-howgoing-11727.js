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
 *   G4 a refusal from the route speaks nothing and says so in the bar, then Talk listens again
 *   G5 an answer that lands after End is not spoken
 *   G6 the agent stops working: the button goes at the next tick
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
    await page.click('#d-hfprog');
    await page.waitForTimeout(150);
    s = await state(page);
    chk(!s.listening && s.phase === 'reading' && s.progCalls.length === 1 && s.progCalls[0].url.endsWith('/api/agent/april/progress')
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
    chk(s.spoken.length === 0 && /Could not find out how April is doing/.test(s.line) && s.phase === 'listening' && s.listening,
      'G4 a refusal speaks nothing, says so in the bar, and Talk listens again', JSON.stringify(s));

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
  } finally {
    await browser.close();
  }
  chk(errs.length === 0, 'G7 no page errors', errs.join(' | '));
  if (fail.length) { console.log('\nFAILED: ' + fail.join('; ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
