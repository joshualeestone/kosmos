// Browser-check-surface: pj-doc-l pj-doc-t pjDocMeta pjDocsPaintPage docs-list pj-docs-all
'use strict';
/**
 * kosmos#9843 (a user's feedback): a person asked a project's room what to read, and an agent had to write the list of
 * documents by hand. The project page's Documents view now says, on each file's row, who made it and what it is.
 *
 * On a REAL board (server.js in this process, sandboxed data, a project with real files on disk and the record of who
 * wrote them), at desktop and phone width, light and dark:
 *   - the card's check: two agents each made one file; each row shows its line (the file's own first heading or line)
 *     beside its name and "made by <agent>";
 *   - CONTROL: a file the person put in the folder shows no line and names nobody; one an agent then edited reads
 *     "changed by", never "made by";
 *   - a kind Kosmos reads no line from (a .csv) is listed with its maker and no line;
 *   - the line is text (a heading holding markup draws no element), it is quieter than the name (smaller, and it reads
 *     at 4.5 to 1 or better on its row), and at phone width a long line shortens: the page never scrolls sideways.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-room-files-9843.js [shots-dir]
 */
require('./lib-sandbox-home.js'); // never read the host computer's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomfiles-bc-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomfiles-bc-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomfiles-bc-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomfiles-bc-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomfiles-bc-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const playwright = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const create = require('../../engine/create');
const filewriters = require('../../engine/filewriters');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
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

const LONG = 'A very long first heading that says what the plan is about, in more words than a phone is wide, on purpose';

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a writer' }), fleet.agent('basil', { state: 'idle', displayName: 'Basil', role: 'a researcher' })]);
  for (const a of ['ada', 'basil']) fs.mkdirSync(create.workerDir(a), { recursive: true });
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'files-')));
  const project = projects.create({ name: 'Reading Room', folder, agents: ['ada', 'basil'] });
  const roots = [{ id: project.id, folder }];
  const T = Date.now() - 8000;   // just now: the list holds a record to its file's birth time
  // An agent's write as the hook sees it: the board is told just before the write, then the file appears.
  const agentWrites = (rel, who, text, at) => {
    const abs = path.join(folder, rel);
    if (!filewriters.noteWrite(abs, who, { now: at, projects: roots })) throw new Error('fixture: the write was not recorded: ' + rel);
    fs.writeFileSync(abs, text);
    fs.utimesSync(abs, new Date(at), new Date(at));
  };
  agentWrites('pricing-plan.md', 'ada', '# ' + LONG + '\n\nbody\n', T);
  agentWrites('vendor-research.txt', 'basil', 'What the three vendors charge\nmore\n', T + 1000);
  agentWrites('numbers.csv', 'basil', 'a,b\n1,2\n', T + 2000);
  agentWrites('markup.md', 'ada', '# <img src=x onerror=1> Not <b>markup</b>\n', T + 3000);
  fs.writeFileSync(path.join(folder, 'from-the-person.md'), '# Mine, untouched\n');
  fs.writeFileSync(path.join(folder, 'person-then-agent.md'), '# Mine, then edited\n');
  if (!filewriters.noteWrite(path.join(folder, 'person-then-agent.md'), 'ada', { now: T + 4000, projects: roots })) throw new Error('fixture: the edit was not recorded');
  const brief = path.join(folder, 'BRIEF.md');
  const ROWS = fs.existsSync(brief) ? 7 : 6;
  projects.setRevealPlatform('darwin');
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const SHOTS = process.argv[2] || null;

  const boot = async (page) => {
    await page.goto(URL + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => typeof openDocsView === 'function');
    await pastFirstRun(page);
  };
  const openProjectFiles = async (page) => {
    if (await page.isVisible('#burger')) {
      await page.click('#burger');
      await page.waitForSelector('[data-tab="projects"]', { state: 'visible', timeout: 5000 });
    }
    await page.click('[data-tab="projects"]');
    await page.waitForSelector('#panel-projects', { state: 'visible', timeout: 5000 });
    await page.click(`#pj-list .pj-row[data-project="${project.id}"]`);
    await page.waitForSelector('#pj-docs-all:not([hidden])', { timeout: 8000 });
    await page.click('#pj-docs-all');
    await page.waitForFunction((n) => document.querySelectorAll('#docs-list .pj-doc').length === n, ROWS, { timeout: 8000 });
  };
  const read = (page) => page.evaluate(() => {
    const rows = {};
    for (const b of document.querySelectorAll('#docs-list .pj-doc')) {
      const l = b.querySelector('.pj-doc-l');
      const n = b.querySelector('.pj-doc-t') || b.querySelector('.pj-doc-n');
      let g = b; let ground = null;
      while (g && !ground) { const c = getComputedStyle(g).backgroundColor; const m = c.match(/[\d.]+/g) || []; if (m.length >= 3 && (m.length === 3 || Number(m[3]) === 1)) ground = c; g = g.parentElement; }
      rows[b.dataset.doc] = {
        line: l ? l.textContent : null,
        meta: b.querySelector('.pj-doc-w').textContent,
        elements: l ? l.querySelectorAll('*').length : 0,
        lineSize: l ? parseFloat(getComputedStyle(l).fontSize) : null,
        metaSize: parseFloat(getComputedStyle(b.querySelector('.pj-doc-w')).fontSize),
        iconTop: Math.round(b.firstElementChild.getBoundingClientRect().top - n.getBoundingClientRect().top),
        metaInk: getComputedStyle(b.querySelector('.pj-doc-w')).color,
        nameInk: getComputedStyle(n).color,
        lineUnder: l ? l.getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 2 : null,
        lineLeft: l ? Math.round(l.getBoundingClientRect().left - n.getBoundingClientRect().left) : null,
        lineRows: l ? Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight)) : 0,
        lineCut: l ? (l.scrollHeight > l.clientHeight + 1 || l.scrollWidth > l.clientWidth + 1) : false,
        nameSize: parseFloat(getComputedStyle(n).fontSize),
        ink: l ? getComputedStyle(l).color : null,
        ground,
        right: Math.round(Math.max(b.getBoundingClientRect().right, l ? l.getBoundingClientRect().right : 0, n.getBoundingClientRect().right)),
        name: n.textContent,
        nameCut: n.scrollWidth > n.clientWidth + 1,
        metaUnder: b.querySelector('.pj-doc-w').getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 2,
        // Where the small line's TEXT starts (its box starts at the row's edge and is padded in), against the name's.
        metaLeft: Math.round(b.querySelector('.pj-doc-w').getBoundingClientRect().left + parseFloat(getComputedStyle(b.querySelector('.pj-doc-w')).paddingLeft) - n.getBoundingClientRect().left),
        lineWide: l ? Math.round(l.getBoundingClientRect().width) : 0,
      };
    }
    return { rows, vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, imgs: document.querySelectorAll('#docs-list img').length };
  });

  try {
    const browser = await playwright.chromium.launch({ headless: process.env.HEADED === '0' });
    try {
      for (const size of [{ w: 1280, h: 900, name: 'desktop' }, { w: 393, h: 852, name: 'phone' }]) {
        for (const theme of ['light', 'dark']) {
          const E = `[${size.name} ${theme}]`;
          const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, colorScheme: theme });
          const page = await ctx.newPage();
          const errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          await boot(page);
          await openProjectFiles(page);
          const got = await read(page);
          const r = got.rows;
          chk(!!r['pricing-plan.md'] && r['pricing-plan.md'].line === LONG && / \u00b7 made by Ada( |$)/.test(r['pricing-plan.md'].meta),
            `${E} a file one agent made shows its own first heading and "made by Ada"`, JSON.stringify(r['pricing-plan.md']));
          chk(!!r['vendor-research.txt'] && r['vendor-research.txt'].line === 'What the three vendors charge' && / \u00b7 made by Basil( |$)/.test(r['vendor-research.txt'].meta),
            `${E} a file the other agent made shows its first line and "made by Basil"`, JSON.stringify(r['vendor-research.txt']));
          chk(!!r['numbers.csv'] && r['numbers.csv'].line === null && / \u00b7 made by Basil( |$)/.test(r['numbers.csv'].meta),
            `${E} a kind Kosmos reads no line from is listed with its maker and no line`, JSON.stringify(r['numbers.csv']));
          chk(!!r['from-the-person.md'] && r['from-the-person.md'].line === null && !/made by|changed by/.test(r['from-the-person.md'].meta),
            `${E} CONTROL: a file the person put there shows no line and names nobody`, JSON.stringify(r['from-the-person.md']));
          chk(!!r['person-then-agent.md'] && / \u00b7 changed by Ada( |,|$)/.test(r['person-then-agent.md'].meta) && !/made by/.test(r['person-then-agent.md'].meta),
            `${E} CONTROL: the person's file an agent then edited reads "changed by", never "made by"`, JSON.stringify(r['person-then-agent.md']));
          chk(!!r['markup.md'] && r['markup.md'].elements === 0 && got.imgs === 0 && /Not markup$/.test(r['markup.md'].line || ''),
            `${E} a heading holding markup is drawn as words, never as an element`, JSON.stringify({ row: r['markup.md'], imgs: got.imgs }));
          chk(Object.entries(r).every(([k, x]) => x.name === k), `${E} every row still shows its file's name`, JSON.stringify(Object.entries(r).map(([k, x]) => [k, x.name])));
          const p = r['pricing-plan.md'] || {};
          chk(p.lineWide > 20, `${E} the line has room on its row`, String(p.lineWide));
          chk(size.name === 'phone' ? Object.values(r).every((x) => x.metaUnder && Math.abs(x.metaLeft) <= 3) : Object.values(r).every((x) => !x.metaUnder),
            `${E} the small line is ${size.name === 'phone' ? 'under the name, level with it' : 'beside the name'}`, JSON.stringify(Object.values(r).map((x) => [x.metaUnder, x.metaLeft])));
          chk(Object.entries(r).every(([k, x]) => k === 'pricing-plan.md' || x.nameCut === false), `${E} no short name is cut`, JSON.stringify(Object.entries(r).filter(([, x]) => x.nameCut).map(([k]) => k)));
          chk(p.nameCut === false && r['vendor-research.txt'].nameCut === false, `${E} a name is never cut to make room for its line`, JSON.stringify([p.nameCut, r['vendor-research.txt'].nameCut]));
          chk(p.lineSize >= 12 && p.metaSize === p.lineSize && p.ink !== p.metaInk && p.ink !== p.nameInk && contrast(p.metaInk, p.ground) >= 4.5 && contrast(p.ink, p.ground) > contrast(p.metaInk, p.ground) && contrast(p.nameInk, p.ground) > contrast(p.ink, p.ground), `${E} one size, 12px or more, and three inks in order: the name, the line, then the small line (still 4.5 to 1)`, JSON.stringify({ line: p.lineSize, meta: p.metaSize, name: p.nameSize, ink: p.ink, metaInk: p.metaInk, nameInk: p.nameInk }));
          const v = r['vendor-research.txt'] || {};
          chk(size.name === 'phone' ? (p.lineUnder && v.lineUnder && Math.abs(p.lineLeft) <= 2 && p.lineRows === 2 && p.lineCut && v.lineRows === 1 && !v.lineCut && !v.nameCut && !p.nameCut)
            : (!p.lineUnder && !v.lineUnder && p.lineRows === 1),
            `${E} ${size.name === 'phone' ? 'the line has its own row under the name: a short one whole, a long one cut at two rows' : 'the line is beside the name, on one row'}`, JSON.stringify({ long: [p.lineUnder, p.lineLeft, p.lineRows, p.lineCut], short: [v.lineUnder, v.lineRows, v.lineCut] }));
          if (size.name === 'phone') chk(Object.values(r).every((x) => Math.abs(x.iconTop) <= 3), `${E} the icon is level with the name on every row, stacked or not`, JSON.stringify(Object.values(r).map((x) => x.iconTop)));
          const ratio = p.ink && p.ground ? contrast(p.ink, p.ground) : 0;
          chk(ratio >= 4.5, `${E} the line reads at 4.5 to 1 or better on its row`, JSON.stringify({ ink: p.ink, ground: p.ground, ratio: Math.round(ratio * 100) / 100 }));
          chk(got.sw <= got.vw && Object.values(r).every((x) => x.right <= got.vw), `${E} a long line shortens: no row runs past the page and it does not scroll sideways`, JSON.stringify({ sw: got.sw, vw: got.vw }));
          chk(errors.length === 0, `${E} no page error`, errors.join(' | ').slice(0, 200));
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `9843-project-files-${size.name}-${theme}.png`) });
          await ctx.close();
        }
      }
      chk(contrast('rgba(255, 255, 255, 0.3)', 'rgb(23, 25, 28)') < 4.5 && contrast('rgb(160, 160, 160)', 'rgb(255, 255, 255)') < 4.5, 'CONTROL: the contrast measure calls a faint ink too faint');
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
    projects.setRevealPlatform(null);
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log(fail.length ? `\nFAIL: ${fail.length}` : '\nAll checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
