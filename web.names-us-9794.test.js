'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9794 (Josh, 12-03): agent names come from the most popular U.S. first names, the top 500 female and male by
 * total births (Social Security Administration data). engine/names-us.json records the source and years; the page
 * carries the same lists as NAME_POOL_US, and the team screen's "Shorter names" and "Another" suggest from it, matching
 * the catalogue portrait's presentation.
 *
 *   node --test web.names-us-9794.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const vm = require('node:vm');
const page = require('./test-support/page');
const { build } = require('./tools/names-us');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const POOL = JSON.parse(fs.readFileSync(nodePath.join(__dirname, 'engine', 'names-us.json'), 'utf8'));

function pageScope() {
  const ctx = {};
  vm.runInNewContext([
    page.liftConst(SCRIPT, 'NAME_POOL_US'),
    page.liftConst(SCRIPT, 'NAME_POOL_SKIP'),
    page.lift(SCRIPT, 'namePoolFor'),
    'this.NAME_POOL_US = NAME_POOL_US; this.NAME_POOL_SKIP = NAME_POOL_SKIP; this.namePoolFor = namePoolFor;',
  ].join('\n'), ctx);
  return ctx;
}

test('#9794 the pool file records its source and years, and holds 500 female and 500 male names', () => {
  assert.equal(POOL.publisher, 'https://www.ssa.gov/oact/babynames/limits.html');
  assert.deepEqual(POOL.years, [2015, 2024]);
  assert.deepEqual(Object.keys(POOL.files), ['yob2015.txt', 'yob2016.txt', 'yob2017.txt', 'yob2018.txt', 'yob2019.txt', 'yob2020.txt', 'yob2021.txt', 'yob2022.txt', 'yob2023.txt', 'yob2024.txt']);
  for (const h of Object.values(POOL.files)) assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(POOL.female.length, 500);
  assert.equal(POOL.male.length, 500);
  assert.equal(new Set(POOL.female).size, 500, 'no name twice in the female list');
  assert.equal(new Set(POOL.male).size, 500, 'no name twice in the male list');
  // The SSA's own announcement for 2024 named Olivia and Liam first; over 2015 to 2024 they lead too.
  assert.equal(POOL.female[0], 'Olivia');
  assert.equal(POOL.male[0], 'Liam');
});

test('#9794 the page carries exactly the lists in engine/names-us.json', () => {
  const { NAME_POOL_US } = pageScope();
  assert.deepEqual([...NAME_POOL_US.female], POOL.female, 'rebuilt the file? copy the female list into NAME_POOL_US too');
  assert.deepEqual([...NAME_POOL_US.male], POOL.male, 'rebuilt the file? copy the male list into NAME_POOL_US too');
});

test('#9794 namePoolFor offers short names from the half of the pool that matches the portrait', () => {
  const { namePoolFor, NAME_POOL_SKIP } = pageScope();
  const women = namePoolFor('woman');
  const men = namePoolFor('man');
  const either = namePoolFor('nonbinary person');
  const any = namePoolFor(null);
  // Names in both lists are fewer (15 of 3 to 5 letters); two catalogue members of 112 draw from them, a team is at most
  // six rows, so 10 is plenty and the floor says so.
  for (const [list, label, floor] of [[women, 'woman', 100], [men, 'man', 100], [either, 'nonbinary', 10], [any, 'none', 200]]) {
    assert.ok(list.length >= floor, `${label}: enough names to offer (${list.length} of at least ${floor})`);
    for (const n of list) {
      assert.ok(n.length >= 3 && n.length <= 5, `${label}: ${n} is 3 to 5 letters`);
      assert.ok(!NAME_POOL_SKIP.has(n), `${label}: ${n} is a skipped name`);
    }
  }
  // Each list is drawn from its own half, and the controls show the halves differ.
  assert.ok(women.every((n) => POOL.female.includes(n)));
  assert.ok(men.every((n) => POOL.male.includes(n)));
  assert.ok(women.includes('Emma') && !women.includes('Liam'), 'a woman is offered Emma, never Liam');
  assert.ok(men.includes('Liam') && !men.includes('Emma'), 'a man is offered Liam, never Emma');
  // Anyone else is offered only names in both lists.
  assert.ok(either.every((n) => POOL.female.includes(n) && POOL.male.includes(n)));
  assert.ok(either.includes('Riley'), 'Riley is in both lists');
  // No presentation: either list, each name once.
  assert.ok(any.includes('Emma') && any.includes('Liam'));
  assert.equal(new Set(any).size, any.length);
  // A title-like name is in the data but never offered.
  assert.ok(POOL.male.includes('King') && !men.includes('King'));
});

test('#9794 the old hand-picked list is gone from the page', () => {
  assert.ok(!SCRIPT.includes('TC_SHORT_NAMES'));
  assert.ok(SCRIPT.includes('namePoolFor(m.presentation)'), 'the team screen suggests by the row\'s presentation');
  assert.ok(SCRIPT.includes("presentation: typeof m.presentation === 'string' ? m.presentation : null"), 'TC rows keep the server\'s presentation');
});

test('#9794 the builder ranks by total births over the years and checks every line', () => {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'names-us-'));
  fs.writeFileSync(nodePath.join(dir, 'yob2001.txt'), 'Ann,F,5\nBea,F,9\nCal,M,4\nDan,M,3\n');
  fs.writeFileSync(nodePath.join(dir, 'yob2002.txt'), 'Ann,F,6\nCal,M,1\nDan,M,7\n');
  const b = build(dir, 2001, 2002, 1);
  assert.deepEqual(b.female, ['Ann'], 'Ann 11 beats Bea 9: totals, not one year');
  assert.deepEqual(b.male, ['Dan'], 'Dan 10 beats Cal 5');
  assert.deepEqual(b.years, [2001, 2002]);
  assert.deepEqual(Object.keys(b.files), ['yob2001.txt', 'yob2002.txt']);
  fs.writeFileSync(nodePath.join(dir, 'yob2003.txt'), 'Ann,X,5\n');
  assert.throws(() => build(dir, 2003, 2003), /not an SSA line/);
});
