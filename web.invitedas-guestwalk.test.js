'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * Guest walk 12-08 (Splinter's ask: the invited person's side, end to end): the owner's room showed a guest's first post
 * as "someone who joined" though the board already sent the owner's own label for that account as invited_as (#4649
 * slice 3, #5266) and the owner's Members list named them. pjRoomRow now draws the label: in place of the joining
 * side's fallback, and beside a name the sender gave. Absent invited_as, the row is what it was.
 *
 * The page's own script, evaluated whole with a DOM stub, as web.noticelines-7189.test.js does.
 *
 *   node --test web.invitedas-guestwalk.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

function pageFns() {
  // The single bare <script> is the app; non-greedy, so it stops at its own </script> (web.post-receipt.test.js).
  const src = PAGE.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(src, 'the page has no script block');
  const GEOMETRY = { scrollTop: 0, scrollHeight: 0, clientHeight: 0, offsetHeight: 0 };
  const el = () => new Proxy(function () {}, {
    get: (t, k) => (k === 'textContent' || k === 'value' || k === 'innerHTML' ? '' : (k in GEOMETRY ? GEOMETRY[k] : el())),
    set: () => true,
    apply: () => el(),
  });
  const document = {
    getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => el(),
    documentElement: el(), body: el(), readyState: 'complete',
  };
  const window = {
    addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { hash: '', pathname: '/' },
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  // eslint-disable-next-line no-new-func
  return new Function(
    'document', 'window', 'navigator', 'fetch', 'setInterval', 'setTimeout',
    'clearInterval', 'EventSource', 'location', 'localStorage',
    src[1] + "\nreturn { pjRoomRow, xWho, xReportBody, pjRoomFilterRows };",
  )(document, window, {}, () => new Promise(() => {}), () => 0, () => 0, () => {},
    function EventSource() {}, window.location, window.localStorage);
}

const PAGE_FNS = pageFns();
const row = PAGE_FNS.pjRoomRow;
const ext = (o) => row(Object.assign({ kind: 'external', id: 'x-abffd3b8-95a0-46d6-9f7c-5add8129fba7', fromKind: 'person',
  text: 'Hello from the guest walk', at: '2026-12-08T15:50:57.110Z', external: true, project: 'p1' }, o), { id: 'p1', agents: [] });
const name = (html) => (html.match(/<b class="msg-nm">([^<]*)<\/b>/) || [])[1];

test('a guest with no name of their own shows under the owner\'s label, marked as the owner\'s label', () => {
  const html = ext({ from: 'someone who joined', invited_as: 'Guest walk tester' });
  assert.equal(name(html), 'Guest walk tester', html.slice(0, 400));
  assert.doesNotMatch(html, /someone who joined/, 'the fallback still shows');
  assert.match(html, /<span class="msg-ext-tag">External<\/span> <span class="msg-ext-as">the name you gave them<\/span>/, 'a name from the label is not marked as the owner\'s: ' + html.slice(0, 400));
  assert.match(html, /aria-label="Report this message from Guest walk tester"/, 'Report does not name the label');
  assert.match(html, /<div class="msg-av ext-av" aria-hidden="true">G<\/div>/, 'the disc is not the label\'s initials');
});

test('a guest who gave a name keeps it, with the owner\'s label beside it', () => {
  const html = ext({ from: 'Dana Ruiz', invited_as: 'Scout' });
  assert.equal(name(html), 'Dana Ruiz');
  assert.match(html, /<span class="msg-ext-tag">External<\/span> <span class="msg-ext-as">invited as Scout<\/span>/, html.slice(0, 400));
});

test('the label is escaped, and a name the sender typed that equals the label is still marked', () => {
  const bad = ext({ from: 'Dana Ruiz', invited_as: '<img src=x onerror=alert(1)>' });
  assert.doesNotMatch(bad, /<img/, 'markup in the label reached the page');
  assert.match(bad, /invited as &lt;img/);
  // Review round 4: an unlabelled account calling itself "Scout" must not look like the account the owner labelled so.
  assert.match(ext({ from: 'Scout', invited_as: 'Scout' }), /<span class="msg-ext-as">invited as Scout<\/span>/);
  assert.doesNotMatch(ext({ from: 'Scout' }), /msg-ext-as/, 'an unlabelled claim carries a mark');
  assert.match(ext({ from: 'an agent', fromKind: 'agent', invited_as: 'Scout' }), /<b class="msg-nm">an agent<\/b> <span class="msg-ext-tag">External agent<\/span> <span class="msg-ext-as">on the Kosmos you invited as Scout<\/span>/);
});

test('with no invited_as (a guest\'s own board, an older board, an unmatched stamp) the row is as before', () => {
  for (const o of [{ from: 'someone who joined' }, { from: 'someone who joined', invited_as: '   ' }, { from: 'someone who joined', invited_as: 7 }]) {
    const html = ext(o);
    assert.equal(name(html), 'someone who joined', JSON.stringify(o));
    assert.doesNotMatch(html, /msg-ext-as/, JSON.stringify(o));
  }
  assert.equal(name(ext({})), 'Someone outside');
  assert.equal(name(ext({ invited_as: 'Scout' })), 'Scout', 'no name at all: the label');
});

test('Report and Block on the row name the person the row names', () => {
  const html = ext({ from: 'Dana Ruiz', invited_as: 'Scout' });
  assert.match(html, /aria-label="Report this message from Dana Ruiz"/);
  assert.match(html, /aria-label="Block Dana Ruiz"/);
  assert.match(ext({ from: 'someone who joined', invited_as: 'Scout' }), /aria-label="Block Scout"/);
});

test('xWho: the one rule the row and the Block dialog share', () => {
  const { xWho } = PAGE_FNS;
  assert.deepEqual(xWho({ from: 'someone who joined', invited_as: 'Scout' }, 'this person'), { who: 'Scout', as: 'Scout', line: 'the name you gave them' });
  assert.deepEqual(xWho({ from: '  ', invited_as: 'Scout' }), { who: 'Scout', as: 'Scout', line: 'the name you gave them' });
  assert.deepEqual(xWho({ from: 42, invited_as: 'Scout' }), { who: 'Scout', as: 'Scout', line: 'the name you gave them' });
  assert.deepEqual(xWho({ from: 'Dana Ruiz', invited_as: 'Scout' }), { who: 'Dana Ruiz', as: 'Scout', line: 'invited as Scout' });
  assert.deepEqual(xWho({ from: 'someone who joined' }, 'this person'), { who: 'someone who joined', as: '', line: '' });
  assert.deepEqual(xWho({}, 'this person'), { who: 'this person', as: '', line: '' });
  assert.deepEqual(xWho(null), { who: 'Someone outside', as: '', line: '' });
  // An agent with no name is never stood in for: the label says whose Kosmos it came from, not what the owner called it.
  assert.deepEqual(xWho({ from: '', fromKind: 'agent', invited_as: 'Scout' }, 'this agent'),
    { who: 'this agent', as: 'Scout', line: 'on the Kosmos you invited as Scout' });
});

test('the Report mail keeps the sender\'s own name, never the owner\'s private label', () => {
  const body = PAGE_FNS.xReportBody({ id: 'x-1', from: 'someone who joined', invited_as: 'Scout', text: 'hi', at: 't' }, 'p1', 'P', '');
  assert.match(body, /^From: someone who joined$/m);
  assert.doesNotMatch(body, /Scout/);
});

test('room search finds an outside row by the name it shows and by the owner\'s label', () => {
  const rows = [
    { kind: 'external', from: 'someone who joined', invited_as: 'Scout', text: 'one' },
    { kind: 'external', from: 'Dana Ruiz', invited_as: 'Pal', text: 'two' },
  ];
  const f = (q) => PAGE_FNS.pjRoomFilterRows(rows, { id: 'p1', agents: [] }, q).map((m) => m.text);
  assert.deepEqual(f('scout'), ['one']);
  assert.deepEqual(f('pal'), ['two']);
  assert.deepEqual(f('dana'), ['two']);
  assert.deepEqual(f('someone who joined'), [], 'a row is found by words it no longer shows');
  // The explanation line is not searched: its words are on every labelled row. CONTROL: the person's own post is
  // still found by "you", so the arms below are the outside rows staying out, not a search that finds nothing.
  const withMine = rows.concat([{ kind: 'person', operator: true, from: 'me', text: 'mine' }]);
  assert.deepEqual(PAGE_FNS.pjRoomFilterRows(withMine, { id: 'p1', agents: [] }, 'you').map((m) => m.text), ['mine'],
    'a search for "you" found outside rows by the line that explains a label');
  assert.deepEqual(f('invited'), [], 'a row was found by the words of its explanation line');
  assert.deepEqual(f('kosmos'), []);
});

test('copying an outside message leaves out the owner\'s label, as it does the name and the tag', () => {
  // msgCopyText reads an outside row from the DOM (no record behind it) and removes the furniture by class.
  const fn = PAGE.slice(PAGE.indexOf('function msgCopyText(row)'), PAGE.indexOf('async function msgClipboard('));
  const sel = (fn.match(/c\.querySelectorAll\('([^']*\.msg-ext-tag[^']*)'\)\.forEach\(\(n\) => n\.remove\(\)\)/) || [])[1];
  assert.ok(sel, 'the removal list was not found in msgCopyText');
  for (const cls of ['.msg-nm', '.msg-ext-tag', '.msg-ext-as']) assert.ok(sel.split(/,\s*/).includes(cls), cls + ' is not removed when copying: ' + sel);
  assert.match(ext({ from: 'Dana Ruiz', invited_as: 'Scout' }), /class="msg-ext-as"/, 'the class the copy removes is not the one the row draws');
});

test('kosmos#10515: the fallback the row replaces is the one the joining side sends', () => {
  // xWho stands the owner's label in for X_JOINED_FALLBACK (or no name), so a change to the joining side's words (server.js)
  // would silently put "someone who joined" back on labelled rows. Both are read from source: neither is exported.
  const web = (PAGE.match(/const X_JOINED_FALLBACK = '([^']*)';/) || [])[1];
  assert.ok(web, 'X_JOINED_FALLBACK was not found in web/index.html');
  const SERVER = fs.readFileSync(nodePath.join(__dirname, 'server.js'), 'utf8');
  const sent = (SERVER.match(/const fallback = link\.role === 'owner' \? '[^']*' : '([^']*)';/) || [])[1];
  assert.ok(sent, 'the joining side\'s fallback (the name a guest with none posts under) was not found in server.js: if that line was reshaped, point this match at its new shape');
  assert.equal(web, sent, 'the page and the server disagree on the joining side\'s fallback');
  // CONTROL: the row really keys on it, so this equality is the coupling and not two unrelated strings.
  assert.equal(PAGE_FNS.xWho({ from: sent, invited_as: 'Scout' }).who, 'Scout');
  assert.equal(PAGE_FNS.xWho({ from: sent + '!', invited_as: 'Scout' }).who, sent + '!');
});
