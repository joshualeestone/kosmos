'use strict';
/**
 * kosmos#11627 slice 2: the page half of Allow once. The question box shows the held command and an Allow once button
 * only while the agent asks (body.heldCommand), and the button posts exactly the command shown, for the agent shown.
 *
 *   node --test web.irreversible-allow-11627.test.js
 */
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

test('#11627 Allow once posts the command shown, for the agent shown', () => {
  const at = HTML.indexOf("getElementById('d-qask-held-allow').addEventListener('click'");
  assert.ok(at > 0);
  const fn = HTML.slice(at, at + 1800);
  assert.match(fn, /'\/api\/irreversible-allow'/);
  assert.match(fn, /JSON\.stringify\(\{ agent: forAgent, command: shown\.command \}\)/);
  assert.match(fn, /shown\.forAgent !== CURRENT\.sessionName\) return/);
});
