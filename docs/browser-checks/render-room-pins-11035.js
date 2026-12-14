/**
 * kosmos#11035 slice 2: the room's pinned posts, a strip above the thread.
 *
 * Asserts, in light and dark, at a desktop width and a phone width, through the page's own functions:
 *   - a read with two pins draws the strip above the thread (not inside it), one line per pin: the kind, who posted, the
 *     post's first line cut with an ellipsis, who pinned it, and Unpin; every line is one row tall and nothing in the
 *     strip runs past its box;
 *   - the kind, the pinner and the post text are drawn in colours that pass AA against the strip's background;
 *   - on a touchscreen (hover: none) Unpin is at least 44px tall;
 *   - a pin whose post is not in this room says so;
 *   - CONTROL: a read with no pinned list leaves the strip hidden, taking no height;
 *   - Unpin posts room/unpin with the kind and reads the room again; a refused unpin says so and Unpin works again;
 *   - "Pin to the top" in a room post's message menu posts room/pin with that post and kind status; a 404 says the
 *     message is no longer in the room. CONTROL: a direct conversation's message menu has no Pin.
 *
 * HERMETIC: loads web/index.html over file:// and answers the board's routes with a stubbed fetch; boots no server.
 * The routes themselves are tested in slice 1's server tests.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-room-pins-11035.js
 * HEADED by default; HEADED=0 on a console-less machine.
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-room-pins-11035: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(nodePath.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

const LONG = 'MERGE HOLD LIFTED: kosmos. Why: the cut is served on staging and nothing else changes for anyone in this room today';
const PINS = [
  { kind: 'merge-hold', id: 'm100', by: 'barondraxum', setAt: '2026-12-12T23:53:00.000Z',
    row: { kind: 'post', id: 'm100', from: 'barondraxum', text: LONG + '\nsecond line', at: '2026-12-12T23:53:00.000Z' } },
  { kind: 'status', id: 'm7', by: 'the person', setAt: '2026-12-13T10:00:00.000Z', row: null },
];

/* The contrast of two CSS colours (rgb or rgba over the given background). */
function contrastFn() {
  return function contrast(fg, bg) {
    const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const [br, bgc, bb] = parse(bg);
    let [r, g, b, a] = parse(fg);
    if (a === undefined) a = 1;
    r = r * a + br * (1 - a); g = g * a + bgc * (1 - a); b = b * a + bb * (1 - a);
    const lum = (x, y, z) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(x) + 0.7152 * f(y) + 0.0722 * f(z); };
    const L1 = lum(r, g, b), L2 = lum(br, bgc, bb);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  };
}

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('render-room-pins-11035: could not launch a browser');
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  try {
    for (const theme of ['light', 'dark']) {
      for (const size of [{ name: 'desktop', width: 1100, height: 800, touch: false }, { name: 'phone', width: 390, height: 844, touch: true }]) {
        const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: theme, hasTouch: size.touch, isMobile: size.touch });
        const page = await ctx.newPage();
        const t = '[' + theme + ' ' + size.name + ']';
        page.on('pageerror', (e) => problems.push(t + ' pageerror: ' + e.message));
        await page.goto(PAGE);
        const have = await page.evaluate(() => ['pjPinsSet', 'pjPinLine', 'pjPinPost', 'pjPinPostId', 'msgMenuOpen']
          .filter((f) => { try { return eval('typeof ' + f) !== 'function'; } catch { return true; } }));
        ok(t + ' the #11035 functions are on the page', have.length === 0, JSON.stringify(have));

        // Show the room panel's strip and thread, wherever the page keeps them, so their boxes can be measured.
        const drawn = await page.evaluate(({ pins, contrastSrc }) => {
          const contrast = eval('(' + contrastSrc + ')')();
          const strip = document.getElementById('pj-pins');
          const thread = document.getElementById('pj-room');
          for (let el = strip; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
          pjPinsSet({ rows: [] });
          const before = { hidden: strip.hidden, h: strip.getBoundingClientRect().height, html: strip.innerHTML };
          pjPinsSet({ rows: [], pinned: pins });
          const lines = [...strip.querySelectorAll('.pj-pin')];
          const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
          const bg = bgOf(strip);
          const line0 = lines[0];
          const tx = line0 ? line0.querySelector('.pj-pin-tx') : null;
          const kind = line0 ? line0.querySelector('.pj-pin-kind') : null;
          const by = line0 ? line0.querySelector('.pj-pin-by') : null;
          const un = line0 ? line0.querySelector('button[data-pin-unpin]') : null;
          const lh = tx ? parseFloat(getComputedStyle(tx).lineHeight) || 20 : 20;
          const sr = strip.getBoundingClientRect();
          return {
            before,
            hidden: strip.hidden,
            aboveThread: !!(thread && (strip.compareDocumentPosition(thread) & Node.DOCUMENT_POSITION_FOLLOWING)) && !thread.contains(strip),
            n: lines.length,
            kinds: lines.map((l) => l.getAttribute('data-pin-kind')),
            texts: lines.map((l) => (l.querySelector('.pj-pin-tx') || {}).textContent),
            bys: lines.map((l) => (l.querySelector('.pj-pin-by') || {}).textContent),
            oneRow: lines.map((l) => { const tt = l.querySelector('.pj-pin-tx'); return tt ? tt.getBoundingClientRect().height <= lh * 1.6 : false; }),
            cut: tx ? tx.scrollWidth > tx.clientWidth && getComputedStyle(tx).textOverflow === 'ellipsis' : false,
            inside: lines.every((l) => [...l.children].every((c) => { const r = c.getBoundingClientRect(); return r.right <= sr.right + 1 && r.left >= sr.left - 1; })),
            stripFits: strip.scrollWidth <= strip.clientWidth + 1,
            txFrac: tx ? tx.getBoundingClientRect().width / sr.width : 0,
            unH: un ? un.getBoundingClientRect().height : 0,
            ratios: { kind: kind ? contrast(getComputedStyle(kind).color, bg) : 0, by: by ? contrast(getComputedStyle(by).color, bg) : 0, tx: tx ? contrast(getComputedStyle(tx).color, bg) : 0 },
          };
        }, { pins: PINS, contrastSrc: contrastFn.toString() });

        ok(t + ' CONTROL: no pinned list, no strip', drawn.before.hidden === true && drawn.before.h === 0 && drawn.before.html === '', JSON.stringify(drawn.before));
        ok(t + ' two pins shown', drawn.hidden === false && drawn.n === 2 && drawn.kinds.join() === 'merge-hold,status', JSON.stringify(drawn.kinds));
        ok(t + ' the strip is above the thread, outside it', drawn.aboveThread);
        ok(t + ' who posted and only the first line', /^barondraxum MERGE HOLD LIFTED/.test(drawn.texts[0] || '') && !/second line/.test(drawn.texts[0] || ''), drawn.texts[0]);
        ok(t + ' a pin whose post is gone says so', /no longer in this room/.test(drawn.texts[1] || ''), drawn.texts[1]);
        ok(t + ' who pinned it', drawn.bys[0] === 'pinned by barondraxum' && drawn.bys[1] === 'pinned by you', JSON.stringify(drawn.bys));
        ok(t + ' each pin is one line', drawn.oneRow.every(Boolean), JSON.stringify(drawn.oneRow));
        ok(t + ' a long post is cut with an ellipsis', drawn.cut);
        ok(t + ' nothing runs past the strip', drawn.inside && drawn.stripFits);
        for (const [k, v] of Object.entries(drawn.ratios)) ok(t + ' AA contrast: ' + k + ' ' + v.toFixed(2), v >= 4.5);
        if (size.touch) ok(t + ' on a phone the post\'s words take the strip\'s width, on a line of their own', drawn.txFrac >= 0.8, drawn.txFrac.toFixed(2));
        if (size.touch) ok(t + ' Unpin is a 44px tap target on a touchscreen', drawn.unH >= 44, String(drawn.unH));

        // Unpin: posts the kind and reads the room again; a refusal says so and leaves Unpin usable.
        const unpin = await page.evaluate(async (pins) => {
          const calls = [];
          let answer = 200;
          window.fetch = async (url, opts) => { calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); return { ok: answer < 300, status: answer, json: async () => ({ ok: answer < 300 }) }; };
          let reads = 0;
          window.loadRoom = () => { reads += 1; };
          PJ_CURRENT = 'p1';
          pjPinsSet({ rows: [], pinned: pins });
          const say = document.getElementById('pj-room-msg');
          answer = 500;
          document.querySelector('#pj-pins button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 50));
          const refused = { say: say.textContent, disabled: document.querySelector('#pj-pins button[data-pin-unpin="merge-hold"]').disabled, reads };
          answer = 200;
          document.querySelector('#pj-pins button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 50));
          return { calls, refused, reads, say: say.textContent };
        }, PINS);
        ok(t + ' Unpin posts room/unpin with the kind', unpin.calls.length === 2 && /\/api\/project\/p1\/room\/unpin$/.test(unpin.calls[1].url) && unpin.calls[1].body && unpin.calls[1].body.kind === 'merge-hold', JSON.stringify(unpin.calls));
        ok(t + ' a refused unpin says so, reads nothing, and Unpin works again', /could not unpin/.test(unpin.refused.say) && unpin.refused.disabled === false && unpin.refused.reads === 0, JSON.stringify(unpin.refused));
        ok(t + ' an unpin reads the room again', unpin.reads === 1 && unpin.say === '', JSON.stringify({ reads: unpin.reads, say: unpin.say }));

        // Pin to the top, from a room post's message menu; and not in a direct conversation.
        const pin = await page.evaluate(async () => {
          const calls = [];
          let answer = 200;
          window.fetch = async (url, opts) => { calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); return { ok: answer < 300, status: answer, json: async () => ({}) }; };
          let reads = 0;
          window.loadRoom = () => { reads += 1; };
          PJ_CURRENT = 'p1';
          const room = document.getElementById('pj-room');
          room.innerHTML = '<div class="msg" data-mid="m42"><div class="msg-tx">hello</div><div class="rxns" data-post="m42"></div></div>';
          const row = room.querySelector('.msg');
          msgMenuOpen(row, 20, 20);
          const item = document.getElementById('msg-menu-pin');
          const shown = !!item && !item.hidden;
          if (item) item.click();
          await new Promise((r) => setTimeout(r, 50));
          const first = { calls: calls.slice(), reads };
          answer = 404;
          msgMenuOpen(row, 20, 20);
          document.getElementById('msg-menu-pin').click();
          await new Promise((r) => setTimeout(r, 50));
          const gone = document.getElementById('pj-room-msg').textContent;
          let dm = document.getElementById('d-dmthread');
          if (!dm) { dm = document.createElement('div'); dm.id = 'd-dmthread'; document.body.appendChild(dm); }
          dm.innerHTML = '<div class="msg" data-mid="d1"><div class="msg-tx">hi</div><div class="rxns" data-post="d1"></div></div>';
          msgMenuOpen(dm.querySelector('.msg'), 20, 20);
          const dmItem = document.getElementById('msg-menu-pin');
          const menu = document.getElementById('msg-menu');
          // Seen by a person: the item is hidden, or the menu did not open at all.
          return { shown, first, gone, dmHidden: !dmItem || dmItem.hidden || !menu || menu.hidden, dmMenuOpen: !!menu && !menu.hidden };
        });
        ok(t + ' the message menu offers Pin on a room post', pin.shown);
        ok(t + ' Pin posts room/pin with the post and kind status, then reads the room', pin.first.calls.length === 1 && /\/api\/project\/p1\/room\/pin$/.test(pin.first.calls[0].url)
          && pin.first.calls[0].body && pin.first.calls[0].body.post === 'm42' && pin.first.calls[0].body.kind === 'status' && pin.first.reads === 1, JSON.stringify(pin.first));
        ok(t + ' a 404 says the message is no longer in the room', /no longer in this room/.test(pin.gone), pin.gone);
        ok(t + ' CONTROL: a direct conversation\'s menu has no Pin', pin.dmHidden);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (problems.length) {
    for (const p of problems) console.log('  FAIL  ' + p);
    console.log('FAILED: ' + problems.length + ' (' + pass + ' passed)');
    process.exit(1);
  }
  console.log('render-room-pins-11035: PASS (' + pass + ' checks)');
})();
