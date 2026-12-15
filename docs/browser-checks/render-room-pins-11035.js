/**
 * kosmos#11035 slice 2: the room's pinned posts, a strip above the thread.
 *
 * Asserts, in light and dark, at a desktop width and a phone width, through the page's own functions:
 *   - a read with two pins draws the strip, named "Pinned", above the thread (not inside it), one line per pin: the kind
 *     in words ("Merge hold", in the page's own case), who posted, the post cut to one line with an ellipsis, who pinned
 *     it, and Unpin; every line is one row tall and nothing in the strip runs past its box;
 *   - a click on a pin's words opens it in place to the whole post, inside the strip, and a second click closes it to one
 *     line again, with focus kept on it;
 *   - after an Unpin the strip says so with an Undo, which pins the same post as the same kind again and reads the room;
 *     a refused Undo says why; the Undo goes when the pin is back, and by itself after eight seconds (CONTROL: still
 *     there at five); focus goes to Undo after an Unpin and back to the pin's Unpin after an Undo;
 *   - a room change clears the last room's strip, and a line painted for another room acts on nothing; a second Unpin or
 *     Undo while the first is on its way sends nothing, even after a repaint gives a fresh button;
 *   - the kind, the pinner and the post text are drawn in colours that pass AA against the strip's background;
 *   - on a touchscreen (hover: none) Unpin is at least 44px tall;
 *   - a pin whose post is not in this room says so, and one whose post was corrected says it was replaced (kosmos#11171);
 *   - CONTROL: a read with no pinned list leaves the strip hidden, taking no height;
 *   - Unpin posts room/unpin with the kind and reads the room again; a refused unpin says so, reads the room (another screen may have unpinned it) and Unpin works again;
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
            oneRow: lines.map((l) => { const tt = l.querySelector('.pj-pin-tx'); if (!tt) return false; const cs = getComputedStyle(tt); return tt.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) <= lh * 1.6; }),
            kindText: kind ? kind.textContent : '',
            kindCase: kind ? getComputedStyle(kind).textTransform : '',
            label: (strip.querySelector('.pj-pins-h') || {}).textContent || '',
            txH: tx ? tx.getBoundingClientRect().height : 0,
            byOneLine: lines.every((l) => { const bb = l.querySelector('.pj-pin-by'); return !bb || bb.getBoundingClientRect().height <= lh * 1.6; }),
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
        ok(t + ' who posted, then the post', /^barondraxum MERGE HOLD LIFTED/.test(drawn.texts[0] || ''), drawn.texts[0]);
        ok(t + ' the kind reads as words in the page\'s own case', drawn.kindText === 'Merge hold' && drawn.kindCase === 'none', drawn.kindText + ' ' + drawn.kindCase);
        ok(t + ' the strip is named Pinned', drawn.label === 'Pinned', drawn.label);
        // kosmos#11171: a pinned post its agent has since corrected does not read as current.
        const replaced = await page.evaluate((pins) => pins.map((pin) => {
          const d = document.createElement('div'); d.innerHTML = pjPinLine(pin);
          return d.querySelector('.pj-pin-tx').textContent;
        }), [{ ...PINS[0], row: { ...PINS[0].row, replacedBy: 'm101' } }, PINS[0]]);
        ok(t + ' a pinned post that was replaced says so before its words', /^barondraxum Replaced by a later message: MERGE HOLD LIFTED/.test(replaced[0] || '')
          && !/Replaced/.test(replaced[1] || 'Replaced'), JSON.stringify(replaced));
        ok(t + ' a pin whose post is gone says so', /no longer in this room/.test(drawn.texts[1] || ''), drawn.texts[1]);
        ok(t + ' who pinned it', drawn.bys[0] === 'pinned by barondraxum' && drawn.bys[1] === 'pinned by you', JSON.stringify(drawn.bys));
        ok(t + ' who pinned it stays on one line', drawn.byOneLine);
        ok(t + ' each pin is one line', drawn.oneRow.every(Boolean), JSON.stringify(drawn.oneRow));
        ok(t + ' a long post is cut with an ellipsis', drawn.cut);
        ok(t + ' nothing runs past the strip', drawn.inside && drawn.stripFits);
        for (const [k, v] of Object.entries(drawn.ratios)) ok(t + ' AA contrast: ' + k + ' ' + v.toFixed(2), v >= 4.5);
        if (size.touch) ok(t + ' on a phone the post\'s words take the strip\'s width, on a line of their own', drawn.txFrac >= 0.8, drawn.txFrac.toFixed(2));
        if (size.touch) ok(t + ' Unpin is a 44px tap target on a touchscreen', drawn.unH >= 44, String(drawn.unH));

        // A click on a pin's words opens it in place to the whole post, and a second click closes it; focus stays on it.
        const opened = await page.evaluate(async (pins) => {
          PJ_CURRENT = 'p1';
          pjPinsSet({ rows: [], pinned: pins });
          const strip = document.getElementById('pj-pins');
          const sr = () => strip.getBoundingClientRect();
          const txOf = () => strip.querySelector('button[data-pin-open="merge-hold"]');
          const lh = parseFloat(getComputedStyle(txOf()).lineHeight) || 20;
          const closedH = txOf().getBoundingClientRect().height;
          txOf().click();
          const o = txOf();
          const open = { cls: o.closest('.pj-pin').classList.contains('open'), aria: o.getAttribute('aria-expanded'), h: o.getBoundingClientRect().height,
            focus: document.activeElement === o, inside: o.getBoundingClientRect().right <= sr().right + 1, fits: strip.scrollWidth <= strip.clientWidth + 1,
            ws: getComputedStyle(o).whiteSpace };
          o.click();
          const c = txOf();
          const closed = { cls: c.closest('.pj-pin').classList.contains('open'), aria: c.getAttribute('aria-expanded'), h: c.getBoundingClientRect().height, focus: document.activeElement === c };
          return { lh, closedH, open, closed };
        }, PINS);
        ok(t + ' a click on a pin opens it to the whole post', opened.open.cls && opened.open.aria === 'true' && opened.open.ws === 'pre-wrap' && opened.open.h >= opened.closedH + opened.lh, JSON.stringify(opened));
        ok(t + ' an opened pin stays inside the strip', opened.open.inside && opened.open.fits, JSON.stringify(opened.open));
        ok(t + ' a second click closes it to one line', !opened.closed.cls && opened.closed.aria === 'false' && Math.abs(opened.closed.h - opened.closedH) < 1, JSON.stringify(opened.closed));
        ok(t + ' focus stays on the pin through open and close', opened.open.focus && opened.closed.focus, JSON.stringify({ o: opened.open.focus, c: opened.closed.focus }));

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
          const afterUnpin = { reads, say: say.textContent, calls: calls.length };
          const focusUndo = !!document.activeElement && document.activeElement.matches('#pj-pins button[data-pin-undo="merge-hold"]');
          // The read after the unpin no longer carries merge-hold: the strip offers Undo in its place.
          pjPinsSet({ rows: [], pinned: [pins[1]] });
          const undoB = () => document.querySelector('#pj-pins button[data-pin-undo="merge-hold"]');
          const undoLine = undoB() ? undoB().closest('.pj-pin').textContent : '';
          if (!undoB()) return { calls: calls.slice(0, 2), refused, reads: afterUnpin.reads, say: afterUnpin.say, undoLine, undoRefused: {}, undone: {}, undoGone: false };
          answer = 404;
          undoB().click();
          await new Promise((r) => setTimeout(r, 50));
          const undoRefused = { say: say.textContent, disabled: undoB() ? undoB().disabled : null };
          answer = 200;
          undoB().click();
          await new Promise((r) => setTimeout(r, 50));
          const undoCall = calls[calls.length - 1];
          const undone = { url: undoCall.url, body: undoCall.body, reads, say: say.textContent };
          pjPinsSet({ rows: [], pinned: pins });
          const undoGone = !undoB();
          const focusBack = !!document.activeElement && document.activeElement.matches('#pj-pins button[data-pin-unpin="merge-hold"]');
          return { calls: calls.slice(0, 2), refused, reads: afterUnpin.reads, say: afterUnpin.say, undoLine, undoRefused, undone, undoGone, focusUndo, focusBack };
        }, PINS);
        ok(t + ' after an unpin the strip says so, with Undo', /^Unpinned Merge hold\.\s*Undo$/.test(unpin.undoLine), unpin.undoLine);
        ok(t + ' a refused Undo says why', /no longer in this room/.test(unpin.undoRefused.say), JSON.stringify(unpin.undoRefused));
        ok(t + ' Undo pins the same post as the same kind and reads the room', /\/api\/project\/p1\/room\/pin$/.test(unpin.undone.url) && unpin.undone.body && unpin.undone.body.post === 'm100'
          && unpin.undone.body.kind === 'merge-hold' && unpin.undone.reads === 3 && unpin.undone.say === '', JSON.stringify(unpin.undone));
        ok(t + ' pinned again, the Undo line goes', unpin.undoGone);
        ok(t + ' after an Unpin, focus is on Undo', unpin.focusUndo === true);
        ok(t + ' after an Undo, focus is back on the pin\'s Unpin', unpin.focusBack === true);
        if (theme === 'light' && size.name === 'desktop') {
          // The Undo is offered for eight seconds, then the line goes by itself. CONTROL: it is still there at five.
          const timed = await page.evaluate(async (pins) => {
            window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
            window.loadRoom = () => {};
            pjPinsSet({ rows: [], pinned: pins });
            document.querySelector('#pj-pins button[data-pin-unpin="merge-hold"]').click();
            await new Promise((r) => setTimeout(r, 50));
            pjPinsSet({ rows: [], pinned: [pins[1]] });
            const has = () => !!document.querySelector('#pj-pins button[data-pin-undo]');
            await new Promise((r) => setTimeout(r, 5000));
            const at5 = has();
            await new Promise((r) => setTimeout(r, 3200));
            return { at5, at82: has() };
          }, PINS);
          ok(t + ' Undo is offered for eight seconds, then goes', timed.at5 === true && timed.at82 === false, JSON.stringify(timed));
          // An Undo pressed just before the deadline whose answer comes after it still counts: the line waits for the
          // answer, then the room is read again and the person is told.
          const edge = await page.evaluate(async (pins) => {
            let release; const gate = new Promise((r) => { release = r; });
            let hold = false, reads = 0;
            window.fetch = async () => { if (hold) await gate; return { ok: true, status: 200, json: async () => ({}) }; };
            window.loadRoom = () => { reads += 1; };
            /* Over file:// the page finds no projects and goes back to its list after a while, which lets go of the room;
               in a real room PJ_CURRENT stays put, so hold it for this block's long waits. */
            PJ_CURRENT = 'p1';
            const keep = setInterval(() => { PJ_CURRENT = 'p1'; }, 20);
            pjPinsSet({ rows: [], pinned: pins });
            document.querySelector('#pj-pins button[data-pin-unpin="merge-hold"]').click();
            await new Promise((r) => setTimeout(r, 50));
            pjPinsSet({ rows: [], pinned: [pins[1]] });
            await new Promise((r) => setTimeout(r, 7500));
            hold = true;
            const before = reads;
            if (!document.querySelector('#pj-pins button[data-pin-undo="merge-hold"]')) clearInterval(keep);
            if (!document.querySelector('#pj-pins button[data-pin-undo="merge-hold"]')) return { waiting: 'no Undo at 7.5s', html: document.getElementById('pj-pins').innerHTML.slice(0, 300), undo: JSON.stringify(pjPinUndo), here: PJ_CURRENT, pid: document.getElementById('pj-pins').dataset.pid };
            document.querySelector('#pj-pins button[data-pin-undo="merge-hold"]').click();
            await new Promise((r) => setTimeout(r, 1000));   // past the deadline, the answer still on its way
            const waiting = !!document.querySelector('#pj-pins button[data-pin-undo="merge-hold"]');
            release();
            await new Promise((r) => setTimeout(r, 400));
            clearInterval(keep);
            return { waiting, read: reads - before, say: PJ_ROOM_SAY_LAST, undoLeft: pjPinUndo };
          }, PINS);
          ok(t + ' an Undo answered after the deadline still reads the room', edge.waiting === true && edge.read === 1 && edge.undoLeft === null && /again/.test(edge.say || ''), JSON.stringify(edge));
        }
        ok(t + ' Unpin posts room/unpin with the kind', unpin.calls.length === 2 && /\/api\/project\/p1\/room\/unpin$/.test(unpin.calls[1].url) && unpin.calls[1].body && unpin.calls[1].body.kind === 'merge-hold', JSON.stringify(unpin.calls));
        ok(t + ' a refused unpin says so, reads the room again, and Unpin works again', /could not unpin/.test(unpin.refused.say) && unpin.refused.disabled === false && unpin.refused.reads === 1, JSON.stringify(unpin.refused));
        ok(t + ' an unpin reads the room again', unpin.reads === 2 && unpin.say === '', JSON.stringify({ reads: unpin.reads, say: unpin.say }));

        // Round 3: what the person sees and hears when reads fail or race, and where focus goes.
        const r3 = await page.evaluate(async (pins) => {
          const LIVE = [{ kind: 'merge-hold', id: 'm100', by: 'barondraxum', row: pins[0].row }, { kind: 'status', id: 'm7', by: 'the person', row: { kind: 'post', id: 'm7', from: 'cleo', text: 'Release is cut.', at: 'x' } }];
          let answer = 200;
          window.fetch = async (url) => ({ ok: answer < 300, status: answer, json: async () => ({}) });
          window.loadRoom = () => {};   // every read fails to arrive: the strip must still be right
          PJ_CURRENT = 'p1';
          const strip = document.getElementById('pj-pins');
          const q = (s) => strip.querySelector(s);
          // The page over file:// may have gone back to its list during the long waits: show the room panel again, so focus can land.
          for (const start of [strip, document.getElementById('pj-room-search')]) for (let el = start; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
          const out = {};
          // An Undo whose read never comes: the pin is back at once, by you, focus on its Unpin, no dead Undo line.
          pjPinsSet({ rows: [], pinned: LIVE });
          q('button[data-pin-unpin="merge-hold"]').focus();
          q('button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          q('button[data-pin-undo="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          const line = q('.pj-pin[data-pin-kind="merge-hold"]');
          out.undoNoRead = { back: !!line, by: line ? (line.querySelector('.pj-pin-by') || {}).textContent : '', deadUndo: !!q('button[data-pin-undo]'),
            focus: !!document.activeElement && document.activeElement.matches('button[data-pin-unpin="merge-hold"]') };
          // A repaint while focus is in the strip keeps it on the same control; if that control went, on the label.
          pjPinsSet({ rows: [], pinned: LIVE });
          q('button[data-pin-unpin="status"]').focus();
          pjPinsSet({ rows: [], pinned: [LIVE[0], Object.assign({}, LIVE[1], { row: Object.assign({}, LIVE[1].row, { text: 'Release is cut. Checks pass.' }) })] });
          out.keepSame = !!document.activeElement && document.activeElement.matches('#pj-pins button[data-pin-unpin="status"]');
          pjPinsSet({ rows: [], pinned: [LIVE[0]] });
          out.keepLabel = !!document.activeElement && document.activeElement.matches('#pj-pins .pj-pins-h');
          // A focus asked for by an action does not pull the person out of the search box (or composer) later.
          const search = document.getElementById('pj-room-search');
          if (search) search.focus();
          pjPinsFocus = '#pj-pins button[data-pin-unpin="merge-hold"]';
          pjPinsSet({ rows: [], pinned: LIVE });
          out.noSteal = !search || document.activeElement === search;
          out.focusSpent = pjPinsFocus === null;
          // A second Unpin says the first Undo has gone; an Undo on its way is not said to have gone.
          pjPinsSet({ rows: [], pinned: LIVE });
          q('button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          q('button[data-pin-unpin="status"]').click();
          await new Promise((r) => setTimeout(r, 30));
          out.dropSay = PJ_ROOM_SAY_LAST;
          // A pin whose post is gone offers no Undo.
          pjPinsSet({ rows: [], pinned: [{ kind: 'note', id: 'm55', by: 'ada', row: null }] });
          q('button[data-pin-unpin="note"]').click();
          await new Promise((r) => setTimeout(r, 30));
          out.goneUndo = !!q('button[data-pin-undo="note"]');
          // The menu's Pin, over a status already pinned: the person is told it took that one's place.
          pjPinsSet({ rows: [], pinned: LIVE });
          const room = document.getElementById('pj-room');
          room.innerHTML = '<div class="msg" data-mid="m42"><div class="msg-tx">hello</div><div class="rxns" data-post="m42"></div></div>';
          await pjPinPost(room.querySelector('.msg'));
          out.replacedSay = PJ_ROOM_SAY_LAST;
          answer = 400;
          window.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'this room already has 5 pins; unpin one first' }) });
          await pjPinPost(room.querySelector('.msg'));
          out.limitSay = PJ_ROOM_SAY_LAST;
          pjWinReset('p0'); pjWinReset('p1');
          return out;
        }, PINS);
        ok(t + ' an Undo shows the pin back at once, as pinned by you, with no Undo left', r3.undoNoRead.back && r3.undoNoRead.by === 'pinned by you' && !r3.undoNoRead.deadUndo, JSON.stringify(r3.undoNoRead));
        ok(t + ' after an Undo, focus is on the pin\'s Unpin even when the read never comes', r3.undoNoRead.focus, JSON.stringify(r3.undoNoRead));
        ok(t + ' a repaint keeps focus on the same control', r3.keepSame === true);
        ok(t + ' a repaint that takes the focused pin away puts focus on the strip\'s label', r3.keepLabel === true);
        ok(t + ' an action\'s focus does not pull the person out of the search box', r3.noSteal === true && r3.focusSpent === true, JSON.stringify({ noSteal: r3.noSteal, spent: r3.focusSpent }));
        ok(t + ' a second Unpin says the first Undo has gone', r3.dropSay === 'Unpinned Status. The Undo for Merge hold has gone.', r3.dropSay);
        ok(t + ' a pin whose post is gone offers no Undo', r3.goneUndo === false);
        ok(t + ' Pin to the top says when it took a pinned status\'s place', /in place of the status pinned before/.test(r3.replacedSay || ''), r3.replacedSay);
        ok(t + ' the five-pin refusal reads as the limit', /already has five pins/.test(r3.limitSay || ''), r3.limitSay);

        // Round 4: five opened long pins never squeeze the thread away; focus survives a refused Unpin and an Unpin with
        // no Undo; a new status from the menu ends the old status's Undo.
        const r4 = await page.evaluate(async () => {
          const strip = document.getElementById('pj-pins');
          for (let el = strip; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
          PJ_CURRENT = 'p1';
          window.loadRoom = () => {};
          const q = (s) => strip.querySelector(s);
          const long = 'A long post that runs on. '.repeat(40);
          const five = ['a', 'b', 'c', 'd', 'e'].map((k, i) => ({ kind: 'k' + k, id: 'm' + (200 + i), by: 'ada', row: { kind: 'post', id: 'm' + (200 + i), from: 'ada', text: long, at: 'x' } }));
          pjPinsSet({ rows: [], pinned: five });
          for (const p of five) pjPinsOpen.add(p.kind);
          strip.dataset.html = ''; pjPinsSet({ rows: [], pinned: five });
          const capped = { h: strip.getBoundingClientRect().height, vh: window.innerHeight, scrolls: strip.scrollHeight > strip.clientHeight + 1 };
          pjPinsOpen.clear();
          const out = { capped };
          const two = [{ kind: 'status', id: 'm7', by: 'ada', row: { kind: 'post', id: 'm7', from: 'ada', text: 'Release is cut.', at: 'x' } }, { kind: 'note', id: 'm8', by: 'ada', row: null }];
          window.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
          pjPinsSet({ rows: [], pinned: two });
          q('button[data-pin-unpin="status"]').focus();
          q('button[data-pin-unpin="status"]').click();
          await new Promise((r) => setTimeout(r, 30));
          out.refusedFocus = !!document.activeElement && document.activeElement.matches('#pj-pins button[data-pin-unpin="status"]');
          window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
          q('button[data-pin-unpin="note"]').focus();
          q('button[data-pin-unpin="note"]').click();
          await new Promise((r) => setTimeout(r, 30));
          out.noUndoFocus = document.activeElement && document.activeElement !== document.body ? (document.activeElement.className || document.activeElement.id) : 'body';
          // An Undo for status, then Pin to the top over it: that Undo goes.
          pjPinsSet({ rows: [], pinned: two });
          q('button[data-pin-unpin="status"]').click();
          await new Promise((r) => setTimeout(r, 30));
          const hadUndo = !!q('button[data-pin-undo="status"]');
          const room = document.getElementById('pj-room');
          room.innerHTML = '<div class="msg" data-mid="m42"><div class="msg-tx">hello</div><div class="rxns" data-post="m42"></div></div>';
          await pjPinPost(room.querySelector('.msg'));
          pjPinsSet({ rows: [], pinned: [two[1]] });
          out.menuEndsUndo = { hadUndo, after: !!q('button[data-pin-undo="status"]'), undo: pjPinUndo };
          pjWinReset('p0'); pjWinReset('p1');
          return out;
        });
        ok(t + ' five opened long pins take at most 40% of the screen, and the strip scrolls', r4.capped.h <= r4.capped.vh * 0.4 + 1 && r4.capped.scrolls, JSON.stringify(r4.capped));
        ok(t + ' a refused Unpin keeps focus on Unpin', r4.refusedFocus === true);
        ok(t + ' an Unpin with no Undo leaves focus in the strip, not on the page', r4.noUndoFocus !== 'body', String(r4.noUndoFocus));
        ok(t + ' Pin to the top over a status ends that status\'s Undo', r4.menuEndsUndo.hadUndo === true && r4.menuEndsUndo.after === false && r4.menuEndsUndo.undo === null, JSON.stringify(r4.menuEndsUndo));

        // A room change: the last room's strip goes, and a line painted for it (left on screen) acts on nothing.
        // A second click on Undo or Unpin while the first is on its way sends nothing more, even after a repaint.
        const sw = await page.evaluate(async (pins) => {
          const calls = [];
          let release;
          const gate = new Promise((r) => { release = r; });
          let hold = false;
          window.fetch = async (url, opts) => { calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); if (hold) await gate; return { ok: true, status: 200, json: async () => ({}) }; };
          window.loadRoom = () => {};
          const strip = document.getElementById('pj-pins');
          PJ_CURRENT = 'p1'; pjWinReset('p1');
          pjPinsSet({ rows: [], pinned: pins });
          pjPinsOpen.add('merge-hold');
          PJ_CURRENT = 'p2'; pjWinReset('p2');
          const cleared = { hidden: strip.hidden, html: strip.innerHTML, open: pjPinsOpen.size };
          // A strip left over from p1 (as if its paint were still on screen) while p2 is current.
          PJ_CURRENT = 'p1'; pjPinsSet({ rows: [], pinned: pins }); PJ_CURRENT = 'p2';
          strip.querySelector('button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          const staleCalls = calls.length;
          // Double sends, in p2's own strip.
          pjPinsSet({ rows: [], pinned: pins });
          hold = true;
          strip.querySelector('button[data-pin-unpin="merge-hold"]').click();
          pjPinsSet({ rows: [], pinned: pins.concat([]) }); strip.dataset.html = '';   // a poll repaints a fresh, enabled Unpin
          pjPinsSet({ rows: [], pinned: pins });
          strip.querySelector('button[data-pin-unpin="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          const unpinSends = calls.filter((c) => /room\/unpin$/.test(c.url)).length;
          release(); hold = false;
          await new Promise((r) => setTimeout(r, 30));
          pjPinsSet({ rows: [], pinned: [pins[1]] });
          let release2; const gate2 = new Promise((r) => { release2 = r; });
          window.fetch = async (url, opts) => { calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); await gate2; return { ok: true, status: 200, json: async () => ({}) }; };
          strip.querySelector('button[data-pin-undo="merge-hold"]').click();
          strip.dataset.html = ''; pjPinsSet({ rows: [], pinned: [pins[1]] });
          strip.querySelector('button[data-pin-undo="merge-hold"]').click();
          await new Promise((r) => setTimeout(r, 30));
          const pinSends = calls.filter((c) => /room\/pin$/.test(c.url)).length;
          release2();
          await new Promise((r) => setTimeout(r, 30));
          PJ_CURRENT = 'p1'; pjWinReset('p1');
          return { cleared, staleCalls, unpinSends, pinSends };
        }, PINS);
        ok(t + ' a room change clears the last room\'s pins', sw.cleared.hidden === true && sw.cleared.html === '' && sw.cleared.open === 0, JSON.stringify(sw.cleared));
        ok(t + ' a line left from another room acts on nothing', sw.staleCalls === 0, String(sw.staleCalls));
        ok(t + ' a second Unpin while the first is on its way sends nothing', sw.unpinSends === 1, String(sw.unpinSends));
        ok(t + ' a second Undo while the first is on its way sends nothing', sw.pinSends === 1, String(sw.pinSends));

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
