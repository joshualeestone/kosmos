'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/** kosmos#9521: in the Tasks view a parent starts folded; a person's own choice, a search, and a row waiting on them beat it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
function lift(name) {
  const start = PAGE.indexOf('\nfunction ' + name + '(') + 1;
  assert.ok(start > 0, name + ' is on the page');
  let depth = 0;
  for (let i = PAGE.indexOf('{', PAGE.indexOf(')', start)); i < PAGE.length; i++) { if (PAGE[i] === '{') depth++; else if (PAGE[i] === '}' && --depth === 0) return PAGE.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}
/* The row is stubbed to say what it was given; everything that decides is the page's own. */
const ROW = "function tskRow(t, at) { return '[' + t.number + (at.folded ? ' folded' : '') + ']'; }";
function shown(rows, st) {
  const TSK = { q: '', fold: new Set(), opened: new Set(), ...st };
  const src = ROW + '\nconst tskKey = (t) => t.projectId + "#" + t.number;\n' + lift('tskFolded') + '\n' + lift('taskNest') + '\n' + lift('tskList') + '\nreturn tskList;';
  return (waits) => new Function('TSK', src)(TSK)(rows, waits);
}
const row = (number, parent, state) => ({ projectId: 'p', number, parent: parent === undefined ? null : parent, state: state || 'open' });
const FAMILY = [row(1), row(2, 1), row(3, 1), row(4, 2), row(5)];
const said = (html) => (html.match(/\[(\d+)( folded)?\]/g) || []).map((s) => s.slice(1, -1));

test('#9521: a parent starts folded and its whole family is left out; a task with no family is not folded away', () => {
  assert.deepEqual(said(shown(FAMILY, {})(false)), ['1 folded', '5 folded']);   // a leaf says folded too: nothing hides under it
});
test('#9521: opening a parent shows its children; folding it again hides them', () => {
  const st = { opened: new Set(['p#1']) };
  assert.deepEqual(said(shown(FAMILY, st)(false)).map((s) => s.split(' ')[0]), ['1', '2', '3', '5'], 'the inner parent is still folded');
  assert.deepEqual(said(shown(FAMILY, { opened: new Set(['p#1', 'p#2']) })(false)).map((s) => s.split(' ')[0]), ['1', '2', '4', '3', '5']);
  assert.deepEqual(said(shown(FAMILY, { fold: new Set(['p#1']) })(true)).map((s) => s.split(' ')[0]), ['1', '5'], 'a person\'s own fold beats even the waiting group');
});
test('#9521: a search shows everything that matches, folded or not by default', () => {
  assert.deepEqual(said(shown(FAMILY, { q: 'x' })(false)).map((s) => s.split(' ')[0]), ['1', '2', '4', '3', '5']);
  assert.deepEqual(said(shown(FAMILY, { q: '   ' })(false)).map((s) => s.split(' ')[0]), ['1', '5'], 'a blank search is no search');
  assert.deepEqual(said(shown(FAMILY, { q: 'x', fold: new Set(['p#1']) })(false)).map((s) => s.split(' ')[0]), ['1', '5'], 'a person\'s own fold stands in a search');
});
test('#9521: the group waiting on the person is not folded, nor any parent above a row that is', () => {
  assert.deepEqual(said(shown(FAMILY, {})(true)).map((s) => s.split(' ')[0]), ['1', '2', '4', '3', '5']);
  const asks = [row(1), row(2, 1), row(3, 1), row(4, 2, 'decision'), row(5)];
  assert.deepEqual(said(shown(asks, {})(false)).map((s) => s.split(' ')[0]), ['1', '2', '4', '3', '5'], 'a deep waiting row keeps every parent above it open');
  const own = [row(1, null, 'decision'), row(2, 1)];
  assert.deepEqual(said(shown(own, {})(false)).map((s) => s.split(' ')[0]), ['1'], 'a waiting PARENT may fold its ordinary children');
});
test('#9521: open work under a finished parent is not folded behind it, and a finished family still folds', () => {
  assert.deepEqual(said(shown([row(1, null, 'closed'), row(2, 1, 'open')], {})(false)).map((s) => s.split(' ')[0]), ['1', '2']);
  assert.deepEqual(said(shown([row(1, null, 'closed'), row(2, 1, 'closed')], {})(false)).map((s) => s.split(' ')[0]), ['1']);
});
test('#9521: a family opened for a waiting row stays open once the row is answered', () => {
  const st = { opened: new Set() };
  const asks = [row(1), row(2, 1, 'decision'), row(3, 1)];
  const list = shown(asks, st);
  assert.deepEqual(said(list(false)).map((s) => s.split(' ')[0]), ['1', '2', '3']);
  asks[1].state = 'open';
  assert.deepEqual(said(list(false)).map((s) => s.split(' ')[0]), ['1', '2', '3'], 'the answered row took its family away');
  const mine = { opened: new Set(), fold: new Set(['p#1']) };
  assert.deepEqual(said(shown([row(1), row(2, 1, 'decision')], mine)(false)).map((s) => s.split(' ')[0]), ['1'], 'a person\'s own fold stands');
});
