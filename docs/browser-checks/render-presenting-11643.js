'use strict';
// Browser-check-surface: presenting

/**
 * kosmos#11643: Presenting hides emails, keys, codes and money on the board while a screen is shared. The shipped
 * page loaded from disk, no board, at a computer's width and a phone's, in Chromium and WebKit:
 *  - off, the page is as it was; the Settings switch turns it on, and the mark beside the account menu says so;
 *  - on, an email and a dollar figure leave the page text and the title and aria-label attributes; a code place is
 *    blurred; a field being typed in keeps its words; text written AFTER it went on is masked too, and so is a
 *    redraw that puts the real text back;
 *  - a reload keeps it on; pressing the mark turns it off and puts back exactly what was there;
 *  - the page throws nothing.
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
/* A probe box the check owns, so what it reads is what it wrote. */
function addProbe() {
  const box = document.createElement('div');
  box.setAttribute('data-pz', 'box');
  box.innerHTML = '<p data-pz="email" title="signed in as pat@example.com">Runs on Work (pat@example.com)</p>'
    + '<p data-pz="money" aria-label="about $12.40 at API prices">about $12.40 at API prices</p>'
    + '<b class="acct-keytail" data-pz="key">ending K7Q2</b>'
    + '<input data-pz="typing" value="dana@example.org">'
    + '<div data-pz="edit" contenteditable="true">write to lee@example.net</div>';
  document.body.appendChild(box);
}
const read = () => ({
  email: document.querySelector('[data-pz=\"email\"]').textContent,
  title: document.querySelector('[data-pz=\"email\"]').getAttribute('title'),
  money: document.querySelector('[data-pz=\"money\"]').textContent,
  aria: document.querySelector('[data-pz=\"money\"]').getAttribute('aria-label'),
  typing: document.querySelector('[data-pz=\"typing\"]').value,
  edit: document.querySelector('[data-pz=\"edit\"]').textContent,
  blur: getComputedStyle(document.querySelector('[data-pz=\"key\"]')).filter,
  mark: !document.getElementById('presenting-mark').hidden,
  on: document.body.classList.contains('presenting'),
});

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
    say(/blur/.test(on.blur), tag + ' a key place is blurred', on.blur);
    say(on.typing === 'dana@example.org' && on.edit === 'write to lee@example.net', tag + ' a field being typed in keeps its words', JSON.stringify(on));
    const sw = await page.evaluate(() => [document.getElementById('presenting-toggle').getAttribute('aria-checked'), document.getElementById('userpop-presenting-toggle').getAttribute('aria-checked')]);
    say(sw[0] === 'true' && sw[1] === 'true', tag + ' both switches read on', JSON.stringify(sw));

    // Written after it went on, and a redraw that puts the real text back: both masked before anyone reads them.
    const later = await page.evaluate(async () => {
      const p = document.createElement('p'); p.setAttribute('data-pz', 'late'); p.textContent = 'invoice to kim@example.com for $5'; document.querySelector('[data-pz="box"]').appendChild(p);
      document.querySelector('[data-pz=\"email\"]').firstChild.data = 'Runs on Home (sam@example.com)';
      await new Promise((r) => setTimeout(r, 0));
      return [document.querySelector('[data-pz=\"late\"]').textContent, document.querySelector('[data-pz=\"email\"]').textContent];
    });
    say(later[0] === 'invoice to k***@*** for $**' && later[1] === 'Runs on Home (s***@***)', tag + ' new text and a redraw are masked too', JSON.stringify(later));
    const body = await page.evaluate(() => document.body.innerText);
    say(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(body.replace('write to lee@example.net', '')) && !/\$\s?\d/.test(body),
      tag + ' no email or dollar figure left in the page text, outside the field being typed in');

    await page.reload();
    await page.evaluate(addProbe);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
    const again = await page.evaluate(read);
    say(again.on && again.mark && again.email === 'Runs on Work (p***@***)', tag + ' a reload keeps it on', JSON.stringify(again));

    await page.evaluate(() => document.getElementById('presenting-mark').click());
    const off = await page.evaluate(read);
    say(!off.on && !off.mark && off.email === 'Runs on Work (pat@example.com)' && off.title === 'signed in as pat@example.com'
      && off.money === 'about $12.40 at API prices' && off.aria === 'about $12.40 at API prices' && off.blur === 'none',
      tag + ' the mark turns it off and puts back exactly what was there', JSON.stringify(off));
    say(await page.evaluate(() => sessionStorage.getItem('kosmos-presenting')) === null, tag + ' off is remembered for the session');
    say(errs.length === 0, tag + ' the page threw nothing', errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `render-presenting-11643: ${fails.length} FAILED` : 'render-presenting-11643: all passed');
  process.exit(fails.length ? 1 : 0);
})();
