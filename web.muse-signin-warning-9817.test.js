'use strict';
/**
 * kosmos#9817 part 4: before a Meta Muse sign-in the page says what it can cost: Meta may refuse to go on with the
 * conversations of the Muse agents on this computer. The words are museSigninWarning's, lifted from the page and run
 * here; that they are drawn in the sign-in step is docs/browser-checks/render-muse-newconv-9817.js.
 *
 *   node --test web.muse-signin-warning-9817.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const warn = new Function(page.lift(SCRIPT, 'museSigninWarning') + '\nreturn museSigninWarning;')();
const muse = (name) => ({ sessionName: name.toLowerCase(), name, runner: 'muse' });

test('kosmos#9817: Muse agents are named, and the words cover both ways a sign-in can cost a conversation', () => {
  const one = warn([muse('Mira'), { name: 'April', runner: 'claude' }]);
  assert.match(one, /^Mira has a Meta Muse conversation on this computer\./);
  assert.match(one, /a new sign-in here, or the same Meta account signing in on another computer/);
  assert.match(one, /Meta may refuse to go on with it\./, 'it is said as possible, not certain: which sign-in did it is not settled');
  assert.match(one, /Start a new conversation/);
  assert.match(one, /kept aside\.$/);
  assert.match(warn([muse('Mira'), muse('Noor')]), /^Mira and Noor have .* go on with them\./);
  assert.match(warn([muse('Mira'), muse('Noor'), muse('Odo'), muse('Pax')]), /^Mira, Noor and 2 more have /);
  // A card with no name of its own falls back to its session name.
  assert.match(warn([{ sessionName: 'm-1', runner: 'muse' }]), /^m-1 has /);
  assert.doesNotMatch(one, /—|this Mac/);
});

test('kosmos#9817 CONTROL: no Muse agent, no warning', () => {
  assert.equal(warn([{ name: 'April', runner: 'claude' }, { name: 'Gem', runner: 'antigravity' }]), '');
  assert.equal(warn([]), '');
  assert.equal(warn(null), '');
  assert.equal(warn([null, { runner: 'muse' }]), '', 'a Muse card with no name at all names nobody');
});

test('kosmos#9817: the sign-in step holds the line, and showing the step writes it', () => {
  assert.match(PAGE, /<p class="dwarn" id="acct-muse-warn" role="note" hidden/);
  const show = page.lift(SCRIPT, 'acctMuseShow');
  assert.match(show, /museSigninWarning\(/);
  assert.match(show, /warn\.hidden = !words;/);
});

test('kosmos#9817 review 2: a new-conversation restart that took records the agent, so the offer is not shown again over the old report', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(html, /if \(RST_NEW_CONV\) \{ NEWCONV_STARTED = name;/, 'the restart success path no longer records it');
  assert.match(html, /const on = refusedNow && !\(typeof NEWCONV_STARTED === 'string' && NEWCONV_STARTED === a\.sessionName\);/, 'paintDetailState no longer reads it');
  // CONTROL: the record is declared once, at the top level (a `let` inside a function would never be seen by the paint).
  assert.equal((html.match(/^let NEWCONV_STARTED = '';/gm) || []).length, 1);
});
