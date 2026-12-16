// Browser-check-surface: data-forget acct-box acct-signout
'use strict';

/**
 * kosmos#11291: "Also sign Claude out" under the main Claude account, with real presses in a real page.
 *
 * Why a browser: the choice belongs to a confirm that ends when its button loses focus, so whether a person can tick it
 * at all depends on focus, which no source test can see. Driven by mouse and by keyboard. The board is stubbed.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-claude-signout-11291.js
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-claude-signout-11291: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const SAID = 'stub: removed, and signed out';
const FAILED = 'stub: still signed in, so not removed';
const row = (isDefault) => ({
  provider: 'anthropic', providerName: 'Anthropic / Claude', email: isDefault ? 'main@example.com' : 'other@example.com',
  label: isDefault ? 'main@example.com' : 'other@example.com', dir: isDefault ? '/home/.claude' : '/home/.claude-other',
  organization: null, isDefault, keyTail: null, memoryShared: true, offerable: true,
  bulkTargetable: true,
  connection: { state: 'connected', badge: 'working', plan: null, checkedLive: true, because: 'because working', observedAt: Date.now() - 12000, observedAgeMs: 12000 },
});

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-claude-signout-11291: could not start a browser: ' + String(err && err.message).split('\n')[0]);
    process.exit(1);
  }
  const fails = [];
  const ok = (cond, why) => { if (!cond) fails.push(why); };

  async function open(width) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto('file://' + PAGE);
    await page.evaluate(async ({ rows, said, failed }) => {
      window.__sent = []; window.__fail = false; window.__agent = null; window.__gone = false;
      let list = rows;
      const real = window.fetch;
      window.fetch = (u, opts) => {
        const url = String(u);
        if (url.indexOf('/api/accounts/claude') !== -1 && opts && opts.method === 'DELETE') {
          const body = JSON.parse(opts.body); window.__sent.push(body);
          if (window.__agent) return Promise.resolve({ ok: false, json: async () => ({ error: 'stub: ada is on it', usedBy: [window.__agent] }) });
          if (window.__gone) { list = list.filter((r) => r.dir !== body.dir); return Promise.resolve({ ok: false, json: async () => ({ error: failed, signOut: 'still', unlisted: true, usedBy: [] }) }); }
          if (window.__fail) return Promise.resolve({ ok: false, json: async () => ({ error: failed, usedBy: [] }) });
          list = list.filter((r) => r.dir !== body.dir);
          return Promise.resolve({ ok: true, json: async () => ({ forgotten: true, because: said }) });
        }
        if (url.indexOf('/api/accounts') !== -1) return Promise.resolve({ ok: true, json: async () => ({ accounts: list }) });
        return real(u, opts);
      };
      /* The accounts box is shown on its own, moved to the body, so presses land on it as a person's would. */
      const box = document.getElementById('set-accounts'), msg = document.getElementById('set-accounts-msg');
      const stage = document.createElement('div');
      stage.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#fff;padding:16px;';
      stage.append(box, msg); document.body.append(stage);
      await paintAccounts();
    }, { rows: [row(true), row(false)], said: SAID, failed: FAILED });
    return page;
  }
  const main = (p) => p.locator('[data-forget="/home/.claude"]');
  const other = (p) => p.locator('[data-forget="/home/.claude-other"]');
  const choice = (p) => p.locator('[data-signout-for="/home/.claude"]');
  const tick = (p) => choice(p).locator('input');
  const text = async (l) => (await l.textContent()).trim();

  try {
    for (const width of [1100, 390]) {
      const at = ' (at ' + width + ' wide)';
      const p = await open(width);
      ok(await choice(p).isHidden(), 'the choice shows before Remove is pressed' + at);
      ok(await p.locator('[data-signout-for]').count() === 1, 'the choice is on a row that is not the main account' + at);
      await main(p).click();
      ok(await choice(p).isVisible() && !(await tick(p).isChecked()), 'pressing Remove does not show the choice, off' + at);
      ok(/your own terminal/.test(await text(choice(p))), 'the choice does not say what else it signs out' + at);
      const fits = await choice(p).evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth && e.scrollWidth <= e.clientWidth + 1; });
      ok(fits, 'the choice runs off the screen' + at);

      ok(/The next control can also sign Claude out$/.test(await main(p).getAttribute('aria-label')), 'the spoken name does not say there is a choice' + at);

      // The words are the target too, and ticking must not end the confirm.
      await choice(p).locator('label span').click();
      ok(await tick(p).isChecked(), 'a press on the words does not tick the choice' + at);
      ok(await text(main(p)) === 'Remove and sign Claude out?', 'the button does not say what it will do now: ' + await text(main(p)) + at);
      ok((await main(p).getAttribute('aria-label')).indexOf('Remove and sign Claude out?') === 0, 'the spoken name does not start with the visible words' + at);
      ok(!/can also sign/.test(await main(p).getAttribute('aria-label')), 'the spoken name still offers what is already chosen' + at);

      // Leaving forgets it, so a later plain Remove never signs anyone out.
      await other(p).focus();
      ok(await choice(p).isHidden() && await text(main(p)) === 'Remove', 'moving away does not end the confirm' + at);
      ok(!/sign Claude out/.test(await main(p).getAttribute('aria-label')), 'the spoken name still offers the choice at rest' + at);
      await main(p).click();
      ok(!(await tick(p).isChecked()), 'the choice was still ticked the next time' + at);

      // A failure is said, keeps the row, and forgets the choice.
      await tick(p).click();
      await p.evaluate(() => { window.__fail = true; });
      await main(p).click();
      await p.waitForFunction((t) => document.getElementById('set-accounts-msg').textContent.trim() === t, FAILED, { timeout: 5000 }).catch(() => ok(false, 'the failure was not said' + at));
      ok(await main(p).count() === 1 && await text(main(p)) === 'Remove' && await choice(p).isHidden(), 'a failed sign-out did not put the row back at rest' + at);

      // A plain Remove sends no signOut.
      await p.evaluate(() => { window.__fail = false; window.__sent = []; });
      await main(p).click(); await main(p).click();
      await p.waitForFunction(() => window.__sent.length === 1, null, { timeout: 5000 }).catch(() => ok(false, 'the plain Remove was not sent' + at));
      ok(JSON.stringify(await p.evaluate(() => window.__sent[0])) === JSON.stringify({ dir: '/home/.claude' }), 'a plain Remove carried more than the account' + at);
      await p.close();
    }

    // By keyboard alone: Enter, Tab to the choice, Space, back, Enter.
    const k = await open(1100);
    await main(k).focus(); await k.keyboard.press('Enter'); await k.keyboard.press('Tab');
    ok(await tick(k).evaluate((e) => e === document.activeElement), 'Tab from the armed button does not reach the choice');
    await k.keyboard.press('Space');
    ok(await text(main(k)) === 'Remove and sign Claude out?', 'ticking by keyboard ended the confirm');
    await k.keyboard.press('Shift+Tab'); await k.keyboard.press('Enter');
    await k.waitForFunction((t) => document.getElementById('set-accounts-msg').textContent.trim() === t, SAID, { timeout: 5000 }).catch(() => ok(false, 'the answer was not said'));
    const sent = await k.evaluate(() => window.__sent);
    ok(sent.length === 1 && sent[0].signOut === true && sent[0].dir === '/home/.claude', 'the ticked Remove did not ask for the sign-out: ' + JSON.stringify(sent));
    ok(await main(k).count() === 0, 'the removed row is still listed');

    // With an agent on the account, the offer to move it still says whether Claude is signed out too.
    const m = await open(1100);
    await m.evaluate(() => { window.__agent = 'ada'; });
    await main(m).click(); await tick(m).click(); await main(m).click();
    await m.waitForFunction(() => /^Move /.test(document.querySelector('[data-forget="/home/.claude"]').textContent), null, { timeout: 5000 }).catch(() => ok(false, 'no offer to move the agent'));
    ok(/^Move ada to .+, remove and sign Claude out\?$/.test(await text(main(m))), 'the move offer hides the sign-out: ' + await text(main(m)));
    ok((await main(m).getAttribute('aria-label')).indexOf(await text(main(m))) === 0, 'the move offer\'s spoken name does not start with its words');
    await tick(m).click();
    ok(/^Move ada to .+ and remove\?$/.test(await text(main(m))), 'unticking does not change the move offer: ' + await text(main(m)));

    // Safari gives a pressed button no focus, so the page must: without it, pressing elsewhere would leave it armed.
    const s = await open(1100);
    await main(s).evaluate((b) => { b.click(); });
    ok(await main(s).evaluate((b) => b === document.activeElement), 'the armed button does not hold the focus');

    // Not confirmed, and the account left the list: the row goes, and the sentence stays.
    const g = await open(1100);
    await g.evaluate(() => { window.__gone = true; });
    await main(g).click(); await tick(g).click(); await main(g).click();
    await g.waitForFunction((t) => document.getElementById('set-accounts-msg').textContent.trim() === t, FAILED, { timeout: 5000 }).catch(() => ok(false, 'the unconfirmed sign-out was not said'));
    ok(await main(g).count() === 0 && await other(g).count() === 1, 'an account that left the list is still shown');
    ok(await g.evaluate(() => document.activeElement && document.activeElement.id) === 'set-accounts', 'the focus is lost when the row goes');

    // A press on the account below lands, though the choice above it goes away with the same press.
    const b = await open(1100);
    await main(b).click();
    ok(await choice(b).isVisible(), 'the choice is not showing before the press below');
    const before = await text(other(b));
    const at2 = await other(b).boundingBox();
    await b.mouse.move(at2.x + at2.width / 2, at2.y + at2.height / 2); await b.mouse.down(); await b.waitForTimeout(80); await b.mouse.up();
    await b.waitForTimeout(80);
    ok(await text(other(b)) !== before, 'a press on the account below was lost');
    ok(await choice(b).isHidden() && await text(main(b)) === 'Remove', 'a press on the account below leaves the first confirm up');

    // The Mac app's press, imitated: an unprevented press on a button gives it no focus and takes the focus from what had it.
    const webkitPress = (pg) => pg.evaluate(() => document.addEventListener('mousedown', (e) => {
      if (e.defaultPrevented || !e.target.closest('button')) return;
      e.preventDefault();
      document.getElementById('set-accounts').focus();
    }));
    for (const ticked of [false, true]) {
      const w = await open(1100);
      await webkitPress(w);
      await main(w).click();
      if (ticked) await tick(w).click();
      await main(w).click();
      await w.waitForFunction(() => window.__sent.length > 0, null, { timeout: 3000 }).catch(() => {});
      const sent = await w.evaluate(() => window.__sent);
      ok(sent.length === 1 && !!sent[0].signOut === ticked, 'with the Mac app\'s press, Remove did not go through (ticked ' + ticked + '): ' + JSON.stringify(sent));
    }
    const w2 = await open(1100);
    await webkitPress(w2);
    await main(w2).click(); await tick(w2).click();
    await w2.evaluate(() => document.getElementById('set-accounts').focus());
    ok(await choice(w2).isHidden() && await text(main(w2)) === 'Remove', 'with the Mac app\'s press, moving away does not end the confirm');

    // Tabbing on past the choice ends the confirm.
    const t = await open(1100);
    await main(t).focus(); await t.keyboard.press('Enter'); await t.keyboard.press('Tab'); await t.keyboard.press('Space'); await t.keyboard.press('Tab');
    ok(await choice(t).isHidden() && await text(main(t)) === 'Remove', 'tabbing past the choice leaves the confirm armed');
  } catch (err) {
    fails.push('the check stopped: ' + String(err && err.message).split('\n')[0]);
  }
  await browser.close();

  if (fails.length) {
    console.error('FAIL  render-claude-signout-11291');
    for (const f of fails) console.error('  FAIL  ' + f);
    process.exit(1);
  }
  console.log('ok    render-claude-signout-11291: the sign-out choice works by mouse and keyboard, and is off unless chosen');
})();
