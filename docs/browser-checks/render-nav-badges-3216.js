/**
 * #3216: red unread-count badges on the Agents and Projects nav tabs.
 *
 * Josh (6.74, from an investor meeting): a red notification-count badge next to the Agents and
 * Projects nav items. The counts already exist in app state, so this is a render on existing data:
 *   - Agents tab  = dmTotal, the fleet sum of a.dmUnread computed in tick() (same total the
 *                   #st-dm summary tile shows), so the tab and the tile cannot disagree.
 *   - Projects tab = counts.projectsUnread, the server's always-polled raw unread sum over active
 *                    projects. The open room excludes itself via /seen (pjMarkSeen on open), so the
 *                    badge stays live cross-tab from one source, with no client subtraction/drift.
 * Both hide at zero and cap at 99+, via setNavBadge().
 *
 * HERMETIC (file://): asserts (a) the badge elements exist on both tabs, (b) the setNavBadge render
 * contract (shows the count / hidden at zero / 99+ cap / null hidden / the shared red), and (c) the
 * two data wirings by source, because seeding real per-agent dmUnread and per-project unread
 * end-to-end (they are engine-derived from the DM and room message stores) is not reproducible in a
 * hermetic render. The source arms catch a regression that unwires either badge from its count.
 *   HEADED=0 NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-nav-badges-3216.js
 */
// Browser-check-surface: navbadge
const nodePath = require('path');
const fs = require('fs');
const ROOT = nodePath.resolve(__dirname, '..', '..');
const PAGE = 'file://' + nodePath.join(ROOT, 'web', 'index.html');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { console.error('playwright not found; NODE_PATH=$HOME/work/pw-runtime/node_modules'); process.exit(2); }

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra !== undefined ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, colorScheme: 'light' });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => { window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); });
    await page.goto(PAGE);

    const out = await page.evaluate(() => {
      if (typeof setNavBadge !== 'function') return { error: 'setNavBadge is not a function (renamed? re-anchor)' };
      const a = document.getElementById('nav-badge-agents');
      const p = document.getElementById('nav-badge-projects');
      const r = { onAgentsTab: !!(a && a.closest('.tab') && a.closest('.tab').dataset.tab === 'agents'),
                  onProjectsTab: !!(p && p.closest('.tab') && p.closest('.tab').dataset.tab === 'projects') };
      setNavBadge('nav-badge-agents', 0); r.zeroHidden = a.hidden === true && getComputedStyle(a).display === 'none';
      setNavBadge('nav-badge-agents', 7); const cs = getComputedStyle(a);
      r.showsCount = a.textContent === '7' && a.hidden === false && cs.display !== 'none';
      r.red = cs.backgroundColor; r.ink = cs.color;
      /* geometry (measured, not asserted): the shown badge must have real size and stay inside the
         viewport. NB do NOT check "within its tab" -- the tab is inline-flex and GROWS to contain
         the badge, so a 9999px badge still "fits" it (vacuous). The viewport is the container that
         does NOT grow, so it is what actually catches an oversized/mis-laid badge overflowing the
         nav (h-scroll) or dropping below the row. Bounds checked both axes against innerWidth/Height. */
      const br = a.getBoundingClientRect();
      r.geo = { bw: Math.round(br.width), bh: Math.round(br.height),
                inViewport: br.right <= window.innerWidth + 1 && br.left >= -1
                            && br.bottom <= window.innerHeight + 1 && br.top >= -1 };
      setNavBadge('nav-badge-agents', 150); r.cap = a.textContent;
      setNavBadge('nav-badge-agents', null); r.nullHidden = a.hidden === true;
      setNavBadge('nav-badge-projects', 3); r.projShows = p.textContent === '3' && p.hidden === false;
      return r;
    });

    const parse = (s) => (String(s).match(/\d+/g) || []).map(Number);
    if (out.error) { chk(false, out.error); }
    else {
      chk(out.onAgentsTab, 'the Agents tab carries a nav badge span', String(out.onAgentsTab));
      chk(out.onProjectsTab, 'the Projects tab carries a nav badge span', String(out.onProjectsTab));
      chk(out.zeroHidden, 'a zero count hides the badge (display:none)', String(out.zeroHidden));
      chk(out.showsCount, 'a positive count shows the badge with the number', String(out.showsCount));
      chk(out.geo.bw > 0 && out.geo.bh > 0 && out.geo.inViewport, 'the shown badge has real size and stays within the viewport (no overflow of the nav row)', JSON.stringify(out.geo));
      chk(out.projShows, 'the Projects badge shows its count too', String(out.projShows));
      const rgb = parse(out.red);
      chk(rgb[0] === 179 && rgb[1] === 38 && rgb[2] === 30, 'the badge is the shared unread red (#b3261e)', out.red);
      chk(out.ink === 'rgb(255, 255, 255)', 'the count is white', out.ink);
      chk(out.cap === '99+', 'a count over 99 caps at 99+', out.cap);
      chk(out.nullHidden, 'a null/unknown count hides the badge (never a guessed zero)', String(out.nullHidden));
    }

    /* dark mode: the badge must swap to the family colour (#ff8c82 / #0c0d0f) like .dmbadge; a
       light-only badge silently disagrees with every other unread surface in dark mode (this
       repo's documented "light mode hides a whole class"). The diff added TWO dark rules, so test
       BOTH: (1) the explicit toggle :root[data-theme="dark"] .navbadge, and (2) the OS/browser
       auto-detect @media (prefers-color-scheme: dark) :root:not([data-theme="light"]) .navbadge --
       a defect confined to the @media rule ships green if only the toggle path is exercised. */
    const dToggle = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      setNavBadge('nav-badge-agents', 4);
      const cs = getComputedStyle(document.getElementById('nav-badge-agents'));
      const r = { bg: cs.backgroundColor, ink: cs.color };
      document.documentElement.removeAttribute('data-theme');
      return r;
    });
    let tg = parse(dToggle.bg);
    chk(tg[0] === 255 && tg[1] === 140 && tg[2] === 130, 'dark via [data-theme=dark]: badge swaps to the family red (#ff8c82)', dToggle.bg);
    chk(dToggle.ink === 'rgb(12, 13, 15)', 'dark via [data-theme=dark]: count ink is the family dark ink (#0c0d0f)', dToggle.ink);

    const darkPage = await browser.newPage({ viewport: { width: 1000, height: 800 }, colorScheme: 'dark' });
    darkPage.on('pageerror', (e) => errs.push(e.message));
    await darkPage.addInitScript(() => { window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); });
    await darkPage.goto(PAGE);
    const dMedia = await darkPage.evaluate(() => {
      setNavBadge('nav-badge-agents', 4);
      const cs = getComputedStyle(document.getElementById('nav-badge-agents'));
      return { bg: cs.backgroundColor, ink: cs.color };
    });
    await darkPage.close();
    let md = parse(dMedia.bg);
    chk(md[0] === 255 && md[1] === 140 && md[2] === 130, 'dark via @media prefers-color-scheme: badge swaps to the family red (#ff8c82)', dMedia.bg);
    chk(dMedia.ink === 'rgb(12, 13, 15)', 'dark via @media prefers-color-scheme: count ink is the family dark ink (#0c0d0f)', dMedia.ink);

    /* kosmos#9741 (Josh 12-02): a badge must not move its tab's label. The badge's box made its tab's line taller, so a
       badged "Projects" sat about 1.5px above Agents and Tasks. Measured as each label's text box (a Range over the label's
       own text node; one font, so equal bottoms are equal baselines), with Tasks shown, a Projects badge of 0, 9 and 99+,
       light and dark, both looks, two row widths, and the narrow burger menu (where the tabs are a column, so each label
       is compared with its own tab's top). In the row the bug shows as a label off the line; in the menu column it
       shows as a badged tab taller than the rest (42.9px against 40), so every arm also holds each tab's height to its
       no-badge height. Badge 0 is hidden, so it re-measures the control (the hidden-at-zero contract); 'both' is the
       case people see, Agents 9 and Projects 99+ at once. The CONTROL is the same measure with no badge. */
    for (const look of ['', 'new']) for (const scheme of ['light', 'dark']) for (const w of [1440, 1000, 700]) {
      const bp = await browser.newPage({ viewport: { width: w, height: 800 }, colorScheme: scheme });
      bp.on('pageerror', (e) => errs.push(e.message));
      await bp.addInitScript(() => { window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); });
      await bp.goto(PAGE);
      const m = await bp.evaluate(([look, w]) => {
        if (look) document.documentElement.dataset.look = look;
        const nav = document.getElementById('tabs');
        const tasks = nav.querySelector('.tab[data-tab="tasks"]'); if (tasks) tasks.hidden = false;
        const burger = document.querySelector('.apphead .burger');
        if (w < 900 && burger) { burger.click(); }
        const measure = () => [...nav.querySelectorAll('.tab')].filter((t) => !t.hidden).map((t) => {
          const tn = [...t.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim());
          const rg = document.createRange(); rg.selectNodeContents(tn);
          const tr = rg.getBoundingClientRect(), bx = t.getBoundingClientRect();
          return { tab: t.dataset.tab, bottom: tr.bottom, inTab: tr.bottom - bx.top, h: bx.height };
        });
        const out = { column: getComputedStyle(nav).flexDirection === 'column' };
        for (const n of [null, 0, 9, 100]) { setNavBadge('nav-badge-projects', n); setNavBadge('nav-badge-agents', null); out[String(n)] = measure(); }
        setNavBadge('nav-badge-projects', 100); setNavBadge('nav-badge-agents', 9); out.both = measure();
        return out;
      }, [look, w]);
      await bp.close();
      const where = (look || 'default') + ' look, ' + scheme + ', ' + w + 'px' + (m.column ? ' (menu open)' : '');
      const key = m.column ? 'inTab' : 'bottom';
      const ctl = m['null'];
      chk(ctl.length === 3, '#9741 ' + where + ': all three tabs are measured (Agents, Projects, Tasks)', ctl.map((t) => t.tab).join(','));
      /* A closed menu (a burger click that missed) measures zero-size boxes, and zeros agree with zeros: so the layout
         must be the one this width expects, and every label must be drawn. */
      chk(m.column === (w < 900) && ['null', '0', '9', '100', 'both'].every((n) => m[n].every((t) => t.h > 0 && t.bottom > 0)),
        '#9741 ' + where + ': the tabs are laid out ' + (w < 900 ? 'as the open menu column' : 'as the header row') + ' and every label is drawn',
        'column ' + m.column + ', heights ' + ctl.map((t) => t.h.toFixed(1)).join('/'));
      for (const n of ['0', '9', '100', 'both']) {
        const row = m[n];
        const spread = Math.max(...row.map((t) => t[key])) - Math.min(...row.map((t) => t[key]));
        const moved = Math.max(...row.map((t, i) => Math.abs(t[key] - ctl[i][key])));
        const grew = Math.max(...row.map((t, i) => Math.abs(t.h - ctl[i].h)));
        const what = n === 'both' ? 'Agents badge 9 and Projects badge 99+' : 'Projects badge ' + (n === '100' ? '99+' : n);
        chk(spread < 0.5 && moved < 0.5 && grew < 0.5,
          '#9741 ' + where + ', ' + what + ': every label sits on one baseline and every tab keeps its height, as with no badge',
          row.map((t) => t.tab + ' ' + t[key].toFixed(2) + ' h' + t.h.toFixed(1)).join(' / ') + ' (no badge ' + ctl.map((t) => t[key].toFixed(2) + ' h' + t.h.toFixed(1)).join(' / ') + ')');
      }
    }

    /* (c) data wiring, by source: seeding real dmUnread/p.unread hermetically is not feasible. */
    const src = fs.readFileSync(nodePath.join(ROOT, 'web', 'index.html'), 'utf8');
    chk(/setNavBadge\('nav-badge-agents',\s*dmTotal\)/.test(src), 'the Agents badge is wired to the fleet dmTotal (tick), the same total as the #st-dm tile');
    chk(/setNavBadge\('nav-badge-projects',\s*Math\.max\(0,\s*\(Number\(c\.projectsUnread\)\s*\|\|\s*0\)\s*-\s*openUnread\)\)/.test(src), 'the Projects badge is set in tick() from the always-polled counts.projectsUnread minus the open room (live cross-tab)');
    chk(/const openProj = PJ_CURRENT \? pjById\(PJ_CURRENT\) : null;/.test(src) && /const openUnread = \(openProj && !openProj\.archived(?: && pjNotifyLevel\(openProj\) === 'all')?\) \?/.test(src), 'the open ACTIVE room is subtracted (option i, agreed w/ Angel: prevents the reading-a-room over-count glitch; archived open project not subtracted)');
    /* kosmos#7210: a project on Mentions only or Muted is left out of the server's projectsUnread, so its open room is
       not subtracted either (else the badge would under-count by that room's unread). */
    chk(/const openUnread = \(openProj && !openProj\.archived && pjNotifyLevel\(openProj\) === 'all'\) \?/.test(src), '#7210: the open room is subtracted only when its project is on All (the server total leaves a quiet project out)');
    chk(!/setNavBadge\('nav-badge-projects', pjDmTotal\)/.test(src), 'the stale paintProjects-based Projects badge is removed (no visibility-gated freeze)');

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
