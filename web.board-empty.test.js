'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The agents board with no cards in it, which is THREE answers (#board-empty).
 *
 * 🛑 IT RENDERED AN EMPTY STRING FOR ALL OF THEM. A person who had just
 * finished the install could be looking at a New agent tile, four zeroes, and
 * then nothing at all. The rule that forbids it is stated in the build itself,
 * at the declaration of `BOARD_SEEN`: [] before the first answer means "not
 * heard yet", not "empty board", and the two must never be conflated. The org
 * view honours it and the Recommended pill honours it; the grid and the list
 * did not.
 *
 * 🔑 THE THIRD STATE IS THE ONE THAT MATTERS AND THE ONE THAT NEVER APPEARS
 * WHILE BUILDING, because the machine you build on answers. Every assertion
 * about it below is therefore worth more than the two comfortable ones.
 *
 * Found by Mona Lisa, agents-page package 2026-08-22.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);

/* Boundary-anchored, for the reason server.test.js records: a sibling whose
   name merely starts with the wanted one silently captures the extractor. */
/* One extractor, in test-support/page.js. There were four copies of this and
   three walked to the first brace after the function NAME, which for a
   destructured parameter is the parameter itself. See that file for why that
   fails quietly rather than loudly. */
const lift = (name) => page.lift(SCRIPT, name);

/* The real function, run against the two globals it reads. Nothing is
   restated here: a copy of the copy would go stale the day somebody edits the
   page, which is exactly the failure this file is about. */
function boardEmpty(state) {
  /* `esc` is lifted rather than stubbed: the failure box puts the raw reason
     on screen, and a stub would let an escaping bug through the one branch
     that renders a value this code did not write. */
  // eslint-disable-next-line no-new-func
  return new Function('BOARD_SEEN', 'BOARD_LOOK_FAILED', 'BOARD_NEEDS_SIGNIN', 'BOARD_SIGNED_OUT', 'BOARD_DEVICE_OFFLINE',
    /* win32-board-copy: both painters now ask the platform copy layer, which answers
       "not Windows" here (no stamped meta), so this file keeps asserting the Mac board. */
    page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n'
    + lift('esc') + '\n' + lift('boardSigninHtml') + '\n' + page.liftConst(SCRIPT, 'ORG_SIGNED_OUT_SENTENCE') + '\n' + page.liftConst(SCRIPT, 'DEVICE_SIGNIN_BUTTON') + '\n' + lift('deviceSignedOutHtml') + '\n' + page.liftConst(SCRIPT, 'OFFLINE_SENTENCE') + '\n' + lift('deviceOfflineHtml') + '\n' + lift('kplusRemote') + '\n' + lift('boardEmpty')
    + '\nreturn boardEmpty();')(state.seen, state.failed, state.signin || false, state.signedOut || false, state.offline || false);
}

const LOOKING = { seen: false, failed: null };
const NONE = { seen: true, failed: null };
const CANNOT = { seen: true, failed: 'tmux is not answering' };
/* #2023: a 403 sets BOTH the signin flag and BOARD_LOOK_FAILED (it is a failed
   read), so this state carries both -- the signin branch must win. */
const NEEDS_SIGNIN = { seen: true, failed: 'this browser holds no board token', signin: true };

test('before the first answer it says it is looking, and offers nothing to press', () => {
  const html = boardEmpty(LOOKING);
  assert.match(html, /Looking for your agents/);
  /* No button, and the reason is not tidiness: there is nothing to decide yet,
     and a control here invites a click that races the answer it is waiting on. */
  assert.ok(!/<button/.test(html), 'the looking state grew a button to race the answer');
  assert.ok(!/No agents yet/.test(html), 'a look that has not happened claimed the board is empty');
});

test('a look that ANSWERED with nothing says so, and offers the one action', () => {
  const html = boardEmpty(NONE);
  assert.match(html, /No agents yet\./);
  assert.match(html, /An agent is a worker you put on a job/,
    'the screen where somebody meets the word does not define it');
  assert.match(html, /data-board-new/, 'the empty board offers no way off it');
  /* 🔑 THE BUILD'S NAME FOR THE PACK'S GOLD PRIMARY, which is `.btn.uprime.big`
     and not `.btn-gold`: the latter has no rule in this app, so shipping it
     renders a plain button while the markup claims a gold one. Asserted with
     the CSS beside it, because the class name alone is only a claim. */
  assert.match(html, /class="btn uprime big"/, 'the one action lost its gold primary');
  assert.match(PAGE, /\.btn\.uprime\.big\s*{[^}]*font-size:\s*1\.0625rem/,
    'the class the button asks for has no rule, so it renders plain');
  assert.ok(!/Looking for your agents/.test(html));
});

test('a look that FAILED refuses to call the board empty', () => {
  const html = boardEmpty(CANNOT);
  assert.match(html, /We cannot read your agents right now/);
  assert.match(html, /not the same as having none/,
    'the distinction this box exists for is not stated in it');
  /* 🛑 THE ASSERTION THIS FILE IS FOR. Everything else here is copy; this is
     the claim. A failed look must not render as an answered one. */
  assert.ok(!/No agents yet/.test(html), 'a failed look rendered as an empty board');
  assert.ok(!/An agent is a worker/.test(html), 'a failed look offered the onboarding copy');
  assert.match(html, /data-board-retry/, 'the failure offers no way to ask again');
  assert.match(html, /tmux is not answering/, 'the box does not say what did not answer');
  /* The reason is a value this code did not write, so it is escaped. A raw
     one would be the only unescaped path on the board. */
  const evil = boardEmpty({ seen: true, failed: '<img src=x onerror=1>' });
  assert.ok(!/<img/.test(evil), 'the failure reason reaches the page unescaped');
});

test('a 403 renders as NOT SIGNED IN, not as an unreadable board (#2023)', () => {
  /* 🛑 THE CLAIM. A 403 (this browser holds no board token, #1946) is a KNOWN
     state with a remedy, and must not fall into the honest-but-wrong "cannot
     read" copy, which invites waiting that cannot supply a token. The signin
     branch wins even though a 403 also sets BOARD_LOOK_FAILED. */
  const html = boardEmpty(NEEDS_SIGNIN);
  assert.match(html, /not signed in/i, 'a not-signed-in board did not say so');
  /* #6358: a restart (an update included) ends a tab's sign-in, so the box says how to sign THIS tab in, offers the
     Mac app (which signs itself in) as the other way on, and must not promise that waiting for an update heals a tab. */
  assert.match(html, /kosmos open<\/code> in a terminal, then press Reload/i,
    'the tab remedy is missing, so the box names no way out that works for this tab');
  assert.match(html, /Kosmos app from your Applications folder/i, 'the app remedy is missing');
  assert.ok(!/fix(es)? itself the next time Kosmos updates/i.test(html),
    'the box promises an update will sign the tab in, which a restart now undoes');
  assert.ok(!/We cannot read your agents right now/.test(html),
    'a not-signed-in board rendered as a generic unreadable one');
  assert.ok(!/No agents yet/.test(html), 'a not-signed-in board claimed it is empty');
  /* The terminal footnote MUST show the full path: a bare `kosmos open` is not
     on PATH in a shell without ~/.zprofile (how it failed for Josh). */
  assert.match(html, /~\/\.local\/share\/kosmos\/bin\/kosmos open/,
    'the terminal footnote is missing or shows a bare name instead of the full path');
});

test('both empty states weight their one action the same', () => {
  /* Two screens with the same shape doing the same job taught two mental
     models when one used a plain button and the other gold. */
  /* ⚠️ ANCHORED ON THE BUTTON'S OWN ID, not on a character window after the
     heading. The first version sliced 400 characters from "No projects yet"
     and failed because a comment sat between the two, which reads exactly like
     the class being wrong. A window is a guess about layout; the id is the
     thing. */
  const at = SCRIPT.indexOf("id=\"pj-new-empty\"");
  assert.ok(at > -1, 'the projects empty-state button lost its id, so this test found nothing');
  const line = SCRIPT.slice(SCRIPT.lastIndexOf('<button', at), at + 40);
  assert.match(line, /class="btn uprime big"/,
    'the projects empty state weights its action differently from the agents one: ' + line);
});

test('the three states are three different screens, not one with wording swapped', () => {
  /* POSITIVE CONTROL for the whole file: if the function ignored its inputs
     every assertion above would still pass on whichever single string it
     returned. Three distinct outputs is the property. */
  const all = [boardEmpty(LOOKING), boardEmpty(NONE), boardEmpty(CANNOT)];
  assert.equal(new Set(all).size, 3, 'two of the three states render identically');
});

test('failure outranks having-looked, because both are true at once', () => {
  /* ⚠️ `BOARD_LOOK_FAILED` is only ever set after `BOARD_SEEN` has been true,
     so the failing state ALWAYS arrives with seen=true. An order that tested
     seen first would render "No agents yet" over a look that failed, which is
     the defect with extra steps. */
  assert.match(boardEmpty({ seen: true, failed: 'down' }), /We cannot read your agents/);
  assert.match(boardEmpty({ seen: false, failed: 'down' }), /We cannot read your agents/,
    'a failure before the first success rendered as looking');
});

test('the failure box is solid, and the two comfortable ones are not', () => {
  /* A dashed border is the shape of a slot waiting to be filled. "We could not
     read this" is not an empty slot, it is an unanswered question. The rule
     lives in CSS, so it is read from the page rather than from the markup. */
  assert.match(PAGE, /\.pj-empty\s*{[^}]*border:\s*[^;]*dashed/,
    'the empty-state box is no longer dashed, so the failure box no longer differs');
  assert.match(PAGE, /\.pj-empty\.boardfail\s*{[^}]*border-style:\s*solid/,
    'the failure box is drawn as a slot waiting to be filled');
  assert.match(boardEmpty(CANNOT), /class="pj-empty boardfail"/);
  assert.ok(!/boardfail/.test(boardEmpty(NONE)), 'the empty board is drawn as a failure');
});

test('both layouts paint the empty board, not just the one that happens to be open', () => {
  /* The grid and the list are the same agents through the same derivations on
     the same tick. A version of this that fixed only `#grid` would leave the
     list view rendering nothing, and which view is resting is a preference the
     person set days ago. */
  // kosmos#8990: the grid is written through setGridHtml (only when its markup changed), still with the empty board.
  assert.match(SCRIPT, /setGridHtml\(orderedAgents\.length \? orderedAgents\.map\(card\)\.join\(''\) \+ \(typeof restoredHtml === 'function' \? restoredHtml\(\) : ''\) : boardEmpty\(\)\)/);
  // kosmos#9094: through patchBoardHtml, which writes the grid whole or only the cards that changed.
  assert.match(SCRIPT, /function setGridHtml\(html\) \{[^}]*patchBoardHtml\(grid, html, GRID_HTML, GRID_PARTS\)/, 'setGridHtml no longer writes the grid');
  // #3218: the agents-list render moved into paintAgentList() (so opening a project can re-group
  // the list at once, not just on the next poll). It is called from the board tick on the SAME
  // tick as #grid, and still falls back to the empty board when there are no agents -- both
  // layouts, one tick.
  assert.match(SCRIPT, /paintAgentList\(\);/,
    'the agents list is no longer painted on the board tick');
  assert.match(SCRIPT, /const emptyHtml = boardEmpty\(\);\s*if \([^;]*\) return;\s*alist\.innerHTML = emptyHtml;/,
    'the agents list no longer falls back to the empty board when there are no agents');
});

test('a device signed out of the relay renders SIGN IN AGAIN with a Sign in button, and outranks the rest (#718 state 3)', () => {
  /* The relay's signed-out 401 also sets BOARD_LOOK_FAILED (the read failed), so the
     signed-out branch must win over the generic cannot-read card, as the 403 one does. */
  const html = boardEmpty({ seen: true, failed: 'this device is not signed in to this Mac · status 401', signedOut: true });
  assert.match(html, /Sign in again to see your agents/);
  assert.match(html, /data-device-signin/, 'no Sign in button: Try again cannot fix a lapsed sign-in');
  assert.ok(!/We cannot read your agents/.test(html), 'the signed-out device got the generic cannot-read card');
  assert.ok(!/data-board-retry/.test(html), 'Try again is offered where it can never work');
  // CONTROL: the same failed read without the flag is the generic card.
  assert.match(boardEmpty({ seen: true, failed: 'status 401' }), /We cannot read your agents/);
});

test('the two signed-out sentences say the same two things, so a wording change cannot reach only one (#718 state 3)', () => {
  /* ORG_SIGNED_OUT_SENTENCE sits beside a Sign in button; SIGNED_OUT_SENTENCE is for surfaces with
     none, so it adds where to sign in. They are two strings by design; this pins what they share. */
  // #5865: the sentences name the machine through the platform helpers (no document here, so the Mac's words).
  const value = (name) => new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n' + page.liftConst(SCRIPT, name) + '\nreturn ' + name + ';')();
  const short = value('ORG_SIGNED_OUT_SENTENCE');
  const long = value('SIGNED_OUT_SENTENCE');
  const [lead, fine] = short.split('. ');
  assert.ok(lead && fine, 'ORG_SIGNED_OUT_SENTENCE is no longer two sentences: ' + short);
  assert.ok(long.startsWith(lead), 'SIGNED_OUT_SENTENCE no longer opens with: ' + lead);
  assert.ok(long.includes(fine), 'SIGNED_OUT_SENTENCE no longer says: ' + fine);
});

test('the projects list gets its own Sign in button and says projects (#718 state 3)', () => {
  // eslint-disable-next-line no-new-func
  const html = new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n' + lift('esc') + '\n' + page.liftConst(SCRIPT, 'ORG_SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'DEVICE_SIGNIN_BUTTON') + '\n' + lift('deviceSignedOutHtml')
    + '\nreturn deviceSignedOutHtml("projects");')();
  assert.match(html, /Sign in again to see your projects/);
  assert.match(html, /data-device-signin/, 'the projects card has no Sign in button');
  assert.ok(!/data-board-retry/.test(html), 'Try again is offered on the projects card');
});

test('a phone or computer with no network renders YOU ARE OFFLINE, and outranks the rest (#718 state 1)', () => {
  /* A read that never got an answer also sets BOARD_LOOK_FAILED, so the offline branch must
     win over the generic card, whose "Something on this computer did not answer" blames the Mac. */
  const html = boardEmpty({ seen: true, failed: 'Load failed', offline: true });
  /* #6537: the top note says "You are offline" and that this phone or computer is not connected; the card says only
     that the board asks again by itself, and no longer repeats the top note. */
  assert.match(html, /The board tries again by itself when you are online again\./);
  assert.doesNotMatch(html, /You are offline|not connected to the internet/, 'the card repeats the top note (#6537)');
  assert.ok(!/We cannot read your agents|Something on this computer/.test(html), 'the offline phone was told the Mac did not answer');
  assert.match(html, /data-board-retry/, 'the offline card lost its Try again');
  assert.ok(!/kosmos agents|Already use Terminal/.test(html), 'a terminal hatch on a phone that cannot reach the Mac');
  // Offline is known before anything about the sign-in could be: it outranks both sign-in states.
  assert.match(boardEmpty({ seen: true, failed: 'x', offline: true, signedOut: true, signin: true }), /The board tries again by itself/);
  // CONTROL: the same failed read without the flag is the generic card.
  assert.match(boardEmpty({ seen: true, failed: 'Load failed' }), /We cannot read your agents/);
});

test('through Kosmos+, the cannot-read card blames no machine and offers no Terminal (#718 state 2, #6538)', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const prev = globalThis.location;
  try {
    globalThis.location = { hostname: 'leo.kosmosplus.com', host: 'leo.kosmosplus.com' };
    const remote = boardEmpty(CANNOT);
    /* #6538: the did-not-answer sentence repeated the top note ("Your Mac is not answering"), so it went; the card
       keeps its bold line and "This is not the same as having none." */
    assert.match(remote, /We cannot read your agents right now\.<\/b><br>This is not the same as having none\. \(/);
    assert.doesNotMatch(remote, /did not answer|not telling you the board is empty/, 'the card repeats the top note (#6538)');
    assert.ok(!/on this computer/.test(remote), 'a phone was told its own computer did not answer');
    assert.ok(!/Already use Terminal/.test(remote), 'a Terminal hatch for a person who is not at the Mac');
    // CONTROL: on the Mac itself, the card keeps "this computer" and the hatch.
    globalThis.location = { hostname: '127.0.0.1', host: '127.0.0.1:16180' };
    const local = boardEmpty(CANNOT);
    assert.match(local, /This is not the same as having none\./);
    assert.doesNotMatch(local, /did not answer|not telling you the board is empty/, 'the card repeats the top note (#6538)');
    assert.match(local, /Already use Terminal/);
  } finally {
    if (had) globalThis.location = prev; else delete globalThis.location;
  }
});
