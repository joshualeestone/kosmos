// Browser-check-functions: pjAttachmentCard pjAttachmentCards dmRow openDocsView
'use strict';
/**
 * kosmos#11014 (the third condition of the 2026-12-11 backup ruling on #7404): a restored chat does not offer to open a
 * file that is not there.
 *
 * A throwaway board (its own sandboxed server) with one agent whose direct conversation carries two files. One is held;
 * the other's record is kept and its file taken away, as a restore leaves a file the backup refused. The REAL thread
 * route marks it (dmServeRows, kosmos#11014) and the REAL page draws it (dmRow, pjAttachmentCard). What this pins, and
 * why each line can fail:
 *  - G1 the held file's card is a link to its own file (CONTROL: the check can see an openable card),
 *  - G2 the missing file's card names the file and says "This file was not in the backup", and is not a link, has no
 *    download, and a click on it opens nothing,
 *  - G3 CONTROL ARM (the card builder): a card for that file name without the mark is an openable link, so G2's card is
 *    drawn from the mark and not by a builder that never links (that the server sets the mark is the route test's job),
 *  - G4 light at 1400 and dark at 390: the words are drawn inside the thread, and there are no page errors,
 *  - G5 CONTROL for G2's click: a click on the held file's card does open its preview (#pv-preview), so "opens nothing"
 *    is measured with an instrument that can see an open,
 *  - D1 the project's Documents view, "From this conversation" (file://, the room answer stubbed as it comes with
 *    kosmos#10780's mark): the missing file is listed by name with "This file was not in the backup" and is not a link;
 *    the held file is still a link (CONTROL).
 *
 * Not part of `npm test`: it needs a browser. See README.md in this directory.
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-dmfile-gone-11014.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pastFirstRun } = require('./lib-past-firstrun.js');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-w-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-p-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-l-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dmgone-c-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-dmfile-gone-11014: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const chat = require('../../engine/chat');
const attachments = require('../../engine/attachments');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra !== undefined ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const NAME = 'april';
const saved = (name) => attachments.read(attachments.save('agent', NAME, { name, type: 'application/octet-stream', bytes: Buffer.from('hello'), by: 'person' }).id);

(async () => {
  fleet.install([fleet.agent(NAME, { state: 'idle', displayName: 'April', role: 'Research Assistant' })]);
  const kept = saved('ledger.docx');
  const lost = saved('quarterly-report.docx');
  chat.appendMessage(chat.DIRECT, NAME, { text: 'two files', at: new Date().toISOString(), ...attachments.rowFields([kept, lost]) });
  fs.unlinkSync(lost.file);   // as a restore leaves it: the record came back, the file did not
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const [w, h, theme] of [[1400, 950, 'light'], [390, 844, 'dark']]) {
      const tag = '[' + w + ' ' + theme + ']';
      const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL + '/?tab=agents', { waitUntil: 'networkidle' });
      await pastFirstRun(page);
      await page.evaluate(() => { const el = document.querySelector('#alist .lrow .namego') || document.querySelector('#alist .lrow'); if (el) el.click(); });
      await page.waitForSelector('#d-dmthread .att-gone', { state: 'attached', timeout: 10000 }).catch(() => null);
      const r = await page.evaluate(() => {
        const th = document.getElementById('d-dmthread');
        if (!th) return { error: 'no #d-dmthread (re-anchor this check)' };
        const gone = th.querySelector('.att-gone');
        const link = [...th.querySelectorAll('a.att')].find((a) => /ledger\.docx/.test(a.textContent));
        const tbox = th.getBoundingClientRect();
        if (gone) gone.scrollIntoView({ block: 'center' });
        const gbox = gone ? gone.getBoundingClientRect() : null;
        return {
          linkHref: link ? link.getAttribute('href') : null,
          goneText: gone ? gone.textContent.replace(/\s+/g, ' ').trim() : '',
          goneIsLink: gone ? (gone.tagName === 'A' || !!gone.closest('a') || !!gone.querySelector('a,[href],[download],button')) : null,
          inside: gbox ? gbox.width > 4 && gbox.left >= tbox.left - 0.5 && gbox.right <= tbox.right + 0.5 : false,
        };
      });
      if (r.error) { chk(false, tag + ' ' + r.error); await page.close(); continue; }
      chk(typeof r.linkHref === 'string' && /^\/api\/attachment\/[0-9a-f]{24}/.test(r.linkHref), tag + ' G1 CONTROL: the held file is a link to its file', String(r.linkHref));
      chk(/quarterly-report\.docx/.test(r.goneText) && /This file was not in the backup/.test(r.goneText), tag + ' G2 the missing file is named and said not in the backup', r.goneText);
      chk(r.goneIsLink === false, tag + ' G2 it is not a link, a download or a button');
      chk(r.inside, tag + ' G4 its words are drawn inside the thread');
      /* A click on the missing file's card opens no preview and goes nowhere. */
      const before = page.url();
      const goneClicked = await page.click('#d-dmthread .att-gone', { timeout: 3000 }).then(() => true, () => false);
      chk(goneClicked, tag + ' G2 the click on the missing file landed');
      await page.waitForTimeout(300);
      const opened = await page.evaluate(() => [...document.querySelectorAll('dialog[open], #pv-preview')].length);
      chk(opened === 0 && page.url() === before, tag + ' G2 a click on it opens nothing', opened + ' ' + page.url());
      // Clicked the same way as the missing file (page.click), so G5 also shows that instrument lands.
      const heldClicked = await page.click('#d-dmthread a.att:has-text("ledger.docx")', { timeout: 3000 }).then(() => true, () => false);
      chk(heldClicked, tag + ' G5 the click on the held file landed');
      const heldOpened = await page.waitForSelector('#pv-preview', { state: 'attached', timeout: 4000 }).then(() => true, () => false);
      chk(heldOpened, tag + ' G5 CONTROL: a click on the held file opens its preview');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      /* G3: the card builder, given that file without the mark, draws an openable card. */
      const control = await page.evaluate(() => {
        const host = document.createElement('div');
        host.innerHTML = pjAttachmentCard({ url: '/api/attachment/' + 'b'.repeat(24), name: 'quarterly-report.docx', kind: 'other', type: '', size: 5 });
        const a = host.querySelector('a.att');
        return { link: !!a, text: host.textContent };
      });
      chk(control.link && !/not in the backup/.test(control.text), tag + ' G3 CONTROL ARM: the builder, without the mark, draws a link', JSON.stringify(control));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'dmfile-gone-11014-' + w + '-' + theme + '.png') });
      chk(errs.length === 0, tag + ' G4 no page errors', errs.join(' | '));
      await page.close();
    }
    /* D1: the Documents view's conversation list, hermetic (file://), fed the room answer as the room route sends it. */
    const PAGEFILE = 'file://' + path.join(__dirname, '..', '..', 'web', 'index.html');
    const dp = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const derrs = [];
    dp.on('pageerror', (e) => derrs.push(e.message));
    await dp.addInitScript(() => {
      const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
      window.setInterval = () => 0;
      const rows = [{ text: 'two', attachments: [
        { id: 'h1', name: 'brief.docx', size: 512, url: '/api/attachment/' + 'c'.repeat(24) },
        { id: 'g1', name: 'budget.xlsx', size: 512, url: '/api/attachment/' + 'd'.repeat(24), gone: 'backup', preview: null },
      ] }];
      window.fetch = async (url) => {
        const u = String(url);
        if (u.includes('/documents')) return enc({ ok: true, total: 0, files: [], names: [], stamp: 'x' });
        if (u.includes('/room')) return enc({ rows });
        if (u.includes('/api/status')) return enc({ agents: [], version: '0.2.0' });
        return enc({});
      };
    });
    await dp.goto(PAGEFILE);
    const d = await dp.evaluate(async () => {
      const fr = document.getElementById('firstrun'); if (fr) { fr.hidden = true; fr.style.display = 'none'; }
      for (const el of document.querySelectorAll('[inert]')) el.inert = false;
      if (typeof openDocsView !== 'function') return { error: 'openDocsView is not a function (re-anchor this check)' };
      showTab('projects');
      await new Promise((r) => setTimeout(r, 50));
      PROJECTS = [{ id: 'p1', name: 'Gone Files' }];
      PJ_CURRENT = 'p1';
      await openDocsView();
      await new Promise((r) => setTimeout(r, 250));
      const items = [...document.querySelectorAll('#docs-convo .pj-doc')];
      const by = (n) => items.find((e) => e.textContent.includes(n));
      const g = by('budget.xlsx'); const h = by('brief.docx');
      return { n: items.length, goneTag: g ? g.tagName : null, goneHref: g ? g.getAttribute('href') : null, goneLinkInside: g ? !!g.querySelector('a,[href]') : null,
        goneText: g ? g.textContent : '', heldTag: h ? h.tagName : null, heldHref: h ? h.getAttribute('href') : null };
    });
    if (d.error) chk(false, '[docs] ' + d.error);
    else {
      chk(d.n === 2, '[docs] D1 both files are listed', String(d.n));
      chk(d.goneTag === 'SPAN' && d.goneHref === null && d.goneLinkInside === false && /This file was not in the backup/.test(d.goneText), '[docs] D1 the missing file is named and said not in the backup, and is not a link', JSON.stringify(d));
      chk(d.heldTag === 'A' && typeof d.heldHref === 'string' && /^\/api\/attachment\//.test(d.heldHref), '[docs] D1 CONTROL: the held file is still a link', JSON.stringify(d));
    }
    chk(derrs.length === 0, '[docs] no page errors', derrs.join(' | '));
    await dp.close();
  } finally {
    await browser.close();
    try { srv.server.closeAllConnections(); srv.server.close(); } catch { /* best effort */ }
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(2); });
