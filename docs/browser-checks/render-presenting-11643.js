'use strict';
// Browser-check-surface: presenting

/**
 * kosmos#11643: Presenting hides emails, keys, codes and money on the board while a screen is shared. The shipped
 * page loaded from disk, no board, at a computer's width and a phone's, in Chromium and WebKit:
 *  - off, the page is as it was; the Settings switch turns it on, and the mark beside the account menu says so;
 *  - on, an email and a dollar figure leave what the screen shows (text nodes, innerText, the title and aria-label
 *    attributes); a key place and a secret link are blurred; a field being typed in keeps its words; text written
 *    AFTER it went on is masked too, and so is a redraw that puts the real text back;
 *  - a "redraw only if it changed" writer reads the real text back (innerHTML), so it does not redraw and its focus
 *    stays; a writer that builds on the text it reads (textContent) builds on the real text;
 *  - a reload keeps it on; pressing the mark opens the account menu with the switch focused and does NOT turn it off
 *    (one stray click must not unmask a shared screen); the menu's switch turns it off and puts back exactly what was
 *    there, the text built while it was on included;
 *  - the page throws nothing.
 * What the screen shows is read from text nodes' .data and innerText: textContent and innerHTML give the real text
 * while Presenting is on, on purpose.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-presenting-11643.js
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-presenting-11643: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

function standIn() {
  window.setInterval = () => 0;
  window.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
}
/* A probe box the check owns, so what it reads is what it wrote. Found by data-pz, not by id: the page has no such ids. */
function addProbe() {
  const box = document.createElement('div');
  box.setAttribute('data-pz', 'box');
  box.innerHTML = '<p data-pz="email" title="signed in as pat@example.com">Runs on Work (pat@example.com)</p>'
    + '<p data-pz="money" aria-label="about $12.40 at API prices">about $12.40 at API prices</p>'
    + '<b class="acct-keytail" data-pz="key">ending K7Q2</b>'
    + '<input data-pz="typing" value="dana@example.org">'
    + '<div data-pz="edit" contenteditable="true">write to lee@example.net</div>'
    + '<input class="tk-inp" type="text" readonly id="pjs-hook-url" value="https://hook.example.com/s3cr3t">'
    + '<div data-pz="guarded"><button type="button" data-pz="gbtn">Move to pat@example.com</button></div>';
  document.body.appendChild(box);
}
function read() {
  const q = (k) => document.querySelector('[data-pz="' + k + '"]');
  return {
    email: q('email').firstChild.data,
    title: q('email').getAttribute('title'),
    money: q('money').firstChild.data,
    aria: q('money').getAttribute('aria-label'),
    typing: q('typing').value,
    edit: q('edit').firstChild.data,
    blur: getComputedStyle(q('key')).filter,
    hook: getComputedStyle(document.getElementById('pjs-hook-url')).filter,
    mark: !document.getElementById('presenting-mark').hidden,
    on: document.body.classList.contains('presenting'),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  for (const engine of ['chromium', 'webkit']) for (const width of [1280, 390]) {
    const tag = `[${engine} ${width}]`;
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, tag + ' could not start a browser', String(err && err.message).split('\n')[0]); continue; }
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
    await page.addInitScript(standIn);
    await page.goto('file://' + PAGE);
    await page.evaluate(addProbe);
    const before = await page.evaluate(read);
    say(!before.on && !before.mark && before.email.includes('pat@example.com') && before.money.includes('$12.40') && before.blur === 'none',
      tag + ' off: the page is as it was, no mark', JSON.stringify(before));

    await page.evaluate(() => document.getElementById('presenting-toggle').click());
    const on = await page.evaluate(read);
    say(on.on && on.mark, tag + ' the Settings switch turns it on and the mark shows');
    say(on.email === 'Runs on Work (p***@***)' && on.title === 'signed in as p***@***', tag + ' an email leaves the text and the title', JSON.stringify(on));
    say(on.money === 'about $** at API prices' && on.aria === 'about $** at API prices', tag + ' a dollar figure leaves the text and the aria-label', JSON.stringify(on));
    say(/blur/.test(on.blur) && /blur/.test(on.hook), tag + ' a key place and a secret link are blurred', on.blur + ' ' + on.hook);
    say(on.typing === 'dana@example.org' && on.edit === 'write to lee@example.net', tag + ' a field being typed in keeps its words', JSON.stringify(on));
    const sw = await page.evaluate(() => [document.getElementById('presenting-toggle').getAttribute('aria-checked'), document.getElementById('userpop-presenting-toggle').getAttribute('aria-checked')]);
    say(sw[0] === 'true' && sw[1] === 'true', tag + ' both switches read on', JSON.stringify(sw));

    // Written after it went on, and a redraw that puts the real text back: both masked before anyone sees them.
    const later = await page.evaluate(async () => {
      const box = document.querySelector('[data-pz="box"]');
      const p = document.createElement('p'); p.setAttribute('data-pz', 'late'); p.appendChild(document.createTextNode('invoice to kim@example.com for $5')); box.appendChild(p);
      document.querySelector('[data-pz="email"]').firstChild.data = 'Runs on Home (sam@example.com)';
      await new Promise((r) => setTimeout(r, 0));
      return [document.querySelector('[data-pz="late"]').firstChild.data, document.querySelector('[data-pz="email"]').firstChild.data];
    });
    say(later[0] === 'invoice to k***@*** for $**' && later[1] === 'Runs on Home (s***@***)', tag + ' new text and a redraw are masked too', JSON.stringify(later));

    // A board writer that redraws only when its HTML changed, called as a poll would, with focus inside it.
    const guard = await page.evaluate(async () => {
      const box = document.querySelector('[data-pz="guarded"]');
      const html = '<button type="button" data-pz="gbtn">Move to pat@example.com</button>';
      document.querySelector('[data-pz="gbtn"]').focus();
      let redraws = 0;
      for (let i = 0; i < 3; i++) { if (box.innerHTML !== html) { box.innerHTML = html; redraws += 1; } await new Promise((r) => setTimeout(r, 0)); }
      const shown = document.querySelector('[data-pz="gbtn"]');
      const kept = document.activeElement === shown;
      // A writer that builds on what it reads.
      const m = document.querySelector('[data-pz="money"]');
      m.textContent = m.textContent + ' today';
      await new Promise((r) => setTimeout(r, 0));
      return { redraws, kept, shown: shown.firstChild.data, built: m.firstChild.data };
    });
    say(guard.redraws === 0 && guard.kept && guard.shown === 'Move to p***@***', tag + ' a redraw-if-changed writer sees the real text: no redraw, focus kept', JSON.stringify(guard));
    say(guard.built === 'about $** at API prices today', tag + ' a writer building on what it reads builds on the real text, shown masked', guard.built);

    const body = await page.evaluate(() => document.body.innerText);
    say(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(body.replace('write to lee@example.net', '')) && !/\$\s?\d/.test(body),
      tag + ' no email or dollar figure left in the page text (innerText), outside the field being typed in');

    await page.reload();
    await page.evaluate(addProbe);
    await page.evaluate(tick);
    const again = await page.evaluate(read);
    say(again.on && again.mark && again.email === 'Runs on Work (p***@***)', tag + ' a reload keeps it on', JSON.stringify(again));
    await page.evaluate(() => { const m = document.querySelector('[data-pz="money"]'); m.textContent = m.textContent + ' today'; });
    await page.evaluate(tick);

    await page.evaluate(() => document.getElementById('presenting-mark').click());
    const opened = await page.evaluate(() => ({ menu: !document.getElementById('userpop-menu').hidden,
      focus: document.activeElement && document.activeElement.id, on: document.body.classList.contains('presenting') }));
    say(opened.menu && opened.focus === 'userpop-presenting-toggle' && opened.on,
      tag + ' the mark opens the menu with the switch focused, and Presenting stays on', JSON.stringify(opened));

    await page.evaluate(() => document.getElementById('userpop-presenting-toggle').click());
    const off = await page.evaluate(read);
    say(!off.on && !off.mark && off.email === 'Runs on Work (pat@example.com)' && off.title === 'signed in as pat@example.com'
      && off.money === 'about $12.40 at API prices today' && off.aria === 'about $12.40 at API prices' && off.blur === 'none' && off.hook === 'none',
      tag + ' the menu switch turns it off and puts back exactly what was there, text built while on included', JSON.stringify(off));
    say(await page.evaluate(() => sessionStorage.getItem('kosmos-presenting')) === null, tag + ' off is remembered for the session');
    say(errs.length === 0, tag + ' the page threw nothing', errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `render-presenting-11643: ${fails.length} FAILED` : 'render-presenting-11643: all passed');
  process.exit(fails.length ? 1 : 0);
})();
