// Browser-check-surface: plus-active plus-stars plus-mark
'use strict';

/**
 * kosmos#1615: the Kosmos Plus tab's whole-app blue skin applies when the tab is
 * on screen, mounts its two canvases, and — the half that a source read cannot
 * see — TEARS DOWN and un-blues the moment you leave, so neither the blue nor the
 * canvases leak onto another section or another tab.
 *
 * ⚠️ WHY A BROWSER. The skin is body.plus-active overriding the --k-* / --label
 * tokens by INHERITANCE, so whether the app actually turns blue is a COMPUTED
 * style, not a source fact — exactly the class of defect (a rule that loses the
 * cascade reads in the diff as if it worked) this directory exists to catch. And
 * the teardown is a live effect: only the running page knows whether body still
 * carries plus-active, and whether the mount flag cleared, after you navigate
 * away. Measured in BOTH schemes and once under reduced-motion.
 *
 * Reds on origin/main, where body.plus-active, #plus-stars/#plus-mark and
 * syncPlusChrome do not exist (the pane is warm, no canvases, no toggle).
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-plus-blue-1615.js
 *
 * ⚠️ HEADED by default; HEADED=0 on a console-less machine. Asserts computed DOM.
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-plus-blue-1615: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
/* #2625 (Josh product-review): the Plus ground is the navy radial-gradient now, not the
   flat near-black #070c16 that read "super duper dark". Two consequences for this check:
   (1) the body ground is a GRADIENT, so it is verified via backgroundImage, since a solid
   backgroundColor comparison would see the `background:` shorthand's transparent
   backgroundColor and fail against the intended design; (2) the nav chrome (.apphead)
   still paints the solid --k-bg token, now lifted #070c16 -> #132140 = rgb(19, 33, 64). */
const NAV_NAVY = 'rgb(19, 33, 64)';   /* #132140, the new --k-bg the chrome paints on Plus */
const GRADIENT_RE = /gradient/i;      /* the body ground is a radial-gradient on Plus */

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-plus-blue-1615: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }

  const problems = [];
  const MEANING_NAVY = '#5aa2ff,#d6a62e,#4ade80,#ff6b5e,#ffca55';
  const MEANING_LIGHT = '#0a58d8,#8a6614,#1f7a4d,#b3261e,#7a5200';
  const results = {};

  /* One case = one scheme + reduced-motion setting, in its own context so the
     colour-scheme / reduced-motion emulation is clean. */
  async function run(label, opts) {
    const ctx = await browser.newContext({
      viewport: { width: 1200, height: 900 },
      colorScheme: opts.scheme,
      reducedMotion: opts.reduced ? 'reduce' : 'no-preference',
    });
    const page = await ctx.newPage();
    await page.goto('file://' + PAGE);

    const r = await page.evaluate(async () => {
      const raf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const bg = () => getComputedStyle(document.body).backgroundColor;
      /* #2625: the body ground is a radial-gradient now, carried by backgroundImage
         (the `background:` shorthand leaves backgroundColor transparent). */
      const bgImg = () => getComputedStyle(document.body).backgroundImage;
      if (typeof showTab !== 'function' || typeof settingsGo !== 'function') {
        return { error: 'showTab/settingsGo not in scope' };
      }
      if (typeof syncPlusChrome !== 'function') return { error: 'syncPlusChrome not in scope (skin not wired)' };

      // 1. Enter Settings > Plus.
      showTab('settings');
      settingsGo('plus');
      await raf();
      const enterActive = document.body.classList.contains('plus-active');
      /* #3724: the meaning colours, as the navy look paints them (read off body, where plus-active sets them). */
      const meaning = () => ['--pj-mention', '--gold-edge', '--ok', '--danger', '--warn-ink'].map((t) => getComputedStyle(document.body).getPropertyValue(t).trim().toLowerCase()).join(',');
      const enterMeaning = meaning();
      /* #3796: the sign-in wizard's fields (#plus-state2) are the site's DARK field, where the coral is the
         readable error border. (The white fields this also read, the connected flow's enrol pair in #plus-flow,
         were removed in #4698: they could never show. No white field is left in the pane.) */
      const painted = (f) => {   /* the PAINTED error border, not just the token: mark it bad, read, unmark */
        if (!f) return 'no field';
        f.classList.add('bad'); const v = getComputedStyle(f).borderTopColor; f.classList.remove('bad'); return v;
      };
      /* #5531: the company join code is the one #plus-flow field, painted as the dark field (the control below checks it). */
      const whiteFields = document.querySelectorAll('#plus-flow .tk-inp:not(select):not(#plus-org-code):not(#pb-restore-code):not(#plus-org-adminkey-entry):not(#plus-org-dkinvite-text):not(#plus-org-dkjoin-text)').length;   // every field but the known dark ones (review 17; kosmos#7404's restore field; kosmos#7892's admin key entry)
      const orgField = document.getElementById('plus-org-code') ? getComputedStyle(document.getElementById('plus-org-code')).backgroundColor : 'no field';
      // kosmos#7404: the personal backup restore field is the same dark field (it takes the recovery code).
      const pbField = document.getElementById('pb-restore-code') ? getComputedStyle(document.getElementById('pb-restore-code')).backgroundColor : 'no field';
      // kosmos#7892: the admin key's list entry (read only, in #plus-org) is the same dark field.
      const adminKeyField = document.getElementById('plus-org-adminkey-entry') ? getComputedStyle(document.getElementById('plus-org-adminkey-entry')).backgroundColor : 'no field';
      // kosmos#7116: the member's computer invite (read only, in #plus-org) is the same dark field.
      const dkInviteField = document.getElementById('plus-org-dkinvite-text') ? getComputedStyle(document.getElementById('plus-org-dkinvite-text')).backgroundColor : 'no field';
      // kosmos#7116: where the member pastes that invite (in #plus-org) is the same dark field.
      const dkJoinField = document.getElementById('plus-org-dkjoin-text') ? getComputedStyle(document.getElementById('plus-org-dkjoin-text')).backgroundColor : 'no field';
      const darkFieldDanger = painted(document.querySelector('#plus-state2 .tk-inp:not(select)'));
      const toastTone = () => { const t = document.createElement('div'); t.className = 'utoast'; document.body.appendChild(t); const v = getComputedStyle(t).getPropertyValue('--utone').trim().toLowerCase(); t.remove(); return v; };
      const enterToast = toastTone();
      const enterBg = bg();
      const enterBgImg = bgImg();
      /* CHROME, not just body: the whole-app blue is a token override that reaches
         nav/sidebar by inheritance, so assert an actual chrome surface recolours.
         .apphead (the top nav bar) paints from var(--k-bg); if it were hardcoded it
         would clash on blue and every body-only check would still pass. */
      const head = document.querySelector('.apphead');
      const enterNavBg = head ? getComputedStyle(head).backgroundColor : null;
      const stars = document.getElementById('plus-stars');
      const mark = document.getElementById('plus-mark');
      const mounted = (typeof plusMounted !== 'undefined') && plusMounted;
      const starsSized = !!stars && stars.width > 0 && stars.height > 0;
      /* clientWidth (LAYOUT width), not .width: the drawing-buffer width is set
         to clientWidth||480 so it is never 0 even when hidden — only the laid-out
         width can return the dangerous answer (0 when the pane is not on screen). */
      const markSized = !!mark && mark.clientWidth > 0 && mark.height > 0;

      // 2. Leave to another Settings section — must un-blue AND tear down.
      settingsGo('you');
      await raf();
      const leaveActive = document.body.classList.contains('plus-active');
      const leaveMeaning = meaning();
      const leaveToast = toastTone();
      const leaveBg = bg();
      const leaveBgImg = bgImg();
      const leaveNavBg = head ? getComputedStyle(head).backgroundColor : null;
      const leaveMounted = (typeof plusMounted !== 'undefined') && plusMounted;

      // 3. Re-enter Plus, then leave to the Agents TAB — must not leak off-tab.
      settingsGo('plus');
      await raf();
      const reEnterActive = document.body.classList.contains('plus-active');
      showTab('agents');
      await raf();
      const offTabActive = document.body.classList.contains('plus-active');
      const offTabBg = bg();
      const offTabBgImg = bgImg();

      return { enterMeaning, leaveMeaning, whiteFields, orgField, pbField, adminKeyField, dkInviteField, dkJoinField, darkFieldDanger, enterToast, leaveToast,
        enterActive, enterBg, enterBgImg, enterNavBg, mounted, starsSized, markSized,
        leaveActive, leaveBg, leaveBgImg, leaveNavBg, leaveMounted,
        reEnterActive, offTabActive, offTabBg, offTabBgImg,
        hasStars: !!stars, hasMark: !!mark, hasHead: !!head,
      };
    });

    await ctx.close();
    results[label] = r;

    if (r.error) { problems.push(label + ': ' + r.error); return; }
    // Enter: blue on, canvases mounted and sized.
    if (!r.enterActive) problems.push(label + ': entering Plus did not add body.plus-active');
    if (!GRADIENT_RE.test(r.enterBgImg)) problems.push(label + ': body did not get the navy gradient ground on Plus (backgroundImage ' + r.enterBgImg + ')');
    if (!r.hasHead) problems.push(label + ': .apphead (nav chrome) not found — cannot verify the chrome recoloured');
    if (r.enterNavBg !== NAV_NAVY) problems.push(label + ': the nav chrome (.apphead) did NOT turn navy on Plus (got ' + r.enterNavBg + ', want ' + NAV_NAVY + '), so the whole-app navy is not reaching the chrome');
    if (!r.hasStars || !r.hasMark) problems.push(label + ': the Plus canvases (#plus-stars / #plus-mark) are missing');
    if (!r.mounted) problems.push(label + ': the canvas engine did not mount (plusMounted false) on Plus');
    if (!r.starsSized) problems.push(label + ': #plus-stars has zero size (not laid out / not sized)');
    if (!r.markSized) problems.push(label + ': #plus-mark has zero size (not laid out / not sized)');
    // Leave a section: blue off, torn down.
    if (r.leaveActive) problems.push(label + ': plus-active LEAKED to another Settings section');
    /* #3724: navy pins the meaning colours to the dark look's, whatever the Mac's mode. CONTROL: off Plus in light
       mode they are the light ones again, so this read can tell the two apart. */
    // #4698: no white field is left in the pane; one coming back needs its error border checked here again.
    if (r.pbField !== 'rgb(22, 34, 62)') problems.push(label + ': kosmos#7404: the personal backup restore field is not the dark field: ' + r.pbField);
    if (r.adminKeyField !== 'rgb(22, 34, 62)') problems.push(label + ': kosmos#7892: the admin key entry is not the dark field: ' + r.adminKeyField);
    if (r.dkInviteField !== 'rgb(22, 34, 62)') problems.push(label + ': kosmos#7116: the computer invite field is not the dark field: ' + r.dkInviteField);
    if (r.dkJoinField !== 'rgb(22, 34, 62)') problems.push(label + ': kosmos#7116: the invite paste field is not the dark field: ' + r.dkJoinField);
    if (r.orgField !== 'rgb(22, 34, 62)') problems.push(label + ': CONTROL (#5531): the company join code is not the dark field, so the white count proves nothing: ' + r.orgField);
    if (r.whiteFields !== 0) problems.push(label + ': a white field is back in #plus-flow (' + r.whiteFields + '); check its error border (light red, not coral)');
    if (r.darkFieldDanger !== 'rgb(232, 112, 94)') problems.push(label + ': #3796 a dark sign-in wizard field marked bad did not paint the coral border (got ' + r.darkFieldDanger + ')');
    if (r.enterToast !== '#ff8c82') problems.push(label + ': on Plus the update toast is not the navy-readable red (got ' + r.enterToast + ')');
    if (opts.scheme === 'light' && r.leaveToast !== '#b3261e') problems.push(label + ': CONTROL: off Plus in light mode the toast red is not the light one (got ' + r.leaveToast + ')');
    if (r.enterMeaning !== MEANING_NAVY) problems.push(label + ': on Plus the meaning colours are not the dark ones (got ' + r.enterMeaning + ', want ' + MEANING_NAVY + ')');
    if (opts.scheme === 'light' && r.leaveMeaning !== MEANING_LIGHT) problems.push(label + ': CONTROL: off Plus in light mode the meaning colours are not the light ones (got ' + r.leaveMeaning + ')');
    if (GRADIENT_RE.test(r.leaveBgImg)) problems.push(label + ': the navy gradient ground LEAKED to another Settings section (backgroundImage still ' + r.leaveBgImg + ')');
    if (r.leaveNavBg === NAV_NAVY) problems.push(label + ': the nav chrome (.apphead) stayed navy after leaving Plus, chrome navy LEAKED');
    if (r.leaveMounted) problems.push(label + ': the canvas engine did not tear down on leave (plusMounted still true) — it would burn CPU behind another screen');
    // Leave the tab: no off-tab leak.
    if (!r.reEnterActive) problems.push(label + ': re-entering Plus did not re-apply the skin');
    if (r.offTabActive) problems.push(label + ': plus-active LEAKED to the Agents tab');
    if (GRADIENT_RE.test(r.offTabBgImg)) problems.push(label + ': the navy gradient ground LEAKED to the Agents tab (backgroundImage still ' + r.offTabBgImg + ')');
  }

  await run('light', { scheme: 'light', reduced: false });
  await run('dark', { scheme: 'dark', reduced: false });
  await run('reduced-motion', { scheme: 'light', reduced: true });

  /* #6557: at phone width the hero heading wraps to two lines, and it once inherited a fixed 16px line-height, so the
     lines overlapped by 14px. CONTROL: the heading must actually wrap here, or "no overlap" is true of one line. */
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('file://' + PAGE);
    const h = await page.evaluate(async () => {
      showTab('settings'); settingsGo('plus');
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const el = document.querySelector('.plus-hero-h');
      if (!el || el.offsetParent === null) return { error: 'the hero heading is not shown' };
      const rg = document.createRange(); rg.selectNodeContents(el);
      return { fontPx: parseFloat(getComputedStyle(el).fontSize), rects: Array.from(rg.getClientRects()).map((x) => ({ top: x.top, bottom: x.bottom })) };
    });
    results.phoneHero = h;
    if (h.error) problems.push('phone 390: ' + h.error);
    else if (h.rects.length < 2) problems.push('phone 390: CONTROL: the hero heading did not wrap (' + h.rects.length + ' line), so the overlap read proves nothing');
    /* The line PITCH (top to top), not glyph boxes, which vary with the font: lines closer than the font size overlap. */
    else if (h.rects[1].top - h.rects[0].top < h.fontPx) problems.push('phone 390: #6557 the hero heading lines are ' + Math.round(h.rects[1].top - h.rects[0].top) + 'px apart for a ' + h.fontPx + 'px font, so they overlap');
    await ctx.close();
  }

  await browser.close();

  console.log('  ' + JSON.stringify(results));
  if (problems.length) {
    console.error('render-plus-blue-1615: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-plus-blue-1615: Plus turns the app blue + mounts its canvases on enter, and un-blues + tears down on leave (both schemes + reduced-motion; at 390 the two lines of the hero heading do not overlap; no leak to another section or tab); on Plus the meaning colours and the toast red are the navy-readable ones, its white fields keep the light red, and the dark fields of the sign-in wizard the coral.');
})().catch((e) => { console.error('FAIL  render-plus-blue-1615 threw: ' + (e && e.message || e)); process.exit(1); });
