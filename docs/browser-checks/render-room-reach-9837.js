'use strict';
// Browser-check-surface: pj-reach pjreach pjreach-list pjreach-line pjreach-note pjreach-chev pjReachHtml pjReachSentence pjReachPaint pjReachLoad pjReachDue PJ_REACH
/* kosmos#9837 (a user's feedback): a person asked a room for work in a tool no member was connected to, and nothing
 * in the room said so. The project page now carries "What this room can reach" under the members, from
 * GET /api/project/<id>/overview. This drives the shipped loader and painter in the real page, with that route
 * answered by the test:
 *   - a room where exactly one member's Claude folder loads a connector, or has found a service working, names that
 *     member for it, and nobody else;
 *   - CONTROL: a room where nothing is connected says so;
 *   - a board that sends no connections (an older one) shows no section at all;
 *   - an answer that arrives after the person has gone to another project is not painted there;
 *   - the section stays as the person left it (open) across a repaint, and nothing overflows at phone width.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-room-reach-9837.js
 *      (HEADED=0 on a machine with no console session)
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { isFilePageNoise } = require('./lib-file-console.js');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

// WCAG contrast of an ink (which may be translucent) on an opaque ground, from two computed rgb()/rgba() strings.
function contrast(ink, ground) {
  const nums = (c) => (String(c).match(/[\d.]+/g) || []).map(Number);
  const i = nums(ink); const g = nums(ground);
  if (i.length < 3 || g.length < 3) return 0;
  const al = i.length > 3 ? i[3] : 1;
  const mix = [0, 1, 2].map((k) => i[k] * al + g[k] * (1 - al));
  const lum = (c) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const a = lum(mix); const b = lum(g.slice(0, 3));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const member = (name, plugins, found, why, loads) => ({ name, sessionName: name.toLowerCase(), connections: { plugins, found, ...(why ? { why } : {}), ...(loads ? { loads } : {}) } });
const ANSWERS = {
  one: { project: { id: 'k', connections: { computer: ['GitHub'], unsure: ['Vercel'] }, members: [
    member('Mira', 'yes', ['Trello'], null, []), member('Noor', 'no', [], 'account', ['notion']), member('Odo', 'na', [])] } },
  none: { project: { id: 'k', connections: { computer: [], unsure: [] }, members: [member('Mira', 'unknown', []), member('Noor', 'unknown', [])] } },
  older: { project: { id: 'k', members: [{ name: 'Mira', sessionName: 'mira' }] } },
};

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0', ignoreDefaultArgs: ['--hide-scrollbars'] });
  for (const size of [{ w: 1280, h: 900, name: 'desktop' }, { w: 393, h: 852, name: 'phone' }]) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, colorScheme: theme });
      const t = `[${size.name} ${theme}]`;
      page.on('pageerror', (e) => problems.push(`${t} pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const x = m.text();
        if (isFilePageNoise(x)) return;
        problems.push(`${t} console: ${x}`);
      });
      await page.addInitScript((answers) => {
        window.setInterval = () => 0;
        window.__asked9837 = [];
        window.__answer9837 = 'one';
        window.__hold9837 = null;   // when set, the overview answer waits for __release9837()
        const real = window.fetch;
        window.fetch = function (url, opt) {
          const u = String(url);
          const m = u.match(/^\/api\/project\/([^/]+)\/overview$/);
          if (!m) return real ? real.apply(this, arguments) : Promise.reject(new Error('no fetch'));
          window.__asked9837.push(decodeURIComponent(m[1]));
          const body = answers[window.__answer9837];
          const res = { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) };
          if (!window.__hold9837) return Promise.resolve(res);
          return new Promise((resolve) => { window.__release9837 = () => resolve(res); });
        };
        window.__setup9837 = function (id) {
          const mk = (pid, name) => ({ id: pid, name, parent: null, parentName: null, parentArchived: false, archived: false, summary: {},
            agents: [{ sessionName: 'mira' }, { sessionName: 'noor' }, { sessionName: 'odo' }], description: '', unread: 0 });
          PROJECTS = [mk('k', 'Kosmos'), mk('z', 'Zephyr')];
          PJ_SORT = 'az';
          const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
          const a = (s) => ({ sessionName: s, name: s, role: '', running: false, state: 'stopped', context: null });
          LAST = [a('mira'), a('noor'), a('odo')];
          PJ_REACH = null;
          PJ_CURRENT = id;
          showTab('projects');
          pjView('one');
          paintOneProject();
        };
        window.__read9837 = function () {
          const el = document.getElementById('pj-reach');
          const d = el.querySelector('details');
          const box = el.getBoundingClientRect();
          return {
            html: el.innerHTML,
            shown: getComputedStyle(el).display !== 'none' && box.height > 0,
            open: !!(d && d.open),
            summary: d ? d.querySelector('summary').textContent : null,
            hints: [...el.querySelectorAll('.pjreach-line')].map((x) => x.textContent),
            notes: [...el.querySelectorAll('.pjreach-note')].map((x) => x.textContent),
            noteSize: (() => { const n = el.querySelector('.pjreach-note'); const l = el.querySelector('.pjreach-line'); return n && l ? [parseFloat(getComputedStyle(n).fontSize), parseFloat(getComputedStyle(l).fontSize)] : null; })(),
            noteInk: (() => { const n = el.querySelector('.pjreach-note'); if (!n) return null; let g = n; let bg = null; while (g && !bg) { const c = getComputedStyle(g).backgroundColor; const m = c.match(/[\d.]+/g) || []; if (m.length >= 3 && (m.length === 3 || Number(m[3]) === 1)) bg = c; g = g.parentElement; } return { ink: getComputedStyle(n).color, ground: bg }; })(),
            summaryW: d ? Math.round(d.querySelector('summary').getBoundingClientRect().width) : 0,
            boxW: Math.round(box.width),
            rows: [...el.querySelectorAll('.pjreach-list li')].map((x) => x.textContent),
            mark: (() => { const c = d && d.querySelector('summary .pjreach-chev'); if (!c) return null; const b = c.getBoundingClientRect(); const t = getComputedStyle(c).transform; return { size: Math.round(b.width), text: Math.round(parseFloat(getComputedStyle(d.querySelector('summary')).fontSize)), turned: t !== 'none' && !/^matrix\(1, 0, 0, 1,/.test(t) }; })(),
            summaryH: d ? Math.round(d.querySelector('summary').getBoundingClientRect().height) : 0,
            over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            wider: [...el.querySelectorAll('*')].filter((x) => x.scrollWidth > x.clientWidth + 1).length,
            after: el.previousElementSibling && el.previousElementSibling.id,
          };
        };
      }, ANSWERS);

      // 1) One member has found a service working: the list names that member for it, and nobody else.
      await page.goto(PAGE);
      await page.evaluate(() => window.__setup9837('k'));
      await page.waitForFunction(() => !!document.querySelector('#pj-reach details'));
      const closed = await page.evaluate(() => window.__read9837());
      ok(t + ' the section sits straight under the members', closed.after === 'pj-one-agents', String(closed.after));
      ok(t + ' it is shown, and closed until the person opens it', closed.shown && closed.open === false && closed.summary === 'What this room can reach', JSON.stringify({ shown: closed.shown, open: closed.open, summary: closed.summary }));
      ok(t + ' its line is tall enough to press (44px)', closed.summaryH >= 44, String(closed.summaryH));
      ok(t + ' its line carries the chevron, at the text size, not turned while closed', !!closed.mark && closed.mark.turned === false && Math.abs(closed.mark.size - closed.mark.text) <= 1, JSON.stringify(closed.mark));
      ok(t + ' the whole line is the press target, as wide as the section', closed.summaryW >= closed.boxW - 1, JSON.stringify({ line: closed.summaryW, box: closed.boxW }));
      await page.click('#pj-reach summary');
      const one = await page.evaluate(() => window.__read9837());
      const withTrello = one.rows.filter((r) => /Trello/.test(r));
      ok(t + ' exactly one member is named for the service only it found working', withTrello.length === 1 && /^Mira: /.test(withTrello[0]) && /Found working: Trello\.$/.test(withTrello[0]), JSON.stringify(one.rows));
      ok(t + ' every member has a line', one.rows.length === 3 && /^Noor: your Claude and Codex plugins do not reach it \(separate account\)\. Loads notion\.$/.test(one.rows[1]) && /^Odo: another AI, which does not load/.test(one.rows[2]), JSON.stringify(one.rows));
      const withNotion = one.rows.filter((r) => /notion/.test(r));
      ok(t + ' exactly one member is named for the connector only its Claude folder loads', withNotion.length === 1 && /^Noor: /.test(withNotion[0]), JSON.stringify(one.rows));
      ok(t + ' a member whose folder loads nothing says so, and one Kosmos cannot read says nothing of it', /Loads no plugin or connector\./.test(one.rows[0]) && !/Loads/.test(one.rows[2]), JSON.stringify(one.rows));
      ok(t + ' each finding has its own line: what is connected, then what Kosmos could not tell', one.hints.length === 2 && one.hints[0] === 'Connected for every member: GitHub' && one.hints[1] === 'Kosmos could not tell: Vercel', JSON.stringify(one.hints));
      ok(t + ' the caveat and the not-listed paragraph are notes, smaller than a finding', one.notes.length === 2 && /^Connected means a sign-in or key is stored\. Kosmos has not checked that it still works\.$/.test(one.notes[0]) && /^Not listed: /.test(one.notes[1]) && !!one.noteSize && one.noteSize[0] < one.noteSize[1], JSON.stringify({ notes: one.notes, size: one.noteSize }));
      // Design review: the notes are 12px, so their colour is measured, not judged: 4.5 to 1 or better on the card.
      const noteContrast = one.noteInk ? contrast(one.noteInk.ink, one.noteInk.ground) : 0;
      ok(t + ' the note colour reads at 4.5 to 1 or better on its card', noteContrast >= 4.5, JSON.stringify({ ...one.noteInk, ratio: Math.round(noteContrast * 100) / 100 }));
      ok(t + ' CONTROL: the same measure calls a faint ink too faint', contrast('rgba(255, 255, 255, 0.3)', 'rgb(23, 25, 28)') < 4.5 && contrast('rgb(160, 160, 160)', 'rgb(255, 255, 255)') < 4.5, 'the contrast measure cannot fail');
      ok(t + ' it says where each kind is added', /Kosmos connections are added under Settings, Connections; a plugin or connector, in your own Claude or Codex app\.$/.test(one.notes[1] || ''), JSON.stringify(one.notes));
      ok(t + ' nothing overflows the page', one.over <= 0 && one.wider === 0, JSON.stringify({ over: one.over, wider: one.wider }));

      // 2) A repaint keeps it open, and asks the board no second time inside the minute.
      const again = await page.evaluate(() => { paintOneProject(); paintOneProject(); return { r: window.__read9837(), asked: window.__asked9837.slice() }; });
      ok(t + ' a repaint leaves it open, its chevron turned', again.r.open === true && !!again.r.mark && again.r.mark.turned === true, JSON.stringify(again.r.mark));
      ok(t + ' the board was asked once, for this project', again.asked.length === 1 && again.asked[0] === 'k', JSON.stringify(again.asked));

      // 3) CONTROL: a room where nothing is connected says so, and names nobody for anything.
      await page.goto(PAGE);
      await page.evaluate(() => { window.__answer9837 = 'none'; window.__setup9837('k'); });
      await page.waitForFunction(() => !!document.querySelector('#pj-reach details'));
      await page.click('#pj-reach summary');
      const none = await page.evaluate(() => window.__read9837());
      ok(t + ' CONTROL: nothing connected is said plainly, with no caveat about a word that is not there', none.hints.length === 1 && none.hints[0] === 'Nothing is connected on this computer yet.' && none.notes.length === 1 && /^Not listed: /.test(none.notes[0]), JSON.stringify({ hints: none.hints, notes: none.notes }));
      ok(t + ' CONTROL: no member is named for a service or a connector, and the one answer both share is said once', none.rows.length === 1 && /^Mira and Noor: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach them\.$/.test(none.rows[0]), JSON.stringify(none.rows));

      // 4) An older board sends no connections: no section at all.
      await page.goto(PAGE);
      await page.evaluate(() => { window.__answer9837 = 'older'; window.__setup9837('k'); });
      await page.waitForFunction(() => window.__asked9837.length === 1 && PJ_REACH_ASKING === null);
      const older = await page.evaluate(() => window.__read9837());
      ok(t + ' an older board shows no section', older.html === '' && older.shown === false, JSON.stringify({ html: older.html.slice(0, 80), shown: older.shown }));

      // 5) An answer that arrives after the person went to another project is not painted there.
      await page.goto(PAGE);
      await page.evaluate(() => { window.__hold9837 = true; window.__setup9837('k'); });
      await page.waitForFunction(() => typeof window.__release9837 === 'function');
      const late = await page.evaluate(async () => {
        PJ_CURRENT = 'z';
        window.__release9837();
        await new Promise((r) => setTimeout(r, 50));
        return { html: document.getElementById('pj-reach').innerHTML, reach: PJ_REACH && PJ_REACH.project };
      });
      ok(t + ' a late answer for the project the person left is dropped', late.html === '' && late.reach !== 'k', JSON.stringify(late));

      await page.close();
    }
  }
  await browser.close();

  if (problems.length) {
    for (const p of problems) console.error('  FAIL  ' + p);
    console.log('\n' + pass + ' passed, ' + problems.length + ' FAILED');
    process.exit(1);
  }
  console.log(pass + ' passed, problems: none');
})().catch((e) => { console.error(e); process.exit(1); });
