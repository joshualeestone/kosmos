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
 *  - reading the real text never writes to the page (another observer reading it does not loop); cloneNode, outerHTML
 *    and getAttribute give the real text (so a label the board saves while it is on and writes back later is the real one); a masked node taken off the page and put back is masked again, and real once off;
 *  - a code place is drawn as dots as well as blurred; a placeholder is masked; 3000 masked rows and 5000 reads stay
 *    quick, and so do 200 innerHTML reads of the whole 3000-row list (loose bounds, not a benchmark);
 *  - on the phone remote (html.kremote), whose header hides the account menu, the mark is hidden too;
 *  - kosmos#11654: there a sign says Presenting is on instead of the mark: shown while on, plain text that reads
 *    "Presenting is on" (" is on" visually hidden; no role, no aria-label), never focusable and not a button or link,
 *    gone again once it is off; a phone held sideways shows it too (Chromium only); a Kosmos+ remote at a computer's width, a narrow
 *    remote with no touch and a local board keep the mark and never show the sign (the controls), so exactly one shows;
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
    + '<div data-pz="guarded"><button type="button" data-pz="gbtn">Move to pat@example.com</button></div>'
    + '<input data-pz="ph" placeholder="like jo@example.com">'
    + '<input data-pz="mail" type="email" value="ops@example.com">'
    + '<input data-pz="otp" type="text" autocomplete="one-time-code" value="482913">'
    // #fr-conn-code is built only when the Claude sign-in panel opens, so the check adds one with the page's own id.
    + '<input id="fr-conn-code" type="text" autocomplete="off" value="ab12-cd34-ef56">'
    // The first-run scan preview is built when a CLAUDE.md is found, so the check adds one with the page's own class.
    + '<textarea class="fr-scanpreview" data-pz="scan" readonly>API_KEY=sk-probe-not-real</textarea>'
    + '<div data-pz="media"><img alt="photo of pat@example.com" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><span>pat@example.com</span>'
    + '<video preload="auto" src="https://media.pz.invalid/clip.mp4"></video></div>';
  document.body.appendChild(box);
}
function read() {
  const q = (k) => document.querySelector('[data-pz="' + k + '"]');
  return {
    email: q('email').firstChild.data,
    // What the screen holds, read from the attribute node: getAttribute gives the real value while it is on.
    title: q('email').attributes.title.value,
    money: q('money').firstChild.data,
    aria: q('money').attributes['aria-label'].value,
    typing: q('typing').value,
    edit: q('edit').firstChild.data,
    blur: getComputedStyle(q('key')).filter,
    hook: getComputedStyle(document.getElementById('pjs-hook-url')).filter,
    join: (document.getElementById('pj-join-code') ? getComputedStyle(document.getElementById('pj-join-code')).filter : 'absent'),
    conn: (document.getElementById('fr-conn-code') ? getComputedStyle(document.getElementById('fr-conn-code')).filter : 'absent'),
    whole: (document.getElementById('fedinv-whole') ? getComputedStyle(document.getElementById('fedinv-whole')).filter : 'absent'),
    scan: getComputedStyle(q('scan')).filter,
    restore: getComputedStyle(document.getElementById('plus-restore-code')).filter,
    gem: ['acct-gemini-sub-paste', 'fr-gemini-sub-paste'].map((id) => (document.getElementById(id) ? getComputedStyle(document.getElementById(id)).filter : 'absent')).join(' '),
    dots: getComputedStyle(q('key')).webkitTextSecurity,
    mail: getComputedStyle(q('mail')).filter,
    otp: getComputedStyle(q('otp')).filter,
    ph: q('ph').attributes.placeholder.value,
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
    let mediaGets = 0;   // every request for the probe's video: a copy made where things load would ask again
    await page.route('https://media.pz.invalid/**', (r) => { mediaGets += 1; r.fulfill({ status: 404, body: '' }); });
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
    say(/blur/.test(on.blur) && /blur/.test(on.hook) && on.dots === 'disc', tag + ' a key place and a secret link are drawn as dots and blurred', on.blur + ' ' + on.hook + ' ' + on.dots);
    say(on.ph === 'like j***@***', tag + ' a placeholder is masked', on.ph);
    say(/blur/.test(on.mail), tag + ' an email field is blurred', on.mail);
    say(/blur/.test(on.otp), tag + ' a one-time-code field is blurred (kosmos#11649: the step-up and account code fields)', on.otp);
    say(/blur/.test(on.join), tag + ' the project join code field is blurred (kosmos#11649), as the invite code it receives is', on.join);
    say(/blur/.test(on.conn), tag + ' the Claude sign-in code field is blurred (kosmos#11649)', on.conn);
    say(/^blur\S* blur/.test(on.gem), tag + ' both Gemini sign-in code paste fields are blurred (kosmos#11652)', on.gem);
    say(/blur/.test(on.whole), tag + ' the whole invitation (shown only when copying is refused) has the blur rule, as its code does (kosmos#11652)', on.whole);
    say(/blur/.test(on.scan), tag + ' the first-run scan preview, which the board fills from a found CLAUDE.md, is blurred (kosmos#11652)', on.scan);
    say(/blur/.test(on.restore), tag + ' this computer\'s restore code, which the board fills, is blurred (kosmos#11652)', on.restore);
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

    // The live video asks once and fails on the 404; the baseline is taken after that settles.
    await page.evaluate(() => new Promise((res) => {
      const v = document.querySelector('[data-pz="media"] video');
      if (v.error || v.networkState === 3) return res();
      v.addEventListener('error', () => res(), { once: true }); setTimeout(res, 3000);
    }));
    await page.waitForTimeout(300);
    const getsBefore = mediaGets;
    // Only the reads: a cloneNode result belongs to the page and loads its video, as a native clone's does.
    const mediaReal = await page.evaluate(async () => {
      const media = document.querySelector('[data-pz="media"]');
      let real = true;
      for (let i = 0; i < 20; i++) if (media.innerHTML.indexOf('photo of pat@example.com') < 0) real = false;
      await new Promise((r) => setTimeout(r, 300));
      return real;
    });
    const getsAfterReads = mediaGets;
    const more = await page.evaluate(async () => {
      const box = document.querySelector('[data-pz="box"]');
      const t0 = document.querySelector('[data-pz="email"]');
      // Another observer on the page that reads the text of what it watches.
      const watched = document.createElement('div'); watched.innerHTML = '<span>owner kim@example.com</span>'; box.appendChild(watched);
      await new Promise((r) => setTimeout(r, 0));
      let calls = 0;
      const mo = new MutationObserver(() => { calls += 1; void watched.textContent; void watched.innerHTML; });
      mo.observe(watched, { subtree: true, characterData: true, childList: true, attributes: true });
      void watched.textContent; void watched.innerHTML;
      await new Promise((r) => setTimeout(r, 50));
      mo.disconnect();
      const copy = t0.cloneNode(true);
      // A container with media, read as a redraw guard would: the copy is made where nothing loads.
      const media = document.querySelector('[data-pz="media"]');
      const mediaCopy = media.cloneNode(true);
      const adopted = mediaCopy.ownerDocument === document;
      const altReal = media.querySelector('img').alt === 'photo of pat@example.com';
      // A label saved while it is on, to be written back later (the board's armLabel and dlAria do this).
      const savedTitle = t0.getAttribute('title');
      const props = [t0.title, document.querySelector('[data-pz="ph"]').placeholder, document.querySelector('[data-pz="money"]').ariaLabel];
      const outer = t0.outerHTML;
      // Taken off the page and put back.
      const kept = box.querySelector('[data-pz="money"]');
      kept.remove();
      await new Promise((r) => setTimeout(r, 0));
      const away = kept.firstChild.data;
      box.appendChild(kept);
      await new Promise((r) => setTimeout(r, 0));
      const back = kept.firstChild.data;
      // The usual board: about 200 masked strings, so a read scans the maps (the under-256 path), polled like a redraw guard.
      const few = document.createElement('div');
      few.innerHTML = Array.from({ length: 200 }, (_, i) => '<p>seat ' + i + ' $' + i + ' for s' + i + '@example.com</p>').join('');
      box.appendChild(few);
      await new Promise((r) => setTimeout(r, 0));
      const s3 = performance.now();
      let fewReal = true;
      for (let i = 0; i < 2000; i++) { void few.children[i % 200].textContent; if (few.innerHTML.indexOf('s7@example.com') < 0) fewReal = false; }
      const msFew = performance.now() - s3;
      few.remove();
      await new Promise((r) => setTimeout(r, 0));
      // Many masked rows, many reads.
      const many = document.createElement('div');
      many.innerHTML = Array.from({ length: 3000 }, (_, i) => '<p>row ' + i + ' paid $' + i + '.50 by u' + i + '@example.com</p>').join('');
      box.appendChild(many);
      await new Promise((r) => setTimeout(r, 0));
      const rows = many.children;
      const start = performance.now();
      for (let i = 0; i < 5000; i++) void rows[i % 3000].textContent;
      const ms = performance.now() - start;
      const start2 = performance.now();
      let len = 0;
      for (let i = 0; i < 200; i++) len = many.innerHTML.length;
      const msHtml = performance.now() - start2;
      const realHtml = /u7@example\.com/.test(many.innerHTML) && len > 0;
      const sample = rows[7].firstChild.data;
      many.remove();
      await new Promise((r) => setTimeout(r, 0));
      return { calls, copy: copy.firstChild.data, outer, away, back, ms: Math.round(ms), sample, msHtml: Math.round(msHtml), realHtml, savedTitle, props, msFew: Math.round(msFew), fewReal, adopted, altReal };
    });
    say(more.calls === 0, tag + ' reading the real text writes nothing to the page (another observer sees no change)', String(more.calls));
    say(more.copy === 'Runs on Home (sam@example.com)' && /sam@example\.com/.test(more.outer), tag + ' cloneNode and outerHTML give the real text', JSON.stringify([more.copy, more.outer]));
    say(more.away === 'about $12.40 at API prices today' && more.back === 'about $** at API prices today', tag + ' a masked node taken off the page is real again, and masked when put back', JSON.stringify([more.away, more.back]));
    say(more.sample === 'row 7 paid $** by u***@***' && more.ms < 500, tag + ' 3000 masked rows, 5000 reads stay quick', more.ms + 'ms ' + more.sample);
    console.log('      ' + tag + ' timings: 2000 row reads + 2000 list innerHTML at 200 masked ' + more.msFew + 'ms; 5000 textContent ' + more.ms + 'ms, 200 innerHTML of 3000 rows ' + more.msHtml + 'ms');
    say(more.fewReal && more.msFew < 3000, tag + ' at the usual 200 masked strings, 2000 polls of a row and the list stay quick and real', more.msFew + 'ms');
    say(more.realHtml && more.msHtml < 3000, tag + ' 200 innerHTML reads of the 3000-row list give the real text and stay quick', more.msHtml + 'ms');
    say(mediaReal && getsAfterReads === getsBefore, tag + ' 20 innerHTML reads of a container with a video are real and load nothing', (getsAfterReads - getsBefore) + ' new requests');
    say(more.adopted && more.altReal, tag + ' a copy belongs to the page, and img.alt is real', JSON.stringify([more.adopted, more.altReal]));
    say(more.savedTitle === 'signed in as pat@example.com', tag + ' getAttribute gives the real label', more.savedTitle);
    say(more.props[0] === 'signed in as pat@example.com' && more.props[1] === 'like jo@example.com'
      && (more.props[2] === undefined || more.props[2] === 'about $12.40 at API prices'),
      tag + ' the title, placeholder and ariaLabel properties give the real value', JSON.stringify(more.props));
    const body = await page.evaluate(() => document.body.innerText);
    say(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(body.replace('write to lee@example.net', '')) && !/\$\s?\d/.test(body),
      tag + ' no email or dollar figure left in the page text (innerText), outside the field being typed in');

    // A reload during a demo: the code and key places are blurred from the first frame. #boot-cover (the first
    // element, a full-screen spinner) holds the early script, so the init script notes whether the body is already
    // marked when the parser reaches the body's NEXT element, the first that can show anything, long before the
    // page's script at its end runs.
    await page.addInitScript(() => {
      new MutationObserver((recs, mo) => {
        for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1 && n.previousElementSibling && n.previousElementSibling.id === 'boot-cover') {
          window.__pzFirst = !!document.body && document.body.classList.contains('presenting');
          window.__pzAt = n.tagName + '#' + n.id + ' ran=' + !!document.getElementById('presenting-boot'); mo.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    const firstFrame = await page.evaluate(() => window.__pzFirst);
    const firstAt = await page.evaluate(() => window.__pzAt);
    say(firstFrame === true, tag + ' after a reload the body is marked presenting by the time the first element after the boot cover is parsed', String(firstFrame) + ' at ' + firstAt);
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
    const closed = await page.evaluate(() => document.getElementById('userpop-menu').hidden);
    say(closed, tag + ' the menu switch closes the menu, as every menu item does (#3360)', String(closed));
    const off = await page.evaluate(read);
    say(!off.on && !off.mark && off.email === 'Runs on Work (pat@example.com)' && off.title === 'signed in as pat@example.com'
      && off.money === 'about $12.40 at API prices today' && off.aria === 'about $12.40 at API prices' && off.blur === 'none' && off.hook === 'none'
      && off.ph === 'like jo@example.com' && off.mail === 'none' && off.otp === 'none' && off.join === 'none' && off.conn === 'none' && off.gem === 'none none' && off.whole === 'none' && off.scan === 'none' && off.restore === 'none',
      tag + ' the menu switch turns it off and puts back exactly what was there, text built while on included', JSON.stringify(off));
    say(await page.evaluate(() => sessionStorage.getItem('kosmos-presenting')) === null, tag + ' off is remembered for the session');
    say(errs.length === 0, tag + ' the page threw nothing', errs.join(' | '));
    await browser.close();
  }
  // The phone remote (html.kremote on a touch phone): its header hides the account menu, so the mark goes too.
  {
    const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.addInitScript(standIn);
    await page.goto('file://' + PAGE);
    const remote = await page.evaluate(async () => {
      document.documentElement.classList.add('kremote');
      document.getElementById('presenting-toggle').click();
      await new Promise((r) => setTimeout(r, 0));
      const m = document.getElementById('presenting-mark');
      const menu = document.querySelector('.apphead header .userpop');
      return { on: document.body.classList.contains('presenting'), markShown: !m.hidden && getComputedStyle(m).display !== 'none',
        menuFound: !!menu, menuHidden: !!menu && getComputedStyle(menu).display === 'none' };
    });
    say(remote.on && remote.menuFound && remote.menuHidden && !remote.markShown, '[chromium phone remote] the account menu is hidden there, and so is the mark', JSON.stringify(remote));
    await browser.close();
  }
  // kosmos#11654: the phone remote's sign, in both engines. The control is the same page at a computer's width.
  for (const engine of ['chromium', 'webkit']) {
    const browser = await pw[engine].launch({ headless: process.env.HEADED === '0' });
    // touch: a phone (touch, and a mobile viewport where the engine has one); the media block needs touch AND narrow, or
    // touch AND sideways within its bounds.
    const read = async (kremote, width, height, touch) => {
      const page = await browser.newPage(touch ? { viewport: { width, height }, hasTouch: true, isMobile: engine === 'chromium' } : { viewport: { width, height } });
      await page.addInitScript(standIn);
      await page.goto('file://' + PAGE);
      const r = await page.evaluate(async (kr) => {
        if (kr) document.documentElement.classList.add('kremote');
        const s = document.getElementById('presenting-sign');
        const m = document.getElementById('presenting-mark');
        const vis = (el) => { const b = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && !el.hidden && b.width > 0 && b.height > 0; };
        const shown = () => vis(s);
        const before = shown();
        document.getElementById('presenting-toggle').click();
        await new Promise((res) => setTimeout(res, 0));
        const on = document.body.classList.contains('presenting');
        const whileOn = shown();
        const markOn = vis(m);
        // The sign's look is copied from the mark's rule; computed styles exist for a hidden element too, so compare them.
        const LOOK = ['backgroundColor', 'color', 'fontSize', 'fontWeight', 'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopLeftRadius'];
        const sc = getComputedStyle(s), mc = getComputedStyle(m);
        const lookDiff = LOOK.filter((k) => sc[k] !== mc[k]).map((k) => `${k} ${sc[k]} vs ${mc[k]}`);
        s.focus();
        const focusable = document.activeElement === s || s.tabIndex >= 0;
        const kind = s.tagName + '/' + (s.getAttribute('role') || '') + '/' + (s.getAttribute('aria-label') || '');
        const name = s.textContent;
        const tail = s.querySelector('.vh');
        const tailHidden = !!tail && tail.textContent === ' is on' && tail.getBoundingClientRect().width <= 1;
        document.getElementById('presenting-toggle').click();
        await new Promise((res) => setTimeout(res, 0));
        return { before, on, whileOn, markOn, lookDiff, focusable, kind, name, tailHidden, afterOff: shown(), off: !document.body.classList.contains('presenting') };
      }, kremote);
      await page.close();
      return r;
    };
    const phone = await read(true, 390, 844, true);
    say(phone.lookDiff.length === 0, `[${engine} phone remote] kosmos#11654 the sign has the mark's red, ink, type, padding and shape`, JSON.stringify(phone.lookDiff));
    say(!phone.before && phone.on && phone.whileOn && !phone.markOn, `[${engine} phone remote] kosmos#11654 the sign shows while Presenting is on, not before, and the mark does not`, JSON.stringify(phone));
    say(phone.name === 'Presenting is on' && phone.tailHidden && phone.kind === 'SPAN//' && !phone.focusable, `[${engine} phone remote] kosmos#11654 the sign reads "Presenting is on" as plain text (" is on" visually hidden) and cannot be focused or pressed`, JSON.stringify(phone));
    say(phone.off && !phone.afterOff, `[${engine} phone remote] kosmos#11654 the sign goes once Presenting is off`, JSON.stringify(phone));
    if (engine === 'chromium') {
      // Sideways phone: the media block's landscape half (touch, held sideways, within 56rem by 30rem).
      const side = await read(true, 844, 390, true);
      say(side.on && side.whileOn && !side.markOn, `[chromium phone remote sideways 844x390] kosmos#11654 the sign shows and the mark does not`, JSON.stringify(side));
    }
    // A narrow Kosmos+ remote window with no touch is not a phone: it keeps the mark.
    const narrowMouse = await read(true, 390, 844, false);
    say(narrowMouse.on && !narrowMouse.whileOn && narrowMouse.markOn, `[${engine} Kosmos+ remote 390 no touch] kosmos#11654 control: a narrow window with no touch keeps the mark and shows no sign`, JSON.stringify(narrowMouse));
    const remoteDesk = await read(true, 1280, 800, false);
    say(remoteDesk.on && !remoteDesk.whileOn && remoteDesk.markOn, `[${engine} Kosmos+ remote 1280] kosmos#11654 control: a remote at a computer's width keeps the mark and shows no sign`, JSON.stringify(remoteDesk));
    const desk = await read(false, 1280, 800, false);
    say(desk.on && !desk.whileOn && desk.markOn, `[${engine} 1280] kosmos#11654 control: a local board keeps the mark and shows no sign`, JSON.stringify(desk));
    await browser.close();
  }
  console.log(fails.length ? `render-presenting-11643: ${fails.length} FAILED` : 'render-presenting-11643: all passed');
  process.exit(fails.length ? 1 : 0);
})();
