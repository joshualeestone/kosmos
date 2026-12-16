'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11213: the Android room's needs-you notice words every reason the board words, in the board's words.
 *
 * RoomsLogicTest.kt checks the same on the app's own map, but android.yml runs only on a change under android/, so a
 * reason added to web/index.html alone would go green there. This runs in the board's own suite. It reads both sources
 * and needs no Gradle.
 *
 *   node --test android.needswhy-11213.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const KOTLIN = fs.readFileSync(path.join(__dirname, 'android/app/src/main/java/io/kosmos/app/board/RoomsLogic.kt'), 'utf8');

/* The text from after `open` to the next `close`, each of which must be there. */
function between(source, open, close) {
  const at = source.indexOf(open);
  assert.notEqual(at, -1, `${open} was not found`);
  const end = source.indexOf(close, at);
  assert.notEqual(end, -1, `${open} has no end`);
  return source.slice(at + open.length, end);
}

function boardReasons(page) {
  // eslint-disable-next-line no-new-func
  return new Function('return {' + between(page, 'const PJ_NEEDS_WHY = {', '\n};') + '\n};')();
}

function appReasons(kotlin) {
  const lines = between(kotlin, 'val needsWhy: Map<String, Pair<String, String>> = mapOf(', '\n    )')
    .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  return Object.fromEntries(lines.map((line) => {
    const m = /^"(\w+)" to \("([^"]+)" to "([^"]+)"\),/.exec(line);
    assert.ok(m, `a needsWhy line this test cannot read: ${line}`);
    return [m[1], [m[2], m[3]]];
  }));
}

test('the Android room notice has the board\'s reasons, words and buttons', () => {
  const board = boardReasons(PAGE);
  assert.ok(board.other && board.delivery_stall && board.kos_refused, 'CONTROL: the board\'s table was read');
  assert.deepEqual(appReasons(KOTLIN), board);
});

test('CONTROL: a reason only the board has, or words that differ, are seen', () => {
  const added = PAGE.replace('const PJ_NEEDS_WHY = {', "const PJ_NEEDS_WHY = {\n  brand_new: ['Something new.', 'Open'],");
  assert.notDeepEqual(appReasons(KOTLIN), boardReasons(added));
  const reworded = KOTLIN.replace('"Kosmos needs you to look at it." to "Open"', '"Look at it." to "Open"');
  assert.notEqual(reworded, KOTLIN);
  assert.notDeepEqual(appReasons(reworded), boardReasons(PAGE));
});
