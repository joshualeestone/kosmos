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

/* One failure from one starting position. reveal=false is the control. */
async function run(page, [, , answers, presses, id, words, asking], offset, reveal) {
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
  await page.waitForFunction(({ id: x, src, flags }) => new RegExp(src, flags).test(document.getElementById(x).textContent), { id, src: words.source, flags: words.flags }, { timeout: 5000 });
  await page.waitForTimeout(80);
  const got = await page.evaluate(inView, id);
  if (asking) {
    got.stayed = await page.evaluate(async () => {
      const body = document.querySelector('#firstrun .fr-body'); body.scrollTop = 0;
      const asked = window.__asked; await new Promise((r) => setTimeout(r, 300));
      // One stretch of reads that get no answer, then the same reason again.
      const was = window.__a; window.__a = {}; await new Promise((r) => setTimeout(r, 100));
      window.__a = was; await new Promise((r) => setTimeout(r, 200));
      return { asked: window.__asked - asked, top: body.scrollTop };
    });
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

(async () => {
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    const off = {};   // area -> positions out of view with the reveal switched off
    for (const [width, height] of SIZES) {
      const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() => {
        // The page's one-second and 1.2-second waits, shortened so every position can be tried.
        const st = window.setTimeout.bind(window); const si = window.setInterval.bind(window);
        window.setTimeout = (f, ms, ...a) => st(f, ms === 1000 ? 25 : ms, ...a);
        window.setInterval = (f, ms, ...a) => si(f, ms === 1200 || ms === 1000 ? 25 : ms, ...a);
        window.__a = {}; window.__asked = 0;
        window.fetch = async (u, o) => {
          const path = String(u).split('?')[0]; const method = (o && o.method) || 'GET';
          const hit = window.__a[`${method} ${path}`] || window.__a[path];
          if (method === 'GET' && /\/signin$/.test(path)) window.__asked += 1;
          if (!hit) throw new TypeError('not answered: ' + path);
          return { ok: hit.status === 200, status: hit.status, json: async () => JSON.parse(JSON.stringify(hit.body)) };
        };
      });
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
      check(`${engine} ${width}x${height}: no page errors`, !errors.length, errors.slice(0, 2).join(' | '));
      await page.close();
    }
    for (const area of ['ChatGPT', 'Grok', 'Gemini', 'Muse']) {
      check(`${engine} ${area}: CONTROL: without the reveal some positions hide the reason`, off[area] > 0, `${off[area] || 0} hidden`);
    }
    await browser.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
