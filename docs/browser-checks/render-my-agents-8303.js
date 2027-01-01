'use strict';
// Browser-check-surface: my-agents paintMyAgents myagents detailBackPaint has-myagents
/* kosmos#8303 (Josh, 11-09): My Agents, a collapsible list of every agent down the left of the agent page.
 * Drives the real page with a fixed board and no server.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-my-agents-8303.js [outdir]
 */
const path = require('node:path');
const { chromium } = require('playwright');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const OUT = process.argv[2] || null;

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

const setup = (layout) => {
  const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
  document.documentElement.setAttribute('data-layout', layout);
  try { localStorage.removeItem('kosmos.fold.myagents'); } catch { /* fine */ }
  const a = (s, n, r, x) => ({ sessionName: s, name: n, role: r, running: false, state: 'stopped', context: null, ...x });
  LAST = [a('dario', 'Dario', 'Project Manager', { dmUnread: 2 }), a('mark', 'Mark', 'Project Manager'), a('jen', 'Jennika', 'Kids worker'), a('guide', 'Guide', '', { isGuide: true })];
  AGENT_STARS = new Set(['mark']);
  CURRENT = LAST[2]; DETAIL_FROM_PROJECT = null; detailBackPaint();
};
const read = () => {
  const box = document.getElementById('my-agents');
  const back = document.getElementById('detail-back');
  return {
    hidden: box.hidden,
    title: (box.querySelector('.railname') || {}).textContent,
    names: [...box.querySelectorAll('.lrow .namego')].map((b) => b.textContent),
    groups: box.querySelectorAll('.alist-grouphdr').length,
    current: [...box.querySelectorAll('.namego[aria-current="page"]')].map((b) => b.closest('.lrow').dataset.agent),
    roles: [...box.querySelectorAll('.lrow .ltitle')].map((r) => r.textContent),
    badge: (box.querySelector('.lrow[data-agent="dario"] .dmbadge') || {}).textContent,
    state: box.querySelectorAll('.lrow .lstate').length ? { display: getComputedStyle(box.querySelector('.lrow .lstate')).display, width: box.querySelector('.lrow .lstate').getBoundingClientRect().width, say: box.querySelector('.lrow .lstate').textContent.trim() } : null,
    back: getComputedStyle(back).visibility === 'hidden' ? 'none' : getComputedStyle(back).display,
    backText: back.textContent,
    pageLeft: Math.round(document.getElementById('panel-detail').getBoundingClientRect().left),
    boxRight: Math.round(box.getBoundingClientRect().right),
  };
};

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  for (const layout of ['tabs', 'consolidated']) {
    for (const theme of ['light', 'dark']) {
      const t = '[' + layout + ' ' + theme + ']';
      const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, colorScheme: theme });
      page.on('pageerror', (e) => problems.push(t + ' pageerror: ' + e.message));
      await page.addInitScript(() => { window.setInterval = () => 0; });
      await page.goto(PAGE);

      const off = await page.evaluate(([l, fn]) => { (0, eval)('(' + fn + ')')(l); showTab('agents'); return document.getElementById('my-agents').hidden; }, [layout, setup.toString()]);
      ok(t + ' CONTROL: it is not on the board page', off === true);

      const on = await page.evaluate(([fn]) => { showTab('detail'); return (0, eval)('(' + fn + ')')(); }, [read.toString()]);
      ok(t + ' it shows on the agent page, titled My Agents', on.hidden === false && on.title === 'My Agents', JSON.stringify(on));
      ok(t + ' every agent in one list, starred first, the guide left out', JSON.stringify(on.names) === JSON.stringify(['Mark', 'Dario', 'Jennika']) && on.groups === 0, JSON.stringify(on.names));
      ok(t + ' the open agent is marked', JSON.stringify(on.current) === JSON.stringify(['jen']), JSON.stringify(on.current));
      // kosmos#12015 (Josh 12-30): the open agent's row is filled with the agent's bubble colour, the same --agent-msg the
      // conversation's bubbles use, and carries no ring or edge stroke. The probe resolves the token on this page and theme.
      const mark = await page.evaluate(() => {
        const probe = document.createElement('div'); probe.style.background = 'var(--agent-msg)';
        document.getElementById('my-agents-list').appendChild(probe);
        const bubble = getComputedStyle(probe).backgroundColor; probe.remove();
        const cur = document.querySelector('#my-agents-list .lrow.current');
        const other = document.querySelector('#my-agents-list .lrow:not(.current)');
        const cs = getComputedStyle(cur);
        return { bubble, fill: cs.backgroundColor, wash: cs.backgroundImage, ring: cs.boxShadow, edge: cs.borderLeftWidth + ' ' + cs.borderLeftStyle, other: getComputedStyle(other).backgroundColor };
      });
      ok(t + ' #12015 the open agent\'s row is the bubble colour with no ring or edge stroke', mark.bubble !== 'rgba(0, 0, 0, 0)' && mark.fill === mark.bubble && mark.wash === 'none' && mark.ring === 'none' && !/solid/.test(mark.edge), JSON.stringify(mark));
      ok(t + ' #12015 CONTROL: a row that is not open is not that colour', mark.other !== mark.bubble, JSON.stringify(mark));
      ok(t + ' each row has its role and its unread count, and its state only for a screen reader', on.roles[0] === 'Project Manager' && on.badge === '2' && on.state && on.state.display !== 'none' && on.state.width <= 1 && on.state.say.length > 0, JSON.stringify(on));
      ok(t + ' no "All agents" link beside it', /All agents/.test(on.backText) && on.back === 'none', JSON.stringify(on));
      ok(t + ' the page moved over and does not sit under it', on.pageLeft >= on.boxRight, on.pageLeft + ' vs ' + on.boxRight);

      const fromProject = await page.evaluate(([fn]) => {
        PROJECTS = [{ id: 'k', name: 'Kosmos', agents: [], archived: false }];
        DETAIL_FROM_PROJECT = 'k'; detailBackPaint(); paintMyAgents();
        const r = (0, eval)('(' + fn + ')')();
        DETAIL_FROM_PROJECT = null; detailBackPaint(); paintMyAgents();
        return r;
      }, [read.toString()]);
      ok(t + ' an agent opened from a project keeps the link naming it', /Kosmos/.test(fromProject.backText) && fromProject.back !== 'none', JSON.stringify(fromProject));

      if (OUT && layout === 'tabs') await page.screenshot({ path: path.join(OUT, 'my-agents-' + theme + '.png') });

      const clicked = await page.evaluate(() => {
        const opened = [];
        const real = openDetail;
        openDetail = (s) => opened.push(s);
        document.querySelector('#my-agents .lrow[data-agent="dario"]').click();
        openDetail = real;
        return opened;
      });
      ok(t + ' a row opens that agent', JSON.stringify(clicked) === JSON.stringify(['dario']), JSON.stringify(clicked));

      const plus = await page.evaluate(() => {
        let n = 0;
        const real = document.getElementById('new-agent');
        const fn = () => { n += 1; };
        real.addEventListener('click', fn, { capture: true, once: true });
        real.addEventListener('click', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
        document.getElementById('my-agents-new').click();
        return n;
      });
      ok(t + ' + starts New agent', plus === 1, String(plus));

      const fold = await page.evaluate(() => {
        const b = document.getElementById('my-agents-fold');
        const box = document.getElementById('my-agents');
        const wide = box.getBoundingClientRect().width;
        b.click();
        const narrow = box.getBoundingClientRect().width;
        const expanded = b.getAttribute('aria-expanded');
        const row = box.querySelector('.lrow'); const nameKept = getComputedStyle(row.querySelector('.lname')).display !== 'none' && getComputedStyle(row.querySelector('.lname')).width === '1px'; const rowTitle = row.title; row.querySelector('.namego').focus(); const nameFocus = document.activeElement === row.querySelector('.namego');
        const left = document.getElementById('panel-detail').getBoundingClientRect().left;
        const saved = localStorage.getItem('kosmos.fold.myagents');
        b.click();
        return { wide, narrow, expanded, nameKept, rowTitle, nameFocus, left, saved, again: box.getBoundingClientRect().width };
      });
      ok(t + ' it folds to its avatars and says so, and the page takes the room', fold.narrow < 80 && fold.wide > 200 && fold.expanded === 'false' && fold.left < 100 && fold.left >= fold.narrow && fold.saved === '1', JSON.stringify(fold));
      ok(t + ' it opens again', fold.again === fold.wide, JSON.stringify(fold));
      ok(t + ' folded, each agent still has its name for the keyboard and on hover', fold.nameKept === true && fold.nameFocus === true && fold.rowTitle === 'Mark', JSON.stringify(fold));

      const notices = await page.evaluate(() => {
        const askcard = document.getElementById('askcard'); const conn = document.getElementById('conn');
        askcard.hidden = false; askcard.textContent = 'A phone wants to connect'; conn.hidden = false; conn.textContent = 'Kosmos cannot reach a Claude subscription.';
        const right = document.getElementById('my-agents').getBoundingClientRect().right;
        const lefts = [askcard.getBoundingClientRect().left, conn.getBoundingClientRect().left];
        askcard.hidden = true; conn.hidden = true;
        return { right, lefts };
      });
      ok(t + ' the notices above the page are not under the column', notices.lefts.every((l) => l >= notices.right), JSON.stringify(notices));

      const keys = await page.evaluate(() => {
        const list = document.getElementById('my-agents-list');
        const star = list.querySelector('[data-star="jen"]');
        star.focus();
        AGENT_STARS = new Set(['jen']);
        repaintAgentOrder(false);
        const starKept = document.activeElement && document.activeElement.dataset.star === 'jen';
        AGENT_STARS = new Set(['mark']);
        repaintAgentOrder(false);
        list.querySelector('.lrow[data-agent="dario"] .namego').focus();
        LAST[0].role = 'Changed role';
        keepStarFocus(paintMyAgents);
        const nameKept = document.activeElement && document.activeElement.classList.contains('namego') && document.activeElement.closest('.lrow').dataset.agent === 'dario';
        LAST[0].role = 'Project Manager';
        keepStarFocus(paintMyAgents);
        const opened = [];
        const real = openDetail;
        openDetail = (s) => opened.push(s);
        list.querySelector('.lrow.current .namego').click();
        openDetail = real;
        return { starKept, nameKept, opened };
      });
      ok(t + ' a rebuild keeps a focused star on its agent', keys.starKept === true, JSON.stringify(keys));
      ok(t + ' a rebuild keeps a focused name on its agent', keys.nameKept === true, JSON.stringify(keys));
      ok(t + ' clicking the agent already open does not reload its page', keys.opened.length === 0, JSON.stringify(keys));

      const real = await page.evaluate(() => {
        openDetail('dario');
        const onDario = { current: document.querySelector('#my-agents-list .lrow.current')?.dataset.agent, toAll: document.getElementById('panel-detail').hasAttribute('data-to-all') };
        PROJECTS = [{ id: 'k', name: 'Kosmos', agents: [], archived: false }];
        openDetail('mark', undefined, 'k');
        const fromProject = { current: document.querySelector('#my-agents-list .lrow.current')?.dataset.agent, toAll: document.getElementById('panel-detail').hasAttribute('data-to-all') };
        openDetail('jen');
        return { onDario, fromProject };
      });
      ok(t + ' opening an agent for real moves the mark to it', real.onDario.current === 'dario' && real.onDario.toAll === true, JSON.stringify(real));
      ok(t + ' opening one from a project for real keeps its link', real.fromProject.current === 'mark' && real.fromProject.toAll === false, JSON.stringify(real));

      const marks = await page.evaluate(() => {
        LAST[1].running = true; LAST[1].state = 'needs_you'; LAST[1].context = { percent: 10 };
        paintMyAgents();
        const row = document.querySelector('#my-agents-list .lrow[data-agent="mark"]');
        const lav = row.querySelector('.lav').getBoundingClientRect();
        const place = (sel) => { const el = row.querySelector(sel); if (!el || getComputedStyle(el).display === 'none') return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left - lav.left), t: Math.round(r.top - lav.top), r: Math.round(lav.right - r.right), b: Math.round(lav.bottom - r.bottom), w: Math.round(r.width) }; };
        const out = { pres: place('.lpres'), warn: place('.lwarn'), lavW: Math.round(lav.width), lavH: Math.round(lav.height), rowH: Math.round(row.getBoundingClientRect().height) };
        LAST[1].running = false; LAST[1].state = 'stopped'; LAST[1].context = null;
        paintMyAgents();
        return out;
      });
      ok(t + ' the presence dot sits on the avatar\'s corner, not its face', marks.pres && marks.pres.w <= 16 && marks.pres.r <= 2 && marks.pres.b <= 2 && marks.pres.l >= 20, JSON.stringify(marks));
      ok(t + ' the warning mark is on the avatar, centred', marks.warn && marks.warn.w === 18 && Math.abs(marks.warn.l - marks.warn.r) <= 2 && marks.warn.t >= 0 && marks.warn.b >= 0, JSON.stringify(marks));
      ok(t + ' the marks do not push the avatar or the row out of shape', marks.lavW === 34 && marks.lavH === 34 && marks.rowH <= 70, JSON.stringify(marks));

      const typing = await page.evaluate(() => {
        const name = document.querySelector('#my-agents-list .lrow[data-agent="dario"] .namego');
        const real = openDetail; openDetail = () => {};
        name.focus();
        name.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        const afterMouse = document.activeElement === name;
        name.focus();
        name.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        const afterKey = document.activeElement === name;
        name.blur();
        openDetail = real;
        return { afterMouse, afterKey };
      });
      ok(t + ' a clicked name lets go of focus so typing reaches the conversation', typing.afterMouse === false, JSON.stringify(typing));
      ok(t + ' CONTROL: a keyboard press keeps it', typing.afterKey === true, JSON.stringify(typing));

      const switched = await page.evaluate(() => {
        PROJECTS = [{ id: 'k', name: 'Kosmos', agents: [], archived: false }];
        openDetail('mark', undefined, 'k');
        document.querySelector('#my-agents-list .lrow[data-agent="dario"]').click();
        const out = { open: CURRENT && CURRENT.sessionName, from: DETAIL_FROM_PROJECT, toAll: document.getElementById('panel-detail').hasAttribute('data-to-all') };
        openDetail('jen');
        return out;
      });
      ok(t + ' moving between agents keeps the way back to the project', switched.open === 'dario' && switched.from === 'k' && switched.toAll === false, JSON.stringify(switched));

      const answerable = await page.evaluate(() => {
        // A row with a question goes by the answer route: it too must not reopen the open agent, and must keep the project.
        const calls = [];
        const realOpen = openDetail; const realAns = pjAnswerFrom;
        pjAnswerFrom = (s) => { calls.push('answer:' + s); DETAIL_FROM_PROJECT = null; };
        openDetail = (s) => calls.push('open:' + s);
        DETAIL_FROM_PROJECT = 'k';
        const list = document.getElementById('my-agents-list');
        const cur = list.querySelector('.lrow.current'); cur.dataset.answer = cur.dataset.agent;
        cur.click();
        const onCurrent = calls.slice();
        delete cur.dataset.answer;
        const other = list.querySelector('.lrow[data-agent="dario"]'); other.dataset.answer = 'dario';
        other.click();
        const after = DETAIL_FROM_PROJECT;
        delete other.dataset.answer;
        pjAnswerFrom = realAns; openDetail = realOpen;
        DETAIL_FROM_PROJECT = null; detailBackPaint(); paintMyAgents();
        return { onCurrent, calls, after };
      });
      ok(t + ' the open agent, asking a question, is not reopened', answerable.onCurrent.length === 0, JSON.stringify(answerable));
      ok(t + ' answering another agent keeps the way back to the project', answerable.calls.join() === 'answer:dario' && answerable.after === 'k', JSON.stringify(answerable));

      const onlyGuide = await page.evaluate(([fn]) => {
        const keep = LAST;
        LAST = keep.filter((a) => a.isGuide);
        paintMyAgents();
        const r = (0, eval)('(' + fn + ')')();
        LAST = keep;
        paintMyAgents();
        return { guide: r, back: (0, eval)('(' + fn + ')')().hidden };
      }, [read.toString()]);
      ok(t + ' with nobody to list there is no column, and the link stays', onlyGuide.guide.hidden === true && onlyGuide.guide.back !== 'none' && onlyGuide.guide.pageLeft < 100, JSON.stringify(onlyGuide.guide));
      ok(t + ' CONTROL: it comes back with the agents', onlyGuide.back === false, JSON.stringify(onlyGuide.back));

      const staleRow = await page.evaluate(() => {
        const list = document.getElementById('my-agents-list');
        const plainH = list.querySelector('.lrow[data-agent="dario"]').getBoundingClientRect().height;
        const keep = { i: LAST[1].instructions, n: LAST[1].name };
        LAST[1].instructions = { state: 'stale' }; LAST[1].running = true; LAST[1].state = 'idle'; LAST[1].context = { percent: 10 };   // a stopped row draws no triangle
        LAST[1].name = 'A very long display name that cannot possibly fit in this column';
        paintMyAgents();
        const row = list.querySelector('.lrow[data-agent="mark"]');
        const name = row.querySelector('.namego'); const mark = row.querySelector('.lname b > :not(.namego)');
        const n = name.getBoundingClientRect(); const m = mark ? mark.getBoundingClientRect() : null; const star = row.querySelector('.astar').getBoundingClientRect();
        const out = { hasMark: Boolean(mark), sameLine: m ? Math.abs((n.top + n.bottom) / 2 - (m.top + m.bottom) / 2) <= 3 : null, afterName: m ? m.left >= n.right - 1 : null, clearOfStar: m ? star.right <= n.left + 1 : null, shown: m ? m.width > 4 : null, truncated: name.scrollWidth > name.clientWidth, rowH: row.getBoundingClientRect().height, plainH };
        LAST[1].instructions = keep.i; LAST[1].name = keep.n; LAST[1].running = false; LAST[1].state = 'stopped'; LAST[1].context = null;
        paintMyAgents();
        return out;
      });
      ok(t + ' the stale triangle sits beside the name, on its line', staleRow.hasMark && staleRow.sameLine && staleRow.afterName && staleRow.shown, JSON.stringify(staleRow));
      ok(t + ' a long name truncates and leaves it visible; the star sits left of the name (#10115)', staleRow.truncated && staleRow.clearOfStar, JSON.stringify(staleRow));
      ok(t + ' the row is no taller for it', Math.abs(staleRow.rowH - staleRow.plainH) <= 2, JSON.stringify(staleRow));

      /* kosmos#10115 (Josh 12-05): picture, star, name, working dots, unread bubble at the far right; the unfilled star dimmed. */
      const row10115 = await page.evaluate(() => {
        const keep = { n: LAST[0].name, r: LAST[0].running, s: LAST[0].state, c: LAST[0].context, u: LAST[0].dmUnread };
        LAST[0].dmUnread = 150;   // "99+", the widest bubble (review 2); an earlier step opened this agent, which reads its messages
        LAST[0].name = 'A very long display name that cannot possibly fit in this column';
        LAST[0].running = true; LAST[0].state = 'working'; LAST[0].context = { percent: 10 };
        paintMyAgents();
        const list = document.getElementById('my-agents-list');
        const box = (el) => { if (!el || getComputedStyle(el).display === 'none') return null; const b = el.getBoundingClientRect(); return b.width > 0 ? b : null; };
        const row = list.querySelector('.lrow[data-agent="dario"]');
        const rb = row.getBoundingClientRect();
        const star = box(row.querySelector('.astar')); const name = box(row.querySelector('.namego'));
        const dots = box(row.querySelector('.lwork')); const badge = box(row.querySelector('.dmbadge'));
        const nm = row.querySelector('.namego');
        const idle = list.querySelector('.lrow[data-agent="jen"]');
        const starOff = list.querySelector('.lrow[data-agent="dario"] .astar:not(.on)');
        const starOn = list.querySelector('.lrow .astar.on');
        const out = {
          working: row.classList.contains('working'),
          boxes: [star, name, dots, badge].map((b) => b ? [Math.round(b.left), Math.round(b.right)] : null), rowR: Math.round(rb.right),
          order: Boolean(star && name && dots && badge) && star.right <= name.left + 1 && name.right <= dots.left + 1 && dots.right <= badge.left + 1,
          inRow: Boolean(dots && badge) && dots.right <= rb.right && badge.right <= rb.right + 1 && dots.width >= 10,
          truncated: nm.scrollWidth > nm.clientWidth,
          idleDots: Boolean(box(idle.querySelector('.lwork'))),
          dotsGlyph: Boolean(row.querySelector('.lwork.act')) && row.querySelectorAll('.lwork i').length === 3 && row.querySelector('.lwork').getAttribute('aria-hidden') === 'true',
          offColor: getComputedStyle(starOff).color, token: getComputedStyle(list).getPropertyValue('--star-off').trim(),
          probe: (() => { const d = document.createElement('i'); d.style.color = 'var(--star-off)'; list.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; })(),
          onColor: starOn ? getComputedStyle(starOn.querySelector('path')).fill : null,
          gold: (() => { const d = document.createElementNS('http://www.w3.org/2000/svg', 'path'); d.style.fill = 'var(--gold-bright)'; list.appendChild(d); const c = getComputedStyle(d).fill; d.remove(); return c; })(),
          nameColor: getComputedStyle(nm).color,
        };
        LAST[0].name = keep.n; LAST[0].running = keep.r; LAST[0].state = keep.s; LAST[0].context = keep.c; LAST[0].dmUnread = keep.u;
        paintMyAgents();
        return out;
      });
      ok(t + ' #10115 PRECONDITION: the row is a working row', row10115.working === true, JSON.stringify(row10115));
      ok(t + ' #10115 star, name, dots, then the bubble, left to right, none overlapping', row10115.order === true, JSON.stringify(row10115));
      ok(t + ' #10115 a long name shortens; the dots and the bubble stay whole inside the row', row10115.truncated && row10115.inRow, JSON.stringify(row10115));
      ok(t + ' #10115 the dots are the board\'s one working glyph, hidden from a screen reader', row10115.dotsGlyph === true, JSON.stringify(row10115));
      ok(t + ' #10115 CONTROL: a row that is not working has no dots', row10115.idleDots === false, JSON.stringify(row10115));
      ok(t + ' #10115 the unfilled star takes the --star-off token, not the muted ink', /color-mix/.test(row10115.token) && row10115.offColor === row10115.probe, JSON.stringify(row10115));
      ok(t + ' #10115 the filled star is still the bright gold', /^rgb/.test(row10115.gold || '') && row10115.onColor === row10115.gold, JSON.stringify(row10115));

      const measure = async (look) => page.evaluate((lk) => {
        // Done-when 8: every unfilled star at 3:1 or more against its own row, and clearly dimmer than the row's name.
        // Colors are parsed to numbers (the browser writes one color as rgb() or as color(srgb ...)); the row's wash is
        // composited over its ground, and a working row's pulse at its peak (10% #2f7d5a) over that (review 2).
        if (lk === 'new') document.documentElement.setAttribute('data-look', 'new'); else document.documentElement.removeAttribute('data-look');
        const rgb = (c) => {
          const m = String(c).match(/-?[\d.]+(?:e-?\d+)?/g);
          if (!/^(rgba?|color)\(/.test(c) || !m) return null;
          const n = m.map(Number);
          return /^color\(srgb/.test(c) ? { r: n[0] * 255, g: n[1] * 255, b: n[2] * 255, a: n[3] === undefined ? 1 : n[3] } : { r: n[0], g: n[1], b: n[2], a: n[3] === undefined ? 1 : n[3] };
        };
        const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
        const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };
        const over = (top, base) => ({ r: top.r * top.a + base.r * (1 - top.a), g: top.g * top.a + base.g * (1 - top.a), b: top.b * top.a + base.b * (1 - top.a), a: 1 });
        const keep = { r: LAST[0].running, s: LAST[0].state, c: LAST[0].context, stars: AGENT_STARS, r1: LAST[1].running, s1: LAST[1].state, c1: LAST[1].context };
        LAST[0].running = true; LAST[0].state = 'working'; LAST[0].context = { percent: 10 };
        LAST[1].running = true; LAST[1].state = 'idle'; LAST[1].context = { percent: 10 };   // a running row that is neither working nor stopped
        AGENT_STARS = new Set();   // review 4: every row unstarred, so a plain row that is not open is measured too
        paintMyAgents();
        // An element's opacity and every ancestor's up to the row multiply (review 4: a stopped row's name is at 50%).
        const alpha = (el, row) => { let a = 1; for (let e = el; e && e !== row.parentElement; e = e.parentElement) a *= Number(getComputedStyle(e).opacity); return a; };
        const ink = (el, row) => { const c = rgb(getComputedStyle(el).color); return c ? { ...c, a: c.a * alpha(el, row) } : null; };
        const out = []; let unparsed = 0;
        for (const row of document.querySelectorAll('#my-agents-list .lrow')) {
          const star = row.querySelector('.astar:not(.on)'); if (!star) continue;
          const cs = getComputedStyle(row);
          let ground = rgb(cs.backgroundColor) || { r: 0, g: 0, b: 0, a: 0 };
          if (ground.a < 1) ground = over(ground, rgb(getComputedStyle(document.body).backgroundColor));
          // A wash is a flat gradient of one color: read its first stop (review 4: the old pattern took the whole
          // gradient as one token and threw it away, so no wash was ever counted).
          const washText = [...cs.backgroundImage.matchAll(/gradient\(\s*([a-z]+\([^()]*\))/g)].map((x) => x[1]);
          const washes = washText.map(rgb); if (washes.some((w) => !w)) unparsed += 1;
          let bg = ground; for (const w of washes.filter(Boolean)) bg = over(w, bg);
          const working = row.classList.contains('working');
          const peak = working ? over({ r: 47, g: 125, b: 90, a: 0.10 }, bg) : bg;
          const fg = (b) => over(ink(star, row), b);
          const name = ink(row.querySelector('.namego'), row);
          const dots = row.querySelector('.lwork i');
          const dotPeak = dots && getComputedStyle(row.querySelector('.lwork')).display !== 'none' ? ratio(over({ ...rgb(getComputedStyle(dots).backgroundColor), a: 1 }, peak), peak) : null;
          out.push({ agent: row.dataset.agent, working, off: row.classList.contains('off'), washes: washes.length, ratio: ratio(fg(bg), bg), peak: ratio(fg(peak), peak), nameRatio: ratio(over(name, bg), bg), dotPeak });
        }
        LAST[0].running = keep.r; LAST[0].state = keep.s; LAST[0].context = keep.c; AGENT_STARS = keep.stars;
        LAST[1].running = keep.r1; LAST[1].state = keep.s1; LAST[1].context = keep.c1;
        paintMyAgents();
        document.documentElement.removeAttribute('data-look');
        return { look: lk, unparsed, rows: out };
      }, look);
      for (const look of ['classic', 'new']) {
        const m = await measure(look);
        const tl = t + ' [' + look + ' look]';
        ok(tl + ' #10115 PRECONDITION: a working row, a stopped row and a row neither were measured, every color read, every working row\'s wash counted', m.unparsed === 0 && m.rows.some((c) => c.working) && m.rows.some((c) => c.off) && m.rows.some((c) => !c.working && !c.off) && m.rows.filter((c) => c.working).every((c) => c.washes >= 1), JSON.stringify(m));
        ok(tl + ' #10115 every unfilled star is at 3:1 or more against its row, the working pulse at its peak included', m.rows.length > 0 && m.rows.every((c) => c.ratio >= 3 && c.peak >= 3), JSON.stringify(m));
        ok(tl + ' #10115 every unfilled star is clearly dimmer than its name (at most 0.8 of its contrast); on a stopped row, no brighter than its faded name', m.rows.every((c) => (c.off ? c.ratio <= c.nameRatio * 1.02 : c.ratio <= 0.8 * c.nameRatio)), JSON.stringify(m));
        ok(tl + ' #10115 the working dots are at 3:1 or more against a working row at the pulse peak', m.rows.filter((c) => c.working).every((c) => c.dotPeak !== null && c.dotPeak >= 3), JSON.stringify(m));
      }
      const hits = await page.evaluate(() => {
        // Review 2: the star's touch area must not take a click meant for the role line or for the row above.
        const out = [];
        for (const row of document.querySelectorAll('#my-agents-list .lrow')) {
          const star = row.querySelector('.astar'); const role = row.querySelector('.ltitle'); if (!star || !role) continue;
          const sb = star.getBoundingClientRect(); const rb = role.getBoundingClientRect();
          const at = (x, y) => { const el = document.elementFromPoint(x, y); return Boolean(el && el.closest('.astar')); };
          out.push({ agent: row.dataset.agent, roleStart: at(rb.left + 3, rb.top + rb.height / 2), roleTop: at(rb.left + 3, rb.top + 1), aboveStar: at(sb.left + sb.width / 2, sb.top - 10), onStar: at(sb.left + sb.width / 2, sb.top + sb.height / 2), reach: at(sb.left + sb.width / 2, sb.top - 3) });
        }
        return out;
      });
      ok(t + ' #10115 PRECONDITION: a click on the star reaches the star', hits.length > 1 && hits.every((h) => h.onStar), JSON.stringify(hits));
      ok(t + ' #10115 the star\'s touch area reaches past its box (3 px above it)', hits.every((h) => h.reach), JSON.stringify(hits));
      ok(t + ' #10115 a click on the role line, or 10 px above the star, does not star the agent', hits.every((h) => !h.roleStart && !h.roleTop && !h.aboveStar), JSON.stringify(hits));
      const folded = await page.evaluate(() => {
        // Review 3: folded, a working row with a bubble shows no dots and keeps its name at 1 px.
        const keep = { r: LAST[0].running, s: LAST[0].state, c: LAST[0].context, u: LAST[0].dmUnread };
        LAST[0].running = true; LAST[0].state = 'working'; LAST[0].context = { percent: 10 }; LAST[0].dmUnread = 150;
        paintMyAgents();
        const b = document.getElementById('my-agents-fold'); b.click();
        const row = document.querySelector('#my-agents-list .lrow[data-agent="dario"]');
        const work = row.querySelector('.lwork'); const nm = row.querySelector('.lname');
        const out = { hasWork: Boolean(work), workShown: work ? getComputedStyle(work).display !== 'none' : null, nameW: nm.getBoundingClientRect().width, namePad: getComputedStyle(nm).paddingRight, badge: Boolean(row.querySelector('.dmbadge')) };
        b.click();
        LAST[0].running = keep.r; LAST[0].state = keep.s; LAST[0].context = keep.c; LAST[0].dmUnread = keep.u;
        paintMyAgents();
        return out;
      });
      ok(t + ' #10115 PRECONDITION: the folded row is working and has a bubble', folded.hasWork && folded.badge, JSON.stringify(folded));
      ok(t + ' #10115 folded, the dots are hidden and the name stays 1 px with no bubble room', folded.workShown === false && folded.nameW <= 1 && folded.namePad === '0px', JSON.stringify(folded));
      const starInk = async (how, agent = 'jen') => {
        const star = page.locator('#my-agents-list .lrow[data-agent="' + agent + '"] .astar:not(.on)');
        const read = () => star.evaluate((el) => { const d = document.createElement('i'); d.style.color = 'var(--k-ink)'; el.parentElement.appendChild(d); const ink = getComputedStyle(d).color; d.remove();
          const n = (c) => (c.match(/-?[\d.]+/g) || []).slice(0, 3).map(Number).map((v) => (/^color\(/.test(c) ? v * 255 : v));
          const a = n(getComputedStyle(el).color); const b = n(ink); return Number(getComputedStyle(el).opacity) === 1 && a.length === 3 && b.length === 3 && a.every((v, k) => Math.abs(v - b[k]) < 1.5); });   // full ink means its color AND full opacity (a stopped row draws it at 50%)
        const before = await read();
        if (how === 'hover') await star.hover(); else { await page.mouse.move(0, 0); await star.focus(); await page.keyboard.press('Shift'); }
        const now = await read();
        if (how === 'hover') await page.mouse.move(0, 0); else await star.evaluate((el) => el.blur());
        return { before, now };
      };
      // Review 5: a stopped row (jen) and a running row that is not stopped (mark, idle and unstarred), because each
      // restores full ink through a different rule.
      await page.evaluate(() => { window.__keep10115 = { r: LAST[1].running, s: LAST[1].state, c: LAST[1].context, stars: AGENT_STARS };
        LAST[1].running = true; LAST[1].state = 'idle'; LAST[1].context = { percent: 10 }; AGENT_STARS = new Set(); paintMyAgents(); });
      for (const agent of ['jen', 'mark']) {
        const off = await page.evaluate((a) => document.querySelector('#my-agents-list .lrow[data-agent="' + a + '"]').classList.contains('off'), agent);
        ok(t + ' #10115 PRECONDITION: ' + agent + (agent === 'jen' ? ' is stopped' : ' is not stopped'), off === (agent === 'jen'), String(off));
        const hov = await starInk('hover', agent);
        ok(t + ' #10115 ' + agent + ': an unfilled star is not full ink, and hovering it brings full ink back', hov.before === false && hov.now === true, JSON.stringify(hov));
        await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');   // keyboard modality, so :focus-visible applies
        const foc = await starInk('focus', agent);
        ok(t + ' #10115 ' + agent + ': keyboard focus on an unfilled star brings full ink back', foc.before === false && foc.now === true, JSON.stringify(foc));
      }
      await page.evaluate(() => { const k = window.__keep10115; LAST[1].running = k.r; LAST[1].state = k.s; LAST[1].context = k.c; AGENT_STARS = k.stars; delete window.__keep10115; paintMyAgents(); document.activeElement && document.activeElement.blur(); });
      // NIT 2 (review 5): the manual theme gives My Agents the same tokens as the system's own setting.
      const tokens = await page.evaluate((th) => {
        const read = () => { const l = document.getElementById('my-agents-list'); const d = document.createElement('i'); l.appendChild(d);
          d.style.color = 'var(--star-off)'; const so = getComputedStyle(d).color; d.style.color = 'var(--ma-dot)'; const md = getComputedStyle(d).color; d.remove(); return so + ' ' + md; };
        const was = document.documentElement.getAttribute('data-theme');
        const sys = read();
        document.documentElement.setAttribute('data-theme', th); const manual = read();
        document.documentElement.setAttribute('data-theme', th === 'dark' ? 'light' : 'dark'); const other = read();
        if (was === null) document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', was);
        return { sys, manual, other };
      }, theme);
      ok(t + ' #10115 the manual ' + theme + ' theme gives the same star and dot colors as the system\'s ' + theme + ' setting, and the other theme does not', tokens.sys === tokens.manual && tokens.other !== tokens.sys, JSON.stringify(tokens));

      const boardList = await page.evaluate(() => {
        // The board's own list row carries the same span; it must not show there.
        const d = document.createElement('div'); d.className = 'lrow working'; d.innerHTML = '<div class="lname"><b>x</b>' + LROW_WORK + '</div>';
        document.getElementById('alist').appendChild(d);
        const shown = getComputedStyle(d.querySelector('.lwork')).display !== 'none';
        d.remove();
        return shown;
      });
      ok(t + ' #10115 the dots show only in My Agents, not in the board\'s own list', boardList === false, String(boardList));

      const wiring = await page.evaluate(() => tick.toString().includes('keepStarFocus(paintMyAgents)'));
      ok(t + ' every poll repaints the column', wiring === true);

      const row = await page.evaluate(() => { const b = document.getElementById('detail-back').getBoundingClientRect(); return { h: Math.round(b.height), focusable: (() => { const el = document.getElementById('detail-back'); el.focus(); const f = document.activeElement === el; el.blur(); return f; })() }; });
      ok(t + ' the link keeps its row, so the page does not move, and cannot be reached', row.h > 0 && row.focusable === false, JSON.stringify(row));

      const newLook = await page.evaluate(() => {
        document.documentElement.setAttribute('data-look', 'new');
        paintMyAgents();
        const shown = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display !== 'none' : null; };
        const out = { back: shown('#d-crumb-back'), lead: shown('#d-talk-box .d-crumb-rootwrap') };
        document.documentElement.removeAttribute('data-look');
        return out;
      });
      ok(t + ' the new look has no way back to All agents either', newLook.back === false && newLook.lead === false, JSON.stringify(newLook));

      const repaint = await page.evaluate(() => {
        const list = document.getElementById('my-agents-list');
        const row = list.firstElementChild;
        paintMyAgents();
        const same = list.firstElementChild === row;
        AGENT_STARS = new Set(['dario']);
        paintMyAgents();
        return { same, first: list.querySelector('.lrow').dataset.agent };
      });
      ok(t + ' a poll that changes nothing does not rebuild the list', repaint.same === true, JSON.stringify(repaint));
      ok(t + ' CONTROL: a changed star does', repaint.first === 'dario', JSON.stringify(repaint));

      const left = await page.evaluate(() => { showTab('agents'); return { hidden: document.getElementById('my-agents').hidden, cls: document.body.classList.contains('has-myagents') }; });
      ok(t + ' leaving the agent page removes it', left.hidden === true && left.cls === false, JSON.stringify(left));
      const stale = await page.evaluate(() => document.querySelectorAll('#my-agents-list [data-agent]').length);
      ok(t + ' and leaves no copy of the rows behind', stale === 0, String(stale));
      await page.close();
    }
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on('pageerror', (e) => problems.push('[narrow] pageerror: ' + e.message));
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await page.goto(PAGE);
  const narrow = await page.evaluate(([s, r]) => { (0, eval)('(' + s + ')')('tabs'); showTab('detail'); return (0, eval)('(' + r + ')')(); }, [setup.toString(), read.toString()]);
  ok('[narrow] below the floor there is no column, and the link stays', narrow.hidden === true && narrow.back !== 'none' && narrow.pageLeft < 100, JSON.stringify(narrow));
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.waitForTimeout(200);
  const widened = await page.evaluate(() => document.getElementById('my-agents').hidden);
  ok('[narrow] widening the window brings it', widened === false);
  await page.close();
  await browser.close();

  if (problems.length) {
    for (const p of problems) console.error('  FAIL  ' + p);
    console.log('\n' + pass + ' passed, ' + problems.length + ' FAILED');
    process.exit(1);
  }
  console.log(pass + ' passed, problems: none');
})().catch((e) => { console.error(e); process.exit(1); });
