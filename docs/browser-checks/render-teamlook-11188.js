// Browser-check-surface: teamMark teamTone TEAM_TONES tmk-badge pj-one-team d-team has-team
'use strict';
/**
 * kosmos#11188: a marketplace team keeps its look after it is added. HERMETIC (file://): the shipped painters are handed
 * rows in the shape the board sends, `team` = { key, label, look } or null, and the drawn page is read back.
 * Controls: a hand-made project and an agent made alone draw nothing, and so does a team the board cannot look up.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules node docs/browser-checks/render-teamlook-11188.js
 */
const path = require('node:path');
const pw = require('playwright');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
let passed = 0;
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : ''));
  if (ok) passed += 1; else fail.push(label);
}

(async () => {
  let ran = 0;
  for (const eng of (process.env.ENGINES || 'chromium,webkit').split(',')) {
    const browser = await pw[eng].launch();
    for (const theme of ['light', 'dark']) {
      const t = `[${eng} ${theme}]`;
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.addInitScript(() => {
        window.setInterval = () => 0;
        window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });   // no board behind a file page
      });
      await page.goto(PAGE);
      const r = await page.evaluate(() => {
        const ART = { key: 'month-end-close', label: 'Month-End Close Team', look: null };            // its own icon
        const HEADING = { key: 'brand-new', label: 'Brand New Team', look: { icon: 'ledger', colour: 'teal' } };   // no art: the heading's
        const GONE = { key: 'gone-team', label: null, look: null };                                   // cannot be looked up, no art
        const MODULE = { key: 'csv-cleaner', label: 'CSV Cleaner', look: null, module: true };
        const MODLOOK = { key: 'csv-cleaner', label: 'CSV Cleaner', look: { icon: 'table', colour: 'teal' }, module: true };   // drawable: only the rule keeps it off
        const ag = (n, team, o) => ({ sessionName: n, name: n, role: 'Writer', state: 'idle', running: true, isNamedOurs: true, hasAvatar: false, avatarVer: 0,
          context: {}, profile: {}, team, ...o });
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        document.documentElement.setAttribute('data-layout', 'tabs');
        LAST = [ag('run', ART), ag('off', ART, { running: false, state: 'offline' }), ag('trust', ART, { state: 'needs_trust', needsTrust: true }),
          ag('alone', null), ag('gone', GONE), ag('head', HEADING), ag('mod', MODLOOK)];
        PROJECTS = [];
        showTab('agents');
        BOARD_SEEN = true; BOARD_LAYOUT = 'grid'; boardApplyVisibility(true); AGENT_STARS = new Set();
        repaintAgentOrder();
        const badges = (root) => Object.fromEntries([...document.querySelectorAll(root + ' [data-agent]')]
          .map((x) => [x.dataset.agent, x.querySelectorAll('.tmk-badge').length]));
        const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
        const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
        const runCard = document.querySelector('#grid [data-agent="run"]');
        const out = { cards: badges('#grid'), rows: badges('#alist') };
        const badge = runCard && runCard.querySelector('.tmk-badge');
        const dot = runCard && runCard.querySelector('.pres');
        const pic = badge && badge.querySelector('img');
        out.badgeW = badge ? box(badge).w : 0;
        out.clear = Boolean(badge && dot && apart(box(badge), box(dot)));
        out.src = pic ? pic.getAttribute('src') : '';
        out.hidden = badge ? badge.getAttribute('aria-hidden') : '';

        const proj = (id, team) => ({ id, name: id, parent: null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [],
          description: '', unread: 0, team });
        const list = document.createElement('div');
        list.className = 'pj-list asgrid';
        document.body.appendChild(list);
        list.innerHTML = [proj('art', ART), proj('heading', HEADING), proj('hand', null), proj('gone', GONE)]
          .map((p) => projectCard(p, false, 0, 0, false)).join('');
        out.tiles = [...list.children].map((el) => ({ mark: el.querySelectorAll('.pjname > .tmk').length, img: Boolean(el.querySelector('.tmk img')),
          svg: Boolean(el.querySelector('.tmk svg')), cls: el.classList.contains('has-team'), tone: el.style.getPropertyValue('--team-tone'),
          wash: getComputedStyle(el).backgroundImage }));
        list.remove();

        const member = (team) => pjMember({ sessionName: 'm', name: 'M', present: true, tied: true, state: 'idle', hasAvatar: false, avatarVer: 0,
          role: 'Writer', team }, true, false, false);
        out.members = [ART, null, MODLOOK].map((x) => (member(x).match(/tmk-badge/g) || []).length);

        const dt = document.getElementById('d-team');
        const said = (team) => { renderAvatar(ag('x', team)); return dt.hidden ? null : dt.textContent; };
        out.said = [said(ART), said(null), said(GONE), said(MODULE), said(HEADING)];

        showTab('projects');
        const one = (p) => {
          PROJECTS = [p]; PJ_CURRENT = p.id; paintOneProject();
          const el = document.getElementById('pj-one-team');
          const col = document.querySelector('#pj-one-view .pjmid');
          return { shown: !el.hidden, marks: el.querySelectorAll('.tmk').length, cls: col.classList.contains('has-team'), wash: getComputedStyle(col).backgroundImage };
        };
        out.one = [one(proj('art', ART)), one(proj('hand', null)), one(proj('heading', HEADING)), one(proj('gone', GONE))];
        out.strength = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--team-wash')) || 0;
        document.documentElement.setAttribute('data-theme', 'dark');
        out.forced = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--team-wash')) || 0;
        document.documentElement.removeAttribute('data-theme');
        out.noArt = Object.keys(TEAM_TONES).filter((k) => !(MARKET_ART[k] && MARKET_ART[k].icon));
        out.noTone = Object.keys(MARKET_ART).filter((k) => MARKET_ART[k].icon && !TEAM_TONES[k]);
        out.noHeading = [...MARKET_COLOURS].filter((c) => !TEAM_HEADING_TONES[c]);
        return out;
      });
      const NAMES = ['run', 'off', 'trust', 'alone', 'gone', 'head', 'mod'];
      const inOrder = (o) => NAMES.map((k) => o[k]).join(',');
      chk(inOrder(r.cards) === '1,1,1,0,0,1,0', `${t} cards: the team's badge, running, stopped or at a trust prompt; none on an agent made by hand, or added alone from the marketplace (control: a heading's look is drawn)`, JSON.stringify(r.cards));
      chk(inOrder(r.rows) === '1,1,1,0,0,1,0', `${t} rows: the same`, JSON.stringify(r.rows));
      chk(r.badgeW >= 20 && r.clear, `${t} a card's badge is drawn, clear of the presence dot`, JSON.stringify([r.badgeW, r.clear]));
      chk(r.src === '/market-art/month-end-close-icon.webp' && r.hidden === 'true', `${t} it is the team's own icon, not read out as a picture`, JSON.stringify([r.src, r.hidden]));
      const [art, heading, hand, gone] = r.tiles;
      chk(art.mark === 1 && art.img && art.cls && art.tone && /gradient/.test(art.wash), `${t} a team's project tile: its icon and its colour`, JSON.stringify(art));
      chk(heading.mark === 1 && heading.svg && !heading.img && heading.cls && /gradient/.test(heading.wash), `${t} a team with no art: its heading's icon and colour`, JSON.stringify(heading));
      chk([hand, gone].every((x) => x.mark === 0 && !x.cls && !x.tone && x.wash === 'none'), `${t} a hand-made project, or a team this board cannot look up: the plain tile`, JSON.stringify([hand, gone]));
      chk(r.members.join(',') === '1,0,0', `${t} a project's member list: the badge on a team's agent only, not one added alone`, JSON.stringify(r.members));
      chk(JSON.stringify(r.said) === JSON.stringify(['Month-End Close team', null, null, null, 'Brand New team']), `${t} the agent's page names its team, and nothing when there is none to name`, JSON.stringify(r.said));
      const [o1, o2, o3, o4] = r.one;
      chk(o1.shown && o1.marks === 1 && o1.cls && /gradient/.test(o1.wash), `${t} the project's page: the icon and the colour`, JSON.stringify(o1));
      chk(!o2.shown && o2.marks === 0 && !o2.cls && !/gradient/.test(o2.wash), `${t} opening a hand-made project next clears both`, JSON.stringify(o2));
      chk(o3.shown && o3.cls && !o4.shown && !o4.cls, `${t} then a heading's look, then a team that cannot be looked up`, JSON.stringify([o3, o4]));
      chk(theme === 'dark' ? r.strength >= 30 : r.strength === 0, `${t} the colour is stronger on a dark page (a light page uses the rule's own strength)`, String(r.strength));
      chk(r.forced >= 30, `${t} and as strong when dark is chosen rather than the computer's`, String(r.forced));
      chk(!r.noArt.length && !r.noTone.length && !r.noHeading.length, `${t} every team with an icon, and every heading, has a colour`, JSON.stringify([r.noArt, r.noTone, r.noHeading]));
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      ran += 1;
      await page.close();

      /* An upright tablet sizes every svg in a card for the memory ring (64px): a heading's icon must stay inside its badge. */
      const tab = await browser.newPage({ viewport: { width: 820, height: 1180 }, colorScheme: theme, hasTouch: true });
      await tab.addInitScript(() => { window.setInterval = () => 0; window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); });
      await tab.goto(PAGE);
      const fit = await tab.evaluate(() => {
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        document.documentElement.setAttribute('data-layout', 'tabs');
        LAST = [{ sessionName: 'head', name: 'head', role: 'Writer', state: 'idle', running: true, isNamedOurs: true, hasAvatar: false, avatarVer: 0, context: {}, profile: {},
          team: { key: 'brand-new', label: 'Brand New Team', look: { icon: 'ledger', colour: 'teal' } } }];
        PROJECTS = [];
        showTab('agents');
        BOARD_SEEN = true; BOARD_LAYOUT = 'grid'; boardApplyVisibility(true); AGENT_STARS = new Set();
        repaintAgentOrder();
        const g = document.querySelector('#grid [data-agent="head"] .agauge');
        const w = (el) => (el ? el.getBoundingClientRect().width : 0);
        return { badge: w(g.querySelector('.tmk-badge')), icon: w(g.querySelector('.tmk-badge svg')), ring: w(g.querySelector(':scope > svg')) };
      });
      chk(fit.badge >= 20 && fit.icon > 0 && fit.icon < fit.badge, `${t} upright tablet: a heading's icon fits inside its badge`, JSON.stringify(fit));
      chk(Math.round(fit.ring) === 64, `${t} upright tablet, control: the card's own ring is the 64px tile`, JSON.stringify(fit));
      await tab.close();
    }
    await browser.close();
  }
  chk(ran >= 2, 'precondition: every engine and theme ran', String(ran));
  console.log(fail.length ? `${fail.length} check(s) FAILED` : `all ${passed} checks passed`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
