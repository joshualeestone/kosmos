'use strict';
/**
 * kosmos#11627 slice 2: the page half of Allow once. The question box offers Allow once and Don't allow only while the
 * agent asks (body.heldCommand); each posts exactly the command it holds, for the agent shown, then tells the agent.
 *
 *   node --test web.irreversible-allow-11627.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

test('#11627 the box is in the question area, hidden until the thread route sends a held command', () => {
  const qask = HTML.indexOf('<div class="qask" id="d-qask" hidden>');
  const held = HTML.indexOf('<div id="d-qask-held" hidden>');
  assert.ok(qask > 0 && held > qask, 'Allow once is not inside the question box');
  assert.match(HTML, /body\.answerNote \|\| body\.codexHooks \|\| body\.importsAsk \|\| body\.heldCommand/);
  assert.match(HTML, /const heldNow = body\.asking && body\.heldCommand/);
});

test('#11627 both answers post the command shown, for the agent shown, then tell the agent', () => {
  const at = HTML.indexOf('async function answerHeldFromBox(yes)');
  assert.ok(at > 0);
  const fn = HTML.slice(at, at + 2600);
  assert.match(fn, /'\/api\/irreversible-allow'/);
  assert.match(fn, /\{ agent: forAgent, command: shown\.command \} : \{ agent: forAgent, command: shown\.command, answer: 'no' \}/);
  assert.match(fn, /shown\.forAgent !== CURRENT\.sessionName\) return/);
  assert.match(fn, /fetch\('\/api\/agent\/' \+ encodeURIComponent\(forAgent\) \+ '\/thread'/);
  assert.match(HTML, /getElementById\('d-qask-held-allow'\)\.addEventListener\('click', \(\) => answerHeldFromBox\(true\)\)/);
  assert.match(HTML, /getElementById\('d-qask-held-no'\)\.addEventListener\('click', \(\) => answerHeldFromBox\(false\)\)/);
});
