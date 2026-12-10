// Browser-check-surface: s-sec-notify ns-projects ns-projects-rows ns-projects-msg
/**
 * kosmos#10618 (Josh 12-09 16:22: "a section in Kosmos settings to show notifications"): Settings has one Notifications
 * section, after Computer, holding the notification boxes that were in Computer (this computer's notices, phone
 * notifications, the App icon count, Sounds) and a Projects box: each project with what it tells you about (#7210's
 * All / Mentions only / Muted), each row's Change button opening that project's settings with its choice in front.
 *
 * 🔑 WHAT CAN RETURN THE DANGEROUS ANSWER:
 * - at desktop and phone widths, light and dark: the section shows on ?sec=notify with its pill marked, the Projects rows
 *   carry each project's name and its level in the project's own words (All, Mentions only, Muted), in the Projects
 *   list's order, an archived project left out, and every row fits the width (nothing cut off on a phone);
 * - Change on a Mentions only project lands on that project's settings, its Mentions only option checked and focused;
 * - a name written as markup is shown as text, not drawn;
 * - no projects says so; a list that cannot be read says so (and shows no rows);
 * - the nav shows Notifications after Computer (the phone menu copies the nav's shown buttons);
 * CONTROL: Computer no longer holds the moved boxes and still holds its own (Your day).
 *
 * INJECTED, NOT MOCKED WHOLE: /api/projects rides the board's real answer with `projects` replaced, so loadProjects
 * runs its real success path (the render-heavy-9217 way).
 *
 * Run: NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-notifysec-10618.js http://127.0.0.1:PORT
 */
'use strict';

const playwright = require('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:4399';
const HEADED = process.env.HEADED !== '0';
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

const SIZES = [['desktop', { width: 1280, height: 1000 }], ['phone', { width: 390, height: 844 }]];
const SCHEMES = ['light', 'dark'];
const pj = (id, name, notify, createdAt = '2026-12-01T10:00:00Z') => ({ id, name, notify, description: '', members: [], agents: [], parent: null, createdAt });
// Given oldest first, with one archived: the rows come in the Projects list's order (newest first by default, PJ_SORT),
// the archived one left out.
const THREE = [pj('zq-men', 'Zq Quarterly Numbers', 'mentions', '2026-12-01T10:00:00Z'), pj('zq-mut', 'Zq Old Archive', 'muted', '2026-12-02T10:00:00Z'),
  pj('zq-all', 'Zq Launch Plan', 'all', '2026-12-03T10:00:00Z'), Object.assign(pj('zq-arc', 'Zq Retired Thing', 'all', '2026-12-04T10:00:00Z'), { archived: true })];

(async () => {
  const browser = await playwright.chromium.launch({ headless: !HEADED });

  /* `projects` replaces the board's list; 'fail' answers 500 instead. */
  async function open(projects, viewport, colorScheme, pre = null) {
    const ctx = await browser.newContext({ viewport, colorScheme, locale: 'en-US' });
    const page = await ctx.newPage();
    if (pre) await pre(page);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.route('**/api/projects', async (route) => {
      try {
        if (projects === 'fail') return await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"no"}' });
        const resp = await route.fetch();
        const json = await resp.json().catch(() => null);
        if (!json || route.request().method() !== 'GET') return await route.fulfill({ response: resp });
        json.projects = projects;
        await route.fulfill({ response: resp, json });
      } catch { await route.abort().catch(() => {}); }
    });
    await page.goto(BASE + '/?tab=settings&sec=notify', { waitUntil: 'load' });
    // Painted once the rows or the message have something (never a fixed sleep alone).
    const painted = await page.waitForFunction(() => {
      const r = document.getElementById('ns-projects-rows'), m = document.getElementById('ns-projects-msg');
      return !!r && !!m && (r.children.length > 0 || m.textContent.trim() !== '');
    }, null, { timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(300);
    return { ctx, page, errs, painted };
  }
  const read = (page) => page.evaluate(() => {
    const sec = document.getElementById('s-sec-notify');
    const shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const pill = document.querySelector('#s-nav button[data-go="notify"]');
    const rows = [...document.querySelectorAll('#ns-projects-rows .setrow')].map((r) => {
      const b = r.querySelector('button'); const rb = r.getBoundingClientRect(); const bb = b.getBoundingClientRect();
      return { name: r.querySelector('b').textContent, level: r.querySelector('.dhint').textContent, btn: b.textContent, aria: b.getAttribute('aria-label'),
        fits: bb.right <= document.documentElement.clientWidth + 0.5 && rb.right <= document.documentElement.clientWidth + 0.5, drawnTags: r.querySelectorAll('b b, b i, b script').length };
    });
    return { secShown: shown(sec) && !sec.hidden, pillOn: !!pill && pill.classList.contains('on'), boxShown: shown(document.getElementById('ns-projects')),
      rows, msg: document.getElementById('ns-projects-msg').textContent };
  });

  for (const [size, viewport] of SIZES) {
    for (const scheme of SCHEMES) {
      const o = await open(THREE, viewport, scheme);
      const g = await read(o.page);
      check(`${size} ${scheme}: ?sec=notify shows Notifications with its pill marked`, o.painted && g.secShown && g.pillOn && g.boxShown, JSON.stringify({ painted: o.painted, secShown: g.secShown, pillOn: g.pillOn }));
      check(`${size} ${scheme}: each project (archived left out, in the list's order) with its level, a named Change button, fitting the width`,
        JSON.stringify(g.rows.map((r) => [r.name, r.level, r.btn, r.aria])) === JSON.stringify([
          ['Zq Launch Plan', 'All', 'Change', 'Change notifications for Zq Launch Plan'],
          ['Zq Old Archive', 'Muted', 'Change', 'Change notifications for Zq Old Archive'],
          ['Zq Quarterly Numbers', 'Mentions only', 'Change', 'Change notifications for Zq Quarterly Numbers']]) && g.rows.every((r) => r.fits) && g.msg === '' && o.errs.length === 0,
        JSON.stringify(g) + ' errs ' + JSON.stringify(o.errs));
      await o.ctx.close();
    }
  }

  // Change lands on that project's settings, its choice in front.
  {
    const o = await open(THREE, SIZES[0][1], 'light');
    await o.page.click('#ns-projects-rows button[data-ns-project="zq-men"]');
    await o.page.waitForTimeout(400);
    const g = await o.page.evaluate(() => {
      const v = document.getElementById('pj-settings-view');
      const on = document.querySelector('#pjs-notify [aria-checked="true"]');
      return { view: !!v && !v.hidden && v.getBoundingClientRect().height > 0, checked: on && on.dataset.notify,
        focused: document.activeElement && document.activeElement.closest && !!document.activeElement.closest('#pjs-notify'),
        tab: (document.querySelector('#tabs .tab.on, #tabs .tab[aria-selected="true"]') || {}).dataset?.tab || null };
    });
    check('Change on a Mentions only project opens its settings, Mentions only checked and focused', g.view && g.checked === 'mentions' && g.focused && o.errs.length === 0, JSON.stringify(g) + JSON.stringify(o.errs));
    await o.ctx.close();
  }

  // A name written as markup is text.
  {
    const o = await open([pj('zq-mk', '<b>Zq</b> <img src=x onerror=window.__zq=1>', 'all')], SIZES[1][1], 'dark');
    const g = await read(o.page);
    const ran = await o.page.evaluate(() => !!window.__zq || !!document.querySelector('#ns-projects-rows img'));
    check('a project name written as markup is shown as text and runs nothing', g.rows.length === 1 && g.rows[0].name === '<b>Zq</b> <img src=x onerror=window.__zq=1>' && !ran && g.rows[0].drawnTags === 0, JSON.stringify(g.rows));
    await o.ctx.close();
  }

  {
    const o = await open([], SIZES[0][1], 'light');
    const g = await read(o.page);
    check('no projects: it says so, and lists none', g.rows.length === 0 && g.msg === 'You are not on a project yet.', JSON.stringify(g));
    await o.ctx.close();
  }
  {
    const o = await open('fail', SIZES[1][1], 'light');
    const g = await read(o.page);
    check('a list that cannot be read says so, and lists none', g.rows.length === 0 && g.msg === 'Your projects could not be read just now. Open this again in a moment.', JSON.stringify(g));
    await o.ctx.close();
  }

  // The phone menu lists the section, and CONTROL: Computer kept its own boxes and lost the moved ones.
  {
    const o = await open(THREE, SIZES[1][1], 'light');
    const g = await o.page.evaluate(() => {
      const mac = document.getElementById('s-sec-mac');
      const heads = [...mac.querySelectorAll('h3.dlab')].map((h) => h.textContent);
      return { heads, // The phone menu exists only through a Kosmos+ address, and its Settings list is a copy of the nav's shown buttons,
        // in order (pnavFill), so what it will list is read from that source: the same filter pnavFill applies.
        pnav: [...document.querySelectorAll('#s-nav button[data-go]')].filter((b) => !b.hidden && !b.closest('#s-nav [hidden]')).map((b) => b.dataset.go),
        moved: ['mn-box', 'phone-notify', 'wb-toggle', 'snd-toggle', 'ns-projects'].filter((id) => mac.querySelector('#' + id)) };
    });
    check('the nav (which the phone menu copies) shows Notifications after Computer', g.pnav.indexOf('notify') === g.pnav.indexOf('mac') + 1 && g.pnav.includes('notify'), JSON.stringify(g.pnav));
    check('CONTROL Computer keeps Your day and holds none of the moved boxes', g.heads.includes('Your day') && g.moved.length === 0
      && !g.heads.includes('Sounds') && !g.heads.includes('App icon'), JSON.stringify(g));
    await o.ctx.close();
  }

  /* kosmos#10618 slice 2: the kind switches have their own box, What Kosmos notifies you about, second in the section.
     In the Mac app (a stand-in for its message bridge) it shows with phone notifications off, since the switches decide
     the Mac's own notices; CONTROL: on the plain page with the phone off it stays hidden, as there they change nothing. */
  {
    const phoneOff = async (page) => {
      await page.route('**/api/phone-notify', (route) => (route.request().method() === 'GET'
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true, on: false, connected: false,
          kinds: { needsYou: true, replied: false, postedMention: true, ready: true, postedRoom: false }, offByChoice: true, defaultBecause: null }) })
        : route.continue()));
    };
    const macApp = async (page) => {
      await phoneOff(page);
      await page.addInitScript(() => { window.webkit = { messageHandlers: { kosmosBadge: { postMessage() {} }, kosmosNotify: { postMessage() {} } } }; });
    };
    const look = (page) => page.evaluate(() => {
      const sec = document.getElementById('s-sec-notify');
      const box = document.getElementById('nk-box');
      const r = box && box.getBoundingClientRect();
      return { shown: !!box && !box.hidden && r.width > 0 && r.height > 0,
        heads: [...sec.querySelectorAll('h3.dlab')].map((h) => h.textContent).filter((h, i, all) => {
          const el = [...sec.querySelectorAll('h3.dlab')][i].closest('section.dbox'); return el && !el.hidden; }),
        where: (document.getElementById('nk-where') || {}).textContent,
        replied: (document.getElementById('pn-kind-replied') || {}).textContent, inPhoneBox: !!document.querySelector('#phone-notify #phone-notify-kinds') };
    });
    for (const [size, viewport] of SIZES) {
      const o = await open(THREE, viewport, 'light', macApp);
      await o.page.waitForFunction(() => { const b = document.getElementById('nk-box'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
      const g = await look(o.page);
      check(`${size}: in the Mac app with phone notifications off, What Kosmos notifies you about shows, second, with each switch as the board holds it, and says it applies on this computer`,
        g.shown && g.heads[0] === 'Notifications on this computer' && g.heads[1] === 'What Kosmos notifies you about' && g.replied === 'Off' && !g.inPhoneBox && o.errs.length === 0
        // Review 3: the phone is off, so the box names only this computer.
        && g.where === 'These choices apply to the notifications Kosmos shows on this computer.',
        JSON.stringify({ ...g, errs: o.errs }));
      await o.ctx.close();
    }
    /* Review 1: a switch shown must work. In the Mac app with the phone off, pressing When an agent answers me sends the
       PUT and paints the board's answer; the sentence says where the choices apply. */
    {
      const puts = [];
      const o = await open(THREE, SIZES[0][1], 'light', async (page) => {
        await page.route('**/api/phone-notify', (route) => {
          const req = route.request();
          const kinds = { needsYou: true, replied: false, postedMention: true, ready: true, postedRoom: false };
          if (req.method() === 'PUT') { const b = JSON.parse(req.postData() || '{}'); puts.push(b); kinds[b.kind] = b.on; }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true, on: false, connected: false, kinds, offByChoice: true, defaultBecause: null }) });
        });
        await page.addInitScript(() => { window.webkit = { messageHandlers: { kosmosBadge: { postMessage() {} }, kosmosNotify: { postMessage() {} } } }; });
      });
      await o.page.waitForFunction(() => { const b = document.getElementById('nk-box'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
      await o.page.click('#pn-kind-replied').catch(() => {});
      await o.page.waitForFunction(() => (document.getElementById('pn-kind-replied') || {}).textContent === 'On', null, { timeout: 5000 }).catch(() => {});
      const g = await o.page.evaluate(() => ({ btn: document.getElementById('pn-kind-replied').textContent, where: document.getElementById('nk-where').textContent,
        err: document.getElementById('pn-kind-err-replied').textContent }));
      check('in the Mac app with the phone off, pressing When an agent answers me saves it and shows On',
        puts.length === 1 && puts[0].kind === 'replied' && puts[0].on === true && g.btn === 'On' && !g.err && g.where === 'These choices apply to the notifications Kosmos shows on this computer.' && o.errs.length === 0,
        JSON.stringify({ puts, ...g, errs: o.errs }));
      await o.ctx.close();
    }
    /* CONTROL, and the sentence elsewhere: on the plain page with the phone on and connected the box shows and says the
       choices apply to the phone. */
    {
      const o = await open(THREE, SIZES[0][1], 'light', async (page) => {
        await page.route('**/api/phone-notify', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true, on: true, connected: true,
          kinds: { needsYou: true, replied: true, postedMention: true, ready: true, postedRoom: false }, offByChoice: false, defaultBecause: null }) }));
      });
      await o.page.waitForFunction(() => { const b = document.getElementById('nk-box'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
      const where = await o.page.evaluate(() => { const b = document.getElementById('nk-box'); return { shown: !!b && !b.hidden, where: document.getElementById('nk-where').textContent }; });
      check('outside the Mac app, with the phone on, the box shows and says the choices apply to the phone',
        where.shown && where.where === 'These choices apply to what Kosmos sends your phone.', JSON.stringify(where));
      await o.ctx.close();
    }
    /* Review 3: an app from before notices (badge bridge only) shows none of Kosmos's notices, so with the phone off the
       switches decide nothing and the box stays hidden. */
    {
      const o = await open(THREE, SIZES[0][1], 'light', async (page) => {
        await phoneOff(page);
        await page.addInitScript(() => { window.webkit = { messageHandlers: { kosmosBadge: { postMessage() {} } } }; });
      });
      await o.page.waitForFunction(() => { const b = document.getElementById('mn-box'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
      await o.page.waitForTimeout(800);
      const g = await look(o.page);
      check('an older Mac app (no notice bridge) with the phone off: the box stays hidden, as the switches change nothing there',
        !g.shown && o.errs.length === 0, JSON.stringify({ ...g, errs: o.errs }));
      await o.ctx.close();
    }
    /* Review 3: in the Mac app with the phone on and connected, the box names both places. */
    {
      const o = await open(THREE, SIZES[0][1], 'light', async (page) => {
        await page.route('**/api/phone-notify', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true, on: true, connected: true,
          kinds: { needsYou: true, replied: true, postedMention: true, ready: true, postedRoom: false }, offByChoice: false, defaultBecause: null }) }));
        await page.addInitScript(() => { window.webkit = { messageHandlers: { kosmosBadge: { postMessage() {} }, kosmosNotify: { postMessage() {} } } }; });
      });
      await o.page.waitForFunction(() => { const b = document.getElementById('nk-box'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
      const g = await look(o.page);
      check('in the Mac app with the phone on, the box says the choices apply on this computer and on your phone',
        g.shown && g.where === 'These choices apply on this computer and on your phone.' && o.errs.length === 0, JSON.stringify({ ...g, errs: o.errs }));
      await o.ctx.close();
    }
    const c = await open(THREE, SIZES[0][1], 'light', phoneOff);
    await c.page.waitForTimeout(800);
    const h = await look(c.page);
    check('CONTROL: on the plain page with phone notifications off, the box stays hidden', !h.shown && c.errs.length === 0, JSON.stringify(h));
    await c.ctx.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED: ' + failed.map((r) => r.name).join(', '));
    process.exit(1);
  }
})().catch((e) => {
  console.error('render-notifysec-10618 threw: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
