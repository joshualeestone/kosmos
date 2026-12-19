// Browser-check-surface: fr-openai-msg fr-openai-confirm-msg fr-gemini-msg fr-gemini-confirm-msg fr-gemini-sub-code fr-grok-msg fr-grok-confirm-msg fr-muse-say
'use strict';
/**
 * kosmos#11254: when connecting ChatGPT, Gemini, Grok or Muse fails in first-run setup, the sentence that says why is
 * in view without scrolling.
 *
 * 🛑 WHAT THIS EXISTS TO CATCH. The reason is drawn under the row the person pressed, inside a step that scrolls. Found
 * on 0.8.62 (#11249): at 1280x720, 1024x640 and 390x844 a failed ChatGPT or Grok sign-in could leave the reason
 * completely below the fold, so the person saw the sign-in button come back as if nothing had happened.
 *
 * ⭐ WHERE THE PERSON HAD SCROLLED DECIDES IT, so one position proves nothing: every failure runs from several, starting
 * at the least scrolling that shows its Connect button. Presses are real mouse clicks at what is on screen.
 *
 * Per failure and window: every line is inside the step, clear of its 32 px bottom fade. Per message area: a CONTROL with
 * the reveal switched off must leave at least one position out of view, or the arm above it proves nothing. And where a
 * failure stays on screen while the page keeps asking, a person who scrolls away is left where they went.
 *
 * kosmos#11256, the moments a status answer has to be held back for. Each one first shows that the line is out of view where
 * the person is, so a page that did move would be seen:
 *   - ChatGPT, two status reads out together: the second answer leaves the page alone.
 *   - Gemini, a failed press of Show the sign-in window: in view once; the status read after it leaves the page alone.
 *   - Gemini, a code refused while the person has scrolled just past the line: brought back. The code box is then already in
 *     view, so the cursor going to it moves nothing; from anywhere else that alone can bring the line in.
 *   - Settings, the same Gemini, Grok and Muse sign-ins failing: the page is never asked to move. Nothing in that dialog
 *     scrolls today, so a position would prove nothing and the request itself is counted. CONTROL: a helper that does not
 *     ask whether it is in first-run setup does make the request.
 *
 * kosmos#11333: the page moves on its next animation frame, so every reading of a position waits for frames, not ms
 * (`settled`). A slow machine's late frame used to be read as a reason left out of view. Two arms per engine say so: with
 * every frame 150 ms late the reason is in view, and CONTROL, with frames held back, a wait of 80 ms reads it out of view.
 * FRAME_DELAY=150 runs the whole check with every frame that late.
 *
 * Hermetic: loads web/index.html over file://, every request answered here. No provider's program runs.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-firstrun-reasons-11254.js
 *   (HEADED by default; HEADED=0 on a console-less machine, as run_one sets it.)
 */
const nodePath = require('node:path');

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-firstrun-reasons-11254: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const ENGINES = ['chromium', 'webkit'];
const SIZES = [[1280, 720], [1024, 640], [390, 844]];
const OFFSETS = { chromium: [0, 40, 80, 130, 200], webkit: [0, 130] };   // px past the least scrolling that shows Connect

const bad = (error) => ({ status: 400, body: { ok: false, error } });
const ok = (body) => ({ status: 200, body });
const runners = (present) => ({ '/api/runners': ok({ runners: { openai: { present }, gemini: { present }, grok: { present } } }) });
const agy = { '/api/antigravity': ok({ enabled: true, supported: true, installed: true }), '/api/antigravity/check': ok({ installed: true, signedIn: null }) };
const muse = (installed) => ({ '/api/muse': ok({ enabled: true, installed, signedIn: false }) });
const sub = ['#fr-gemini-connect', '#fr-gemini-pick-sub', '#fr-gemini-sub-go'];
const key = (p) => [`#fr-${p}-connect`, `#fr-${p}-pick-key`, `#fr-${p}-key`, `#fr-${p}-go`];

/* area, name, answers ("POST /path" wins over "/path"), presses, the line, the words, still asking after the failure */
const CASES = [
  ['ChatGPT', 'a sign-in that did not start', { ...runners(true), '/api/accounts/openai/subscription/start': bad('we could not start the OpenAI sign-in') },
    ['#fr-openai-connect', '#fr-openai-pick-sub'], 'fr-openai-msg', /could not start the OpenAI sign-in/],
  ['ChatGPT', 'a sign-in that did not finish', { ...runners(true), '/api/accounts/openai/subscription/start': ok({ sessionId: 's', mode: 'browser' }), '/api/accounts/openai/subscription/status': ok({ state: 'error' }) },
    ['#fr-openai-connect', '#fr-openai-pick-sub'], 'fr-openai-msg', /did not finish/],
  ['ChatGPT', 'a sign-in that expired', { ...runners(true), '/api/accounts/openai/subscription/start': ok({ sessionId: 's', mode: 'browser' }), '/api/accounts/openai/subscription/status': { status: 404, body: {} } },
    ['#fr-openai-connect', '#fr-openai-pick-sub'], 'fr-openai-msg', /sign-in expired/],
  ['ChatGPT', 'a refused key', { ...runners(true), '/api/accounts/openai': bad('OpenAI did not accept this key') }, key('openai'), 'fr-openai-msg', /did not accept this key/],
  ['ChatGPT', 'a refused install', { ...runners(false), '/api/runners/openai/install': bad('the download did not finish') },
    ['#fr-openai-connect', '#fr-openai-confirm-go'], 'fr-openai-confirm-msg', /download did not finish/i],
  ['Grok', 'a sign-in that did not finish', { ...runners(true), '/api/accounts/grok/subscription/start': ok({ sessionId: 's' }), '/api/accounts/grok/subscription/status': ok({ state: 'error', error: 'the Grok sign-in did not complete' }) },
    ['#fr-grok-connect', '#fr-grok-pick-sub'], 'fr-grok-msg', /did not complete/],
  ['Grok', 'a refused key', { ...runners(true), '/api/accounts/grok/apikey': bad('xAI did not accept this key') }, key('grok'), 'fr-grok-msg', /did not accept this key/],
  ['Grok', 'a refused install', { ...runners(false), '/api/runners/grok/install': bad('the download did not finish') },
    ['#fr-grok-connect', '#fr-grok-confirm-go'], 'fr-grok-confirm-msg', /download did not finish/i],
  ['Gemini', 'a refused key', { ...runners(true), ...agy, '/api/accounts/gemini/apikey': bad('Google did not accept this key') }, key('gemini'), 'fr-gemini-msg', /did not accept this key/],
  ['Gemini', 'a refused install', { ...runners(false), ...agy, '/api/runners/gemini/install': bad('the download did not finish') },
    ['#fr-gemini-connect', '#fr-gemini-pick-key', '#fr-gemini-confirm-go'], 'fr-gemini-confirm-msg', /download did not finish/i],
  ['Gemini', 'a sign-in that did not finish', { ...runners(true), ...agy, '/api/antigravity/signin': ok({ id: 'x', state: 'failed', because: 'Kosmos could not confirm the sign-in with Antigravity just now' }), 'POST /api/antigravity/signin': ok({ ok: true, id: 'x' }) },
    sub, 'fr-gemini-sub-code', /could not confirm the sign-in/],
  ['Gemini', 'a sign-in stuck on a step', { ...runners(true), ...agy, '/api/antigravity/signin': ok({ id: 'x', state: 'stuck', because: 'Antigravity is showing a step Kosmos does not recognise' }), 'POST /api/antigravity/signin': ok({ ok: true, id: 'x' }) },
    sub, 'fr-gemini-sub-code', /does not recognise/, true],
  ['Gemini', 'a refused code', { ...runners(true), ...agy, '/api/antigravity/signin': ok({ id: 'x', state: 'code', refusals: 1, url: 'https://example.invalid/', because: "Antigravity did not take that code. Copy the newest code from Google's page and paste it again." }), 'POST /api/antigravity/signin': ok({ ok: true, id: 'x' }) },
    sub, 'fr-gemini-sub-code', /did not take that code/, true],
  ['Muse', 'a sign-in that did not finish', { ...muse(true), '/api/muse/signin': ok({ id: 'm', state: 'failed', because: "Muse Code's sign-in closed before it finished" }), 'POST /api/muse/signin': ok({ id: 'm', state: 'starting' }) },
    ['#fr-meta-connect', '#fr-muse-go'], 'fr-muse-say', /closed before it finished/],
  ['Muse', 'a sign-in stuck on a step', { ...muse(true), '/api/muse/signin': ok({ id: 'm', state: 'stuck', because: 'Muse Code is showing a step Kosmos does not recognise' }), 'POST /api/muse/signin': ok({ id: 'm', state: 'starting' }) },
    ['#fr-meta-connect', '#fr-muse-go'], 'fr-muse-say', /does not recognise/, true],
  ['Muse', 'an expired code', { ...muse(true), '/api/muse/signin': ok({ id: 'm', state: 'expired' }), 'POST /api/muse/signin': ok({ id: 'm', state: 'starting' }) },
    ['#fr-meta-connect', '#fr-muse-go'], 'fr-muse-say', /expired/, true],
  ['Muse', 'a failed install', { ...muse(false), '/api/muse/install': bad("Meta's Muse Code installer did not finish") },
    ['#fr-meta-connect', '#fr-muse-go'], 'fr-muse-say', /installer did not finish/],
];

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

/* Which lines of the reason a person can see: inside the step, clear of the fade, and not under anything else. */
const inView = (id) => {
  const line = document.getElementById(id);
  const body = document.querySelector('#firstrun .fr-body');
  const b = body.getBoundingClientRect();
  const fade = body.dataset.edge === 'b' ? 32 : 0;
  const range = document.createRange(); range.selectNodeContents(line);
  const rects = [...range.getClientRects()].filter((r) => r.width > 1);
  return { seen: rects.length > 0 && rects.every((r) => {
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), (r.top + r.bottom) / 2);
    return r.top >= b.top && r.bottom <= b.bottom - fade && !!hit && (hit === line || line.contains(hit));
  }), top: Math.round(body.scrollTop), line: rects.map((r) => Math.round(r.bottom)).join('/'), limit: Math.round(b.bottom - fade) };
};

const FRAME_DELAY = Number(process.env.FRAME_DELAY) || 0;
const STILL_FRAMES = 4;   // the page asks for one frame and its scroll is not animated; the rest is margin
/* Waits until the page has had its chance to move: where the step is scrolled to and where the line is stay the same over
 * STILL_FRAMES of the page's own frames. The page asks for its frame before this does, so its move comes first. A page
 * that never comes to rest, or draws no frame, is an error after 8 seconds, not a reading. */
async function settled(page, id) {
  const rested = await page.evaluate(([x, still]) => new Promise((done) => {
    const line = document.getElementById(x); const body = document.querySelector('#firstrun .fr-body');
    let last = null; let same = 0; let over = false;
    const limit = setTimeout(() => { over = true; done(false); }, 8000);
    const look = () => {
      if (over) return;
      const now = `${body.scrollTop}/${line.getBoundingClientRect().top}`;
      same = now === last ? same + 1 : 0; last = now;
      if (same >= still) { clearTimeout(limit); done(true); } else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }), [id, STILL_FRAMES]);
  if (!rested) throw new Error(`#${id} did not come to rest in 8 seconds`);
}

/* Opens the providers step afresh and presses the way to one failure. reveal=false is the control. */
async function open(page, answers, presses, offset, reveal) {
  await page.evaluate(({ answers: a, reveal: on }) => {
    window.__a = a;
    if (!window.__real) window.__real = frRevealReason;
    frRevealReason = on ? window.__real : () => {};   // eslint-disable-line no-global-assign
    AGY_INSTALLED = null; AGY_OFFERED = null; MUSE_CREATE = null;
    frGo(1); frGo(5);
    frCollapseProviders(null);
    for (const x of ['fr-openai-msg', 'fr-gemini-msg', 'fr-grok-msg', 'fr-openai-confirm-msg', 'fr-gemini-confirm-msg', 'fr-grok-confirm-msg']) document.getElementById(x).textContent = '';
    document.getElementById('fr-openai-key').value = document.getElementById('fr-gemini-key').value = document.getElementById('fr-grok-key').value = '';
    document.querySelector('#firstrun .fr-body').scrollTop = 0;
  }, { answers, reveal });
  await page.waitForTimeout(60);
  for (let i = 0; i < presses.length; i++) {
    const sel = presses[i];
    if (sel === '#fr-gemini-sub-go') await page.waitForTimeout(80);
    await page.waitForSelector(sel, { state: 'visible', timeout: 4000 });
    const at = await page.evaluate(({ sel: s, extra }) => {
      const e = document.querySelector(s); const body = document.querySelector('#firstrun .fr-body');
      const b = body.getBoundingClientRect(); const r = e.getBoundingClientRect();
      if (r.bottom > b.bottom - 36) body.scrollTop += r.bottom - b.bottom + 36;   // as far as a person must, no further
      else if (r.top < b.top) body.scrollTop -= b.top - r.top + 4;
      body.scrollTop += extra;
      const z = e.getBoundingClientRect();
      return z.top < b.top ? null : [z.left + z.width / 2, z.top + z.height / 2];
    }, { sel, extra: i === 0 ? offset : 0 });
    if (!at) throw new Error(`${sel} cannot be pressed ${offset} px on`);
    await page.mouse.click(at[0], at[1]);
    if (/-key$/.test(sel)) await page.keyboard.type('made-up');
    await page.waitForTimeout(30);
  }
}
const says = (page, id, words) => page.waitForFunction(({ id: x, src, flags }) => new RegExp(src, flags).test(document.getElementById(x).textContent), { id, src: words.source, flags: words.flags }, { timeout: 5000 });

/* One failure from one starting position. */
async function run(page, [, , answers, presses, id, words, asking], offset, reveal) {
  await open(page, answers, presses, offset, reveal);
  await says(page, id, words);
  await settled(page, id);
  const got = await page.evaluate(inView, id);
  if (asking) {
    got.stayed = await page.evaluate(async () => {
      const body = document.querySelector('#firstrun .fr-body'); body.scrollTop = 0;
      const asked = window.__asked; await new Promise((r) => setTimeout(r, 300));
      // One stretch of reads that get no answer, then the same reason again.
      const was = window.__a; window.__a = {}; await new Promise((r) => setTimeout(r, 100));
      window.__a = was; await new Promise((r) => setTimeout(r, 200));
      return { asked: window.__asked - asked };
    });
    await settled(page, id);
    got.stayed.top = (await page.evaluate(inView, id)).top;
    // The person's own Stop, with the board answering "stopped" from then on: nothing is brought into view.
    got.ended = await page.evaluate(async (x) => {
      const live = frRevealReason; let reveals = 0;
      frRevealReason = () => { reveals += 1; };   // eslint-disable-line no-global-assign
      for (const k of Object.keys(window.__a)) if (/^\/.*\/signin$/.test(k)) window.__a[k] = { status: 200, body: { ...window.__a[k].body, state: 'stopped' } };
      const stop = document.getElementById(x === 'fr-muse-say' ? 'fr-muse-cancel' : 'fr-gemini-sub-cancel');
      const there = !!stop && stop.getClientRects().length > 0; if (there) stop.click();
      await new Promise((r) => setTimeout(r, 200));
      frRevealReason = live;   // eslint-disable-line no-global-assign
      return { there, reveals };
    }, id);
  }
  return got;
}

const setAnswer = (page, path, answer) => page.evaluate(([p, a]) => { window.__a[p] = a; }, [path, answer]);
const scrollTo = (page, top) => page.evaluate((t) => { const b = document.querySelector('#firstrun .fr-body'); b.scrollTop = t; return b.scrollTop; }, top);

/* Two ChatGPT status reads out together, both saying the sign-in failed, the second answered after the person scrolled away. */
async function chatgptTwoReads(page) {
  const path = '/api/accounts/openai/subscription/status';
  await page.evaluate((p) => { window.__hold = p; window.__held = []; }, path);
  await open(page, { ...runners(true), '/api/accounts/openai/subscription/start': ok({ sessionId: 's', mode: 'browser' }), [path]: ok({ state: 'error' }) },
    ['#fr-openai-connect', '#fr-openai-pick-sub'], 0, true);
  await page.waitForFunction(() => window.__held.length >= 2, null, { timeout: 5000 });
  await page.evaluate(() => { window.__hold = null; window.__held.shift()(); });
  await says(page, 'fr-openai-msg', /did not finish/);
  await settled(page, 'fr-openai-msg');
  const first = await page.evaluate(inView, 'fr-openai-msg');
  await scrollTo(page, 0);
  const away = await page.evaluate(inView, 'fr-openai-msg');
  const late = await page.evaluate(() => { window.__handed = 0; const n = window.__held.length; window.__held.splice(0).forEach((go) => go()); return n; });
  await page.waitForFunction((n) => window.__handed >= n, late, { timeout: 5000 });   // the page has them: it sets no timer after that
  await settled(page, 'fr-openai-msg');
  return { first: first.seen, hidden: !away.seen, late, top: (await page.evaluate(inView, 'fr-openai-msg')).top };
}

const STUCK = { id: 'x', state: 'stuck', because: 'Antigravity is showing a step Kosmos does not recognise' };
const SIGNIN = '/api/antigravity/signin';
const AGY_ON = { ...runners(true), ...agy, [`POST ${SIGNIN}`]: ok({ ok: true, id: 'x' }) };

/* A press of Show the sign-in window that fails, then the status read that says the window did not open. */
async function geminiShowFails(page) {
  await open(page, { ...AGY_ON, [SIGNIN]: ok(STUCK), [`${SIGNIN}/show`]: bad('Kosmos could not open the sign-in window') }, sub, 0, true);
  await says(page, 'fr-gemini-sub-code', /does not recognise/);
  await settled(page, 'fr-gemini-sub-code');
  // No status read is answered until the person has scrolled away from the press's own answer.
  await page.evaluate((p) => { window.__hold = p; window.__held = []; }, SIGNIN);
  await page.waitForFunction(() => window.__held.length >= 1, null, { timeout: 5000 });
  await page.evaluate(() => { const l = document.getElementById('fr-gemini-sub-code'); const b = document.querySelector('#firstrun .fr-body');
    b.scrollTop += l.getBoundingClientRect().bottom - b.getBoundingClientRect().top + 2; });   // just past the line, Show still on screen
  const before = await page.evaluate(inView, 'fr-gemini-sub-code');
  const at = await page.evaluate(() => { const z = document.getElementById('fr-gemini-sub-show').getBoundingClientRect(); return [z.left + z.width / 2, z.top + z.height / 2]; });
  await page.mouse.click(at[0], at[1]);
  await says(page, 'fr-gemini-sub-code', /could not open the sign-in window/);
  await settled(page, 'fr-gemini-sub-code');
  const pressed = await page.evaluate(inView, 'fr-gemini-sub-code');
  await scrollTo(page, 0);
  const away = await page.evaluate(inView, 'fr-gemini-sub-code');
  await setAnswer(page, SIGNIN, ok({ ...STUCK, shown: true, showFailed: true }));
  const asked = await page.evaluate(() => { const n = window.__asked; window.__hold = null; window.__held.splice(0).forEach((go) => go()); return n; });
  await page.waitForFunction((n) => window.__asked >= n + 3, asked, { timeout: 5000 });
  await settled(page, 'fr-gemini-sub-code');
  const end = await page.evaluate(inView, 'fr-gemini-sub-code');
  return { hidden: !before.seen, pressed: pressed.seen, awayHidden: !away.seen, top: end.top };
}

/* A code that comes back refused while the person has scrolled just past the line that will say so. */
async function geminiCodeRefused(page, reveal) {
  const url = 'https://example.invalid/';
  await open(page, { ...AGY_ON, [SIGNIN]: ok({ id: 'x', state: 'code', refusals: 0, url }), [`${SIGNIN}/code`]: ok({ ok: true }) }, sub, 0, reveal);
  await page.waitForSelector('#fr-gemini-sub-paste', { state: 'visible', timeout: 5000 });
  await page.fill('#fr-gemini-sub-paste', 'made-up'); await page.press('#fr-gemini-sub-paste', 'Enter');
  await setAnswer(page, SIGNIN, ok({ id: 'x', state: 'checking', step: 'code-sent' }));   // after the press: it hides the box
  await says(page, 'fr-gemini-sub-code', /Checking the code/);
  await settled(page, 'fr-gemini-sub-code');
  await page.evaluate(() => { const l = document.getElementById('fr-gemini-sub-code'); const b = document.querySelector('#firstrun .fr-body');
    b.scrollTop += l.getBoundingClientRect().top - b.getBoundingClientRect().top + 8; });   // its first line is cut by the top edge
  await setAnswer(page, SIGNIN, ok({ id: 'x', state: 'code', refusals: 1, url, because: "Antigravity did not take that code. Copy the newest code from Google's page and paste it again." }));
  await says(page, 'fr-gemini-sub-code', /did not take that code/);
  await settled(page, 'fr-gemini-sub-code');
  const got = await page.evaluate(inView, 'fr-gemini-sub-code');
  got.cursor = await page.evaluate(() => document.activeElement && document.activeElement.id);
  return got;
}

/* The sign-ins Settings shares with first-run setup: provider, answers, presses, the failed status read, its line, its words. */
const SETTINGS = [
  ['Gemini', 'google', AGY_ON, ['#acct-gemini-pick-sub', '#acct-gemini-sub-go'], SIGNIN, ok(STUCK), 'acct-gemini-sub-code', /does not recognise/],
  ['Grok', 'xai', { ...runners(true), '/api/accounts/grok/subscription/start': ok({ sessionId: 's' }) }, ['#acct-grok-pick-sub'],
    '/api/accounts/grok/subscription/status', ok({ state: 'error', error: 'the Grok sign-in did not complete' }), 'acct-grok-msg', /did not complete/],
  ['Muse', 'meta', { ...muse(true), 'POST /api/muse/signin': ok({ id: 'm', state: 'starting' }) }, ['#acct-muse-go'],
    '/api/muse/signin', ok({ id: 'm', state: 'failed', because: "Muse Code's sign-in closed before it finished" }), 'acct-muse-say', /closed before it finished/],
];
/* One of them failing: how often the page was asked to bring its line into view. guarded=false is the control. */
async function settingsFails(page, [, which, answers, presses, path, failed, id, words], guarded) {
  await page.evaluate(({ a, w, hold, on }) => {
    window.__a = a; window.__hold = hold; window.__held = [];
    if (!window.__real) window.__real = frRevealReason;
    frRevealReason = on ? window.__real : (line) => requestAnimationFrame(() => line.scrollIntoView({ block: 'nearest' }));   // eslint-disable-line no-global-assign
    AGY_INSTALLED = null; AGY_OFFERED = null; MUSE_CREATE = null;
    openAcctAdd(); acctPick(w);
  }, { a: answers, w: which, hold: path, on: guarded });
  for (const sel of presses) { await page.waitForSelector(sel, { state: 'visible', timeout: 4000 }); await page.click(sel); }
  await page.waitForFunction(() => window.__held.length >= 1, null, { timeout: 5000 });
  await page.evaluate((x) => { window.__moves = 0; document.getElementById(x).scrollIntoView = () => { window.__moves += 1; }; }, id);
  await setAnswer(page, path, failed);
  await page.evaluate(() => { window.__hold = null; window.__held.splice(0).forEach((go) => go()); });
  await says(page, id, words);
  await settled(page, id);
  return page.evaluate(() => { closeAcctAdd(); return window.__moves; });
}

/* Runs in the page before its own script: every request answered from window.__a, or held while its path is window.__hold. */
function answering(frameDelay) {
  window.__late = frameDelay;
  // The page's one-second and 1.2-second waits, shortened so every position can be tried.
  const st = window.setTimeout.bind(window); const si = window.setInterval.bind(window);
  window.setTimeout = (f, ms, ...a) => st(f, ms === 1000 ? 25 : ms, ...a);
  window.setInterval = (f, ms, ...a) => si(f, ms === 1200 || ms === 1000 ? 25 : ms, ...a);
  // Animation frames as a slow machine draws them: window.__late ms later, or, while window.__frames is a list, not at all.
  const raf = window.requestAnimationFrame.bind(window); window.__frames = null;
  window.requestAnimationFrame = (f) => {
    if (window.__frames) return window.__frames.push(f);
    return window.__late ? st(() => raf(f), window.__late) : raf(f);
  };
  window.__a = {}; window.__asked = 0; window.__hold = null; window.__held = []; window.__handed = 0;
  window.fetch = async (u, o) => {
    const path = String(u).split('?')[0]; const method = (o && o.method) || 'GET';
    if (method === 'GET' && /\/signin$/.test(path)) window.__asked += 1;
    if (method === 'GET' && path === window.__hold) { await new Promise((go) => window.__held.push(go)); window.__handed += 1; }
    const hit = window.__a[`${method} ${path}`] || window.__a[path];
    if (!hit) throw new TypeError('not answered: ' + path);
    return { ok: hit.status === 200, status: hit.status, json: async () => JSON.parse(JSON.stringify(hit.body)) };
  };
}

/* The same failure with frames that come late, then with frames that do not come until the reading is done. */
async function lateFrames(page) {
  const c = CASES.find((x) => x[0] === 'ChatGPT' && x[1] === 'a sign-in that did not finish');
  await page.evaluate(() => { window.__was = window.__late; window.__late = 150; });
  const late = await run(page, c, 0, true);
  await page.evaluate(() => { window.__late = window.__was; window.__frames = []; });
  await open(page, c[2], c[3], 0, true);
  await page.waitForFunction(() => /did not finish/.test(document.getElementById('fr-openai-msg').textContent), null, { timeout: 5000, polling: 20 });
  await page.waitForTimeout(80);
  const early = await page.evaluate(inView, 'fr-openai-msg');
  await page.evaluate(() => { const f = window.__frames; window.__frames = null; f.forEach((go) => requestAnimationFrame(go)); });
  await settled(page, 'fr-openai-msg');
  return { late, early, after: await page.evaluate(inView, 'fr-openai-msg') };
}

async function settingsArm(engine, browser) {
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 640 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(answering, FRAME_DELAY);
  await page.goto('file://' + PAGE);
  for (const c of SETTINGS) {
    const still = await settingsFails(page, c, true);
    const moves = await settingsFails(page, c, false);
    check(`${engine} Settings ${c[0]}: a sign-in that fails asks for no move`, still === 0, `${still} asked`);
    check(`${engine} Settings ${c[0]}: CONTROL: a helper that does not ask where it is would ask for one`, moves > 0, `${moves} asked`);
  }
  check(`${engine} Settings: no page errors`, !errors.length, errors.slice(0, 2).join(' | '));
  await page.close();
}

(async () => {
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    const off = {};   // area -> positions out of view with the reveal switched off
    for (const [width, height] of SIZES) {
      const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(answering, FRAME_DELAY);
      await page.goto('file://' + PAGE);
      await page.evaluate(() => { frOpen(); frGo(5); });
      await page.waitForSelector('#fr-pane-5', { state: 'visible', timeout: 5000 });
      const controlled = new Set();   // the control runs on the first failure of each area
      for (const c of CASES) {
        const control = !controlled.has(c[0]); controlled.add(c[0]);
        const missed = []; const jumped = []; const pulled = []; let asked = 0;
        for (const offset of OFFSETS[engine]) {
          const on = await run(page, c, offset, true);
          if (!on.seen) missed.push({ offset, ...on });
          if (on.stayed) { asked += on.stayed.asked; if (on.stayed.top !== 0) jumped.push({ offset, ...on.stayed }); }
          if (on.ended && (!on.ended.there || on.ended.reveals)) pulled.push({ offset, ...on.ended });
          if (control && !(await run(page, c, offset, false)).seen) off[c[0]] = (off[c[0]] || 0) + 1;
        }
        check(`${engine} ${width}x${height} ${c[0]}: ${c[1]}: the reason is in view from all ${OFFSETS[engine].length} positions`, !missed.length, missed.length ? JSON.stringify(missed) : '');
        if (c[6]) {
          check(`${engine} ${width}x${height} ${c[0]}: ${c[1]}: a person who scrolls away is left there while the page keeps asking`,
            !jumped.length && asked > 0, `asked again ${asked} times${jumped.length ? ' ' + JSON.stringify(jumped) : ''}`);
          check(`${engine} ${width}x${height} ${c[0]}: ${c[1]}: the person's own Stop brings nothing into view`, !pulled.length, pulled.length ? JSON.stringify(pulled) : '');
        }
      }
      const at = `${engine} ${width}x${height}`;
      const two = await chatgptTwoReads(page);
      check(`${at} ChatGPT: two slow reads both say it failed: in view once, then left where the person went`, two.first && two.hidden && two.late > 0 && two.top === 0, JSON.stringify(two));
      const show = await geminiShowFails(page);
      check(`${at} Gemini: a Show press that fails: in view once, then left where the person went`, show.hidden && show.pressed && show.awayHidden && show.top === 0, JSON.stringify(show));
      const refused = await geminiCodeRefused(page, true); const alone = await geminiCodeRefused(page, false);
      check(`${at} Gemini: a code refused with its line just out of view: brought back, the cursor in the box`, refused.seen && refused.cursor === 'fr-gemini-sub-paste', JSON.stringify(refused));
      check(`${at} Gemini: CONTROL: the cursor alone does not bring that line back`, !alone.seen, JSON.stringify(alone));
      if (width === 1280) {
        const f = await lateFrames(page);
        check(`${at} frames 150 ms late: the reason is in view`, f.late.seen, JSON.stringify(f.late));
        check(`${at} CONTROL: frames held back: 80 ms on, the reason reads as out of view; once they come it is in view`, !f.early.seen && f.after.seen, JSON.stringify([f.early, f.after]));
      }
      check(`${engine} ${width}x${height}: no page errors`, !errors.length, errors.slice(0, 2).join(' | '));
      await page.close();
    }
    await settingsArm(engine, browser);
    for (const area of ['ChatGPT', 'Grok', 'Gemini', 'Muse']) {
      check(`${engine} ${area}: CONTROL: without the reveal some positions hide the reason`, off[area] > 0, `${off[area] || 0} hidden`);
    }
    await browser.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
