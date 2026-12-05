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

test('#10088: the line under it says what is in the zip, that keys are taken out, and that a list says what was left out', () => {
  const row = PAGE.slice(PAGE.indexOf('id="export-row"'), PAGE.indexOf('id="export-save"'));
  assert.ok(row.length > 0, 'CONTROL: the row is found');
  assert.match(row, /<b>Download my Kosmos<\/b>/);
  assert.match(row, /the same files a backup keeps/);
  assert.match(row, /Keys and passwords are taken out/);
  assert.match(row, /says what was left out and why/);
  assert.doesNotMatch(row, /—|&mdash;|this Mac/);
});

test('#10088: a click looks at the route with ?check=1 and says a refusal under the link; a newer click wins', async () => {
  const at = PAGE.indexOf('let EXPORT_LATEST = null;');
  assert.ok(at > 0, 'the page keeps a ticket for the last click');
  const end = PAGE.indexOf('\n});\n', at) + 4;
  const src = PAGE.slice(at, end);
  assert.match(src, /fetch\('\/api\/export\/download\?check=1'/);
  // The handler run for real against stand-ins: a refusal is said; an older look's answer never lands on a newer click.
  const note = { textContent: '' };
  let handler = null;
  const answers = [];
  const ctx = {
    document: { addEventListener: (k, f) => { if (k === 'click') handler = f; }, getElementById: (id) => (id === 'export-note' ? note : null) },
    fetch: (url) => { assert.equal(url, '/api/export/download?check=1'); return new Promise((resolve) => answers.push(resolve)); },
    asSentence: (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) + '.' : ''),
  };
  vm.runInNewContext(src, ctx);
  assert.equal(typeof handler, 'function', 'CONTROL: the click listener was added');
  const click = () => handler({ target: { closest: (sel) => (sel === '#export-save' ? {} : null) } });
  const refused = (because) => ({ ok: false, json: async () => ({ because }) });
  click();
  answers.shift()(refused('this Kosmos holds more than 3.5 GB'));
  await new Promise((r) => setImmediate(r));
  assert.equal(note.textContent, 'Not downloaded: This Kosmos holds more than 3.5 GB.');
  click();
  assert.equal(note.textContent, '', 'a new click clears the line');
  const older = answers.shift();
  click();
  const newer = answers.shift();
  newer({ ok: true });
  older(refused('an old answer'));
  await new Promise((r) => setImmediate(r));
  assert.equal(note.textContent, '', 'an older look’s refusal landed on a newer click');
  handler({ target: { closest: () => null } });
  assert.equal(answers.length, 0, 'a click elsewhere asks nothing');
});
