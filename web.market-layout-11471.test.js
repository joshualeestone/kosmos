'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11471: the marketplace's shelves, art, one-word names and single-agent categories are in two places: the page's
   own constants, so the store never waits on one more request, and web/market-layout.json, which the phone apps read
   through GET /api/market/layout. This holds them equal, so a change made on one side only is a red test. The constants
   are read out of the page and run here. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const LAYOUT = JSON.parse(fs.readFileSync(path.join(__dirname, 'web', 'market-layout.json'), 'utf8'));
function constant(name, close) {
  const at = PAGE.indexOf('\nconst ' + name + ' = ');
  assert.notEqual(at, -1, 'web/index.html has no ' + name);
  const end = PAGE.indexOf(close, at);
  assert.notEqual(end, -1, name + ' has no end');
  return new Function(PAGE.slice(at, end + close.length) + '\nreturn ' + name + ';')();
}
for (const [key, name, close] of [['shelves', 'MARKET_SHELVES', '\n];'], ['art', 'MARKET_ART', '};'], ['teamWords', 'MARKET_TEAM_WORD', '};'], ['singleCategories', 'MARKET_SINGLE_CATS', '\n];']]) {
  test(`#11471 web/market-layout.json's ${key} is the page's ${name}`, () => {
    const page = constant(name, close);
    assert.ok(Object.keys(page).length > 3, `CONTROL: ${name} was read whole`);
    assert.deepEqual(LAYOUT[key], page);
  });
}
test('#11471 every category name the page gives is one word (a heading it does not know shows as the catalogue has it)', () => {
  const words = Object.values(constant('MARKET_TEAM_WORD', '};')).concat(constant('MARKET_SINGLE_CATS', '\n];').map((c) => c.name));
  assert.ok(words.length > 20, 'CONTROL: the names were read');
  assert.deepEqual(words.filter((w) => !/^[A-Z][a-z]+$/.test(w)), []);
});
