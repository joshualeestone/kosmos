'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10088: "Download my Kosmos" sits in Settings > Advanced, above Diagnostics, and is a download link to the route. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

test('#10088: the Download my Kosmos link is in the Advanced section, above Diagnostics, and downloads GET /api/export/download', () => {
  const open = PAGE.indexOf('<section class="dsec" id="s-sec-advanced"');
  assert.ok(open > 0, 'CONTROL: the Advanced section is where this test looks');
  const close = PAGE.indexOf('<div class="dremove">', open);
  assert.ok(close > open, 'CONTROL: the end of its settings boxes is found');
  const advanced = PAGE.slice(open, close);
  const link = advanced.match(/<a [^>]*id="export-save"[^>]*>([^<]*)<\/a>/);
  assert.ok(link, 'the link is inside the Advanced section');
  assert.match(link[0], / href="\/api\/export\/download"/);
  assert.match(link[0], / download(?=[ >])/);
  assert.equal(link[1], 'Download');
  assert.ok(advanced.indexOf('id="export-save"') < advanced.indexOf('id="diag-save"'), 'above Save diagnostics');
  assert.equal((PAGE.match(/id="export-save"/g) || []).length, 1, 'one such link on the page');
  assert.equal((PAGE.match(/id="export-note"/g) || []).length, 1, 'one line for what the look says');
});

test('#10088: the words: one voice ("your"), what is in the zip, keys taken out, the list inside', () => {
  const row = PAGE.slice(PAGE.indexOf('id="export-row"'), PAGE.indexOf('id="export-save"'));
  assert.ok(row.length > 0, 'CONTROL: the row is found');
  assert.match(row, /<b>Download your Kosmos<\/b>/);
  assert.match(row, /One zip of your agents' folders, your projects and your conversations\./);
  assert.match(row, /Keys and passwords are taken out/);
  assert.match(row, /says what was left out and why/);
  assert.match(row, /id="export-size"/, 'a line for the size before the click');
  assert.doesNotMatch(row, /a backup keeps|—|&mdash;|this Mac/);
  assert.match(PAGE, /#export-note\.refused \{ color: var\(--danger\); \}/, 'a refusal in the danger colour');
});

/* The row's script, run for real in a VM against stand-in elements and a scripted fetch. */
function harness() {
  const at = PAGE.indexOf('const EXPORT_PAGE_HEADERS');
  assert.ok(at > 0, 'CONTROL: the script is found');
  const end = PAGE.indexOf('/* kosmos#5581: "Download this agent".', at);
  const src = PAGE.slice(at, end);
  const el = (id) => ({ id, textContent: '', hidden: false, attrs: {}, cls: new Set(), focus() { doc.activeElement = this; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
    get classList() { const c = this.cls; return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x) }; } });
  const els = { 'export-size': el('export-size'), 'export-note': el('export-note'), 'export-save': el('export-save'), 'export-repos': el('export-repos') };
  els['export-save'].textContent = 'Download';
  let handler = null;
  const asks = [];
  const timers = [];
  const doc = { activeElement: null, addEventListener: (k, f) => { if (k === 'click') handler = f; }, getElementById: (id) => els[id] || null };
  const ctx = {
    document: doc,
    fetch: (url, init) => new Promise((resolve) => asks.push({ url, init, resolve })),
    asSentence: (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : ''),
    setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: () => {},
    Number, Math, String,
  };
  vm.runInNewContext(src + '\nthis.paintExportSummary = paintExportSummary;', ctx);
  assert.equal(typeof handler, 'function', 'CONTROL: the click listener was added');
  const click = (extra = {}) => { let prevented = false; handler(Object.assign({ target: { closest: (sel) => (sel === '#export-save' ? els['export-save'] : null) }, button: 0, preventDefault: () => { prevented = true; } }, extra)); return prevented; };
  const tick = () => new Promise((r) => setImmediate(r));
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  return { ctx, doc, els, asks, timers, click, tick, answer };
}

test('#10088: opening Advanced shows the size, and offers no button the board would refuse, saying what to do instead', async () => {
  const h = harness();
  h.ctx.paintExportSummary();
  assert.equal(h.asks[0].url, '/api/export/summary');
  assert.equal(h.asks[0].init.headers['x-kosmos-page'], 'export', 'marked, for Safari before 16.4');
  h.asks.shift().resolve(h.answer(200, { ok: true, files: 3400, bytes: 1.2 * 1024 ** 3, tooLarge: null }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-size'].textContent, 'About 1.2 GB, ' + (3400).toLocaleString() + ' files.');
  assert.equal(h.els['export-save'].hidden, false);
  h.ctx.paintExportSummary();
  h.asks.shift().resolve(h.answer(200, { ok: true, files: 9, bytes: 4 * 1024 ** 3, tooLarge: 'more than 3.5 GB, more than one download can hold' }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-save'].hidden, true, 'a button that would be refused is offered');
  assert.match(h.els['export-note'].textContent, /^This Kosmos holds more than 3\.5 GB, more than one download can hold\. For now, download what you need from each agent\u2019s and each project\u2019s Files page\./);
  assert.ok(h.els['export-note'].cls.has('refused'));
  h.ctx.paintExportSummary();
  h.asks.shift().resolve(h.answer(409, { ok: false, because: 'nothing could be exported' }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-save'].hidden, true);
  assert.equal(h.els['export-note'].textContent, 'Nothing could be exported.');
  h.ctx.paintExportSummary();
  h.asks.shift().resolve(h.answer(404, null));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-save'].hidden, false, 'an older board with no summary still offers the button');
});

test('#10088: a click shows the wait, ignores a second press, and a refusal says what to do; a modified click asks nothing', async () => {
  const h = harness();
  assert.equal(h.click({ metaKey: true }), false);
  assert.equal(h.asks.length, 0, 'a Cmd-click (a new tab) looked anyway');
  assert.equal(h.click(), false, 'the first press is the download itself');
  assert.equal(h.els['export-save'].textContent, 'Making the zip');
  assert.equal(h.els['export-save'].getAttribute('aria-disabled'), 'true');
  assert.match(h.els['export-note'].textContent, /^Kosmos is making the zip\./);
  assert.match(h.asks[0].url, /^\/api\/export\/download\?check=1&t=[0-9a-z]+$/);
  const t = h.asks[0].url.split('&t=')[1];
  assert.equal(h.els['export-save'].getAttribute('href'), '/api/export/download?t=' + t, 'the download and its look carry one ticket');
  assert.equal(h.asks[0].init.headers['x-kosmos-page'], 'export');
  assert.equal(h.click(), true, 'a second press while the zip is made was not ignored');
  assert.equal(h.asks.length, 1, 'a second press looked again');
  h.asks.shift().resolve(h.answer(413, { error: 'this Kosmos holds more than 3.5 GB, more than one download can hold' }));
  await h.tick(); await h.tick();
  assert.match(h.els['export-note'].textContent, /^This Kosmos holds more than 3\.5 GB.*For now, download what you need/);
  assert.ok(h.els['export-note'].cls.has('refused'));
  assert.equal(h.els['export-save'].textContent, 'Download', 'a refusal ends the wait');
  assert.equal(h.click(), false, 'CONTROL: after a refusal a press is a download again');
  h.asks.shift().resolve(h.answer(204, null));
  await h.tick();
  assert.equal(h.els['export-save'].textContent, 'Making the zip', 'a look that is fine leaves the wait on');
  h.timers.at(-1)();
  assert.equal(h.els['export-save'].textContent, 'Download', 'the wait ends after its minute');
  assert.equal(h.els['export-note'].textContent, '', 'the wait\u2019s line went with it');
});

test('#10088 button review 2: the races: a summary mid-wait keeps the wait, an older look lands on nothing, an older summary paints nothing', async () => {
  const h = harness();
  h.ctx.paintExportSummary();   // a summary read under way when the person presses
  h.click();
  const look = h.asks.find((a) => a.url.includes('check=1'));
  const sum = h.asks.find((a) => a.url === '/api/export/summary');
  sum.resolve(h.answer(200, { ok: true, files: 3, bytes: 10, tooLarge: null }));
  await h.tick(); await h.tick();
  assert.match(h.els['export-note'].textContent, /^Kosmos is making the zip/, 'a summary mid-wait wiped the wait line');
  h.timers.at(-1)();   // the wait ends; a newer click starts
  h.click();
  look.resolve(h.answer(413, { error: 'this Kosmos holds an old answer' }));
  await h.tick(); await h.tick();
  assert.doesNotMatch(h.els['export-note'].textContent, /old answer/, 'an older click\u2019s look landed on the newer one');
  assert.equal(h.els['export-save'].textContent, 'Making the zip', 'an older look ended the newer wait');
  const h2 = harness();
  h2.ctx.paintExportSummary();
  h2.ctx.paintExportSummary();
  const [older, newer] = h2.asks;
  newer.resolve(h2.answer(200, { ok: true, files: 2, bytes: 5, tooLarge: null }));
  await h2.tick(); await h2.tick();
  older.resolve(h2.answer(200, { ok: true, files: 9, bytes: 4 * 1024 ** 3, tooLarge: 'more than 3.5 GB, more than one download can hold' }));
  await h2.tick(); await h2.tick();
  assert.equal(h2.els['export-save'].hidden, false, 'an older summary hid the button');
  assert.equal(h2.els['export-size'].textContent, 'Less than 1 MB, 2 files.');
});

test('#10088 button review 2: edges: no files, the GB switch, a failed read after a refusal, focus kept when the button hides', async () => {
  const h = harness();
  const paint = async (status, body) => { h.ctx.paintExportSummary(); h.asks.shift().resolve(h.answer(status, body)); await h.tick(); await h.tick(); };
  await paint(200, { ok: true, files: 0, bytes: 0, tooLarge: null });
  assert.equal(h.els['export-save'].hidden, true, 'a button offered for no files');
  assert.equal(h.els['export-note'].textContent, 'There is nothing in your Kosmos to download yet.');
  await paint(500, null);
  assert.equal(h.els['export-save'].hidden, false, 'CONTROL: a failed read offers the button');
  assert.equal(h.els['export-note'].textContent, '', 'a refusal stayed beside a button offered again');
  assert.ok(!h.els['export-note'].cls.has('refused'));
  await paint(200, { ok: true, files: 1, bytes: 1023.6 * 1024 * 1024, tooLarge: null });
  assert.equal(h.els['export-size'].textContent, 'About 1 GB, 1 file.', 'never 1024 MB');
  await paint(200, { ok: true, files: 1, bytes: 1022 * 1024 * 1024, tooLarge: null });
  assert.equal(h.els['export-size'].textContent, 'About 1022 MB, 1 file.', 'CONTROL: below it, MB');
  h.doc.activeElement = h.els['export-save'];
  await paint(200, { ok: true, files: 9, bytes: 4 * 1024 ** 3, tooLarge: 'more than 3.5 GB, more than one download can hold' });
  assert.equal(h.doc.activeElement, h.els['export-note'], 'focus fell off the hidden button');
});

test('#10088 button review 3: a look the board did not recognise (403, export_look_unrecognised) says nothing; a sign-in refusal (with its code) is said', async () => {
  const h = harness();
  h.click();
  h.asks.shift().resolve(h.answer(403, { ok: false, code: 'export_look_unrecognised', because: 'only you can download your Kosmos, from the board' }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-note'].textContent.startsWith('Kosmos is making the zip'), true, 'a wrong refusal under a working download');
  assert.equal(h.els['export-save'].textContent, 'Making the zip');
  h.timers.at(-1)();
  h.click();
  h.asks.shift().resolve(h.answer(403, { code: 'remote_step_up_required', error: 'sign in again to download your Kosmos' }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-note'].textContent, 'Sign in again to download your Kosmos.', 'CONTROL: a sign-in refusal is said');
  assert.equal(h.els['export-save'].textContent, 'Download');
  h.click();
  h.asks.shift().resolve(h.answer(403, { ok: false, because: 'that request came from another website, so we will not fetch for it' }));
  await h.tick(); await h.tick();
  assert.equal(h.els['export-note'].textContent, 'That request came from another website, so we will not fetch for it.', 'a code-less refusal was swallowed');
});

test('#10088 button review 3: in the Mac app the app\'s watch (#8120) holds the button and its key rides the address; no minute', async () => {
  const h = harness();
  const ended = [];
  h.ctx.dlWatch = (file, btn) => { btn.setAttribute('aria-disabled', 'true'); return { key: 'kAPP', file, btn }; };
  h.ctx.dlKeyed = (url, w) => url + '&kdl=' + w.key;
  h.ctx.dlEnd = (w) => { ended.push(w.key); w.btn.removeAttribute('aria-disabled'); };
  h.click();
  assert.match(h.els['export-save'].getAttribute('href'), /^\/api\/export\/download\?t=[0-9a-z]+&kdl=kAPP$/);
  assert.equal(h.timers.length, 0, 'the minute ran in the app');
  assert.equal(h.els['export-note'].textContent, '', 'the browser sentence in the app');
  assert.equal(h.click(), true, 'a second press while the app saves was not ignored');
  h.asks.shift().resolve(h.answer(413, { error: 'this Kosmos holds more than 3.5 GB, more than one download can hold' }));
  await h.tick(); await h.tick();
  assert.deepEqual(ended, ['kAPP'], 'a refusal ends the app\'s watch');
  assert.match(h.els['export-note'].textContent, /^This Kosmos holds more than 3\.5 GB/);
});

test('#10088 button review 3: no second walk of the folders while a zip is being made', async () => {
  const h = harness();
  h.click();
  const before = h.asks.length;
  h.ctx.paintExportSummary();
  assert.equal(h.asks.length, before, 'a summary walk started during the wait');
  h.timers.at(-1)();
  h.ctx.paintExportSummary();
  assert.equal(h.asks.at(-1).url, '/api/export/summary', 'CONTROL: after the wait it reads again');
});

test('#10157 item 2: the repositories whose history is only here are named under the button, at most five; none hides the line', async () => {
  const h = harness();
  const paint = async (body) => { h.ctx.paintExportSummary(); h.asks.shift().resolve(h.answer(200, body)); await h.tick(); await h.tick(); };
  const base = { ok: true, files: 3, bytes: 10, tooLarge: null };
  await paint(Object.assign({}, base, { repos: { repos: [{ stored: 'workers/ada/app', remote: false }, { stored: 'workers/bo/site', remote: true, branchCount: 1 }], incomplete: false } }));
  assert.equal(h.els['export-repos'].hidden, false);
  assert.equal(h.els['export-repos'].textContent, 'The download has your code folders\u2019 files, but not their history of changes. If you are moving off this computer, ask the agent in each folder below to send its history to GitHub first.\nworkers/ada/app: its history is only on this computer\nworkers/bo/site: may have changes not sent yet');
  // Design review: no developer words reach the page, and each folder is on its own line, which the page keeps.
  assert.doesNotMatch(h.els['export-repos'].textContent, /push|remote|saved history/i);
  assert.match(require('fs').readFileSync(require('path').join(__dirname, 'web', 'index.html'), 'utf8'), /id="export-repos" hidden style="[^"]*white-space:pre-line/, 'the line breaks between folders would be shown as spaces');
  const seven = Array.from({ length: 7 }, (_, i) => ({ stored: 'w/r' + i, remote: false }));
  seven[0] = { stored: 'w/r0', error: 'git could not read it' };
  await paint(Object.assign({}, base, { repos: { repos: seven, incomplete: false } }));
  assert.match(h.els['export-repos'].textContent, /first\.\nw\/r0: could not be checked\nw\/r1: its history is only on this computer\nw\/r2: its history is only on this computer\nw\/r3: its history is only on this computer\nw\/r4: its history is only on this computer\nand 2 more \(the list in the zip names them all\)$/);
  await paint(Object.assign({}, base, { repos: { repos: seven.slice(1, 2), incomplete: true, why: ['the check ran out of time'] } }));
  assert.match(h.els['export-repos'].textContent, /the folder below to send its history to GitHub first\.\nw\/r1: its history is only on this computer\nThis list may be incomplete; the list in the zip says why\.$/);
  // A later read that fails clears it (review 1: it stayed from the last good read).
  h.ctx.paintExportSummary(); h.asks.shift().resolve(h.answer(500, null)); await h.tick(); await h.tick();
  assert.equal(h.els['export-repos'].hidden, true, 'a failed read left the last list showing');
  await paint(Object.assign({}, base, { repos: { repos: seven.slice(1, 2), incomplete: false } }));
  assert.equal(h.els['export-repos'].hidden, false, 'CONTROL: a good read shows it again');
  // Review 5: nothing named but not everything checked is said, never an empty all-clear.
  await paint(Object.assign({}, base, { repos: { repos: [], incomplete: true, noneChecked: true, why: ['git is not installed on this computer, so no repository could be checked'] } }));
  assert.equal(h.els['export-repos'].hidden, false, 'an incomplete check with nothing named hid the line');
  assert.match(h.els['export-repos'].textContent, /could not check whether that history is kept anywhere else\. The list in the zip says why\.$/);
  // cl-18: some checked, not all: never "could not check", which would overstate it.
  await paint(Object.assign({}, base, { repos: { repos: [], incomplete: true, noneChecked: false, why: ['more folders were left out than this download names'] } }));
  assert.equal(h.els['export-repos'].hidden, false);
  assert.match(h.els['export-repos'].textContent, /None of the folders Kosmos checked has history only on this computer, but it could not check them all\. The list in the zip says why\.$/);
  assert.doesNotMatch(h.els['export-repos'].textContent, /could not check whether/);
  await paint(Object.assign({}, base, { repos: { repos: [], incomplete: false, why: [] } }));
  assert.equal(h.els['export-repos'].hidden, true, 'CONTROL: a complete check with nothing named shows nothing');
  // CONTROL: nothing to push (or an older board with no repos field) hides it and clears the words.
  await paint(Object.assign({}, base, { repos: { repos: [], incomplete: false } }));
  assert.equal(h.els['export-repos'].hidden, true);
  assert.equal(h.els['export-repos'].textContent, '');
  await paint(base);
  assert.equal(h.els['export-repos'].hidden, true, 'an older board without the field showed the line');
});
