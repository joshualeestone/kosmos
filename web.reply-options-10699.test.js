'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10699 part 2 on the board page: an agent's reply offering answers (`kosmos reply --option`) draws them as
 * buttons, on the newest such reply only, until the person writes after it; a tap sends the answer through sendTalk
 * without the files waiting in the box. The functions are lifted from the shipped page (test-support/page.js).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const page = require('./test-support/page.js');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);

function sandbox(extra) {
  const ctx = vm.createContext({
    TALK_SENDING: false,
    esc: (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    ...extra,
  });
  vm.runInContext('var DM_OPTIONS_AT = null;\n' +   // var, so the test can set it as a property of the context
     page.liftAll(SCRIPT, ['dmOpenOptionsAt', 'dmReplyOptionsHtml', 'dmReplyOptionPress']), ctx);
  return ctx;
}
const agent = (at, extra) => ({ at, from: 'leo', text: 'q', ...extra });
const person = (at, extra) => ({ at, from: null, text: 'a', ...extra });

test('kosmos#10699: the newest reply with answers is the open one; a person\'s later row closes it; Kosmos rows do not', () => {
  const c = sandbox();
  const open = (rows) => c.dmOpenOptionsAt(rows);
  assert.equal(open([person('1'), agent('2', { options: ['Yes', 'No'] })]), '2');
  assert.equal(open([agent('1', { options: ['A'] }), agent('2', { options: ['B'] })]), '2', 'an older question\'s buttons stay up');
  assert.equal(open([agent('1', { options: ['A'] }), agent('2')]), '1', 'a plain follow-up from the agent does not close it');
  assert.equal(open([agent('1', { options: ['A'] }), person('2')]), null, 'answered by typing, still open');
  assert.equal(open([agent('1', { options: ['A'] }), person('2', { automatic: true })]), '1', 'an automatic row is not their answer');
  assert.equal(open([agent('1', { options: ['A'] }), { at: '2', kind: 'kosmos', text: 'notice' }]), '1');
  assert.equal(open([person('1')]), null);
  assert.equal(open([]), null);
});

test('kosmos#10699: buttons are drawn on the open row only, escaped, and off while a send is in the air', () => {
  const c = sandbox();
  const row = agent('2', { options: ['Yes', '<b>"No"</b>'] });
  c.DM_OPTIONS_AT = '2';
  const html = c.dmReplyOptionsHtml(row);
  assert.match(html, /role="group" aria-label="Answers"/);
  assert.equal((html.match(/class="dmopt"/g) || []).length, 2);
  assert.ok(!html.includes('dmchoice"') && !/class="[^"]*\bdmchoice\b/.test(html), 'an answer button carries the question menu\'s class, so its press and focus code reads it');
  assert.ok(html.includes('data-opt="&lt;b&gt;&quot;No&quot;&lt;/b&gt;"'), html);
  assert.ok(!html.includes('<b>'), 'an answer\'s words were drawn as markup');
  assert.ok(!html.includes('disabled'));
  c.TALK_SENDING = true;
  assert.equal((c.dmReplyOptionsHtml(row).match(/ disabled>/g) || []).length, 2);
  c.DM_OPTIONS_AT = '1';
  assert.equal(c.dmReplyOptionsHtml(row), '', 'a row that is not the open one drew buttons');
  c.DM_OPTIONS_AT = '2';
  assert.equal(c.dmReplyOptionsHtml(agent('2')), '', 'CONTROL: a row with no answers draws nothing');
});

test('kosmos#10699: a tap sends the answer\'s words with no files; a disabled button sends nothing', () => {
  const sent = [];
  const c = sandbox({ sendTalk: (...a) => { sent.push(a); } });
  const btn = (words, disabled) => ({ disabled: Boolean(disabled), getAttribute: (n) => (n === 'data-opt' ? words : null) });
  c.dmReplyOptionPress(btn('Not yet'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'Not yet');
  assert.equal(sent[0][1], undefined, 'a tapped answer named a file');
  assert.equal(sent[0][2].answer, true);
  c.dmReplyOptionPress(btn('Yes', true));
  assert.equal(sent.length, 1);
});

test('kosmos#10699: a tapped answer in sendTalk carries no files and no reply-to, and never takes or clears the box', () => {
  const src = page.lift(SCRIPT, 'sendTalk');
  assert.match(src, /const answer = Boolean\(opts && opts\.answer\)/);
  assert.match(src, /const pendingIds = attachment \? \[attachment\] : answer \? \[\] : attachList\(ATTACH_AGENT\)/);
  assert.match(src, /const replying = answer \? null : \(DM_REPLY\[sentName\] \|\| null\)/);
  assert.match(src, /tookBox = !answer && drawn/);
  assert.match(src, /if \(!answer && !tookBox && !flightMoved\(\) && say\.value\.trim\(\) === text\) \{ say\.value = ''/);
  assert.match(src, /if \(!answer && !tookBox && \(TALK_DRAFTS/);
  /* every other place sendTalk touches the box is gated on tookBox, which an answer never sets */
  assert.equal((src.match(/say\.value = ''/g) || []).length, 2, 'a new place empties the box: gate it on answer');
  /* the rebase onto main merged these with kosmos#10648's GIF lines by hand: pin that both survive */
  assert.match(src, /Look at the conversation before sending that GIF again\./, 'the unsure GIF line is gone');
  assert.match(src, /To send a GIF again, type \/giphy again\./, 'the failed GIF line is gone');
  assert.match(src, /if \(pendingIds\.length( && !attachment)?\) attachClear\(ATTACH_AGENT, sentName\)/, 'the box\'s files are cleared after a send that carried none');
});

test('kosmos#10699: a failed tap never says the answer is in the box; its line says to tap it again', () => {
  const src = page.lift(SCRIPT, 'sendTalk');
  assert.match(src, /const restoreUnsent = \(\) => \{\s*if \(answer\) return false;/);
  assert.match(src, /dmNotSentWhere\(unsure, false\) \+ \(unsure \|\| kept \? '' : ' Tap the answer again to send it\.'\)/);
  assert.equal((src.match(/dmNotSentWhere\(/g) || []).length, 2, 'every failure line goes through notSentWhere, which knows a tap');
  assert.equal((src.match(/notSentWhere\((true|false), (false|inThread)\)/g) || []).length, 3, 'CONTROL: the three failure lines');
  assert.match(src, /notSentWhere\(false, inThread\)/, 'a failed send that was kept closes the question: no tap-again line');
});

test('kosmos#10699: the open row is read from the whole thread, and none while searching', () => {
  const html = HTML;
  assert.ok(html.includes('DM_OPTIONS_AT = filtering ? null : dmOpenOptionsAt(allRows);'), 'the open row is not read from allRows, or is drawn while searching');
});

test('kosmos#10699: a focused answer button gets focus back after a repaint, only for the same question', () => {
  assert.ok(HTML.includes("const back = optAt && optAt === DM_OPTIONS_AT ? thread.querySelector('.dmopt[data-opt=\"' + CSS.escape(optFocus) + '\"]') : null;"));
  assert.ok(HTML.includes('DM_OPTIONS_AT_DRAWN = DM_OPTIONS_AT;'));
});

test('kosmos#10699: a question row\'s options never open buttons on the page (as on the iPhone)', () => {
  const c = sandbox();
  assert.equal(c.dmOpenOptionsAt([agent('1', { kind: 'question', options: ['A'] })]), null);
});
