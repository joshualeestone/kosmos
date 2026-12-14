'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11035 slice 2: the room page's strip of pinned posts. Lifted from the page's real script: pjPinLine draws one
   pin, pjPinsSet paints the strip from a read's `pinned` list (absent when the room has none: the strip stays hidden
   and empty, the control), pjPinPostId gives the id a room row pins by. The menu's Pin item and the strip's Unpin are
   checked by their wiring in the page. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function lift(doc) {
  return new Function('document', 'esc', page.liftConst(SCRIPT, 'frCap') + '\n' + page.liftConst(SCRIPT, 'pjPinsOpen') + '\nlet pjPinsLast = null; let pjPinUndo = null; let pjPinsFocus = null; let PJ_CURRENT = "p1";\n' + page.liftConst(SCRIPT, 'pjPinsBusy') + '\n\n'
    + page.liftAll(SCRIPT, ['pjPinKindWords', 'pjPinLine', 'pjPinPostId', 'pjPinsSet', 'pjPinRefusal', 'pjPinsReset'])
    + '\nreturn { pjPinLine, pjPinPostId, pjPinsSet, pjPinRefusal, pjPinsReset, pjPinsOpen, setUndo: (u) => { pjPinUndo = u; }, getUndo: () => pjPinUndo, setHere: (p) => { PJ_CURRENT = p; }, setFocus: (s) => { pjPinsFocus = s; }, getFocus: () => pjPinsFocus };')(doc, esc);
}
const strip = () => ({ hidden: true, innerHTML: '', dataset: {}, paints: 0, set inner(v) { this.innerHTML = v; } });
function withStrip() {
  const el = strip();
  let html = '';
  Object.defineProperty(el, 'innerHTML', { get: () => html, set: (v) => { html = v; el.paints++; } });
  return { el, f: lift({ getElementById: (id) => (id === 'pj-pins' ? el : null) }) };
}
const ROW = { kind: 'post', id: 'm100', from: 'baron', text: 'MERGE HOLD LIFTED: kosmos\nWhy: the cut is served', at: '2026-12-12T23:53:00.000Z' };

test('a pin reads: its kind in words, who posted and the post (one line until opened), who pinned it, and Unpin', () => {
  const { f } = withStrip();
  const line = f.pjPinLine({ kind: 'merge-hold', id: 'm100', by: 'barondraxum', setAt: '2026-12-12T23:53:00.000Z', row: ROW });
  assert.match(line, /<span class="pj-pin-kind">Merge hold<\/span>/, 'hyphens to spaces, sentence case');
  assert.doesNotMatch(line, /merge-hold<\/span>/, 'CONTROL: not the code word');
  assert.match(line, /<button type="button" class="pj-pin-tx" data-pin-open="merge-hold" aria-expanded="false"><b>baron<\/b> MERGE HOLD LIFTED: kosmos\nWhy: the cut is served<\/button>/,
    'the whole post is in the line (the CSS cuts it to one line); the words are a button that opens it');
  assert.match(line, /^<div class="pj-pin" /, 'closed');
  assert.match(line, /pinned by barondraxum/);
  assert.match(line, /<button type="button" class="linkish" data-pin-unpin="merge-hold" data-pin-post="m100" aria-label="Unpin Merge hold">Unpin<\/button>/,
    'Unpin carries the post, so Undo can pin it again');
  const mine = f.pjPinLine({ kind: 'status', id: 'm1', by: 'the person', setAt: 'x', row: { ...ROW, operator: true, from: 'person' } });
  assert.match(mine, /<b>You<\/b>/, 'the person\'s own post');
  assert.match(mine, /pinned by you/);
});

test('an opened pin says so; CONTROL: a pin whose post is gone has nothing to open', () => {
  const { f } = withStrip();
  f.pjPinsOpen.add('merge-hold');
  const line = f.pjPinLine({ kind: 'merge-hold', id: 'm100', by: 'ada', row: ROW });
  assert.match(line, /^<div class="pj-pin open" /);
  assert.match(line, /data-pin-open="merge-hold" aria-expanded="true">/, 'no aria-label: the name is its own words, so a screen reader reads the post');
  const gone = f.pjPinLine({ kind: 'merge-hold', id: 'm100', by: 'ada', row: null });
  assert.doesNotMatch(gone, /data-pin-open|class="pj-pin open"/);
});

test('the strip is named Pinned; a pin that goes away closes; an Unpin leaves an Undo line until the pin is back', () => {
  const { el, f } = withStrip();
  const pin = { kind: 'merge-hold', id: 'm100', by: 'ada', row: ROW };
  f.pjPinsSet({ rows: [], pinned: [pin] });
  assert.match(el.innerHTML, /^<div class="pj-pins-h" id="pj-pins-h" tabindex="-1">Pinned<\/div>/);
  f.pjPinsOpen.add('merge-hold');
  f.pjPinsSet({ rows: [] });
  assert.equal(f.pjPinsOpen.has('merge-hold'), false, 'unpinned elsewhere: no open state left to come back');
  f.setUndo({ pid: 'p1', kind: 'merge-hold', post: 'm100' });
  f.pjPinsSet({ rows: [] });
  assert.equal(el.hidden, false, 'no pins, but the Undo line shows');
  assert.match(el.innerHTML, /Unpinned Merge hold\.<\/span><button type="button" class="linkish" data-pin-undo="merge-hold" aria-label="Undo unpin Merge hold">Undo<\/button>/);
  f.pjPinsSet({ rows: [], pinned: [pin] });
  assert.doesNotMatch(el.innerHTML, /data-pin-undo/, 'pinned again (Undo, or anyone): the Undo line goes');
  f.setUndo({ pid: 'p2', kind: 'merge-hold', post: 'm100' });
  f.pjPinsSet({ rows: [] });
  assert.equal(el.hidden, true, 'CONTROL: an Undo for another room is not shown here');
});

test('a pin whose post is not in this room says so; text from a post is escaped', () => {
  const { f } = withStrip();
  assert.match(f.pjPinLine({ kind: 'status', id: 'm9', by: 'ada', row: null }), /The pinned message is no longer in this room\./);
  const x = f.pjPinLine({ kind: 'status', id: 'm9', by: '<i>ada</i>', row: { ...ROW, from: '<b>x</b>', text: '<img src=x onerror=alert(1)>' } });
  assert.doesNotMatch(x, /<img|<b>x<\/b>|<i>ada/, x);
});

test('the strip shows the read\'s pins in order, at most five; CONTROL: a read with no pinned list leaves it hidden and empty', () => {
  const { el, f } = withStrip();
  f.pjPinsSet({ rows: [] });
  assert.equal(el.hidden, true, 'CONTROL: no pins, no strip');
  assert.equal(el.innerHTML, '');
  const pins = ['a', 'b', 'c', 'd', 'e', 'f'].map((k, i) => ({ kind: 'k' + k, id: 'm' + i, by: 'ada', row: { ...ROW, id: 'm' + i, text: 'post ' + k } }));
  f.pjPinsSet({ rows: [], pinned: pins });
  assert.equal(el.hidden, false);
  assert.deepEqual([...el.innerHTML.matchAll(/data-pin-kind="([^"]+)"/g)].map((m) => m[1]), ['ka', 'kb', 'kc', 'kd', 'ke'], 'oldest first, five at most');
  f.pjPinsSet({ rows: [], pinned: [{ kind: 'Bad Kind!', id: 'm1', by: 'ada', row: ROW }] });
  assert.equal(el.hidden, true, 'a kind that is not a pin word is not drawn');
  f.pjPinsSet({ rows: [] });
  assert.equal(el.hidden, true, 'unpinned again: the strip goes');
});

test('the strip repaints only when it changes, so a poll does not move focus off Unpin', () => {
  const { el, f } = withStrip();
  const body = { rows: [], pinned: [{ kind: 'status', id: 'm1', by: 'ada', row: ROW }] };
  f.pjPinsSet(body); const n = el.paints;
  f.pjPinsSet(JSON.parse(JSON.stringify(body)));
  assert.equal(el.paints, n, 'the same pins painted again');
  f.pjPinsSet({ rows: [], pinned: [{ kind: 'status', id: 'm2', by: 'ada', row: { ...ROW, id: 'm2', text: 'new' } }] });
  assert.equal(el.paints, n + 1, 'CONTROL: a changed pin repaints');
});

test('a room row pins by its reactions\' post id; an outside guest\'s row or a row with none cannot be pinned', () => {
  const { f } = withStrip();
  const rowWith = (id) => ({ querySelector: (q) => (q === '.rxns[data-post]' && id != null ? { getAttribute: () => id } : null) });
  assert.equal(f.pjPinPostId(rowWith('m42')), 'm42');
  assert.equal(f.pjPinPostId(rowWith('x-0123abcd')), '');
  assert.equal(f.pjPinPostId(rowWith(null)), '');
});

test('wiring: loadRoom paints the strip from both reads; the strip sits outside the thread; the menu offers Pin only in the room', () => {
  const load = page.liftAll(SCRIPT, ['loadRoom']);
  assert.equal((load.match(/pjPinsSet\(body\)/g) || []).length, 2, 'the search read and the window read');
  assert.match(HTML, /<section class="pj-pins" id="pj-pins" aria-labelledby="pj-pins-h" hidden><\/section>\n\s*<div class="dm-earlier-wrap">[^\n]*\n\s*<div class="thread" id="pj-room"><\/div>/, 'above the thread, not in it');
  const open = page.liftAll(SCRIPT, ['msgMenuOpen']);
  assert.match(open, /const hasPin = host === 'pj-room' && !!pjPinPostId\(row\);/);
  assert.match(open, /getElementById\('msg-menu-pin'\)\.hidden = !hasPin;/);
  assert.match(SCRIPT, /'\/room\/unpin', \{ method: 'POST'[^}]*\}, body: JSON\.stringify\(\{ kind \}\)/);
  assert.match(SCRIPT, /'\/room\/pin', \{ method: 'POST'[^}]*\}, body: JSON\.stringify\(\{ post, kind \}\)/);
  assert.match(page.liftAll(SCRIPT, ['pjPinPost']), /await pjPinSend\(pid, id, 'status'\)/, 'the menu pins as status');
});

test('an agent shows under the name the room gives it, for who posted and who pinned; CONTROL: no name known keeps the id', () => {
  const lifted = new Function('document', 'esc', 'pjById', 'PJ_CURRENT', 'pjNameOf',
    page.liftConst(SCRIPT, 'frCap') + '\n' + page.liftConst(SCRIPT, 'pjPinsOpen') + '\n' + page.liftAll(SCRIPT, ['pjPinKindWords', 'pjPinLine']) + '\nreturn pjPinLine;');
  const names = { basil: 'Basil', barondraxum: 'Baron' };
  const line = lifted({}, esc, () => ({ id: 'p1' }), 'p1', (p, s) => names[s] || '')({ kind: 'status', id: 'm1', by: 'barondraxum', row: { ...ROW, from: 'basil' } });
  assert.match(line, /<b>Basil<\/b>/);
  assert.match(line, /pinned by Baron/);
  const unknown = lifted({}, esc, () => ({ id: 'p1' }), 'p1', () => '')({ kind: 'status', id: 'm1', by: 'zed', row: { ...ROW, from: 'zed' } });
  assert.match(unknown, /<b>zed<\/b>/);
  assert.match(unknown, /pinned by zed/);
});

test('a 400 reads as the five-pin limit only when the board says so; anything else is the plain try-again', () => {
  const { f } = withStrip();
  assert.match(f.pjPinRefusal({ status: 400, error: 'this room already has 5 pins; unpin one first' }), /already has five pins/);
  assert.equal(f.pjPinRefusal({ status: 400, error: 'that is not a post id (they look like m123)' }), 'We could not pin it. Try again.', 'CONTROL: another 400');
  assert.match(f.pjPinRefusal({ status: 404, error: '' }), /no longer in this room/);
  assert.equal(f.pjPinRefusal({ status: 503, error: 'x' }), 'We could not pin it. Try again.');
  assert.equal(f.pjPinRefusal({ status: 0, error: '' }), 'We could not pin it. Try again.', 'the board did not answer');
});

test('a room change clears the last room\'s strip, open lines and Undo; the strip records the room it was painted for', () => {
  const { el, f } = withStrip();
  f.pjPinsSet({ rows: [], pinned: [{ kind: 'status', id: 'm1', by: 'ada', row: ROW }] });
  assert.equal(el.dataset.pid, 'p1');
  f.pjPinsOpen.add('status');
  f.setUndo({ pid: 'p1', kind: 'merge-hold', post: 'm9', timer: 0 });
  f.pjPinsReset();
  assert.equal(el.hidden, true);
  assert.equal(el.innerHTML, '');
  assert.equal(f.pjPinsOpen.size, 0);
  assert.equal(f.getUndo(), null);
  f.setHere('p2');
  f.pjPinsSet({ rows: [], pinned: [{ kind: 'status', id: 'm1', by: 'ada', row: ROW }] });
  assert.equal(el.dataset.pid, 'p2', 'the next room\'s paint is marked as that room\'s');
});

test('wiring: a room change resets the pins; the strip ignores a click painted for another room; Unpin and Undo guard against a second send', () => {
  assert.match(page.liftAll(SCRIPT, ['pjWinReset']), /if \(roomChanged\) \{[^}]*if \(typeof pjPinsReset === 'function'\) pjPinsReset\(\);/);
  assert.match(SCRIPT, /if \(!t \|\| !PJ_CURRENT \|\| strip\.dataset\.pid !== String\(PJ_CURRENT\)\) return;/);
  assert.match(SCRIPT, /if \(pjPinsBusy\.has\(kind\)\) return;/);
  assert.match(SCRIPT, /if \(!u \|\| u\.pid !== pid \|\| u\.busy\) return;/);
});

test('a focus waiting for a paint is spent on the next paint, found or not, so a later read cannot steal focus', () => {
  const focused = [];
  const el = { hidden: true, dataset: {}, innerHTML: '', querySelector: (q) => (q === 'HIT' ? { focus: () => focused.push(q) } : null) };
  const f = lift({ getElementById: (id) => (id === 'pj-pins' ? el : null) });
  f.setFocus('MISS');
  f.pjPinsSet({ rows: [] });
  assert.equal(f.getFocus(), null, 'the read came back without the target: the wish is dropped');
  f.setFocus('HIT');
  f.pjPinsSet({ rows: [] });
  assert.deepEqual(focused, ['HIT'], 'CONTROL: a paint that has the target focuses it');
  assert.equal(f.getFocus(), null);
});

test('a pin set by a process nobody could name says only "pinned"; CONTROL: a named pinner is named', () => {
  const { f } = withStrip();
  const nobody = f.pjPinLine({ kind: 'status', id: 'm1', by: '', row: ROW });
  assert.match(nobody, /<span class="pj-pin-by">pinned<\/span>/);
  assert.doesNotMatch(nobody, /pinned by /);
  assert.match(f.pjPinLine({ kind: 'status', id: 'm1', by: 'ada', row: ROW }), /<span class="pj-pin-by">pinned by ada<\/span>/);
});
