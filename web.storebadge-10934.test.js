'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10934 (Josh, 12-12 16:56): Apple's "Download on the App Store" badge, kept up at the bottom left of the desktop
 * app, with an X on hover that hides it. kosmos#12049: Google Play's badge beside it, and a close is kept for good. Never on a phone or in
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
const PLAY = 'https://play.google.com/store/apps/details?id=io.kosmos.app';
const KEY = 'kosmos.storeBadges.closedAt';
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
  // The screen's open section (.dsec), for the focus a keyboard close moves (sbadgeClose); shown: false for a screen
  // with none (the agents board).
  const sec = { shown: true, focused: 0, cls: new Set(),
    get classList() { const c = this.cls; return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x) }; },
    focus(o) { this.focused++; this.focusOpts = o; if (this.takes !== false) this.doc.activeElement = this; } };
  const document = {
    body,
    sec,
    activeElement: body,
    // The open section; and the lit tab (#tabs .tab.on) when a case gives one (document.litTab), none otherwise.
    querySelector: (sel) => (/\.dsec:not\(\[hidden\]\)/.test(sel) ? (sec.shown ? sec : null)
      : /^#tabs \.tab\.on$/.test(sel) ? (document.litTab || null) : null),
    // A step heading or a screen's first controls, when a case gives them (lists: sel => [...]); none otherwise.
    querySelectorAll: (sel) => (document.lists ? document.lists(sel) : []),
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
        // As a browser does: the focus inside a removed element falls to the body.
        remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); } byId.delete(this.id); if (this.contains(document.activeElement)) document.activeElement = body; },
      };
      return el;
    },
  };
  sec.doc = document;
  return { document, body, classes };
}
function fakeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
function lift(env) {
  const names = ['sbadgeClosed', 'sbadgeClose', 'sbadgeInit'];
  const src = page.liftAll(SCRIPT, names);
  return new Function('document', 'localStorage', 'WN_APP_STORE', 'PLAY_STORE', 'SBADGE_KEY', 'wnOnPhone', 'Date', 'focusBoardHome',
    src + '\nreturn { ' + names.join(', ') + ' };')(
    env.document, env.localStorage, STORE, PLAY, KEY, env.wnOnPhone, env.Date || Date, env.home);
}

test('kosmos#10934, kosmos#12049: the constants: a new key, no rest period, and the same store addresses as elsewhere', () => {
  assert.equal(constOf('SBADGE_KEY'), "'" + KEY + "'");
  assert.equal(constOf('SBADGE_BACK_MS'), null, 'the 30-day rest is back');
  assert.equal(constOf('WN_APP_STORE'), "'" + STORE + "'");
  assert.equal(constOf('PLAY_STORE'), "'" + PLAY + "'");
  // PLAY_STORE is declared before the line that may run sbadgeInit at once (a const read before it is set throws).
  assert.ok(SCRIPT.indexOf('\nconst PLAY_STORE = ') < SCRIPT.indexOf("\nif (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sbadgeInit)"),
    'PLAY_STORE is set after sbadgeInit can run');
});

test('kosmos#12049: a close is kept for good; the old 30-day key does not hide the pair', () => {
  const at = (init) => lift({ document: fakeDom().document, localStorage: fakeStorage(init) }).sbadgeClosed();
  assert.equal(at({}), false, 'never closed');
  assert.equal(at({ [KEY]: String(Date.UTC(2026, 11, 31)) }), true, 'closed');
  assert.equal(at({ [KEY]: String(Date.UTC(2020, 0, 1)) }), true, 'closed years ago: still closed');
  assert.equal(at({ 'kosmos.storeBadge.closedAt': String(Date.now()) }), false, 'a close of the App Store badge alone (#10934) hid the pair');
  const throwing = { getItem() { throw new Error('blocked'); } };
  assert.equal(lift({ document: fakeDom().document, localStorage: throwing }).sbadgeClosed(), false, 'storage that throws: shown');
});

test('kosmos#12095: a launch removes #10934\'s old key, on a phone too, and leaves the new one (CONTROL: storage that throws still shows the pair)', () => {
  const OLD = 'kosmos.storeBadge.closedAt';
  const desk = fakeStorage({ [OLD]: '1' });
  const dom = fakeDom();
  lift({ document: dom.document, localStorage: desk, wnOnPhone: () => false }).sbadgeInit();
  assert.equal(desk.map.has(OLD), false, 'the old key is still there');
  assert.equal(dom.body.children.length, 1, 'the pair is shown');
  const phone = fakeStorage({ [OLD]: '1' });
  lift({ document: fakeDom().document, localStorage: phone, wnOnPhone: () => true }).sbadgeInit();
  assert.equal(phone.map.has(OLD), false, 'on a phone the old key is still there');
  const closed = fakeStorage({ [OLD]: '1', [KEY]: '5' });
  lift({ document: fakeDom().document, localStorage: closed, wnOnPhone: () => false }).sbadgeInit();
  assert.equal(closed.map.get(KEY), '5', 'the new close was touched');
  assert.equal(closed.map.has(OLD), false);
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const blocked = fakeDom();
  lift({ document: blocked.document, localStorage: throwing, wnOnPhone: () => false }).sbadgeInit();
  assert.equal(blocked.body.children.length, 1, 'CONTROL: storage that throws, still shown');
});

test('kosmos#10934, kosmos#12049: on a desktop it adds the App Store badge, then Google Play\'s, with one X', () => {
  const dom = fakeDom();
  const f = lift({ document: dom.document, localStorage: fakeStorage(), wnOnPhone: () => false });
  f.sbadgeInit();
  assert.equal(dom.body.children.length, 1);
  const el = dom.body.children[0];
  assert.equal(el.id, 'sbadge'); assert.equal(el.className, 'sbadge');
  assert.ok(dom.classes.has('has-sbadge'));
  assert.match(el.innerHTML, new RegExp('^<a href="' + STORE.replace(/[.?/]/g, '\\$&') + '" target="_blank" rel="noreferrer noopener" aria-label="Download on the App Store \\(opens in your browser\\)">'));
  // Mona Lisa's review: Apple's black badge in both themes, the only artwork (the same as the Kosmos+ pane's).
  assert.match(el.innerHTML, /<img src="\/icons\/app-store-black\.svg" alt="Download on the App Store" height="40">/);
  // kosmos#12049: Google's artwork (the Kosmos+ pane's), linked to the Play listing, after Apple's.
  assert.match(el.innerHTML, new RegExp('</a><a class="sbadge-play" href="' + PLAY.replace(/[.?/]/g, '\\$&') + '" target="_blank" rel="noreferrer noopener" aria-label="Get it on Google Play \\(opens in your browser\\)"><img src="/icons/google-play-badge\\.png" alt="Get it on Google Play" height="60"></a><button '));
  // kosmos#12095: each link's aria-label is its name, the new tab included, so the links carry no hidden words of their own.
  assert.doesNotMatch(el.innerHTML, /class="vh"/, 'hidden words inside a link whose aria-label replaces them');
  assert.equal((el.innerHTML.match(/<img /g) || []).length, 2);
  assert.equal((el.innerHTML.match(/<button /g) || []).length, 1, 'one X for the pair');
  assert.doesNotMatch(el.innerHTML, /app-store-white/);
  // kosmos#12049: the X is a drawn cross of two bars, hidden from assistive tech, so the button's label is its only name.
  assert.match(el.innerHTML, /<button type="button" class="sbadge-x" id="sbadge-x" aria-label="Hide the store badges"><span class="sbadge-xbar" aria-hidden="true"><\/span><span class="sbadge-xbar" aria-hidden="true"><\/span><\/button>$/);
  assert.doesNotMatch(el.innerHTML, /&times;|<svg/, 'neither the old text glyph nor an inline svg');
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
  assert.equal(store.map.get(KEY), String(now));
  const next = fakeDom();
  lift({ document: next.document, localStorage: store, wnOnPhone: () => false, Date: FixedDate }).sbadgeInit();
  assert.equal(next.body.children.length, 0, 'the next launch showed it again');
  const fresh = fakeDom();
  lift({ document: fresh.document, localStorage: fakeStorage(), wnOnPhone: () => false, Date: FixedDate }).sbadgeInit();
  assert.equal(fresh.body.children.length, 1, 'CONTROL: never closed, shown');
  assert.equal(dom.document.sec.focused, 0, 'a click with no event moves no focus');
  // Review 5: a keyboard-shaped close (detail 0, as assistive tech sends) with the focus elsewhere leaves it there.
  const away = fakeDom();
  lift({ document: away.document, localStorage: fakeStorage(), wnOnPhone: () => false }).sbadgeInit();
  away.document.activeElement = away.body;   // the focus is in the page (here the body), not on the X
  away.body.children[0].querySelector('#sbadge-x').listeners.click({ detail: 0 });
  assert.equal(away.body.children.length, 0, 'it still closes');
  assert.equal(away.document.sec.focused, 0, 'a close with the focus outside the badge moved the focus');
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
  assert.match(PAGE, /\n@media \(min-width: 1160px\) and \(hover: hover\) \{ html:not\(\.kapptabs\) body\.has-sbadge[^\n]*padding-bottom: 122px/, 'the hide is the exact complement of this rule, in width and in hover');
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
  // kosmos#12049: Google's badge drawn as in the Kosmos+ pane, 10 px from Apple's; stacked where My Agents is too narrow.
  assert.match(PAGE, /\n\.sbadge > a \+ a \{ margin-left: 10px; \}\n\.sbadge > a\.sbadge-play img \{ height: 60px; margin: -10px; pointer-events: none; \}/);
  assert.match(PAGE, /\n#s-sec-plus \.plus-store-play img \{ height: 60px; margin: -10px; \}\n/, 'the pane and the board draw Google\'s badge differently');
  assert.match(PAGE, /\nbody\.has-myagents \.sbadge > a \{ display: block; width: max-content; \}\nbody\.has-myagents \.sbadge > a \+ a \{ margin: 10px 0 0; \}\nbody\.has-myagents \.sbadge-x \{ top: 33px; \}\n/);
  // Not in an open project room (its composer is inside the pair's reach), in a rule of its own.
  assert.ok(PAGE.includes('\n#panel-projects:not([hidden]):has(#pj-one-view:not([hidden])) ~ .sbadge { display: none; }'), 'the badges show in a project room');
  // Nor on an agent's page without My Agents, where nothing stacks them.
  assert.ok(PAGE.includes('\nbody:not(.has-myagents) #panel-detail:not([hidden]) ~ .sbadge { display: none; }'), 'the badges show beside an agent\'s composer');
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

test('kosmos#10934 follow-up: closed from the keyboard, the focus goes to the open section, else a step heading, else (no lit tab on screen) the first control, else the board\'s home focus', () => {
  const close = (setup, detail) => {
    const dom = fakeDom();
    const home = { n: 0 };
    setup(dom);
    lift({ document: dom.document, localStorage: fakeStorage(), wnOnPhone: () => false, home: () => { home.n++; } }).sbadgeInit();
    const x = dom.body.children[0].querySelector('#sbadge-x');
    dom.document.activeElement = x;   // Tab put the keyboard on the X, then Enter or Space: a click with detail 0
    x.listeners.click({ detail });
    return { dom, home };
  };
  // A screen with an open section (Settings, an agent's page): it takes the focus and the keyboard landing ring.
  const a = close(() => {}, 0);
  assert.equal(a.dom.body.children.length, 0);
  assert.equal(a.dom.document.sec.focused, 1, 'the open section was not focused once');
  assert.deepEqual(a.dom.document.sec.focusOpts, { preventScroll: true });
  assert.ok(a.dom.document.sec.cls.has('kbd-landed'), 'the keyboard landing ring (#4961)');
  assert.equal(a.home.n, 0, 'the section took it: the home focus is not asked');
  // A screen with none (the agents board, Projects, Tasks): the board's home focus.
  const b = close((d) => { d.document.sec.shown = false; }, 0);
  assert.equal(b.home.n, 1, 'no section: focusBoardHome was not asked');
  // A section that cannot take the focus: no ring is left on it, and the home focus is asked.
  const c = close((d) => { d.document.sec.takes = false; }, 0);
  assert.equal(c.dom.document.sec.focused, 1);
  assert.ok(!c.dom.document.sec.cls.has('kbd-landed'), 'a focus that did not take left the ring');
  assert.equal(c.home.n, 1);
  // No open section, but a step heading on show (Create's second step): the heading takes it, before any control.
  const el = (dom, id) => ({ id, focused: 0, getClientRects: () => [1], focus(o) { this.focused++; this.opts = o; dom.document.activeElement = this; } });
  let hd, ctl;
  const e = close((d) => { d.document.sec.shown = false; hd = el(d, 'step-heading'); ctl = el(d, 'first-control');
    d.document.lists = (sel) => (/^section\.panel:not\(\[hidden\]\) h2\[tabindex="-1"\]$/.test(sel) ? [hd] : /^section\.panel:not\(\[hidden\]\) :is\(button/.test(sel) ? [ctl] : []); }, 0);
  assert.equal(e.dom.document.activeElement, hd, 'the step heading did not take the focus');
  assert.deepEqual(hd.opts, { preventScroll: true }, 'the heading moved the page');
  assert.equal(ctl.focused + e.home.n, 0, 'the heading took it: no control and no home focus');
  // A heading that is not on screen (no client rects) is passed over: no lit tab here, so the first control takes it.
  const f = close((d) => { d.document.sec.shown = false; hd = el(d, 'step-heading'); hd.getClientRects = () => []; ctl = el(d, 'first-control');
    d.document.lists = (sel) => (/^section\.panel:not\(\[hidden\]\) h2\[tabindex="-1"\]$/.test(sel) ? [hd] : /^section\.panel:not\(\[hidden\]\) :is\(button/.test(sel) ? [ctl] : []); }, 0);
  assert.equal(f.dom.document.activeElement, ctl, 'a hidden heading was focused, or the first control was not');
  assert.deepEqual(ctl.opts, { preventScroll: true }, 'the first control moved the page');
  assert.equal(hd.focused + f.home.n, 0);
  // A screen with its own lit tab on show (the agents board, Projects, Tasks) and no section or heading: its first
  // control is passed over, and the home focus (which focuses that tab) is asked.
  const g = close((d) => { d.document.sec.shown = false; ctl = el(d, 'first-control'); d.document.litTab = { getClientRects: () => [1] };
    d.document.lists = (sel) => (/^section\.panel:not\(\[hidden\]\) :is\(button/.test(sel) ? [ctl] : []); }, 0);
  assert.equal(ctl.focused, 0, 'a screen with a lit tab gave the focus to its first control');
  assert.equal(g.home.n, 1, 'focusBoardHome was not asked');
  // The guard's other half: a lit tab with no client rects (not on screen) does not count, so the first control takes
  // it and the home focus is not asked.
  const h = close((d) => { d.document.sec.shown = false; ctl = el(d, 'first-control'); d.document.litTab = { getClientRects: () => [] };
    d.document.lists = (sel) => (/^section\.panel:not\(\[hidden\]\) :is\(button/.test(sel) ? [ctl] : []); }, 0);
  assert.equal(h.dom.document.activeElement, ctl, 'a lit tab not on screen kept the focus from the first control');
  assert.equal(h.home.n, 0);
  // A pointer close (detail 1), with the focus on the X as Chromium leaves it after a click: no focus moves.
  const d = close(() => {}, 1);
  assert.equal(d.dom.body.children.length, 0, 'the pointer close still closes');
  assert.equal(d.dom.document.sec.focused + d.home.n, 0, 'a pointer close moved the focus');
});
