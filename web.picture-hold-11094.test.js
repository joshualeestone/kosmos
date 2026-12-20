'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11094 (Josh, 2026-12-14 10:11: "the conversation keeps jumping back up randomly"): a picture above a reader
 * who is back in the direct conversation must not move the message they are on when it loads late. holdFloorOnResize
 * keeps that place (the first message starting in view) and puts it back on a picture's load, error or size change.
 * This drives the real page functions against a stub box whose rows have positions, so each rule can be broken on its
 * own:
 *   - a picture ABOVE the held message loading and growing puts the reader back (CONTROL: without the hold they move);
 *   - a picture BELOW it, or inside it, leaves it where it was, so scrollTop is not written at all;
 *   - a reader at the newest message is left alone (that is pinToBottom's work);
 *   - a repaint that re-reads the place before the scroll event says the reader left the floor does not lose the place;
 *   - a picture whose height reaches the layout with no load event after it is held when its size changes;
 *   - a pin to the newest message whose scroll event arrives after the next picture grew is not read as the reader leaving.
 * The browser check docs/browser-checks/render-dm-picture-hold-11094.js runs the same in a real engine.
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

const makeHold = (RO, raf) => new Function('ResizeObserver', 'requestAnimationFrame', [
  'const THREAD_BOTTOM_SLACK = 4;',
  pageFnSource('threadRowWordsTop'),
  pageFnSource('threadAnchor'),
  pageFnSource('restoreThreadAnchor'),
  pageFnSource('holdFloorOnResize'),
  'return holdFloorOnResize;',
].join('\n'))(RO, raf);
const hold = makeHold(undefined, undefined);

/* A box of rows, each `h` tall, stacked from 0. scrollTop clamps like a real box. Positions are read live, so growing
   a row moves every row under it, which is what a late picture does. */
function makeBox(heights, view) {
  const box = {
    _h: heights.slice(), _top: 0, _view: view, _listeners: {}, writes: 0,
    get clientHeight() { return this._view; },
    get scrollHeight() { return this._h.reduce((a, b) => a + b, 0); },
    get scrollTop() { return this._top; },
    set scrollTop(v) { this.writes += 1; this._top = Math.max(0, Math.min(v, Math.max(0, this.scrollHeight - this._view))); },
    getBoundingClientRect() { return { top: 0 }; },
    addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
    fire(ev, e) { (this._listeners[ev] || []).forEach((f) => f(e)); },
    rows: [],
    imgs: [],
    querySelectorAll(sel) { return sel === '[data-mid]' ? this.rows : sel === 'img' ? this.imgs : []; },
  };
  const topOf = (i) => box._h.slice(0, i).reduce((a, b) => a + b, 0);
  box.rows = heights.map((_, i) => ({
    get offsetTop() { return topOf(i); },
    get offsetHeight() { return box._h[i]; },
    getAttribute(n) { return n === 'data-mid' ? 'M' + i : null; },
    getBoundingClientRect() { return { top: topOf(i) - box._top }; },
    querySelector() { return null; },
  }));
  /* A picture's load event. The hold does not ask where the picture is (the growth of `_h` is what moves rows): it
     puts the held row back if it moved. */
  box.pic = () => ({ tagName: 'IMG' });
  box.at = (i) => topOf(i) - box._top;
  return box;
}

/* 20 rows of 100, a 300 view: the reader scrolls back so row 10 starts 50 px under the top. */
function parked() {
  const b = makeBox(Array(20).fill(100), 300);
  hold(b);
  b.scrollTop = 950; b.fire('scroll');
  assert.equal(b.at(10), 50, 'sanity: the reader is on row 10, 50 px down');
  return b;
}

test('CONTROL: a picture above growing moves the reader when nothing holds them', () => {
  const b = parked();
  b._h[3] += 400;   // a picture in row 3 takes its height
  assert.equal(b.at(10), 450, 'the fixture must show the move the hold exists to undo');
});

test('#11094: a picture above the held message loading puts the reader back on it', () => {
  const b = parked();
  b._h[3] += 400;
  b.fire('load', { target: b.pic() });
  assert.equal(b.at(10), 50);
});

test('#11094: a picture that fails to load is held the same way (its broken box has a height too)', () => {
  const b = parked();
  b._h[3] += 40;
  b.fire('error', { target: b.pic() });
  assert.equal(b.at(10), 50);
});

test('#11094: a picture below the held message, or inside it, does not write scrollTop', () => {
  const b = parked();
  const before = b.writes;
  b._h[14] += 400; b.fire('load', { target: b.pic() });
  b._h[10] += 400; b.fire('load', { target: b.pic() });
  assert.equal(b.writes, before, 'a write here can undo a scroll the reader is in the middle of');
  assert.equal(b.at(10), 50);
});

test('#11094: something other than a picture loading is ignored', () => {
  const b = parked();
  b._h[3] += 400;
  b.fire('load', { target: { tagName: 'IFRAME' } });
  assert.equal(b.at(10), 450);
});

test('CONTROL: a reader at the newest message is left to pinToBottom', () => {
  const b = makeBox(Array(20).fill(100), 300);
  hold(b);
  b.scrollTop = 1700; b.fire('scroll');
  const before = b.writes;
  b._h[18] += 400;
  b.fire('load', { target: b.pic() });
  assert.equal(b.writes, before);
});

test('#11094: a repaint that reads the place before the scroll event lands does not lose it', () => {
  const b = makeBox(Array(20).fill(100), 300);
  hold(b);
  b.scrollTop = 1700; b.fire('scroll');   // on the floor
  b.scrollTop = 950;                        // they scroll back; the scroll event has not been dispatched yet
  b.__markReader();                         // a repaint (setThread) reads the place now, with the old floor flag
  b.fire('scroll');                         // the event lands, at the scrollTop the repaint recorded
  b._h[3] += 400;
  b.fire('load', { target: b.pic() });
  assert.equal(b.at(10), 50, 'the place must be read once the scroll event says they left the floor');
});

test('#11094: a picture loading while the reader is scrolling (their scroll event not run yet) does not pull them back', () => {
  const b = parked();
  b._top = 650;                             // they scroll on; the browser has not dispatched the scroll event yet
  const before = b.writes;
  b.fire('load', { target: b.pic() });  // a picture lands in between
  assert.equal(b.writes, before, 'the hold put back the place they were scrolling away from');
  assert.equal(b._top, 650);
  b._h[3] += 400;                           // and the place it read instead is the one now held
  b.fire('load', { target: b.pic() });
  assert.equal(b._top, 1050);
});

test('#11094: both repaints read the place again after their own restore, and watch the new pictures', () => {
  for (const [name, restore] of [['setThread', 'restoreThreadAnchor(el, anchor)'], ['paintThreadInto', 'box.scrollTop = ']]) {
    const src = pageFnSource(name);
    const mark = src.lastIndexOf('.__markReader()');
    assert.ok(mark > -1, name + ' no longer reads the place after a repaint; a picture loading next is held against the old one');
    assert.ok(src.lastIndexOf(restore) > -1, name + ': the restore this looks for is gone; this arm checks nothing');
    assert.ok(mark > src.lastIndexOf(restore), name + ' reads the place before its restore, so it keeps the pre-repaint place');
    /* The watch is pointed right after the write and before any return: a paint that ends at the newest message
       returns through pinToBottom, and a reader who then scrolls back has pictures still loading. */
    const write = name === 'setThread' ? 'el.innerHTML = html;' : 'setLive(box, html);';
    const watch = src.indexOf('.__watchPictures()');
    assert.ok(src.indexOf(write) > -1, name + ': the write this looks for is gone; this arm checks nothing');
    assert.ok(watch > src.indexOf(write), name + ' does not point the size watch at the pictures it just wrote');
    const firstReturn = src.indexOf('return', src.indexOf(write));
    assert.ok(watch < firstReturn, name + ' can return after its write before pointing the size watch at the new pictures');
  }
});

test('#11094: a message taller than the view, none starting in it, is held by the row cut off at the top', () => {
  const b = makeBox([100, 100, 800, 100, 100, 100, 100], 300);
  hold(b);
  b.scrollTop = 250; b.fire('scroll');      // row 2 (200 to 1000) fills the view; row 3 starts below it
  assert.equal(b.at(2), -50, 'sanity: row 2 starts 50 px above the top and fills the view');
  b._h[0] += 400;
  b.fire('load', { target: b.pic() });
  assert.equal(b.at(2), -50, 'with no message starting in view, the tall one the reader is in must still be held');
});

/* A picture's height can reach the layout with no load event after it (measured in CI on Linux: the held message ended
   342 px off and nothing ran its correction). The hold then watches each picture's size. Every observer the hold makes
   is recorded, so the test finds the one watching the picture and runs it as the engine would. */
function watched() {
  const made = [];
  const RO = function (fn) {
    const o = { fn, seen: [], observe(t) { this.seen.push(t); }, disconnect() { this.seen = []; } };
    made.push(o); return o;
  };
  const b = makeBox(Array(20).fill(100), 300);
  const img = b.pic();
  b.imgs = [img];
  makeHold(RO, () => {})(b);
  b.scrollTop = 950; b.fire('scroll');
  assert.equal(b.at(10), 50, 'sanity: the reader is on row 10, 50 px down');
  const watching = (t) => made.filter((o) => o.seen.includes(t));
  // What the engine does: report the picture's height, first when watching starts and then on each change.
  const report = (t, h) => watching(t).forEach((o) => o.fn([{ target: t, contentRect: { height: h } }]));
  return { b, img, watching, report };
}

test('CONTROL: a picture above taking its height with no load event moves the reader until its size is read', () => {
  const { b, img, watching } = watched();
  assert.equal(watching(img).length, 1, 'exactly one observer watches the picture');
  b._h[3] += 400;
  assert.equal(b.at(10), 450, 'no event has run, so nothing has put the reader back yet');
});

test('#11094: a picture above taking its height with no load event puts the reader back when its size changes', () => {
  const { b, img, report } = watched();
  report(img, 100);   // the report every picture gets when watching starts
  b._h[3] += 400;
  report(img, 500);
  assert.equal(b.at(10), 50);
});

test('#11094: the first report of a picture, which every picture gets, does not move the reader', () => {
  /* Something else moved the content (render-dm-earlier-5841: the page placing the first message under the failure
     line). The picture's first report is not a change, so the hold leaves the box alone. */
  const { b, img, report } = watched();
  b._h[3] += 400;
  const before = b.writes;
  report(img, 500);
  assert.equal(b.writes, before, 'the first report wrote scrollTop');
  assert.equal(b.at(10), 450);
});

test('#11094: a report with the same height as the last one does not move the reader', () => {
  const { b, img, report } = watched();
  report(img, 100);
  b._h[3] += 400;
  const before = b.writes;
  report(img, 100);
  assert.equal(b.writes, before);
});

test('#11094: after a repaint the hold watches the new pictures and lets go of the old ones', () => {
  const { b, img, watching } = watched();
  const fresh = b.pic();
  b.imgs = [fresh];
  b.__watchPictures();
  assert.equal(watching(img).length, 0, 'a picture no longer in the box is not watched');
  assert.equal(watching(fresh).length, 1);
});

/* The 0.8.68 cut (2026-12-19): a reply's first picture loads and the page pins the reader; the second takes its height
   before that pin's scroll event runs. The event then measures one picture of gap that nobody scrolled.
   `above`: a picture above the view grows in the same moment and the engine's anchoring moves the number with it.
   `by`: the reader scrolls up by that much in it. */
function pinnedThenGrown({ above = 0, by = 0 } = {}) {
  const { b, img, report } = watched();
  b.scrollTop = 1700; b.fire('scroll');     // at the newest message
  report(img, 0);
  b._h[19] += 343; report(img, 343);        // the first picture: the size observer pins them
  assert.equal(b._top, 2043, 'sanity: the first picture pinned the reader to the newest message');
  b._top -= by;                             // the reader's own scroll, its event not run yet
  b._h[19] += 343;                          // the second picture, before any scroll event
  b._h[3] += above; b._top += above;
  const at = b._top;
  b.fire('scroll');
  report(img, 686);
  return { gap: b.scrollHeight - b._top - b._view, moved: b._top - at };
}

test('#11094: a picture growing before the last pin\'s scroll event runs does not leave the reader above the newest message', () => {
  assert.equal(pinnedThenGrown().gap, 0);
});

test('#11094: the same with a picture above growing too, and the engine moving the box with it', () => {
  assert.equal(pinnedThenGrown({ above: 400 }).gap, 0);
});

test('#11094: the same when the engine holds a message lower down than the first one in view', () => {
  const { b } = watched();
  b.scrollTop = 1700; b.fire('scroll');     // rows 17, 18 and 19 are in view
  b._h[17] += 285; b._top += 285;           // a picture in row 17 grows and the engine keeps row 18 where it was
  b._h[19] += 856;
  b.fire('scroll');
  assert.equal(b.__wasOnFloor, true);
});

test('CONTROL: a reader who scrolls up in that same moment is left where they scrolled to', () => {
  assert.equal(pinnedThenGrown({ by: 100 }).moved, 0);
  assert.equal(pinnedThenGrown({ by: 100, above: 400 }).moved, 0, 'the number alone is past the pin here; the message they were on has moved');
});

test('#11094: a pin takes a reader who was back in the conversation to be at the newest message', () => {
  const b = parked();
  b.scrollTop = 1700; b.__notePin();        // their own send, or the archive opening
  b._h[19] += 343;
  b.fire('scroll');
  assert.equal(b.__wasOnFloor, true);
});

test('#11094: a repaint landing between a picture growing and the size observer finds the reader still there', () => {
  const { b } = watched();
  b.scrollTop = 1700; b.fire('scroll');     // at the newest message, and its scroll event has run
  b._h[19] += 343;
  assert.equal(b.__atOwnPin(), true, 'setThread and paintThreadInto ask this');
  b._top -= 100;
  assert.equal(b.__atOwnPin(), false, 'CONTROL: the reader has scrolled, its event not run yet');
});

test('#11094: a slow scroll up in steps under a pixel leaves the newest message once it passes the slack', () => {
  const { b } = watched();
  b.scrollTop = 1700; b.fire('scroll');
  for (let i = 0; i < 12; i += 1) { b._top -= 0.5; b.fire('scroll'); }   // 6 px up, half a pixel at a time
  assert.equal(b.__wasOnFloor, false, 'each step was taken for the last pin, and then became it');
  assert.equal(b.__atOwnPin(), false);
});

test('#11094: a hidden box records no pin', () => {
  const b = parked();
  b._view = 0; b.__notePin();
  assert.equal(b.__wasOnFloor, false);
  assert.ok(!b.__pin);
});

test('#11094: a place a repaint restored is never taken for the page\'s last pin', () => {
  const { b } = watched();
  b.scrollTop = 1700; b.__notePin();
  b.__markReader();                         // a repaint put a reader back at the same number
  b._h[19] += 343;
  b.fire('scroll');
  assert.equal(b.__wasOnFloor, false);
});

test('#11094: every `X.scrollTop = X.scrollHeight` on these boxes records it', () => {
  const raw = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  /* Every `X.scrollTop = X.scrollHeight;` on the page. The assistant side chat (`th`, #asp-th) has no hold. */
  const pins = [...raw.matchAll(/\b(\w+)\.scrollTop = \1\.scrollHeight;/g)].filter((m) => m[1] !== 'th');
  assert.ok(pins.length >= 9, 'found ' + pins.length + ' pins; this arm expects five in the hold and pinToBottom and four in the room');
  // The very next statement, so the call of a pin close by cannot stand in for a missing one.
  for (const m of pins) {
    const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 200).trimStart();
    assert.ok(after.startsWith(m[1] + '.__notePin();') || after.startsWith('if (' + m[1] + '.__notePin) ' + m[1] + '.__notePin();'), 'a pin is not recorded, before: ' + after);
  }
  assert.match(raw, /room\.scrollTop = at;\s*if \(at === room\.scrollHeight && room\.__notePin\) room\.__notePin\(\);/, 'coming back from the Work view');
  const arch = pageFnSource('paintArch');
  assert.ok(arch.indexOf('.__watchPictures()') > arch.indexOf('box.innerHTML = '), 'the archive does not point the size watch at its pictures');
});

test('#11094: whether a reader is at the newest message is asked in one place', () => {
  const raw = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  /* A place that measures the gap itself does not know the page's own pin: it finds a reader gone whom nobody moved. */
  const own = raw.split('\n').filter((l) => /[<>]=? *THREAD_BOTTOM_SLACK/.test(l));
  assert.equal(own.length, 2, 'expected threadAtBottom and the scroll listener only, found:\n' + own.join('\n'));
  assert.match(pageFnSource('threadAtBottom'), /__atOwnPin\(\)/);
});

test('#11094: a box shown again reads the reader\'s place from its rows before any scroll', () => {
  /* Hidden, every row has no height, so a repaint then reads no place at all. Shown again with no scroll, a picture
     loading above the reader would find nothing to hold unless the place is read when the box gets its height back. */
  const { b, img, watching } = watched();
  const boxObserver = watching(b)[0];
  assert.ok(boxObserver, 'the hold watches the box itself');
  const heights = b._h.slice();
  b._view = 0; b._h = b._h.map(() => 0); boxObserver.fn([]);
  b.__markReader();
  assert.equal(b.__readAnchor, null, 'sanity: a hidden box gives no place to hold');
  b._h = heights; b._view = 300; boxObserver.fn([]);
  b._h[3] += 400;
  b.fire('load', { target: img });
  assert.equal(b.at(10), 50);
});
