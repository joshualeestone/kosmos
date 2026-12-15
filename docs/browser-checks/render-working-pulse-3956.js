// Browser-check-surface: acard lrow pjm-working working-pulse
'use strict';
/**
 * #3956 (Josh, 2026-09-26): the green ground of a working agent pulses slowly, a little greener and
 * back, and never for someone who asked for reduced motion.
 *
 * Boots a real sandboxed board with one working and one idle agent and reads the RENDERED grid card:
 *   - the working card runs `working-pulse`, slowly (3s or more per cycle), forever;
 *   - its ground is sampled across one full cycle and must swing toward green and back, and stay
 *     light at its greenest (a pulse that never moves, or one that goes dark, both fail);
 *   - watched for 16 s while the card is rebuilt every 5 s, a rebuilt card continues the pulse instead of
 *     snapping back to the plain surface, judged against a copy of the card that is never rebuilt, so a slow
 *     machine's long gaps between frames do not read as a snap (#11161), with a made-up snap as the control;
 *   - the idle card does not pulse;
 *   - a list row (also in the one-screen folded layout) and a project member box carry the same animation;
 *   - in the dark theme the working ground still swings toward green
 *     (read from elements placed in the real page, so the page's own stylesheet decides);
 *   - under prefers-reduced-motion nothing pulses and the working card keeps its static ground.
 *   - #4765: the pulse and the pill's breath animate ONLY opacity, each on its own ::before layer (the box's, the pill's). A colour
 *     animation (what shipped in 0.7.11) makes the browser restyle and repaint every working box on
 *     every frame, which kept a quarter to over half of the page's main thread busy at rest (measured).
 * Control: the same readings on the idle card show the instrument can see "no pulse".
 *
 * #4765: the pulse now lives on the box's ::before (a green layer that fades), so both instruments read
 * what the screen shows: `anim` reads the ::before, and `ground` paints the box's colour and then the
 * ::before's colour at its current opacity.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-working-pulse-3956.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pulse-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium, webkit } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

/* How green a colour leans: green minus the mean of red and blue, on sRGB bytes. */
const lean = (c) => c[1] - (c[0] + c[2]) / 2;

/* The element's background colour as sRGB bytes [r, g, b]. Painted through a 1x1 canvas, because a
   colour mid-animation computes as oklab(...) (the interpolation space), not rgb(...), and reading
   that string's numbers as bytes is a wrong instrument that reports no movement at all. */
/* The box's colour with its ::before layer composited over it at the layer's current opacity. */
const COMPOSITE = `(el) => {
  const c = document.createElement('canvas');
  c.width = 1; c.height = 1;
  const x = c.getContext('2d');
  x.fillStyle = getComputedStyle(el).backgroundColor;
  x.fillRect(0, 0, 1, 1);
  const b = getComputedStyle(el, '::before');
  if (b.content !== 'none') {
    x.globalAlpha = Number(b.opacity);
    x.fillStyle = b.backgroundColor;
    x.fillRect(0, 0, 1, 1);
  }
  return Array.from(x.getImageData(0, 0, 1, 1).data.slice(0, 3));
}`;
async function ground(page, sel) {
  return page.$eval(sel, new Function('return ' + COMPOSITE)());
}
async function anim(page, sel) {
  return page.$eval(sel, (el) => {
    const cs = getComputedStyle(el, '::before');
    return { name: cs.animationName, dur: cs.animationDuration, count: cs.animationIterationCount, onBox: getComputedStyle(el).animationName };
  });
}

/* kosmos#11161. SNAP: how far the card's green may be from its never-rebuilt copy's. The snap this guards against
   is about five.
   PULSE_DELAYS (for proving this check, never set in CI): milliseconds to wait before each reading, repeated in
   turn, so PULSE_DELAYS=150 is an evenly slow machine and PULSE_DELAYS=130,130,400 one that stalls. */
const SNAP = 2.5;
const DELAYS = (process.env.PULSE_DELAYS || '').split(',').filter(Boolean).map(Number);
if (DELAYS.some((n) => !(n >= 0))) throw new Error('PULSE_DELAYS must be numbers of milliseconds');
const told = (w) => `at most ${w.worst.apart.toFixed(2)} apart (card ${w.worst.card.toFixed(2)}, its copy ${w.worst.lo.toFixed(2)} to ${w.worst.hi.toFixed(2)}), ${w.worst.gap} ms after the reading before${w.worst.rebuilt ? ', card just rebuilt' : ''}; ${w.frames} frames, longest gap ${w.longest} ms`;

/* Reads the working card and a never-rebuilt copy of it together for `ms`, rebuilding the card every 5 s. With
   `jump`, it makes one rebuild instead, restarts that card's pulse at 0% once its copy leans at least `green`, and stops. */
function watchPulse(page, opts) {
  return page.evaluate(async ({ src, ms, delays, jump, green }) => {
    /* eslint-disable no-undef */
    const composite = new Function('return ' + src)();
    const px = (el) => { const d = composite(el); return d[1] - (d[0] + d[2]) / 2; };
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const wait = (n) => new Promise((r) => setTimeout(r, n));
    const rebuild = () => { GRID_HTML = null; repaintAgentOrder(); };
    const ref = document.querySelector('.acard.working').cloneNode(true);
    ref.dataset.pulse11161 = 'ref';
    ref.style.cssText += ';position:fixed;left:0;top:0;width:200px;pointer-events:none';
    document.body.appendChild(ref);
    const find = () => document.querySelector('.acard.working:not([data-pulse11161])');
    const out = { worst: { apart: -1, card: 0, lo: 0, hi: 0, gap: 0, rebuilt: false }, replaced: 0, frames: 0, longest: 0, jumped: false };
    let prev = null; let least = Infinity; let most = -Infinity; let turn = 0;
    const start = performance.now();
    let nextRebuild = start + 5000;
    while (performance.now() < start + ms && !out.jumped) {
      if (delays.length) await wait(delays[turn++ % delays.length]);
      await frame();
      // Its own step, read on the NEXT frame, as a poll's rebuild is: the page pins the pulse from a MutationObserver
      // (a microtask), so reading in the same step as the write would read the card before the page could pin it.
      if (!jump && performance.now() >= nextRebuild) { rebuild(); nextRebuild += 5000; continue; }
      if (jump && out.frames >= 3) {
        rebuild();
        await wait(400);   // past the page's own pins, the MutationObserver's and animationstart's, which would undo the jump
        while (px(ref) < green && performance.now() < start + ms) await frame();
        for (const a of find().getAnimations({ subtree: true })) {
          if (a.animationName === 'working-pulse') { a.startTime = document.timeline.currentTime; out.jumped = true; }
        }
        // read below in this same step, so no stall can come between the jump and its reading
      }
      const el = find();
      if (!el) continue;
      // The copy is read on both sides of the card: webkit's pulse moves on between two reads in one step, so a
      // stall between them would otherwise part the two.
      const t = performance.now(); const before = px(ref); const card = px(el); const after = px(ref);
      const lo = Math.min(before, after); const hi = Math.max(before, after);
      const apart = Math.max(lo - card, card - hi, 0);
      least = Math.min(least, lo); most = Math.max(most, hi);
      if (prev) {
        const gap = Math.round(t - prev.t); const rebuilt = el !== prev.el;
        if (rebuilt) out.replaced += 1;
        out.frames += 1; out.longest = Math.max(out.longest, gap);
        if (apart > out.worst.apart) out.worst = { apart, card, lo, hi, gap, rebuilt };
      }
      prev = { el, t };
    }
    out.refKept = ref.isConnected; out.refSwing = most - least;
    ref.remove();
    rebuild();   // leaves a card on the page's own clock, whatever the jump did to the last one
    await frame();
    return out;
    /* eslint-enable no-undef */
  }, { src: COMPOSITE, ...opts });
}

/* The list row, its one-screen variant and the project member box, placed into the real page so
   the page's own stylesheet decides what they carry. */
async function placeSiblings(page) {
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.dataset.pulse3956 = 'host';
    host.innerHTML = '<div class="lrow working" data-pulse3956="lrow"></div><div class="lrow" data-pulse3956="lrow-idle"></div>';
    document.body.appendChild(host);
    let pj = document.getElementById('pj-one-agents');
    if (!pj) { pj = document.createElement('div'); pj.id = 'pj-one-agents'; document.body.appendChild(pj); }
    const m = document.createElement('div');
    m.className = 'pj-member pjm-working';
    m.dataset.pulse3956 = 'pjm';
    pj.appendChild(m);
  });
}

(async () => {
  fleet.install([
    fleet.agent('beatrix', { state: 'working', displayName: 'Beatrix', role: 'Collections Coordinator' }),
    fleet.agent('cosmo', { state: 'idle', displayName: 'Cosmo', role: 'Researcher' }),
  ]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        /* --- motion allowed --- */
        /* 2x (a Retina Mac): at 1x the browser rounds the pill's 1.5px border to 1px, where a 1px and a 1.5px ring
           cannot be told apart and the pill-ring assertion below would pass either way (measured, #4765 review 1). */
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });
        const page = await ctx.newPage();
        await page.goto(URL);
        await page.waitForSelector('.acard.working', { timeout: 20000 });
        await page.waitForSelector('.acard:not(.working)', { timeout: 20000 });
        const w = await anim(page, '.acard.working');
        chk(w.name === 'working-pulse', `${engineName}: the working card runs working-pulse`, JSON.stringify(w));
        chk(parseFloat(w.dur) >= 3, `${engineName}: the pulse is slow (3s or more per cycle)`, w.dur);
        chk(w.count === 'infinite', `${engineName}: the pulse never stops while working`, w.count);
        /* #4765: what makes it cheap. Every running glow animation (the pulse and the pill's breath) changes
           ONLY opacity, and none runs on a box itself. A background, border or colour here is the 0.7.11 cost. */
        const props = await page.evaluate(() => document.getAnimations()
          .filter((a) => a.animationName === 'working-pulse' || a.animationName === 'breathe')
          .map((a) => ({ name: a.animationName, pseudo: a.effect.pseudoElement || '', props: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)) })));
        chk(props.some((a) => a.name === 'working-pulse') && props.some((a) => a.name === 'breathe'), `${engineName}: precondition: the pulse and the breath are both running`, JSON.stringify(props.map((a) => a.name)));
        chk(props.every((a) => a.props.length === 1 && a.props[0] === 'opacity'), `${engineName}: the pulse and the breath animate only opacity`, JSON.stringify(props));
        chk(props.every((a) => a.pseudo === '::before'), `${engineName}: the pulse and the breath run on a ::before layer, not on the box`, JSON.stringify(props.map((a) => a.pseudo)));
        chk(w.onBox === 'none', `${engineName}: the working card itself runs no animation`, w.onBox);
        /* #4765 review 1: the pill's breath layer must cover the pill's WHOLE border (its peak colour is computed for a
           1.5px ring over a 1.5px ring), and at rest the pill shows the breath's low point in both themes. */
        const pill = await page.$eval('.acard.working .astate.st-working', (el) => {
          const cs = getComputedStyle(el), b = getComputedStyle(el, '::before');
          return { bw: cs.borderTopWidth, layerBw: b.borderTopWidth, layerTop: b.top, border: cs.borderTopColor, bg: cs.backgroundColor };
        });
        /* WebKit (what the Mac app renders with, on a 2x screen) keeps the pill's 1.5px border, and the layer must sit
           exactly on it. Chromium rounds that border to 1px even at 2x (measured), while the layer's offset stays
           1.5px, so there the ring can sit up to half a pixel out: allowed, and said so on #4765. */
        const exact = engineName === 'webkit';
        chk(pill.layerBw === pill.bw && (exact ? pill.bw === '1.5px' && parseFloat(pill.layerTop) === -1.5 : Math.abs(parseFloat(pill.layerTop) + parseFloat(pill.bw)) <= 0.5),
          `${engineName}: the breath layer covers the pill's whole border (at 2x${exact ? ', exactly' : ', within half a pixel'})`, JSON.stringify(pill));
        chk(pill.border === 'rgba(47, 125, 90, 0.38)' && pill.bg === 'rgba(47, 125, 90, 0.07)', `${engineName}: at rest the pill shows the breath's low point`, JSON.stringify(pill));

        /* Sampled across one full cycle: the ground must swing, gently. */
        const raw = [];
        for (let k = 0; k < 9; k++) { raw.push(await ground(page, '.acard.working')); await page.waitForTimeout(450); }
        const samples = raw;
        const leans = samples.map(lean);
        const swing = Math.max(...leans) - Math.min(...leans);
        chk(swing > 3, `${engineName}: the working ground swings toward green and back over one cycle`, `green lean ${Math.min(...leans).toFixed(1)}..${Math.max(...leans).toFixed(1)}`);
        const greenest = samples[leans.indexOf(Math.max(...leans))];
        chk(Math.min(...greenest) >= 200, `${engineName}: at its greenest the light ground stays light, never dark`, String(greenest));

        /* A rebuilt card must pick the pulse up where the old one left it rather than snap back to
           the plain surface. Watched for 16 s, re-finding the card each time: at least two rebuilds
           must happen (or this arm proves nothing). kosmos#8990: a poll that changes nothing no longer
           rebuilds the grid (setGridHtml skips markup it already wrote), and this fixture's cards do not
           change, so the watch makes the rebuild itself every 5 s.
           kosmos#11161: the card is judged against a copy of it that is never rebuilt, not against its own
           reading a frame ago. The pulse moves further across a long gap between two readings, so a slow
           machine's ordinary movement used to read as a snap. Both run on the page's one clock, so over any
           gap they stay together, and being apart is the snap. */
        const watch = await watchPulse(page, { ms: 16000, delays: DELAYS });
        chk(watch.replaced >= 2, `${engineName}: precondition: the board rebuilt the working card during the watch`, `rebuilt ${watch.replaced}x`);
        chk(watch.refKept && watch.refSwing > 3, `${engineName}: precondition: the copy it is compared with was never rebuilt, and pulses`, `swing ${watch.refSwing.toFixed(1)}`);
        chk(watch.worst.apart < SNAP, `${engineName}: a rebuilt card continues the pulse, it does not snap back to white`, told(watch));

        /* Control (kosmos#11161): a made-up snap across a gap of 400 ms or more must be seen. The card is rebuilt and its
           pulse restarted at 0% while the copy is green, which is what a rebuild did before #3956. */
        const jump = await watchPulse(page, { ms: 20000, delays: DELAYS, jump: true, green: 0.8 * watch.refSwing });
        chk(jump.jumped, `${engineName}: precondition: the made-up snap was made`);
        chk(jump.worst.apart >= SNAP && jump.worst.rebuilt && jump.worst.gap >= 390, `${engineName}: control: a made-up snap across a long gap is caught`, told(jump));

        /* Control: the idle card does not pulse, and the same instrument says so. */
        const i = await anim(page, '.acard:not(.working)');
        chk(i.name === 'none', `${engineName}: control: an idle card does not pulse`, i.name);
        const idle = [];
        for (let k = 0; k < 9; k++) { idle.push(lean(await ground(page, '.acard:not(.working)'))); await page.waitForTimeout(450); }
        chk(Math.max(...idle) - Math.min(...idle) < 0.5, `${engineName}: control: an idle card's ground holds still over the same cycle`, idle.map((x) => x.toFixed(1)).join(','));

        await placeSiblings(page);
        for (const sel of ['[data-pulse3956="lrow"]', '[data-pulse3956="pjm"]']) {
          const s = await anim(page, sel);
          chk(s.name === 'working-pulse', `${engineName}: ${sel} (working) carries the same pulse`, s.name);
        }
        chk((await anim(page, '[data-pulse3956="lrow-idle"]')).name === 'none', `${engineName}: control: an idle list row does not pulse`);
        /* The one-screen layout folds the list and re-declares the row's ground (its own rule). The
           pulse must still apply there and the wash must still be drawn under it. */
        const folded = await page.evaluate(() => {
          const html = document.documentElement, body = document.body;
          const before = { layout: html.getAttribute('data-layout'), cls: body.className };
          html.setAttribute('data-layout', 'consolidated');
          body.classList.add('consolidated', 'fold-a');
          const el = document.querySelector('[data-pulse3956="lrow"]');
          const out = { name: getComputedStyle(el, '::before').animationName, wash: /gradient/.test(getComputedStyle(el).backgroundImage), layerTop: getComputedStyle(el, '::before').top, border: getComputedStyle(el).borderTopWidth };
          if (before.layout === null) html.removeAttribute('data-layout'); else html.setAttribute('data-layout', before.layout);
          body.className = before.cls;
          return out;
        });
        chk(folded.name === 'working-pulse' && folded.wash, `${engineName}: the one-screen (folded) list row pulses over its wash`, JSON.stringify(folded));
        /* #4765 review 2: the one-screen row has no border, so its layer sits on the box, not 1px outside it. */
        chk(folded.border === '0px' && folded.layerTop === '0px', `${engineName}: the one-screen row's layer sits on the box (no border to cover)`, JSON.stringify(folded));

        /* Dark theme: the pulse mixes into the dark surface, so it must still swing there. */
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
        const dark = [];
        for (let k = 0; k < 9; k++) { dark.push(lean(await ground(page, '.acard.working'))); await page.waitForTimeout(450); }
        const darkPill = await page.$eval('.acard.working .astate.st-working', (el) => getComputedStyle(el).borderTopColor);
        chk(darkPill === 'rgba(47, 125, 90, 0.38)', `${engineName}: in the dark theme too, the pill's border breathes from the old low point (not the static mint)`, darkPill);
        await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
        chk(Math.max(...dark) - Math.min(...dark) > 2, `${engineName}: in the dark theme the working ground still swings toward green`, `green lean ${Math.min(...dark).toFixed(1)}..${Math.max(...dark).toFixed(1)}`);

        await ctx.close();

        /* --- reduced motion --- */
        const rctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
        const rpage = await rctx.newPage();
        await rpage.goto(URL);
        await rpage.waitForSelector('.acard.working', { timeout: 20000 });
        const r = await anim(rpage, '.acard.working');
        chk(r.name === 'none' && r.onBox === 'none', `${engineName}: reduced motion: the working card does not pulse (neither its layer nor the box)`, JSON.stringify(r));
        const rpill = await rpage.$eval('.acard.working .astate.st-working', (el) => ({ border: getComputedStyle(el).borderTopColor, bg: getComputedStyle(el).backgroundColor, layer: getComputedStyle(el, '::before').content }));
        chk(rpill.border === 'rgba(47, 125, 90, 0.55)' && rpill.bg === 'rgba(47, 125, 90, 0.14)' && rpill.layer === 'none', `${engineName}: reduced motion: the pill is its old static self, with no breath layer`, JSON.stringify(rpill));
        const surface = await rpage.evaluate(() => {
          const d = document.createElement('div');
          d.dataset.pulse3956 = 'surface';
          d.style.backgroundColor = 'var(--k-surface)';
          document.body.appendChild(d);
        }).then(() => ground(rpage, '[data-pulse3956="surface"]'));
        /* Sampled across a full cycle, not once: a single reading can land on the pulse's trough,
           which equals the surface, and pass with the reduced-motion rule gone. */
        const rgs = [];
        for (let k = 0; k < 9; k++) { rgs.push(String(await ground(rpage, '.acard.working'))); await rpage.waitForTimeout(450); }
        chk(rgs.every((x) => x === String(surface)), `${engineName}: reduced motion: the ground under the wash stays the plain surface for a whole cycle`, `${[...new Set(rgs)].join(' | ')} vs ${surface}`);
        chk(await rpage.$eval('.acard.working', (el) => /gradient/.test(getComputedStyle(el).backgroundImage)),
          `${engineName}: reduced motion: the static green wash is still there`);
        await placeSiblings(rpage);
        for (const sel of ['[data-pulse3956="lrow"]', '[data-pulse3956="pjm"]']) {
          chk((await anim(rpage, sel)).name === 'none', `${engineName}: reduced motion: ${sel} does not pulse`);
        }
        await rctx.close();
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  const total = fail.length;
  console.log(total ? `${total} check(s) FAILED` : 'all checks passed');
  process.exit(total ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
