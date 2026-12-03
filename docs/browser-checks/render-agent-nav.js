// Browser-check-surface: d-nav-talk
'use strict';
/**
 * The agent page's left nav, on a screen (agent-page-nav, 2026-08-23).
 *
 * `node --test` can prove the seven sections exist in the markup and that each
 * box is inside the right one. It cannot prove that clicking a pill puts that
 * section on screen and takes the others off it, that the pill reads as "on",
 * or that the page still draws in both themes with the nav column beside it.
 * This can.
 *
 * ⚠️ THE SERVER RUNS IN THIS PROCESS WITH A FIXTURE FLEET, and every state root
 * is a temp dir. The board's reads come from `test-support/fleet`, which
 * replaces the pane source and the capture in `engine/status`, so nothing here
 * looks at the operator's live tmux. The check clicks nav pills and nothing
 * else: no Save, no Restart, no Remove.
 *
 * 🔑 VISIBILITY IS A RECTANGLE, NEVER `offsetParent`. A section that is
 * `display:none` has a zero rect; one that is on screen has height. The check
 * leads with a control: before anything is clicked, the six non-Talk sections
 * must measure zero, or "the clicked one is visible" proves nothing.
 *
 *   node docs/browser-checks/render-agent-nav.js            # headed
 *   HEADED=0 node docs/browser-checks/render-agent-nav.js   # headless
 *   SHOT_DIR=... to keep the screenshots somewhere.
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nav-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nav-workers-'));
// Sandboxed whole or the board refuses to start (#634): the four dirs and an inert tmux.
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nav-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nav-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-nav-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'nav-shots-'));
// #2916: SECTIONS is every MEASURABLE section (skills added, since it now shows alongside instr).
// PILLS is what the nav actually clicks -- memory folds under the 'model' pill and skills under
// 'instr', so neither has a pill of its own. GROUP maps a pill to the section(s) it reveals.
// #3500: Remove folded UNDER the Advanced (term) pill, so 'remove' is no longer a pill of its own;
// clicking Advanced now reveals both term and remove (as model+memory / instr+skills already did).
const SECTIONS = ['talk', 'model', 'memory', 'instr', 'skills', 'profile', 'term', 'remove'];
// #4550 (Josh, 2026-09-29): THREE pills. Profile reveals profile + instr + skills; AI Settings
// (model) reveals model + memory + term + remove.
const PILLS = ['talk', 'model', 'profile'];
const GROUP = { model: ['model', 'memory', 'term', 'remove'], profile: ['profile', 'instr', 'skills'] };
const groupOf = (k) => GROUP[k] || [k];
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([
    fleet.agent('april', { state: 'needs_you', displayName: 'April', role: 'a researcher' }),
    fleet.agent('mikey', { state: 'idle', displayName: 'Mikey', role: 'a bookkeeper' }),
    fleet.stranger('casey', { state: 'idle' }),
  ]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.waitForSelector('[data-agent="april"]', { timeout: 8000 });
      await page.click('[data-agent="april"]');
      await page.waitForSelector('#panel-detail:not([hidden])');
      await page.waitForTimeout(800);

      const rects = () => page.evaluate((keys) => {
        const out = {};
        for (const k of keys) {
          const el = document.querySelector('#panel-detail .dsec[data-sec="' + k + '"]');
          const r = el.getBoundingClientRect();
          out[k] = { h: r.height, hidden: el.hidden };
        }
        return out;
      }, SECTIONS);

      // Control: the landing is Talk and only Talk.
      let r = await rects();
      chk(r.talk.h > 0, `[${theme}] landing: Talk has height`, String(r.talk.h));
      chk(SECTIONS.filter((k) => k !== 'talk').every((k) => r[k].h === 0),
        `[${theme}] control: the other seven sections measure zero before any click`,
        JSON.stringify(Object.fromEntries(SECTIONS.map((k) => [k, r[k].h]))));

      // #3500: the DM box is the fixed label "Direct Message" (the agent's name is carried by the
      // DM header and the identity column); the Remove pill is gone (folded into Advanced), so it no
      // longer carries the name. The model button (Change & Restart) still names the agent.
      const names = await page.evaluate(() => ({
        talk: document.getElementById('d-nav-talk').textContent,
        removePill: !!document.querySelector('#d-nav button[data-go="remove"]'),
        go: document.getElementById('d-model-go').textContent,
      }));
      chk(names.talk === 'Direct Message', `[${theme}] the DM box reads "Direct Message"`, names.talk);
      chk(names.removePill === false, `[${theme}] there is no top-level Remove pill (folded into Advanced)`, String(names.removePill));
      chk(names.go === 'Change & Restart April', `[${theme}] the model button names the agent`, names.go);

      // The needs-you dot: April is asking a question, so Talk carries it.
      const dot = await page.evaluate(() => {
        const b = document.querySelector('#d-nav button[data-go="talk"]');
        return { attr: b.hasAttribute('data-dot'), drawn: getComputedStyle(b.querySelector('.dot')).display };
      });
      chk(dot.attr && dot.drawn === 'block', `[${theme}] the Talk pill carries the needs-you dot`, JSON.stringify(dot));

      // #4550: the pack is now a PAIR, Profile and AI Settings side by side (two equal columns, one
      // row), under the large Direct Message. What follows held for #3500's four-pack and still holds:
      // #3500 follow-up (Josh, 2026-09-24): the four-pack is a 2x2 of identical tiles whose
      // labels never wrap. A markup test sees none of it. At the normal nav width the pack must
      // resolve to TWO equal columns (a single-column regression drops it to one track); every
      // tile must be the EXACT same size (Josh's words) in both width and height -- `1fr 1fr` gives
      // equal widths and `grid-auto-rows: 1fr` forces the two rows equal, so a future asymmetric
      // tile cannot silently break it; and every label -- not only the bold active one #3045
      // checks -- must sit on one line inside its tile. Under `white-space: nowrap` a too-wide
      // label does not wrap, it truncates with an ellipsis, so scrollWidth > clientWidth is the
      // no-wrap guard.
      const pack = await page.evaluate(() => {
        const p = document.querySelector('#d-nav .dnav-pack');
        const tracks = getComputedStyle(p).gridTemplateColumns.trim().split(/\s+/).length;
        const btns = [...p.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
        const labs = [...p.querySelectorAll('.dnav-lab')].map((l) => ({ t: l.textContent, over: l.scrollWidth > l.clientWidth }));
        const sameSize = btns.every((b) => Math.abs(b.w - btns[0].w) <= 1 && Math.abs(b.h - btns[0].h) <= 1);
        const tops = [...p.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top));
        const gos = [...p.querySelectorAll('button')].map((b) => b.dataset.go);
        return { tracks, btns, labs, sameSize, oneRow: tops.length === 2 && Math.abs(tops[0] - tops[1]) <= 1, gos };
      });
      chk(pack.tracks === 2 && pack.oneRow && JSON.stringify(pack.gos) === '["profile","model"]',
        `[${theme}] #4550: Profile and AI Settings sit side by side (two equal columns, one row)`, JSON.stringify({ tracks: pack.tracks, oneRow: pack.oneRow, gos: pack.gos }));
      chk(pack.sameSize, `[${theme}] both pack tiles are the exact same size (width AND height)`, JSON.stringify(pack.btns));
      chk(pack.labs.every((x) => !x.over), `[${theme}] every pack label sits on one line, no truncation`, JSON.stringify(pack.labs));

      // The mouseover preview actually applies (Josh approved it 2026-09-24): a resting tile takes
      // the rule border and no wash; on hover the border becomes the bright gold (#4051) and a faint warm
      // wash appears. Asserting both CHANGE (not their exact rgb) guards the rule from being
      // dropped or mis-scoped without pinning a brittle colour string. Pointer parked afterward so
      // it does not perturb the pill measurements below.
      const hoverSel = '#d-nav button[data-go="profile"]';
      const rest = await page.evaluate((s) => { const cs = getComputedStyle(document.querySelector(s)); return { bc: cs.borderTopColor, bg: cs.backgroundColor }; }, hoverSel);
      await page.hover(hoverSel);
      await page.waitForTimeout(150);
      const hov = await page.evaluate((s) => { const cs = getComputedStyle(document.querySelector(s)); return { bc: cs.borderTopColor, bg: cs.backgroundColor }; }, hoverSel);
      chk(hov.bc !== rest.bc && hov.bg !== rest.bg, `[${theme}] hovering a pack tile applies the warm preview (border and wash both change)`, JSON.stringify({ rest, hov }));
      // #4051 (Josh, 2026-09-26): the hover and selected outlines are the bright gold of the Post
      // button, not the brown. Compared to the Post button's own computed fill on this page, so it
      // follows the token rather than a colour string; the resting tile is the control (not gold).
      const gold = await page.evaluate(() => {
        const post = document.getElementById('d-send');
        const on = document.querySelector('#d-nav button.on');
        const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        // For the record only (the owner chose this knowing it): the edge against the page background.
        const onBg = (a, b) => { const x = lum(a), y = lum(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
        return { post: post ? getComputedStyle(post).backgroundColor : null, on: on ? getComputedStyle(on).borderTopColor : null,
          edgeVsPageBg: on ? onBg(getComputedStyle(on).borderTopColor, getComputedStyle(document.body).backgroundColor) : null };
      });
      chk(!!gold.post && gold.on === gold.post, `[${theme}] #4051: the selected tile's outline is the Post button's bright gold`, JSON.stringify(gold));
      chk(hov.bc === gold.post, `[${theme}] #4051: the hover outline is the same bright gold`, JSON.stringify({ hover: hov.bc, post: gold.post }));
      chk(rest.bc !== gold.post, `[${theme}] #4051 CONTROL: a resting tile is not gold`, JSON.stringify({ rest: rest.bc }));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(50);

      for (const k of PILLS) {
        await page.click('#d-nav button[data-go="' + k + '"]');
        await page.waitForTimeout(150);
        r = await rects();
        // #2916 / #4550: the pill reveals its GROUP; everything else is 0.
        const grp = groupOf(k);
        const onlyThis = SECTIONS.every((j) => (grp.includes(j) ? r[j].h > 0 : r[j].h === 0));
        chk(onlyThis, `[${theme}] click ${k}: [${grp.join('+')}] on screen and nothing else`,
          JSON.stringify(Object.fromEntries(SECTIONS.map((j) => [j, r[j].h]))));
        const pill = await page.evaluate((key) => {
          const b = document.querySelector('#d-nav button[data-go="' + key + '"]');
          const on = [...document.querySelectorAll('#d-nav button.on')].map((x) => x.dataset.go);
          return { current: b.getAttribute('aria-current'), on, focus: document.activeElement && document.activeElement.dataset.sec };
        }, k);
        chk(pill.current === 'true' && pill.on.length === 1 && pill.on[0] === k,
          `[${theme}] click ${k}: exactly that pill is on and aria-current`, JSON.stringify(pill));
        // Focus lands on the group's FIRST section, which is the pill's own (grp[0] === k here).
        chk(pill.focus === grp[0], `[${theme}] click ${k}: focus moved into the section`, String(pill.focus));
        if (k === 'model') {
          // #3045: the pill is now .on, which is font-weight 600 (wider than the base 500) --
          // the widest render and the state the user is in on this section, so measure the fit
          // HERE, not at landing. oneLine: height matches a single-line pill (catches a word
          // wrap to two lines, the shipped defect). noOverflow: scrollWidth within clientWidth
          // -- a forward guard that a future longer label or narrower column, staying one line
          // under nowrap, would still be caught overrunning the 176px column rather than hiding.
          const fit = await page.evaluate(() => {
            const m = document.querySelector('#d-nav button[data-go="model"]');
            const ih = document.querySelector('#d-nav button[data-go="profile"]').getBoundingClientRect().height;   // #4550: its pair
            const mh = m.getBoundingClientRect().height;
            return { model: Math.round(mh), instr: Math.round(ih), weight: getComputedStyle(m).fontWeight,
              scrollW: m.scrollWidth, clientW: m.clientWidth,
              oneLine: Math.abs(mh - ih) <= 2, noOverflow: m.scrollWidth <= m.clientWidth };
          });
          chk(fit.oneLine && fit.noOverflow, `[${theme}] #3045 the active (bold) "AI Settings" pill is one line and not overflowing the column`, JSON.stringify(fit));
        }
        await page.screenshot({ path: path.join(OUT, `${theme}-${k}.png`), fullPage: false });
      }

      // Deep-link: openDetail(name, section) lands on that section. No caller
      // passes one yet (the stale-instructions mark is the candidate), so the
      // parameter is exercised here or nowhere.
      await page.evaluate(() => openDetail('april', 'instr'));
      await page.waitForTimeout(200);
      r = await rects();
      // #4550: a section reached by name opens its whole new group and lights the button it now lives
      // under: Instructions opens Profile's group (profile, instr, skills) with Profile lit.
      const litInstr = await page.evaluate(() => [...document.querySelectorAll('#d-nav button.on')].map((x) => x.dataset.go));
      chk(GROUP.profile.every((j) => r[j].h > 0) && SECTIONS.filter((j) => !GROUP.profile.includes(j)).every((j) => r[j].h === 0)
        && JSON.stringify(litInstr) === '["profile"]',
        `[${theme}] openDetail(name, 'instr') opens Profile's group with Profile lit`, JSON.stringify({ lit: litInstr, h: Object.fromEntries(SECTIONS.map((j) => [j, r[j].h])) }));
      // Reading order inside Profile's group: the profile block, then Instructions, then Skills (Josh's list).
      const order = await page.evaluate(() => ['profile', 'instr', 'skills'].map((k) => document.querySelector('#panel-detail .dsec[data-sec="' + k + '"]').getBoundingClientRect().top));
      chk(order[0] < order[1] && order[1] < order[2], `[${theme}] #4550: Profile's group reads profile, then Instructions, then Skills`, JSON.stringify(order));
      await page.evaluate(() => openDetail('april', 'remove'));
      await page.waitForTimeout(200);
      r = await rects();
      const litRem = await page.evaluate(() => [...document.querySelectorAll('#d-nav button.on')].map((x) => x.dataset.go));
      chk(GROUP.model.every((j) => r[j].h > 0) && JSON.stringify(litRem) === '["model"]',
        `[${theme}] openDetail(name, 'remove') opens AI Settings' group with AI Settings lit`, JSON.stringify({ lit: litRem, h: Object.fromEntries(SECTIONS.map((j) => [j, r[j].h])) }));
      /* #4550 review: the Skills list loads whenever Profile opens, so a slow answer for one agent must
         never paint another's page (its Remove buttons would aim at the first agent). April's answer
         is held until Casey's Profile has opened and painted, then released. */
      {
        let release; const gate = new Promise((res) => { release = res; });
        const aprilSkills = '**/api/agent/april/skills';
        /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
           its late rejection is caught instead of crashing the check after it passed. */
        await page.route(aprilSkills, async (route) => {
          try {
            await gate; await route.fulfill({ status: 200, contentType: 'application/json',
              body: JSON.stringify({ ok: true, skills: [{ name: 'APRIL-ONLY-SKILL', key: 'april-only-skill' }] }) });
          } catch { await route.abort().catch(() => {}); }
        });
        await page.evaluate(() => openDetail('april', 'profile'));
        await page.waitForTimeout(150);
        await page.evaluate(() => openDetail('casey', 'profile'));
        await page.waitForTimeout(700);
        release();
        await page.waitForTimeout(500);
        const late = await page.evaluate(() => ({ who: CURRENT && CURRENT.sessionName, list: document.getElementById('d-skills-list').textContent }));
        chk(late.who === 'casey' && !late.list.includes('APRIL-ONLY-SKILL'), `[${theme}] a slow Skills answer for April paints nothing on Casey's page`, JSON.stringify(late));
        /* The same, when the switch lands on Talk: nothing loads for Casey then. Two guards each refuse
           April's pending answer (the open's new ticket, and skillsListIsFor); this fails only if both go. */
        let release2; const gate2 = new Promise((res) => { release2 = res; });
        await page.unroute(aprilSkills);
        await page.route(aprilSkills, async (route) => {
          try {
            await gate2; await route.fulfill({ status: 200, contentType: 'application/json',
              body: JSON.stringify({ ok: true, skills: [{ name: 'APRIL-ONLY-SKILL', key: 'april-only-skill' }] }) });
          } catch { await route.abort().catch(() => {}); }
        });
        await page.evaluate(() => openDetail('april', 'profile'));
        await page.waitForTimeout(150);
        await page.evaluate(() => openDetail('casey'));
        await page.waitForTimeout(200);
        release2();
        await page.waitForTimeout(500);
        const late2 = await page.evaluate(() => ({ who: CURRENT && CURRENT.sessionName, list: document.getElementById('d-skills-list').textContent }));
        chk(late2.who === 'casey' && !late2.list.includes('APRIL-ONLY-SKILL'), `[${theme}] a slow Skills answer for April paints nothing on Casey's page when it opens on Talk`, JSON.stringify(late2));
        await page.unroute(aprilSkills);
        /* And a slow Remove: April's DELETE answers after the person has moved to Casey's Profile. Its
           reload (and its message) must not land there either. */
        let release3; const gate3 = new Promise((res) => { release3 = res; });
        const oneSkill = JSON.stringify({ ok: true, skills: [{ name: 'APRIL-ONLY-SKILL', key: 'april-only-skill' }] });
        await page.route(aprilSkills, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: oneSkill }));
        // The DELETE FAILS: the error branch is the one that writes into the page (its message, the button).
        await page.route(aprilSkills + '/*', async (route) => {
          try {
            await gate3; await route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"because":"APRIL-REMOVE-FAILED"}' });
          } catch { await route.abort().catch(() => {}); }
        });
        await page.evaluate(() => openDetail('april', 'profile'));
        await page.waitForSelector('#d-skills-list .skillrm', { timeout: 5000 });
        await page.click('#d-skills-list .skillrm');
        await page.click('#d-skills-list .skillrm');   // the second click is the consent
        await page.waitForTimeout(150);
        await page.evaluate(() => openDetail('casey', 'profile'));
        await page.waitForTimeout(700);
        release3();
        await page.waitForTimeout(700);
        const late3 = await page.evaluate(() => ({ who: CURRENT && CURRENT.sessionName, list: document.getElementById('d-skills-list').textContent,
          msg: document.getElementById('d-skills-msg').textContent }));
        chk(late3.who === 'casey' && !late3.list.includes('APRIL-ONLY-SKILL') && !/APRIL-REMOVE-FAILED/i.test(late3.msg),
          `[${theme}] a slow, failed Remove on April's page writes nothing onto Casey's page`, JSON.stringify(late3));
        await page.unroute(aprilSkills + '/*');
        /* And a slow Add: April's POST answers after the person has moved to Casey's Profile. Nothing it
           writes (its "Adding…", its "Added. April…") may be left on Casey's page, nor April's draft. */
        let release4; const gate4 = new Promise((res) => { release4 = res; });
        await page.route(aprilSkills, async (route) => {
          try {
            if (route.request().method() !== 'POST') return await route.fulfill({ status: 200, contentType: 'application/json', body: oneSkill });
            await gate4; await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
          } catch { await route.abort().catch(() => {}); }
        });
        await page.evaluate(() => openDetail('april', 'profile'));
        await page.waitForTimeout(300);
        await page.fill('#d-skill-name', 'april-draft');
        await page.fill('#d-skill-body', 'A skill for April only.');
        await page.click('#d-skill-add');
        await page.waitForTimeout(150);
        await page.evaluate(() => openDetail('casey', 'profile'));
        await page.waitForTimeout(500);
        release4();
        await page.waitForTimeout(600);
        const late4 = await page.evaluate(() => ({ who: CURRENT && CURRENT.sessionName, add: document.getElementById('d-skill-add-msg').textContent,
          name: document.getElementById('d-skill-name').value, list: document.getElementById('d-skills-list').textContent }));
        chk(late4.who === 'casey' && late4.add === '' && late4.name === '' && !late4.list.includes('APRIL-ONLY-SKILL'),
          `[${theme}] a slow Add on April's page leaves nothing on Casey's page (no "Adding", no April sentence, no draft)`, JSON.stringify(late4));
        await page.unroute(aprilSkills);
        await page.evaluate(() => openDetail('april'));
        await page.waitForTimeout(300);
      }
      await page.evaluate(() => openDetail('april', 'no-such-section'));
      await page.waitForTimeout(100);
      r = await rects();
      chk(r.talk.h > 0, `[${theme}] an unknown section falls back to Talk`, String(r.talk.h));
      // Capture count: opening on Talk must not capture; arriving at Terminal
      // captures once; a deep-link to Terminal captures once, not twice.
      await page.evaluate(() => {
        window.__caps = 0;
        const f = window.fetch;
        window.fetch = function (u, o) { if (String(u).includes('/window')) window.__caps += 1; return f.call(this, u, o); };
      });
      // Read straight after the call: the capture's fetch fires synchronously
      // on these paths, and a longer wait lets the five-second tick's own
      // (correct) capture land in the count and read as a double.
      let caps = await page.evaluate(() => { window.__caps = 0; openDetail('april'); return window.__caps; });
      chk(caps === 0, `[${theme}] opening on Talk captures no window`, String(caps));
      caps = await page.evaluate(() => { window.__caps = 0; detailGo('term'); return window.__caps; });
      chk(caps === 1, `[${theme}] arriving at Terminal captures once`, String(caps));
      caps = await page.evaluate(() => { window.__caps = 0; openDetail('april', 'term'); return window.__caps; });
      chk(caps === 1, `[${theme}] a deep-link to Terminal captures once, not twice`, String(caps));
      await page.waitForTimeout(300);

      // The terminal box is no longer gated by Engineering mode on this page.
      await page.click('#d-nav button[data-go="model"]');   // #4550: the Terminal section is under AI Settings
      await page.waitForTimeout(300);
      const term = await page.evaluate(() => ({
        box: document.getElementById('d-window-box').hidden,
        pre: document.getElementById('d-window').hidden,
        msg: document.getElementById('d-window-msg').hidden,
        cap: getComputedStyle(document.getElementById('d-window')).maxHeight,
      }));
      // A capture, not a sentence: the refusal-in-words arm also shows the
      // box, so `box.hidden === false` alone would pass a revived gate.
      chk(term.box === false && term.pre === false && term.msg === true,
        `[${theme}] the window box shows a capture with Engineering mode off`, JSON.stringify(term));
      // #2012: the window fills the page height now (max-height: calc(100vh - 220px)),
      // not the old fixed 560px. At this check's 950px-tall viewport that resolves to
      // ~730px; assert it is viewport-relative (past the old 560 cap, the control) and
      // still a cap that leaves chrome room (under the full viewport height).
      {
        const cap = parseFloat(term.cap);
        chk(Number.isFinite(cap) && cap > 560 && cap < 950,
          `[${theme}] the window fills the page height (#2012), past the old 560px cap`, term.cap);
      }

      // kosmos#9608 2b: a phone is narrow AND touch. At 420 px with a mouse this page is a narrow desktop window: the rail
      // stays (the nav beside the section) and nothing overflows.
      // NARROW_MOUSE (kosmos#9783): no touch on purpose, the mouse contrast to the touch arm below it.
      await page.setViewportSize({ width: 420, height: 900 });
      await page.waitForTimeout(300);
      const desk = await page.evaluate(() => {
        const nav = document.getElementById('d-nav').getBoundingClientRect();
        const sec = document.querySelector('#panel-detail .dsec:not([hidden])').getBoundingClientRect();
        return { navRight: nav.right, secLeft: sec.left, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      chk(desk.navRight <= desk.secLeft + 1, `[${theme}] at 420px with a mouse the nav is the rail beside the section (kosmos#9608)`, JSON.stringify(desk));
      chk(!desk.overflow, `[${theme}] at 420px with a mouse the page does not scroll sideways`);

      // Narrow on a phone (touch): the nav becomes a row above the content, and nothing overflows.
      const phone = await browser.newPage({ viewport: { width: 420, height: 900 }, colorScheme: theme, hasTouch: true });
      phone.on('pageerror', (e) => errs.push(e.message));
      await phone.goto(URL, { waitUntil: 'networkidle' });
      if (await phone.$('#firstrun:not([hidden])')) { await phone.keyboard.press('Escape'); await phone.waitForTimeout(400); }
      await phone.waitForSelector('[data-agent="april"]', { timeout: 8000 });
      await phone.click('[data-agent="april"]');
      await phone.waitForSelector('#panel-detail:not([hidden])');
      await phone.waitForTimeout(800);
      // The same section the arm above measured on the wide page (Terminal, under AI Settings): in Talk the phone's chat
      // shell folds the nav pack into the row on purpose (display: contents, #718), so Talk is not this arm's subject.
      await phone.evaluate(() => detailGo('term'));
      await phone.waitForTimeout(300);
      const narrow = await phone.evaluate(() => {
        const nav = document.getElementById('d-nav').getBoundingClientRect();
        const sec = document.querySelector('#panel-detail .dsec:not([hidden])').getBoundingClientRect();
        const packEl = document.querySelector('#d-nav .dnav-pack');
        const packDisplay = getComputedStyle(packEl).display;
        const packTracks = getComputedStyle(packEl).gridTemplateColumns.trim().split(/\s+/).length;
        return { navBottom: nav.bottom, secTop: sec.top, packDisplay, packTracks, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      chk(narrow.navBottom <= narrow.secTop + 1, `[${theme}] on a 420px phone the nav sits above the section`, JSON.stringify(narrow));
      chk(!narrow.overflow, `[${theme}] on a 420px phone the page does not scroll sideways`);
      // #4550 (Josh: "two side-by-side buttons"): the pair stays side by side when the panel reflows
      // narrow (the #3500 four-pack dropped to one column here; two tiles fit). Still a GRID with two
      // tracks, not flex (which computes gridTemplateColumns:"none").
      chk(narrow.packDisplay === 'grid' && narrow.packTracks === 2, `[${theme}] on a 420px phone Profile and AI Settings are still side by side`, 'display=' + narrow.packDisplay + ' tracks=' + narrow.packTracks);
      await phone.screenshot({ path: path.join(OUT, `${theme}-narrow.png`), fullPage: false });
      await phone.close();

      // An agent Kosmos cannot tie to its name has no window box; the Terminal
      // pill must still open onto a sentence, never onto nothing.
      await page.setViewportSize({ width: 1400, height: 950 });
      await page.$eval('#detail-back', (b) => b.click());
      await page.waitForSelector('[data-agent="casey"]', { timeout: 8000 });
      await page.click('[data-agent="casey"]');
      await page.waitForSelector('#panel-detail:not([hidden])');
      await page.waitForTimeout(600);
      await page.click('#d-nav button[data-go="model"]');   // #4550: the Terminal section is under AI Settings
      await page.waitForTimeout(200);
      const untied = await page.evaluate(() => ({
        box: document.getElementById('d-window-box').hidden,
        empty: document.getElementById('d-term-empty').getBoundingClientRect().height,
        sec: document.querySelector('#panel-detail .dsec[data-sec="term"]').getBoundingClientRect().height,
      }));
      const reading = await page.evaluate(() => document.getElementById('d-term-reading').getBoundingClientRect().height);
      chk(reading === 0, `[${theme}] the untied agent is not told its window is being read`, String(reading));
      chk(untied.box === true, `[${theme}] control: the untied agent has no window box`, JSON.stringify(untied));
      chk(untied.empty > 0 && untied.sec > 0, `[${theme}] the untied agent's Terminal section says why it is empty`, JSON.stringify(untied));
      await page.screenshot({ path: path.join(OUT, `${theme}-term-untied.png`), fullPage: false });

      chk(errs.length === 0, `[${theme}] no page errors`, errs.join(' | '));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
    fleet.restore();
  }
  console.log('screenshots: ' + OUT);
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
