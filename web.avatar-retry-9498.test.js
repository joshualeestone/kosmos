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

function page() {
  let now = 0; let ids = 0;
  const timers = new Map(); const on = {}; const asks = [];
  const box = {
    document: { addEventListener: (type, fn, capture) => { assert.equal(capture, true, 'load and error do not bubble'); on[type] = fn; } },
    setTimeout: (fn, ms) => { ids += 1; timers.set(ids, { at: now + ms, fn }); return ids; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  vm.runInNewContext(PAGE.slice(from, to), box);
  const el = (tag, url) => {
    const t = { tagName: tag, isConnected: true, url, attr: tag === 'IMG' ? 'src' : 'href',
      getAttribute: (k) => (k === t.attr ? t.url : null),
      setAttribute: (k, v) => { assert.equal(k, t.attr); t.url = v; asks.push({ at: now, el: t, url: v }); } };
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
  return { el, run, asks, timers, error: (t) => on.error({ target: t }), load: (t) => on.load({ target: t }) };
}
const A = '/api/agent/alpha/avatar?v=3';
const YOU = '/api/you/avatar?v=0';

test('an agent\'s and the person\'s picture are asked for again at 5, 15, 35, 75 s, then every 60 s', () => {
  for (const url of [A, YOU]) {
    const p = page(); const img = p.el('IMG', url);
    p.error(img);
    for (let i = 0; i < 300; i += 1) { const n = p.asks.length; p.run(1000); if (p.asks.length > n) p.error(img); }
    assert.deepEqual(p.asks.map((x) => x.at), [5000, 15000, 35000, 75000, 135000, 195000, 255000], url);
    assert.ok(p.asks.every((x) => x.url === url), 'an <img> must keep its own address');
  }
});

test('an SVG image gets a new address each time; its count never piles up', () => {
  const p = page(); const im = p.el('image', A);
  p.error(im); p.run(5000); p.error(im); p.run(10000);
  assert.equal(p.asks.length, 2);
  assert.match(p.asks[0].url, /^\/api\/agent\/alpha\/avatar\?v=3&retry=\d+$/);
  assert.match(p.asks[1].url, /^\/api\/agent\/alpha\/avatar\?v=3&retry=\d+$/);
  assert.notEqual(p.asks[0].url, p.asks[1].url);
});

test('many elements of one picture cost one request a try, turn about, and all are asked once when it loads', () => {
  const p = page(); const els = [p.el('IMG', A), p.el('IMG', A), p.el('image', A), p.el('IMG', A)];
  els.forEach(p.error);
  p.run(5000); assert.equal(p.asks.length, 1); p.error(p.asks[0].el);
  p.run(10000); assert.equal(p.asks.length, 2);
  assert.notEqual(p.asks[0].el, p.asks[1].el, 'the same element was asked twice running');
  p.load(p.asks[1].el);
  assert.equal(p.asks.length, 2 + 3, 'the other three were not each asked once');
  assert.equal(new Set(p.asks.slice(1).map((x) => x.el)).size, 4);
  p.asks.slice(2).forEach((x) => p.load(x.el));
  p.run(300000);
  assert.equal(p.asks.length, 5, 'asked again after everything loaded');
  assert.equal(p.timers.size, 0);
});

test('a load during the wait cancels it, and a later failure starts at 5 s again', () => {
  const p = page(); const img = p.el('IMG', A);
  p.error(img); p.run(5000); p.error(img); p.run(3000);
  p.load(img); p.run(60000);
  assert.equal(p.asks.length, 1);
  p.error(img); p.run(4999); assert.equal(p.asks.length, 1); p.run(1); assert.equal(p.asks.length, 2);
});

test('a second error while one is waiting adds no second wait', () => {
  const p = page(); const img = p.el('IMG', A);
  p.error(img); p.run(1000); p.error(img);
  assert.equal(p.timers.size, 1);
  p.run(4000); assert.equal(p.asks.length, 1);
});

test('an element taken off the page, or pointed at another picture, is not asked; with none left the retry ends', () => {
  const p = page(); const gone = p.el('IMG', A); const moved = p.el('IMG', A);
  p.error(gone); p.error(moved);
  gone.isConnected = false; moved.url = YOU;
  p.run(300000);
  assert.equal(p.asks.length, 0);
  assert.equal(p.timers.size, 0);
});

test('an element whose ask never answers does not end the retry', () => {
  const p = page(); const img = p.el('IMG', A);
  p.error(img); p.run(15000);
  assert.equal(p.asks.length, 2, 'no second try without an error between');
});

test('anything else that fails is left alone', () => {
  const p = page();
  for (const t of [p.el('IMG', '/api/agent/alpha/file?x=1'), p.el('IMG', 'https://elsewhere.example/api/you/avatar'), p.el('SCRIPT', A),
    p.el('IMG', '/api/agent/alpha/avatars'), { tagName: undefined }, null]) p.error(t);
  p.run(300000);
  assert.equal(p.asks.length, 0);
});
