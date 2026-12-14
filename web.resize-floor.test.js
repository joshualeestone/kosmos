'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * Where a RESIZE leaves the reader.
 *
 * 🛑 THE DEFECT, AND IT IS THE SECOND ONE OF ITS KIND. `holdFloorOnResize`
 * pinned with a bare `el.scrollTop = el.scrollHeight` and NOTHING corrected it.
 * `pinToBottom` makes the same assignment and then re-pins as its images
 * complete; this path assigned and hoped. That asymmetry is the bug: a pin
 * measured while layout is still moving lands SHORT, which leaves a reader
 * above the newest row, which is what being "popped back up" is.
 *
 * ⚠️ THE DOCUMENTED TRIGGER IS THE COMPOSER, not messages arriving. The call
 * site says so: this exists to hold a reader on the floor "when the composer
 * grows under them" (#1037). Josh named it himself on day one, "any time I
 * input a message, then it immediately pops back up too".
 *
 *   node --test web.resize-floor.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const nodePath = require('node:path');

function pageFnSource(name) {
  const raw = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
  const start = script.indexOf('function ' + name + '(');
  assert.ok(start > -1, name + ' vanished from the page');
  let depth = 0;
  for (let k = script.indexOf('{', start); k < script.length; k += 1) {
    if (script[k] === '{') depth += 1;
    else if (script[k] === '}') { depth -= 1; if (depth === 0) return script.slice(start, k + 1); }
  }
  throw new Error('could not find the end of ' + name);
}

const ROW = 40;

/* ⭐ THE FIXTURE CLAMPS, because the clamp is what makes a short pin possible.
   A container that accepted any scrollTop would pass every case here with the
   product still popping. */
function makeBox(view) {
  return {
    _rows: 0,
    _top: 0,
    _view: view,
    _listeners: {},
    get clientHeight() { return this._view; },
    get scrollHeight() { return Math.max(this._view, this._rows * ROW); },
    get scrollTop() { return this._top; },
    set scrollTop(v) {
      this._top = Math.max(0, Math.min(v, Math.max(0, this.scrollHeight - this.clientHeight)));
    },
    addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
    fireScroll() { (this._listeners.scroll || []).forEach((f) => f()); },
    querySelectorAll() { return []; },
  };
}

function load() {
  let resize = null;
  const frames = [];
  /* The hold makes two observers: #11094's picture-size one first, then the box's own. `resize` keeps the last, the
     box's, which is the one these tests drive. */
  const RO = function (fn) { resize = fn; return { observe() {}, disconnect() {} }; };
  const raf = (fn) => { frames.push(fn); };
  const hold = new Function('ResizeObserver', 'requestAnimationFrame', [
    'const THREAD_BOTTOM_SLACK = 4;',
    // #11094: the hold reads the reader's place at every scroll, with the page's own anchor functions.
    pageFnSource('threadRowWordsTop'),
    pageFnSource('threadAnchor'),
    pageFnSource('restoreThreadAnchor'),
    pageFnSource('holdFloorOnResize'),
    'return holdFloorOnResize;',
  ].join('\n'))(RO, raf);
  return {
    hold,
    resize: () => resize && resize(),
    // Nothing runs a frame for us; the test says when layout has settled.
    settle: () => { const q = frames.splice(0); q.forEach((f) => f()); },
    pending: () => frames.length,
  };
}

test('CONTROL: the fixture can pin to a settled bottom, so a miss below means something', () => {
  const h = load();
  const b = makeBox(240);
  b._rows = 30;                       // 1200 tall, bottom is 960
  h.hold(b);
  h.resize();
  assert.equal(b.scrollTop, 960, 'a settled resize must land on the real bottom');
});

test('JOSH: a resize measured mid-layout lands SHORT, and the correction brings him back', () => {
  const h = load();
  const b = makeBox(240);
  b._rows = 30;
  h.hold(b);
  b.scrollTop = 960;
  b.fireScroll();                     // he is on the floor, reading the newest row

  b._rows = 10;                       // layout still moving: 400 tall
  h.resize();                         // the observer measures NOW
  assert.equal(b.scrollTop, 160, 'sanity: it pinned to the height it could see');

  b._rows = 30;                       // layout settles; the real bottom is 960 again
  assert.ok(b.scrollTop < 960, 'without the correction he is left above the newest row');
  h.settle();
  assert.equal(b.scrollTop, 960, 'the deferred correction must put him back on the floor');
});

test('CONTROL: a reader who moved away in that frame is NOT dragged down', () => {
  const h = load();
  const b = makeBox(240);
  b._rows = 30;
  h.hold(b);
  b.scrollTop = 960;
  b.fireScroll();

  b._rows = 10;
  h.resize();                         // arms a correction
  b._rows = 30;
  b.scrollTop = 100;                  // he starts reading back before the frame runs
  b.fireScroll();                     // __wasOnFloor becomes false
  h.settle();
  assert.equal(b.scrollTop, 100, 'the correction dragged a reader who had moved away');
});

test('IDEMPOTENT: a resize storm arms exactly ONE correction', () => {
  /* 🛑 THE CONSTRAINT BARON NAMED. A ResizeObserver fires repeatedly, so the
     obvious fix of calling pinToBottom from here would register listeners per
     image on every call. This arms one frame per storm and no listeners. */
  const h = load();
  const b = makeBox(240);
  b._rows = 30;
  h.hold(b);
  b.scrollTop = 960;
  b.fireScroll();
  for (let i = 0; i < 20; i += 1) h.resize();
  assert.equal(h.pending(), 1, `a storm of 20 resizes armed ${h.pending()} corrections`);
});

test('CONTROL: after the frame runs, a LATER storm can arm again', () => {
  // Otherwise the guard would fire once per page load and protect nothing after.
  const h = load();
  const b = makeBox(240);
  b._rows = 30;
  h.hold(b);
  b.scrollTop = 960;
  b.fireScroll();
  h.resize();
  h.settle();
  h.resize();
  assert.equal(h.pending(), 1, 'the arm never re-armed after its first use');
});

/* kosmos#9474: the message lands (a pin, whose scroll event is still queued) and the working row shrinks the box, in one frame.
   The browser dispatches the scroll BEFORE the observer, so the scroll is read against the shorter box. */
function floorAt(h, b) { h.hold(b); h.resize(); h.settle(); b.scrollTop = 1e9; b.fireScroll(); }
test('#9474: a pin and a shrink in one frame: the late scroll event does not read as the person leaving', () => {
  const h = load(); const b = makeBox(240); b._rows = 30; floorAt(h, b);
  b._rows = 40; b.scrollTop = 1e9;            // their message: pinned (1360), its scroll event not yet dispatched
  b._view = 208;                              // the working row takes 32 px
  b.fireScroll();                             // the browser's order: the scroll first,
  h.resize(); h.settle();                     // then the observer
  assert.equal(b.scrollTop, 40 * 40 - 208, 'the newest message was left under the working row');
});
test('#9474 CONTROL: a person 200 px up when the row comes, or who scrolls away after it, is left alone', () => {
  const h = load(); const b = makeBox(240); b._rows = 30; floorAt(h, b);
  b.scrollTop = 760; b.fireScroll();          // reading back
  b._view = 208; b.fireScroll(); h.resize(); h.settle();
  assert.equal(b.scrollTop, 760);
  const h2 = load(); const c = makeBox(240); c._rows = 30; floorAt(h2, c);
  c._view = 208; h2.resize(); h2.settle();    // pinned again, as the row shows
  c.scrollTop = 972; c.fireScroll();          // 20 px up, in a box whose height has not changed since
  c._view = 190; h2.resize(); h2.settle();
  assert.equal(c.scrollTop, 972, 'the shrink of an earlier event was still being allowed for');
});
test('#9474: a shrink with no observer call does not go on excusing scrolls', () => {
  const h = load(); const b = makeBox(240); b._rows = 30; floorAt(h, b);
  b._view = 208; b.fireScroll();              // one event is judged by the old height
  b.scrollTop = 972; b.fireScroll();          // the next, 20 px up, is not (by the old height it would still be the floor)
  b._view = 190; h.resize(); h.settle();
  assert.equal(b.scrollTop, 972);
});
test('#9474: a person who scrolls up in the very frame the box shrinks is left where they went', () => {
  const h = load(); const b = makeBox(240); b._rows = 30; floorAt(h, b);
  b._view = 208; b.scrollTop = 940;           // 20 px above the old floor (960), and the row takes 32
  b.fireScroll(); h.resize(); h.settle();
  assert.equal(b.scrollTop, 940, 'they were pulled back');
});
test('#9474: a box that grows is judged by the height it has', () => {
  const h = load(); const b = makeBox(208); b._rows = 30; floorAt(h, b);
  b._view = 240; b.scrollTop = 1e9; b.fireScroll();   // the row went; pinned at 960 in the taller box
  b._rows = 34; h.resize(); h.settle();
  assert.equal(b.scrollTop, 34 * 40 - 240, 'someone at the floor of the taller box was judged by the shorter one');
});
