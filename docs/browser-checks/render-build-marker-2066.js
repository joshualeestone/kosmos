// Browser-check-surface: buildmark
'use strict';

/**
 * kosmos#2066 (as amended by #2658): the board's build marker renders the version in
 * the persistent chrome, reading "beta build v<version>" UNIFORMLY on every channel.
 * Josh (#2658) found a visible "STAGING" badge on a build he read as prod confusing,
 * so the visible badge no longer carries the channel; the staging/prod distinction
 * rides the HOVER TITLE instead (preserving #2066's "which build, staging or prod"
 * safety tell without a per-channel visible treatment).
 *
 * ⚠️ WHY A BROWSER. `web.build-marker-2066.test.js` asserts paintBuildMark's SOURCE.
 * It cannot prove the badge actually RENDERS uniformly -- the #1720 gap (a guard green
 * while the page breaks). The load-bearing assertions are COMPUTED: the visible text and
 * computed style must be IDENTICAL across channels (a regression to a loud staging badge
 * reds this), while the hover TITLES must DIFFER (a regression that drops the channel
 * from the title reds this). Default channel (undefined) renders as prod; no-version hides.
 *
 * Control: on origin/main neither `paintBuildMark` nor `#buildmark` exists, so the first
 * problems fire and the check reds -- it cannot pass against pre-#2066 code.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-build-marker-2066.js
 *
 * ⚠️ HEADED by default, matching the other checks here. HEADED=0 on a machine with no
 * console session; the verdicts are the same -- this asserts computed DOM, not pixels.
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-build-marker-2066: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-build-marker-2066: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto('file://' + PAGE);

  const r = await page.evaluate(() => {
    if (typeof paintBuildMark !== 'function') return { error: 'paintBuildMark is not a function' };
    const el = document.getElementById('buildmark');
    if (!el) return { error: '#buildmark element is missing' };
    const read = () => {
      const cs = getComputedStyle(el);
      return {
        hidden: !!el.hidden,
        cls: el.className || '',
        text: (el.textContent || '').trim(),
        title: el.title || '',
        color: cs.color,
        bg: cs.backgroundColor,
        borderColor: cs.borderTopColor,
        hasVerSpan: !!el.querySelector('.bm-v'),
      };
    };
    paintBuildMark('0.6.26', 'prod');       const prod = read();
    paintBuildMark('0.6.27', 'staging');    const staging = read();
    paintBuildMark('0.6.26', undefined);    const dflt = read();
    paintBuildMark(null, 'staging');        const empty = read();
    return { prod, staging, dflt, empty };
  });

  await browser.close();

  const problems = [];
  const TRANSPARENT = 'rgba(0, 0, 0, 0)';
  if (r.error) {
    problems.push(r.error);
  } else {
    const { prod, staging, dflt, empty } = r;

    // #2658: the VISIBLE badge is uniform "beta build v<version>" on every channel, quiet
    // (no filled badge), no staging treatment. The distinction survives in the title only.
    if (prod.hidden) problems.push('prod: marker is hidden but should show the version');
    if (prod.cls.indexOf('staging') !== -1) problems.push('prod: has a staging class but the badge is uniform now');
    if (prod.text !== 'beta build v0.6.26') problems.push('prod: text is "' + prod.text + '", expected "beta build v0.6.26"');
    if (prod.bg !== TRANSPARENT) problems.push('prod: has a background fill (' + prod.bg + ') - the uniform badge is quiet, not a filled badge');
    if (prod.title.indexOf('prod') === -1) problems.push('prod: hover title "' + prod.title + '" does not name the channel');

    // Staging: the SAME visible badge as prod (no "STAGING", no loud fill, no .bm-v span).
    if (staging.hidden) problems.push('staging: marker is hidden but should show the version');
    if (staging.cls.indexOf('staging') !== -1) problems.push('staging: still has the staging class - #2658 removed the visible staging treatment');
    if (staging.text.indexOf('STAGING') !== -1) problems.push('staging: visible text "' + staging.text + '" still says STAGING - it must be the uniform "beta build v<version>"');
    if (staging.text !== 'beta build v0.6.27') problems.push('staging: text is "' + staging.text + '", expected "beta build v0.6.27"');
    if (staging.hasVerSpan) problems.push('staging: still renders a .bm-v span - the old loud badge markup was not removed');

    // UNIFORMITY (computed, load-bearing): the visible treatment is identical to prod, so a
    // regression to a loud coloured staging badge reds this even if the class were absent.
    if (staging.bg !== prod.bg) problems.push('staging: background (' + staging.bg + ') differs from prod (' + prod.bg + ') - the visible badge must be uniform now');
    if (staging.color !== prod.color) problems.push('staging: ink (' + staging.color + ') differs from prod - the visible badge must be uniform now');

    // THE SURVIVING DISTINCTION (control that can return the dangerous answer): the channel
    // is named in the title, and staging's title differs from prod's. If the distinction
    // vanished entirely (uniform title too), this fires.
    if (staging.title.indexOf('staging') === -1) problems.push('staging: hover title "' + staging.title + '" does not name the staging channel - the distinction is lost');
    if (staging.title === prod.title) problems.push('CONTROL: staging and prod hover titles are identical ("' + staging.title + '") - the channel distinction vanished entirely');

    // Default channel (undefined) renders as prod: uniform text, prod title.
    if (dflt.text !== 'beta build v0.6.26') problems.push('default channel: text is "' + dflt.text + '", expected "beta build v0.6.26"');
    if (dflt.title.indexOf('prod') === -1) problems.push('default channel (undefined): hover title "' + dflt.title + '" does not fall to prod');

    // No version -> hidden, never a flash of "unknown" or an empty badge.
    if (!empty.hidden) problems.push('no-version: marker is visible but should be hidden until a version exists (cls="' + empty.cls + '", text="' + empty.text + '")');
  }

  console.log('  ' + JSON.stringify(r));
  if (problems.length) {
    console.error('render-build-marker-2066: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-build-marker-2066: the badge reads "beta build v<version>" uniformly on both channels (identical visible treatment), the channel distinction rides the hover title, an absent channel falls to prod, and no version hides.');
})();
