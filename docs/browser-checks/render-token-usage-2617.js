/**
 * #2617/#2840: the Token Usage page is the approved graphical value view.
 *
 * Josh's #1 demo win. The page (Settings > Token Usage) is the approved
 * /design/token-value value view (Josh's 2026-09-14 exact-to-spec ruling): a hero
 * (the blended total = human-cost equation + three stats), four per-class daily
 * mini-charts, a per-model table + token-share donut, the usage-history list, and
 * the METR method footnote. The blended total is Josh-ruled CORRECT (full
 * engineering value), replacing the earlier full-number cards / combined chart /
 * output-only money box (documented on #2840). This RUNS the real page against a
 * served board with /api/usage MOCKED to a fixed two-day response, so the rendered
 * facts are deterministic regardless of what transcripts the board holds.
 *
 * #2617 adds the By agent block: the fixture carries byAgent, and the check
 * asserts the rendered rows, the note, both tables' fit at 390 wide and when the
 * model table sits beside the donut, the note-only state, and a same-page
 * repaint to a response with no byAgent (the hide path).
 *
 * It asserts the DETERMINISTIC, headless-safe structure + numbers; the pixel match
 * to the mockup belongs to the headed pass.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 \
 *     node docs/browser-checks/render-token-usage-2617.js http://127.0.0.1:PORT
 */
const { chromium } = require('playwright');
const { phoneAt } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
const BASE = process.argv[2] || process.env.KOSMOS_URL || 'http://127.0.0.1:4399';
const HEADED = process.env.HEADED !== '0';

const fails = [];
const ok = (cond, what) => { if (!cond) fails.push(what); console.log(`${cond ? '  ok  ' : ' FAIL '} ${what}`); };

// A fixed /api/usage response: two days, one model (claude-opus-4-8), cache-read
// towering over the other three. Hand-computed, independent of the product code:
//   input 4,151,004  output 1,461,889  cache-written 18,103,778  cache-read 1,964,004,102
//   blended total = 1,987,720,773  ->  hero "2.0B"
//   value = total/100000*90 = 1,788,948.7  ->  "$1.8M"
//   hours = total/100000 = 19,877.2  ->  "20K"    years = hours/2080 = 9.556  ->  "10"
//   equivalent API cost (opus-4-8: in 5 / out 25 / cw 6.25 / cr 0.50 $/Mtok):
//     4,151,004*5 + 1,461,889*25 + 18,103,778*6.25 + 1,964,004,102*0.50 = 1,152,452,908.5
//     /1e6 = 1,152.45  ->  "$1,152"
const USAGE = {
  byDay: {
    '2026-09-01': { 'claude-opus-4-8': { input_tokens: 2140559, output_tokens: 760331, cache_creation_input_tokens: 9401220, cache_read_input_tokens: 1023445990 } },
    '2026-08-31': { 'claude-opus-4-8': { input_tokens: 2010445, output_tokens: 701558, cache_creation_input_tokens: 8702558, cache_read_input_tokens: 940558112 } },
  },
  rootsRead: ['/tmp/fixture'],
  // #6829: the board says how many days since install; two days of usage, 40 days on Kosmos.
  installDay: '2026-07-23', daysOnKosmos: 40,
  // #2617: the per-agent split, as /api/usage sends it. Ann towers, Bob is small,
  // some work was the person's own, and 2,000 tokens could not be matched.
  byAgent: {
    agents: [
      { name: 'ann', shown: 'Ann', input_tokens: 3000000, output_tokens: 1000000, cache_creation_input_tokens: 12000000, cache_read_input_tokens: 1500000000, rows: 10 },
      { name: 'bob', shown: 'Bob', input_tokens: 500000, output_tokens: 200000, cache_creation_input_tokens: 2000000, cache_read_input_tokens: 150000000, rows: 3 },
    ],
    elsewhere: { input_tokens: 651004, output_tokens: 259889, cache_creation_input_tokens: 4103778, cache_read_input_tokens: 314004102, rows: 2 },
    shared: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 0 },
    unattributed: { input_tokens: 0, output_tokens: 2000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 1 },
    overcount: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 0 },
    rosterRead: true,
  },
};

async function openUsage(page) {
  // Mock BEFORE the section paints, so the fetch it fires hits the fixture.
  await page.route('**/api/usage*', (r) => r.fulfill({ json: USAGE }));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => showTab('settings'));
  await page.click('#s-nav button[data-go="usage"]');
  await page.waitForSelector('#s-sec-usage:not([hidden])');
  await page.waitForSelector('#usage-hero .tv-hero');       // #2840: the hero has painted
  await page.waitForSelector('#usage-history .uhrow');       // the history list has painted
}

function readUsage(page) {
  return page.evaluate(() => {
    const txt = (sel) => { const el = document.querySelector(sel); return el ? (el.textContent || '') : null; };
    const hero = document.querySelector('#usage-hero .tv-hero');
    const heroText = hero ? (hero.textContent || '') : '';
    return {
      // #2840 hero: the blended total = human-cost equation + three stats.
      hasHero: !!hero,
      heroTokens: heroText.includes('2.0B'),
      heroTokensLabel: heroText.includes('Total Tokens Used'),
      heroValue: heroText.includes('$1.8M'),
      heroValueLabel: heroText.includes('Approximate Human Cost'),
      heroHours: heroText.includes('20K') && heroText.includes('Human Work Hours'),
      heroYears: (() => {
        // Read the digit next to its OWN label, not a bare "10" scanned from the
        // whole hero (which could false-match a 10 inside another figure).
        const box = [...document.querySelectorAll('#usage-hero .tv-sbox')]
          .find((b) => /Years of Human Work/.test(b.textContent || ''));
        const fig = box && box.querySelector('.tv-fig');
        return !!fig && (fig.textContent || '').trim() === '10';
      })(),
      // #3137 (Josh, 6.68): the fixed-width tiles ABBREVIATE the thousands band so a wide
      // figure does not clip. The fixture's API cost 1152 -> "$1.2K" (was the clipping "$1,152").
      heroApi: heroText.includes('$1.2K') && heroText.includes('Equivalent Token API Cost'),
      // #3137: no hero stat TILE clips its figure -- overflow:hidden means a too-wide value
      // is silently cut, so measure the real horizontal fit of every .tv-fig in the hero.
      heroFigsFit: [...document.querySelectorAll('#usage-hero .tv-fig')]
        .every((f) => f.scrollWidth <= f.clientWidth + 1),
      // #3137 NON-VACUOUS fit control: on the real Approximate Human Cost tile, a figure too
      // wide for it overflows the box while the abbreviated "$176.3K" fits. Proves the fit
      // check can see a clip and that the abbreviation fits at the tile's real rendered width;
      // since #4083's smaller headline it no longer proves the full $176,332 would clip here.
      tileFitControl: (() => {
        const box = [...document.querySelectorAll('#usage-hero .tv-fbox')]
          .find((b) => /Approximate Human Cost/.test(b.textContent || ''));
        const fig = box && box.querySelector('.tv-fig');
        if (!fig) return null;
        const orig = fig.textContent;
        fig.textContent = '$176,332,000,000'; const wideOverflows = fig.scrollWidth > fig.clientWidth + 1;
        fig.textContent = '$176.3K'; const abbrFits = fig.scrollWidth <= fig.clientWidth + 1;
        fig.textContent = orig;
        return { wideOverflows, abbrFits };
      })(),
      heroDays: heroText.includes('Active Days on Kosmos'),
      heroDayNum: ((document.querySelector('#usage-hero .tv-dnum') || {}).textContent || '').trim(),   // #6829
      // #2840 charts4: four per-class daily mini-charts, each with an svg.
      charts4Count: document.querySelectorAll('#usage-charts4 .tv-mini').length,
      charts4Svgs: document.querySelectorAll('#usage-charts4 .tv-mini svg').length,
      charts4Names: [...document.querySelectorAll('#usage-charts4 .tv-mini .tv-nm')].map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()),
      // #2840 per-model table + donut.
      modelRows: document.querySelectorAll('#usage-mtable .tv-mrow:not(.head)').length,
      modelNamed: /claude-opus-4-8/.test(txt('#usage-mtable') || ''),
      modelPct: /100\.0%/.test(txt('#usage-mtable') || ''),
      donutSvg: !!document.querySelector('#usage-donut svg'),
      // The ring must actually PAINT: a lone 100% slice drawn as one 360-degree arc
      // has coincident endpoints and SVG drops it (the invisible-donut bug). Assert a
      // stroked circle/arc element exists, not merely that the <svg> is present.
      donutRing: (() => {
        const el = document.querySelector('#usage-donut svg circle, #usage-donut svg path');
        if (!el) return false;
        const st = el.getAttribute('stroke'), sw = el.getAttribute('stroke-width');
        return !!st && st !== 'none' && Number(sw) > 0;
      })(),
      donutCenter: /total tokens/i.test(txt('#usage-donut') || ''),
      donutLegend: document.querySelectorAll('#usage-donut .tv-pileg').length,
      // #2840 layout: the value-view must fit the fixed ~544px settings column. The
      // table+donut row keys off a container query so it stacks when the column can't
      // hold both. Measure REAL horizontal overflow, not just structural presence.
      mtableFits: (() => { const el = document.getElementById('usage-mtable'); return el ? el.scrollWidth <= el.clientWidth + 1 : null; })(),
      sectionFits: (() => { const el = document.getElementById('s-sec-usage'); return el ? el.scrollWidth <= el.clientWidth + 2 : null; })(),
      wtrCols: (() => { const el = document.getElementById('usage-wtr'); return el ? (getComputedStyle(el).gridTemplateColumns || '').split(' ').filter(Boolean).length : null; })(),
      secW: (() => { const el = document.getElementById('s-sec-usage'); return el ? el.clientWidth : null; })(),
      // #2617 the per-agent block.
      agentsShown: (() => { const el = document.getElementById('usage-agents'); return el ? !el.hidden : null; })(),
      agentHead: ((document.querySelector('#usage-atable .tv-mrow.head > div') || {}).textContent || '').trim(),
      agentNames: [...document.querySelectorAll('#usage-atable .tv-mrow:not(.head) .tv-mnl')].map((e) => (e.textContent || '').trim()),
      agentMutedCount: document.querySelectorAll('#usage-atable .tv-mrow.muted').length,
      agentBarsPainted: (() => { const bars = [...document.querySelectorAll('#usage-atable .tv-mbar span')]; return bars.length > 0 && bars.every((b) => b.getBoundingClientRect().width > 0); })(),
      agentFits: (() => { const el = document.getElementById('usage-atable'); return el ? el.scrollWidth <= el.clientWidth + 1 : null; })(),
      // Mona's #3603 review: the non-agent label is a sentence and must read in full.
      mutedLabelWhole: (() => { const el = document.querySelector('#usage-atable .tv-mrow.muted .tv-mnl'); return el ? el.scrollWidth <= el.clientWidth + 1 : null; })(),
      agentNote: txt('#usage-agents-note') || '',
      agentsAfterWtr: (() => { const a = document.getElementById('usage-agents'), w = document.getElementById('usage-wtr'); return a && w ? !!(w.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) : null; })(),
      // the removed elements must be GONE (Josh's exact-to-spec replacement).
      noCards: !document.getElementById('usage-cards'),
      noMoney: !document.getElementById('usage-worth'),
      noCombinedChart: !document.getElementById('usage-chartwrap'),
      // #2840 usage-history list (kept).
      historyRows: document.querySelectorAll('#usage-history .uhrow:not(.uhhead)').length,
      historyHeaders: [...document.querySelectorAll('#usage-history .uhrow.uhhead > div')].map((d) => (d.textContent || '').trim()),
      historyValueLive: [...document.querySelectorAll('#usage-history .uhrow:not(.uhhead) .uh-n:last-child')].every((c) => /^\$[\d.,]+[BMK]?$/.test((c.textContent || '').trim())),
      historyScrolls: (() => { const b = document.getElementById('usage-history'); return b ? getComputedStyle(b).overflowY === 'auto' : null; })(),
      historyKeyboardReachable: (() => { const b = document.getElementById('usage-history'); return b ? b.getAttribute('tabindex') === '0' : null; })(),
      // #2840 the METR method footnote (kept). Quiet: top hairline, no left rule, no callout bg.
      method: (() => {
        const m = document.querySelector('.usage-method');
        if (!m) return null;
        const cs = getComputedStyle(m);
        const link = m.querySelector('a');
        const hist = document.querySelector('.usage-hist');
        const DP_FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
        return {
          text: (m.textContent || '').trim(),
          href: link ? link.getAttribute('href') : null,
          linkText: link ? (link.textContent || '').trim() : null,
          borderTopW: parseFloat(cs.borderTopWidth) || 0,
          borderLeftW: parseFloat(cs.borderLeftWidth) || 0,
          maxRadius: Math.max(
            parseFloat(cs.borderTopLeftRadius) || 0, parseFloat(cs.borderTopRightRadius) || 0,
            parseFloat(cs.borderBottomLeftRadius) || 0, parseFloat(cs.borderBottomRightRadius) || 0),
          bg: cs.backgroundColor,
          boxShadow: cs.boxShadow,
          afterHist: hist ? !!(hist.compareDocumentPosition(m) & DP_FOLLOWING) : null,
        };
      })(),
    };
  });
}

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: !HEADED }); }
  catch (e) { console.error('FAIL  render-token-usage-2617: could not start a browser (' + ((e && e.message) || e) + ')'); process.exit(1); }
  try {
    console.log('\n#2840 -- the approved Token Usage value view');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => fails.push('JS ERROR: ' + e.message));
    await openUsage(p);
    const v = await readUsage(p);
    // hero
    ok(v.hasHero, 'the hero renders');
    ok(v.heroTokens && v.heroTokensLabel, 'the blended total headline (2.0B, Total Tokens Used) is shown -- Josh-ruled correct');
    ok(v.heroValue && v.heroValueLabel, 'the human-cost value ($1.8M = total/1e5*$90, Approximate Human Cost) is shown');
    ok(v.heroHours, 'the Human Work Hours stat (20K) is shown');
    ok(v.heroYears, 'the Years of Human Work stat (10) is shown');
    ok(v.heroApi, 'the Equivalent Token API Cost stat abbreviates its thousands figure to $1.2K (#3137, was the clipping $1,152)');
    ok(v.heroFigsFit, 'no hero stat tile clips its figure -- every .tv-fig fits its box after the #3137 abbreviation');
    ok(v.tileFitControl && v.tileFitControl.wideOverflows && v.tileFitControl.abbrFits,
      'CONTROL: the fit check can see a clip (a figure too wide for the cost tile overflows it) and the abbreviated $176.3K fits (#3137) -- '
      + JSON.stringify(v.tileFitControl));
    ok(v.heroDays, 'the Active Days on Kosmos eyebrow is shown');
    // #6829: the box shows the board's days since install (40), not the number of days in the answer (2).
    ok(v.heroDayNum === '40', `Active Days shows the days since install, 40 (got ${JSON.stringify(v.heroDayNum)})`);
    // charts4
    ok(v.charts4Count === 4, `four per-class daily mini-charts render (got ${v.charts4Count})`);
    ok(v.charts4Svgs === 4, `each mini-chart has its sparkline svg (got ${v.charts4Svgs})`);
    ok(['Cache reads', 'Cache writes', 'Output', 'Input'].every((n) => v.charts4Names.some((x) => x.startsWith(n))),
      `the four charts are the four classes (got ${JSON.stringify(v.charts4Names)})`);
    // per-model table + donut
    ok(v.modelRows === 1 && v.modelNamed, `the per-model table lists the model (got ${v.modelRows} rows)`);
    ok(v.modelPct, 'the sole model is 100.0% of the total');
    ok(v.donutSvg, 'the per-model donut svg renders');
    ok(v.donutRing, 'the donut ring is actually painted (stroked circle/arc, not an invisible 360-degree arc)');
    // layout at the real settings-column width (see the container-query fix)
    console.log(`  ..   settings column ${v.secW}px, table+donut cols=${v.wtrCols}`);
    ok(v.mtableFits, 'the per-model table fits its column with no horizontal overflow');
    ok(v.sectionFits, 'the token-usage section has no horizontal overflow at the settings-column width');
    ok(v.donutCenter, 'the donut center names the total tokens');
    ok(v.donutLegend >= 1, `the donut legend lists the model(s) (got ${v.donutLegend})`);
    // #2617 the per-agent block
    ok(v.agentsShown === true, 'the By agent block is shown when /api/usage sends byAgent');
    ok(v.agentHead === 'Agent', `the per-agent table heads its first column Agent (got ${JSON.stringify(v.agentHead)})`);
    ok(JSON.stringify(v.agentNames) === JSON.stringify(['Ann', 'Bob', 'Sessions outside any agent\'s folder']),
      `the per-agent rows are the agents by shown name, then sessions outside any agent's folder (got ${JSON.stringify(v.agentNames)})`);
    ok(v.agentMutedCount === 1, `only the non-agent row is muted (got ${v.agentMutedCount})`);
    ok(v.agentBarsPainted, 'every per-agent share bar paints with a width');
    ok(v.agentFits, 'the per-agent table fits the settings column with no horizontal overflow');
    ok(v.mutedLabelWhole === true, 'the non-agent row label reads in full, wrapped rather than cut short');
    ok(/2K tokens in the totals above come from transcripts that have since been removed or can no longer be read/.test(v.agentNote),
      `the note states the tokens that cannot be matched (got ${JSON.stringify(v.agentNote)})`);
    ok(v.agentsAfterWtr === true, 'the By agent block sits under the per-model table and donut');
    if (process.env.SHOTS) {
      const el = await p.$('#s-sec-usage');
      await el.screenshot({ path: process.env.SHOTS + '/usage-by-agent-1280.png' });
    }
    // #2617 phone width: the fixed number columns used to leave a name a few pixels
    // and clip "% total" in both tables. Below 420px the share bar drops out.
    const phoneTouchOff1 = await phoneAt(p, { width: 390, height: 1100 });   // kosmos#9783: a phone is narrow AND touch since #9608
    const narrow = await p.evaluate(() => {
      const fit = (id) => { const el = document.getElementById(id); return el ? el.scrollWidth <= el.clientWidth + 1 : null; };
      const clipped = [...document.querySelectorAll('#usage-atable .tv-num, #usage-mtable .tv-num, #usage-atable .tv-mrow.head > div, #usage-mtable .tv-mrow.head > div')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => (e.textContent || '').trim());
      const cell = document.querySelector('#usage-atable .tv-mrow:not(.head) .tv-mn');
      const row = document.querySelector('#usage-atable .tv-mrow:not(.head)');
      const bar = document.querySelector('#usage-atable .tv-mbar');
      return { agentFits: fit('usage-atable'), modelFits: fit('usage-mtable'), clipped,
        nameShare: cell && row ? cell.getBoundingClientRect().width / row.getBoundingClientRect().width : 0,
        barHidden: bar ? getComputedStyle(bar).display === 'none' : null,
        mutedWhole: (() => { const el = document.querySelector('#usage-atable .tv-mrow.muted .tv-mnl'); return el ? el.scrollWidth <= el.clientWidth + 1 : null; })() };
    });
    ok(narrow.modelFits === true, 'at 390 wide the per-model table fits with no horizontal overflow (it did not before #2617)');
    ok(narrow.agentFits === true, 'at 390 wide the per-agent table fits with no horizontal overflow');
    ok(narrow.clipped.length === 0, `at 390 wide no number or header cell is clipped (clipped: ${JSON.stringify(narrow.clipped)})`);
    ok(narrow.barHidden === true, 'at 390 wide the share bar column gives way to the name');
    ok(narrow.mutedWhole === true, 'at 390 wide the non-agent row label still reads in full');
    ok(narrow.nameShare >= 0.35, `at 390 wide the name cell takes at least a third of the row (got ${Math.round(narrow.nameShare * 100)}%)`);
    // #2617: a wide section puts the model table beside the donut at half width. (kosmos#9783: still on the 390 touch phone,
    // as it was at 390 before; the rule keys on the table's own width.)
    // The narrow rule keys on each table's own width, so it must fire there too.
    const sideBySide = await p.evaluate(() => {
      const sec = document.getElementById('s-sec-usage');
      const was = sec.style.maxWidth + '|' + sec.style.width;
      sec.style.maxWidth = 'none'; sec.style.width = '700px';
      const wtr = document.getElementById('usage-wtr');
      const cols = (getComputedStyle(wtr).gridTemplateColumns || '').split(' ').filter(Boolean).length;
      const m = document.getElementById('usage-mtable');
      const bar = document.querySelector('#usage-mtable .tv-mbar');
      const out = { cols, fits: m.scrollWidth <= m.clientWidth + 1, barHidden: bar ? getComputedStyle(bar).display === 'none' : null };
      const [mw, w] = was.split('|'); sec.style.maxWidth = mw; sec.style.width = w;
      return out;
    });
    ok(sideBySide.cols === 2 && sideBySide.fits && sideBySide.barHidden === true,
      `beside the donut at half width the model table takes the narrow layout and fits (got ${JSON.stringify(sideBySide)})`);
    await phoneTouchOff1();
    await p.setViewportSize({ width: 1280, height: 1100 });
    // the replaced elements are gone
    ok(v.noCards, 'the old full-number cards are removed (replaced by the approved design)');
    ok(v.noMoney, 'the old output-only money box is removed (replaced by the hero value)');
    ok(v.noCombinedChart, 'the old combined shared-axis chart is removed (replaced by charts4)');
    // usage-history (kept)
    ok(v.historyRows >= 1, `the usage-history list renders a row per day/model (got ${v.historyRows})`);
    ok(['Day', 'Model', 'Total tokens', 'Value'].every((h) => v.historyHeaders.includes(h)),
      `the usage-history columns are Day/Model/Total tokens/Value (got ${JSON.stringify(v.historyHeaders)})`);
    ok(v.historyValueLive, 'every usage-history Value cell shows a live blended $ figure');
    ok(v.historyScrolls === true, 'the usage-history box is a fixed-height scroller');
    ok(v.historyKeyboardReachable === true, 'the scroll region is keyboard-reachable (tabindex=0, WCAG AA)');
    // METR method footnote (kept)
    ok(v.method, 'the METR method footnote renders (.usage-method)');
    ok(v.method && /^how we estimate the value/i.test(v.method.text), 'the footnote leads with "How we estimate the value"');
    ok(v.method && v.method.href === 'https://metr.org/time-horizons/', `the footnote links the exact approved METR URL (got ${v.method && v.method.href})`);
    ok(v.method && /metr/i.test(v.method.linkText || ''), 'the link text names METR');
    ok(v.method && v.method.borderTopW === 1, 'the footnote has a quiet 1px top hairline');
    ok(v.method && v.method.borderLeftW === 0, 'the footnote has NO left color-rule (a quiet footnote, not a callout)');
    ok(v.method && v.method.maxRadius === 0, 'the footnote has no rounded corners (not a boxed callout)');
    ok(v.method && (v.method.bg === 'rgba(0, 0, 0, 0)' || v.method.bg === 'transparent'), 'the footnote has no callout background');
    ok(v.method && v.method.boxShadow === 'none', 'the footnote has no box-shadow');
    ok(v.method && v.method.afterHist === true, 'the footnote sits under the usage-history list');
    // #2840 production-scale hero: the fixture above renders short values (2.0B / $1.8M),
    // which never exercise the widest headline. Re-mock at the design's own magnitude
    // (~150B tokens -> "150.0B" / "$135.0M") and assert the hero figures FIT their boxes.
    // A textContent check cannot see this: .tv-fbox{overflow:hidden} clips silently, so we
    // measure scrollWidth vs clientWidth on the figure elements themselves.
    const BIG = { byDay: { '2026-09-01': { 'claude-opus-4-8': { input_tokens: 500000000, output_tokens: 500000000, cache_creation_input_tokens: 1000000000, cache_read_input_tokens: 148000000000 } } }, rootsRead: ['/tmp/fixture'] };
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', (r) => r.fulfill({ json: BIG }));
    await p.reload({ waitUntil: 'networkidle' });
    await p.evaluate(() => showTab('settings'));
    await p.click('#s-nav button[data-go="usage"]');
    await p.waitForSelector('#usage-hero .tv-hero');
    const scale = await p.evaluate(() => {
      const figs = [...document.querySelectorAll('#usage-hero .tv-fig')];
      const clipped = figs.filter((f) => f.scrollWidth > f.clientWidth + 1).map((f) => (f.textContent || '').trim());
      const big = ((document.querySelector('#usage-hero .tv-fbox.gold .tv-fig') || {}).textContent || '').trim();
      return { n: figs.length, clipped, big };
    });
    ok(scale.big.includes('B'), `hero shows the production-scale total in the B band (got ${scale.big})`);
    ok(scale.clipped.length === 0, `hero figures fit their boxes at production scale, none clipped (clipped: ${JSON.stringify(scale.clipped)})`);
    // #4083 (Josh, 2026-09-26): the two big numbers on one baseline, the lines above the labels at the same height in
    // each row of tiles, the labels centred in the band under that line, and the big numbers kept off the tile edges.
    // Measured at the widest headline above ($135.0M, as wide as the $999.9K the card names), at desktop and phone
    // widths. Whether a real label wraps depends on the machine's monospace font, so the measure sets one short and
    // one long label in each row itself (the uneven wrap that used to lift a tile), then puts the real text back.
    const measureAlign = () => p.evaluate(() => {
      /* Long enough to wrap in a full-width stacked phone tile at any monospace the machine has, not just ours. */
      const LONG = 'A LABEL LONG ENOUGH TO WRAP ONTO TWO LINES IN THE WIDEST TILE ON THE PAGE, WHATEVER FONT THE MACHINE USES';
      const textBox = (el) => { const r = document.createRange(); r.selectNodeContents(el); return { rect: r.getBoundingClientRect(), lines: r.getClientRects().length }; };
      const row = (sel) => {
        const boxes = [...document.querySelectorAll(sel)];
        const labs = boxes.map((b) => b.querySelector('.tv-flabel'));
        const real = labs.map((l) => l.textContent);
        labs.forEach((l, i) => { l.textContent = i === labs.length - 1 ? LONG : 'SHORT'; });
        const out = boxes.map((box) => {
          const fig = box.querySelector('.tv-fig'), lab = box.querySelector('.tv-flabel');
          const ft = textBox(fig), lt = textBox(lab), lb = lab.getBoundingClientRect(), bb = box.getBoundingClientRect();
          const band = { top: lb.top + parseFloat(getComputedStyle(lab).borderTopWidth), bottom: lb.bottom };
          /* The text's bottom edge: the same as its baseline only while the compared figures share font, size and line-height. */
          return { textBottom: +ft.rect.bottom.toFixed(2), fontPx: parseFloat(getComputedStyle(fig).fontSize), divider: +lb.top.toFixed(2), lines: lt.lines,
            centreOff: +(((lt.rect.top + lt.rect.bottom) / 2) - ((band.top + band.bottom) / 2)).toFixed(2),
            margin: +Math.min(ft.rect.left - bb.left, bb.right - ft.rect.right).toFixed(2), text: (fig.textContent || '').trim(),
            boxW: +bb.width.toFixed(1), textW: +ft.rect.width.toFixed(1), font: getComputedStyle(fig).fontSize };
        });
        labs.forEach((l, i) => { l.textContent = real[i]; });
        return out;
      };
      return { hero: row('#usage-hero .tv-heq > .tv-fbox'), stats: row('#usage-hero .tv-stats3 > .tv-sbox') };
    });
    const alignArms = (align, at) => {
      const lines = (r) => r.map((t) => t.lines);
      ok(new Set(lines(align.hero)).size > 1 && new Set(lines(align.stats)).size > 1,
        `${at} precondition: in each row one label is on one line and one wraps, so the uneven case is measured (${JSON.stringify({ hero: lines(align.hero), stats: lines(align.stats) })})`);
      const spread = (r, k) => Math.max(...r.map((t) => t[k])) - Math.min(...r.map((t) => t[k]));
      ok(align.hero.length === 2 && spread(align.hero, 'textBottom') <= 0.5, `${at}: the two big hero numbers sit on one baseline (#4083) -- ${JSON.stringify(align.hero.map((t) => t.textBottom))}`);
      ok(align.hero.length === 2 && spread(align.hero, 'divider') <= 0.5, `${at}: the lines above the two hero labels are at the same height (#4083) -- ${JSON.stringify(align.hero.map((t) => t.divider))}`);
      if (at === 'desktop') {
        ok(align.stats.length === 3 && spread(align.stats, 'divider') <= 0.5, `${at}: the lines above the three stat labels are at the same height (#4083) -- ${JSON.stringify(align.stats.map((t) => t.divider))}`);
        ok(align.stats.length === 3 && spread(align.stats, 'textBottom') <= 0.5, `${at}: the three stat numbers sit on one baseline (#4083) -- ${JSON.stringify(align.stats.map((t) => t.textBottom))}`);
      }
      ok(Math.min(...align.hero.map((t) => t.fontPx)) >= 1.2 * Math.max(...align.stats.map((t) => t.fontPx)),
        `${at}: the headline numbers stay clearly bigger than the stat numbers (at least 1.2x) (#4083) -- hero ${JSON.stringify(align.hero.map((t) => t.fontPx))}, stats ${JSON.stringify(align.stats.map((t) => t.fontPx))}`);
      ok([...align.hero, ...align.stats].every((t) => Math.abs(t.centreOff) <= 1), `${at}: every label is centred in the band under its line (#4083) -- ${JSON.stringify([...align.hero, ...align.stats].map((t) => t.centreOff))}`);
      ok(align.hero.every((t) => t.margin >= 12), `${at}: the big hero numbers keep at least 12px off the tile edges at production scale (#4083) -- ${JSON.stringify(align.hero.map((t) => t.text + ': margin ' + t.margin + ', text ' + t.textW + ' in ' + t.boxW + ' at ' + t.font))}`);
    };
    alignArms(await measureAlign(), 'desktop');
    // The phone width: the hero keeps its two tiles side by side; the stat tiles stack, one per row, so they have
    // nothing to be level with (the divider arm is desktop-only).
    const phoneTouchOff2 = await phoneAt(p, { width: 390, height: 1100 });   // kosmos#9783: a phone is narrow AND touch since #9608
    await p.waitForTimeout(300);
    alignArms(await measureAlign(), 'phone');
    await phoneTouchOff2();
    await p.setViewportSize({ width: 1280, height: 1100 });
    await p.waitForTimeout(300);
    // #4242: the four class cards' headers. The name's own text is on ONE line, the tag starts below
    // it, the total is on one line, inside the card and clear of the name, on the name's baseline, and
    // the four headers are the same height. Measured on the name's text node with a Range, since the
    // name span also holds the tag and its box alone cannot say how many lines the name took. A baseline
    // is where a zero-size inline-block sits on its line, placed for the reading and removed at once.
    // Under 0.5px, because flex-start (top-aligned) puts the two fonts' baselines exactly 1px apart.
    const measureCards = () => p.evaluate(() => [...document.querySelectorAll('#usage-charts4 .tv-mini')].map((c) => {
      const nm = c.querySelector('.tv-nm'), tg = c.querySelector('.tv-tg'), tot = c.querySelector('.tv-tot'), mh = c.querySelector('.tv-mh');
      const node = nm && [...nm.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      let nameLines = 0, nameBottom = 0, nameRight = 0;
      if (node) {
        const r = document.createRange(); r.selectNodeContents(node);
        const rects = [...r.getClientRects()].filter((x) => x.width > 0);
        nameLines = new Set(rects.map((x) => Math.round(x.top))).size; nameBottom = Math.max(...rects.map((x) => x.bottom)); nameRight = Math.max(...rects.map((x) => x.right));
        r.detach();
      }
      const baseline = (parent, before) => {
        const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        parent.insertBefore(m, before); const y = m.getBoundingClientRect().top; m.remove(); return y;
      };
      const base = node && tot && tot.firstChild ? Math.abs(baseline(nm, node.nextSibling) - baseline(tot, tot.firstChild.nextSibling)) : Infinity;
      const lh = tot ? parseFloat(getComputedStyle(tot).lineHeight) || parseFloat(getComputedStyle(tot).fontSize) * 1.3 : 0;
      const cs = getComputedStyle(c), innerRight = c.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
      const tr = tot ? tot.getBoundingClientRect() : null;
      return { name: node ? node.textContent.trim() : null, nameLines, tagBelow: tg ? tg.getBoundingClientRect().top >= nameBottom - 1 : false,
        totOneLine: tr ? tr.height <= lh * 1.5 : false, head: mh ? Math.round(mh.getBoundingClientRect().height) : 0,
        clear: node && tr ? tr.left >= nameRight - 0.5 && tr.right <= innerRight + 0.5 : false, base: Math.round(base * 10) / 10 };
    }));
    const sectionWidth = () => p.evaluate(() => document.getElementById('s-sec-usage').clientWidth);
    const cols = () => p.evaluate(() => new Set([...document.querySelectorAll('#usage-charts4 .tv-mini')].map((c) => Math.round(c.getBoundingClientRect().left))).size);
    // Sizes the window so the usage section is WANT px wide, whatever a scrollbar takes (a fixed window
    // width gives a different section on a machine with visible scrollbars).
    const atSection = async (want) => {
      await p.setViewportSize({ width: want + 48, height: 1100 }); await p.waitForTimeout(250);
      const got = await sectionWidth();
      await p.setViewportSize({ width: want + 48 + (want - got), height: 1100 }); await p.waitForTimeout(300);
      return sectionWidth();
    };
    const atWindow = async (w) => { await p.setViewportSize({ width: w, height: 1100 }); await p.waitForTimeout(300); return sectionWidth(); };
    // The cards stack once the usage section is 540px or narrower (a container query on #s-sec-usage), so
    // a 541px section is the narrowest two-up section and 540 the widest stacked one. 1280 is the capped
    // 544px column, where the card is narrowest (the gap grows with the window).
    // WIDTH_ONLY (kosmos#9783): the 'phone' view below is a 390 mouse window on purpose; the stacking it checks is the
    // container query above (width alone), and the touch phone arms of this file are the two at 390 earlier.
    const views = [['desktop', 2, null, () => atWindow(1280)], ['a 541px section', 2, 541, () => atSection(541)], ['a 540px section', 1, 540, () => atSection(540)], ['phone', 1, null, () => atWindow(390)]];
    const armsAt = (at, cards) => {
      ok(cards.length === 4 && cards.every((c) => c.name && c.nameLines === 1), `${at}: each class card's name is on one line (#4242) -- ${JSON.stringify(cards.map((c) => c.name + ':' + c.nameLines))}`);
      ok(cards.length === 4 && cards.every((c) => c.tagBelow), `${at}: each class card's tag sits below its name, not beside it (#4242) -- ${JSON.stringify(cards.map((c) => c.tagBelow))}`);
      ok(cards.length === 4 && cards.every((c) => c.totOneLine), `${at}: each class card's total is on one line (#4242) -- ${JSON.stringify(cards.map((c) => c.totOneLine))}`);
      ok(cards.length === 4 && cards.every((c) => c.clear), `${at}: each class card's total is clear of its name and inside the card (#4242) -- ${JSON.stringify(cards.map((c) => c.clear))}`);
      ok(cards.length === 4 && cards.every((c) => c.base < 0.5), `${at}: each class card's total sits on its name's baseline (#4242) -- ${JSON.stringify(cards.map((c) => c.base))}`);
      ok(cards.length === 4 && Math.max(...cards.map((c) => c.head)) - Math.min(...cards.map((c) => c.head)) <= 1, `${at}: the four class card headers are the same height (#4242) -- ${JSON.stringify(cards.map((c) => c.head))}`);
    };
    for (const [at, want, secWant, go] of views) {
      const sec = await go();
      const cards = await measureCards(), n = await cols();
      if (secWant !== null) ok(sec === secWant, `${at}: the window was sized to give that section (#4242) -- got ${sec}px`);
      ok(n === want, `${at}: the class cards are ${want === 2 ? 'two-up' : 'stacked'} (#4242) -- ${n} column(s) in a ${sec}px section`);
      armsAt(at, cards);
    }
    // The stacking follows the SECTION, not the window: at a 1280 window, a section narrowed to 500px
    // stacks. A viewport query at any width below 1280 would leave it two-up.
    await atWindow(1280);
    await p.evaluate(() => { document.getElementById('s-sec-usage').style.maxWidth = '500px'; });
    await p.waitForTimeout(300);
    const narrowCols = await cols(), narrowSec = await sectionWidth();
    await p.evaluate(() => { document.getElementById('s-sec-usage').style.maxWidth = ''; });
    await p.waitForTimeout(300);
    ok(narrowCols === 1 && narrowSec === 500 && (await cols()) === 2, `at a 1280 window, a 500px usage section stacks the class cards and a full one does not (#4242) -- ${narrowCols} column(s) at ${narrowSec}px`);
    // The widest total that occurs in practice (999.9M, the last M value before B, beside a 99.9% share),
    // at the two narrowest two-up cards: the arms that go red when a card too narrow for it is left
    // two-up. They do not test the total's nowrap, which is inert on today's markup.
    const setTotals = (num, pct) => p.evaluate(([n, s]) => [...document.querySelectorAll('#usage-charts4 .tv-mini .tv-tot')].map((t) => {
      const pc = t.querySelector('.tv-pc'), was = [t.firstChild.textContent, pc ? pc.textContent : null];
      t.firstChild.textContent = n; if (pc) pc.textContent = s; return was;
    }), [num, pct]);
    const saved = await setTotals('999.9M', '99.9%');
    for (const [at, go] of [['desktop, widest total', () => atWindow(1280)], ['a 541px section, widest total', () => atSection(541)]]) {
      await go();
      armsAt(at, await measureCards());
    }
    // Past it (1000.0M is the #4244 rounding edge, 100.0% needs one class to hold 99.95% of every token)
    // a name may take two lines, and that is the whole cost: the total stays on one line, inside the card
    // and clear of the name, so the header degrades rather than overlapping.
    await setTotals('1000.0M', '100.0%');
    for (const [at, go] of [['desktop, beyond the widest total', () => atWindow(1280)], ['a 541px section, beyond the widest total', () => atSection(541)]]) {
      await go();
      const cards = await measureCards();
      ok(cards.length === 4 && cards.every((c) => c.totOneLine && c.clear && c.nameLines <= 2), `${at}: each total stays on one line, inside the card and clear of a name of at most two lines (#4242) -- ${JSON.stringify(cards.map((c) => c.nameLines + ':' + c.totOneLine + ':' + c.clear))}`);
    }
    await p.evaluate((was) => document.querySelectorAll('#usage-charts4 .tv-mini .tv-tot').forEach((t, i) => {
      t.firstChild.textContent = was[i][0]; const pc = t.querySelector('.tv-pc'); if (pc && was[i][1] !== null) pc.textContent = was[i][1];
    }), saved);
    await p.setViewportSize({ width: 1280, height: 1100 });
    await p.waitForTimeout(300);
    // #2617 CONTROL: repaint in the SAME page life, from a painted block to a
    // response with no byAgent (an older board, a failed split). After a reload
    // the block is hidden by its markup whatever the code does, so the hide path
    // is only exercised by painting over a shown block.
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', (r) => r.fulfill({ json: USAGE }));
    // paintUsage returns early while another paint is in flight (USAGE_BUSY), so
    // wait for the one the reload started before painting again.
    await p.waitForFunction(() => !USAGE_BUSY);
    await p.evaluate(() => paintUsage()); // awaited: the paint has finished
    const shownFirst = await p.evaluate(() => { const el = document.getElementById('usage-agents'); return el ? !el.hidden : null; });
    ok(shownFirst === true, 'CONTROL setup: the block is shown before the repaint that must hide it');
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', (r) => r.fulfill({ json: BIG }));
    await p.waitForFunction(() => !USAGE_BUSY);
    await p.evaluate(() => paintUsage());
    const repaint = await p.evaluate(() => {
      const el = (id) => document.getElementById(id);
      return { hidden: el('usage-agents') ? el('usage-agents').hidden : null,
        rows: document.querySelectorAll('#usage-atable .tv-mrow').length,
        note: el('usage-agents-note') ? el('usage-agents-note').textContent : null };
    });
    ok(repaint.hidden === true && repaint.rows === 0 && repaint.note === '',
      `a repaint with no byAgent hides the block and leaves no stale rows or note (got ${JSON.stringify(repaint)})`);
    // #2617: every token unmatched (all the window's transcripts removed). No rows,
    // so the table hides, but the block shows because the note is the answer.
    const Z = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 0 };
    const GONE = { ...BIG, byAgent: { agents: [], elsewhere: Z, shared: Z, overcount: Z, rosterRead: true,
      unattributed: { input_tokens: 0, output_tokens: 5000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 1 } } };
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', (r) => r.fulfill({ json: GONE }));
    await p.reload({ waitUntil: 'networkidle' });
    await p.evaluate(() => showTab('settings'));
    await p.click('#s-nav button[data-go="usage"]');
    await p.waitForSelector('#usage-hero .tv-hero');
    const gone = await p.evaluate(() => {
      const el = (id) => document.getElementById(id);
      return {
        block: el('usage-agents') ? !el('usage-agents').hidden : null,
        table: el('usage-atable') ? !el('usage-atable').hidden : null,
        note: el('usage-agents-note') ? (el('usage-agents-note').textContent || '').trim() : null,
      };
    });
    ok(gone.block === true && gone.table === false && /5K tokens in the totals above/.test(gone.note || ''),
      `with every token unmatched the block shows its note and no empty table (got ${JSON.stringify(gone)})`);
    /* #5362: the standard Sweep spinner shows beside the reading line while /api/usage is still answering, and is gone
       once it answers or fails. The answer is HELD (not timed) so "while loading" is a real state, not a race. */
    const spinState = () => p.evaluate(() => {
      const m = document.getElementById('usage-msg');
      const s = m && m.querySelector('.spin.spin-sweep');
      return { spin: !!(s && s.getClientRects().length), dots: s ? s.querySelectorAll('i').length : 0, text: m ? m.textContent.trim() : null };
    });
    let release;
    const held = new Promise((r) => { release = r; });
    await p.unroute('**/api/usage*');
    /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
       its late rejection is caught instead of crashing the check after it passed. */
    await p.route('**/api/usage*', async (r) => {
      try { await held; await r.fulfill({ json: USAGE }); } catch { await r.abort().catch(() => {}); }
    });
    await p.waitForFunction(() => !USAGE_BUSY);
    const painting = p.evaluate(() => paintUsage());
    await p.waitForFunction(() => USAGE_BUSY === true);
    const during = await spinState();
    ok(during.spin === true && during.dots === 8 && /^Reading the transcripts\./.test(during.text || ''),
      `while /api/usage loads, the Sweep spinner sits beside the reading line (got ${JSON.stringify(during)})`);
    release();
    await painting;
    const after = await spinState();
    ok(after.spin === false && /^Counted from/.test(after.text || ''),
      `once it answers, the spinner is gone and the line says what was counted (got ${JSON.stringify(after)})`);
    // #6829: 40 days on Kosmos is past Claude's 30-day transcript keep, so the line says old days count only if saved.
    ok(/Claude removes transcripts after about 30 days, so an older day counts only if Kosmos saved it in time\.$/.test(after.text || ''),
      `an install older than 30 days is told older days count only if saved (got ${JSON.stringify(after.text)})`);
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', (r) => r.fulfill({ status: 500, json: { error: 'x' } }));
    await p.evaluate(() => paintUsage());
    const failed = await spinState();
    ok(failed.spin === false && failed.text === 'We could not read token usage just now.',
      `a failed read leaves no spinner beside the error (got ${JSON.stringify(failed)})`);
    /* #5444 (Mona Lisa): an empty usage history draws nothing. Its bordered box with no rows was two hairlines stacked
       over the method footnote's own, which read as broken for the minute a first read takes (and after a failed read).
       A failed read, then a first load held open: the box is not drawn, while its heading is (so the section is on
       screen and only the empty rule can hide the box). Control: once the read answers, the box is drawn. */
    const histDrawn = () => p.evaluate(() => {
      const h = document.getElementById('usage-history'); const head = document.querySelector('.usage-hist h4');
      return { drawn: !!(h && h.getClientRects().length), heading: !!(head && head.getClientRects().length), rows: h ? h.querySelectorAll('.uhrow').length : -1 }; });
    const afterFail = await histDrawn();
    ok(afterFail.heading === true && afterFail.drawn === false, `after a failed read the empty usage history draws no box under its heading (got ${JSON.stringify(afterFail)})`);
    let release2;
    const held2 = new Promise((r) => { release2 = r; });
    await p.unroute('**/api/usage*');
    await p.route('**/api/usage*', async (r) => {
      try { await held2; await r.fulfill({ json: USAGE }); } catch { await r.abort().catch(() => {}); }
    });
    // Not networkidle: the reloaded address reopens Token Usage itself, so the held read keeps the network busy. The
    // reading below proves the section is on screen at that moment instead (its heading has client rects).
    await p.reload({ waitUntil: 'load' });
    await p.evaluate(() => showTab('settings'));
    await p.click('#s-nav button[data-go="usage"]');
    await p.waitForSelector('#s-sec-usage:not([hidden])');
    await p.waitForFunction(() => USAGE_BUSY === true);
    const firstLoad = await histDrawn();
    ok(firstLoad.heading === true && firstLoad.drawn === false && firstLoad.rows === 0, `while a first read loads, the empty usage history draws no box under its heading (got ${JSON.stringify(firstLoad)})`);
    release2();
    await p.waitForSelector('#usage-history .uhrow');
    const loaded = await histDrawn();
    // The fixture's two days of one model: two rows and the header row.
    ok(loaded.drawn === true && loaded.rows === 3, `CONTROL: once the read answers, the usage history is drawn with its rows (got ${JSON.stringify(loaded)})`);
    await ctx.close();
  } finally {
    await browser.close();
  }
  console.log('\nrender-token-usage-2617: ' + (fails.length ? fails.length + ' failed' : 'all good'));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-token-usage-2617 threw: ' + ((e && e.message) || e)); process.exit(1); });
