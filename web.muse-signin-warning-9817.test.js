'use strict';
/**
 * kosmos#9817 part 4: before a Meta Muse sign-in the page says what it can cost: Meta may refuse to go on with the
 * conversations of the Muse agents on this computer. The words are museSigninWarning's, lifted from the page and run
 * here; that they are drawn in the sign-in step is docs/browser-checks/render-muse-newconv-9817.js.
 *
 *   node --test web.muse-signin-warning-9817.test.js
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
/* The board's REAL cards (fixture-discipline): sandbox the roots before requiring the fleet. */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'muse-warn-9817-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');

const museAgent = (n) => fleet.agent(n.toLowerCase(), { displayName: n, state: null, runner: 'muse', command: 'node', screen: 'Kosmos is running Muse Code for this agent.\n> \n' });
const BOARD = fleet.install([...['Mira', 'Noor', 'Odo', 'Pax'].map(museAgent), fleet.agent('april', { displayName: 'April' })]);
const CARD = Object.fromEntries(BOARD.agents.map((c) => [c.name, c]));
test.after(() => { try { BOARD.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const warn = new Function(page.lift(SCRIPT, 'museSigninWarning') + '\nreturn museSigninWarning;')();
const muse = (name) => CARD[name];

test('CONTROL: the fleet\'s cards are what the page reads: a Muse card says runner muse, the other does not', () => {
  assert.equal(CARD.Mira.runner, 'muse');
  assert.notEqual(CARD.April.runner, 'muse');
});

test('kosmos#9817: Muse agents are named, and the words cover both ways a sign-in can cost a conversation', () => {
  const one = warn([muse('Mira'), CARD.April]);
  assert.match(one, /^Mira has a Meta Muse conversation on this computer\./);
  assert.match(one, /a new sign-in here, or the same Meta account signing in on another computer/);
  assert.match(one, /Meta may refuse to continue it\./, 'it is said as possible, not certain: which sign-in did it is not settled');
  assert.match(one, /If that happens, Mira\u2019s page says so and offers a new conversation; the earlier one is kept aside\.$/);
  assert.match(one, /kept aside\.$/);
  assert.match(warn([muse('Mira'), muse('Noor')]), /^Mira and Noor have Meta Muse conversations .* refuse to continue them\. If that happens, each agent\u2019s page says so/);
  // Design review: more than two are counted, not listed.
  assert.match(warn([muse('Mira'), muse('Noor'), muse('Odo'), muse('Pax')]), /^Mira and 3 other agents have Meta Muse conversations /);
  // A card with no name of its own falls back to its session name.
  assert.match(warn([{ ...CARD.Mira, name: '', displayName: '' }]), /^mira has /);
  // Review 3: on Windows the card is not told yet (kosmos#9820), so the button is not promised there.
  const win = warn([muse('Mira')], true);
  assert.match(warn([muse('Mira')], false), /offers a new conversation/, 'CONTROL: not on Windows');
  assert.match(win, /Meta may refuse to continue it\. If that happens, Mira says so in its reply\.$/);
  assert.doesNotMatch(win, /offers a new conversation|page says so/);
  assert.match(warn([muse('Mira'), muse('Noor')], true), /If that happens, each agent says so in its reply\.$/);
  assert.doesNotMatch(one, /—|this Mac/);
});

test('kosmos#9817 CONTROL: no Muse agent, no warning', () => {
  assert.equal(warn([CARD.April]), '');
  assert.equal(warn([]), '');
  assert.equal(warn(null), '');
  assert.equal(warn([null, { runner: CARD.Mira.runner }]), '', 'a Muse card with no name at all names nobody');
});

test('kosmos#9817: the sign-in step holds the line, and showing the step writes it', () => {
  assert.match(PAGE, /<p class="dwarn" id="acct-muse-warn" role="note" hidden/);
  const show = page.lift(SCRIPT, 'acctMuseShow');
  assert.match(show, /museSigninWarning\(/);
  assert.match(show, /warn\.hidden = !words;/);
});
