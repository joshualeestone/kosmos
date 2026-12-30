// Browser-check-scope: page  (#4119: it sweeps every field and control on the page, so it runs on any page change; tools/bc-pr-select.js)
/**
 * The field and control invariants, measured in a real browser, in BOTH schemes.
 *
 * ⚠️ WHY THIS EXISTS. Two thirds of the `screen-pass` diff was CSS, and CSS had
 * no standing guard at all -- `node --test` reads source, and source is exactly
 * what lied. That branch found THREE separate rules that lost the cascade and
 * read in the diff as if they had worked (`#firstrun .inp` beating
 * `.fr-youfield input`, `#d-instr` beating the `.dbox` treatment, and a
 * `.agauge` margin that restated a value it already had). A rule that loses the
 * cascade is identical to a rule that is not there, and only the ELEMENT knows
 * which one is winning.
 *
 * ⚠️ AND IT RUNS IN DARK AS WELL AS LIGHT, because the app carries two token
 * systems (`--label`/`--bg`/`--bg-elevated` and `--k-ink`/`--k-bg`/`--k-surface`)
 * that are equal in light and divergent in dark. Every defect of that class this
 * project has shipped was invisible in light: a light-only check is measuring
 * agreement between the two systems, not correctness of either.
 *
 * ⚠️ EVERY CHECK PRINTS ITS DENOMINATOR. "All 6 selects share one appearance"
 * and "all 0 selects share one appearance" are the same sentence, and a checker
 * that says only OK cannot be caught doing nothing.
 *
 * Not part of `npm test` -- it needs a browser, and this repo has no
 * dependencies. See README.md in this directory for the sandboxed recipe.
 *
 *   NODE_PATH=<pw>/node_modules node docs/browser-checks/render-fields.js [base]
 */
const pw = require('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:4399';
const ENGINES = ['webkit', 'chromium'];

/* ⚠️ WEBKIT FIRST AND NOT OPTIONAL. Kosmos opens the DEFAULT browser
   (`/usr/bin/open`, install/setup.sh), which on a stock Mac is Safari, and
   WebKit renders a `menulist` select differently from Chromium: a declared 20px
   radius comes back 5px and the padding is dropped. A Chromium-only check
   passes that defect. */

const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
const parse = (s) => {
  const m = String(s).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  /* #4433: a color-mix() background computes to `color(srgb r g b [/ a])`, channels 0 to 1 (as
     render-reload-toast reads it). Unread, every control on such a container measured null and failed
     as "no separation" without a number, so the check could neither pass nor catch a real defect there. */
  const c = String(s).match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
  const ch = (v) => Math.min(1, Math.max(0, +v)) * 255;   // an out-of-gamut component is clamped, never 306
  return c ? { r: ch(c[1]), g: ch(c[2]), b: ch(c[3]), a: c[4] === undefined ? 1 : +c[4] } : null;
};
const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
const L = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
/* ⚠️ `bgOn` IS NOT OPTIONAL FOR A TRANSPARENT BACKGROUND. This composited only
   the FOREGROUND, so `ratio(border, 'rgba(0,0,0,0)')` measured the border
   against opaque BLACK — and `.dbox .btn` computes exactly that background
   today, so the new button path fed it that input on every run. It happened not
   to misfire (gold-deep against black is nowhere near 1:1), which is the worst
   kind of not-misfiring. A transparent background means "whatever is behind
   it", so the caller passes what that is. */
const ratio = (fgStr, bgStr, bgOn) => {
  let bg = parse(bgStr); let fg = parse(fgStr);
  if (!fg || !bg) return null;
  if (bg.a === 0 && bgOn) { const under = parse(bgOn); if (under) bg = under; }
  else if (bg.a < 1 && bgOn) { const under = parse(bgOn); if (under) bg = over(bg, under); }
  if (fg.a < 1) fg = over(fg, bg);
  const la = L(fg), lb = L(bg);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return +(((hi + 0.05) / (lo + 0.05)).toFixed(2));
};

/* ⚠️ THE INSTRUMENT VALIDATES ITSELF BEFORE IT MEASURES ANYTHING. A contrast
   function that is wrong is indistinguishable from a design that is wrong, and
   the first version of this one dropped the alpha -- scoring a `.26` border at
   18:1 instead of 1.77:1 and reading entirely plausible either way. */
function selfCheck() {
  const cases = [
    ['rgb(0,0,0)', 'rgb(255,255,255)', 21],
    ['rgb(119,119,119)', 'rgb(255,255,255)', 4.48],
    ['rgb(255,255,255)', 'rgb(255,255,255)', 1],
    ['rgba(0,0,0,0)', 'rgb(255,255,255)', 1],      // transparent == the ground
    ['rgba(0,0,0,1)', 'rgb(255,255,255)', 21],     // opaque == solid
    ['rgba(20,22,26,0.26)', 'rgb(255,255,255)', 1.78],
    // #4433 review: the color(srgb) form (a color-mix() background) is validated too, channels 0 to 1.
    ['color(srgb 0 0 0)', 'color(srgb 1 1 1)', 21],
    ['color(srgb 0.0784 0.0863 0.102 / 0.26)', 'rgb(255,255,255)', 1.78],
    ['color(srgb 1.5 1 1)', 'rgb(255,255,255)', 1],   // clamped: an out-of-gamut white is white
  ];
  // ⚠️ AND THE TRANSPARENT-BACKGROUND CASE, which the new button path actually
  // feeds and which the list above never exercised: a check validated only on
  // the inputs it does not use is validated on the wrong thing.
  const bgCases = [
    ['rgb(0,0,0)', 'rgba(0,0,0,0)', 'rgb(255,255,255)', 21],   // transparent resolves to what is behind
    ['rgb(255,255,255)', 'rgba(0,0,0,0)', 'rgb(255,255,255)', 1],
  ];
  const bad = cases.filter(([f, b, want]) => Math.abs(ratio(f, b) - want) > 0.02)
    .concat(bgCases.filter(([f, b, on, want]) => Math.abs(ratio(f, b, on) - want) > 0.02));
  if (bad.length) {
    console.log('  FAIL  INSTRUMENT FAILED SELF-CHECK on ' + bad.length + ' known pairs; no result below means anything');
    process.exit(1);
  }
  console.log('  contrast function validated on ' + (cases.length + bgCases.length) + ' known pairs, including transparent backgrounds');
}

/* Everything a person types into. ⚠️ ASKED, NOT LISTED: an earlier version
   named `input[type=text], textarea, select` and was silently blind to
   `type=search`. Name what it is NOT rather than enumerating what it is.
   A NATIVE SLIDER (`type=range`, appearance not none) does not PAINT its computed fill in
   the two engines this check runs: measured 2026-09-25 on a test page (not the board's own
   sliders), chromium and webkit, a slider computing rgb(255,255,255) on a dark card drew the
   card's colour at its edges, even with an explicit white background, while an
   appearance:none control drew white. So "the same fill as its box" measured a colour nobody
   sees; #3690's swarm sliders failed here at the 0.6.95 cut for that reason (two of its four).
   Native sliders are therefore skipped from every field check where the fields are collected
   in measure() (see isNativeSlider), and listed by id; a slider styled appearance:none DOES
   paint its fill, so it stays a field, like a select. */
/* The native sliders the skip is known to drop. Any OTHER slider it would drop FAILS the check:
   a denominator that only prints is not a denominator, and a slider meant to be restyled
   (appearance:none) that lost the cascade would otherwise leave the field checks silently.
   Adding a native slider on purpose means adding its id here. */
const KNOWN_NATIVE_SLIDERS = ['d-swarm-max', 'd-swarm-cap', 'create-swarm-max', 'create-swarm-cap', 'crop-zoom'];
/* The Kosmos+ sign-in wizard (#plus-state2, #3808/#3796) is NOT measured on its real ground
   here. Its navy card (a gradient, #1b2c50 to #0f1d38) is scoped to body.plus-active, which the
   Kosmos+ tab sets (syncPlusChrome) and this check, which unhides panels in place, never does.
   So the wizard reads against the bare page ground instead: its always-dark fields as "recessed
   in light, raised in dark", and #plus-si-enrol-sms's outline (about 2.2:1 on the real card) as
   invisible in light. Found at the 0.6.95 cut. Setting plus-active here would not help: the
   card and body paint gradients, so ground(), which reads only backgroundColor, would find no
   ground at all; and it would recolour the page for every other field.
   So these are skipped, by name and no wider, from the cross-scheme check (fields) and the
   button-boundary check (the one secondary button), the two that failed. The per-scheme "same
   fill" check and the boundary check for the wizard's primary (.uprime) buttons still run on
   the same wrong ground: they pass today by margin (the #2f57c4 border is about 3:1 on the
   dark bare ground; the #16223e fill only about 1.2:1 there, against a 1.03 bar), so a pass
   there says little about the real card, and a future failure there is likely this same
   artifact before it is a defect. A NEW #plus-state2 field fails here until
   it is added. (The connected flow's white enrol fields in #plus-flow, measured here too, were
   removed in #4698: they could never show.)
   ⚠️ WHAT COVERS THE WIZARD INSTEAD IS NARROWER: render-plus-signin-3478 navigates to the tab
   for real (chromium only) and pins the fields' fill and text colour and that the secondary
   button has a solid stroke; it does NOT measure the fields' border or the button's stroke
   AGAINST the card. That gap is kosmos#3841, not this change. */
/* #5628: the company sign-in's two fields (the computer's name, the second-step code) and its two secondary buttons
   (Sign in with your company, Text me again) sit on the same navy card, so they are skipped here by name too. What
   covers the fields there: render-plus-signin-3478 counts them and measures their fill, text and border on the card. */
/* #5531: the company join code (#plus-org-code) is the panel's always-dark field too (the wizard's style, on the same navy
   card), so it is skipped here by name for the same reason. What covers it on its real ground: render-plus-blue-1615 pins
   its dark fill (a control), and render-plus-signin-3478 pins its fill and text colour with the wizard's. */
/* #5995: the name box on the email step (#plus-si-computer) is one more always-dark field on the same navy card, so it
   is skipped here by name for the same reason. What covers it on its real ground: render-plus-signin-3478 counts it
   among the card's fields and measures their fill, text and border there, and render-plus-computer-name-5995 measures
   its label, its hint and where it sits. */
/* kosmos#6596 step 8: the key-changed panel's secondary button (Accept the new key) sits on the same navy card, so it is
   skipped here by name for the same reason. What covers it on its real ground: render-plus-signin-3478's WIZ_SEP
   measures every secondary button in the card (face and stroke) against the navy, in both engines and themes. */
/* kosmos#7404: personal backup's restore field (#pb-restore-code) is the same always-dark field on the same navy card,
   so it is skipped here by name for the same reason. What covers it on its real ground: render-plus-blue-1615 pins its
   dark fill (pbField, red without the #pb rule). */
/* kosmos#7892: the admin key's list entry (#plus-org-adminkey-entry, read only, in #plus-org) is the same always-dark
   field on the same navy card, so it is skipped here by name for the same reason. What covers it on its real ground:
   render-plus-blue-1615 pins its dark fill (adminKeyField). */
const PLUS_WIZARD_FIELDS = new Set(['#plus-org-adminkey-entry', '#plus-org-dkinvite-text', '#plus-org-dkjoin-text', '#pb-restore-code', '#plus-signin-email', '#plus-si-code-in', '#plus-si-second-in', '#plus-si-phone', '#plus-si-secret', '#plus-si-enrol-code', '#plus-si-name', '#plus-org-code', '#plus-si-company-name', '#plus-si-company-second', '#plus-si-computer']);   // field loop keys carry '#'
const PLUS_WIZARD_BUTTONS = new Set(['plus-si-enrol-sms', 'plus-signin-company', 'plus-si-company-resend', 'plus-si-keychanged-accept']);   // the button loop compares BARE ids
const FIELDS = 'input:not([type=button]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=submit]), textarea, select';
/* ⚠️ BUTTONS TOO, and their absence was a hole shaped exactly like the defect
   this branch shipped: `#cstep-made`'s buttons sat at 1.05:1 against their own
   card and this script reported OK, because it measured FIELDS and a button is
   not one. Mona Lisa widened the equivalent check on the pack and coverage went
   26 -> 229 controls, from one word in a selector.
   ⚠️ THE INVARIANT IS NOT THE SAME FOR BOTH. A field is RECESSED and a button is
   RAISED, so "same fill as its container" is a defect for one and normal for the
   other. What holds for both is weaker and truer: a control must be
   distinguishable from its container by AT LEAST ONE channel — fill or border. */
const BUTTONS = 'button, input[type=button], input[type=submit]';

/* #4734: WAIT ON THE CONTROLS, NOT ON NETWORK QUIET. `networkidle` is a guess about quiet, not a fact about the page:
   it can fire before the page has drawn everything (a timer, not a request, adds the late controls) and on a page that
   polls it may never fire. Measured 2026-10-02 on this board (Agent1s, load 4.3, webkit and chromium x3): 100 fields
   from DOMContentLoaded; buttons 431-432 at DOMContentLoaded, 432-434 at load, 434 at networkidle and once settled, so
   2-3 buttons arrive after load. networkidle happened to catch them in all six runs; nothing guaranteed it.
   So: load, then the board's FIRST /api/status poll ANSWERED (probably what paints the late controls: the timing was
   measured, the cause was not; review round 1: a counts
   window alone could close before a slow poll answered, which networkidle never allowed; and `card` being defined says
   nothing, it is a hoisted declaration), then the field and button counts unchanged for SETTLE_MS. A poll that never
   answers within SETTLE_MAX_MS of being registered, or counts that never settle within SETTLE_MAX_MS after it (so up to
   about twice that in all), is a FAILURE, never a measurement taken anyway. */
const SETTLE_MS = 1500;
const SETTLE_MAX_MS = 20000;
/* #4734: floors on WHAT WAS MEASURED, so the WRONG PAGE (a 404, a stub, a wrong base URL) cannot pass over a short list.
   NOT a guard on a dead page script: about 100 fields and 430 buttons are static HTML, so a page whose script died
   still clears both floors (review round 1); that case is the page errors and the answered poll. About half of what
   this check MEASURED on 2026-10-02
   (96 fields in both engines; 388 visible buttons in webkit, 372 in chromium; the page holds 100 and 434, some
   excluded or not visible): a control legitimately removed does not trip it; a page that rendered only its shell
   does. */
const FIELD_FLOOR = 50;
const BUTTON_FLOOR = 200;
async function settle(page, polled) {
  const t0 = Date.now();
  if (polled) {
    try { await polled; } catch { throw new Error(`the board's first /api/status poll did not answer in ${SETTLE_MAX_MS} ms`); }
  }
  let last = null; let since = Date.now();
  for (;;) {
    const s = await page.evaluate(([f, b]) => ({ f: document.querySelectorAll(f).length, b: document.querySelectorAll(b).length }), [FIELDS, BUTTONS]);
    const key = `${s.f}/${s.b}`;
    if (key !== last) { last = key; since = Date.now(); }
    if (Date.now() - since >= SETTLE_MS) return { fields: s.f, buttons: s.b, ms: Date.now() - t0 };
    if (Date.now() - t0 > SETTLE_MAX_MS) throw new Error(`the page did not settle in ${SETTLE_MAX_MS} ms (last ${key}, fields/buttons)`);
    await page.waitForTimeout(100);
  }
}
/* #4734: THE CONTROL, run once per engine before anything is measured. A page that adds three fields 1.2 s after it
   loads, with no request at all: networkidle must MISS them (that is the hole) and settle must SEE them (that is the
   fix). If networkidle sees them, the control could not tell the two apart and says so; if settle misses them, no
   measurement below means anything. */
async function settleSelfCheck(engine) {
  const LATE = 'data:text/html,<body><script>setTimeout(function(){for(var i=0;i<3;i++)document.body.appendChild(document.createElement("input"))},1200)</script></body>';
  const browser = await pw[engine].launch();
  try {
    const page = await browser.newPage();
    await page.goto(LATE, { waitUntil: 'networkidle' });
    const atIdle = await page.evaluate((f) => document.querySelectorAll(f).length, FIELDS);
    const page2 = await browser.newPage();
    await page2.goto(LATE, { waitUntil: 'load' });
    const settled = await settle(page2, null);   // a data: page polls nothing
    return { atIdle, settled: settled.fields };
  } finally { await browser.close(); }
}

async function measure(engine, scheme) {
  const browser = await pw[engine].launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, colorScheme: scheme });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  /* Registered BEFORE goto, so a poll that answers during load is not missed. */
  const polled = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/status', { timeout: SETTLE_MAX_MS });
  polled.catch(() => {});   // awaited (and reported) inside settle; this only stops an early rejection going unhandled
  await page.goto(BASE, { waitUntil: 'load' });
  let out;
  let settled = null;
  try {
  settled = await settle(page, polled);   // #4734: throws (reported as a FAIL by the catch at the bottom) rather than measuring an unsettled page
  out = await page.evaluate((sel) => {
    /* The wizard covers the board, so it stays hidden -- and is EXCLUDED from
       the unhide sweep below, which previously put it straight back. A line
       stating an intent the next line reverses is worse than no line. */
    document.querySelectorAll('[hidden]').forEach((el) => {
      if (el.id !== 'firstrun') el.hidden = false;
    });
    const fr = document.getElementById('firstrun');
    if (fr) fr.hidden = true;
    /* ⚠️ `body *`, not `*`: the latter also forced `head`, `style`, `script` and
       `title` visible, rendering the whole stylesheet and page script as text.
       The badge-vs-dot result survived that (both rects shift together), but any
       absolute-position or viewport assertion added later would have been
       measuring a page the product never draws. */
    document.querySelectorAll('body *').forEach((el) => {
      if (getComputedStyle(el).display === 'none') el.style.display = 'block';
    });
    // A card in the unknown-memory state, which only exists once painted.
    const grid = document.getElementById('grid');
    if (grid && typeof card === 'function') {
      const mk = (pct) => ({ name: 'Probe', sessionName: 'probe', state: 'idle',
        context: { percent: pct }, isNamedOurs: true, nameDerived: true,
        commitments: { state: 'unknown', commitments: [] },
        instructions: { state: 'unknown', editable: false } });
      grid.innerHTML = card(mk(null)) + card(mk(40));
    }
    /* ⚠️ A "NEAREST ANCESTOR MATCHING X" QUERY CANNOT REPORT AN ABSENT X. It
       finds the next match and succeeds, so a container that LOSES its paint
       makes this function skip past it silently -- and the fields it was
       flagging get measured against a different ancestor that happens to
       differ from them. Demonstrated on the design pack: deleting `.dbox`'s
       background turned four flagged fields into four clean ones. The broken
       file scored HEALTHIER than the working one.

       That is the same shape as the orphaned declaration this branch shipped,
       where `#firstrun` lost its background to a parse error and no instrument
       here could see it. So the chain is reported WHOLE, and any ancestor
       carrying a known container class is required to paint. */
    /* ⚠️ DERIVED FROM THE STYLESHEET, NOT LISTED. The first version enumerated
       these from memory and included `modalbox`, which appears nowhere in this
       build — an entry that can never match. The second version then failed on
       `.fr-box` and `.acard`, which are perfectly healthy: one is hidden in this
       fixture and the other holds no fields at all. Both mistakes are the
       enumerate-from-memory habit, the second one inside the fix for the first.
       A container is whatever DECLARES `--field-fill`, which is exactly the set
       whose paint matters to a field, and the stylesheet already knows it. */
    /* ⚠️ A LOST BACKGROUND AND A DECLARED ONE ARE DIFFERENT FACTS, AND THIS
       FILE COULD NOT TELL THEM APART. `#pj-settings-view` and `#pj-add-view`
       are layout wrappers: they say `background: none; border: 0; box-shadow:
       none` on purpose and re-point `--field-fill` for the fields inside them,
       which is how this page gives a field its fill — the field paints itself
       from the token, the container never has to. Requiring every declaring
       container to paint failed all three of them in all four combinations,
       sixteen reds, none of them a defect.
       🔑 THE DISTINCTION IS IN THE STYLESHEET, so it is derived, not listed —
       the same rule the CONTAINERS derivation below already follows. A parse
       error that LOSES a background writes no `background: none` rule, so the
       `#firstrun` case this check exists for still fails. Only an explicit
       declaration exempts, and the exemption is reported by name. */
    const BARE = [];
    const CONTAINERS = (() => {
      const out = new Set();
      /* ⚠️ IDs AS WELL AS CLASSES, and rules INSIDE @media too. The first
         derivation matched only `.class` at the top level, so it silently
         dropped `#firstrun`, `#pj-settings-view` and `#pj-add-view`.
         ⚠️ THIS DOES NOT MAKE THE `#firstrun` BLOCKER VISIBLE TO THIS SCRIPT,
         and an earlier version of this comment claimed it did. The wizard is
         hidden here on purpose, so no field ever walks through it and
         `seenContainers` never records it. That defect is covered by the
         brace-aware scan in the suite, not by this. The derivation is right; the
         claim about what it buys was not. An instrument that
         quotes a defect as its reason and cannot see that defect is the shape
         this file exists to reject, and it took three versions to stop making
         it: enumerate-from-memory, then class-only, then this. */
      const walk = (rules) => {
        for (const rule of rules || []) {
          /* ⚠️ RECURSE AND ALSO INSPECT, never `continue`. An empty CSSRuleList
             is TRUTHY, and with CSS nesting every plain style rule carries one —
             so `if (rule.cssRules) { walk(...); continue; }` sent every rule
             down the recursion and none of them ever had its own style read.
             The derivation returned zero and the run failed loudly, which is the
             only reason this was a two-minute bug rather than a silent one: the
             denominator I added an hour ago caught the instrument, not the app. */
          if (rule.cssRules && rule.cssRules.length) walk(rule.cssRules);
          if (!rule.style || !rule.selectorText) continue;
          /* Collected BEFORE the --field-fill gate: the rule that declares the
             fill and the rule that declares `background: none` are usually two
             different rules on the same selector. */
          const bgDecl = (rule.style.getPropertyValue('background')
            || rule.style.getPropertyValue('background-color') || '').trim();
          if (/^(none|transparent|rgba\(0,\s*0,\s*0,\s*0\))$/i.test(bgDecl)) {
            /* ⚠️ KEEP THE SELECTOR, NOT TOKENS PULLED OUT OF IT, AND ASK THE
               ELEMENT. Two earlier versions took tokens and both were wrong in
               ways a token can never express:
                 `.dbox .btn {transparent}`  marked the ANCESTOR .dbox
                 `.pjcol.pjsplit {none}`     marked plain .pjcol, which PAINTS
                                             (background: var(--k-surface))
                                             and only goes bare when it ALSO
                                             carries .pjsplit
                 `.x:hover {transparent}`    marks .x, though nothing about a
                                             hover describes the resting state
               A class name cannot carry "only when combined with", "only as a
               descendant" or "only while hovered". `element.matches(selector)`
               carries all three for free, so the selector is kept whole and
               the question is asked of the ELEMENT that actually failed to
               paint. */
            /* ⚠️ WITH ITS MEDIA CONDITION. `matches()` knows nothing about
               @media, so a rule inside a block that does NOT currently apply
               would still excuse an element. Zero such rules exist in this
               build today, which is exactly why it is worth carrying: it
               fails in the EXCUSING direction, so the day someone adds one,
               a container that lost its background goes quiet instead of
               red. Condition captured here and evaluated at match time. */
            let media = '';
            for (let r2 = rule.parentRule; r2; r2 = r2.parentRule) {
              if (r2.media && r2.conditionText) media = media ? `${media} and ${r2.conditionText}` : r2.conditionText;
            }
            BARE.push({ sel: rule.selectorText, media });
          }
          if (!rule.style.getPropertyValue('--field-fill')) continue;
          for (const m of rule.selectorText.matchAll(/[.#]([a-z][a-z0-9_-]*)/gi)) {
            out.add(m[0]);   // keep the sigil: '.dbox' and '#firstrun' are different questions
          }
        }
      };
      for (const sheet of document.styleSheets) {
        try { walk(sheet.cssRules); } catch { /* cross-origin, not ours */ }
      }
      return [...out];
    })();
    const seenContainers = new Set();
    const ground = (el) => {
      let first = null;
      const mute = [];
      const bareSeen = [];
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        const bg = getComputedStyle(n).backgroundColor;
        const cls = String(n.className || '').split(' ');
        const known = CONTAINERS.find((c) =>
          (c[0] === '.' ? cls.includes(c.slice(1)) : n.id === c.slice(1)));
        const paints = bg && bg !== 'rgba(0, 0, 0, 0)';
        if (known) {
          seenContainers.add(known);
          /* Declared-transparent is asked of THIS element, so a rule that only
             applies in combination, as a descendant, or on a state cannot
             excuse it. A LOST background matches no such rule and still fails,
             which is the case this whole check exists for. */
          if (!paints) {
            const declared = BARE.some((b) => {
              try {
                if (b.media && !window.matchMedia(b.media).matches) return false;
                return n.matches(b.sel);
              } catch { return false; }
            });
            (declared ? bareSeen : mute).push(known);
          }
        }
        if (paints && !first) {
          first = { bg, name: n.id ? '#' + n.id : '.' + String(n.className).split(' ')[0] };
        }
      }
      return first ? { ...first, mute, bareSeen } : { bg: null, name: '(page)', mute, bareSeen };
    };
    /* An arrow drawn as an ELEMENT rather than as a background gradient: a
       visible, non-interactive graphic sitting inside the control's own label
       or wrapper. `pointer-events: none` is what makes it decoration rather
       than a second control, so it is required, not assumed. */
    const drawnIndicator = (el) => {
      const holder = el.closest('label') || el.parentElement;
      if (!holder) return false;
      for (const n of holder.querySelectorAll('svg, i, span')) {
        if (n === el || n.contains(el)) continue;
        if (!n.getClientRects().length) continue;
        const cs = getComputedStyle(n);
        if (cs.pointerEvents !== 'none') continue;
        if (cs.position === 'absolute' || n.tagName.toLowerCase() === 'svg') return true;
      }
      return false;
    };
    // Native sliders paint no field fill (see the note above FIELDS): skipped from every field
    // check and listed by id; one not in KNOWN_NATIVE_SLIDERS FAILS (the guard on growth). An engine that does not report
    // `appearance` (undefined) gets the slider MEASURED, the safe side.
    const isNativeSlider = (el) => {
      if (el.tagName.toLowerCase() !== 'input' || el.type !== 'range') return false;
      const a = getComputedStyle(el).appearance;
      return a !== undefined && a !== 'none';
    };
    // One pass: each element is judged once, so the count and the filter cannot disagree.
    const nativeSliders = [], keptEls = [];
    let unnamed = 0;
    for (const el of document.querySelectorAll(sel)) {
      if (isNativeSlider(el)) nativeSliders.push(el.id || `input[type=range][${unnamed++}]`); else keptEls.push(el);
    }
    const fields = keptEls.map((el) => {
      const c = getComputedStyle(el);
      const g = ground(el);
      return { id: el.id || el.tagName.toLowerCase(), tag: el.tagName.toLowerCase(),
        fill: c.backgroundColor, border: c.borderTopColor, borderW: c.borderTopWidth, appearance: c.appearance,
        radius: c.borderTopLeftRadius, box: g.bg, boxName: g.name, mute: g.mute, bareSeen: g.bareSeen,
        arrows: (c.backgroundImage.match(/linear-gradient/g) || []).length,
        indicator: el.tagName.toLowerCase() === 'select' ? drawnIndicator(el) : false };
    });
    // #3501: the unknown-memory caption badge (.membadge.unk) was removed, so the
    // caption-vs-presence-dot overlap check no longer has a subject.
    // The list row's unknown cell must carry a word, never a blank.
    let listCell = null;
    if (typeof lrow === 'function') {
      const html = lrow({ name: 'Probe', sessionName: 'probe', state: 'idle',
        context: { percent: null }, isNamedOurs: true, nameDerived: true,
        commitments: { state: 'unknown', commitments: [] },
        instructions: { state: 'unknown', editable: false } });
      const box = document.createElement('div');
      box.innerHTML = html;
      const pct = box.querySelector('.pct');
      if (pct) {
        /* ⚠️ VISIBLE TEXT ONLY. Reading `textContent` counts the `.vh`
           screen-reader span, so a cell containing ONLY hidden words scores as
           populated -- which is the exact defect this check exists to catch,
           and the mutation run proved it: blanking the visible cell left this
           reporting "memory unknown" and passing. The same mistake as asserting
           /Memory unknown/ against markup where a ring's aria-label already
           said it. Strip the hidden nodes, then read what is left. */
        const vis = pct.cloneNode(true);
        vis.querySelectorAll('.vh').forEach((n) => n.remove());
        listCell = vis.textContent.trim();
      }
    }
    const buttons = [...document.querySelectorAll('button, input[type=button], input[type=submit]')]
      .filter((el) => el.getClientRects().length)
      .map((el) => {
        const c = getComputedStyle(el);
        const g = ground(el);
        return { id: el.id || (el.textContent || '').trim().slice(0, 18) || 'button',
          fill: c.backgroundColor, border: c.borderTopColor, borderW: c.borderTopWidth,
          box: g.bg, boxName: g.name };
      });
    return { fields, nativeSliders, buttons, listCell, seenContainers: [...seenContainers], containers: CONTAINERS, bare: [...BARE] };
  }, FIELDS);
  } finally {
    // ⚠️ Without this a throw inside the evaluate leaks the browser and the
    // script dies on an unhandled rejection, losing its own FAILED: line and
    // its exit code — a checker that cannot report its own failure.
    await browser.close();
  }
  return { ...out, errs, settled };
}

let failures = 0;   // module scope (#4734): the bottom catch reports the true count, not "1"
(async () => {
  selfCheck();
  const fail = (msg) => { failures += 1; console.log('  FAIL  ' + msg); };

  for (const engine of ENGINES) {
    const ctl = await settleSelfCheck(engine);
    console.log(`  ${engine} settle control: networkidle saw ${ctl.atIdle} of 3 late fields, settle saw ${ctl.settled}`);
    if (ctl.settled !== 3) { console.log(`  FAIL  INSTRUMENT FAILED SELF-CHECK: settle missed fields added late (${ctl.settled} of 3); no result below means anything`); process.exit(1); }
    if (ctl.atIdle === 3) console.log('  note: networkidle caught the late fields this time, so this run cannot show the old wait\'s hole (settle still saw them)');
    const seen = {};
    for (const scheme of ['light', 'dark']) {
      const r = await measure(engine, scheme);
      seen[scheme] = r;
      console.log(`\n== ${engine} / ${scheme} ==  fields ${r.fields.length}, page errors ${r.errs.length}`);
      console.log(`  native sliders not measured (they paint no field fill): ${r.nativeSliders.length}${r.nativeSliders.length ? ' - ' + r.nativeSliders.join(', ') : ''}`);
      // The Kosmos+ wizard skips are PRINTED (this file names what it leaves out) and each listed
      // id must still be on the page, so a rename cannot leave a dead entry behind.
      const measuredFieldIds = new Set(r.fields.map((f) => '#' + f.id));
      const measuredButtonIds = new Set((r.buttons || []).map((b) => b.id));
      console.log(`  Kosmos+ wizard skipped (not on its real ground here): ${PLUS_WIZARD_FIELDS.size} fields, ${PLUS_WIZARD_BUTTONS.size} button - ${[...PLUS_WIZARD_FIELDS, ...PLUS_WIZARD_BUTTONS].join(', ')}`);
      for (const id of PLUS_WIZARD_FIELDS) if (!measuredFieldIds.has(id)) fail(`${engine}/${scheme} ${id} is in PLUS_WIZARD_FIELDS but is not on the page: remove it or rename it there`);
      for (const id of PLUS_WIZARD_BUTTONS) if (!measuredButtonIds.has(id)) fail(`${engine}/${scheme} button ${id} is in PLUS_WIZARD_BUTTONS but is not on the page: remove it or rename it there`);
      for (const id of r.nativeSliders) if (!KNOWN_NATIVE_SLIDERS.includes(id)) fail(`${engine}/${scheme} slider ${id} is skipped as native but is not in KNOWN_NATIVE_SLIDERS: ${id.startsWith('input[type=range][') ? 'give it an id and add the id there' : 'add it there'} if it is meant to be a native slider, or restyle it (appearance:none) to be measured as a field`);
      for (const e of r.errs) fail(`${engine}/${scheme} ${e}`);

      /* ⚠️ A DENOMINATOR THAT ONLY PRINTS IS NOT A DENOMINATOR. Containers,
         buttons and both fixtures already fail when their count is zero; fields
         and selects only printed theirs — so a renamed control, a new input
         type or a page that rendered nothing would run every loop below over an
         empty array and the script would say OK. The exact silent-skip shape
         this file rejects one screen down. */
      if (!r.fields.length) fail(`${engine}/${scheme} no fields were found, so every field verdict below is over an empty set`);
      /* #4734: and a FLOOR, not just "not zero": a page that drew a fraction of itself measured a fraction and passed. */
      if (r.fields.length < FIELD_FLOOR) fail(`${engine}/${scheme} only ${r.fields.length} fields measured (floor ${FIELD_FLOOR}; 96 on 2026-10-02), so the page did not draw itself`);
      if ((r.buttons || []).length < BUTTON_FLOOR) fail(`${engine}/${scheme} only ${(r.buttons || []).length} buttons measured (floor ${BUTTON_FLOOR}; 372-388 on 2026-10-02), so the page did not draw itself`);
      if (r.settled) console.log(`  settled after ${r.settled.ms} ms on ${r.settled.fields} fields, ${r.settled.buttons} buttons`);
      const selects = r.fields.filter((f) => f.tag === 'select');
      console.log(`  selects ${selects.length}`);
      if (!selects.length) fail(`${engine}/${scheme} no selects were found, so the appearance and arrow checks ran over nothing`);
      for (const s of selects) {
        if (s.appearance !== 'none') fail(`${engine}/${scheme} select #${s.id} renders the browser's own control (appearance: ${s.appearance})`);
        /* ⚠️ TWO MECHANISMS DRAW THIS ARROW AND THIS LINE KNEW ONE. `#pj-sort`
           sets `appearance: none` and draws a real `<svg class="sortctl-i">`
           chevron beside itself, so it reports 0 gradients while being perfectly
           correct on screen. The old assertion tested the TECHNIQUE; what a
           reader cares about is whether an arrow is there. A select with
           neither still fails, which is the case worth catching. */
        if (s.arrows !== 2 && !s.indicator) fail(`${engine}/${scheme} select #${s.id} has no arrow at all: ${s.arrows} gradients and no indicator element beside it`);
      }
      const byGrad = selects.filter((s) => s.arrows === 2).length;
      const byEl = selects.filter((s) => s.arrows !== 2 && s.indicator).length;
      console.log(`  select arrows: ${byGrad} drawn in CSS, ${byEl} drawn as an element`);
      /* ⚠️ WITHOUT THIS, ACCEPTING THE SECOND MECHANISM WOULD HIDE THE FIRST
         ONE VANISHING. If the gradient pair were dropped from `.dbox select,
         .pjcol select` every one of those selects would go bare, and a check
         that accepts "either" would pass them all on the strength of an
         indicator they do not have. So the CSS mechanism must still be in use. */
      if (!byGrad) fail(`${engine}/${scheme} no select draws its arrow in CSS any more, so the gradient arrow has been lost everywhere`);
      const radii = new Set(selects.map((s) => s.radius));
      if (radii.size > 1) fail(`${engine}/${scheme} selects disagree on radius: ${[...radii].join(', ')}`);

      // ⚠️ A field must never be the same fill as the box it sits in.
      let level = 0;
      for (const f of r.fields) {
        if (!f.box || !f.fill) continue;
        const rr = ratio(f.fill, f.box);
        if (rr !== null && rr < 1.03 && parse(f.fill).a > 0.5) {
          level += 1;
          fail(`${engine}/${scheme} field #${f.id} is the same fill as ${f.boxName} (${f.fill})`);
        }
      }
      console.log(`  fields level with their container: ${level}`);

      /* #1800: THE TWO TEXTAREAS ON THE CREATE FLOW ARE ONE CONTROL AND MUST LOOK IT.
         `#create-instr` (describe it yourself) and `#import-text` (paste an agent file)
         are the same kind of box a person types into, on the same screen, and the
         second shipped with width only: browser-default fill, no border, no radius.
         The generic level check above caught it in light (white on the card's white)
         and the scheme-flip check caught it in dark, both by accident of the default
         colours. This pins the intent directly, so it fails when the two drift for ANY
         reason, not only when the default happens to match the card.
         ⚠️ FLOOR FIRST: both must be REACHED. A renamed id would make a same-appearance
         test vacuously true. (Presence in `r.fields` is a DOM query, not a visibility
         test: a panel this fixture stopped unhiding would still be measured, with
         computed values, so that case is not what this floor guards.) */
      const instr = r.fields.find((f) => f.id === 'create-instr');
      const imp = r.fields.find((f) => f.id === 'import-text');
      if (!instr || !imp) {
        fail(`${engine}/${scheme} #1800 floor: create-instr ${instr ? 'seen' : 'MISSING'}, import-text ${imp ? 'seen' : 'MISSING'}; the pair check cannot run`);
      } else {
        /* ⚠️ BORDER AND RADIUS, NOT FILL. The fill is `--field-fill`, which each container
           sets so a field is never its own card's colour: measured on the fix, #create-instr
           is white on the paper panel and #import-text is paper on the white rolepick card
           (light), and k-surface vs bg in dark. Same rule, different resolved colour, BY
           DESIGN. A first version of this check compared fills and went red on a correct
           build; what the shared rule actually guarantees is the dressing (border colour,
           radius) and that each box stands apart from ITS OWN container, asserted below.
           ⚠️ THAT SECOND ASSERTION IS NOT A DUPLICATE OF THE GENERIC LEVEL CHECK ABOVE. The
           generic loop skips any fill with alpha <= 0.5 and dir() returns n/a at alpha 0,
           so a fully TRANSPARENT #import-text passes both of them; this line is the only
           one that goes red on it. Do not remove it as redundant. */
        /* Border WIDTH too: colour and radius alone stay identical under
           `border-width: 0`, which removes exactly the edge the defect was about. */
        const same = instr.border === imp.border && instr.borderW === imp.borderW && instr.radius === imp.radius;
        if (!same) fail(`${engine}/${scheme} #1800 #import-text is not dressed like #create-instr: border ${imp.borderW} ${imp.border} vs ${instr.borderW} ${instr.border}, radius ${imp.radius} vs ${instr.radius}`);
        const rr = imp.box && imp.fill ? ratio(imp.fill, imp.box) : null;
        if (rr === null || rr < 1.03) fail(`${engine}/${scheme} #1800 #import-text is not distinguishable from ${imp.boxName} (${imp.fill} on ${imp.box}); in light that pair is --field-fill=var(--bg) paper on the card's --bg-elevated, so a token nudge toward white lands here, not only a rule change`);
        console.log(`  #1800 import box dressed like its sibling textarea: ${same ? 'yes' : 'NO'}; apart from ${imp.boxName} at ${rr === null ? 'n/a' : rr.toFixed(2)} (${imp.fill} on ${imp.box})`);
      }

      /* ⚠️ EVERY CONTROL, BY EITHER CHANNEL. A button whose fill matches its
         container is fine — that is what raised-with-a-border looks like — and a
         button that matches on BOTH fill and border is invisible. The threshold
         is deliberately low (1.5): this asks "is there any separation at all",
         not "does it clear WCAG", which is a separate and recorded question. */
      /* ⚠️ ONLY BUTTONS THAT CLAIM A BOUNDARY. The first version checked every
         `<button>` and fired on the tabs, the logo and the back links — text
         affordances whose legibility is TEXT contrast, not boundary contrast.
         Over-scoping, in the fix for an under-scoping hole.
         The rule that holds: if a button DECLARES a border or a fill, that
         declaration has to actually separate it from its container. A button
         declaring neither is a text affordance and out of scope — counted
         separately so the split is visible rather than assumed. */
      let invisible = 0;
      let bordered = 0;
      let textual = 0;
      let faint = 0;
      for (const b of (r.buttons || [])) {
        if (!b.box) continue;
        if (PLUS_WIZARD_BUTTONS.has(b.id)) continue;   // off its real ground here (see the top)
        /* ⚠️ READ OFF THE COMPUTED VALUE, NOT OFF THE RATIO. `declaresFill` was
           `f !== 1`, which conflates "declares no fill" with "declares a fill
           IDENTICAL to its container" — and the second is precisely the
           invisible-control defect this block exists to catch. A button painted
           the same colour as its card was being filed as a text affordance and
           skipped. (That is the shape of the very rule this check was written
           after: `.dbox .btn { background: var(--k-surface) }` on a
           `--k-surface` card, which stayed in scope only because it happened to
           carry a border.) */
        const fillParsed = parse(b.fill);
        const declaresFill = Boolean(fillParsed && fillParsed.a > 0);
        const hasBorder = b.borderW !== '0px' && ratio(b.border, b.fill, b.box) !== 1;
        const f = ratio(b.fill, b.box, b.box);
        if (!hasBorder && !declaresFill) { textual += 1; continue; }
        bordered += 1;
        const bd = hasBorder ? ratio(b.border, b.box, b.box) : null;
        const best = Math.max(f === null ? 0 : f, bd === null ? 0 : bd);
        /* ⚠️ 1.1, NOT 1.5, AND THE DIFFERENCE IS THE CHECK'S HONESTY. The comment
           above says this asks "is there any separation at all", and 1.5 asked
           something closer to "does it clear WCAG" — which failed six
           pre-existing controls (the role-picker cards, the toggles, the burger)
           that are instances of the product-wide faint-boundary question already
           recorded for Josh as ONE decision. A standing check that fails on a
           recorded open design question is a check people switch off.
           So: fail only on no separation at all, and PRINT how many sit under
           3:1 so the recorded question stays visible without blocking. */
        if (best < 1.1) {
          invisible += 1;
          fail(`${engine}/${scheme} button ${b.id} claims a boundary that does not separate it from ${b.boxName}: fill ${f}:1, border ${bd === null ? 'none' : bd + ':1'}`);
        }
        if (best < 3) faint += 1;
      }
      console.log(`  buttons: ${(r.buttons || []).length} total, ${bordered} claiming a boundary, ${textual} text-only, ${invisible} with no separation`);
      console.log(`  boundaries under WCAG 1.4.11's 3:1 (recorded for Josh, not a failure here): ${faint}`);
      if (!bordered) fail(`${engine}/${scheme} no button claims a boundary, so the button check ran over nothing`);

      /* ⚠️ A CONTAINER THAT STOPPED PAINTING. Without this the check reads a
         lost background as an improvement, because the field is then compared
         against whatever ancestor paints next. */
      const muted = new Set();
      for (const f of r.fields) for (const m of (f.mute || [])) muted.add(m);
      const excusedSet = new Set();
      for (const f of r.fields) for (const m of (f.bareSeen || [])) excusedSet.add(m);
      const allBare = [...excusedSet, ...muted];
      console.log(`  known containers painting nothing: ${allBare.length}${allBare.length ? ' — ' + allBare.join(', ') : ''}`);
      /* ⚠️ THE DENOMINATOR. Without it a renamed or deleted container prints
         "0 painting nothing" and passes, which is the silent-skip shape this
         file rejects one screen below for listCell. */
      console.log(`  containers declaring --field-fill: ${(r.containers || []).length}`
        + `  (reached by a field in this fixture: ${(r.seenContainers || []).length})`);
      /* ⚠️ NOT REACHING one is not a failure — `.fr-box` is hidden here and
         `.acard` holds no fields — but declaring ZERO is, because it means the
         derivation found nothing and every verdict above is over an empty set. */
      if (!(r.containers || []).length) fail(`${engine}/${scheme} no container declares --field-fill, so the container check ran over nothing`);
      const excused = [...excusedSet];
      const lost = [...muted];
      console.log(`  of those, transparent BY DECLARATION (layout wrappers, not a defect): ${excused.length}`
        + `${excused.length ? ' — ' + excused.join(', ') : ''}`);
      /* ⚠️ THE DENOMINATOR FOR THE EXEMPTION ITSELF. If the `background: none`
         derivation ever returns nothing — a selector-syntax change, a rule moved
         into a block this walk does not reach — every wrapper silently becomes a
         failure again and the sixteen reds come back looking like a regression in
         the page. Zero collected is a fact about this script, so it says so. */
      if (!(r.bare || []).length) fail(`${engine}/${scheme} no selector declares a transparent background, so the layout-wrapper exemption ran over nothing`);
      for (const m of lost) fail(`${engine}/${scheme} ${m} paints nothing and never declared that it would, so every field inside it is being measured against some other ancestor`);

      /* ⚠️ REPORTS UNCONDITIONALLY, AND A MISSING FIXTURE IS A FAILURE. This used
         to be wrapped in `if (r.listCell !== null)`, so a renamed class or a
         missing `#grid` would have made it print nothing and the run still say OK
         -- contradicting this file's own header rule that a checker saying only OK
         cannot be caught doing nothing. The absence of a probe is not the absence
         of a defect. (#3501 removed the sibling caption-vs-dot probe along with
         the .membadge.unk badge it measured.) */
      console.log(`  list row unknown cell: ${r.listCell === null ? 'FIXTURE MISSING' : JSON.stringify(r.listCell)}`);
      // ⚠️ A BLANK CELL READS AS 0%, and for memory 0% means "loads of room" --
      // the inverse of the truth, which is the worst direction to fail in.
      if (r.listCell === null) fail(`${engine}/${scheme} could not render a list row, so nothing checked its unknown cell`);
      else if (!r.listCell) fail(`${engine}/${scheme} the list row's unknown memory cell is blank, which reads as 0%`);
    }

    // ⚠️ SAME DIRECTION IN BOTH SCHEMES. A field lighter than its container in
    // one and darker in the other is distinguishable in both and still wrong:
    // the relationship flips. A level check alone cannot see this.
    const dir = (f) => {
      const a = parse(f.fill), b = parse(f.box);
      if (!a || !b || a.a === 0) return 'n/a';
      const d = L(a) - L(b);
      return Math.abs(d) < 0.002 ? 'level' : (d > 0 ? 'raised' : 'recessed');
    };
    /* ⚠️ INDEX-QUALIFIED. Keying on `id || tagName` collapsed every field without
       an id onto one key per tag and silently dropped all but the last from the
       comparison -- coverage shrinking with no printed sign, which is the same
       cannot-be-caught-doing-nothing hazard this file's header names. */
    const byId = (list) => Object.fromEntries(list.map((f, i) => [f.id ? '#' + f.id : `${f.tag}[${i}]`, f]));
    const lightById = byId(seen.light.fields), darkById = byId(seen.dark.fields);
    let flipped = 0;
    for (const id of Object.keys(lightById)) {
      if (!darkById[id]) continue;
      /* #3388 (Josh, shipped in 0.6.86): the agent-say composer #pj-say is a #17191c input
         DELIBERATELY inset in a black ground in dark -- "a distinct dark field the black ground
         surrounds", not a full-width recessed wash. That design makes it read raised-in-light and
         recessed-in-dark BY INTENT, so the cross-theme-consistency rule below is one his shipped
         design supersedes for THIS one field. Scoped to the exact id and no wider: every OTHER
         field is still held to the rule, so an UNINTENDED flip elsewhere still fails. */
      if (id === '#pj-say') continue;
      /* #3493-followup (Baron's 0.6.91 bisect, 2026-09-24): #pj-thread-who is the "which agent"
         SELECT in that same project composer, and #3493 blacked the .pjmid column it sits in to
         #000 in dark (Josh's intended ground). Its --field-fill (var(--k-bg): #faf9f7 in light,
         #0c0d0f in dark) then reads recessed against the #fff light column and raised against the
         #000 dark one. That flip CANNOT be flattened to one direction: nothing is darker than #000,
         so it cannot stay recessed in dark, and nothing is lighter than #fff, so it cannot stay
         raised in light. It is the same intended "distinct field the black ground surrounds" case as
         #pj-say above, so it is exempted for the same reason and no wider - every other field is
         still held to the cross-theme rule, so an UNINTENDED flip elsewhere still fails. The black
         column stays (Josh's #3493); this field keeps its depth cue against it. */
      if (id === '#pj-thread-who') continue;
      /* The Kosmos+ wizard's fields: NOT measured against their real ground here (see
         PLUS_WIZARD_FIELDS at the top). */
      if (PLUS_WIZARD_FIELDS.has(id)) continue;
      const dl = dir(lightById[id]), dd = dir(darkById[id]);
      if (dl !== 'n/a' && dd !== 'n/a' && dl !== dd) {
        flipped += 1;
        fail(`${engine} field ${id} is ${dl} in light and ${dd} in dark`);   /* id already carries its # */
      }
    }
    console.log(`\n  ${engine}: fields whose relationship to their container flips between schemes: ${flipped}`);
  }

  console.log('\n' + (failures ? `FAILED: ${failures}` : 'OK: every field and control invariant holds in both engines, both schemes'));
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  /* #4734: a page that never settles (or any other throw) is a reported FAILURE with its own FAILED: line, not an
     unhandled rejection that dies without one. */
  console.log('  FAIL  ' + (e && e.message ? e.message : String(e)));
  failures += 1;
  console.log(`\nFAILED: ${failures}`);
  process.exit(1);
});
