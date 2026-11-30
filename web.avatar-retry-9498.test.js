'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9498: the retry of a picture that failed to load, lifted from the page and run against a small stand-in for the
 * DOM with its own clock. The rendered behaviour is docs/browser-checks/render-chart-picture-9498.js.
 *
 *   node --test web.avatar-retry-9498.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const from = PAGE.indexOf('const AVATAR_RETRY_FIRST_MS');
const to = PAGE.indexOf('/* The grid and the list in the chosen order, now.', from);
assert.ok(from > -1 && to > from, 'the retry moved');

function page(spread = 0) {
  let now = 0; let ids = 0;
  const timers = new Map(); const on = {}; const asks = []; const tries = [];
  const cancelled = [];
  class FakeImage { set src(v) { if (v === '') { cancelled.push(this.url); return; } this.url = v; tries.push({ at: now, url: v, img: this }); } }
  const box = {
    Image: FakeImage, Date: { now: () => now }, Math: { min: Math.min, random: () => spread },
    document: { addEventListener: (type, fn, capture) => { assert.equal(capture, true, 'load and error do not bubble'); on[type] = fn; } },
    setTimeout: (fn, ms) => { ids += 1; timers.set(ids, { at: now + ms, fn }); return ids; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  vm.runInNewContext(PAGE.slice(from, to), box);
  const el = (tag, url) => {
    const t = { tagName: tag, isConnected: true, url, attr: tag === 'IMG' ? 'src' : 'href', set: [],
      getAttribute: (k) => (k === t.attr ? t.url : null),
      setAttribute: (k, v) => { assert.equal(k, t.attr); t.url = v; t.set.push(v); asks.push({ at: now, el: t, url: v }); } };
    return t;
  };
  const run = (ms) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  };
  const answer = (i = tries.length - 1) => { if (tries[i].img.onload) tries[i].img.onload(); };
  return { el, run, asks, tries, cancelled, answer, timers, error: (t) => on.error({ target: t }), load: (t) => on.load({ target: t }) };
}
const A = '/api/agent/alpha/avatar?v=3';
const YOU = '/api/you/avatar?v=0';

test('an agent\'s and the person\'s address are tried at 5, 15, 35, 75 s, then every 60 s, each at its own new address', () => {
  for (const url of [A, YOU]) {
    const p = page(); p.error(p.el('IMG', url)); p.run(300000);
    assert.deepEqual(p.tries.map((x) => x.at), [5000, 15000, 35000, 75000, 135000, 195000, 255000], url);
    assert.equal(new Set(p.tries.map((x) => x.url)).size, 7);
    assert.ok(p.tries.every((x) => x.url.replace(/&retry=\d+$/, '') === url));
    assert.equal(p.asks.length, 0, 'an element was asked for while its address still fails');
  }
});

test('when a try loads, every waiting element is asked for once: an <img> emptied and back at its own address, the SVG images at the one that loaded', () => {
  const p = page(); const els = [p.el('IMG', A), p.el('IMG', A), p.el('image', A), p.el('image', A)];
  els.forEach(p.error); p.run(5000);
  assert.equal(p.tries.length, 1, 'one request a try, however many elements');
  p.answer();
  assert.deepEqual(els[0].set, ['', A]); assert.deepEqual(els[1].set, ['', A]);
  for (const e of [els[2], els[3]]) assert.deepEqual(e.set, [p.tries[0].url], 'the SVG images do not share the address that loaded');
  p.run(300000);
  assert.equal(p.tries.length, 1, 'tried again after it loaded'); assert.equal(p.timers.size, 0);
});

test('an SVG image\'s count never piles up', () => {
  const p = page(); const im = p.el('image', A);
  for (let i = 0; i < 2; i += 1) { p.error(im); p.run(60000 * (i + 1)); p.answer(); }
  assert.match(im.url, /^\/api\/agent\/alpha\/avatar\?v=3&retry=\d+$/);
});

test('an element that loads by itself is not asked for; with none left the tries end', () => {
  const p = page(); const one = p.el('IMG', A); const two = p.el('IMG', A);
  p.error(one); p.error(two); p.load(one); p.run(5000); p.answer();
  assert.deepEqual([one.set.length, two.set.length], [0, 2]);
  const q = page(); const only = q.el('IMG', A);
  q.error(only); q.load(only); q.run(300000);
  assert.equal(q.tries.length, 0); assert.equal(q.timers.size, 0);
});

test('a second error while one is waiting adds no second wait, and a failure a minute after a good try starts at 5 s again', () => {
  const p = page(); const img = p.el('IMG', A);
  p.error(img); p.run(1000); p.error(img);
  assert.equal(p.timers.size, 1);
  p.run(4000); p.answer(); assert.equal(p.tries.length, 1);
  p.run(60000);
  p.error(img); p.run(4999); assert.equal(p.tries.length, 1); p.run(1); assert.equal(p.tries.length, 2);
});

test('an element taken off the page, or pointed at another picture, is not asked; with none left the tries end', () => {
  const p = page(); const gone = p.el('IMG', A); const moved = p.el('IMG', A); const kept = p.el('IMG', A);
  [gone, moved, kept].forEach(p.error); p.run(5000);
  gone.isConnected = false; moved.url = YOU; p.answer();
  assert.deepEqual([gone.set.length, moved.set.length, kept.set.length], [0, 0, 2]);
  const q = page(); const off = q.el('IMG', A); q.error(off); off.isConnected = false; q.run(300000);
  assert.equal(q.tries.length, 0); assert.equal(q.timers.size, 0);
});

test('a try that answers late, after another settled it, asks for nothing twice', () => {
  const p = page(); const img = p.el('IMG', A);
  p.error(img); p.run(15000); assert.equal(p.tries.length, 2);
  p.answer(1); p.answer(0);
  assert.equal(img.set.length, 2);
  assert.deepEqual(p.cancelled, [p.tries[0].url], 'the try that never answered was not cancelled');
});

test('anything else that fails is left alone', () => {
  const p = page();
  for (const t of [p.el('IMG', '/api/agent/alpha/file?x=1'), p.el('IMG', 'https://elsewhere.example/api/you/avatar'), p.el('SCRIPT', A),
    p.el('IMG', '/api/agent/alpha/avatars'), p.el('IMG', ''), { tagName: undefined }, null]) p.error(t);
  p.run(300000);
  assert.equal(p.tries.length, 0);
});

test('an element that fails again after its address loaded goes on waiting longer, not from 5 s', () => {
  const p = page(); const img = p.el('IMG', A); p.error(img);
  for (let i = 0; i < 400; i += 1) { const n = p.tries.length; p.run(1000); if (p.tries.length > n) { p.answer(); p.error(img); } }
  assert.deepEqual(p.tries.map((x) => x.at), [5000, 15000, 35000, 75000, 135000, 195000, 255000, 315000, 375000]);
});

test('a wait is up to a fifth longer, never shorter', () => {
  const p = page(0.999); p.error(p.el('IMG', A)); p.run(5000); assert.equal(p.tries.length, 0); p.run(1000); assert.equal(p.tries.length, 1);
});
