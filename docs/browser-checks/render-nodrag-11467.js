'use strict';
/* kosmos#11467 (Josh 12-18): "Can we make these images and icons where people can't grab a hold of them? Because when
 * you do, you see the white stroke around it and it feels like a web page instead of something that's inside of an
 * application." No picture, icon, tile, logo or avatar can be picked up and carried around the window.
 *
 * Drives the real page (file://, no board). For each kind of picture it checks both halves of the rule: the computed
 * -webkit-user-drag is none (WebKit and Chromium honour it, and the Mac app is WebKit), and a dragstart that starts on
 * it is refused by the page's own guard (noDragSource), which covers browsers without the property. HTML5 drag events
 * are dispatched with a shared DataTransfer, as render-cluster-reorder-2929.js does, for each kind of picture; then a
 * real mouse drag (page.mouse, which does fire the HTML5 drag events in both engines) checks the two cases end to end:
 * a lone picture starts no drag, and a draggable row grabbed by its picture still does.
 *
 * Controls, so no arm is vacuous:
 *   - a [draggable="true"] project row still starts its drag, from the row and from the avatar inside it;
 *   - a drag of selected text (it starts on a text node) is left alone, and message text can still be selected;
 *   - a file dropped on the room and on the composer is still attached (#2868);
 *   - taking the rule out of the page makes this check fail (run by hand when it was written).
 * Chromium and WebKit, light and dark.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-nodrag-11467.js
 *      (HEADED=0 on a machine with no console session)
 */
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { isFilePageNoise } = require('./lib-file-console.js');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
let ran = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

(async () => {
  for (const [ename, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch({ headless: ename === 'webkit' || process.env.HEADED === '0' });
    for (const theme of ['light', 'dark']) {
      const t = `[${ename} ${theme}]`;
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme });
      page.on('pageerror', (e) => problems.push(`${t} pageerror: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error' && !isFilePageNoise(m.text()) && !/Not allowed to load local resource: file:/.test(m.text())) problems.push(`${t} console: ${m.text()}`); });   // WebKit refuses the page's own icon files over file://
      await page.addInitScript(() => {
        window.setInterval = () => 0;   // stop the file:// poll
        window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });   // no board behind a file page
      });
      await page.goto(PAGE);
      const r = await page.evaluate(() => {
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
        const host = document.createElement('div');
        host.id = 'nodrag-11467';
        host.innerHTML =
          '<span class="mk-app" data-nd="teamicon"><img src="' + PIC + '" alt=""></span>'                      // a marketplace team icon
          + '<div class="mk-tile" data-nd="card"><img src="' + PIC + '" alt=""><b>Month-End Close</b></div>'     // a picture card
          + '<span class="lav" data-nd="avatar"><img src="' + PIC + '" alt=""></span>'                          // an agent's picture
          + '<span class="mk-icon" data-nd="icon"><svg viewBox="0 0 8 8"><rect width="8" height="8"/></svg></span>'   // a drawn icon
          + '<a href="#" data-nd="logo"><img src="' + PIC + '" alt="Kosmos"></a>'                                // a logo link
          + '<a href="#" data-nd="link">a link</a>'
          + '<button class="pj-row" data-nd="row" draggable="true"><span class="lav"><img src="' + PIC + '" alt=""></span><b>Q4 close</b></button>'
          + '<p class="msg-text" data-nd="text">Rent, insurance and payroll accruals are drafted.</p>';
        document.body.appendChild(host);
        const drag = (node) => {
          const dt = new DataTransfer();
          const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt });
          node.dispatchEvent(ev);
          return ev.defaultPrevented;
        };
        const userDrag = (el) => getComputedStyle(el).getPropertyValue('-webkit-user-drag') || '';
        const q = (s) => host.querySelector(s);
        const out = {};
        out.refused = {
          teamicon: drag(q('[data-nd="teamicon"] img')), card: drag(q('[data-nd="card"] img')), avatar: drag(q('[data-nd="avatar"] img')),
          icon: drag(q('[data-nd="icon"] svg')), iconPart: drag(q('[data-nd="icon"] rect')), logo: drag(q('[data-nd="logo"] img')), link: drag(q('[data-nd="link"]')),
        };
        out.style = { img: userDrag(q('[data-nd="teamicon"] img')), svg: userDrag(q('[data-nd="icon"] svg')), a: userDrag(q('[data-nd="link"]')) };
        out.styleRow = userDrag(q('[data-nd="row"]'));
        out.row = drag(q('[data-nd="row"]'));
        out.rowAvatar = drag(q('[data-nd="row"] img'));
        out.text = drag(q('[data-nd="text"]').firstChild);
        const sel = getSelection(); const range = document.createRange();
        range.selectNodeContents(q('[data-nd="text"]')); sel.removeAllRanges(); sel.addRange(range);
        out.selected = sel.toString();
        out.textSelect = getComputedStyle(q('[data-nd="text"]')).getPropertyValue('user-select') || getComputedStyle(q('[data-nd="text"]')).getPropertyValue('-webkit-user-select');
        sel.removeAllRanges();
        // #2868: a file dropped on the room, and on the composer's text box, is still attached.
        const got = [];
        window.attachUploadAll = (files, where) => { got.push(where.key + ':' + files.map((f) => f.name).join(',')); };
        const drop = (el) => {
          const dt = new DataTransfer();
          dt.items.add(new File(['x'], 'trial-balance.xlsx', { type: 'application/octet-stream' }));
          for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        };
        drop(document.getElementById('pj-room'));
        drop(document.getElementById('pj-post'));
        out.dropped = got;
        host.remove();
        return out;
      });
      const refused = Object.entries(r.refused).filter(([, v]) => !v).map(([k]) => k);
      ok(`${t} a drag that starts on a team icon, a picture card, an avatar, an icon, a logo or a link is refused`, refused.length === 0, 'not refused: ' + refused.join(','));
      ok(`${t} and they carry the no-drag style (img, svg, link)`, r.style.img === 'none' && r.style.svg === 'none' && r.style.a === 'none', JSON.stringify(r.style));
      ok(`${t} control: a row meant to be dragged still starts its drag, from the row and from the picture in it`, r.row === false && r.rowAvatar === false, JSON.stringify([r.row, r.rowAvatar]));
      ok(`${t} control: the row itself has no no-drag style`, r.styleRow !== 'none', r.styleRow);
      ok(`${t} control: a drag of selected text is left alone`, r.text === false, String(r.text));
      ok(`${t} message text can still be selected`, r.selected === 'Rent, insurance and payroll accruals are drafted.' && r.textSelect !== 'none', JSON.stringify([r.selected, r.textSelect]));
      ok(`${t} a file dropped on the room and on the composer is still attached (#2868)`, r.dropped.length === 2 && r.dropped.every((x) => x.startsWith('room:') && x.endsWith('trial-balance.xlsx')), JSON.stringify(r.dropped));
      // A real mouse drag, end to end: every dragstart that is not refused is recorded with where it started.
      await page.evaluate(() => {
        const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
        const box = document.createElement('div');
        box.id = 'nodrag-mouse-11467';
        box.style.cssText = 'position:fixed;left:40px;top:40px;z-index:99999;display:flex;gap:40px;background:#fff;padding:20px';
        box.innerHTML = '<img data-nd="lone" src="' + PIC + '" width="40" height="40" alt="">'
          + '<div data-nd="mrow" draggable="true" style="display:flex;gap:8px;padding:8px;border:1px solid #888"><img src="' + PIC + '" width="40" height="40" alt=""><b>Q4 close</b></div>';
        document.body.appendChild(box);
        window.__nd = [];
        window.addEventListener('dragstart', (e) => { if (!e.defaultPrevented) window.__nd.push((e.target.closest && e.target.closest('[data-nd]') || e.target).getAttribute('data-nd') || e.target.nodeName); });
      });
      const mouseDrag = async (sel) => {
        const b = await page.locator(sel).boundingBox();
        await page.evaluate(() => { window.__nd = []; });
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 40, { steps: 8 });
        await page.mouse.up();
        return page.evaluate(() => window.__nd.slice());
      };
      const lone = await mouseDrag('[data-nd="lone"]');
      const rowPic = await mouseDrag('[data-nd="mrow"] img');
      ok(`${t} a real mouse drag on a lone picture starts no drag`, lone.length === 0, JSON.stringify(lone));
      ok(`${t} control: a real mouse drag on a draggable row's picture starts the row's drag`, rowPic.length === 1 && rowPic[0] === 'mrow', JSON.stringify(rowPic));
      ran += 1;
      await page.close();
    }
    await browser.close();
  }
  ok('precondition: every engine and theme ran', ran === 4, String(ran));
  if (problems.length) { problems.forEach((p) => console.log('FAIL ' + p)); console.log(`${problems.length} check(s) FAILED, ${pass} passed`); process.exit(1); }
  console.log(`all ${pass} checks passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(2); });
