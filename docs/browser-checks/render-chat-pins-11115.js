/**
 * kosmos#11115 slice 1: a direct conversation's current decision, a strip above the thread on the agent's page.
 *
 * Asserts, in light and dark, at a desktop width and a phone width, through the page's own functions:
 *   - CONTROL: a read with no pin leaves the strip hidden, taking no height;
 *   - a read with a pin draws the strip, named "Current decision", above the thread (not inside it): who wrote the
 *     message, its words cut to one line with an ellipsis, who pinned it, and Unpin; nothing runs past the strip;
 *   - the words and who pinned it are drawn in colours that pass AA against the strip's background;
 *   - on a touchscreen (hover: none) Unpin is at least 44px tall;
 *   - a click on the words opens them in place to the whole of what was kept, and a second click closes them, with focus
 *     kept on them;
 *   - Unpin posts thread/unpin; a refused unpin says so and Unpin works again; after an Unpin the strip says so with an
 *     Undo and focus on it; a refused Undo says why; Undo pins the same message again (the same time and sender) and
 *     focus goes back to Unpin; the Undo goes by itself after eight seconds (CONTROL: still there at five);
 *   - "Pin as the current decision" in a direct message's menu posts thread/pin with that message's time, and from ''
 *     for the person's own message (none for the agent's); a 404 says the message is no longer there.
 *     CONTROL: a room post's menu does not offer it.
 *   - opening another agent clears the strip, and a strip painted for another conversation acts on nothing.
 *   - a decision over 280 characters whose message is not loaded opens to the whole of it, read from thread/pin; a failed
 *     read says the words are shortened. CONTROL: a 279-character decision opens with no read.
 *
 * HERMETIC: loads web/index.html over file:// and answers the board's routes with a stubbed fetch; boots no server.
 * The routes themselves are tested in server.chat-pins-11115.test.js.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-chat-pins-11115.js
 * HEADED by default; HEADED=0 on a console-less machine.
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-chat-pins-11115: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(nodePath.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

const AT = '2026-12-14T10:05:00.000Z';
const LONG = 'We ship on Friday. The release notes go out the day before, and nothing else changes for anyone this week at all';
const PIN = { at: AT, from: 'leo', by: 'the person', setAt: '2026-12-14T11:00:00.000Z', excerpt: LONG + '\nsecond line' };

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
    console.error('render-chat-pins-11115: could not launch a browser');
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
        const have = await page.evaluate(() => ['dmPinSet', 'dmPinLine', 'dmPinReset', 'dmPinMessage', 'msgMenuOpen']
          .filter((f) => { try { return eval('typeof ' + f) !== 'function'; } catch { return true; } }));
        ok(t + ' the #11115 functions are on the page', have.length === 0, JSON.stringify(have));

        // Show the agent page's strip and thread, wherever the page keeps them, so their boxes can be measured.
        const drawn = await page.evaluate(({ pin, contrastSrc }) => {
          const contrast = eval('(' + contrastSrc + ')')();
          CURRENT = { sessionName: 'leo', name: 'Leo' };
          window.paintTalk = async () => {};   // the reads are not under test here
          const strip = document.getElementById('d-dmpin');
          const thread = document.getElementById('d-dmthread');
          for (let el = strip; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
          dmPinSet('leo', null, 'Leo');
          const before = { hidden: strip.hidden, h: strip.getBoundingClientRect().height, html: strip.innerHTML };
          dmPinSet('leo', pin, 'Leo');
          const line = strip.querySelector('.pj-pin');
          const tx = line ? line.querySelector('.pj-pin-tx') : null;
          const by = line ? line.querySelector('.pj-pin-by') : null;
          const un = line ? line.querySelector('button[data-dmpin-unpin]') : null;
          const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
          const bg = bgOf(strip);
          const lh = tx ? parseFloat(getComputedStyle(tx).lineHeight) || 20 : 20;
          const sr = strip.getBoundingClientRect();
          return {
            before,
            hidden: strip.hidden,
            session: strip.dataset.session,
            aboveThread: !!(thread && (strip.compareDocumentPosition(thread) & Node.DOCUMENT_POSITION_FOLLOWING)) && !thread.contains(strip),
            label: (strip.querySelector('.pj-pins-h') || {}).textContent || '',
            text: tx ? tx.textContent : '',
            by: by ? by.textContent : '',
            oneRow: tx ? tx.getBoundingClientRect().height - parseFloat(getComputedStyle(tx).paddingTop) - parseFloat(getComputedStyle(tx).paddingBottom) <= lh * 1.6 : false,
            cut: tx ? tx.scrollWidth > tx.clientWidth && getComputedStyle(tx).textOverflow === 'ellipsis' : false,
            inside: line ? [...line.children].every((c) => { const r = c.getBoundingClientRect(); return r.right <= sr.right + 1 && r.left >= sr.left - 1; }) : false,
            stripFits: strip.scrollWidth <= strip.clientWidth + 1,
            unH: un ? un.getBoundingClientRect().height : 0,
            ratios: { by: by ? contrast(getComputedStyle(by).color, bg) : 0, tx: tx ? contrast(getComputedStyle(tx).color, bg) : 0 },
          };
        }, { pin: PIN, contrastSrc: contrastFn.toString() });

        ok(t + ' CONTROL: no pin, no strip', drawn.before.hidden === true && drawn.before.h === 0 && drawn.before.html === '', JSON.stringify(drawn.before));
        ok(t + ' a pin draws the strip, named Current decision', drawn.hidden === false && drawn.label === 'Current decision', drawn.label);
        ok(t + ' the strip records whose conversation it is', drawn.session === 'leo', drawn.session);
        ok(t + ' the strip is above the thread, outside it', drawn.aboveThread);
        ok(t + ' who wrote it, then its words', /^Leo We ship on Friday/.test(drawn.text), drawn.text);
        ok(t + ' who pinned it', drawn.by === 'pinned by you', drawn.by);
        ok(t + ' the decision is one line, cut with an ellipsis', drawn.oneRow && drawn.cut, JSON.stringify({ oneRow: drawn.oneRow, cut: drawn.cut }));
        ok(t + ' nothing runs past the strip', drawn.inside && drawn.stripFits);
        for (const [k, v] of Object.entries(drawn.ratios)) ok(t + ' AA contrast: ' + k + ' ' + v.toFixed(2), v >= 4.5);
        if (size.touch) ok(t + ' Unpin is a 44px tap target on a touchscreen', drawn.unH >= 44, String(drawn.unH));

        // A click on the words opens them in place, and a second click closes them; focus stays on them.
        const opened = await page.evaluate((pin) => {
          dmPinSet('leo', pin, 'Leo');
          const strip = document.getElementById('d-dmpin');
          const txOf = () => strip.querySelector('button[data-dmpin-open]');
          const lh = parseFloat(getComputedStyle(txOf()).lineHeight) || 20;
          const closedH = txOf().getBoundingClientRect().height;
          txOf().click();
          const o = txOf();
          const open = { cls: o.closest('.pj-pin').classList.contains('open'), aria: o.getAttribute('aria-expanded'), h: o.getBoundingClientRect().height,
            focus: document.activeElement === o, ws: getComputedStyle(o).whiteSpace, fits: strip.scrollWidth <= strip.clientWidth + 1 };
          o.click();
          const c = txOf();
          const closed = { cls: c.closest('.pj-pin').classList.contains('open'), aria: c.getAttribute('aria-expanded'), h: c.getBoundingClientRect().height, focus: document.activeElement === c };
          return { lh, closedH, open, closed };
        }, PIN);
        ok(t + ' a click opens the decision to the whole of what was kept', opened.open.cls && opened.open.aria === 'true' && opened.open.ws === 'pre-wrap' && opened.open.h >= opened.closedH + opened.lh && opened.open.fits, JSON.stringify(opened));
        ok(t + ' a second click closes it to one line', !opened.closed.cls && opened.closed.aria === 'false' && Math.abs(opened.closed.h - opened.closedH) < 1, JSON.stringify(opened.closed));
        ok(t + ' focus stays on the words through open and close', opened.open.focus && opened.closed.focus, JSON.stringify({ o: opened.open.focus, c: opened.closed.focus }));

        // Unpin, a refused Unpin, Undo and a refused Undo.
        const unpin = await page.evaluate(async (pin) => {
          const calls = [];
          const said = [];
          let answer = 200;
          window.fetch = async (url, opts) => {
            calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null });
            return { ok: answer < 300, status: answer, json: async () => (answer < 300 ? { ok: true } : { error: 'no' }), text: async () => '' };
          };
          window.msgToast = (text) => { said.push(text); };
          window.paintTalk = async () => {};
          dmPinSet('leo', pin, 'Leo');
          const unB = () => document.querySelector('#d-dmpin button[data-dmpin-unpin]');
          const undoB = () => document.querySelector('#d-dmpin button[data-dmpin-undo]');
          answer = 500;
          unB().click();
          await new Promise((r) => setTimeout(r, 50));
          const refused = { said: said[said.length - 1], disabled: unB() ? unB().disabled : null, focus: document.activeElement === unB() };
          answer = 200;
          unB().click();
          await new Promise((r) => setTimeout(r, 50));
          const unpinCall = calls[calls.length - 1];
          const undoLine = undoB() ? undoB().closest('.pj-pin').textContent : '';
          const focusUndo = !!undoB() && document.activeElement === undoB();
          // A poll comes back without the pin: the Undo line stays.
          dmPinSet('leo', null, 'Leo');
          const undoKept = !!undoB();
          if (!undoB()) return { refused, unpinCall, undoLine, focusUndo, undoKept, undoRefused: null, undone: null, focusBack: false };
          answer = 404;
          undoB().click();
          await new Promise((r) => setTimeout(r, 50));
          const undoRefused = { said: said[said.length - 1], still: !!undoB() };
          answer = 200;
          undoB().click();
          await new Promise((r) => setTimeout(r, 50));
          const undoCall = calls[calls.length - 1];
          const undone = { url: undoCall.url, body: undoCall.body, said: said[said.length - 1], gone: !undoB(), back: !!unB() };
          const focusBack = !!unB() && document.activeElement === unB();
          return { refused, unpinCall, undoLine, focusUndo, undoKept, undoRefused, undone, focusBack };
        }, PIN);
        ok(t + ' a refused unpin says so and Unpin works again', /could not unpin/.test(unpin.refused.said || '') && unpin.refused.disabled === false, JSON.stringify(unpin.refused));
        ok(t + ' Unpin posts thread/unpin', /\/api\/agent\/leo\/thread\/unpin$/.test(unpin.unpinCall.url), JSON.stringify(unpin.unpinCall));
        ok(t + ' after an unpin the strip says so, with Undo', /^Unpinned the current decision\.\s*Undo$/.test(unpin.undoLine), unpin.undoLine);
        ok(t + ' after an Unpin, focus is on Undo', unpin.focusUndo === true);
        ok(t + ' a read with no pin keeps the Undo line', unpin.undoKept === true);
        ok(t + ' a refused Undo says why', !!unpin.undoRefused && /no longer in this conversation/.test(unpin.undoRefused.said || '') && unpin.undoRefused.still, JSON.stringify(unpin.undoRefused));
        ok(t + ' Undo pins the same message again', !!unpin.undone && /\/api\/agent\/leo\/thread\/pin$/.test(unpin.undone.url) && unpin.undone.body && unpin.undone.body.at === AT
          && unpin.undone.body.from === 'leo' && unpin.undone.gone && unpin.undone.back && /again/.test(unpin.undone.said || ''), JSON.stringify(unpin.undone));
        ok(t + ' after an Undo, focus is back on Unpin', unpin.focusBack === true);

        if (theme === 'light' && size.name === 'desktop') {
          // The Undo is offered for eight seconds, then the line goes by itself. CONTROL: it is still there at five.
          const timed = await page.evaluate(async (pin) => {
            window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '' });
            window.msgToast = () => {};
            window.paintTalk = async () => {};
            const keep = setInterval(() => { CURRENT = { sessionName: 'leo', name: 'Leo' }; }, 20);   // over file:// nothing else holds it
            dmPinSet('leo', pin, 'Leo');
            document.querySelector('#d-dmpin button[data-dmpin-unpin]').click();
            await new Promise((r) => setTimeout(r, 50));
            const has = () => !!document.querySelector('#d-dmpin button[data-dmpin-undo]');
            await new Promise((r) => setTimeout(r, 5000));
            const at5 = has();
            await new Promise((r) => setTimeout(r, 3200));
            clearInterval(keep);
            return { at5, at82: has() };
          }, PIN);
          ok(t + ' Undo is offered for eight seconds, then goes', timed.at5 === true && timed.at82 === false, JSON.stringify(timed));
        }

        // The message menu: "Pin as the current decision" on a direct message, never on a room post.
        const menu = await page.evaluate(async () => {
          const calls = [];
          const said = [];
          let answer = 200;
          window.fetch = async (url, opts) => {
            calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null });
            const pin = { at: '2026-12-14T09:00:00.000Z', from: '', by: 'the person', setAt: '2026-12-14T11:00:00.000Z', excerpt: 'Which day?' };
            return { ok: answer < 300, status: answer, json: async () => (answer < 300 ? { ok: true, pin } : { error: 'no' }), text: async () => '' };
          };
          window.msgToast = (text) => { said.push(text); };
          window.paintTalk = async () => {};
          CURRENT = { sessionName: 'leo', name: 'Leo' };
          dmPinReset('leo');
          const dm = document.getElementById('d-dmthread');
          dm.innerHTML = '<div class="msg you" data-mid="a1"><div class="msg-b"><div class="msg-bd">Which day?</div></div><div class="rxns" data-at="2026-12-14T09:00:00.000Z"></div></div>'
            + '<div class="msg" data-mid="a2"><div class="msg-b"><div class="msg-bd">Friday.</div></div><div class="rxns" data-at="2026-12-14T09:01:00.000Z"></div></div>';
          const item = () => document.getElementById('msg-menu-dmpin');
          msgMenuOpen(dm.querySelector('.msg.you'), 20, 20);
          const shown = !!item() && !item().hidden && item().textContent;
          item().click();
          await new Promise((r) => setTimeout(r, 50));
          const own = { call: calls[calls.length - 1], said: said[said.length - 1], strip: document.getElementById('d-dmpin').hidden === false };
          msgMenuOpen(dm.querySelector('.msg:not(.you)'), 20, 20);
          answer = 404;
          item().click();
          await new Promise((r) => setTimeout(r, 50));
          const agents = { call: calls[calls.length - 1], said: said[said.length - 1] };
          // CONTROL: a room post's menu has no such item.
          const room = document.getElementById('pj-room');
          const post = document.createElement('div');
          post.className = 'msg'; post.setAttribute('data-mid', 'm42');
          post.innerHTML = '<div class="msg-b"><div class="msg-bd">a room post</div></div><div class="rxns" data-post="m42" data-at="2026-12-14T09:00:00.000Z"></div>';
          room.appendChild(post);
          msgMenuOpen(post, 20, 20);
          const roomHidden = !item() || item().hidden;
          msgMenuClose(false);
          post.remove();
          // Opening another agent clears the strip; a click on a strip painted for leo does nothing for mara.
          dmPinSet('leo', { at: 'x', from: '', by: '', excerpt: 'kept' }, 'Leo');
          CURRENT = { sessionName: 'mara', name: 'Mara' };
          const before = calls.length;
          const un = document.querySelector('#d-dmpin button[data-dmpin-unpin]');
          if (un) un.click();
          await new Promise((r) => setTimeout(r, 50));
          const otherIgnored = calls.length === before;
          dmPinSet('mara', null, 'Mara');
          const cleared = document.getElementById('d-dmpin').hidden === true && document.getElementById('d-dmpin').innerHTML === '';
          return { shown, own, agents, roomHidden, otherIgnored, cleared };
        });
        ok(t + ' a direct message\'s menu offers Pin as the current decision', menu.shown === 'Pin as the current decision', String(menu.shown));
        ok(t + ' the person\'s own message pins by its time with from ""', !!menu.own.call && /\/api\/agent\/leo\/thread\/pin$/.test(menu.own.call.url) && menu.own.call.body.at === '2026-12-14T09:00:00.000Z'
          && menu.own.call.body.from === '' && menu.own.said === 'Pinned as the current decision.' && menu.own.strip, JSON.stringify(menu.own));
        ok(t + ' the agent\'s message pins by its time alone; a 404 says it is gone', !!menu.agents.call && menu.agents.call.body.at === '2026-12-14T09:01:00.000Z'
          && !Object.prototype.hasOwnProperty.call(menu.agents.call.body, 'from') && /no longer in this conversation/.test(menu.agents.said || ''), JSON.stringify(menu.agents));
        ok(t + ' CONTROL: a room post\'s menu does not offer it', menu.roomHidden);
        ok(t + ' a strip painted for another conversation acts on nothing', menu.otherIgnored);
        ok(t + ' opening another agent with no pin clears the strip', menu.cleared);

        /* Splinter, 12-14: a decision longer than the 280 characters the thread read carries, whose message is not loaded
           on the page, opens to the whole of it (read from thread/pin), never to the first 280 passed off as all. When that
           read fails the strip says the words are shortened. CONTROL: a 279-character decision opens with no read. */
        const whole = await page.evaluate(async () => {
          CURRENT = { sessionName: 'leo', name: 'Leo' };
          document.getElementById('d-dmthread').innerHTML = '';   // the message is not loaded
          const WHOLE = 'D'.repeat(270) + ' and then the end of it, past 280 characters: FINAL-WORDS';
          const reads = [];
          let mode = 'ok';
          const pinOf = (excerpt) => ({ at: '2026-12-14T08:00:00.000Z', from: 'leo', by: 'leo', setAt: '2026-12-14T08:00:01.000Z', excerpt });
          const pin = pinOf(Array.from(WHOLE).slice(0, 280).join(''));
          window.fetch = async (url) => {
            reads.push(String(url));
            if (mode === 'fail') throw new Error('offline');
            return { ok: true, status: 200, json: async () => ({ pinned: pin, words: WHOLE }) };
          };
          const settle = () => new Promise((r) => setTimeout(r, 80));
          const strip = document.getElementById('d-dmpin');
          const open = async (p) => {
            dmPinReset('leo'); dmPinSet('leo', p, 'Leo');
            strip.querySelector('button[data-dmpin-open]').click();
            await settle();
            const tx = strip.querySelector('.pj-pin-tx');
            const short = strip.querySelector('.pj-pin-short');
            return { text: tx ? tx.textContent : '', short: short ? short.textContent : null };
          };
          const got = await open(pin);
          const readsOk = reads.slice();
          mode = 'fail'; reads.length = 0;
          const failed = await open(pin);
          mode = 'ok'; reads.length = 0;
          const shortPin = pinOf('C'.repeat(279));
          const control = await open(shortPin);
          const controlReads = reads.length;
          dmPinReset('leo');
          return { WHOLE, got, readsOk, failed, control, controlReads };
        });
        ok(t + ' a decision over 280 characters, not loaded, opens to the whole message', whole.got.text.endsWith('FINAL-WORDS')
          && whole.got.text.includes(whole.WHOLE) && whole.got.short === null, JSON.stringify(whole.got).slice(0, 200));
        ok(t + ' it reads the whole message from thread/pin', whole.readsOk.length === 1 && /\/api\/agent\/leo\/thread\/pin$/.test(whole.readsOk[0]), JSON.stringify(whole.readsOk));
        ok(t + ' when that read fails, the strip says the words are shortened', !whole.failed.text.includes('FINAL-WORDS')
          && /^Shortened to its first 280 characters/.test(whole.failed.short || ''), JSON.stringify(whole.failed).slice(0, 200));
        ok(t + ' CONTROL: a 279-character decision opens with no read and no shortened line', whole.controlReads === 0 && whole.control.short === null, JSON.stringify(whole.control).slice(0, 120));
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
  console.log('render-chat-pins-11115: PASS (' + pass + ' checks)');
})();
