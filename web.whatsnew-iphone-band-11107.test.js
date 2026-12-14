'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11107 (Josh picked B, the band, 2026-12-14): every release's What's New box ends in a "Get Kosmos on iPhone"
 * band with Apple's App Store badge. It is part of the window's markup (WN_HTML), not of the highlights file, so no
 * release can leave it out; docs/browser-checks/render-whatsnew-iphone-band-11107.js draws it. Each test has an arm that
 * can fail.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const pageConst = (name) => { const m = PAGE.match(new RegExp("\\nconst " + name + " = '([^']+)';")); return m && m[1]; };
// The window's markup as the page builds it, from the page's own constants and wnBadge.
function windowHtml(script) {
  // page.liftAll lifts functions only, so the constant is cut out here: from its declaration to the box's closing line.
  const at = script.indexOf('\nconst WN_HTML = ');
  const end = script.indexOf("\n  + '</div></div>';", at);
  assert.ok(at > -1 && end > at, 'WN_HTML vanished from the page');
  const decl = script.slice(at, end) + "\n  + '</div></div>';";
  return new Function('WN_APP_STORE', 'WN_VERSIONS_PAGE', page.liftAll(script, ['wnBadge']) + decl + '\nreturn WN_HTML;')(
    pageConst('WN_APP_STORE'), pageConst('WN_VERSIONS_PAGE'));
}
function band(html) {
  const doc = html.replace(/\s+/g, ' ');
  const at = doc.indexOf('<div class="wn-band" id="wn-band">');
  return { at, more: doc.indexOf('id="wn-more"'), tiles: doc.indexOf('id="wn-tiles"'), doc };
}

test('kosmos#11107: the window always ends with the iPhone band, after the notes and the link', () => {
  const html = windowHtml(SCRIPT);
  const b = band(html);
  assert.ok(b.at > -1, 'the What\'s New window has no iPhone band');
  assert.ok(b.at > b.tiles && b.at > b.more, 'the band is not below the notes and See everything');
  const tail = b.doc.slice(b.at);
  assert.match(tail, /<b>Get Kosmos on iPhone<\/b><span>Answer your agents and get their notifications, wherever you are\.<\/span>/);
  assert.match(tail, new RegExp('<div class="wn-stores"><a class="wn-badge" href="' + STORE.replace(/[./]/g, '\\$&') + '" target="_blank" rel="noreferrer noopener">'));
  // CONTROL: the same reading of a page without the band finds none, so the assertions above can fail.
  const without = SCRIPT.replace(/\n {2}\+ '<div class="wn-band" id="wn-band">[\s\S]*?\n(?= {2}\+ '<\/div><\/div>';)/, '\n');
  assert.notEqual(without, SCRIPT, 'the control could not take the band out');
  assert.equal(band(windowHtml(without)).at, -1);
});

test('kosmos#11107: a tripwire, wnOpen does not name the band (the browser check measures that it stays the box\'s last part)', () => {
  const open = page.liftAll(SCRIPT, ['wnOpen']);
  assert.ok(/getElementById\('wn-tiles'\)/.test(open), 'CONTROL: wnOpen is the function that fills the tiles');
  assert.ok(!/wn-band|wn-stores/.test(open), 'wnOpen touches the band');
});

test('kosmos#11107: the Tab list takes the X, then every badge and the link in document order (the browser checks measure the order)', () => {
  const m = SCRIPT.match(/const f = \[back\.querySelector\('#wn-x'\), \.\.\.back\.querySelectorAll\('([^']+)'\)\]/);
  assert.ok(m, 'the window\'s Tab list is not the X then the rest in document order');
  assert.deepEqual(m[1].split(',').map((x) => x.trim()).sort(), ['#wn-more', '.wn-badge']);
});

test('kosmos#11107: neither the pool\'s pending items nor the built What\'s New carry the App Store badge, which the band shows in every box', () => {
  const pool = JSON.parse(fs.readFileSync(nodePath.join(__dirname, 'release', 'whats-new-pool.json'), 'utf8'));
  const badged = pool.items.filter((i) => i.badge === 'app-store');
  assert.ok(badged.length > 0, 'CONTROL: the pool still holds the shipped iPhone item (kosmos#10681), so this reads the real file');
  const pending = badged.filter((i) => i.status === 'pending' && i.notesOnly !== true).map((i) => i.title);
  assert.deepEqual(pending, [], 'a pending item with the App Store badge would show it twice in one box, beside the band');
  // The file the box is drawn from, built or edited by hand.
  const built = JSON.parse(fs.readFileSync(nodePath.join(__dirname, 'web', 'whats-new.json'), 'utf8'));
  assert.ok(Array.isArray(built.highlights) && built.highlights.length > 0, 'CONTROL: the built file has highlights to read');
  assert.deepEqual(built.highlights.filter((h) => h.badge === 'app-store').map((h) => h.title), [],
    'the built What\'s New has an item with the App Store badge, which would show twice beside the band');
});
