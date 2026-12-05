'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#9925 review 1: the browser check drives paintCloudUpdateFailed directly, so deleting its call from the status
// handler left the check green (measured). This pins the call beside the abort note's, on the same successful read.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

test('the status handler paints the Cloud update note from the whole status answer, beside the abort note', () => {
  assert.match(PAGE, /paintUpdateAbort\(data\.updateAbort\);[^\n]*\n\s*paintCloudUpdateFailed\(data\);/);
});

test('the note has its own slot in the floating stack, next to the abort note', () => {
  assert.match(PAGE, /<div id="uabort-slot"><\/div>\s*(?:<!--[\s\S]*?-->\s*)?<div id="ufail-slot"><\/div>/);
});
