'use strict';
// Browser-check-functions: stateReason card

/**
 * kosmos#8979 (and #8988 on a Mac): a Claude agent whose process stopped and was started again by its supervisor says so on its
 * card's pill (its hover and a screen reader's hidden text, never a line on the tile, #6716): "Restarted at <time>:
 * <why>." (engine/status.js restartedOf sets the card's restarted { at, why }; a good turn clears it).
 *
 * Drives the real card() builder with the golden card shape, in Chromium and WebKit, at desktop and phone width.
 * NEGATIVE ARM: the same idle card with no restarted says nothing about a restart.
 * kosmos#10195: the earlier-today arm is now minus 7 minutes, clamped to today's midnight; yesterday and eight days are
 * offsets from midnight, the two six-day-rule arms offsets from now (it was red from 00:00 to 00:07 when the today arm
 * fell on yesterday). Arms: earlier today (the time
 * alone), yesterday and 5 days ago (weekday and time), 6 days and 1 hour ago and 8 days ago (weekday, month, day and time).
 * Every engine and width also runs with the page clock pinned to 00:03.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-restarted-8979.js
 */

const nodePath = require('node:path');

let pw;
try { pw = require('playwright'); }
catch {
  console.log('render-restarted-8979: playwright is not on NODE_PATH - SKIPPED, not passed.');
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
    /* kosmos#10195: once at the real time, and once with the page's clock pinned to 00:03, inside the seven minutes after
       midnight where the old check went red, so that window is tested on every run, whatever the hour. */
    for (const [w, h, pin] of [[1100, 900, null], [390, 844, null], [1100, 900, new Date(2026, 5, 10, 0, 3)], [390, 844, new Date(2026, 5, 10, 0, 3)]]) {
      const tag = '[' + engine + ' ' + w + (pin ? ' at 00:03' : '') + ']';
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errs = [];
      page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
      if (pin) await page.clock.setFixedTime(pin);
      await page.goto('file://' + PAGE);
      const r = await page.evaluate((base) => {
        if (typeof card !== 'function') return { error: 'card is not a function (renamed? re-anchor this check)' };
        const mk = (id, restarted) => Object.assign({}, base, {
          sessionName: 's-' + id, name: 'Agent ' + id, isNamedOurs: true, paneless: false, runner: 'claude',
          state: 'idle', stateConfidence: 'scraped', stateReported: false, stateReportedBy: null, stateEvidence: null,
          restarted,
        });
        const host = document.createElement('div');
        host.style.width = '320px';
        document.body.prepend(host);
        const now = new Date();
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        /* Earlier today: seven minutes ago, or midnight itself when that would fall on yesterday (#10195). */
        const at = new Date(Math.max(now.getTime() - 7 * 60e3, midnight.getTime()));
        const yesterday = new Date(midnight.getTime() - 60 * 60e3);   /* 23:00 the day before */
        const far = new Date(midnight.getTime() - 8 * 86400e3 + 9 * 3600e3);   /* about 09:00, eight days back */
        /* Either side of the page's six-day rule, measured from now: 5 days ago keeps the weekday alone, 6 days and 1 hour
           ago gets the date. */
        const near = new Date(now.getTime() - 5 * 86400e3);
        const past = new Date(now.getTime() - (6 * 86400e3 + 3600e3));
        const WHY = 'Claude stopped unexpectedly (exit code 3221225477 = 0xC0000005).';
        host.innerHTML = card(mk('left', { at: at.toISOString(), why: WHY })) + card(mk('clear', null))
          + card(mk('yday', { at: yesterday.toISOString(), why: WHY })) + card(mk('far', { at: far.toISOString(), why: WHY }))
          + card(mk('near', { at: near.toISOString(), why: WHY })) + card(mk('past', { at: past.toISOString(), why: WHY }));
        const cards = [...host.querySelectorAll('.acard')];
        if (cards.length !== 6) return { error: 'expected 6 cards, got ' + cards.length };
        const tm = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const titleOf = (c) => { const p = c.querySelector('.astate'); return p ? (p.getAttribute('title') || '') : ''; };
        /* #6716 (Josh, 2026-10-20): no sentence on a tile. The words are the pill's hover and its visually hidden text. */
        const shown = (c) => [...c.querySelectorAll('*')].filter((e) => e.children.length === 0 && /Restarted at /.test(e.textContent))
          .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2; });
        const pill = cards[0].querySelector('.astate');
        return { clock: tm(at), texts: cards.map((c) => c.textContent.replace(/\s+/g, ' ').trim()),
          visibleOnTile: shown(cards[0]).length, title: pill ? (pill.getAttribute('title') || '') : '',
          ydayWant: 'Restarted at ' + yesterday.toLocaleDateString([], { weekday: 'short' }) + ' ' + tm(yesterday) + ': ' + WHY,
          farWant: 'Restarted at ' + far.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' + tm(far) + ': ' + WHY,
          ydayTitle: titleOf(cards[2]), farTitle: titleOf(cards[3]),
          nearWant: 'Restarted at ' + near.toLocaleDateString([], { weekday: 'short' }) + ' ' + tm(near) + ': ' + WHY,
          pastWant: 'Restarted at ' + past.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' + tm(past) + ': ' + WHY,
          nearTitle: titleOf(cards[4]), pastTitle: titleOf(cards[5]) };
      }, BASE);
      if (r.error) { chk(false, tag + ' ' + r.error); await page.close(); continue; }
      const [left, clear] = r.texts;
      chk(r.ydayTitle.includes(r.ydayWant), tag + ' #10195: a restart yesterday says its weekday', r.ydayTitle);
      chk(r.farTitle.includes(r.farWant), tag + ' #10195: a restart eight days ago says its date', r.farTitle);
      chk(r.nearTitle.includes(r.nearWant), tag + ' #10195: 5 days ago, inside the six-day rule, says its weekday alone', r.nearTitle);
      chk(r.pastTitle.includes(r.pastWant), tag + ' #10195: 6 days and 1 hour ago, past the six-day rule, says its date', r.pastTitle);
      const want = 'Restarted at ' + r.clock + ': Claude stopped unexpectedly (exit code 3221225477 = 0xC0000005).';
      chk(r.title.includes(want), tag + ' the pill hover says when and why', r.title);
      chk(left.includes(want), tag + ' a screen reader hears it (the pill\'s hidden text)', left);
      chk(r.visibleOnTile === 0, tag + ' #6716: no sentence is drawn on the tile', String(r.visibleOnTile));
      chk(!/Restarted at /.test(clear), tag + ' NEGATIVE: an idle card with no restart says nothing about one', clear);
      chk(errs.length === 0, tag + ' no page errors', errs.join(' | '));
      await page.close();
    }
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
