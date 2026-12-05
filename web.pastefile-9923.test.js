'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9923: the board page holds a message holding a file's address on a phone on the first Send, in every box that
 * sends a person's words to an agent (sendTalk, pjPostSend, pjSend, sendTerm, tkSayPost, asbSend), as the iPhone app
 * does (ios/Kosmos/BoardLogic.swift). These run the page's own functions; web.term-compose-967.test.js runs sendTerm
 * with the real hold.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function grab(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n}', at) + 2);
}
function line(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n', at));
}
function load() {
  // eslint-disable-next-line no-new-func
  return new Function(line('const PHONE_FILE_LINE = ') + '\n' + line('const PHONE_FILE_LINE_ELSEWHERE = ') + '\n' + line('const PHONE_FILE_WARNED = ') + '\n' + line('const PHONE_FILE_ARM_MS = ') + '\n'
    + grab('function holdsPhoneFileAddress(') + '\n' + grab('function phoneFileHold(') + '\n'
    + 'return { holdsPhoneFileAddress, phoneFileHold, PHONE_FILE_LINE, PHONE_FILE_LINE_ELSEWHERE, PHONE_FILE_WARNED };')();
}

test('kosmos#9923: a phone file address is found the way the iPhone app finds it', () => {
  const { holdsPhoneFileAddress: holds } = load();
  for (const s of [
    'file:///var/mobile/Library/SMS/Attachments/ab/12/IMG_0001.pdf',
    'file:///private/var/mobile/Library/SMS/x.pdf',
    'FILE:///var/containers/Shared/AppGroup/1/File Provider Storage/a.docx',
    'see this: file:///var/mobile/Containers/Data/x.png please',
    'file:///var/mobile/Library/SMS/Attachments/ab/My%20Report.pdf',   // percent-encoded, as iOS writes a space
    '(file:///var/mobile/Library/SMS/x.pdf)',
    '<file:///private/var/containers/Bundle/Application/x/y.pdf>',
  ]) assert.equal(holds(s), true, s);
  for (const s of [
    'file:///Users/me/report.pdf',             // a computer's file address: the board's machine may reach it
    'file:///VAR/MOBILE/x.pdf',                 // iOS writes these folders in lower case
    'myfile:///var/mobile/x.pdf',               // not the scheme on its own
    '/var/mobile/Library/SMS/x.pdf',            // no scheme
    'https://example.com/var/mobile/x',
    'file://localhost/var/mobile/x.pdf',        // a host in the address is not what iOS hands over
    '',
  ]) assert.equal(holds(s), false, 'CONTROL: ' + s);
  assert.equal(holds(null), false);
});

test('kosmos#9923: the first Send is held with the line; the same words again go; an edit re-arms it', () => {
  const api = load();
  const el = { textContent: '' };
  const words = 'file:///var/mobile/Library/SMS/Attachments/a.pdf';
  assert.equal(api.phoneFileHold('talk:april', words, el), true, 'held');
  assert.equal(el.textContent, api.PHONE_FILE_LINE);
  assert.match(api.PHONE_FILE_LINE, /not the file/);
  assert.equal(api.phoneFileHold('talk:april', words, el), false, 'a second press on the same words sends them');
  assert.equal(api.PHONE_FILE_WARNED['talk:april'], null, 'and a send re-arms it');
  api.phoneFileHold('talk:april', words, el);
  api.PHONE_FILE_WARNED['talk:april'].at -= 121000;   // the person came back to it more than two minutes later
  assert.equal(api.phoneFileHold('talk:april', words, el), true, 'an old line does not count as the second press');
  api.PHONE_FILE_WARNED['talk:april'] = null;
  assert.equal(api.phoneFileHold('talk:april', words, el), true, 'so the next such message is held again');
  assert.equal(api.phoneFileHold('talk:april', words + ' (the report)', el), true, 'an edit is held again');
  assert.equal(api.phoneFileHold('room:p1', words + ' (the report)', el), true, 'the room keeps its own state');
  assert.equal(api.phoneFileHold('talk:april', words, el), true, 'a line shown for one agent');
  assert.equal(api.phoneFileHold('talk:mona', words, el), true, 'is not used up by another agent');
  el.textContent = 'untouched';
  assert.equal(api.phoneFileHold('talk:april', 'hello', el), false, 'CONTROL: ordinary words go at once');
  assert.equal(el.textContent, 'untouched', 'and say nothing');
});

test('kosmos#9923: every box that sends words to an agent asks before it sends', () => {
  const cases = [   // [function, the hold, the first line that changes anything for the send]
    ['async function sendTalk(', "if (phoneFileHold('talk:' + CURRENT.sessionName, text, document.getElementById('d-say-msg'))) return;", 'TALK_SENDING = true'],
    ['async function pjPostSend(', "if (phoneFileHold('room:' + PJ_CURRENT, text, msg)) { pjRoomAnnounce(PHONE_FILE_LINE); return; }", 'PJ_POSTING = true'],
    ['async function pjSend(', "if (phoneFileHold('thread:' + PJ_CURRENT + ':' + who, text, msg, PHONE_FILE_LINE_ELSEWHERE)) { pjAnnounce(PHONE_FILE_LINE_ELSEWHERE); return; }", 'PJ_SENDING = true'],
    ['async function sendTerm(', "if (phoneFileHold('term:' + CURRENT.sessionName, text, msg, PHONE_FILE_LINE_ELSEWHERE)) return;", 'TERM_SENDING = true'],
    ['async function tkSayPost(', "if (phoneFileHold('task:' + PJ_CURRENT + '#' + TK_OPEN, text, msg, PHONE_FILE_LINE_ELSEWHERE)) return;", 'go.disabled = true'],
    ['async function asbSend(', "if (phoneFileHold('asb:' + row.sessionName, text, msg, PHONE_FILE_LINE_ELSEWHERE)) return;", '  ASB.sending = true;\n'],
  ];

  for (const [sig, call, start] of cases) {
    const body = grab(sig);
    const at = body.indexOf(call);
    assert.ok(at > 0, sig + ' holds it');
    assert.ok(body.indexOf(start) > at, sig + ' before the send starts');
    const textAt = sig === 'async function sendTalk(' ? body.indexOf('if (!CURRENT) return;') : body.indexOf('const text = ');   // sendTalk's words are its argument
    assert.ok(textAt >= 0 && at > textAt, sig + ' on the words as they go');
  }
  const talk = grab('async function sendTalk(');
  assert.ok(talk.indexOf('phoneFileHold(') > talk.indexOf('dmChoiceBlocksSend('), 'after a choice in the air');
  const term = grab('async function sendTerm(');
  assert.ok(term.indexOf('phoneFileHold(') > term.indexOf('if (TERM_SENDING)'), 'a press while one is in flight is told so, and keeps its line');
  const thread = grab('async function pjSend(');
  assert.ok(thread.indexOf('phoneFileHold(') > thread.indexOf("Say something first."), 'after the thread refuses for its own reasons');
  const room = grab('async function pjPostSend(');
  assert.ok(room.indexOf('phoneFileHold(') > room.indexOf('const text = input.value;'), 'after file names are filled in');
});

test('kosmos#9923: the page holds no lookbehind, which iOS 16.0 to 16.3 cannot parse (one stops the whole script)', () => {
  const scripts = PAGE.split('<script').slice(1).map((x) => x.slice(0, x.indexOf('</script>')));
  assert.ok(scripts.join('').length > 100000, 'CONTROL: the page script was read');
  const hits = scripts.join('\n').split('\n').filter((l) => /\(\?<[!=]/.test(l));
  assert.deepEqual(hits, []);
  assert.ok(/\(\?<[!=]/.test('/(?<!x)y/'), 'CONTROL: the probe finds one');
});

test('kosmos#9923: boxes with no + button say where to add the file; the same line again is read out again', async () => {
  const api = load();
  assert.match(api.PHONE_FILE_LINE, /the \+ button instead/);
  assert.match(api.PHONE_FILE_LINE_ELSEWHERE, /in your chat with the agent, or in the project's room/);
  const el = { textContent: '' };
  const words = 'file:///var/mobile/Library/SMS/a.pdf';
  api.phoneFileHold('term:april', words, el, api.PHONE_FILE_LINE_ELSEWHERE);
  assert.equal(el.textContent, api.PHONE_FILE_LINE_ELSEWHERE);
  api.PHONE_FILE_WARNED['term:april'].at -= 121000;
  assert.equal(api.phoneFileHold('term:april', words, el, api.PHONE_FILE_LINE_ELSEWHERE), true);
  assert.equal(el.textContent, '', 'cleared first, so the live region speaks it again');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(el.textContent, api.PHONE_FILE_LINE_ELSEWHERE, 'then written back');
});
