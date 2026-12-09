// Browser-check-surface: set-heavy set-boardmem
/**
 * kosmos#9217, reworked by kosmos#9543. Josh's screenshot (2026-11-30): the "A heavy job is running" box floated over
 * the message he was reading. Now nothing about heavy jobs is drawn over any page; who is running a long job, and since
 * when, is one quiet line (#set-heavy) in Settings, Computer section, "Keeping agents running" box. /api/status still carries
 * `heavyJobs: [{agent,label,since}]`, already cleared by engine/heavyjobs.js of a record whose process or agent is gone.
 *
 * 🔑 WHAT CAN RETURN THE DANGEROUS ANSWER: with a job running, at desktop and phone widths, light and dark, on every
 * view, two scans for the job's words (its label; its agent's display name, chosen to appear nowhere else on the page;
 * and "heavy job"), each only after the poll has painted (a view that never paints fails): no visible element outside the Settings line holds them in its own text, and no visible fixed, absolute or
 * sticky element holds them in its innerText (so a positioned box built from nested elements is seen). The agent's
 * name catches a box however it is worded; "long job" is left out because unrelated copy uses it. Not seen: an
 * in-flow element whose words are split across its children, a positioned box inside a positioned ancestor of the
 * Settings line (skipped so the line itself is not reported) whose words are split, and text drawn by CSS `content`.
 * The scans have their own control: a planted box of each kind must be reported. CONTROL: with no job the Settings line is hidden, so a build that
 * always showed it fails too.
 *
 * INJECTED, NOT MOCKED WHOLE: the field rides the board's REAL /api/status 200, so tick() runs its real success path,
 * modelled on render-update-abort-2055.js.
 *
 * kosmos#10380: the same box carries a second quiet line (#set-boardmem), the board's own size in words when it is large
 * (the larger of resident memory and the macOS footprint, 1 GiB or more, from /api/status's boardMemory, injected the
 * same way; review 1: on 12-07 rss read 0.4 GiB while the footprint was 5.4). Its arms: a compressed board said by its
 * footprint, shown at both sizes
 * and schemes with the GB worded, the threshold both sides (1023 MiB hidden, 1024 shown), and CONTROLS that the real
 * board (small) and a board that does not say (no boardMemory) show nothing.
 *
 * Run: NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-heavy-9217.js http://127.0.0.1:PORT
 */
'use strict';

const playwright = require('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:4399';
const HEADED = process.env.HEADED !== '0';

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

const LABEL = 'zq7420 rebuild-land sim';   // an agent's shorthand: it must never reach a page
const NAME = 'Zqangel';   // the running agent's display name: a word no other copy on the page uses
const SIZES = [['desktop', { width: 1280, height: 1000 }], ['phone', { width: 390, height: 844 }]];
const SCHEMES = ['light', 'dark'];
// Settings opens on its first section; the line lives in its Computer section (?sec=mac), so both are looked at.
// Every view the page knows (web/index.html KNOWN_TABS). detail is opened with no agent named.
const TABS = ['agents', 'projects', 'tasks', 'settings', 'settings&sec=mac', 'detail', 'create'];
const LINE_AT = 'settings&sec=mac';

(async () => {
  const browser = await playwright.chromium.launch({ headless: !HEADED });

  // `inject === undefined` leaves the real board's heavyJobs untouched (the board under test runs none).
  // `plant` (the scans' own control) adds a box carrying the agent's name before the scans run: 'fixed' a positioned box
  // with the name split across children, 'flow' an in-flow element holding the name in its own text.
  /* kosmos#10380: Settings, Computer, with boardMemory set to `mem` (undefined: the board's own; null: removed). Returns
     the size line as the person sees it. Waits for the poll to have painted the heavy line, which the same tick paints. */
  async function lookMem(mem, viewport, colorScheme) {
    const ctx = await browser.newContext({ viewport, colorScheme, locale: 'en-US' });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.route('**/api/status*', async (route) => {
      try {
        const resp = await route.fetch();
        const json = await resp.json().catch(() => null);
        if (!json) return await route.fulfill({ response: resp });
        if (mem === null) delete json.boardMemory; else if (mem !== undefined) json.boardMemory = mem;
        await route.fulfill({ response: resp, json });
      } catch { await route.abort().catch(() => {}); }
    });
    await page.goto(BASE + '/?tab=' + LINE_AT, { waitUntil: 'load' });
    const painted = await page.waitForFunction(() => !!document.getElementById('set-heavy') && document.getElementById('set-heavy').dataset.k !== undefined, null, { timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(500);
    const line = await page.evaluate(() => {
      const e = document.getElementById('set-boardmem');
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { text: e.textContent || '', hidden: e.hidden, shown: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden',
        sameBox: !!e.closest('.dbox') && e.closest('.dbox') === (document.getElementById('set-heavy') || {}).closest?.('.dbox') };
    });
    await ctx.close();
    return { painted, line, errs };
  }

  async function look(inject, tab, viewport, colorScheme, plant) {
    // en-US: the day the page prints and the one this check expects are worded in one locale, whatever LANG says.
    const ctx = await browser.newContext({ viewport, colorScheme, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.route('**/api/status*', async (route) => {
      try {
        const resp = await route.fetch();
        const NOT_JSON = Symbol('not json');
        const json = await resp.json().catch(() => NOT_JSON);
        if (json === NOT_JSON) return await route.fulfill({ response: resp });
        if (inject !== undefined) json.heavyJobs = inject;
        await route.fulfill({ response: resp, json });
      } catch { await route.abort().catch(() => {}); }
    });
    // 'load', not 'networkidle': Settings keeps asking the board for things, so it is never idle (the first run timed out).
    await page.goto(BASE + '/?tab=' + tab, { waitUntil: 'load' });
    // The scans mean something only once the poll has painted, so a view where it never did is a failure, not a pass.
    const painted = await page.waitForFunction(() => !!document.getElementById('set-heavy') && document.getElementById('set-heavy').dataset.k !== undefined, null, { timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(500); // the poll that painted the line has also painted everything else
    const got = await page.evaluate(({ label, name, plant }) => {
      if (plant === 'fixed') {
        const box = document.createElement('div'); box.style.cssText = 'position:fixed;top:60px;left:20px;z-index:50';
        const b = document.createElement('b'); b.textContent = name; box.append(b, document.createTextNode(' is busy'));
        document.body.appendChild(box);
      } else if (plant === 'flow') {
        const p = document.createElement('p'); p.textContent = name + ' is busy'; document.body.prepend(p);
      }
      const words = [label, name, 'heavy job'];
      const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      // Every visible leaf-most element whose own text carries the job's words, other than the Settings line itself.
      const strays = [];
      for (const e of document.body.querySelectorAll('*')) {
        if (e.closest('#set-heavy') || ['SCRIPT', 'STYLE', 'TEMPLATE'].includes(e.tagName)) continue;
        const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
        if (words.some((w) => own.toLowerCase().includes(w.toLowerCase())) && shown(e)) strays.push(e.tagName + '#' + e.id + ' ' + own.trim().slice(0, 60));
        // A floating box, however its text is nested: any positioned element whose whole text carries the words.
        const pos = getComputedStyle(e).position;
        if ((pos === 'fixed' || pos === 'absolute' || pos === 'sticky') && shown(e) && !e.querySelector('#set-heavy')) {
          const all = (e.innerText || '').toLowerCase();
          if (words.some((w) => all.includes(w.toLowerCase()))) strays.push('positioned ' + e.tagName + '#' + e.id + ' ' + all.trim().slice(0, 60));
        }
      }
      const line = document.getElementById('set-heavy');
      return { strays, line: line ? { text: line.textContent || '', shown: shown(line), hidden: line.hidden } : null };
    }, { label: LABEL, name: NAME, plant });
    await ctx.close();
    return Object.assign(got, { painted });
  }

  // Today at 09:05 in this machine's zone (the browser's too), so the line prints no day whenever the check runs.
  const today = new Date();
  const since = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 5).getTime();
  const job = [{ agent: 'zqangel', name: NAME, label: LABEL, since }];

  for (const [size, viewport] of SIZES) {
    for (const scheme of SCHEMES) {
      for (const tab of TABS) {
        const g = await look(job, tab, viewport, scheme);
        check(`${size} ${scheme} ${tab}: a running job draws nothing over the page`, g.painted && g.strays.length === 0, (g.painted ? '' : 'NOT PAINTED ') + JSON.stringify(g.strays));
        if (tab === LINE_AT) {
          check(`${size} ${scheme} settings, Computer: the quiet line says who and since when, and shows`,
            !!g.line && g.line.text === NAME + ' is running a long job on this computer, since 09:05.' && g.line.shown, JSON.stringify(g.line));
        }
      }
    }
  }

  const two = await look([...job, { agent: 'mona', name: 'Mona Lisa', label: 'full suite', since }], LINE_AT, SIZES[0][1], 'light');
  check('two agents: one sentence naming both', !!two.line && two.line.text === 'Long jobs are running on this computer: ' + NAME + ' since 09:05, Mona Lisa since 09:05.', JSON.stringify(two.line));
  const older = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 22, 30);
  const day = older.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const old = await look([{ agent: 'angel', name: 'Angel', label: 'x', since: older.getTime() }], LINE_AT, SIZES[0][1], 'light');
  check('a job not started today shows its day', !!old.line && old.line.text === 'Angel is running a long job on this computer, since ' + day + ' 22:30.', JSON.stringify(old.line) + ' want day ' + day);

  // CONTROL for the scans themselves: a planted box must be reported, or a scan that matches nothing would pass every view.
  const fixedBox = await look(job, 'agents', SIZES[0][1], 'light', 'fixed');
  check('CONTROL the positioned scan sees a planted fixed box whose name is split across its children',
    fixedBox.strays.some((x) => x.startsWith('positioned ')), JSON.stringify(fixedBox.strays));
  const flowBox = await look(job, 'agents', SIZES[1][1], 'dark', 'flow');
  check('CONTROL the own-text scan sees a planted in-flow line naming the agent',
    flowBox.strays.some((x) => x.startsWith('P#')), JSON.stringify(flowBox.strays));

  // CONTROL (the dangerous answer the other way): the real board, which runs no heavy job, shows no line in Settings.
  const clean = await look(undefined, LINE_AT, SIZES[0][1], 'light');
  check('CONTROL nothing running: the Settings line is hidden and empty', !!clean.line && clean.line.text === '' && !clean.line.shown && clean.line.hidden, JSON.stringify(clean.line));
  const ended = await look([], LINE_AT, SIZES[1][1], 'dark');
  check('CONTROL an empty list (the job ended): the line goes', !!ended.line && ended.line.text === '' && !ended.line.shown, JSON.stringify(ended.line));

  // kosmos#10380: the board's own size, said only when it is large.
  const big = { rss: 1450, heapUsed: 300, heapTotal: 340, external: 40, arrayBuffers: 12 };
  for (const [size, viewport] of SIZES) {
    for (const scheme of SCHEMES) {
      const g = await lookMem(big, viewport, scheme);
      check(`${size} ${scheme} settings, Computer: a large board says its size in words, in the same box`,
        g.painted && !!g.line && g.line.text === "Kosmos itself is using 1.4 GB of this computer's memory, more than it usually needs." && g.line.shown && g.line.sameBox && g.errs.length === 0,
        JSON.stringify(g));
    }
  }
  // Review 1, the 12-07 board: macOS had compressed most of it, so rss read 0.4 GiB while the footprint was 5.4 GiB.
  const squeezed = await lookMem({ ...big, rss: 410, footprint: 5530 }, SIZES[0][1], 'light');
  check('a compressed board (rss 410 MiB, footprint 5.4 GiB) is said by its footprint', !!squeezed.line && squeezed.line.text === "Kosmos itself is using 5.4 GB of this computer's memory, more than it usually needs." && squeezed.line.shown, JSON.stringify(squeezed.line));
  const smallFp = await lookMem({ ...big, rss: 300, footprint: 600 }, SIZES[0][1], 'light');
  check('a footprint under the threshold with a small rss shows nothing', !!smallFp.line && smallFp.line.text === '' && smallFp.line.hidden, JSON.stringify(smallFp.line));
  const edgeIn = await lookMem({ ...big, rss: 1024 }, SIZES[0][1], 'light');
  check('at the threshold (1024 MiB) the line shows, as 1.0 GB', !!edgeIn.line && edgeIn.line.text === "Kosmos itself is using 1.0 GB of this computer's memory, more than it usually needs." && edgeIn.line.shown, JSON.stringify(edgeIn.line));
  const edgeOut = await lookMem({ ...big, rss: 1023 }, SIZES[0][1], 'light');
  check('just under the threshold (1023 MiB) the line is hidden and empty', edgeOut.painted && !!edgeOut.line && edgeOut.line.text === '' && edgeOut.line.hidden && !edgeOut.line.shown, JSON.stringify(edgeOut.line));
  const own = await lookMem(undefined, SIZES[1][1], 'dark');
  check('CONTROL the real board (a fresh one, far under 1 GiB) shows no size line', own.painted && !!own.line && own.line.text === '' && own.line.hidden, JSON.stringify(own.line));
  const unsaid = await lookMem(null, SIZES[0][1], 'light');
  check('CONTROL a board that does not say its memory (an older one) shows no size line, and no page error', unsaid.painted && !!unsaid.line && unsaid.line.text === '' && unsaid.line.hidden && unsaid.errs.length === 0, JSON.stringify(unsaid));

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED: ' + failed.map((r) => r.name).join(', '));
    process.exit(1);
  }
})().catch((e) => {
  console.error('render-heavy-9217 threw: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
