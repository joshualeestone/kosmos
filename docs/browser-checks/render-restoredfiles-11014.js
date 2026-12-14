// Browser-check-surface: pjGoneWords pjAttachmentCard docs-convo openDocsView att-gone
'use strict';
/**
 * kosmos#11014 (backup ruling condition 3, #7404): after a restore, a room must not offer to open a file the backup did
 * not bring back. The board marks such a file `gone` on the room's rows (engine/attachments.js withPresence, #10780).
 *
 * HERMETIC (file://, fetch stubbed, as render-docs-seg-4937). On chromium and webkit, at desktop and phone width:
 *   - the room card: a file that is there is a link; a file marked gone 'backup' or 'removed' is named with its words
 *     ("This file was not in the backup", "This file is no longer here") and is not a link;
 *   - the Documents screen's "From this conversation" list: the same three files, the present one a link to its file,
 *     the two missing ones plain rows with their size and the same words; a click on a missing one opens nothing (no popup, no
 *     request for the file).
 * The room card and the docs list each hold their own copy of the words (several tests lift pjAttachmentCard alone), so
 * the same expected words in both arms keep the two the same.
 * CONTROL: with pjGoneWords made to say nothing (the docs list's check removed), the missing files are links again in the
 * docs list, so its checks can fail. The room card's own control is engine/attachments.gone-10780.test.js.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-restoredfiles-11014.js
 */
const path = require('node:path');
let pw;
try { pw = require('playwright'); }
catch {
  console.log('render-restoredfiles-11014: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const ID = (c) => c.repeat(24);
const FILES = [
  { id: ID('a'), name: 'kept.pdf', kind: 'pdf', type: 'application/pdf', size: 2048, url: '/api/attachment/' + ID('a'), preview: null },
  { id: ID('b'), name: 'left-out.docx', kind: 'other', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 4096, url: '/api/attachment/' + ID('b'), preview: null, gone: 'backup' },
  { id: ID('c'), name: 'deleted.xlsx', kind: 'other', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 8192, url: '/api/attachment/' + ID('c'), preview: null, gone: 'removed' },
];

async function one(browser, engineName, [w, h], control) {
  const tag = `[${engineName} ${w}${control ? ' CONTROL' : ''}]`;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
  let popups = 0;
  page.on('popup', () => { popups += 1; });
  await page.addInitScript((files) => {
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.setInterval = () => 0;   // refuse the app's tick
    window.ATT_ASKED = [];
    window.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/api/attachment/')) { window.ATT_ASKED.push(u); return enc({}); }
      if (u.includes('/documents')) return enc({ ok: true, total: 0, files: [], names: [], stamp: 'x' });
      if (u.includes('/room')) return enc({ rows: [{ text: 'the files', attachments: files }] });
      if (u.includes('/api/status')) return enc({ agents: [], version: '0.2.0' });
      return enc({});
    };
  }, FILES);
  await page.goto(PAGE);
  const ready = await page.evaluate((ctl) => {
    if (typeof pjGoneWords !== 'function' || typeof pjAttachmentCard !== 'function' || typeof openDocsView !== 'function') {
      return 'pjGoneWords, pjAttachmentCard or openDocsView is gone (renamed? re-anchor this check)';
    }
    // eslint-disable-next-line no-global-assign
    if (ctl) pjGoneWords = () => '';
    return '';
  }, control);
  if (ready) { chk(false, tag + ' ' + ready); await page.close(); return; }

  /* The room card, from the real builder. */
  const card = await page.evaluate((files) => {
    const host = document.createElement('div');
    host.style.width = '320px';
    document.body.prepend(host);
    host.innerHTML = files.map((f) => pjAttachmentCard(f)).join('');
    return [...host.children].map((e) => ({ tag: e.tagName, href: e.getAttribute('href'), gone: e.classList.contains('att-gone'),
      bad: (e.querySelector('.att-bad') || { textContent: '' }).textContent.trim(), shown: e.getBoundingClientRect().height > 4 }));
  }, FILES);
  chk(card.length === 3, tag + ' room: three cards drawn', String(card.length));
  if (card.length === 3) {
    chk(card[0].tag === 'A' && card[0].href === FILES[0].url, tag + ' room: the file that is there is a link to it', JSON.stringify(card[0]));
    {   // the room card has its own words (kosmos#10780, unchanged here), so the control leaves it alone
      chk(card[1].tag !== 'A' && !card[1].href && card[1].gone && card[1].bad === 'This file was not in the backup' && card[1].shown,
        tag + ' room: a file the backup left out is named, says so, and is not a link', JSON.stringify(card[1]));
      chk(card[2].tag !== 'A' && !card[2].href && card[2].gone && card[2].bad === 'This file is no longer here' && card[2].shown,
        tag + ' room: a removed file is named, says so, and is not a link', JSON.stringify(card[2]));
    }
  }

  /* The Documents screen's conversation files, through the real openDocsView. */
  await page.evaluate(async () => {
    const fr = document.getElementById('firstrun');
    if (fr) { fr.hidden = true; fr.style.display = 'none'; }
    for (const el of document.querySelectorAll('[inert]')) el.inert = false;
    showTab('projects');
    await new Promise((r) => setTimeout(r, 50));
    PROJECTS = [{ id: 'p1', name: 'Five Families' }];
    PJ_CURRENT = 'p1';
    await openDocsView();
    await new Promise((r) => setTimeout(r, 200));
  });
  await page.click('#docs-seg [data-docseg="convo"]');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#docs-convo .pj-doc')].map((e) => ({
    tag: e.tagName, href: e.getAttribute('href'), name: (e.querySelector('.pj-doc-n') || {}).textContent,
    w: (e.querySelector('.pj-doc-w') || {}).textContent, shown: e.getBoundingClientRect().height > 4 })));
  const by = (n) => rows.find((r) => r.name === n) || {};
  chk(rows.length === 3, tag + ' docs: three conversation files listed', String(rows.length));
  chk(by('kept.pdf').tag === 'A' && by('kept.pdf').href === FILES[0].url, tag + ' docs: the file that is there is a link to it', JSON.stringify(by('kept.pdf')));
  if (!control) {
    chk(by('left-out.docx').tag === 'SPAN' && !by('left-out.docx').href && / · This file was not in the backup$/.test(by('left-out.docx').w || '') && by('left-out.docx').shown,
      tag + ' docs: a file the backup left out is named, says so, and is not a link', JSON.stringify(by('left-out.docx')));
    chk(by('deleted.xlsx').tag === 'SPAN' && !by('deleted.xlsx').href && / · This file is no longer here$/.test(by('deleted.xlsx').w || '') && by('deleted.xlsx').shown,
      tag + ' docs: a removed file is named, says so, and is not a link', JSON.stringify(by('deleted.xlsx')));
    if (await page.locator('#docs-convo .pj-doc.att-gone').count() === 0) chk(false, tag + ' docs: no missing-file row to click');
    else {
      await page.locator('#docs-convo .pj-doc.att-gone').first().click();
      await page.waitForTimeout(200);
      const asked = await page.evaluate(() => window.ATT_ASKED.slice());
      chk(popups === 0 && !asked.some((u) => u.includes(ID('b'))), tag + ' docs: a click on a missing file opens nothing', JSON.stringify({ popups, asked }));
    }
  } else {
    chk(by('left-out.docx').tag === 'A' && by('deleted.xlsx').tag === 'A', tag + ' docs CONTROL: with the check removed the missing files are links again', JSON.stringify(rows.map((r) => r.tag)));
  }
  chk(errs.length === 0, tag + ' no page errors', errs.join(' | '));
  await page.close();
}

(async () => {
  for (const engineName of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engineName].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { chk(false, `[${engineName}] could not start a browser`, err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    try {
      for (const size of [[1200, 900], [390, 844]]) {
        await one(browser, engineName, size, false);
        await one(browser, engineName, size, true);
      }
    } finally { await browser.close(); }
  }
  if (fail.length) { console.log(`render-restoredfiles-11014: ${fail.length} FAILED`); process.exit(1); }
  console.log('render-restoredfiles-11014: All checks passed');
})().catch((e) => { console.error('FAIL  render-restoredfiles-11014: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
