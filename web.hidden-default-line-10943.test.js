'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10943: the line under the accounts when a removed default Claude account is signed in again and hidden
   (acctHiddenDefaultHtml), lifted from the page and run. Review 6: agents that run on it are named by their board
   name, singular and plural, and escaped; nothing hidden draws nothing. LAST is the board's real cards.
     node --test web.hidden-default-line-10943.test.js */
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'hidden-default-10943-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');

const BOARD = fleet.install([fleet.agent('ada', { displayName: 'Ada' }), fleet.agent('bo', { displayName: 'Bo <b>' })]);
const LAST = BOARD.agents;
test.after(() => { try { BOARD.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const SCRIPT = page.scriptOf(fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// eslint-disable-next-line no-new-func
const f = new Function('LAST', 'esc', `${page.lift(SCRIPT, 'acctHiddenDefaultHtml')}\nreturn acctHiddenDefaultHtml;`)(LAST, esc);
const sess = (display) => LAST.find((a) => a.name === display).sessionName;

test('kosmos#10943: nothing hidden draws nothing; hidden with no agents offers Show it alone', () => {
  assert.equal(f(null), '');
  const h = f({ email: 'owner@example.com' });
  assert.match(h, /A Claude account you removed is signed in on this computer again, and is hidden\. <button[^>]*data-show-hidden-default>Show it<\/button>/);
  assert.doesNotMatch(h, / runs? on it/);
});

test('kosmos#10943 review 6: agents on the hidden account are named by board name, singular and plural, escaped', () => {
  assert.ok(sess('Ada') && sess('Ada') !== 'Ada', 'the card must have a session name that differs from its board name, or the lookup is untested');
  assert.match(f({ agents: [sess('Ada')] }), /hidden\. Ada runs on it\. <button/);
  assert.match(f({ agents: [sess('Ada'), sess('Bo <b>'), 'gone'] }), /hidden\. Ada, Bo &lt;b&gt;, gone run on it\. <button/);
});
