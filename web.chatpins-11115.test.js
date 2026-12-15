'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11115 slice 1: the direct conversation's "Current decision" strip. Lifted from the page's real script:
   dmPinLine draws the pin, dmPinSet paints the strip from the thread read's `pinned` (null when there is none: the strip
   stays hidden and empty, the control), dmPinReset clears it when another agent is opened, dmPinRefusal words a refused
   pin. The menu item, Unpin and Undo are checked by their wiring in the page. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const os = require('node:os');
/* The page's CURRENT is an agent card, so a real one from test-support/fleet (#fixture-discipline), in a sandbox set before
   the fleet loads. */
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chatpins-web-'));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chatpins-web-w-'));
const fleet = require('./test-support/fleet');
let LEO = null;
const leoCard = () => (LEO = LEO || fleet.install([fleet.agent('leo')]).agents[0]);

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// fetch: the whole-message read (dmPinFetchWhole); by default one that never answers, so a test sees the strip while it reads.
function lift(doc, current, fetch = () => new Promise(() => {})) {
  return new Function('document', 'esc', 'CURRENT', 'fetch', page.liftConst(SCRIPT, 'DM_PIN') + '\n'
    + ['DM_PIN_EXCERPT', 'dmPinKey', 'dmPinMayBeCut'].map((n) => page.liftConst(SCRIPT, n)).join('\n') + '\n'
    + page.liftAll(SCRIPT, ['dmWho', 'dmPinLine', 'dmPinSet', 'dmPinReset', 'dmPinRefusal', 'dmPinFetchWhole'])
    + '\nreturn { dmPinLine, dmPinSet, dmPinReset, dmPinRefusal, DM_PIN };')(doc, esc, current, fetch);
}
function withStrip(current = leoCard(), fetch) {
  let html = '';
  const el = { hidden: true, dataset: {}, paints: 0, contains: () => false, querySelector: () => null };
  Object.defineProperty(el, 'innerHTML', { get: () => html, set: (v) => { html = v; el.paints++; } });
  return { el, f: lift({ getElementById: (id) => (id === 'd-dmpin' ? el : null), activeElement: null, body: {} }, current, fetch) };
}
const PIN = { at: '2026-12-14T10:05:00.000Z', from: 'leo', by: 'the person', setAt: '2026-12-14T11:00:00.000Z', excerpt: 'We ship on Friday.\nThe notes go out the day before.' };

test('the pin reads: who wrote it and its words (one line until opened), who pinned it, and Unpin', () => {
  const { f } = withStrip();
  const line = f.dmPinLine(PIN, 'Leo');
  assert.match(line, /^<div class="pj-pin">/, 'closed');
  assert.match(line, /<button type="button" class="pj-pin-tx" data-dmpin-open aria-expanded="false"><b>Leo<\/b> We ship on Friday\.\nThe notes go out the day before\.<\/button>/,
    'the agent by the name the page shows; the whole of what was kept is in the line (the CSS cuts it to one line)');
  assert.match(line, /<span class="pj-pin-by">pinned by you<\/span>/);
  assert.match(line, /<button type="button" class="linkish" data-dmpin-unpin aria-label="Unpin the current decision">Unpin<\/button>/);
  const own = f.dmPinLine({ ...PIN, from: '', by: 'leo' }, 'Leo');
  assert.match(own, /<b>You<\/b>/, 'the person\'s own message');
  assert.match(own, /pinned by Leo/, 'pinned by the agent, under its name');
  assert.match(f.dmPinLine({ ...PIN, by: '' }, 'Leo'), /<span class="pj-pin-by">pinned<\/span>/, 'a process nobody could name: no name');
});

test('words from a message are escaped', () => {
  const { f } = withStrip();
  const x = f.dmPinLine({ ...PIN, from: '<b>x</b>', by: '<i>ada</i>', excerpt: '<img src=x onerror=alert(1)>' }, 'Leo');
  assert.doesNotMatch(x, /<img|<b>x<\/b>|<i>ada/, x);
});

test('the strip is named Current decision; CONTROL: a read with no pin leaves it hidden and empty', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', null, 'Leo');
  assert.equal(el.hidden, true, 'CONTROL: no pin, no strip');
  assert.equal(el.innerHTML, '');
  f.dmPinSet('leo', PIN, 'Leo');
  assert.equal(el.hidden, false);
  assert.match(el.innerHTML, /^<div class="pj-pins-h" id="d-dmpin-h" tabindex="-1">Current decision<\/div><div class="pj-pin">/);
  assert.equal(el.dataset.session, 'leo', 'the strip records whose conversation it was painted for');
  f.dmPinSet('leo', { excerpt: 'no time' }, 'Leo');
  assert.equal(el.hidden, true, 'a pin with no time is not drawn');
});

test('opened, the line says so; a pin that goes away closes', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', PIN, 'Leo');
  f.DM_PIN.open = true;
  f.dmPinSet('leo', PIN, 'Leo');
  assert.match(el.innerHTML, /<div class="pj-pin open">/);
  assert.match(el.innerHTML, /data-dmpin-open aria-expanded="true"/);
  f.dmPinSet('leo', null, 'Leo');
  assert.equal(f.DM_PIN.open, false, 'unpinned elsewhere: no open state left to come back');
});

test('an Unpin leaves an Undo line while there is no pin; CONTROL: an Undo for another conversation is not shown', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', PIN, 'Leo');
  f.DM_PIN.undo = { session: 'leo', pin: PIN, busy: false, timer: 0 };
  f.dmPinSet('leo', null, 'Leo');
  assert.equal(el.hidden, false, 'no pin, but the Undo line shows');
  assert.match(el.innerHTML, /Unpinned the current decision\.<\/span><button type="button" class="linkish" data-dmpin-undo aria-label="Undo unpin the current decision">Undo<\/button>/);
  f.dmPinSet('leo', PIN, 'Leo');
  assert.doesNotMatch(el.innerHTML, /data-dmpin-undo/, 'pinned again: the Undo line goes');
  f.DM_PIN.undo = { session: 'mara', pin: PIN, busy: false, timer: 0 };
  f.dmPinSet('leo', null, 'Leo');
  assert.equal(el.hidden, true, 'CONTROL: another conversation\'s Undo');
});

test('the strip repaints only when it changes, so a poll does not move focus off Unpin', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', PIN, 'Leo'); const n = el.paints;
  f.dmPinSet('leo', JSON.parse(JSON.stringify(PIN)), 'Leo');
  assert.equal(el.paints, n, 'the same pin painted again');
  f.dmPinSet('leo', { ...PIN, excerpt: 'new' }, 'Leo');
  assert.equal(el.paints, n + 1, 'CONTROL: a changed pin repaints');
});

test('opening another agent clears the last one\'s strip, open line and Undo', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', PIN, 'Leo');
  f.DM_PIN.open = true;
  f.DM_PIN.undo = { session: 'leo', pin: PIN, busy: false, timer: 0 };
  f.dmPinSet('mara', null, 'Mara');
  assert.equal(el.hidden, true);
  assert.equal(el.innerHTML, '');
  assert.equal(f.DM_PIN.open, false);
  assert.equal(f.DM_PIN.undo, null);
  assert.equal(el.dataset.session, 'mara');
  f.dmPinReset('kip');
  assert.equal(f.DM_PIN.session, 'kip');
});

test('#11115: a pin painted since an Unpin ends that Unpin\'s Undo; with no pin the Undo stays (control)', () => {
  const { el, f } = withStrip();
  f.dmPinSet('leo', PIN, 'Leo');   // this conversation is open
  f.DM_PIN.undo = { session: 'leo', pin: PIN, busy: false, timer: 0 };   // as an Unpin leaves it
  f.dmPinSet('leo', null, 'Leo');
  assert.ok(f.DM_PIN.undo, 'no pin: the Undo is still offered');
  assert.match(el.innerHTML, /data-dmpin-undo/);
  f.dmPinSet('leo', { ...PIN, at: '2026-12-14T12:00:00.000Z' }, 'Leo');
  assert.equal(f.DM_PIN.undo, null, 'a newer decision ends it');
  f.dmPinSet('leo', null, 'Leo');
  assert.doesNotMatch(el.innerHTML, /data-dmpin-undo/, 'and it does not come back when that one goes');
});

test('a refused pin is worded by why: gone (404), two at one time (409), anything else the plain try-again', () => {
  const { f } = withStrip();
  assert.match(f.dmPinRefusal({ status: 404 }), /no longer in this conversation/);
  assert.match(f.dmPinRefusal({ status: 409 }), /share that time/);
  assert.equal(f.dmPinRefusal({ status: 503 }), 'We could not pin it. Try again.');
  assert.equal(f.dmPinRefusal({ status: 0 }), 'We could not pin it. Try again.', 'the board did not answer');
});

test('wiring: the strip sits above the direct thread; every read paints it; the menu offers the pin only on a stored direct message', () => {
  assert.match(HTML, /<section class="pj-pins dm-pin" id="d-dmpin" aria-labelledby="d-dmpin-h" hidden><\/section>\n\s*<div class="dm-earlier-wrap">[^\n]*\n\s*<div class="dmthread" id="d-dmthread"><\/div>/, 'above the thread, not in it');
  const talk = page.liftAll(SCRIPT, ['paintTalk']);
  assert.match(talk, /dmPinSet\(sessionName, body\.pinned, name\)/);
  assert.match(talk, /DM_PIN\.session !== sessionName\) dmPinReset\(sessionName\)/, 'another agent opened: its strip goes before any read');
  const open = page.liftAll(SCRIPT, ['msgMenuOpen']);
  assert.match(open, /const hasDmPin = host === 'd-dmthread' && row\.getAttribute\('data-kosmos'\) !== '1' && !!\(row\.querySelector && row\.querySelector\('\.rxns\[data-at\]'\)\);/);
  assert.match(open, /getElementById\('msg-menu-dmpin'\)\.hidden = !hasDmPin;/);
  assert.match(open, /id="msg-menu-dmpin">Pin as the current decision<\/button>/);
  assert.match(open, /if \(item\.id === 'msg-menu-dmpin'\) \{ msgMenuClose\(true\); dmPinMessage\(r\); return; \}/);
});

test('wiring: Pin, Unpin and Undo post the right bodies; Unpin and Undo guard against a second send; Undo lasts eight seconds', () => {
  const send = page.liftAll(SCRIPT, ['dmPinSend']);
  assert.match(send, /'\/thread\/pin', \{ method: 'POST'/);
  assert.match(SCRIPT, /const got = await dmPinSend\(session, u\.pin\.at, typeof u\.pin\.from === 'string' \? u\.pin\.from : undefined, true\);/, 'Undo asks to put it back only if nothing is pinned now');
  const pin = page.liftAll(SCRIPT, ['dmPinMessage']);
  assert.match(pin, /let got = await dmPinSend\(session, at, own \? '' : session\);\n  if \(!own && got\.status === 404\) got = await dmPinSend\(session, at, undefined, false, true\);/, 'the person\'s own says \'\', an agent\'s row names the agent, and a 404 is asked again among the agent\'s rows');
  assert.match(SCRIPT, /'\/thread\/unpin', \{ method: 'POST', headers: \{ 'content-type': 'application\/json' \}, body: JSON\.stringify\(pin \? \{ at: pin\.at, from: typeof pin\.from === 'string' \? pin\.from : null \} : \{\}\) \}/, 'Unpin names the pin it shows');
  assert.match(SCRIPT, /if \(!ok && newer\) \{\n    msgToast\('A newer decision was pinned meanwhile, so it was left pinned\.'\);/);
  assert.match(SCRIPT, /if \(!t \|\| !session \|\| strip\.dataset\.session !== session\) return;/, 'a strip painted for another conversation answers nothing');
  assert.match(SCRIPT, /if \(!b \|\| DM_PIN\.busy\) return;/);
  assert.match(SCRIPT, /if \(!u \|\| u\.session !== session \|\| u\.busy\) return;/);
  assert.match(SCRIPT, /if \(u\) u\.timer = setTimeout\(expire, 8000\);\n  DM_PIN\.undo = u;/);
});

test('#11115: dmPinSend sends from and ifNone only when given, and reads a refusal for a newer pin', async () => {
  const sent = [];
  const answer = { status: 409, ok: false, body: { error: 'x', newer: true } };
  const fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { status: answer.status, ok: answer.ok, json: async () => answer.body }; };
  const { dmPinSend, dmPinRefusal } = new Function('fetch', page.liftAll(SCRIPT, ['dmPinSend', 'dmPinRefusal']) + '\nreturn { dmPinSend, dmPinRefusal };')(fetch);
  const got = await dmPinSend('leo', 'A', undefined, true);
  await dmPinSend('leo', 'B', '');
  await dmPinSend('leo', 'C');
  assert.deepEqual(sent.map((s) => s.body), [{ at: 'A', ifNone: true }, { at: 'B', from: '' }, { at: 'C' }]);
  assert.equal(sent[0].url, '/api/agent/leo/thread/pin');
  assert.equal(got.newer, true);
  assert.match(dmPinRefusal(got), /newer decision was pinned meanwhile/);
  assert.match(dmPinRefusal({ status: 409 }), /share that time/, 'a 409 that is not a newer pin keeps its own words (control)');
});

test('#11115: Kosmos\'s own notice in the agent\'s name is marked, and the menu offers no pin on it', () => {
  assert.match(SCRIPT, /return '<div class="msg" data-mid="' \+ midOf\(m\) \+ '"' \+ \(m\.kosmos === true \? ' data-kosmos="1"' : ''\) \+ '>' \+ av/);
  assert.match(SCRIPT, /const hasDmPin = host === 'd-dmthread' && row\.getAttribute\('data-kosmos'\) !== '1' && /);
});

test('#11115: opened, a 281-character decision shows the whole read words; until then it says shortened (Splinter 12-14)', () => {
  const { el, f } = withStrip();
  const WHOLE = 'w'.repeat(280) + 'Z';
  const pin = { ...PIN, excerpt: WHOLE.slice(0, 280) };
  f.dmPinSet('leo', pin, 'Leo');
  f.DM_PIN.open = true;
  f.dmPinSet('leo', pin, 'Leo');
  assert.match(el.innerHTML, /Shortened: reading the whole message\./);
  assert.doesNotMatch(el.innerHTML, /wZ/);
  f.DM_PIN.full = { key: [pin.at, pin.from, pin.setAt].join('|'), words: WHOLE };
  f.dmPinSet('leo', { ...pin }, 'Leo');
  assert.match(el.innerHTML, /wZ<\/button>/, 'the whole words are not drawn');
  assert.doesNotMatch(el.innerHTML, /Shortened/);
  f.DM_PIN.full = { key: [pin.at, pin.from, pin.setAt].join('|'), failed: true };
  f.dmPinSet('leo', { ...pin, excerpt: pin.excerpt }, 'Leo');
  assert.match(el.innerHTML, /Shortened to its first 280 characters: the whole message could not be read just now\./);
  // CONTROL: 279 characters opens with no shortened line.
  const { el: el2, f: g } = withStrip();
  g.dmPinSet('leo', { ...PIN, excerpt: 'c'.repeat(279) }, 'Leo');
  g.DM_PIN.open = true;
  g.dmPinSet('leo', { ...PIN, excerpt: 'c'.repeat(279) }, 'Leo');
  assert.doesNotMatch(el2.innerHTML, /Shortened/);
});

test('#11115: a long decision pinned while the strip is open is read too; the server\'s cut decides, not the length', async () => {
  const reads = [];
  const WHOLE = 'v'.repeat(300) + 'END';
  const { el, f } = withStrip(undefined, async (url) => { reads.push(url); return { ok: true, json: async () => ({ pinned: LONGPIN, words: WHOLE }) }; });
  const LONGPIN = { ...PIN, at: '2026-12-14T12:00:00.000Z', setAt: '2026-12-14T12:00:01.000Z', excerpt: WHOLE.slice(0, 280), cut: true };
  f.dmPinSet('leo', PIN, 'Leo');
  f.DM_PIN.open = true;
  f.dmPinSet('leo', PIN, 'Leo');
  assert.equal(reads.length, 0, 'CONTROL: a short decision is not read');
  f.dmPinSet('leo', LONGPIN, 'Leo');   // the agent pinned a long one; a poll brings it
  assert.equal(reads.length, 1, 'the new long decision was not read');
  assert.match(reads[0], /\/api\/agent\/leo\/thread\/pin$/);
  await new Promise((r) => setImmediate(r));
  assert.match(el.innerHTML, /vEND<\/button>/, 'the whole words were not drawn when the read answered');
  f.dmPinSet('leo', LONGPIN, 'Leo');
  assert.equal(reads.length, 1, 'a poll read it again');
  // A masked excerpt under 280 characters that the server says was cut is still read.
  const masked = { ...PIN, at: '2026-12-14T13:00:00.000Z', excerpt: 'short after masking', cut: true };
  f.dmPinSet('leo', masked, 'Leo');
  assert.equal(reads.length, 2);
});

test('#11115: a read answered after the pin changed draws nothing of it; ambiguous and failed each say why', async () => {
  let answer;
  const WHOLE = 'u'.repeat(300) + 'OLD';
  const A = { ...PIN, at: '2026-12-14T14:00:00.000Z', setAt: 's1', excerpt: WHOLE.slice(0, 280), cut: true };
  const B = { ...PIN, at: '2026-12-14T14:05:00.000Z', setAt: 's2', excerpt: 'a short new decision', cut: false };
  const { el, f } = withStrip(undefined, () => new Promise((r) => { answer = r; }));
  f.dmPinSet('leo', A, 'Leo');
  f.DM_PIN.open = true;
  f.dmPinSet('leo', A, 'Leo');
  assert.ok(answer, 'the long decision was not read');
  f.dmPinSet('leo', B, 'Leo');   // replaced while the read is in flight
  answer({ ok: true, json: async () => ({ pinned: A, words: WHOLE }) });
  await new Promise((r) => setImmediate(r));
  assert.doesNotMatch(el.innerHTML, /OLD/, 'the earlier pin\'s words were drawn under the new one');
  assert.match(el.innerHTML, /a short new decision/);

  const { el: el2, f: g } = withStrip(undefined, async () => ({ ok: true, json: async () => ({ pinned: A, words: null, ambiguous: true }) }));
  g.dmPinSet('leo', A, 'Leo'); g.DM_PIN.open = true; g.dmPinSet('leo', A, 'Leo');
  await new Promise((r) => setImmediate(r));
  assert.match(el2.innerHTML, /two messages now share its time/);
  assert.doesNotMatch(el2.innerHTML, /try again/, 'a lasting ambiguity offers a retry');

  const { el: el3, f: h } = withStrip(undefined, async () => { throw new Error('aborted'); });
  h.dmPinSet('leo', A, 'Leo'); h.DM_PIN.open = true; h.dmPinSet('leo', A, 'Leo');
  await new Promise((r) => setImmediate(r));
  assert.match(el3.innerHTML, /could not be read just now\. Close it and open it again to try again\./);
});

test('#11115: the whole read gives up after 10 seconds (an AbortController signal and a 10000 ms timer)', () => {
  assert.match(SCRIPT, /const timer = setTimeout\(\(\) => \{ if \(stop\) stop\.abort\(\); \}, 10000\);/);
  assert.match(SCRIPT, /\/thread\/pin', stop \? \{ signal: stop\.signal \} : undefined\)/);
});
