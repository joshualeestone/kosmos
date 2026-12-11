'use strict';
require('./test-support/tmpscope'); // every suite test file loads it first (#9104), temp dirs or not
/* kosmos#10835: the wake 'hello' Kosmos sends when an agent is started or restarted is drawn in the direct message as
   Kosmos's quiet line, never as a bubble on the person's own side. Lifts the page's own dmRow. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8'));
/* dmRow needs most of the page to draw an ordinary row, so the first thing it does after the wake check (when the row
   is not one) is stubbed to throw PAST: a row that throws PAST went on to be drawn as a message; the wake returns first. */
const PAST = new Error('drawn as an ordinary message');
function dmRowWith(globals) {
  return new Function(...Object.keys(globals), page.liftAll(SCRIPT, ['esc', 'pjSentence', 'dmRow']) + '\nreturn dmRow;')(...Object.values(globals));
}
const GLOBALS = { CURRENT: null, pjWhenLive: () => { throw PAST; } };
const AT = '2026-12-11T14:00:00.000Z';
const wake = (extra) => ({ id: 'm1', at: AT, text: 'hello', from: null, automatic: true, delivery: { state: 'placed' }, ...extra });

test('kosmos#10835: the wake hello is Kosmos\'s line, says whom it woke, and is never the person\'s bubble', () => {
  const dmRow = dmRowWith(GLOBALS);
  const html = dmRow(wake(), 'Casey <b>');
  assert.match(html, /class="msg-valve dm-kosmos dm-wake"/, 'Kosmos\'s quiet band');
  assert.doesNotMatch(html, /class="msg( you)?"/, 'drawn as a message bubble');
  assert.match(html, />Kosmos said hello to wake Casey &lt;b&gt;\.</, 'the line, with the name escaped');
  assert.match(dmRow(wake({ delivery: { state: 'could_not' } }), 'Casey'), /Kosmos tried to say hello to wake Casey, but it did not reach them\./);
  assert.match(dmRow(wake({ delivery: { state: 'unconfirmed' } }), 'Casey'), /Kosmos said hello to wake Casey\. It may not have reached them\./);
  // Only `placed` claims the hello was said: a missing or unknown delivery reads as not reached.
  for (const delivery of [undefined, {}, { state: 'weird' }]) {
    assert.match(dmRow(wake({ delivery }), 'Casey'), /but it did not reach them\.</, JSON.stringify(delivery || null));
  }
  // A failure carries its reason, escaped.
  assert.match(dmRow(wake({ delivery: { state: 'could_not', because: 'it is waiting on <you>' } }), 'Casey'),
    /did not reach them\. It is waiting on &lt;you&gt;\.?</);
  for (const delivery of [{ state: 'placed' }, { state: 'unconfirmed' }, { state: 'could_not', because: 'x' }, undefined]) {
    assert.doesNotMatch(dmRow(wake({ delivery }), 'Casey'), /\u2014/, 'no em dash');
  }
});

test('kosmos#10835: the person\'s own hello, an automatic line that is not the wake, and the agent\'s hello stay as they were', () => {
  const dmRow = dmRowWith(GLOBALS);
  // CONTROLS: each differs from the wake in one field, so each proves that field is what decides.
  for (const [what, row] of [
    ['typed by the person', wake({ automatic: undefined })],
    ['an automatic line with other words', wake({ text: 'hello there' })],
    ['an automatic hello with a file', wake({ attachments: [{ id: 'f1', name: 'a.txt' }] })],
  ]) {
    assert.throws(() => dmRow(row, 'Casey'), (e) => e === PAST, what + ' was drawn as the wake');
  }
  assert.throws(() => dmRow(wake({ from: 'casey' }), 'Casey'), (e) => e === PAST, 'the agent saying hello was drawn as the wake');
  // CONTROL for the marker itself: the wake row never reaches it.
  assert.doesNotThrow(() => dmRow(wake(), 'Casey'));
});

test('kosmos#10835: a reply that quotes the wake hello names Kosmos, not the person', () => {
  const who = new Function('dmWho', page.liftAll(SCRIPT, ['dmReplyWho']) + '\nreturn dmReplyWho;')((from) => 'agent:' + from);
  assert.equal(who(wake(), 'Casey'), 'Kosmos');
  // CONTROLS: the person's typed hello is still theirs, and the agent's is still the agent's.
  assert.equal(who(wake({ automatic: undefined }), 'Casey'), 'You');
  assert.equal(who(wake({ text: 'hi' }), 'Casey'), 'You');
  assert.equal(who(wake({ from: 'casey' }), 'Casey'), 'agent:casey');
});

test('kosmos#10835: dmRow and dmReplyWho recognise the wake by the very same line', () => {
  const lines = SCRIPT.split('\n').filter((l) => l.includes('// kosmos#10835 wake shape'));
  assert.equal(lines.length, 2, 'one copy in dmRow, one in dmReplyWho');
  assert.equal(lines[0].trim(), lines[1].trim(), 'the two copies of the wake shape have drifted apart');
  assert.match(page.lift(SCRIPT, 'dmRow'), /kosmos#10835 wake shape/);
  assert.match(page.lift(SCRIPT, 'dmReplyWho'), /kosmos#10835 wake shape/);
});

test('kosmos#10835: what the page sends to wake an agent is exactly what dmRow recognises as the wake', () => {
  // The senders keep their literal request (the iPhone's logic test pins it), so this ties the two ends together:
  // a change to the wake's words in a sender that is not made in the recogniser goes red here.
  const sent = [...SCRIPT.matchAll(/JSON\.stringify\(\{ text: '([^']*)', automatic: true \}\)/g)].map((x) => x[1]);
  assert.ok(sent.length >= 2, 'the page\'s wake senders (sendWakeHello, postWakeHello) were not found: ' + sent.length);
  const shape = SCRIPT.split('\n').find((l) => l.includes('// kosmos#10835 wake shape'));
  const known = (shape.match(/m\.text === '([^']*)'/) || [])[1];
  for (const t of sent) assert.equal(t, known, 'a sender wakes with "' + t + '" but the row is recognised by "' + known + '"');
});
