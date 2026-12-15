'use strict';
/* kosmos#11102 (Mona Lisa's review, via Splinter 2026-12-14): the store's subtitle said "each" team has its work already
   planned, but only the workflow teams do (37 of 114 when this was written). Both copies, the page's own and the one
   marketRender sets, say "some", as the 0.8.62 What's New line does. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

test('#11102 the store subtitle says some teams have their work planned, not each', () => {
  const some = PAGE.split('Ready-made teams of agents, some with their work already planned.').length - 1;
  assert.equal(some, 2, 'the page copy and the one set in script');
  assert.doesNotMatch(PAGE, /Ready-made teams of agents, each\b/);
});
