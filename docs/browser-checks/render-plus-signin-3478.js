// Browser-check-surface: plus-si-child plus-si-childbox plus-state1 plus-state2 plus-si-owned plus-si-name-count plus-si-expired plus-si-second-lead plus-si-second-help plus-si-cancel plus-si-code-resend plus-si-code-to plus-si-email plus-si-code plus-si-second plus-si-enrol plus-si-enrol-sms plus-si-enrol-why plus-si-enrol-confirm plus-si-secret plus-si-register plus-flow plus-status otp-boxes otp-cell otp-cells otp-fit plus-si-code-change plus-si-code-late plus-si-code-join plus-si-keychanged plus-si-name-field
'use strict';
/**
 * #3478: the Kosmos+ sign-in links open the IN-APP wizard, not the web.
 *
 * The bug: `plus-signin-top` / `plus-signin-bottom` bounced to KOSMOS_SITE + '/plus'
 * (a #2625/#2626 stopgap). Josh's ask is the in-app flow. The backend (server.js
 * signin-* proxies + engine/remote.js's stage machine) was built under #3149; this
 * change wires the client. `node --test` proves the markup and the stage-routing
 * shape; only a browser proves what a person SEES: that clicking "Sign in" reveals
 * the wizard (it does not navigate away), and that the wizard walks the engine's
 * stages to a named, addressed computer.
 *
 * /api/remote is stubbed unenrolled so state 1 (and the sign-in link) is on screen;
 * the signin-* POSTs are stubbed per scenario so the same sandboxed server can be
 * driven through all three signin-verify branches (existing 2FA / enrol a 2FA /
 * straight to a session) without a real coordinator, account, email or phone.
 *
 *   node docs/browser-checks/render-plus-signin-3478.js            # headed
 *   HEADED=0 node docs/browser-checks/render-plus-signin-3478.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plussignin-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plussignin-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plussignin-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plussignin-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-plussignin-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'plussignin-shots-'));
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

// kosmos#7598: signupUrl is the account-only sign-up the code step's "Create an account" opens.
const UNENROLLED = { configured: true, on: false, ok: true, enrolled: false, email: '', status: {}, signupUrl: 'https://coordinator.kosmos.invalid/signup' };

// The three signin-verify branches, each a path -> mock response map. Every step
// returns { ok:true, stage } plus whatever fields the wizard renders for that stage.
const SCENARIOS = {
  'existing-2fa': {
    label: 'account already has a second factor (email code -> phone code -> name)',
    steps: {
      '/api/remote/signin-start': { ok: true, stage: 'code_sent' },
      '/api/remote/signin-verify': { ok: true, stage: 'second', second_kind: 'totp', sent_to: '' },   // #3796: Josh's account
      '/api/remote/signin-second': { ok: true, stage: 'session' },
      '/api/remote/signin-register': { ok: true, stage: 'registered', address: 'sunny-otter', name: 'sunny-otter', standing: 'active' },
    },
  },
  'enrol-2fa': {
    label: 'account needs a second factor (email code -> set up authenticator -> name)',
    steps: {
      '/api/remote/signin-start': { ok: true, stage: 'code_sent' },
      '/api/remote/signin-verify': { ok: true, stage: 'enrol_second_factor', sms_available: true, why_authenticator: 'An authenticator app on your phone gives a fresh code every time you sign in.' },
      '/api/remote/signin-enrol': { ok: true, stage: 'enrolment_started', kind: 'totp', secret: 'ABCD1234EFGH5678' },
      '/api/remote/signin-confirm-enrol': { ok: true, stage: 'session' },
      '/api/remote/signin-register': { ok: true, stage: 'registered', address: 'brave-finch', name: 'brave-finch', standing: 'active' },
    },
  },
  'straight-session': {
    label: 'email code lands straight on a session (no phone step -> name)',
    steps: {
      '/api/remote/signin-start': { ok: true, stage: 'code_sent' },
      '/api/remote/signin-verify': { ok: true, stage: 'session', account_address: 'quiet-heron.kosmosplus.com' },   // #3796 addendum 8: owns an address
      '/api/remote/signin-register': { ok: true, stage: 'registered', address: 'quiet-heron', name: 'quiet-heron', standing: 'active' },
    },
  },
  'enrol-2fa-sms': {
    label: 'account sets up its second factor by TEXT (email code -> text a code -> name)',
    entry: 'plus-signin-bottom',   // also exercises the foot "Already a member? Sign in" link
    smsEnrol: true,
    ownedRefusalFirst: 'calm-otter',   // #3796 addendum 8: an older coordinator refuses a different name, naming the owned one
    steps: {
      '/api/remote/signin-start': { ok: true, stage: 'code_sent' },
      '/api/remote/signin-verify': { ok: true, stage: 'enrol_second_factor', sms_available: true, why_authenticator: 'An authenticator app on your phone gives a fresh code every time you sign in.' },
      '/api/remote/signin-enrol': { ok: true, stage: 'enrolment_started', kind: 'sms', sent_to: '(•••) •••-4321' },
      '/api/remote/signin-confirm-enrol': { ok: true, stage: 'session' },
      '/api/remote/signin-register': { ok: true, stage: 'registered', address: 'calm-otter', name: 'calm-otter', standing: 'active' },
    },
  },
};

/* #3841: the wizard's separation on its real navy card, measured in the page (see the arms below). */
function WIZ_SEP() {
          const STOPS = [[27, 44, 80], [15, 29, 56]];
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const over = (c, bg) => c.rgb.map((v, i) => Math.round(v * c.a + bg[i] * (1 - c.a)));
  const lum = (rgb) => { const f = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const worst = (colors) => { let w = Infinity; for (const c of colors) { const q = parse(c); if (!q) return 0; for (const st of STOPS) w = Math.min(w, ratio(over(q, st), st)); } return w; };
  const card = document.getElementById('plus-state2');
  const fields = [...card.querySelectorAll('input.tk-inp')].map((i) => ({ id: i.id, r: worst([getComputedStyle(i).borderTopColor]) }));
  const sec = [...card.querySelectorAll('.btn:not(.uprime)')].map((b) => ({ id: b.id, r: worst([getComputedStyle(b).borderTopColor]) }));
  /* Review: the FACE and the EDGE are measured apart. Taking the better of the two let a button whose
     fill matched the card pass on its 1px edge alone. */
  const prim = [...card.querySelectorAll('.btn.uprime')].map((b) => {
    const cs = getComputedStyle(b);
    const fill = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).concat(parse(cs.backgroundColor) && parse(cs.backgroundColor).a > 0 ? [cs.backgroundColor] : []);
    return { id: b.id, r: worst(fill.length ? fill : ['rgba(0,0,0,0)']), edge: worst([cs.borderTopColor]) };
  });
  return { fields, sec, prim };
}

async function openPlusState1(page) {
  await page.route('**/api/remote', (route, req) => {
    const m = req.method();
    if (m === 'GET' || m === 'HEAD') {
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(UNENROLLED) });
    } else { route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
  });
  await page.route('**/api/remote/devices**', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ allowed: [], pending: [] }) });
  });
  await page.goto(page.__url, { waitUntil: 'networkidle' });
  if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  await page.evaluate(() => showTab('settings'));
  await page.waitForSelector('#panel-settings:not([hidden])');
  await page.click('#s-nav button[data-go="plus"]');
  await page.waitForFunction(() => {
    const s1 = document.getElementById('plus-state1');
    return s1 && s1.offsetHeight > 0;
  }, null, { timeout: 5000 });
}

// Stub the signin-* POSTs for one scenario. Unroute first: a scenario runs on its
// own page, but be explicit so a future refactor onto a shared page cannot stack
// handlers (the #1615 flake).
async function routeScenario(page, steps, ownedRefusalFirst) {
  let refused = false;
  await page.unroute('**/api/remote/signin-**');
  await page.route('**/api/remote/signin-**', (route, req) => {
    const p = new URL(req.url()).pathname;
    if (ownedRefusalFirst && p === '/api/remote/signin-register' && !refused) {
      refused = true;
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'the coordinator said no (409): your account already owns the name ' + ownedRefusalFirst + '. This Mac signs in to that name; it cannot claim a different one here.' }) });
      return;
    }
    const body = steps[p];
    if (!body) { route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'no stub for ' + p }) }); return; }
    // #5832: the engine reads enrolled from the moment a register succeeds; the /api/remote mock below keys on this.
    if (p === '/api/remote/signin-register' && body.ok) page.__registered = true;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

const visible = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  return !!(e && e.getBoundingClientRect().height > 0 && !e.hidden);
}, sel);

(async () => {
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const key of Object.keys(SCENARIOS)) {
      const sc = SCENARIOS[key];
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 }, colorScheme: 'light' });
      await page.addInitScript(() => { window.__kosmosRestartHoldMs = 0; });   // #5785: no K-loader hold on a register
      page.__url = URL;
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const regBodies = [];   // #3796 addendum 9: every register the wizard sends, including the automatic one
      page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/remote\/signin-register$/.test(r.url())) regBodies.push(r.postDataJSON()); });
      if (key === 'existing-2fa') await page.clock.install();   // #6313: the "nothing yet" line waits a minute
      await openPlusState1(page);
      await routeScenario(page, sc.steps, sc.ownedRefusalFirst);

      // Before the click: state 1 is on screen and the wizard is NOT. The click must
      // NOT navigate away (the whole bug was that it did).
      const beforeUrl = page.url();
      chk(await visible(page, '#plus-state1'), `[${key}] state 1 is on screen before the click`);
      chk(!(await visible(page, '#plus-si-email')), `[${key}] the wizard email step is hidden before the click`);

      const entry = sc.entry || 'plus-signin-top';
      await page.click('#' + entry);
      await page.waitForTimeout(300);  // give a real navigation a beat to begin, then assert none did
      chk(page.url() === beforeUrl, `[${key}] the #${entry} sign-in link did NOT navigate away`, page.url());
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      chk(!(await visible(page, '#plus-state1')), `[${key}] state 1 gives way to the wizard on the sign-in click`);
      // kosmos#6873 + #7974: the email step offers the child-account advice as one closed line ("Setting up a child's
      // computer?"), so a person setting up a work computer is not handed it; pressing the line shows #6873's words, and
      // only then do they describe the email box.
      // A missing line reads as '' and fails below, rather than timing out and ending the run.
      const childLine = await page.$eval('#plus-si-childbox > summary', (e) => e.textContent.trim()).catch(() => '');
      chk(await visible(page, '#plus-si-childbox > summary') && childLine === "Setting up a child's computer?"
          // page.isVisible, not visible(): inside a closed <details> the advice still measures 18px tall in Chromium
          // although nothing is drawn (checkVisibility() says false), so a height test would call it shown.
          && !(await page.isVisible('#plus-si-child'))
          && (await page.getAttribute('#plus-signin-email', 'aria-describedby')) === null,
        `[${key}] kosmos#7974: the child-account advice is one closed line, and describes nothing while closed`, childLine);
      await page.click('#plus-si-childbox > summary', { timeout: 3000 }).catch(() => {});
      await page.waitForSelector('#plus-si-child', { state: 'visible', timeout: 3000 }).catch(() => {});
      // The toggle event comes a moment after the press, so wait for the description rather than read it at once.
      await page.waitForFunction(() => document.getElementById('plus-signin-email').getAttribute('aria-describedby') === 'plus-si-child', null, { timeout: 3000 }).catch(() => {});
      const child = (await page.textContent('#plus-si-child')).trim();
      chk(await page.isVisible('#plus-si-child')
          && child.startsWith("Sign in with your child's account, not with the address you sign in with yourself")
          && child.includes('For a child under 13, use an account you make for them, at an email address you read')
          && (await page.getAttribute('#plus-signin-email', 'aria-describedby')) === 'plus-si-child',
        `[${key}] kosmos#6873: pressed, it says a child's computer signs in with the child's account, and describes the box`, child);
      await page.click('#plus-si-childbox > summary', { timeout: 3000 }).catch(() => {});
      await page.waitForFunction(() => !(document.getElementById('plus-si-childbox') || {}).open
        && document.getElementById('plus-signin-email').getAttribute('aria-describedby') === null, null, { timeout: 3000 }).catch(() => {});
      chk(!(await page.isVisible('#plus-si-child')) && (await page.getAttribute('#plus-signin-email', 'aria-describedby')) === null,
        `[${key}] kosmos#7974: pressed again, it closes and no longer describes the box`);

      // #12/#13 (once, on the first scenario): "Sign out" (#3796, was "Not now") hides the wizard
      // synchronously and returns to the marketing state, re-entering starts from a cleared field
      // rather than a stale one, and (#3796) it tells the engine to drop the held sign-in.
      if (key === 'existing-2fa') {
        await page.fill('#plus-signin-email', 'stale@example.com');
        // kosmos#7974 review 2: open the child-account line before signing out, to see it come back closed.
        await page.click('#plus-si-childbox > summary', { timeout: 3000 }).catch(() => {});
        await page.waitForSelector('#plus-si-child', { state: 'visible', timeout: 3000 }).catch(() => {});
        chk((await page.textContent('#plus-si-cancel')).trim() === 'Cancel', `[${key}] #3796 addendum 4: on the email step (nothing started) the way out reads "Cancel"`, await page.textContent('#plus-si-cancel'));
        const cancelPost = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/remote\/signin-cancel$/.test(r.url()), { timeout: 3000 }).then(() => true, () => false);
        await page.click('#plus-si-cancel');
        chk(await cancelPost, `[${key}] #3796 "Sign out" asks the engine to drop the held sign-in (POST signin-cancel)`);
        chk(await visible(page, '#plus-state1'), `[${key}] "Sign out" returns to the marketing state`);
        chk(!(await visible(page, '#plus-si-email')), `[${key}] "Sign out" hides the wizard`);
        await page.click('#' + entry);
        await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
        const stale = await page.inputValue('#plus-signin-email');
        chk(stale === '', `[${key}] re-entering the wizard clears the stale field`, JSON.stringify(stale));
        await page.waitForFunction(() => document.getElementById('plus-signin-email').getAttribute('aria-describedby') === null, null, { timeout: 3000 }).catch(() => {});
        chk(!(await page.isVisible('#plus-si-child')) && (await page.getAttribute('#plus-signin-email', 'aria-describedby')) === null,
          `[${key}] kosmos#7974: re-entering the wizard shows the child-account line closed again, describing nothing`);
      }

      // #3796 (Josh, 14:00): the email step's copy, a 75% field, and the card centred vertically.
      // Josh, 2026-09-29 ("center that login vertically between the pill buttons"): with the nav beside
      // the section, the card's middle is level with the pill column's middle (first pill's top to last
      // pill's bottom). Below 56rem the nav stacks above, and the #3796 rule holds there: the card is
      // centred in the room from the section's top to the window's foot (less plusSiMeasure's 32px).
      const centred = () => page.evaluate(() => {
        const pills = [...document.querySelectorAll('#s-nav button')].filter((b) => b.getBoundingClientRect().height > 0);
        const navMid = (pills[0].getBoundingClientRect().top + pills[pills.length - 1].getBoundingClientRect().bottom) / 2;
        const sec = document.getElementById('s-sec-plus').getBoundingClientRect();
        const c = document.getElementById('plus-state2').getBoundingClientRect();
        const stars = document.getElementById('plus-stars').getBoundingClientRect();
        return { delta: Math.round((c.top + c.bottom) / 2 - navMid), cardTop: Math.round(c.top), navTop: Math.round(pills[0].getBoundingClientRect().top),
          cardH: Math.round(c.height), navH: Math.round(pills[pills.length - 1].getBoundingClientRect().bottom - pills[0].getBoundingClientRect().top),
          above: Math.round(c.top - sec.top), below: Math.round(innerHeight - 32 - c.bottom), starsFoot: Math.round(innerHeight - 32 - stars.bottom) };
      });
      const onPills = (g) => Math.abs(g.delta) <= 3 && g.cardTop > g.navTop && Math.abs(g.starsFoot) <= 2;
      if (key === 'existing-2fa') {
        const e = await page.evaluate(() => {
          const card = document.getElementById('plus-state2'); const cs = getComputedStyle(card);
          const inner = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          return { h: card.querySelector('h3').textContent.trim(), label: document.querySelector('label[for="plus-signin-email"]').textContent.trim(),
            ratio: document.getElementById('plus-signin-email').getBoundingClientRect().width / inner,
            gone: !card.textContent.includes('You have Kosmos+') };
        });
        chk(e.h === 'Sign in to activate Kosmos+', `[${key}] #3796 the heading is "Sign in to activate Kosmos+"`, e.h);
        chk(e.label === 'Enter your Kosmos+ account email address', `[${key}] #3796 the email label`, e.label);
        chk(e.gone, `[${key}] #3796 the "You have Kosmos+..." line is gone`);
        chk(e.ratio > 0.7 && e.ratio < 0.8, `[${key}] #3796 the email field is about 75% of the card`, e.ratio.toFixed(3));
        const g = await centred();
        chk(onPills(g), `[${key}] 09-29 the email step's card is centred on the pill column, the star field still reaches the foot`, JSON.stringify(g));
        const vp = page.viewportSize();
        const themeWas = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
        for (const [w, h] of [[1280, 720], [1440, 900]]) {
          await page.setViewportSize({ width: w, height: h });
          for (const theme of ['light', 'dark']) {
            await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
            await page.waitForTimeout(150);
            const s = await centred();
            chk(onPills(s), `[${key}] 09-29 the card is centred on the pill column at ${w}x${h} (${theme})`, JSON.stringify(s));
          }
        }
        await page.evaluate((v) => { if (v === null) document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', v); }, themeWas);
        // Narrow (nav stacked above): unchanged, the #3796 centring in the room below.
        await page.setViewportSize({ width: 800, height: 900 });
        await page.waitForTimeout(200);
        const n = await centred();
        chk(n.above > 40 && Math.abs(n.above - n.below) <= 4, `[${key}] #3796 with the nav stacked above (800px) the card is still centred in the room below`, JSON.stringify(n));
        // A card taller than the pill column starts level with the column's top, and a short window scrolls to its foot.
        await page.setViewportSize({ width: 1280, height: 400 });
        await page.evaluate(() => { const p = document.createElement('p'); p.dataset.tallProbe = '1'; p.style.height = '600px'; document.getElementById('plus-si-email').appendChild(p); });
        await page.waitForTimeout(200);
        const t = await centred();
        const foot = await page.evaluate(() => { const card = document.getElementById('plus-state2'); card.scrollIntoView({ block: 'end' }); const r = card.getBoundingClientRect(); return { bottom: Math.round(r.bottom), vh: innerHeight }; });
        chk(t.cardH > t.navH && t.cardTop === t.navTop && foot.bottom <= foot.vh, `[${key}] 09-29 a card taller than the column starts at its top and scrolls into full view, never clipped`, JSON.stringify({ t, foot }));
        await page.evaluate(() => { document.querySelector('p[data-tall-probe]').remove(); scrollTo(0, 0); });
        await page.setViewportSize(vp);
        await page.waitForTimeout(200);
      }

      // Step: email -> code.
      await page.fill('#plus-signin-email', 'you@example.com');
      // #3596 (Josh, 0.6.91 QA): every Kosmos+ pane input (the wizard and the enrol flow) is
      // #14161a on #ffffff in both themes (the Kosmos+ skin once made typed text
      // white-on-white), and the button row sits a gap below the email field.
      // Scenario-independent, so once (like "Not now" above).
      const themeBefore = key === 'existing-2fa' ? await page.evaluate(() => document.documentElement.getAttribute('data-theme')) : null;
      for (const theme of key === 'existing-2fa' ? ['light', 'dark'] : []) {
        /* #3796 (Josh, 13:57): the WIZARD's fields are now the site's dark field ("not a white slab on
           navy"), light ink on #16223e. The connected flow's white enrol fields (#plus-flow) were removed
           in #4698 (they could never show), so every Kosmos+ input is now a wizard field. Either way the
           typed text is readable in both themes, which is what #3596 guarded. */
        const r = await page.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
          const inputs = [...document.querySelectorAll('#s-sec-plus input.tk-inp')];
          const WANT = (i) => (i.closest('#plus-state2') || i.closest('#plus-org')) ? 'rgb(230, 235, 247) on rgb(22, 34, 62)' : 'rgb(20, 22, 26) on rgb(255, 255, 255)';
          const f = document.getElementById('plus-signin-email').getBoundingClientRect();
          const btn = document.getElementById('plus-signin-code').getBoundingClientRect();
          const probe = document.getElementById('plus-signin-email');
          probe.classList.add('bad');
          const badBorder = getComputedStyle(probe).borderTopColor;
          probe.classList.remove('bad');
          const okBorder = getComputedStyle(probe).borderTopColor;
          return { gap: btn.top - f.bottom, n: inputs.length, badBorder, okBorder,
            wiz: inputs.filter((i) => i.closest('#plus-state2')).length, org: inputs.filter((i) => i.closest('#plus-org')).length,
            /* #3942: a code field is transparent over its six boxes, so what the digits sit on is the
               boxes' fill: read that, not the input's own (now see-through) background. */
            bad: inputs.map((i) => { const c = getComputedStyle(i); const boxed = i.closest('.otp-boxes');
              const under = boxed ? getComputedStyle(boxed.querySelector('.otp-cell')).backgroundColor : c.backgroundColor;
              return { id: i.id, raw: c.color + ' on ' + under, want: WANT(i) }; })
              .filter((x) => x.raw !== x.want).map((x) => x.id + ': ' + x.raw) };
        }, theme);
        chk(r.n === 11, `[${key}] #3596 CONTROL: the Kosmos+ pane's 11 inputs were found (${theme})`, String(r.n));
        chk(r.badBorder !== r.okBorder, `[${key}] #3596 a field marked .bad still shows the error border (${theme})`, r.badBorder + ' vs ' + r.okBorder);
        chk(r.wiz === 10 && r.org === 1 && r.n - r.wiz - r.org === 0, `[${key}] #3796 CONTROL: 10 inputs are the wizard's (#5628 added the company sign-in's name and second-step code, #5995 the name for this computer) and 1 the company join code (#5531); the enrol flow's went in #4698 (${theme})`, r.wiz + '/' + r.org + '/' + (r.n - r.wiz - r.org));
        chk(r.bad.length === 0, `[${key}] #3596/#3796 wizard inputs are light on #16223e (${theme})`, r.bad.join(' | '));
        chk(r.gap >= 8, `[${key}] #3596 a gap separates the email field from "Email me a code" (${theme})`, String(r.gap));
        /* #3841 (plus-rf-3796's review): render-fields cannot measure the wizard on its real ground (the navy
           card is scoped to body.plus-active and paints a gradient), so THIS check measures separation there:
           each wizard field's border, the secondary button's stroke, and every primary button's fill and edge,
           composited over BOTH of the card's gradient stops (#1b2c50, #0f1d38), at least 1.1:1 (render-fields'
           bar). A restyle that sets any of them to the card's own colour turns this red. */
        const sep = await page.evaluate(WIZ_SEP);
        const low = (xs) => xs.filter((x) => !(x.r >= 1.1)).map((x) => x.id + '=' + (x.r || 0).toFixed(2));
        chk(sep.fields.length === 10 && low(sep.fields).length === 0, `[${key}] #3841 every wizard field's border separates it from the navy card (${theme})`, sep.fields.length + ' ' + low(sep.fields).join(' '));
        chk(sep.sec.length >= 1 && low(sep.sec).length === 0, `[${key}] #3841 the secondary button's stroke separates it from the navy card (${theme})`, sep.sec.map((x) => x.id + '=' + x.r.toFixed(2)).join(' '));
        // The card named seven; addenda 4 and 9 added Start over (timed out) and Done (the landing). Every one counts.
        const named = ['plus-signin-code', 'plus-si-code-go', 'plus-si-second-go', 'plus-si-enrol-totp', 'plus-si-phone-go', 'plus-si-enrol-confirm-go', 'plus-si-register-go'];
        const primIds = sep.prim.map((x) => x.id);
        chk(named.every((id) => primIds.includes(id)) && low(sep.prim).length === 0, `[${key}] #3841 every primary button's FACE stands off the navy card (${theme})`, primIds.length + ' ' + low(sep.prim).join(' '));
        const lowEdge = sep.prim.filter((x) => !(x.edge >= 1.1)).map((x) => x.id + '=' + (x.edge || 0).toFixed(2));
        chk(lowEdge.length === 0, `[${key}] #3841 every primary button's edge stands off the navy card (${theme})`, lowEdge.join(' '));
      }
      if (key === 'existing-2fa') {
        await page.evaluate((v) => { if (v === null) document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', v); }, themeBefore);
      }
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      chk(true, `[${key}] email step advances to the code step`);
      if (key === 'existing-2fa') {
        // #3796 (Josh, 13:57): one short line, a compact six-digit field, a blue Verify, resend as a link.
        const c = await page.evaluate(() => {
          const inp = document.getElementById('plus-si-code-in'); const cs = getComputedStyle(inp);
          const go = getComputedStyle(document.getElementById('plus-si-code-go'));
          const rs = document.getElementById('plus-si-code-resend');
          const cells = Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).map((x) => x.getBoundingClientRect());
          return { lead: document.querySelector('#plus-si-code .plus-si-lead').textContent.trim(),
            cells: cells.length, cellW: Math.min(...cells.map((r) => r.width)), cellH: Math.min(...cells.map((r) => r.height)),
            hidden: (document.querySelector('#plus-si-code .otp-cells') || { getAttribute: () => null }).getAttribute('aria-hidden'), fontPx: parseFloat(cs.fontSize),
            on: Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).findIndex((x) => x.classList.contains('on')),
            mono: /mono|menlo/i.test(cs.fontFamily), otp: inp.getAttribute('autocomplete'), mode: inp.getAttribute('inputmode'),
            goBg: go.backgroundImage + ' ' + go.backgroundColor, rsTag: rs.tagName, rsText: rs.textContent.trim(),
            labelShown: document.querySelector('label[for="plus-si-code-in"]').getBoundingClientRect().width > 1 };
        });
        chk(c.lead === 'If this address has a Kosmos+ account, a code is on its way. It works for 10 minutes.', `[${key}] #6313 the code step claims only what the board knows (the coordinator answers the same for an address with no account) and how long the code works`, c.lead);
        {
          // #6313: the address on its own line, big enough to catch a typo, with a one-press way back to fix it.
          const a = await page.evaluate(() => {
            const b = document.querySelector('#plus-si-code .plus-si-addr b');
            const lead = document.querySelector('#plus-si-code .plus-si-lead');
            const late = document.getElementById('plus-si-code-late');
            return { addr: b ? b.textContent.trim() : null, px: b ? parseFloat(getComputedStyle(b).fontSize) : 0,
              leadPx: parseFloat(getComputedStyle(lead).fontSize), change: (document.getElementById('plus-si-code-change') || {}).textContent,
              lateHidden: !!late && late.textContent.trim() === '' && late.getAttribute('aria-live') === 'polite' };
          });
          chk(a.addr === 'you@example.com' && a.px > a.leadPx, `[${key}] #6313 the address stands on its own line, larger than the line above it`, JSON.stringify(a));
          chk(a.change === 'Wrong address? Change it' && a.lateHidden, `[${key}] #6313 a way back to fix the address, and no "nothing yet" line before a minute has passed`, JSON.stringify(a));
          await page.clock.fastForward('01:01');
          const late = await page.evaluate(() => { const l = document.getElementById('plus-si-code-late'); const j = document.getElementById('plus-si-code-join');
            const site = document.getElementById('plus-site-link');
            return { shown: !!l && l.textContent.trim() !== '', text: l ? l.textContent.replace(/\s+/g, ' ').trim() : '', join: j ? j.href : null,
              site: site ? site.href : null, page: location.href.split('#')[0] }; });
          chk(late.shown && /Check the address above/.test(late.text) && !!late.join && late.join.split('#')[0] !== late.page,
            `[${key}] #6313 after a minute with nothing typed, the step says to check the address and offers to create an account`, JSON.stringify(late));
          // kosmos#7598: the account-only sign-up, not the pricing page, and a company member is told not to pay.
          chk(late.join === UNENROLLED.signupUrl && late.join !== late.site
            && /New to Kosmos\+\? Create an account\. Joining your company\? Stop before paying: your company's plan already covers you\.$/.test(late.text),
            `[${key}] #7598 "Create an account" opens the account-only sign-up (not the pricing page) and says a company member stops before paying`, JSON.stringify(late));
          await page.fill('#plus-si-code-in', '4');
          chk(await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim() === ''), `[${key}] #6313 typing the code takes the "nothing yet" line away`, 'still shown while typing');
          await page.fill('#plus-si-code-in', '');
          await page.click('#plus-si-code-change');
          await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
          const kept = await page.inputValue('#plus-signin-email');
          chk(kept === 'you@example.com', `[${key}] #6313 Change it goes back to the email step with the address kept for editing`, kept);
          await page.click('#plus-signin-code');
          await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
          chk(await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim() === ''), `[${key}] #6313 a new request starts the minute again`, 'late line still shown');
          // A digit typed: the minute passes and the line stays away (the person has the code).
          await page.fill('#plus-si-code-in', '1');
          await page.clock.fastForward('01:01');
          chk(await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim() === ''), `[${key}] #6313 with a digit typed, the minute passes without the "nothing yet" line`, 'shown with a digit typed');
          // Each request arms its own minute and cancels the one before: an ask, 30 s, start over and ask again, then 31 s
          // (the OLD minute would have ended here) must show nothing; 30 s more (the new minute ends) shows the line.
          await page.fill('#plus-si-code-in', '');
          await page.click('#plus-si-code-change');
          await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
          await page.click('#plus-signin-code');
          await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
          await page.clock.fastForward('00:30');
          await page.click('#plus-si-code-change');
          await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
          await page.click('#plus-signin-code');
          await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
          await page.clock.fastForward('00:31');
          const oldEnd = await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim());
          await page.clock.fastForward('00:30');
          const full = await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim());
          chk(oldEnd === '' && /Check the address above/.test(full), `[${key}] #6313 a new request cancels the minute still running from the last one, and shows the line only when its own minute ends`, JSON.stringify({ oldEnd, full }));
          // Send again stays on the code step, so only the new ask itself can cancel the running minute: Send again, 30 s,
          // Send again, 31 s (the earlier minute's end) shows nothing; 30 s more shows the line.
          await page.click('#plus-si-code-resend');
          await page.waitForFunction(() => /another code/.test(document.getElementById('plus-signin-msg').textContent), null, { timeout: 5000 }).catch(() => {});
          await page.clock.fastForward('00:30');
          await page.evaluate(() => { document.getElementById('plus-signin-msg').textContent = ''; });
          await page.click('#plus-si-code-resend');
          await page.waitForFunction(() => /another code/.test(document.getElementById('plus-signin-msg').textContent), null, { timeout: 5000 }).catch(() => {});
          await page.clock.fastForward('00:31');
          const rsOld = await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim());
          await page.clock.fastForward('00:30');
          const rsNew = await page.evaluate(() => document.getElementById('plus-si-code-late').textContent.trim());
          chk(rsOld === '' && /Check the address above/.test(rsNew), `[${key}] #6313 Send again cancels the running minute and starts its own (it never leaves the code step)`, JSON.stringify({ rsOld, rsNew }));
          // The scenario goes on from here: the clock jumps above are safe because nothing else is in flight on this step.
          // The line is taken away again so the layout checks below measure the step as it first opens.
          await page.evaluate(() => plusSiCodeLateReset());
          await page.fill('#plus-si-code-in', '');
        }
        chk((await page.textContent('#plus-si-cancel')).trim() === 'Start over', `[${key}] #3796 addendum 4: while a sign-in is in progress the way out reads "Start over"`, await page.textContent('#plus-si-cancel'));
        // #3942 (Josh, 2026-09-26) replaces #3796's compact field: one big box per digit.
        chk(c.cells === 6 && c.cellW >= 40 && c.cellH >= 48 && c.fontPx >= 26 && c.mono && c.hidden === 'true',
          `[${key}] #3942 the code is six big boxes (drawn for the eye, hidden from a screen reader), with big digits`, JSON.stringify(c));
        chk(c.on === 0, `[${key}] #3942 the first box is outlined while the field has focus`, String(c.on));
        /* Round 3 review (measured): below 40rem a settings-wide rule set inputs to 16px and pulled
           the digits off their boxes. At 520px wide the digits must keep the boxes' size. */
        const wide = page.viewportSize();
        await page.setViewportSize({ width: 520, height: wide.height });
        await page.waitForTimeout(200);
        const narrow = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); const b = i.closest('.otp-boxes');
          return { input: parseFloat(getComputedStyle(i).fontSize), row: parseFloat(getComputedStyle(b).fontSize) }; });
        await page.setViewportSize(wide);
        await page.waitForTimeout(200);
        chk(narrow.input === narrow.row && narrow.input >= 18, `[${key}] #3942 on a narrow window the digits keep the boxes' size (no settings-wide 16px)`, JSON.stringify(narrow));
        /* Round 5 review (measured): at phone width a settings-wide min-height: 44px made the input
           taller than the boxes, so the digits sat low. And at a 150% text size the 18px floor pushed
           the row out of its card. The input must be the row's height, and the row inside its card. */
        const fits = async (w, pct) => {
          await page.setViewportSize({ width: w, height: wide.height });
          await page.evaluate((p) => { document.documentElement.style.fontSize = p; }, pct);
          await page.waitForTimeout(200);
          return page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); const b = i.closest('.otp-boxes'); const f = b.parentElement.getBoundingClientRect(); const r = b.getBoundingClientRect();
            return { inH: Math.round(i.getBoundingClientRect().height), rowH: Math.round(r.height), inside: r.left >= f.left - 1 && r.right <= f.right + 1, font: parseFloat(getComputedStyle(b).fontSize) }; });
        };
        const at320 = await fits(320, '');
        const big = await fits(390, '150%');
        await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
        await page.setViewportSize(wide);
        await page.waitForTimeout(200);
        chk(at320.inH === at320.rowH && at320.inside, `[${key}] #3942 at 320px the input is exactly the boxes' height (digits centred) and the row fits`, JSON.stringify(at320));
        chk(big.inside && big.inH === big.rowH, `[${key}] #3942 with a 150% text size the row still fits its card`, JSON.stringify(big));
        /* High-contrast (forced colours) strips the box-shadow outline: the current box keeps a thick
           system-colour edge instead, and the other boxes keep their thin one. */
        await page.emulateMedia({ forcedColors: 'active' });
        const hc = await page.evaluate(() => Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).map((c) => ({ on: c.classList.contains('on'), w: getComputedStyle(c).borderTopWidth, st: getComputedStyle(c).borderTopStyle })));
        await page.emulateMedia({ forcedColors: 'none' });
        chk(hc.length === 6 && hc.filter((c) => c.on).length === 1 && hc.every((c) => c.st === 'solid') && hc.find((c) => c.on).w === '3px' && hc.filter((c) => !c.on).every((c) => c.w === '1px'),
          `[${key}] #3942 in high-contrast mode the current box has a thick edge, the others a thin one`, JSON.stringify(hc));
        chk(c.otp === 'one-time-code' && c.mode === 'numeric', `[${key}] #3796 the code field offers one-time-code autofill and a number pad`);
        chk(/58, 104, 216|47, 87, 196/.test(c.goBg) && !/227, 179, 65|245, 197/.test(c.goBg), `[${key}] #3796 Verify is Kosmos+ blue, not gold`, c.goBg);
        chk(c.rsTag === 'A' && c.rsText === 'Send again', `[${key}] #3796 resend is a small "Send again" link`, c.rsTag + ' ' + c.rsText);
        chk(!c.labelShown, `[${key}] #3796 the "code from the email" label is for screen readers only`);
        const g = await centred();
        chk(onPills(g), `[${key}] 09-29 the code step's card is centred on the pill column`, JSON.stringify(g));
      }

      // Step: email code -> the branch signin-verify chose. #3942: the sixth digit submits by itself,
      // so no click: reaching the next step below IS the auto-submit. The first scenario PASTES the
      // code with a space in it, as it arrives from an email, and counts the verify requests.
      if (key === 'existing-2fa') {
        let verifies = 0;
        const count = (r) => { if (r.method() === 'POST' && /\/api\/remote\/signin-verify$/.test(r.url())) verifies += 1; };
        page.on('request', count);
        await page.focus('#plus-si-code-in');
        await page.keyboard.insertText('123 45');
        const part = await page.evaluate(() => { const box = document.querySelector('#plus-si-code .otp-boxes');
          if (!box) return { v: document.getElementById('plus-si-code-in').value, on: -1, scroll: null, shift: null, boxes: false };   // a red, not a throw
          return { v: document.getElementById('plus-si-code-in').value,
            on: Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).findIndex((x) => x.classList.contains('on')),
            scroll: box.scrollLeft + document.getElementById('plus-si-code-in').scrollLeft, shift: Math.round(box.querySelector('.otp-cell').getBoundingClientRect().left - box.getBoundingClientRect().left) }; });
        chk(part.v === '12345' && part.on === 5 && verifies === 0, `[${key}] #3942 five digits fill five boxes, outline the sixth, and do not submit yet`, JSON.stringify({ part, verifies }));
        chk(part.scroll === 0 && part.shift === 0, `[${key}] #3942 typing never scrolls the boxes sideways (the first box stays whole)`, JSON.stringify(part));
        await page.screenshot({ path: path.join(OUT, `${key}-code-boxes-3942.png`) });
        await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = ''; i.dispatchEvent(new Event('input')); });
        await page.keyboard.insertText('123 456');   // text arriving at once, space and all (no paste event: the beforeinput path)
        await page.waitForTimeout(300);
        chk(verifies === 1, `[${key}] #3942 "123 456" arriving at once (not a paste event) fills every box and submits exactly once`, String(verifies));
        page.off('request', count);
      } else {
        await page.fill('#plus-si-code-in', '123456');
      }

      const verifyStage = sc.steps['/api/remote/signin-verify'].stage;
      if (verifyStage === 'second') {
        await page.waitForSelector('#plus-si-second', { state: 'visible', timeout: 5000 });
        chk(true, `[${key}] verify -> the phone-code step is shown`);
        // #3796 addendum 3: an authenticator-only account is told about its authenticator, never a text,
        // and "Can't get a code?" opens the recovery line rather than dead-ending.
        const lead = (await page.textContent('#plus-si-second-lead')).trim();
        chk(lead === 'Enter the 6-digit code from your authenticator app.' && !/text/i.test(lead), `[${key}] #3796 the second step names the account's authenticator, not a text`, JSON.stringify(lead));
        chk(!(await visible(page, '#plus-si-second-recover')), `[${key}] #3796 CONTROL: the recovery line starts hidden`);
        await page.click('#plus-si-second-help');
        const rec = (await page.textContent('#plus-si-second-recover')).trim();
        chk((await visible(page, '#plus-si-second-recover')) && /Lost your phone\?/.test(rec), `[${key}] #3796 "Can't get a code?" opens the recovery path`, JSON.stringify(rec));
        await page.fill('#plus-si-second-in', '654321');   // #3942: auto-submits
      } else if (verifyStage === 'enrol_second_factor') {
        await page.waitForSelector('#plus-si-enrol', { state: 'visible', timeout: 5000 });
        chk(await visible(page, '#plus-si-enrol-sms'), `[${key}] verify -> set-up step offers text when sms_available`);
        const why = await page.textContent('#plus-si-enrol-why');
        chk(!!(why && why.trim()), `[${key}] the why-authenticator copy is rendered`, JSON.stringify(why));
        if (sc.smsEnrol) {
          // The text path: reveal the phone field, submit it, and confirm the code went to
          // the masked number the coordinator reports (exercises plusSiStage's non-totp lead
          // branch and the phone-go handler, which the totp path never touches).
          await page.click('#plus-si-enrol-sms');
          await page.waitForSelector('#plus-si-phone-field', { state: 'visible', timeout: 5000 });
          await page.fill('#plus-si-phone', '+15555550123');
          await page.click('#plus-si-phone-go');
          await page.waitForSelector('#plus-si-enrol-confirm', { state: 'visible', timeout: 5000 });
          const lead = await page.textContent('#plus-si-enrol-lead');
          const sentTo = sc.steps['/api/remote/signin-enrol'].sent_to;
          chk(!!(lead && lead.includes(sentTo)), `[${key}] the texted-code lead names the masked number`, JSON.stringify(lead));
          chk(!(await visible(page, '#plus-si-secret-field')), `[${key}] the authenticator key field is hidden on the text path`);
        } else {
          await page.click('#plus-si-enrol-totp');
          await page.waitForSelector('#plus-si-enrol-confirm', { state: 'visible', timeout: 5000 });
          const secret = await page.inputValue('#plus-si-secret');
          chk(secret === 'ABCD1234EFGH5678', `[${key}] the authenticator key is shown to type in`, JSON.stringify(secret));
        }
        await page.fill('#plus-si-enrol-code', '111222');   // #3942: auto-submits
      }

      // Step: session -> name -> hand off to the connected flow.
      /* #3796 addendum 9 (Josh's ruling): the landing, shared by the two owned-address paths. */
      const landed = async (addr, why) => {
        /* #5787 (Josh, 2026-10-10 14:15: "we just combine these pages so you just land here after logging in"): there
           is no "You're signed in" landing any more. An owned address is registered by the wizard itself and the
           sign-in ends like a typed one: "Signed in. Connecting this computer to Kosmos+." and no name step. */
        await page.waitForFunction(() => /Signed in\. Connecting this computer to Kosmos\+\./.test(document.getElementById('plus-signin-msg').textContent), null, { timeout: 5000 });
        const d = await page.evaluate(() => ({ landing: !!document.getElementById('plus-si-done'), nameShown: (() => { const f = document.getElementById('plus-si-name-field'); return !!(f && !f.hidden && f.getBoundingClientRect().height > 0); })(), msg: document.getElementById('plus-signin-msg').textContent }));
        chk(!d.landing && !d.nameShown && !/409|said no/.test(d.msg), `[${key}] #3796 addendum 9 and #5787: ${why} registers ${addr} by itself and goes on to connect, with no landing card`, JSON.stringify(d));
      };
      if (key === 'straight-session') {
        await landed('quiet-heron.kosmosplus.com', 'an account with an address skips the address step and');
        chk(regBodies.length === 1 && regBodies[0].name === 'quiet-heron', `[${key}] #3796 addendum 9: it registers the account's own name by itself, once`, JSON.stringify(regBodies));
      } else {
        await page.waitForSelector('#plus-si-register', { state: 'visible', timeout: 5000 });
        chk(true, `[${key}] the flow reaches the name step (a session)`);
        chk((await page.textContent('#plus-si-cancel')).trim() === 'Sign out', `[${key}] #3796 addendum 4: once the sign-in has finished (a held session) the way out reads "Sign out"`, await page.textContent('#plus-si-cancel'));
      }
      // The engine writes this computer's state dir SYNCHRONOUSLY before answering register,
      // so the machine reads enrolled immediately after. /api/remote reads enrolled from the
      // register on (#5832: not before it), so the post-register paintPlus() exercises the REAL end state:
      // the connected flow with the address. Leaving the mock permanently unenrolled (the
      // earlier shape) let a "done panel" assertion pass precisely because it never drove the
      // repaint the wizard actually performs -- false coverage of the one step most likely to
      // regress. status.state:'up' so the flow's status line renders the address now.
      const wantAddr = sc.steps['/api/remote/signin-register'].address;
      /* #5832: KOSMOS_BC_CPU_THROTTLE=<n> slows this page's CPU n times (Chrome's own throttle) from here to the end of
         the scenario: the slow-runner case that made [existing-2fa] flake on CI, aimed at the stretch between the
         /api/remote mock below and the "Finish signing in" click. Off unless set; it is the control for the fix. */
      if (Number(process.env.KOSMOS_BC_CPU_THROTTLE) > 1) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.KOSMOS_BC_CPU_THROTTLE) });
      }
      /* #5832: enrolled only once a register has SUCCEEDED, as the engine does. Flipping the mock before the click let
         the page's own 5 s paintPlus tick read enrolled while the name step was still up; paintPlus then (correctly)
         hid the wizard, and on a slow runner the "Finish signing in" click timed out on an invisible button. Before a
         successful register (the scenario's register mock sets page.__registered; a register that ran by itself before
         this point counts, a refused one does not) this handler falls back to the scenario's own /api/remote mock. */
      await page.route('**/api/remote', (route, req) => {
        const m = req.method();
        if (!page.__registered) { route.fallback(); return; }
        if (m === 'GET' || m === 'HEAD') {
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com',
            status: { state: 'up', address: wantAddr } }) });
        } else { route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
      });
      if (key === 'existing-2fa') {
        /* #3796 addenda 5 and 6 (Josh typed "MacbookPro..." and was refused for capitals): the name is cleaned
           as typed, and the cleaned name is what the register request carries. */
        // #3842: the chooser arrives with a private suggestion that can be saved as is, and says so.
        const sug = await page.evaluate(() => ({ v: document.getElementById('plus-si-name').value, note: !document.getElementById('plus-si-name-suggested').hidden, save: !document.getElementById('plus-si-register-go').disabled }));
        chk(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/.test(sug.v) && sug.note && sug.save, `[${key}] #3842 the address chooser arrives with a private suggestion`, JSON.stringify(sug));
        // kosmos#10715: the button under the address field touched it.
        const gap = await page.evaluate(() => document.getElementById('plus-si-register-go').getBoundingClientRect().top - document.getElementById('plus-si-name').getBoundingClientRect().bottom);
        chk(gap >= 10 && gap <= 24, `[${key}] #10715: Finish signing in has room under the address field`, String(gap));
        // CONTROL: with the field hidden (checking addresses, connecting, the bought list) the row adds no space of its own.
        const bare = await page.evaluate(() => { const f = document.getElementById('plus-si-name-field'); const was = f.hidden; f.hidden = true;
          const m = getComputedStyle(document.getElementById('plus-si-register-go').closest('.frow')).marginTop; f.hidden = was; return m; });
        chk(bare === '0px', `[${key}] #10715: and adds none while that field is hidden`, bare);
        await page.fill('#plus-si-name', '');
        await page.type('#plus-si-name', 'Sunny Otter');
        chk((await page.inputValue('#plus-si-name')) === 'sunny-otter', `[${key}] #3796 addenda 5 and 6: a name typed with capitals and a space is cleaned as typed`, await page.inputValue('#plus-si-name'));
        chk((await page.textContent('#plus-si-name-count')).trim() === '11/32', `[${key}] #3796 addendum 7: the 32 limit shows as a live count`, await page.textContent('#plus-si-name-count'));
        const regReq = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/remote\/signin-register$/.test(r.url()), { timeout: 5000 }).then((r) => r.postDataJSON(), () => null);
        await page.click('#plus-si-register-go');
        const body = await regReq;
        chk(body && body.name === 'sunny-otter', `[${key}] #3796 addenda 5 and 6: register sends the cleaned name`, JSON.stringify(body));
        chk((await page.textContent('label[for="plus-si-name"]')).trim() === 'Choose your Kosmos+ address', `[${key}] #3796 addendum 8: with no address yet, the step reads "Choose your Kosmos+ address"`);
      } else if (key === 'straight-session') {
        // Landed above; nothing to type.
      } else if (sc.ownedRefusalFirst) {
        // #3796 addendum 9 on a coordinator that does not send account_address yet: its refusal names the owned
        // name, and the wizard registers to that one by itself.
        await page.fill('#plus-si-name', 'something-else');
        await page.click('#plus-si-register-go');
        await landed(sc.ownedRefusalFirst, '"already owns the name"');
        chk(regBodies.length === 2 && regBodies[1].name === sc.ownedRefusalFirst, `[${key}] #3796 addendum 9: after the refusal it registers the owned name by itself`, JSON.stringify(regBodies));
      } else {
        await page.fill('#plus-si-name', sc.steps['/api/remote/signin-register'].name);
        await page.click('#plus-si-register-go');
      }
      /* #5787: no landing holds the pane now. The repaint the 5s tick does (with /api/remote reading enrolled) hands
         every sign-in, owned address or typed, to the connected pane below. */
      await page.evaluate(() => paintPlus());
      // The wizard hands off to the connected flow: state 2 gone, flow shown, address in
      // its status line -- the same success screen the enrol flow ends on.
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      // #4080 (Josh's design): the connected panel's box says where to sign in from another device; the machine's
      // address is no longer shown on the pane (it was in this chip under #3829).
      const flowStatus = await page.textContent('#plus-chip-say');
      chk(flowStatus === 'Access this computer from other devices at login.kosmosplus.com', `[${key}] done: the connected flow shows where other devices reach this computer (#4744)`, JSON.stringify(flowStatus));
      void wantAddr;
      chk(!(await visible(page, '#plus-state2')), `[${key}] the wizard hands off to the connected flow after register`);
      await page.screenshot({ path: path.join(OUT, `plus-signin-${key}.png`), fullPage: false });

      chk(errs.length === 0, `[${key}] no page errors`, errs.join(' | '));
      await page.close();
    }
    /* kosmos#6596 step 8: a sign-in refused because Kosmos+ offered a different key shows that key and two choices,
       and nothing else of the wizard. Accept holds it for the next sign-in (POST /api/remote/accept-key with that key,
       once) and starts over; Do not accept starts over and sends nothing. The key fits the card at phone width. */
    for (const choice of ['accept', 'decline', 'refused']) {
      const k = 'key-changed ' + choice;
      const KEY = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 }, colorScheme: 'light' });
      await page.addInitScript(() => { window.__kosmosRestartHoldMs = 0; });   // #5785: no K-loader hold on a register
      page.__url = URL;
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const accepts = [];
      await openPlusState1(page);
      let releaseAccept = null;
      /* #6022: each answer inside a try, the held one too: it lands later and may find the page already closed. */
      await page.route('**/api/remote/accept-key', async (route, req) => {
        try {
          accepts.push(req.postDataJSON());
          // 'refused': held until the check has looked at the panel in flight, then refused.
          if (choice === 'refused') {
            releaseAccept = async () => {
              try { await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'that is not a key Kosmos+ offered' }) }); } catch { /* the page closed first */ }
            };
            return;
          }
          await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
        } catch { await route.abort().catch(() => {}); }
      });
      await page.route('**/api/remote/signin-**', async (route, req) => {
        try {
          const p = req.url().replace(/^.*\/api\/remote\//, '');
          if (p === 'signin-verify') { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'session', account_address: 'quiet-heron.kosmosplus.com' }) }); return; }
          if (p === 'signin-register') {
            await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'the Kosmos+ service offered a different key from the one this computer trusts', keyChanged: { offered: KEY } }) });
            return;
          }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'code_sent' }) });
        } catch { await route.abort().catch(() => {}); }
      });
      await page.click('#plus-signin-top');
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      await page.fill('#plus-si-code-in', '123456');   // #3942: auto-submits; the owned address registers at once
      await page.waitForSelector('#plus-si-keychanged', { state: 'visible', timeout: 8000 });
      const shown = await page.evaluate(() => ({
        key: document.getElementById('plus-si-keychanged-key').textContent,
        focus: document.activeElement ? document.activeElement.id : '',
        others: PLUS_SI_STEPS.filter((s) => s !== 'plus-si-keychanged' && !document.getElementById(s).hidden),
        foot: (() => { const a = document.getElementById('plus-si-cancel'); return !!a && a.getClientRects().length > 0; })(),
        msg: document.getElementById('plus-signin-msg').textContent.trim(),
        title: document.getElementById('plus-si-title').textContent,
        primary: [...document.querySelectorAll('#plus-si-keychanged .btn.uprime')].map((b) => b.id),
        decline: /If you do not accept, nothing changes/.test(document.getElementById('plus-si-keychanged').textContent),
      }));
      // Mona Lisa's review: the blue primary is the safe answer AND the focused one (Enter presses what the screen points at).
      chk(shown.title === 'Kosmos+ offered a different security key' && shown.primary.length === 1 && shown.primary[0] === 'plus-si-keychanged-no' && shown.decline,
        `[${k}] kosmos#6596 the title names the key change, Do not accept is the one primary (and the focus), and declining is explained`, JSON.stringify(shown));
      chk(shown.key === KEY && shown.focus === 'plus-si-keychanged-no' && shown.others.length === 0 && !shown.foot && shown.msg === '',
        `[${k}] kosmos#6596 the refusal shows the offered key, focuses Do not accept, and shows no other step, no foot link, no raw error`, JSON.stringify(shown));
      if (choice === 'accept') {
        for (const theme of ['light', 'dark']) {
          await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
          for (const w of [1400, 390]) {
            await page.setViewportSize({ width: w, height: 950 });
            await page.waitForTimeout(200);
            const fit = await page.evaluate(() => {
              const c = document.getElementById('plus-state2').getBoundingClientRect();
              const key = document.getElementById('plus-si-keychanged-key').getBoundingClientRect();
              const btns = ['plus-si-keychanged-accept', 'plus-si-keychanged-no'].map((id) => document.getElementById(id).getBoundingClientRect());
              return { inside: key.left >= c.left - 1 && key.right <= c.right + 1 && btns.every((b) => b.left >= c.left - 1 && b.right <= c.right + 1),
                page: document.documentElement.scrollWidth <= window.innerWidth + 1,
                same: Math.abs(btns[0].width - btns[1].width) <= 1 && Math.abs(btns[0].height - btns[1].height) <= 1,
                tall: btns.every((b) => b.height >= 44), widths: btns.map((b) => Math.round(b.width)) };
            });
            // Mona Lisa's review: on a phone both buttons are full width, the same size, and at least 44px tall.
            if (w === 390) chk(fit.same && fit.tall, `[${k}] kosmos#6596 the phone buttons are the same size and at least 44px (${theme})`, JSON.stringify(fit));
            chk(fit.inside && fit.page, `[${k}] kosmos#6596 the key and both buttons stay inside the card, no sideways scroll (${theme}, ${w}px)`, JSON.stringify(fit));
            await page.screenshot({ path: path.join(OUT, `plus-keychanged-${theme}-${w}.png`), fullPage: false });
          }
        }
        await page.setViewportSize({ width: 1400, height: 950 });
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      }
      if (choice === 'refused') {
        await page.click('#plus-si-keychanged-accept');
        await page.waitForFunction(() => !!document.getElementById('plus-si-keychanged-no').disabled, null, { timeout: 5000 }).catch(() => {});
        const inFlight = await page.evaluate(() => ({ accept: document.getElementById('plus-si-keychanged-accept').disabled, no: document.getElementById('plus-si-keychanged-no').disabled }));
        chk(inFlight.accept && inFlight.no, `[${k}] kosmos#6596 while Accept is out, Do not accept cannot be pressed (it would report nothing changed after the key was taken)`, JSON.stringify(inFlight));
        for (let i = 0; i < 50 && !releaseAccept; i++) await page.waitForTimeout(50);
        chk(!!releaseAccept, `[${k}] CONTROL: the Accept request reached the route`);
        if (releaseAccept) await releaseAccept();
        await page.waitForFunction(() => !document.getElementById('plus-si-keychanged-no').disabled, null, { timeout: 5000 }).catch(() => {});
        const after = await page.evaluate(() => ({ panel: !document.getElementById('plus-si-keychanged').hidden, msg: document.getElementById('plus-signin-msg').textContent.trim(),
          accept: document.getElementById('plus-si-keychanged-accept').disabled, no: document.getElementById('plus-si-keychanged-no').disabled,
          focus: document.activeElement ? document.activeElement.id : '' }));
        chk(after.panel && /not a key Kosmos\+ offered/.test(after.msg) && !after.accept && !after.no && after.focus === 'plus-si-keychanged-no',
          `[${k}] kosmos#6596 a refused Accept says why and keeps the panel, both buttons back, the focus on Do not accept`, JSON.stringify(after));
        chk(errs.length === 0, `[${k}] no page errors`, errs.join(' | '));
        await page.close();
        continue;
      }
      await page.click(choice === 'accept' ? '#plus-si-keychanged-accept' : '#plus-si-keychanged-no');
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(200);
      const after = await page.evaluate(() => ({ msg: document.getElementById('plus-signin-msg').textContent.trim(), email: document.getElementById('plus-signin-email').value, panel: !document.getElementById('plus-si-keychanged').hidden }));
      if (choice === 'accept') {
        chk(accepts.length === 1 && accepts[0] && accepts[0].key === KEY && /accepted for your next sign-in/.test(after.msg) && after.email === 'you@example.com' && !after.panel,
          `[${k}] kosmos#6596 Accept sends that key once, starts over with the email kept, and says what happens next`, JSON.stringify({ accepts, after }));
      } else {
        chk(accepts.length === 0 && /Nothing was changed\. This computer still trusts the Kosmos\+ key it had\./.test(after.msg) && after.email === 'you@example.com' && !after.panel,
          `[${k}] kosmos#6596 Do not accept sends nothing and starts over with the email kept`, JSON.stringify({ accepts, after }));
      }
      chk(errs.length === 0, `[${k}] no page errors`, errs.join(' | '));
      await page.close();
    }
    /* #3841 (review): the same separation, in WebKit too. The card's colours come back through
       getComputedStyle, and gradient serialisation is exactly what can differ between engines. */
    {
      let wk = null;
      try { wk = await require('playwright').webkit.launch({ headless: process.env.HEADED === '0' }); }
      catch (e) { chk(false, '[webkit] #3841 WebKit could not start: ' + (e && e.message ? e.message.split('\n')[0] : e)); }
      if (wk) {
        try {
          const page = await wk.newPage({ viewport: { width: 1400, height: 950 } });
          await page.addInitScript(() => { window.__kosmosRestartHoldMs = 0; });   // #5785: no K-loader hold on a register
          page.__url = URL;
          await openPlusState1(page);
          await page.click('#plus-signin-top');
          await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
          for (const theme of ['light', 'dark']) {
            await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
            const sep = await page.evaluate(WIZ_SEP);
            const low = (xs, k) => xs.filter((x) => !(x[k] >= 1.1)).map((x) => x.id + '=' + (x[k] || 0).toFixed(2));
            chk(sep.fields.length === 10 && !low(sep.fields, 'r').length && sep.sec.length >= 1 && !low(sep.sec, 'r').length, `[webkit] #3841 field borders and the secondary stroke separate on the navy card (${theme})`, low(sep.fields, 'r').concat(low(sep.sec, 'r')).join(' '));
            chk(sep.prim.length >= 7 && !low(sep.prim, 'r').length && !low(sep.prim, 'edge').length, `[webkit] #3841 primary faces and edges separate on the navy card (${theme})`, low(sep.prim, 'r').concat(low(sep.prim, 'edge')).join(' '));
          }
          /* #3942 in WebKit too: its monospace runs wider (measured on the web sign-in), so the six
             boxes are measured here as well, at desktop and phone widths: all inside their row, the
             digits the row's size, and five typed digits outline the sixth (five, so nothing sends). */
          await page.evaluate(() => { plusSiShow('plus-si-code'); document.getElementById('plus-si-code-in').focus(); });
          for (const w of [1400, 390]) {
            await page.setViewportSize({ width: w, height: 950 });
            await page.waitForTimeout(200);
            const g = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); const b = i.closest('.otp-boxes'); const fit = b.parentElement.getBoundingClientRect(); const r = b.getBoundingClientRect();
              return { cells: b.querySelectorAll('.otp-cell').length, inside: r.left >= fit.left - 1 && r.right <= fit.right + 1, input: parseFloat(getComputedStyle(i).fontSize), row: parseFloat(getComputedStyle(b).fontSize) }; });
            chk(g.cells === 6 && g.inside && g.input === g.row && g.input >= 18, `[webkit] #3942 the six boxes fit their row and the digits match them at ${w}px`, JSON.stringify(g));
          }
          await page.focus('#plus-si-code-in');
          await page.keyboard.insertText('12345');
          const five = await page.evaluate(() => ({ v: document.getElementById('plus-si-code-in').value, on: Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).findIndex((x) => x.classList.contains('on')) }));
          chk(five.v === '12345' && five.on === 5, `[webkit] #3942 five digits fill five boxes and outline the sixth`, JSON.stringify(five));
          await page.close();
        } finally { await wk.close(); }
      }
    }
    /* #3796 (review): Sign out while work is still in flight. The engine side is engine/remote.test.js; this
       is what the person SEES. (1) A verify that answers AFTER Sign out must not move the next sign-in to a
       step. (2) A resend cooldown running at Sign out must not keep writing into the next sign-in's status
       line. (3) A secondary button on navy carries a visible stroke. */
    {
      const k = 'sign-out-in-flight';
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 }, colorScheme: 'light' });
      await page.addInitScript(() => { window.__kosmosRestartHoldMs = 0; });   // #5785: no K-loader hold on a register
      page.__url = URL;
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await openPlusState1(page);
      let startAnswer = { status: 200, body: { ok: true, stage: 'code_sent' } };
      /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
         its late rejection is caught instead of crashing the check after it passed. */
      await page.route('**/api/remote/signin-**', async (route, req) => {
        try {
          const p = req.url().replace(/^.*\/api\/remote\//, '');
          if (p === 'signin-verify') { await new Promise((r) => setTimeout(r, 1500)); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'second' }) }); return; }
          if (p === 'signin-start') { await route.fulfill({ status: startAnswer.status, contentType: 'application/json', body: JSON.stringify(startAnswer.body) }); return; }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'enrol_second_factor', sms_available: true }) });
        } catch { await route.abort().catch(() => {}); }
      });
      const enter = async () => { await page.click('#plus-signin-top'); await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 }); };
      await enter();
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      // #3942: auto-submits (verify now in flight for 1.5s). Waiting for the request keeps this arm
      // honest: with no click, an auto-submit that broke would otherwise pass it with nothing in flight.
      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/remote\/signin-verify$/.test(r.url()), { timeout: 3000 }).then(() => true, () => false);
      await page.fill('#plus-si-code-in', '123456');
      chk(await sent, `[${k}] #3942 CONTROL: the sixth digit really sent the verify this arm holds in flight`);
      const startOverPost = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/remote\/signin-cancel$/.test(r.url()), { timeout: 3000 }).then(() => true, () => false);
      await page.click('#plus-si-cancel');            // "Start over" (addendum 4)
      chk(await startOverPost, `[${k}] #3796 addendum 4: Start over drops the held sign-in (POST signin-cancel)`);
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      chk((await page.inputValue('#plus-signin-email')) === 'you@example.com', `[${k}] #3796 addendum 4: Start over returns to the email step with the email kept`, await page.inputValue('#plus-signin-email'));
      await page.waitForTimeout(2200);                 // past the late answer
      chk(await visible(page, '#plus-si-email') && !(await visible(page, '#plus-si-second')), `[${k}] #3796 a verify answering after Sign out does not move the next sign-in to a step`);
      chk(!(await page.isDisabled('#plus-signin-code')), `[${k}] #3796 after Sign out mid-request, the next sign-in's button is live`);
      // A cooldown running at Sign out.
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      startAnswer = { status: 400, body: { error: 'you can ask for another code in 30 seconds' } };
      await page.click('#plus-si-code-resend');
      await page.waitForTimeout(300);
      const held = await page.getAttribute('#plus-si-code-resend', 'aria-disabled');
      chk(held === 'true', `[${k}] #3796 CONTROL: the resend link is held during a cooldown`, String(held));
      await page.click('#plus-si-cancel');            // Start over
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(1500);                  // a surviving tick would have written by now
      const msg = (await page.textContent('#plus-signin-msg')).trim();
      chk(msg === '', `[${k}] #3796 a cooldown running at Sign out does not write into the next sign-in`, JSON.stringify(msg));
      chk((await page.getAttribute('#plus-si-code-resend', 'aria-disabled')) === null, `[${k}] #3796 the next sign-in's resend link is not left held`);
      /* #3796 addendum 4: a sign-in the coordinator has ended (401 "... start again from the email") gives way
         to the timed-out panel: no raw server text, no Verify, a Start over that keeps the email. A wrong code
         (also a 401, different words) stays on the step so the person can retype. */
      await page.unroute('**/api/remote/signin-**');
      let verifyAnswer = { status: 400, body: { error: 'the coordinator said no (401): that code is not right' } };
      let verifyDelay = 0;   // #3942: a slow answer, so a code can be finished while one is in flight
      let verifyAbort = false;   // #3942 round 9: a dropped request (network failure), never answered
      let startDelay = 0;   // #3942 round 11: a slow new-code request, so the old code is still in the field
      let startFail = null;   // #3942 round 12: a refused new-code request (no new code was made)
      await page.route('**/api/remote/signin-**', async (route, req) => {
        try {
          const p = req.url().replace(/^.*\/api\/remote\//, '');
          if (p === 'signin-verify') { if (verifyDelay) await new Promise((r) => setTimeout(r, verifyDelay)); if (verifyAbort) { await route.abort().catch(() => {}); return; } await route.fulfill({ status: verifyAnswer.status, contentType: 'application/json', body: JSON.stringify(verifyAnswer.body) }); return; }
          if (startDelay) await new Promise((r) => setTimeout(r, startDelay));
          if (startFail && p === 'signin-start') { await route.fulfill({ status: startFail.status, contentType: 'application/json', body: JSON.stringify(startFail.body) }); return; }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'code_sent' }) });
        } catch { await route.abort().catch(() => {}); }
      });
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      let wrongSends = 0;
      const countWrong = (r) => { if (r.method() === 'POST' && /\/api\/remote\/signin-verify$/.test(r.url())) wrongSends += 1; };
      page.on('request', countWrong);
      await page.fill('#plus-si-code-in', '111111');   // #3942: auto-submits
      await page.waitForTimeout(400);
      chk(wrongSends === 1, `[${k}] #3942 CONTROL: the wrong code was really sent, once`, String(wrongSends));
      /* #3942 review (web half, round 2, measured): after the answer, WITHOUT leaving the field, the
         refused code is selected, so typing the right one replaces it and sends it (a full field with
         the caret at its end would otherwise refuse every keystroke). No blur here, on purpose. */
      const after = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); return { focused: document.activeElement === i, s: i.selectionStart, e: i.selectionEnd, n: i.value.length }; });
      chk(after.focused && after.s === 0 && after.e === 6, `[${k}] #3942 after a wrong code, still in the field, the code is selected for replacing`, JSON.stringify(after));
      await page.keyboard.type('314159');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '314159' && wrongSends === 2, `[${k}] #3942 typing a new code over a wrong one replaces it and sends it`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      /* #3942: with all six digits in (the step stays, the code was wrong), the digits must still sit
         over their boxes: the spacing after the sixth would scroll the field's text unless reset. */
      await page.evaluate(() => document.getElementById('plus-si-code-in').blur());   // arrive afresh
      await page.focus('#plus-si-code-in');
      const six = await page.evaluate(() => ({ scroll: document.getElementById('plus-si-code-in').scrollLeft,
        on: Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).findIndex((x) => x.classList.contains('on')) }));
      chk(six.scroll === 0 && six.on === 0, `[${k}] #3942 with all six digits in, they stay over their boxes; arriving selects the code, so the first box (where typing starts) is outlined`, JSON.stringify(six));
      /* The outline follows the caret: End lights the last box, Home the first, and a click inside the
         focused field puts the caret on that digit (a mouse user fixing one digit), outlined there. */
      const onBox = () => page.evaluate(() => { const i = document.getElementById('plus-si-code-in');
        return { s: i.selectionStart, e: i.selectionEnd, on: Array.from(document.querySelectorAll('#plus-si-code .otp-cell')).findIndex((x) => x.classList.contains('on')) }; });
      // Arrow keys, not Home/End: on a Mac, End does not move the caret in a text field.
      await page.keyboard.press('ArrowRight');   // collapses the selection to the end
      // At the end of a FULL code the next digit starts the code again, so the first box is the one shown.
      const atEnd = await onBox();
      await page.keyboard.press('ArrowLeft');
      const oneIn = await onBox();
      for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowLeft');
      const atHome = await onBox();
      chk(atEnd.s === 6 && atEnd.on === 0 && oneIn.s === 5 && oneIn.on === 5 && atHome.s === 0 && atHome.e === 0 && atHome.on === 0,
        `[${k}] #3942 the outlined box follows the caret (at the start: first; on the last digit: last; past a full code: first, where the next digit goes)`, JSON.stringify({ atEnd, oneIn, atHome }));
      await page.keyboard.press('Home');
      const third = await page.evaluate(() => { const c = document.querySelectorAll('#plus-si-code .otp-cell')[2].getBoundingClientRect(); return { x: c.left + 3, y: c.top + c.height / 2 }; });
      await page.mouse.click(third.x, third.y);
      const clicked = await onBox();
      chk(clicked.s === clicked.e && clicked.s === 2 && clicked.on === 2, `[${k}] #3942 a click on the third box of a focused code puts the caret there, outlined, to fix that digit`, JSON.stringify(clicked));
      /* Round 3 review (measured): typing there must REPLACE that digit, not insert one and push the
         last off the end (which made a different code and sent it). 314159 with the third digit
         fixed to 7 is 317159 (inserting would give 317415), sent once. Distinct digits on purpose:
         with 333333 the two behaviours give the same code and the arm could not tell them apart. */
      await page.keyboard.type('7');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '317159' && wrongSends === 3, `[${k}] #3942 typing on a clicked digit replaces just that digit, and the fixed code is sent`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      /* The common gesture: tapping straight onto one digit of a field that did NOT have focus puts the
         caret there too (arriving by pointer does not select the whole code; Tab does). */
      await page.evaluate(() => document.getElementById('plus-si-code-in').blur());
      const fourth = await page.evaluate(() => { const c = document.querySelectorAll('#plus-si-code .otp-cell')[3].getBoundingClientRect(); return { x: c.left + 3, y: c.top + c.height / 2 }; });
      await page.mouse.click(fourth.x, fourth.y);
      await page.waitForTimeout(150);   // the outline repaints just after the pointer places the caret
      const cold = await onBox();
      chk(cold.s === 3 && cold.e === 3 && cold.on === 3, `[${k}] #3942 a first tap on the fourth digit of an unfocused field puts the caret there`, JSON.stringify(cold));
      chk((await visible(page, '#plus-si-code-go')) && !(await visible(page, '#plus-si-expired')), `[${k}] #3796 CONTROL: a wrong code stays on the step to retype`);
      /* #3942 review (round 1, measured): after a wrong code the field is full. Focusing it selects the
         whole code, and pasting the right one replaces it and sends it, once; a paste into a partly
         typed field replaces rather than splices. A real paste event, with its clipboard data. */
      const pasteCode = (text) => page.evaluate((t) => {
        const i = document.getElementById('plus-si-code-in'); i.focus();
        const dt = new DataTransfer(); dt.setData('text/plain', t);
        // The result says whether the page CANCELLED the browser's own paste (a synthetic paste never
        // inserts text by itself, so only this can show the no-code path really stops the insert).
        return i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, text);
      const sel = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.blur(); i.focus(); return { s: i.selectionStart, e: i.selectionEnd, n: i.value.length }; });
      chk(sel.s === 0 && sel.e === sel.n && sel.n === 6, `[${k}] #3942 focusing a full field selects the whole code, ready to be replaced`, JSON.stringify(sel));
      await pasteCode('222-222');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '222222' && wrongSends === 4, `[${k}] #3942 pasting a new code over a wrong one replaces it and sends it, once`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '123'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await pasteCode('987654');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '987654' && wrongSends === 5, `[${k}] #3942 a whole code pasted after a few typed digits replaces them (no spliced 123987)`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      // Pasting a whole email line takes the code itself, not the first digits of another number.
      await pasteCode('Your Kosmos+ code is 482 913. Ref 20260926.');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '482913' && wrongSends === 6, `[${k}] #3942 pasting a whole email line picks out the code, not another number`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      /* Round 5 review (measured): text that arrives WITHOUT a paste event (a drop, dictation, a
         keyboard's clipboard chip) went round the finder and sent the date as the code. */
      await page.focus('#plus-si-code-in');
      await page.keyboard.insertText('Sent 2026-09-26. Your code is 482 915.');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '482915' && wrongSends === 7, `[${k}] #3942 an email line arriving without a paste event also yields the code, not the date`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      // A paste with no one code in it (two numbers, no "code") pastes nothing and sends nothing.
      const notCancelled = await pasteCode('Order 482914 and 123457');
      await page.waitForTimeout(300);
      chk(notCancelled === false, `[${k}] #3942 a paste with no single code is cancelled, so the browser inserts nothing`, String(notCancelled));
      const refusal = (await page.textContent('#plus-signin-msg')).trim();
      chk((await page.inputValue('#plus-si-code-in')) === '482915' && wrongSends === 7 && /one six-digit code/.test(refusal), `[${k}] #3942 a paste with no single code in it changes nothing, sends nothing, and says why`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends, refusal }));
      /* A code finished while an answer is still on its way goes when the button is free (the
         button watch), once. The first code is slow to answer; the second is typed meanwhile. */
      verifyDelay = 800;
      await pasteCode('555555');                     // sent, answer in flight for 0.8s
      await page.waitForTimeout(100);
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.setSelectionRange(0, i.value.length); });
      await page.keyboard.type('666666');            // finished while the button is busy
      const mid = wrongSends;
      await page.waitForTimeout(2000);
      verifyDelay = 0;
      chk(mid === 8 && wrongSends === 9 && (await page.inputValue('#plus-si-code-in')) === '666666', `[${k}] #3942 a code finished while an answer is in flight is sent when the button is free, once`, JSON.stringify({ mid, wrongSends, v: await page.inputValue('#plus-si-code-in') }));
      /* A digit that arrives some way other than plain typing (an input method, a keyboard's
         replacement text) lands at the caret as a seventh digit: the digit after the caret goes, so
         it still replaces one digit. 123456 with a 9 put in after the 3 is 123956, not 123945. */
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '1239456'; i.setSelectionRange(4, 4); i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(400);
      const imeOk = (await page.inputValue('#plus-si-code-in')) === '123956' && wrongSends === 10;
      /* Round 4 review (web half, measured): a few digits pasted into a FULL code overwrite from the
         caret, as typing does; spliced in and cut, they made a different code and sent it. 123956
         with 27 pasted after the 1 is 127956 (splicing would give 127239). */
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(1, 1); });
      await pasteCode('27');
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '127956' && wrongSends === 11, `[${k}] #3942 a short paste into a full code overwrites from the caret`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      // The same fallback with the caret at the very END of a full code: the digit starts the code
      // again (as typing does), rather than being dropped. 127956 then a 4 at the end is 4.
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '1279564'; i.setSelectionRange(7, 7); i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(200);
      chk((await page.inputValue('#plus-si-code-in')) === '4' && wrongSends === 11, `[${k}] #3942 a seventh digit at the end of a full code starts the code again`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      /* Round 7 review (measured): a few digits put over a SELECTED full code (the page selects a
         refused code) replace the selection, as anywhere else; overwriting from the selection's start
         made a code nobody entered (121111) and sent it. And two pastes of the same code during a
         check send it once. */
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '111111'; i.focus(); i.setSelectionRange(0, 6); });
      const beforeSel = wrongSends;
      await page.keyboard.insertText('12');
      await page.waitForTimeout(300);
      chk((await page.inputValue('#plus-si-code-in')) === '12' && wrongSends === beforeSel, `[${k}] #3942 a few digits over a selected code replace it, and nothing is sent`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), sent: wrongSends - beforeSel }));
      verifyDelay = 700;
      const beforeTwice = wrongSends;
      await pasteCode('424242');
      await page.waitForTimeout(50);
      await pasteCode('424242');
      await page.waitForTimeout(1600);
      verifyDelay = 0;
      chk(wrongSends === beforeTwice + 1, `[${k}] #3942 the same code pasted twice during a check is sent once`, String(wrongSends - beforeTwice));
      /* Round 8 review: Send again while a code is still being checked makes that check's answer stale,
         so its "not right" (or the timed-out panel) cannot land on the fresh code step. */
      verifyDelay = 800;
      await page.evaluate(() => plusSiMsg(''));
      await pasteCode('515151');                     // sent; its answer (wrong) is 0.8s away
      await page.waitForTimeout(100);
      await page.click('#plus-si-code-resend');      // a new code, while that answer is in flight
      await page.waitForTimeout(1600);
      verifyDelay = 0;
      const afterResend = { msg: (await page.textContent('#plus-signin-msg')).trim(), v: await page.inputValue('#plus-si-code-in'),
        expired: await visible(page, '#plus-si-expired'), go: !(await page.isDisabled('#plus-si-code-go')) };
      chk(!/not right|timed out/i.test(afterResend.msg) && afterResend.v === '' && !afterResend.expired && afterResend.go,
        `[${k}] #3942 a check still in flight when Send again is pressed does not land on the fresh code step`, JSON.stringify(afterResend));
      /* Round 9 review (B1): a code typed while a check is in flight waits for the button. Send again
         frees the button at once, so without dropping it that queued code (meant for the OLD code) went
         out the moment Send again was pressed. Exactly one verify, the pasted one. Distinct codes. */
      const b1Bodies = [];
      const b1Grab = (r) => { if (r.method() === 'POST' && /\/api\/remote\/signin-verify$/.test(r.url())) b1Bodies.push(r.postData() || ''); };
      page.on('request', b1Grab);
      verifyDelay = 800;
      await page.evaluate(() => plusSiMsg(''));
      await pasteCode('818181');                     // sent; its answer is 0.8s away
      await page.waitForTimeout(100);
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(0, i.value.length); });
      await page.keyboard.type('929292');            // finished while the button is busy: queued
      await page.waitForTimeout(100);
      await page.click('#plus-si-code-resend');      // frees the button; the queued code must not go
      await page.waitForTimeout(1600);
      verifyDelay = 0;
      page.off('request', b1Grab);
      const b1Msg = (await page.textContent('#plus-signin-msg')).trim();
      chk(b1Bodies.length === 1 && b1Bodies[0].includes('818181') && !/not right/i.test(b1Msg),
        `[${k}] #3942 Send again drops a code typed while a check was in flight (one verify, the first code)`, JSON.stringify({ b1Bodies, b1Msg }));
      /* Round 9 review (B2): pressing Verify by hand on the unchanged code the server has just refused
         does not send it again; it puts the person back in the field with the code selected. */
      await page.evaluate(() => plusSiMsg(''));
      const b2Before = wrongSends;
      await pasteCode('343434');                     // auto-sent, refused ("not right")
      await page.waitForTimeout(400);
      chk(wrongSends === b2Before + 1, `[${k}] #3942 CONTROL: the refused code was really sent, once`, String(wrongSends - b2Before));
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(400);
      const b2 = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); return { focused: document.activeElement === i, s: i.selectionStart, e: i.selectionEnd, v: i.value }; });
      chk(wrongSends === b2Before + 1 && b2.focused && b2.s === 0 && b2.e === 6 && b2.v === '343434',
        `[${k}] #3942 Verify pressed on a code just refused does not resend it; focus returns to the field with the code selected`, JSON.stringify({ sent: wrongSends - b2Before, b2 }));
      // Round 12 review: pasting that same refused code again ("properly") is held back the same way.
      await pasteCode('343434');
      await page.waitForTimeout(400);
      const rp = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); return { s: i.selectionStart, e: i.selectionEnd, v: i.value }; });
      chk(wrongSends === b2Before + 1 && rp.v === '343434' && rp.s === 0 && rp.e === 6, `[${k}] #3942 pasting a code just refused again does not resend it; the code is selected`, JSON.stringify({ sent: wrongSends - b2Before, rp }));
      // Web review round 10: a double press on it: saying the refusal again must not switch the hold off
      // for the second press (a blank moment in the status line did).
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(10);
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(400);
      const dbl = { sent: wrongSends - b2Before, msg: (await page.textContent('#plus-signin-msg')).trim() };
      chk(dbl.sent === 1 && /not right/.test(dbl.msg), `[${k}] #3942 a double press on a code just refused sends nothing and keeps the refusal`, JSON.stringify(dbl));
      /* Web review round 12 (same design here): the box's own message ("We could not find one six-digit code
         in that.") takes over the status line; the hold must survive it (it re-read the line, so the
         refused code went). */
      const noCode = await pasteCode('Order 482914 and 123457');
      await page.waitForTimeout(300);
      const overwritten = (await page.textContent('#plus-signin-msg')).trim();
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(400);
      chk(noCode === false && /one six-digit code/.test(overwritten) && wrongSends === b2Before + 1 && (await page.inputValue('#plus-si-code-in')) === '343434',
        `[${k}] #3942 after the page's own paste message replaces the refusal, Verify still holds the refused code back`, JSON.stringify({ noCode, overwritten, sent: wrongSends - b2Before }));
      // CONTROL for B2: after a DROPPED request the code was never tried, so a hand press does send it.
      verifyAbort = true;
      await page.evaluate(() => plusSiMsg(''));
      await pasteCode('565656');                     // auto-sent, dropped by the network
      await page.waitForTimeout(400);
      const dropMsg = (await page.textContent('#plus-signin-msg')).trim();
      verifyAbort = false;
      const b2cBefore = wrongSends;
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(400);
      chk(/could not reach/i.test(dropMsg) && wrongSends === b2cBefore + 1,
        `[${k}] #3942 after a dropped request, Verify pressed on the same code does send it`, JSON.stringify({ dropMsg, sent: wrongSends - b2cBefore }));
      /* Round 10 review: an answer that never JUDGED the code (a 500 "try again", "give it a minute")
         must not make the code unsendable by hand; only the coordinator's wrong-code words hold it back. */
      verifyAnswer = { status: 500, body: { error: 'the coordinator said no (500): try again' } };
      await page.evaluate(() => plusSiMsg(''));
      await pasteCode('676767');                     // auto-sent, answered "try again"
      await page.waitForTimeout(400);
      const r10aBefore = wrongSends;
      await page.click('#plus-si-code-go');
      await page.waitForTimeout(400);
      verifyAnswer = { status: 400, body: { error: 'the coordinator said no (401): that code is not right' } };
      chk(wrongSends === r10aBefore + 1, `[${k}] #3942 after an answer that did not judge the code (a 500), Verify pressed by hand sends it again`, String(wrongSends - r10aBefore));
      /* Round 10 review: deleting and retyping the last digit WHILE the code is being checked (the "did it
         go?" gesture) must not queue the same code for a second, wasted try. */
      verifyDelay = 800;
      await page.evaluate(() => plusSiMsg(''));
      const r10bBefore = wrongSends;
      await pasteCode('454545');                     // sent; its answer (wrong) is 0.8s away
      await page.waitForTimeout(100);
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(6, 6); });
      await page.keyboard.press('Backspace');
      await page.keyboard.type('5');                 // the same code again, while it is in flight
      await page.waitForTimeout(1800);
      verifyDelay = 0;
      chk(wrongSends === r10bBefore + 1, `[${k}] #3942 the same code retyped while it is being checked is sent once, not queued again`, String(wrongSends - r10bBefore));
      /* Web round 8: the same retype, with the field left and come back to in between (a phone keyboard
         hiding, Tab and back): focus must not forget a code that is still being checked either. */
      verifyDelay = 800;
      await page.evaluate(() => plusSiMsg(''));
      const r8Before = wrongSends;
      await pasteCode('232323');                     // sent; its answer (wrong) is 0.8s away
      await page.waitForTimeout(100);
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(6, 6); });
      await page.keyboard.press('Backspace');
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.blur(); i.focus(); i.setSelectionRange(5, 5); });
      await page.keyboard.type('3');
      await page.waitForTimeout(1800);
      verifyDelay = 0;
      chk(wrongSends === r8Before + 1, `[${k}] #3942 a code retyped during its check after leaving and coming back to the field is sent once`, String(wrongSends - r8Before));
      /* Round 12 review: Send again keeps Verify busy until the new code's request answers. Free at once,
         the old code still in the boxes could be sent while the new code was being made. Then, when the
         new code is sent, the boxes are empty and Verify is live. */
      verifyDelay = 800;
      startDelay = 1500;
      await page.evaluate(() => plusSiMsg(''));
      const r11Before = wrongSends;
      await pasteCode('718293');                     // sent; its answer is 0.8s away
      await page.waitForTimeout(100);
      await page.click('#plus-si-code-resend');      // the old check is thrown away; a new code is asked for
      await page.waitForTimeout(100);
      const busyMid = await page.isDisabled('#plus-si-code-go');
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(2, 2); });
      await page.keyboard.type('8');                 // the third digit typed over itself: the same old code
      await page.waitForTimeout(1000);               // the old check has answered (stale); the new code has not
      const sentMid = wrongSends - r11Before;
      await page.waitForTimeout(1000);               // the new code is sent
      verifyDelay = 0;
      startDelay = 0;
      const after12 = { busyMid, sentMid, v: await page.inputValue('#plus-si-code-in'), live: !(await page.isDisabled('#plus-si-code-go')), sent: wrongSends - r11Before };
      chk(after12.busyMid && after12.sentMid === 1 && after12.sent === 1 && after12.v === '' && after12.live,
        `[${k}] #3942 while Send again is making a new code, Verify is busy and the old code is not sent; then the boxes are empty and Verify is live`, JSON.stringify(after12));
      /* Rounds 11 and 12: when Send again makes NO new code (refused), the old code is back in play (its check
         was thrown away unjudged): a digit typed over itself sends it. */
      startFail = { status: 400, body: { error: 'the coordinator said no (503): try again' } };
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); plusSiMsg(''); });
      verifyDelay = 800;
      const r12Before = wrongSends;
      await pasteCode('718294');                     // sent; its answer is 0.8s away
      await page.waitForTimeout(100);
      await page.click('#plus-si-code-resend');      // refused: no new code
      await page.waitForTimeout(300);
      verifyDelay = 0;
      startFail = null;
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.setSelectionRange(2, 2); });
      await page.keyboard.type('8');                 // the same old code, typed over itself
      await page.waitForTimeout(400);
      const failed = { sent: wrongSends - r12Before, v: await page.inputValue('#plus-si-code-in') };
      await page.waitForTimeout(800);                // the stale answer of the first send has come and gone
      chk(failed.sent === 2 && failed.v === '718294', `[${k}] #3942 when Send again makes no new code, the old code can be sent again`, JSON.stringify(failed));
      /* Round 11 review: arriving at a code step re-reads how many digits the field holds (the page empties
         fields quietly), so seven digits arriving at once after Start over are searched, not taken for a
         seventh digit on a full code. */
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '111111'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(400);
      await page.click('#plus-si-cancel');           // Start over
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(200);
      const r11cBefore = wrongSends;
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.focus(); i.value = '1234567'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(400);
      const fresh7 = { v: await page.inputValue('#plus-si-code-in'), sent: wrongSends - r11cBefore };
      chk(fresh7.v === '' && fresh7.sent === 0, `[${k}] #3942 seven digits arriving at once after Start over are searched (no code in them: nothing kept, nothing sent)`, JSON.stringify(fresh7));
      /* Web round 6 (measured there, same code here): a click near the RIGHT edge of a box in a full code
         lands on that box (the text caret alone put it on the next one); and text that arrives with no
         cancelable beforeinput (set and announced by an input event) is searched like a paste. */
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = '314159'; i.focus(); });
      const edge4 = await page.evaluate(() => { const c = document.querySelectorAll('#plus-si-code .otp-cell')[3].getBoundingClientRect(); return { x: c.left + c.width * 0.95, y: c.top + c.height / 2 }; });
      await page.mouse.click(edge4.x, edge4.y);
      await page.waitForTimeout(150);
      const onEdge = await onBox();
      chk(onEdge.s === 3 && onEdge.e === 3 && onEdge.on === 3, `[${k}] #3942 a click near the right edge of the fourth box puts the caret on the fourth box`, JSON.stringify(onEdge));
      const beforeRaw = wrongSends;
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.value = 'Sent 2026-09-26. Your code is 482 917.'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(400);
      chk((await page.inputValue('#plus-si-code-in')) === '482917' && wrongSends === beforeRaw + 1, `[${k}] #3942 email text arriving without a cancelable event yields the code, not the date`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), sent: wrongSends - beforeRaw }));
      /* Web round 7 (W2): exactly SEVEN digits arriving at once in a field that was not full (dictating
         1234567) are searched like any block of text; cut to six they sent 123456, a code nobody said. */
      const beforeSeven = wrongSends;
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.value = '1234567'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(400);
      const seven = { v: await page.inputValue('#plus-si-code-in'), sent: wrongSends - beforeSeven };
      chk(seven.v !== '123456' && seven.sent === 0, `[${k}] #3942 seven digits arriving at once in a field that was not full are not cut to a code and sent`, JSON.stringify(seven));
      // Put a full code back quietly (no input event, so nothing is sent): the scenario after this presses Verify.
      await page.evaluate(() => { document.getElementById('plus-si-code-in').value = '127956'; });
      chk(imeOk, `[${k}] #3942 a seventh digit from an input method replaces the digit after the caret`, JSON.stringify({ v: await page.inputValue('#plus-si-code-in'), wrongSends }));
      const hint = await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); const ids = (i.getAttribute('aria-describedby') || '').split(/\s+/); const h = ids.map((x) => document.getElementById(x)).find(Boolean); return h ? h.textContent : null; });
      chk(hint === 'Kosmos checks the code as soon as all six digits are in.', `[${k}] #3942 a screen reader is told the sixth digit checks the code`, JSON.stringify(hint));
      page.off('request', countWrong);
      verifyAnswer = { status: 400, body: { error: 'Kosmos+ said no (401): that sign-in has expired or was already finished; start again from the email' } };
      await page.click('#plus-si-code-go');
      await page.waitForSelector('#plus-si-expired', { state: 'visible', timeout: 5000 });
      const exp = { words: (await page.textContent('#plus-si-expired-words')).trim(), msg: (await page.textContent('#plus-signin-msg')).trim(), verify: await visible(page, '#plus-si-code-go') };
      chk(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-si-expired-go'), `[${k}] #3796 review: the timed-out panel takes the focus (its Verify is gone)`);
      chk(exp.words === "That sign-in timed out. Start over and we'll send a new code." && !/401|said no/.test(exp.msg + exp.words) && !exp.verify, `[${k}] #3796 addendum 4: an expired sign-in says it timed out, with no raw error and no Verify`, JSON.stringify(exp));
      await page.click('#plus-si-expired-go');
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      chk((await page.inputValue('#plus-signin-email')) === 'you@example.com', `[${k}] #3796 addendum 4: the panel's Start over returns to the email step with the email kept`);
      /* #3942: a code finished while a RIGHT code is being checked is dropped once the answer moves
         the sign-in on (it must not be sent to a step the person has left). */
      verifyAnswer = { status: 200, body: { ok: true, stage: 'second', second_kind: 'totp', sent_to: '' } };
      verifyDelay = 800;
      const bodies = [];
      const grab = (r) => { if (r.method() === 'POST' && /\/api\/remote\/signin-verify$/.test(r.url())) bodies.push(r.postData() || ''); };
      page.on('request', grab);
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      await page.fill('#plus-si-code-in', '777777');   // right code, answer in flight for 0.8s
      await page.waitForTimeout(100);
      await page.evaluate(() => { const i = document.getElementById('plus-si-code-in'); i.setSelectionRange(0, i.value.length); });
      await page.keyboard.type('888888');                // finished while the button is busy
      await page.waitForTimeout(2000);
      page.off('request', grab);
      verifyDelay = 0;
      chk(await visible(page, '#plus-si-second') && bodies.length === 1 && !bodies.some((b) => b.includes('888888')), `[${k}] #3942 a code waiting on the button is dropped when the right code moves the sign-in on`, JSON.stringify({ second: await visible(page, '#plus-si-second'), bodies }));
      await page.click('#plus-si-cancel');                // Start over, back to the email step for what follows
      await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 });
      /* #3796 review: an automatic register that fails (a second computer on a web-named account is refused
         today) is not a dead end: it says so and offers Try again, which registers the owned name again. */
      await page.unroute('**/api/remote/signin-**');
      let regTries = 0;
      await page.route('**/api/remote/signin-**', (route, req) => {
        const p = req.url().replace(/^.*\/api\/remote\//, '');
        if (p === 'signin-verify') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'session', account_address: 'twin-mac.kosmosplus.com' }) }); return; }
        if (p === 'signin-register') {
          regTries += 1;
          // #4608: the first answer is held 1.5 s, so the connecting state can be read while it waits.
          if (regTries === 1) { setTimeout(() => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'the name twin-mac is already connected on another computer' }) }).catch(() => {}), 1500); return; }   // #6027: a late answer after close is caught
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'registered', address: 'twin-mac', name: 'twin-mac', standing: 'active' }) }); return;
        }
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stage: 'code_sent' }) });
      });
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      await page.fill('#plus-si-code-in', '123456');   // #3942: auto-submits
      /* #4608 (Josh, 2026-09-29 12:49): while this computer connects, the heading says "Signing in...". #5785 (Josh,
         2026-10-10 14:00): the big loader plays above it, in place of the small ring loader beside the words, centred
         for this automatic connect, with "This takes about half a minute." under the address. #7896: that loader is the
         KOSMOS orb (kOrbWaitHtml, drawn by KORB into its canvas.korb), not the K canvas; "shown" means real ink in the
         orb's canvas (pixels with alpha over 20), which a laid-out blank canvas or main's K canvas cannot give. */
      await page.waitForSelector('#plus-si-owned', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(300);
      const during = await page.evaluate(() => {
        const sp = document.getElementById('plus-si-spin');
        const card = document.getElementById('plus-state2');
        const cv = document.querySelector('#plus-si-k .orb-wait canvas.korb');
        let ink = 0;
        try { if (cv && cv.width) { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) ink += 1; } } catch (e) { ink = -1; }
        const note = document.getElementById('plus-si-k-note');
        return { title: document.getElementById('plus-si-title').textContent,
          spin: !!sp && !sp.hidden && sp.getClientRects().length > 0,
          k: !!cv && cv.getClientRects().length > 0 && ink > 200, ink,
          note: !!note && /about half a minute/.test(note.textContent) && note.getClientRects().length > 0,
          centred: !!card && card.classList.contains('plus-si-busy') };
      });
      chk(during.title === 'Signing in...' && !during.spin && during.k && during.note && during.centred,
        `[${k}] #4608/#5785 while this computer connects: Signing in..., the big KOSMOS orb (not the small dots), centred, the wait said`, JSON.stringify(during));
      await page.waitForSelector('#plus-si-register-go', { state: 'visible', timeout: 5000 });
      const siAfter = await page.evaluate(() => ({ title: document.getElementById('plus-si-title').textContent,
        spin: !document.getElementById('plus-si-spin').hidden,
        k: document.getElementById('plus-si-k').childElementCount,
        note: document.getElementById('plus-si-k-note').textContent !== '',
        centred: document.getElementById('plus-state2').classList.contains('plus-si-busy') }));
      chk(siAfter.title === 'Sign in to activate Kosmos+' && !siAfter.spin && siAfter.k === 0 && !siAfter.note && !siAfter.centred,
        `[${k}] #4608/#5785 when the connect fails, the heading goes back and the loader, the note and the centring go`, JSON.stringify(siAfter));
      const f = await page.evaluate(() => ({ lead: document.getElementById('plus-si-owned').textContent.trim(), btn: document.getElementById('plus-si-register-go').textContent.trim(), msg: document.getElementById('plus-signin-msg').textContent.trim() }));
      chk(/could not connect as twin-mac\.kosmosplus\.com/.test(f.lead) && f.btn === 'Try again' && /already connected/.test(f.msg), `[${k}] #3796 review: a failed automatic register says so and offers Try again`, JSON.stringify(f));
      await page.click('#plus-si-register-go');
      await page.waitForFunction(() => /Signed in\. Connecting this computer to Kosmos\+\./.test(document.getElementById('plus-signin-msg').textContent), null, { timeout: 5000 });
      chk(regTries === 2 && (await page.$('#plus-si-done')) === null && !(await visible(page, '#plus-si-register-go')), `[${k}] #3796 review and #5787: Try again registers the owned name again, goes on to connect (no landing card), and its button goes so it cannot register twice`, String(regTries));
      /* What Done used to do and the 5s tick does now: leave the wizard (this mock never reads enrolled). */
      await page.evaluate(() => { PLUS_SIGNIN_ACTIVE = false; paintPlus(); });
      await page.waitForTimeout(300);
      if (!(await visible(page, '#plus-si-email'))) { await page.evaluate(() => { const s1 = document.getElementById('plus-state1'); if (s1 && !s1.hidden) document.getElementById('plus-signin-top').click(); }); await page.waitForSelector('#plus-si-email', { state: 'visible', timeout: 5000 }); }
      // The stroke on a secondary button (the enrol step's "Text me the codes").
      startAnswer = { status: 200, body: { ok: true, stage: 'code_sent' } };
      await page.unroute('**/api/remote/signin-**');
      await page.route('**/api/remote/signin-**', (route, req) => {
        const p = req.url().replace(/^.*\/api\/remote\//, '');
        const body = p === 'signin-start' ? { ok: true, stage: 'code_sent' } : { ok: true, stage: 'enrol_second_factor', sms_available: true, why_authenticator: 'x' };
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.fill('#plus-signin-email', 'you@example.com');
      await page.click('#plus-signin-code');
      await page.waitForSelector('#plus-si-code', { state: 'visible', timeout: 5000 });
      await page.fill('#plus-si-code-in', '123456');   // #3942: auto-submits
      await page.waitForSelector('#plus-si-enrol-sms', { state: 'visible', timeout: 5000 });
      const stroke = await page.evaluate(() => { const c = getComputedStyle(document.getElementById('plus-si-enrol-sms')); return { w: c.borderTopWidth, col: c.borderTopColor, style: c.borderTopStyle }; });
      const alpha = /rgba\([^)]*,\s*([\d.]+)\)/.exec(stroke.col);
      chk(stroke.style === 'solid' && parseFloat(stroke.w) >= 1 && (!alpha || parseFloat(alpha[1]) >= 0.2), `[${k}] #3796 a secondary button on navy has a visible stroke`, JSON.stringify(stroke));
      chk(errs.length === 0, `[${k}] no page errors`, errs.join(' | '));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
    fleet.restore();
  }
  console.log('screenshots: ' + OUT);
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
