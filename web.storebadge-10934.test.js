'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10934 (Josh, 12-12 16:56): Apple's "Download on the App Store" badge, kept up at the bottom left of the desktop
 * app, with an X on hover that hides it. A close is a rest of SBADGE_BACK_MS, then it comes back. Never on a phone or in
 * the iPhone app. The page's own functions are lifted and run against a small stand-in document; each test has an arm
 * that can fail.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const DAY = 24 * 60 * 60 * 1000;
const constOf = (name) => { const m = SCRIPT.match(new RegExp('\\nconst ' + name + ' = ([^;]+);')); return m && m[1]; };

/* A stand-in for the few document calls the badge makes: enough to see what it adds, where, and what the X does. */
function fakeDom() {
  const byId = new Map();
  const classes = new Set();
  const body = {
    children: [],
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    appendChild(el) { this.children.push(el); if (el.id) byId.set(el.id, el); el.parentNode = this; return el; },
  };
  // The page on screen, for the focus a keyboard close moves (sbadgeClose).
  const panel = { attrs: {}, focused: 0, listeners: {}, hasAttribute(a) { return a in this.attrs; }, setAttribute(a, v) { this.attrs[a] = v; },
    removeAttribute(a) { delete this.attrs[a]; }, addEventListener(t, f) { this.listeners[t] = f; },
    cls: new Set(), get classList() { const c = this.cls; return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x) }; },
    focus(o) { this.focused++; this.focusOpts = o; if (this.takes !== false) this.doc.activeElement = this; } };
  const document = {
    body,
    panel,
    activeElement: body,
    querySelector: (sel) => (sel === 'section.panel:not([hidden])' ? panel : null),
    readyState: 'complete',
    getElementById: (id) => byId.get(id) || null,
    createElement() {
      const el = {
        className: '', id: '', innerHTML: '', listeners: {}, parentNode: null,
        querySelector(sel) {
          if (sel !== '#sbadge-x' || !/id="sbadge-x"/.test(this.innerHTML)) return null;
          if (!this.x) this.x = { listeners: {}, addEventListener(t, f) { this.listeners[t] = f; } };
          return this.x;
        },
        contains(n) { return n === this || (!!this.x && n === this.x); },
        remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); } byId.delete(this.id); },
      };
      return el;
    },
  };
  panel.doc = document;
  return { document, body, classes };
}
function fakeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}
function lift(env) {
  const names = ['sbadgeClosedRecently', 'sbadgeClose', 'sbadgeInit'];
  const src = page.liftAll(SCRIPT, names);
  return new Function('document', 'localStorage', 'WN_APP_STORE', 'SBADGE_KEY', 'SBADGE_BACK_MS', 'wnOnPhone', 'Date',
    src + '\nreturn { ' + names.join(', ') + ' };')(
    env.document, env.localStorage, STORE, 'kosmos.storeBadge.closedAt', 30 * DAY, env.wnOnPhone, env.Date || Date);
}

test('kosmos#10934: the constants: the key, 30 days, and the same App Store address as What\'s New', () => {
  assert.equal(constOf('SBADGE_KEY'), "'kosmos.storeBadge.closedAt'");
  assert.equal(constOf('SBADGE_BACK_MS'), '30 * 24 * 60 * 60 * 1000');
  assert.equal(constOf('WN_APP_STORE'), "'" + STORE + "'");
});

test('kosmos#10934: a close rests the badge for 30 days, then it comes back; a bad or future time is no close', () => {
  const now = Date.UTC(2026, 11, 12, 23, 0, 0);
  const at = (v) => lift({ document: fakeDom().document, localStorage: fakeStorage(v === undefined ? {} : { 'kosmos.storeBadge.closedAt': v }) }).sbadgeClosedRecently(now);
  assert.equal(at(undefined), false, 'never closed');
  assert.equal(at(String(now - DAY)), true, 'closed yesterday');
  assert.equal(at(String(now - 29 * DAY)), true, 'closed 29 days ago');
  assert.equal(at(String(now - 30 * DAY)), false, 'CONTROL: 30 days on, it is back');
  assert.equal(at(String(now + DAY)), false, 'a time in the future (a clock set back) is no close');
  assert.equal(at('soon'), false, 'an unreadable value is no close');
  const throwing = { getItem() { throw new Error('blocked'); } };
  assert.equal(lift({ document: fakeDom().document, localStorage: throwing }).sbadgeClosedRecently(now), false, 'storage that throws: shown');
});

test('kosmos#10934: on a desktop it adds one badge, Apple\'s artwork linked to the App Store, with its X', () => {
  const dom = fakeDom();
  const f = lift({ document: dom.document, localStorage: fakeStorage(), wnOnPhone: () => false });
  f.sbadgeInit();
  assert.equal(dom.body.children.length, 1);
  const el = dom.body.children[0];
  assert.equal(el.id, 'sbadge'); assert.equal(el.className, 'sbadge');
  assert.ok(dom.classes.has('has-sbadge'));
  assert.match(el.innerHTML, new RegExp('^<a href="' + STORE.replace(/[.?/]/g, '\\$&') + '" target="_blank" rel="noreferrer noopener">'));
  // Mona Lisa's review: Apple's black badge in both themes, the only artwork (the same as the Kosmos+ pane's).
  assert.match(el.innerHTML, /<img src="\/icons\/app-store-black\.svg" alt="Download on the App Store" height="40">/);
  assert.equal((el.innerHTML.match(/<img /g) || []).length, 1);
  assert.doesNotMatch(el.innerHTML, /app-store-white/);
  assert.match(el.innerHTML, /<button type="button" class="sbadge-x" id="sbadge-x" aria-label="Hide the App Store badge">&times;<\/button>$/);
  f.sbadgeInit();
  assert.equal(dom.body.children.length, 1, 'a second run adds no second badge');
});

test('kosmos#10934: the X hides it and keeps the time; the next launch then leaves it out (CONTROL: not closed, shown)', () => {
  const store = fakeStorage();
  const now = Date.UTC(2026, 11, 12, 23, 0, 0);
  class FixedDate extends Date { static now() { return now; } }
  const dom = fakeDom();
  const f = lift({ document: dom.document, localStorage: store, wnOnPhone: () => false, Date: FixedDate });
  f.sbadgeInit();
  const x = dom.body.children[0].querySelector('#sbadge-x');
  assert.equal(typeof x.listeners.click, 'function', 'the X has no click');
  x.listeners.click();
  assert.equal(dom.body.children.length, 0, 'the badge is still there after its X');
  assert.ok(!dom.classes.has('has-sbadge'));
  assert.equal(store.map.get('kosmos.storeBadge.closedAt'), String(now));
  const next = fakeDom();
  lift({ document: next.document, localStorage: store, wnOnPhone: () => false, Date: FixedDate }).sbadgeInit();
  assert.equal(next.body.children.length, 0, 'the next launch showed it again inside the 30 days');
  const fresh = fakeDom();
  lift({ document: fresh.document, localStorage: fakeStorage(), wnOnPhone: () => false, Date: FixedDate }).sbadgeInit();
  assert.equal(fresh.body.children.length, 1, 'CONTROL: never closed, shown');
  assert.equal(dom.document.panel.focused, 0, 'a click with no event moves no focus');
  // Review 5: a keyboard-shaped close (detail 0, as assistive tech sends) with the focus elsewhere leaves it there.
  const away = fakeDom();
  lift({ document: away.document, localStorage: fakeStorage(), wnOnPhone: () => false }).sbadgeInit();
  away.document.activeElement = away.body;   // the focus is in the page (here the body), not on the X
  away.body.children[0].querySelector('#sbadge-x').listeners.click({ detail: 0 });
  assert.equal(away.body.children.length, 0, 'it still closes');
  assert.equal(away.document.panel.focused, 0, 'a close with the focus outside the badge moved the focus');
});

test('kosmos#10934: never on a phone or in the iPhone app, in the script and in the CSS', () => {
  const dom = fakeDom();
  lift({ document: dom.document, localStorage: fakeStorage(), wnOnPhone: () => true }).sbadgeInit();
  assert.equal(dom.body.children.length, 0, 'wnOnPhone() said phone and the badge was added');
  assert.match(SCRIPT, /\nif \(document\.readyState === 'loading'\) document\.addEventListener\('DOMContentLoaded', sbadgeInit\); else sbadgeInit\(\);\n/,
    'nothing starts the badge');
  // The CSS hides it whatever the script did: the iPhone app's mark, a narrow window, a screen with no hover.
  assert.match(PAGE, /\nhtml\.kapptabs \.sbadge, body\.myagents-folded \.sbadge \{ display: none; \}\n/);
  assert.match(PAGE, /\n@media not all and \(min-width: 1160px\), not all and \(hover: hover\) \{ \.sbadge \{ display: none; \} \}\n/);
  assert.match(PAGE, /\n@media \(min-width: 1160px\) and \(hover: hover\) \{ html:not\(\.kapptabs\) body\.has-sbadge[^\n]*padding-bottom: 72px/, 'the hide is the exact complement of this rule, in width and in hover');
  // The width is the board's own for a side column; if that moves, this one is asked about.
  assert.match(SCRIPT, /\nconst MY_AGENTS_MIN_WIDTH = 1160;/);
  // The X shows on hover and keyboard focus only.
  assert.match(PAGE, /\.sbadge-x \{[^}]*opacity: 0; pointer-events: none;/);
  assert.doesNotMatch(PAGE.match(/\.sbadge-x \{[^}]*\}/)[0], /visibility/, 'a hidden X takes no keyboard focus');
});

test('kosmos#10934 design review: the pinned badge is the black one in both themes, and the X sits outside its clear space', () => {
  assert.doesNotMatch(PAGE, /\.sbadge \.on-(light|dark)/, 'a theme swap is back on the pinned badge');
  // What's New keeps its own swap (#10681), untouched.
  assert.match(PAGE, /\n\.wn-badge \.on-dark \{ display: none; \}\n/);
  // The wrapper reaches 34 px (the 24 px X plus Apple's 10 px clear space) to the badge's right; the X sits there,
  // centred on the badge's 40 px height (top 8 px).
  assert.match(PAGE, /\n\.sbadge \{ position: fixed; left: 16px; bottom: 16px; z-index: 6; line-height: 0; padding: 0 34px 0 0; pointer-events: none; \}\n/);
  assert.match(PAGE, /\n\.sbadge-x \{ position: absolute; top: 8px; right: 0; width: 24px; height: 24px;/);
  // Review 3: keyboard focus, not any focus, holds the X up (a mouse click focuses the link in Chromium).
  // Each in its own rule, so a browser without :has keeps the :hover half (round 4).
  assert.match(PAGE, /\n\.sbadge:hover \{ pointer-events: auto; \}\n\.sbadge:has\(:focus-visible\) \{ pointer-events: auto; \}/);
  assert.match(PAGE, /\n\.sbadge:hover \.sbadge-x \{ opacity: 1; pointer-events: auto; \}\n\.sbadge:has\(:focus-visible\) \.sbadge-x \{ opacity: 1; pointer-events: auto; \}\n/);
  assert.doesNotMatch(PAGE, /\.sbadge:focus-within/);
  // Review 6: not in the one-screen layout, nor over the Tasks page's sticky Close them bar.
  assert.match(PAGE, /\nbody\.consolidated \.sbadge \{ display: none; \}\nbody:has\(#panel-tasks:not\(\[hidden\]\) #tsk-bulk:not\(\[hidden\]\)\) \.sbadge \{ display: none; \}/);
  assert.match(PAGE, /#s-sec-plus \.plus-store \{ display: inline-block; line-height: 0; border-radius: 8px; padding: 2px 0; \}/, 'the pane\'s badge links are not 44 px tall');
});

test('kosmos#10934 (Josh 12-12 17:12): Settings, Kosmos+: both apps are out, so each store is its own badge, live; no Coming soon', () => {
  const at = PAGE.indexOf('<div class="plus-apps">');
  assert.ok(at > 0, 'no store block in the Kosmos+ panel');
  const block = PAGE.slice(at, PAGE.indexOf('</div>\n          </div>', at));
  assert.match(block, /<p class="plus-apps-say">The Kosmos apps for iPhone and Android are out\. The address above also works in any phone's browser\.<\/p>/);
  assert.match(block, /<a class="plus-store" id="plus-store-ios" data-store="ios" target="_blank" rel="noopener noreferrer"><img src="\/icons\/app-store-black\.svg" alt="Download on the App Store" height="40">/);
  assert.match(block, /<a class="plus-store plus-store-play" id="plus-store-android" data-store="android" target="_blank" rel="noopener noreferrer"><img src="\/icons\/google-play-badge\.png" alt="Get it on Google Play" height="60">/);
  assert.doesNotMatch(block, /Coming soon|on their way|aria-disabled|plus-sash/i);
  assert.doesNotMatch(SCRIPT, /PLUS_STORE_LINKS/, 'the greyed-button constant is still there');
  // The links, set by the page's own plusStoresPaint (the pane's markup carries no address), lifted and run.
  assert.equal(constOf('PLAY_STORE'), "'https://play.google.com/store/apps/details?id=io.kosmos.app'");
  const els = { ios: { tagName: 'A', href: '' }, android: { tagName: 'A', href: '' } };
  const paint = new Function('document', 'WN_APP_STORE', 'PLAY_STORE', page.liftAll(SCRIPT, ['plusStoresPaint']) + '\nreturn plusStoresPaint;')(
    { getElementById: (id) => els[id.replace('plus-store-', '')] || null }, STORE, 'https://play.google.com/store/apps/details?id=io.kosmos.app');
  paint();
  assert.equal(els.ios.href, STORE);
  assert.equal(els.android.href, 'https://play.google.com/store/apps/details?id=io.kosmos.app');
  assert.match(SCRIPT, /\nplusStoresPaint\(\);\n/, 'nothing sets the links');
  assert.doesNotMatch(PAGE, /\.plus-sash\b/, 'the ribbon CSS is still there');
  assert.match(PAGE, /\nhtml\.kapptabs #s-sec-plus \.plus-apps \{ display: none; \}\n/, 'the stores show inside the iPhone app');
});

test('kosmos#10934: Google\'s badge is Google\'s own file, unmodified (its sha256 as downloaded from Google\'s badge page)', () => {
  const buf = fs.readFileSync(nodePath.join(__dirname, 'web', 'icons', 'google-play-badge.png'));
  assert.equal(require('node:crypto').createHash('sha256').update(buf).digest('hex'), 'f72611e2df8e88204009fd896d05d5e8e83c77009c63943bbffa169559934849');
});

test('kosmos#10934 follow-up: closed with the focus on its X, the focus goes to the page on screen, not the body', () => {
  const dom = fakeDom();
  const f = lift({ document: dom.document, localStorage: fakeStorage(), wnOnPhone: () => false });
  f.sbadgeInit();
  const x = dom.body.children[0].querySelector('#sbadge-x');
  dom.document.activeElement = x;   // Tab put the keyboard on the X, then Enter or Space: a click with detail 0
  x.listeners.click({ detail: 0 });
  assert.equal(dom.body.children.length, 0);
  assert.equal(dom.document.panel.focused, 1, 'the focus fell to the body');
  assert.equal(dom.document.panel.attrs.tabindex, '-1', 'the page takes focus by script only, never a Tab stop');
  assert.deepEqual(dom.document.panel.focusOpts, { preventScroll: true });
  assert.ok(dom.document.panel.cls.has('kbd-landed'), 'review 5: the keyboard landing ring (#4961)');
  dom.document.panel.listeners.blur();
  assert.equal(dom.document.panel.attrs.tabindex, undefined, 'the page keeps no tabindex once the focus leaves it');
  assert.ok(!dom.document.panel.cls.has('kbd-landed'), 'nor the ring');
  // A focus that does not take (the page hidden under an ancestor): no tabindex is left behind.
  const miss = fakeDom();
  miss.document.panel.takes = false;
  lift({ document: miss.document, localStorage: fakeStorage(), wnOnPhone: () => false }).sbadgeInit();
  const mx = miss.body.children[0].querySelector('#sbadge-x');
  miss.document.activeElement = mx;
  mx.listeners.click({ detail: 0 });
  assert.equal(miss.document.panel.focused, 1);
  assert.equal(miss.document.panel.attrs.tabindex, undefined, 'a focus that did not take left a tabindex');
  // A pointer close (detail 1), with the focus on the X as Chromium leaves it after a click: no focus moves.
  const ptr = fakeDom();
  lift({ document: ptr.document, localStorage: fakeStorage(), wnOnPhone: () => false }).sbadgeInit();
  const px = ptr.body.children[0].querySelector('#sbadge-x');
  ptr.document.activeElement = px;
  px.listeners.click({ detail: 1 });
  assert.equal(ptr.body.children.length, 0, 'the pointer close still closes');
  assert.equal(ptr.document.panel.focused, 0, 'a pointer close moved the focus');
});
