'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9608 (Josh, 2026-12-01: "it's popping in this blue Kosmos Plus header that we don't actually use anywhere"):
 * the Kosmos+ bar and the phone menu it opens stand on the board's own ground and ink wherever Kosmos+ shows them (a
 * browser and the desktop app, not only inside the iPhone app as #9101 and #9103 did). The paint is
 * docs/browser-checks/render-mobilenav-4823.js (H1 and M1); this pins the rules in the page's source.
 *
 *   node --test web.nonavy-9608.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const CSS = HTML.slice(0, HTML.indexOf('</style>'));
const NAVY = /#(17233d|2a3f6b|e6ebf7|fff|ffffff)\b/i;   // the navy era's ground, rule and white text

function rule(sel) {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(^|\\n)\\s*' + esc + '\\s*\\{([^}]*)\\}').exec(CSS);
  return m ? m[2].replace(/\/\*[\s\S]*?\*\//g, '') : null;
}

test('#9608: the Kosmos+ bar\'s own rule has no navy and takes the board\'s ground and ink', () => {
  const body = rule('.kplus-bar');
  assert.ok(body, '.kplus-bar rule not found');
  assert.doesNotMatch(body, NAVY);
  assert.match(body, /background:\s*var\(--k-bg\)/);
  assert.match(body, /color:\s*var\(--k-ink\)/);
});

test('#9608: the bar\'s menu button and its focus ring are ink, not white', () => {
  const btn = rule('html.kremote .kplus-bar-menu');
  const ring = rule('html.kremote .kplus-bar-menu:focus-visible');
  assert.ok(btn && ring);
  assert.match(btn, /color:\s*var\(--k-ink\)/);
  assert.match(ring, /outline:\s*2px solid var\(--k-ink\)/);
  assert.doesNotMatch(btn + ring, /#fff\b/i);
});

test('#9608: the phone menu takes the board\'s ground for every Kosmos+ view, not only the iPhone app', () => {
  assert.match(CSS, /\nhtml\.kremote \.pnav, html\.kremote \.pnav-top \{ background: var\(--k-bg\); \}/);
  assert.doesNotMatch(CSS, /\nhtml\.kapptabs \.pnav, html\.kapptabs \.pnav-top \{/, 'the menu ground is still scoped to the iPhone app only');
});

test('#9608 control: the navy check sees a navy ground and white text when they are there', () => {
  assert.match(' background: #17233d; color: #fff; ', NAVY);
  assert.doesNotMatch(' background: var(--k-bg); color: var(--k-ink); ', NAVY);
});

test('#9608: every phone-menu colour rule is scoped to html.kremote, and none is left on html.kapptabs alone', () => {
  for (const re of [
    /\nhtml\.kremote \.pnav, html\.kremote \.pnav-x, html\.kremote \.pnav-back, html\.kremote \.pnav-item \{ color: var\(--k-ink\); \}/,
    /\nhtml\.kremote :is\(\.pnav-small, \.pnav-stamp, \.pnav-theme-l, \.pnav-state, \.pnav-item\.pnav-off\) \{ color: var\(--k-ink-2\); \}/,
    /\nhtml\.kremote \.pnav-themeopt\[aria-checked="true"\] \{ color: var\(--k-ink\); \}/,
    /\nhtml\.kremote \.pnav-level:focus-visible \{ outline-color: var\(--k-ink-2\); \}/,
  ]) assert.match(CSS, re);
  assert.doesNotMatch(CSS, /\nhtml\.kapptabs[^{\n]*\.pnav[^{\n]*\{/, 'a phone-menu rule is still scoped to the iPhone app only');
});

test('#9608: at phone width the bar keeps a hairline under it, in the rule colour', () => {
  const body = rule('html.kremote .kplus-bar');
  assert.ok(body, 'the phone-width bar rule was not found');
  assert.match(body, /box-shadow:\s*inset 0 -1px 0 var\(--k-rule\)/);
});
