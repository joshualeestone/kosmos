'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11115 slice 1: the current-decision pin of a direct conversation (engine/chatpins.js). The data root is a
 * sandbox set before any require.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chatpins-11115-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const pins = require('./chatpins');
const chat = require('./chat');

const AT1 = '2026-12-14T10:00:00.000Z';
const AT2 = '2026-12-14T10:05:00.000Z';
const AT3 = '2026-12-14T10:09:00.000Z';

function writeThread(agent, messages, extra = {}) {
  const file = chat.threadFile(chat.DIRECT, agent);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: chat.DIRECT, agent, messages, ...extra }));
}

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => {
  fs.rmSync(pins.fileFor(), { force: true });
  writeThread('leo', [
    { at: AT1, text: 'Which day do we ship?' },
    { at: AT2, from: 'leo', text: 'We ship on Friday.\nThe notes go out the day before.' },
    { at: AT3, from: 'leo', text: 'x'.repeat(400) },
  ]);
});

test('#11115: the file sits in the sandboxed data root', () => {
  assert.ok(pins.fileFor().startsWith(SANDBOX), pins.fileFor());
});

test('#11115: a conversation with no pin reads as none, and so does a missing file', () => {
  assert.equal(pins.pinOf('leo'), null);
});

test('#11115: a pin keeps the row, who set it, when, and the start of its words', () => {
  const r = pins.setPin('leo', { at: AT2, from: 'leo', by: 'the person' }, Date.parse('2026-12-14T11:00:00Z'));
  assert.equal(r.ok, true, r.because);
  assert.equal(r.replaced, null);
  assert.deepEqual(pins.pinOf('leo'), {
    at: AT2, from: 'leo', by: 'the person', setAt: '2026-12-14T11:00:00.000Z',
    excerpt: 'We ship on Friday.\nThe notes go out the day before.', cut: false,
  });
  assert.equal(pins.pinOf('mara'), null, 'another conversation is untouched');
});

test('#11115: the excerpt is the first 280 characters', () => {
  assert.equal(pins.setPin('leo', { at: AT3, from: 'leo', by: 'leo' }).ok, true);
  assert.equal(pins.pinOf('leo').excerpt.length, pins.EXCERPT_MAX);
});

test('#11115: the person\'s own message may be pinned; from "" names the person\'s rows', () => {
  const r = pins.setPin('leo', { at: AT1, from: '', by: 'leo' });
  assert.equal(r.ok, true, r.because);
  assert.equal(r.pin.from, '');
  assert.equal(r.pin.by, 'leo');
  assert.equal(pins.setPin('leo', { at: AT1, from: 'leo' }).status, 404, 'the agent sent nothing at that time');
});

test('#11115: one pin per conversation: a newer pin replaces it and says which', () => {
  pins.setPin('leo', { at: AT1, from: '', by: 'the person' }, 1000);
  const r = pins.setPin('leo', { at: AT2, from: 'leo', by: 'leo' }, 2000);
  assert.equal(r.ok, true);
  assert.equal(r.replaced.at, AT1);
  assert.equal(pins.pinOf('leo').at, AT2);
  assert.equal(pins.pinOf('leo').by, 'leo');
  const again = pins.setPin('leo', { at: AT2, from: 'leo', by: 'the person' }, 3000);
  assert.equal(again.replaced, null, 'pinning the same message again replaces nothing');
});

test('#11115: a time no message has is refused, and so are two messages sharing one time', () => {
  const none = pins.setPin('leo', { at: '2026-12-14T09:00:00.000Z', by: 'leo' });
  assert.equal(none.ok, false);
  assert.equal(none.status, 404);
  writeThread('leo', [{ at: AT1, from: 'leo', text: 'one' }, { at: AT1, from: 'leo', text: 'two' }]);
  const two = pins.setPin('leo', { at: AT1, from: 'leo', by: 'leo' });
  assert.equal(two.status, 409);
  assert.match(two.because, /share that time/);
  assert.equal(fs.existsSync(pins.fileFor()), false, 'a refused pin wrote nothing');
});

test('#11115: Kosmos\'s own line is never a decision', () => {
  writeThread('leo', [{ at: AT1, from: 'leo', kosmos: true, text: 'leo is out of usage' }]);
  assert.equal(pins.setPin('leo', { at: AT1, by: 'the person' }).status, 404);
});

test('#11115: shapes are refused before anything is read', () => {
  assert.equal(pins.setPin('', { at: AT1 }).status, 400);
  assert.equal(pins.setPin('leo', { at: '' }).status, 400);
  assert.equal(pins.setPin('leo', { at: 7 }).status, 400);
  assert.equal(pins.setPin('leo', { at: 'x'.repeat(65) }).status, 400);
  assert.equal(pins.setPin('leo', { at: AT1, from: 5 }).status, 400);
  assert.equal(pins.setPin('no.such', { at: AT1 }).status, 404, 'a name no file can be kept under');
  assert.equal(fs.existsSync(pins.fileFor()), false);
});

test('#11115: a mask is applied to the words before they are kept', () => {
  const r = pins.setPin('leo', { at: AT2, from: 'leo', by: 'x', mask: (t) => t.replace('Friday', '[masked]') });
  assert.match(r.pin.excerpt, /^We ship on \[masked\]/);
});

test('#11115: unpin removes the pin and the file; an absent pin is not an error', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  assert.deepEqual(pins.clearPin('leo'), { ok: true, cleared: true });
  assert.equal(pins.pinOf('leo'), null);
  assert.equal(fs.existsSync(pins.fileFor()), false);
  assert.deepEqual(pins.clearPin('leo'), { ok: true, cleared: false });
});

test('#11115: clearPinAt takes the pin off only when it names that message', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  assert.deepEqual(pins.clearPinAt('leo', AT1), { ok: true, cleared: false });
  assert.equal(pins.pinOf('leo').at, AT2);
  assert.deepEqual(pins.clearPinAt('leo', AT2), { ok: true, cleared: true });
  assert.equal(pins.pinOf('leo'), null);
});

test('#11115: clearPinAt with a sender clears only that sender\'s row at that time', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  assert.deepEqual(pins.clearPinAt('leo', AT2, ''), { ok: true, cleared: false }, 'the person\'s row at that time is not the pinned one');
  assert.equal(pins.pinOf('leo').at, AT2);
  assert.deepEqual(pins.clearPinAt('leo', AT2, 'leo'), { ok: true, cleared: true });
});

test('#11115: pinRowGone is true only when the conversation was read and the pinned row is not in it', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  const pin = pins.pinOf('leo');
  assert.equal(pins.pinRowGone('leo', pin), false, 'the row is there (control)');
  writeThread('leo', [{ at: AT1, text: 'A new conversation under the same name.' }]);
  assert.equal(pins.pinRowGone('leo', pin), true, 'the row is gone');
  assert.equal(pins.pinRowGone('leo', { ...pin, from: '' }), true, 'a row at that time from someone else is not it');
  assert.equal(pins.pinRowGone('nobody-here', pin), true, 'no conversation kept under that name');
  assert.equal(pins.pinOf('leo').at, AT2, 'reading changes nothing in the file');
});

test('#11115: onlyIfNone (an Undo) refuses while another decision is pinned, and pins when there is none', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  const r = pins.setPin('leo', { at: AT1, from: '', onlyIfNone: true });
  assert.equal(r.ok, false); assert.equal(r.status, 409); assert.equal(r.newer, true);
  assert.equal(pins.pinOf('leo').at, AT2, 'the newer pin stays');
  pins.clearPin('leo');
  assert.equal(pins.setPin('leo', { at: AT1, from: '', onlyIfNone: true }).ok, true, 'with nothing pinned it is put back (control)');
});

test('#11115: pinRowGone keeps its answer only while the conversation file is unchanged', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  const pin = pins.pinOf('leo');
  assert.equal(pins.pinRowGone('leo', pin), false);
  const file = chat.threadFile(chat.DIRECT, 'leo');
  fs.writeFileSync(file, JSON.stringify({ project: chat.DIRECT, agent: 'leo', messages: [{ at: AT1, text: 'only this one now' }] }));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.equal(pins.pinRowGone('leo', pin), true, 'a changed file is read again');
});

test('#11115: a pin whose message is gone counts as no pin: nothing is replaced and an Undo is not refused', () => {
  pins.setPin('leo', { at: AT2, from: 'leo' });
  writeThread('leo', [{ at: AT1, text: 'A new conversation under the same name.' }]);
  const file = chat.threadFile(chat.DIRECT, 'leo');
  fs.utimesSync(file, new Date(), new Date(Date.now() + 9000));
  const r = pins.setPin('leo', { at: AT1, from: '', onlyIfNone: true });
  assert.equal(r.ok, true, r.because);
  assert.equal(r.replaced, null);
});

test('#11115: a row only in an earlier part of a long conversation can be pinned, and is not read as gone', () => {
  const file = chat.threadFile(chat.DIRECT, 'kip');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const old = '2026-01-01T00:00:00.000Z';
  const many = [{ at: old, from: 'kip', text: 'the oldest decision' }]
    .concat(Array.from({ length: chat.MAX_MESSAGES - 1 }, (_, i) => ({ at: new Date(Date.parse('2026-02-01T00:00:00Z') + i * 1000).toISOString(), from: 'kip', text: 'm' + i })));
  fs.writeFileSync(file, JSON.stringify({ project: chat.DIRECT, agent: 'kip', messages: many }));
  assert.equal(chat.appendMessage(chat.DIRECT, 'kip', { text: 'one more', delivery: { state: chat.DELIVERY.PLACED } }).recorded, true);
  const now = chat.readThread(chat.DIRECT, 'kip');
  assert.ok(now.continues, 'the conversation rolled over (control)');
  assert.ok(!now.messages.some((m) => m.at === old), 'the row is no longer in the latest file (control)');
  const r = pins.setPin('kip', { at: old, from: 'kip' });
  assert.equal(r.ok, true, r.because);
  assert.equal(pins.pinRowGone('kip', pins.pinOf('kip')), false, 'a pin in an earlier part is still shown');
  assert.equal(pins.setPin('kip', { at: '2025-01-01T00:00:00.000Z', from: 'kip' }).status, 404, 'a time in no part is refused');
});

test('#11115: an agent key such as __proto__ is an ordinary key', () => {
  const all = pins.readAll();
  assert.equal(Object.getPrototypeOf(all), null);
  fs.mkdirSync(path.dirname(pins.fileFor()), { recursive: true });
  fs.writeFileSync(pins.fileFor(), JSON.stringify({ ['__proto__']: { at: AT1, from: '', by: 'x', setAt: 'a', excerpt: 'e' } }));
  assert.equal(pins.pinOf('__proto__').at, AT1);
  assert.equal(pins.pinOf('leo'), null);
});

test('#11115: a file that does not parse reads as no pin, and the next write sets it aside and starts fresh', () => {
  fs.mkdirSync(path.dirname(pins.fileFor()), { recursive: true });
  fs.writeFileSync(pins.fileFor(), '{not json');
  assert.equal(pins.pinOf('leo'), null);
  assert.equal(pins.setPin('leo', { at: AT2, from: 'leo' }, 5000).ok, true);
  assert.ok(fs.existsSync(pins.fileFor() + '.broken-5000'), 'the unreadable file was kept aside');
  assert.equal(pins.pinOf('leo').at, AT2);
});

test('#11115: a stored pin that does not read cleanly is left out', () => {
  fs.mkdirSync(path.dirname(pins.fileFor()), { recursive: true });
  fs.writeFileSync(pins.fileFor(), JSON.stringify({ leo: { at: AT2, from: 'leo', by: 'x', setAt: 'a', excerpt: 'ok' }, mara: { at: 5 }, kip: [] }));
  assert.equal(pins.pinOf('leo').excerpt, 'ok');
  assert.equal(pins.pinOf('mara'), null);
  assert.equal(pins.pinOf('kip'), null);
});

test('#11115: a pin survives a restart: it is read back from the file by a fresh copy of the module', () => {
  pins.setPin('leo', { at: AT2, from: 'leo', by: 'the person' }, 7000);
  delete require.cache[require.resolve('./chatpins')];
  const fresh = require('./chatpins');
  assert.equal(fresh.pinOf('leo').at, AT2);
  assert.equal(fresh.pinOf('leo').by, 'the person');
});

test('#11115: pinWords gives the whole of a 281-character pinned message; the pin keeps 280', () => {
  const LONG = 'y'.repeat(280) + 'Z';
  writeThread('leo', [{ at: AT1, from: 'leo', text: LONG }]);
  assert.equal(pins.setPin('leo', { at: AT1, from: 'leo', by: 'the person' }).ok, true);
  assert.equal(pins.pinOf('leo').excerpt.length, 280);
  const got = pins.pinWords('leo');
  assert.equal(got.status, 'ok');
  assert.equal(got.words, LONG);
  assert.deepEqual(pins.pinWords('nobody-here'), { status: 'none' });
  writeThread('leo', [{ at: AT2, from: 'leo', text: 'another' }]);
  assert.equal(pins.pinWords('leo').status, 'gone');
});

test('#11115: a pin says cut only when the words were longer than 280; two rows at its time give no whole words', () => {
  writeThread('leo', [{ at: AT1, from: 'leo', text: 'a'.repeat(280) }, { at: AT2, from: 'leo', text: 'b'.repeat(281) }]);
  assert.equal(pins.setPin('leo', { at: AT1, from: 'leo', by: 'leo' }).pin.cut, false, 'exactly 280 is not cut');
  assert.equal(pins.pinOf('leo').cut, false, 'cut: false is kept in the file, so no reader falls back to the length');
  assert.equal(pins.setPin('leo', { at: AT2, from: 'leo', by: 'leo' }).pin.cut, true);
  assert.equal(pins.pinOf('leo').cut, true, 'cut is kept in the file');
  writeThread('leo', [{ at: AT2, from: 'leo', text: 'b'.repeat(281) }, { at: AT2, from: 'leo', text: 'another at the same time' }]);
  const two = pins.pinWords('leo');
  assert.equal(two.status, 'ambiguous');
  assert.equal(two.pin.at, AT2);
});
