// Browser-check-surface: d-talk-label d-talk-box d-talk-caprow d-talk-search-wrap d-crumb-rootwrap d-mute mutebtn d-conv convbtn
'use strict';

/**
 * kosmos#9608 (Josh, 2026-12-01): on a narrow window the agent page's "Direct Message to <agent>" title stays on ONE
 * line, cut with an ellipsis, instead of wrapping to two beside the search. The whole title stays the element's text
 * (what a screen reader reads) and its title attribute (hover). Checked at the widths Josh looked at (790, 730) and
 * two more above the phone width (700, 660: at 40rem and below the page hides this title, so a narrower width
 * could not test it), in the classic and the new look, light and dark, with a long agent name. The title must be shown
 * at every one of these widths. CONTROL: a short name fits uncut. Red with the three declarations removed (recorded in
 * the plan). kosmos#11485: at 440 px, and at 500 px with read-aloud on, a short name keeps 8 px to spare beside the
 * mute bell (from slack, or from the crumb lead before its 3rem floor), the search
 * going down to the magnifier, which a click opens; red with the search's 5.5rem or a 3rem floor (titlebell-11485
 * plan). Run in Chromium and in WebKit, the Mac and iOS apps' engine (WKWebView), since the shrink order rests on
 * flex-shrink factors of 1e8 and 1e6 and each engine does that arithmetic itself (review 8).
 *
 * Harness as render-agentdm-3414.js: load over file://, answer the thread poll from a fixture, set CURRENT, call
 * paintTalk.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-titletrunc-9608.js
 */
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const FX = {
  messages: [{ from: 'X', at: new Date().toISOString(), text: 'hello' }],
  olderCount: 0, historyBecause: null, historyUnfilable: false,
  presence: 'on', presenceBecause: null, asking: false, question: null, questionBecause: null, options: null,
};
// Long enough to be cut at every width checked, in both looks (about 90 characters).
const LONG = 'Renet Tilley of the Northern Coordination Team for the Spring Launch and Everything After It';
// Classic look: the search's basis is 40% of the row, so without the shrink order a title wider than about 60% of the row
// is cut while the search keeps 40%. This title (about 450 px) is wider than that at 730 and 790 px and narrower than the
// row less the search's floor, so it fits only when the search gives way first. ('Ice Cream Kitty' alone, about
// 340 px, fit either way: measured, so it could not go red.)
const MEDIUM = 'Ice Cream Kitty, Releases';

(async () => {
  for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    let pinnedRuns = 0, classicRuns = 0;   // kosmos#11485: the 440 and 500 px block ran (it sits behind the title-shown guard)
  const browser = await engine.launch(engineName === 'chromium' ? { headless: process.env.HEADED === '0', ignoreDefaultArgs: ['--hide-scrollbars'] } : { headless: process.env.HEADED === '0' });
  try {
    for (const look of ['classic', 'new']) for (const theme of ['light', 'dark']) {
      for (const width of [1300, 790, 730, 700, 660]) {
        const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme: theme });
        const errs = [];
        page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
        await page.addInitScript(() => {
          window.__fx = null;
          const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
          window.setInterval = () => 0;
          window.fetch = async (url) => {
            const u = String(url);
            if (u.includes('/thread')) return enc(window.__fx);
            if (u.includes('/api/status')) return enc({ agents: [], version: '0.0.0' });
            return enc({});
          };
        });
        await page.goto(PAGE);
        const measure = (name) => page.evaluate(({ f, n, lk }) => {
          window.__fx = f;
          if (lk === 'new') document.documentElement.dataset.look = 'new'; else delete document.documentElement.dataset.look;
          CURRENT = { sessionName: 'longname', name: n };
          document.getElementById('panel-detail').hidden = false;
          const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
          document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
          paintTalk('longname', n);
          const el = document.getElementById('d-talk-label');
          const cs = getComputedStyle(el);
          const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
          const row = el.parentElement, wOf = (s) => { const x = row && row.querySelector(s); return x && x.getClientRects().length ? Math.round(x.getBoundingClientRect().width) : 0; };
          // kosmos#11485: whether the row would still fit the title whole with 8 px more of it (a font or locale a little
          // wider): the title is padded by 8 px for one reading.
          const pr0 = el.style.paddingRight; el.style.paddingRight = '8px'; const spare8 = el.scrollWidth <= el.clientWidth; el.style.paddingRight = pr0;
          const why = { spare8, sw: el.scrollWidth, cw: el.clientWidth, row: row ? Math.round(row.getBoundingClientRect().width) : 0, back: wOf('#d-crumb-back'), lead: wOf('.d-crumb-rootwrap'), search: wOf('#d-talk-search-wrap'), conv: wOf('#d-conv'), flex: cs.flex };
          return { why, conv: why.conv, back: why.back, lead: why.lead, search: why.search, shown: el.getClientRects().length > 0 && el.clientWidth > 1, h: el.getBoundingClientRect().height, lh,
            cut: el.scrollWidth > el.clientWidth, text: el.textContent, title: el.title, ws: cs.whiteSpace, to: cs.textOverflow };
        }, { f: FX, n: name, lk: look });
        const at = engineName + ' ' + look + ' look ' + theme + ' ' + width + 'px';
        const m = await measure(LONG);
        chk(m.shown, at + ': the title is shown (above the phone width it always is)');
        if (!m.shown) { await page.close(); continue; }
        chk(m.h < m.lh * 1.5, at + ': a long title is one line', 'height ' + m.h.toFixed(1) + ', line ' + m.lh.toFixed(1));
        chk(m.ws === 'nowrap' && m.to === 'ellipsis', at + ': cut with an ellipsis', m.ws + ' / ' + m.to);
        chk(m.text === 'Direct Message to ' + LONG && m.title === m.text, at + ': the whole title is the text and the hover title');
        chk(m.cut, at + ': the long title is actually cut (its text is wider than its box)', m.text.length + ' characters');
        const s = await measure('Ada');
        chk(!s.cut && s.h < s.lh * 1.5, at + ': CONTROL a short name fits, uncut', JSON.stringify(s.why));
        if (look === 'classic' && (width === 790 || width === 730)) {
          const md = await measure(MEDIUM);
          chk(md.why.sw > md.why.row * 0.6 && !md.cut && md.h < md.lh * 1.5, at + ': a medium name, wider than 60% of the row, fits whole (the search gives way first)', JSON.stringify(md.why));
        }
        // kosmos#11485: the shrink rule is shared by both looks, so in the classic look a long name also takes the search down
        // to the magnifier, and a real click on it must open the field there too.
        if (look === 'classic' && width === 730) {
          classicRuns++;
          await measure(LONG);
          const c0 = await page.evaluate(() => Math.round(document.getElementById('d-talk-search-wrap').getBoundingClientRect().width));
          const cm = await page.evaluate(() => { const i = document.querySelector('#d-talk-search-wrap .tsearch-i').getBoundingClientRect(); return { x: i.left + i.width / 2, y: i.top + i.height / 2 }; });
          await page.mouse.click(cm.x, cm.y);
          const c1 = await page.evaluate(() => ({ w: Math.round(document.getElementById('d-talk-search-wrap').getBoundingClientRect().width), focused: document.activeElement && document.activeElement.id === 'd-talk-search' }));
          await page.evaluate(() => document.activeElement && document.activeElement.blur());
          chk(c0 <= 40 && c1.focused && c1.w >= 128, at + ': with a long name the search is the magnifier, and a click on it opens the field', JSON.stringify({ c0, c1 }));
        }
        // A wide window beside the My Agents column leaves the new look's row about 440 px (Back, the crumb lead, the title,
        // the search): pin the row there and a short title must still fit whole, the long one still be cut.
        if (look === 'new' && width === 790) {
          pinnedRuns++;
          await page.evaluate(() => { const r = document.querySelector('#d-talk-box .d-talk-caprow'); r.style.width = '440px'; r.style.flex = 'none'; });
          const ns = await measure('Ada');
          chk(!ns.cut && ns.h < ns.lh * 1.5, at + ' (row pinned to 440 px): CONTROL a short name fits, uncut', JSON.stringify(ns.why));
          // kosmos#11485 (Baron 12-21): the mute bell joined this row; the short name keeps 8 px to spare, so a font or locale
          // a little wider still fits it, and the search is what gave way (the magnifier alone, 34 px).
          chk(ns.why.spare8, at + ' (row pinned to 440 px): the short name keeps 8 px to spare (from slack, or from the crumb lead before its 3rem floor)', JSON.stringify(ns.why));
          // A real click at the magnifier (hit-tested, so nothing may sit over it) opens the field; a second click there, with
          // the field open and empty, keeps it open. op0.w <= 40 is also what shows the search is at its floor, so the 8 px
          // check above is not the search's spare room (it can still come from the crumb lead, which is near its floor here).
          const mag = () => page.evaluate(() => { const i = document.querySelector('#d-talk-search-wrap .tsearch-i').getBoundingClientRect(); return { x: i.left + i.width / 2, y: i.top + i.height / 2 }; });
          const ow = () => page.evaluate(() => ({ w: Math.round(document.getElementById('d-talk-search-wrap').getBoundingClientRect().width), focused: !!(document.activeElement && document.activeElement.id === 'd-talk-search'), ph: getComputedStyle(document.getElementById('d-talk-search'), '::placeholder').color }));
          // The touch floor (44 px) has room to spare, so the magnifier must be centred in it: read with the pill held there.
          const mag44 = await page.evaluate(() => { const wr = document.getElementById('d-talk-search-wrap'); const m0 = wr.style.minWidth, f0 = wr.style.flexBasis; wr.style.minWidth = '44px'; wr.style.flexBasis = '44px'; const w = wr.getBoundingClientRect(), i = wr.querySelector('.tsearch-i').getBoundingClientRect(); const out = { w: Math.round(w.width), off: Math.round(Math.abs((i.left + i.right) / 2 - (w.left + w.right) / 2)) }; wr.style.minWidth = m0; wr.style.flexBasis = f0; return out; });
          const op0 = await ow();
          let p = await mag(); await page.mouse.click(p.x, p.y);
          const op1 = await ow();
          p = await mag(); await page.mouse.click(p.x, p.y);
          const op2 = await ow();
          await page.evaluate(() => document.activeElement.blur());
          const op3 = await ow();
          // A search in force keeps its pill open after the field loses focus, so the filter stays readable.
          p = await mag(); await page.mouse.click(p.x, p.y); await page.keyboard.type('zz');
          await page.evaluate(() => document.activeElement.blur());
          const op4 = await ow();
          const op4title = await page.evaluate(() => document.getElementById('d-talk-label').clientWidth);
          await page.evaluate(() => { const i = document.getElementById('d-talk-search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
          const op5 = await ow();
          // The keyboard reaches the field too: Tab from the control before it focuses the zero-width input and opens the pill.
          await page.evaluate(() => { const all = [...document.querySelectorAll('button, input, a[href], [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.disabled && e.getClientRects().length); const i = all.indexOf(document.getElementById('d-talk-search')); (all[i - 1] || document.body).focus(); });
          await page.keyboard.press('Tab');
          const kb = await ow();
          await page.evaluate(() => document.activeElement && document.activeElement.blur());
          chk(kb.focused && kb.w >= 128, at + ' (row pinned to 440 px): Tab reaches the field and opens the pill', JSON.stringify(kb));
          // With the field open and empty, a real click on the mute bell reaches it: the pill must not close under the press
          // and slide the bell away. Focus stays in the search (the row guard keeps it there).
          p = await mag(); await page.mouse.click(p.x, p.y);
          const bellAt = await page.evaluate(() => { const m = document.getElementById('d-mute'); window.__bellClicks = 0; m.addEventListener('click', () => { window.__bellClicks++; }, { once: true }); const r = m.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: r.width > 0 }; });
          await page.mouse.click(bellAt.x, bellAt.y);
          const bellHit = await page.evaluate(() => window.__bellClicks);
          const bellFocus = await page.evaluate(() => document.activeElement && document.activeElement.id);
          await page.evaluate(() => document.activeElement && document.activeElement.blur());
          chk(bellAt.shown && bellHit === 1 && bellFocus === 'd-talk-search', at + ' (row pinned to 440 px): with the search open, a click on the mute bell reaches it and focus stays in the search', JSON.stringify({ bellAt, bellHit, bellFocus }));
          chk(op0.w <= 40 && !op0.focused && op1.focused && op1.w >= 128 && op2.focused && op2.w >= 128 && op3.w <= 40, at + ' (row pinned to 440 px): the search is the magnifier alone, a click on it opens the field wide enough to type in, and a second click keeps it open', JSON.stringify({ op0, op1, op2, op3 }));
          chk(!op4.focused && op4.w >= 128 && op4title > 1 && op5.w <= 40, at + ' (row pinned to 440 px): a typed search keeps the pill open after the field loses focus (the name still shown), and clearing it closes the pill', JSON.stringify({ op4, op4title, op5 }));
          const clear = (c) => /^rgba\(.*,\s*0\)$|transparent/.test(c);
          chk(mag44.w === 44 && mag44.off <= 2, at + ' (row pinned to 440 px): at the touch floor (44 px) the magnifier sits centred in its pill', JSON.stringify(mag44));
          chk(clear(op0.ph) && !clear(op1.ph), at + ' (row pinned to 440 px): the magnifier alone shows no cut-off placeholder, and the open field shows it', JSON.stringify({ narrow: op0.ph, open: op1.ph }));
          const nl = await measure(LONG);
          chk(nl.cut && nl.h < nl.lh * 1.5, at + ' (row pinned to 440 px): the long title is cut on one line', JSON.stringify(nl.why));
          // With read-aloud on, its button joins the row beside the mute bell. At 440 px the title is cut only after the search
          // (to the magnifier) and the lead have given all they can. At 500 px there is room, and a short title fits whole
          // with 8 px to spare.
          await page.evaluate(() => document.documentElement.classList.add('has-speak', 'conv-on'));
          const cs1 = await measure('Ada');
          chk(cs1.conv > 0, at + ' (440 px, read-aloud on): the read-aloud button is in the row', JSON.stringify(cs1.why));
          chk(!cs1.cut || (cs1.search <= 40 && cs1.lead <= 49), at + ' (440 px, read-aloud on): the title is cut only once the search (the magnifier, 34 px) and the lead (3rem) are at their floors', JSON.stringify(cs1.why));
          await page.evaluate(() => { document.querySelector('#d-talk-box .d-talk-caprow').style.width = '500px'; });
          const cs2 = await measure('Ada');
          chk(!cs2.cut, at + ' (500 px, read-aloud on): CONTROL a short name fits, uncut', JSON.stringify(cs2.why));
          chk(cs2.why.spare8 && cs2.search <= 40, at + ' (500 px, read-aloud on): the short name keeps 8 px to spare with the search at its floor (from slack, or from the crumb lead before its 3rem floor)', JSON.stringify(cs2.why));
          await page.evaluate(() => { document.documentElement.classList.remove('has-speak', 'conv-on'); document.querySelector('#d-talk-box .d-talk-caprow').style.width = '440px'; });
          // Opened from All agents beside My Agents: Back and the lead are hidden, the title has their room.
          await page.evaluate(() => { document.body.classList.add('has-myagents'); document.getElementById('panel-detail').setAttribute('data-to-all', ''); });
          const ma = await measure('Ada');
          chk(ma.back === 0 && ma.lead === 0, at + ' (440 px, My Agents, from All agents): Back and the lead are hidden', JSON.stringify(ma.why));
          chk(!ma.cut, at + ' (440 px, My Agents): CONTROL a short name fits, uncut', JSON.stringify(ma.why));
          const ml = await measure(LONG);
          chk(ml.cut && ml.h < ml.lh * 1.5, at + ' (440 px, My Agents): the long title is cut on one line', JSON.stringify(ml.why));
        }
        chk(errs.length === 0, at + ': no page errors', errs.join(' | '));
        await page.close();
      }
    }
    chk(classicRuns === 2, engineName + ': the classic look\'s magnifier was checked in both themes', 'ran ' + classicRuns);
    chk(pinnedRuns === 2, engineName + ': the 440 and 500 px rows were checked in both themes (a skipped block is red, not silent)', 'ran ' + pinnedRuns);
  } finally {
    await browser.close();
  }
  }
  if (fail.length) { console.log('\nFAILED: ' + fail.length + '\n - ' + fail.join('\n - ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
