'use strict';
// Browser-check-functions: importsLeftOutLine pillSay taskLine stateReason card

/**
 * kosmos#8142: a Claude agent whose instruction file imports a file from outside its folder, which Claude Code leaves out
 * without a word when nobody is asked, says so on its card's pill (its hover and a screen reader's hidden text, never a
 * line on the tile, #6716). engine/status.js importsLeftOutOf sets the card's importsLeftOut { files: [{ as, from }], more }.
 *
 * Drives the real card() builder with the golden card shape, in Chromium and WebKit, at desktop and phone width.
 * NEGATIVE ARM: the same idle card with no importsLeftOut says nothing about its instructions.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-importsleftout-8142.js
 */

const nodePath = require('node:path');

let pw;
try { pw = require('playwright'); }
catch {
  console.log('render-importsleftout-8142: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const BASE = require('./fixtures/agent-card.json');

(async () => {
  const fail = [];
  const chk = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fail.push(label); };
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { chk(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    for (const [w, h] of [[1100, 900], [390, 844]]) {
      const tag = '[' + engine + ' ' + w + ']';
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errs = [];
      page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
      await page.goto('file://' + PAGE);
      const r = await page.evaluate((base) => {
        if (typeof card !== 'function') return { error: 'card is not a function (renamed? re-anchor this check)' };
        const mk = (id, importsLeftOut) => Object.assign({}, base, {
          sessionName: 's-' + id, name: 'Agent ' + id, isNamedOurs: true, paneless: false, runner: 'claude',
          state: 'idle', stateConfidence: 'scraped', stateReported: false, stateReportedBy: null, stateEvidence: null,
          importsLeftOut,
        });
        const host = document.createElement('div');
        host.style.width = '320px';
        document.body.prepend(host);
        host.innerHTML = card(mk('left', { files: [{ as: '~/shared/brief.md', from: 'CLAUDE.md' }], more: 0 })) + card(mk('clear', null));
        const cards = [...host.querySelectorAll('.acard')];
        if (cards.length !== 2) return { error: 'expected 2 cards, got ' + cards.length };
        /* #6716 (Josh, 2026-10-20): no sentence on a tile. The words are the pill's hover and its visually hidden text. */
        const shown = (c) => [...c.querySelectorAll('*')].filter((e) => e.children.length === 0 && /outside its folder/.test(e.textContent))
          .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2; });
        const pill = cards[0].querySelector('.astate');
        return { texts: cards.map((c) => c.textContent.replace(/\s+/g, ' ').trim()),
          visibleOnTile: shown(cards[0]).length, title: pill ? (pill.getAttribute('title') || '') : '' };
      }, BASE);
      if (r.error) { chk(false, tag + ' ' + r.error); await page.close(); continue; }
      const [left, clear] = r.texts;
      const want = 'Its instructions use ~/shared/brief.md from outside its folder (in CLAUDE.md), and that file is not loaded with them. To include it, copy it into its folder and change the import to point at the copy.';
      chk(r.title.includes(want), tag + ' the pill hover names the file left out and what to do', r.title);
      chk(left.includes(want), tag + ' a screen reader hears it (the pill\'s hidden text)', left);
      chk(r.visibleOnTile === 0, tag + ' #6716: no sentence is drawn on the tile', String(r.visibleOnTile));
      chk(!/outside its folder/.test(clear), tag + ' NEGATIVE: an idle card with nothing left out says nothing about its instructions', clear);
      chk(errs.length === 0, tag + ' no page errors', errs.join(' | '));
      await page.close();
    }
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
