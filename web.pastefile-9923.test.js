'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9923: the board page holds a message holding a file's address on a phone on the first Send, in the chat with
 * an agent (sendTalk) and in a room (pjPostSend), as the iPhone app does (ios/Kosmos/BoardLogic.swift). These run the
 * page's own functions.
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
  return new Function(line('const PHONE_FILE_LINE = ') + '\n' + line('const PHONE_FILE_WARNED = ') + '\n'
    + grab('function holdsPhoneFileAddress(') + '\n' + grab('function phoneFileHold(') + '\n'
    + 'return { holdsPhoneFileAddress, phoneFileHold, PHONE_FILE_LINE, PHONE_FILE_WARNED };')();
}

test('kosmos#9923: a phone file address is found the way the iPhone app finds it', () => {
  const { holdsPhoneFileAddress: holds } = load();
  for (const s of [
    'file:///var/mobile/Library/SMS/Attachments/ab/12/IMG_0001.pdf',
    'file:///private/var/mobile/Library/SMS/x.pdf',
    'FILE:///var/containers/Shared/AppGroup/1/File Provider Storage/a.docx',
    'see this: file:///var/mobile/Containers/Data/x.png please',
  ]) assert.equal(holds(s), true, s);
  for (const s of [
    'file:///Users/me/report.pdf',             // a computer's file address: the board's machine may reach it
    'file:///VAR/MOBILE/x.pdf',                 // iOS writes these folders in lower case
    'myfile:///var/mobile/x.pdf',               // not the scheme on its own
    '/var/mobile/Library/SMS/x.pdf',            // no scheme
    'https://example.com/var/mobile/x',
    '',
  ]) assert.equal(holds(s), false, 'CONTROL: ' + s);
  assert.equal(holds(null), false);
});

test('kosmos#9923: the first Send is held with the line; the same words again go; an edit re-arms it', () => {
  const api = load();
  const el = { textContent: '' };
  const words = 'file:///var/mobile/Library/SMS/Attachments/a.pdf';
  assert.equal(api.phoneFileHold('talk', words, el), true, 'held');
  assert.equal(el.textContent, api.PHONE_FILE_LINE);
  assert.match(api.PHONE_FILE_LINE, /not the file/);
  assert.equal(api.phoneFileHold('talk', words, el), false, 'a second press on the same words sends them');
  assert.equal(api.PHONE_FILE_WARNED.talk, null, 'and a send re-arms it');
  assert.equal(api.phoneFileHold('talk', words, el), true, 'so the next such message is held again');
  assert.equal(api.phoneFileHold('talk', words + ' (the report)', el), true, 'an edit is held again');
  assert.equal(api.phoneFileHold('room', words + ' (the report)', el), true, 'the room keeps its own state');
  el.textContent = 'untouched';
  assert.equal(api.phoneFileHold('talk', 'hello', el), false, 'CONTROL: ordinary words go at once');
  assert.equal(el.textContent, 'untouched', 'and say nothing');
});

test('kosmos#9923: both composers ask before they send', () => {
  const talk = grab('async function sendTalk(');
  const at = talk.indexOf("phoneFileHold('talk', text, document.getElementById('d-say-msg'))");
  assert.ok(at > 0, 'the chat with an agent');
  assert.ok(at < talk.indexOf('TALK_SENDING = true'), 'before the send starts');
  const room = grab('async function pjPostSend(');
  const r = room.indexOf("if (phoneFileHold('room', text, msg)) { pjRoomAnnounce(PHONE_FILE_LINE); return; }");
  assert.ok(r > 0, 'the room, read out too');
  assert.ok(r < room.indexOf('PJ_POSTING = true'), 'before the post starts');
  assert.ok(r > room.indexOf('const text = input.value;'), 'on the words as they go, after any file names are filled in');
});
