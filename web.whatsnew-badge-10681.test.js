'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10681 (Josh, 12-10 18:39: go): What's New can lead with "Now available on iPhone", carrying Apple's
 * "Download on the App Store" badge. The highlights file names the badge ("badge":"app-store"); the page owns the link,
 * so the file can never send a reader anywhere. Each test has an arm that can fail.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const whatsnew = require('./engine/whatsnew');
const tool = require('./tools/whats-new-pool');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const pageConst = PAGE.match(/\nconst WN_APP_STORE = '([^']+)';/);
const wnBadge = new Function('WN_APP_STORE', page.liftAll(SCRIPT, ['wnBadge']) + '\nreturn wnBadge;')(pageConst && pageConst[1]);

test('kosmos#10681: the page links the app-store badge to the App Store listing, from its own constant', () => {
  assert.ok(pageConst, 'the page has no WN_APP_STORE constant');
  assert.equal(pageConst[1], STORE);
  const html = wnBadge({ icon: 'phone', title: 'Now available on iPhone', line: 'x', badge: 'app-store' });
  assert.match(html, /^<a class="wn-badge" href="https:\/\/apps\.apple\.com\/us\/app\/kosmos-ai-agent-manager\/id6824041543" target="_blank" rel="noreferrer noopener">/);
  assert.match(html, /src="\/icons\/app-store-black\.svg" alt="Download on the App Store" height="40"/);
  assert.match(html, /src="\/icons\/app-store-white\.svg" alt="Download on the App Store" height="40"/);
  // CONTROL: no badge, or a badge the page does not draw, draws nothing (so an old item is unchanged).
  assert.equal(wnBadge({ icon: 'phone', title: 't', line: 'l' }), '');
  assert.equal(wnBadge({ icon: 'phone', title: 't', line: 'l', badge: 'play-store' }), '');
});

// The route itself is asked in server.test.js ('the tab icons are served as images'): 200, image/svg+xml, 404 otherwise.
test('kosmos#10681: a highlight may name only a badge the page draws (fail closed), with a control', () => {
  const h = { icon: 'phone', title: 'Now available on iPhone', line: 'Kosmos is in the App Store.' };
  assert.deepEqual(whatsnew.problems({ version: '0.8.57', highlights: [{ ...h, badge: 'app-store' }] }, '0.8.57'), []);
  assert.deepEqual(whatsnew.problems({ version: '0.8.57', highlights: [h] }, '0.8.57'), [], 'CONTROL: no badge is fine');
  const bad = whatsnew.problems({ version: '0.8.57', highlights: [{ ...h, badge: 'play-store' }] }, '0.8.57');
  assert.equal(bad.length, 1, bad.join('; '));
  assert.match(bad[0], /badge "play-store" is not one the page draws \(app-store\)/);
});

test('kosmos#10681 review 1: the board serves the badge (readFull, what /api/whats-new sends), and adds none', () => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'wnbadge-'));
  const f = nodePath.join(dir, 'whats-new.json');
  fs.writeFileSync(f, JSON.stringify({ version: '0.8.57', highlights: [
    { icon: 'phone', title: 'Now available on iPhone', line: 'In the App Store.', badge: 'app-store' },
    { icon: 'tasks', title: 'Another', line: 'Something else.' }] }));
  for (const plat of ['darwin', 'win32']) {
    const got = whatsnew.readFull('0.8.57', f, plat);
    assert.ok(got, plat);
    assert.equal(got.highlights[0].badge, 'app-store', plat + ': the badge was dropped before the page');
    assert.ok(!('badge' in got.highlights[1]), plat + ': CONTROL, an item without one gains no key');
  }
});

test('kosmos#10681 review 3: one badge a file, and the window draws the badged item first wherever it sits', () => {
  const h = (t, b) => Object.assign({ icon: 'phone', title: t, line: 'L.' }, b ? { badge: 'app-store' } : {});
  assert.deepEqual(whatsnew.problems({ version: '0.8.57', highlights: [h('A'), h('B', true)] }, '0.8.57'), []);
  const two = whatsnew.problems({ version: '0.8.57', highlights: [h('A', true), h('B', true)] }, '0.8.57');
  assert.deepEqual(two, ['more than one highlight carries a badge (one a file)']);
  // The page's own wnLeadBadge, lifted and run: the badged one leads, the rest keep their order (CONTROL: no badge, no change).
  const wnLeadBadge = new Function('WN_APP_STORE', page.liftAll(SCRIPT, ['wnBadge', 'wnLeadBadge']) + '\nreturn wnLeadBadge;')(pageConst && pageConst[1]);
  const order = (list) => wnLeadBadge(list.slice()).map((x) => x.title);
  assert.ok(/wnLeadBadge\(list\);/.test(page.liftAll(SCRIPT, ['wnOpen'])), 'wnOpen does not lead with the badge');
  assert.deepEqual(order([h('A'), h('B'), h('C', true), h('D')]), ['C', 'A', 'B', 'D']);
  assert.deepEqual(order([h('A'), h('B'), h('C')]), ['A', 'B', 'C']);
});

test('kosmos#10681: the pool carries a badge into the built window, and an item without one stays as it was', () => {
  const pool = { lastProd: '0.8.55', items: [
    { title: 'Now available on iPhone', line: 'In the App Store.', icon: 'phone', badge: 'app-store', rank: 1, since: '0.8.57', status: 'pending' },
    { title: 'Another', line: 'Something else.', icon: 'tasks', rank: 2, since: '0.8.57', status: 'pending' },
  ] };
  const chosen = tool.choose(pool, 5);
  assert.deepEqual(chosen[0], { icon: 'phone', title: 'Now available on iPhone', line: 'In the App Store.', badge: 'app-store' });
  assert.deepEqual(chosen[1], { icon: 'tasks', title: 'Another', line: 'Something else.' }, 'CONTROL: no badge key added');
});

test('kosmos#10681 review 4: the pool refuses an unknown badge and a second pending badge, and allows a shipped one beside', () => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'wnpool-'));
  const at = (items) => { const f = nodePath.join(dir, 'pool-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify({ items })); return f; };
  const it = (title, status, badge) => Object.assign({ title, line: 'L.', icon: 'phone', rank: 1, since: '0.8.57', status }, badge ? { badge } : {});
  assert.doesNotThrow(() => tool.readPool(at([it('A', 'pending', 'app-store'), it('B', 'pending')])));
  assert.doesNotThrow(() => tool.readPool(at([it('A', 'pending', 'app-store'), it('B', 'shown', 'app-store')])), 'CONTROL: a shown one is not counted');
  assert.throws(() => tool.readPool(at([it('A', 'pending', 'app-store'), it('B', 'pending', 'app-store')])), /more than one pending item carries a badge/);
  assert.doesNotThrow(() => tool.readPool(at([it('A', 'pending', 'app-store'), Object.assign(it('B', 'pending', 'app-store'), { notesOnly: true })])),
    'a notes-only item never reaches the window, so its badge does not count');
  assert.throws(() => tool.readPool(at([it('A', 'pending', 'play-store')])), /has badge "play-store"; it is one of app-store/);
});

test('kosmos#10681: the committed What\'s New is valid, the pool holds the iPhone item once, and leads with it while pending', () => {
  const built = JSON.parse(fs.readFileSync(nodePath.join(__dirname, 'web', 'whats-new.json'), 'utf8'));
  assert.deepEqual(whatsnew.problems(built, built.version), []);
  const pool = JSON.parse(fs.readFileSync(nodePath.join(__dirname, 'release', 'whats-new-pool.json'), 'utf8'));
  const items = pool.items.filter((i) => i.title === 'Now available on iPhone');
  assert.equal(items.length, 1);
  assert.equal(items[0].badge, 'app-store');
  assert.equal(items[0].platforms, undefined, 'shown on every platform: the iPhone app is for everyone');
  // While it waits to ship, the built file leads with it; once shown, a routine build drops it, and that is right.
  if (items[0].status === 'pending') {
    assert.equal(built.highlights[0].title, 'Now available on iPhone');
    assert.equal(built.highlights[0].badge, 'app-store');
  }
});
