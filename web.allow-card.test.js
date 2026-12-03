'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The Allow moment (#567): the card above the board and the list under Plus.
 * What these pin is the design's falsifiable part: the card starts hidden
 * and never asks about a device this Mac already allowed; the
 * change-your-password sentence lives only on the Deny branch (#3829: was Not me); Remove
 * confirms inline with the sentence the engine makes true; the poll for
 * what is waiting reads a file and never spawns; and the Plus tab carries
 * the needs-you dot in the nav's own grammar.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const SCRIPT = PAGE.slice(PAGE.lastIndexOf('<script>'));
const jsStart = SCRIPT.indexOf('/* ---- #567: the Allow moment');
const jsEnd = SCRIPT.indexOf('async function paintPlus(', jsStart);
const JS = SCRIPT.slice(jsStart, jsEnd);

test('the card exists once, starts hidden, and announces politely rather than stealing focus', () => {
  const cards = PAGE.match(/id="askcard"/g) || [];
  assert.equal(cards.length, 1);
  assert.match(PAGE, /<div class="askcard" id="askcard" role="status" aria-live="polite" hidden>/);
  assert.ok(jsStart > -1 && jsEnd > jsStart, 'the Allow block moved; re-anchor');
});

/* #3829 (Josh, 16:54, and his 17:19 shots: "the phone is showing the code" for a Windows browser; Mona Lisa's
   sketch): each request is one compact card. Its one sentence names the DEVICE, never assumes a phone, and it
   shows only kind, time and code. */
test('#3829 each request is a compact card: kind, when, the code, one device-neutral sentence', () => {
  const at = JS.indexOf("'<div class=\"askreq'");
  const card = JS.slice(at, JS.indexOf("</div></div>';", at));
  assert.ok(at > -1 && card.length > 200, 'the request card moved; re-anchor');
  assert.match(JS, /Allow only if this code is showing on the device in your hand\./);
  assert.doesNotMatch(JS, /The phone is showing the code|If that is the phone in your hand/, 'the card assumes a phone again (a Windows browser was told it was one)');
  assert.doesNotMatch(card, /device_id\)\s*\+\s*'<\/(b|span|p|div)>/, 'the device id reaches readable text');
  assert.ok(!/>' \+ askEsc\(d\.device_id\)/.test(card), 'the device id is interpolated as text, which identifies the device beyond kind, time and code');
  // Positive control: the same card does carry the kind, the time and the code.
  // #4637: the headline says who wants in (askHead: the kind, or "Your computer ... wants to join").
  assert.match(card, /askHead\(d\)/);
  assert.match(card, /\(joiningRow \? '' : askAgoSpan\(d\.first_seen\)\)/);   // #3978: the time is a span filled in place; #6405: not for a computer
  assert.match(card, /askEsc\(d\.code\)/);
  // kosmos#6404: the button reads Allow, or Confirm on a code check.
  assert.match(card, /data-ask="allow"[^\n]*'>' \+ \(d\.recheck \? 'Confirm' : 'Allow'\) \+ '<\/button>/);
  assert.match(card, /data-ask="deny"[^>]*>Not me<\/button>/);
});

test('#3829 an unnamed request is "Unknown device", never the bare noun', () => {
  assert.match(JS, /return d && typeof d\.name === 'string' && d\.name \? d\.name : 'Unknown device';/);
  /* #4610 (Josh's ruling 13:00): this Mac's own sign-in is granted by the board and never shown, so the page no
     longer relabels it and the board no longer sends its id (it picks the automatic grant, so it stays off the read
     routes). Replaces #3829's "This computer (Kosmos app)" pin. */
  assert.doesNotMatch(JS, /This computer \(Kosmos app\)/, 'the page still relabels a row it should never see');
  assert.doesNotMatch(SERVER, /self_device_id/, 'a read route still sends this Mac\'s own device id to the page');
});

test('the change-your-password sentence appears on the Deny branch and the re-ask line, never on the plain ask', () => {
  const at = JS.indexOf("const say = d.joining_computer");
  const plain = JS.slice(at, JS.indexOf(';', at));   // #4637: the plain ask spans two lines now (the computer variant)
  assert.ok(at > -1, 'the plain sentence moved; re-anchor');
  assert.doesNotMatch(plain, /password/, 'the plain ask carries the intruder sentence, which the wrong person reads every time');
  // kosmos#6404: anchored on the old-request branch itself (a code check's own Not me row comes first and has a Got it).
  const d0 = JS.indexOf('const oldAsk', JS.indexOf("e.state === 'denied'"));
  // Comments stripped: a sentence ABOUT the password line is not the line.
  const oldBranch = JS.slice(d0, JS.indexOf('Got it', d0)).replace(/\/\*[\s\S]*?\*\//g, '');
  const freshBranch = JS.slice(JS.indexOf('Got it', d0) + 1, JS.indexOf('Got it', JS.indexOf('Got it', d0) + 1));
  assert.match(oldBranch, /if \(oldAsk\)/, 'the old-request Deny branch moved; re-anchor');
  assert.doesNotMatch(oldBranch, /password/, '#3829: denying an OLD request (likely the person\'s own) accuses someone');
  assert.match(freshBranch, /change that email\\?'s password/, 'a fresh Deny lost the password sentence');
  assert.match(JS, /has asked again\. If it is not yours, change that email\\?'s password; that is what stops it/);
});

/* #3829: "Not now" is gone; a request that is left alone fades after an hour instead. #4637 (Mona Lisa's flow
   outline, Josh's go 09-30 17:34): the turn-away button reads "Not me", in place of Deny, not beside it. Requests show
   ONCE, as cards, not again in the devices list. */
test('Remove confirms inline with the sentence the tunnel makes true; Allow / Not me only, and requests show once', () => {
  // kosmos#9731: the same sentence, unless this Kosmos+ removes everywhere (then it says what each choice does).
  assert.match(JS, /Remove this ' \+ askEsc\(name\) \+ '\? ' \+ \(offerAll\s*\? '(?:[^'\\]|\\.)*'\s*: 'It stops right away\.'\) \+ ' It can ask again by signing in\.'/);
  assert.equal((JS.match(/data-ask="later"/g) || []).length, 0, 'a Not now dismiss is back');
  assert.doesNotMatch(JS, />Deny</, 'a Deny button is back beside Not me: two ways to say no');
  // One Not me on the request card (kosmos#6590 adds its own, data-wait="drop", on each waiting browser's row).
  assert.equal((JS.match(/data-ask="deny"[^\n]*>Not me</g) || []).length, 1, 'expected exactly one Not me button on the request card');
  assert.equal((JS.match(/>Not me</g) || []).length, 2, 'a third Not me appeared: the request card\'s and the waiting browsers\' are the only two');
  assert.doesNotMatch(JS, /devrow pending/, 'pending requests are painted in the devices list too');
  // Stronger than the class name: the devices list paints no Allow or Deny at all.
  const pd = JS.slice(JS.indexOf('async function paintDevices'), JS.indexOf("document.getElementById('plus-devlist').addEventListener"));
  assert.ok(pd.length > 200, 'paintDevices moved; re-anchor');
  assert.doesNotMatch(pd, /data-ask="(allow|deny)"/, 'the devices list offers Allow / Deny, so a request shows twice');
  assert.doesNotMatch(JS, /ASK\.later|getItem\('ask-later'\)/, 'the Not now session flag is read again, which could hide a request with no way back');
  // A phone's or browser's request older than an hour fades; a computer's never does (#6405: its first_seen is its first ask).
  assert.match(JS, /const stale = !joiningRow && d\.first_seen && \(Date\.now\(\) \/ 1000 - d\.first_seen\) > 60 \* 60;/);
  assert.match(JS, /const joiningRow = askComputerRow\(d\);/);
  assert.match(JS, /function askComputerRow\(d\) \{ return !!\(d && \(d\.joining_computer \|\| d\.code_wait === 'was_a_computer' \|\| d\.cloud\)\); \}/);   // kosmos#8525: and a cloud machine
  assert.doesNotMatch(JS, /confirm\(/, 'a browser confirm dialog crept in; the design has no modal');
});

test('the poll for what is waiting reads a file and never spawns; the verbs shell to the tunnel', () => {
  const a = SERVER.indexOf("pathname === '/api/remote/pending'");
  const b = SERVER.indexOf("pathname === '/api/remote/devices'", a);
  assert.ok(a > -1 && b > a, 'the pending route moved; re-anchor');
  const route = SERVER.slice(a, b);
  assert.match(route, /pendingDevices\(\)/);
  assert.doesNotMatch(route, /devicesList|setupRun|spawn/, 'the five-second poll spawns a process');
  assert.match(JS, /setInterval\(pollAsk, 5000\)/);
});

test('the Plus tab carries the needs-you dot in the nav’s own grammar', () => {
  assert.match(PAGE, /data-go="plus" aria-controls="s-sec-plus"><span>Kosmos\+<\/span><span class="dot" aria-hidden="true"><\/span><span class="vh"> \(needs you\)<\/span>/);
  assert.match(JS, /#s-nav button\[data-go="plus"\]/);
});

test('no em dash in anything a person reads here', () => {
  const region = PAGE.slice(PAGE.indexOf('id="askcard"'), PAGE.indexOf('id="askcard"') + 400) + JS +
    PAGE.slice(PAGE.indexOf('id="plus-devices"'), PAGE.indexOf('id="plus-devmsg"'));
  assert.doesNotMatch(region, /—/);
});

test('#718: the Allow card has no solid coloured left bar (Josh, 2026-09-24), and thumb-size buttons on a touchscreen', () => {
  const m = PAGE.match(/\.askcard \{[^}]*\}/);
  assert.ok(m, 'the .askcard rule exists');
  assert.doesNotMatch(m[0], /border-left/, 'no left bar: ' + m[0]);
  // #3829: Kosmos+ blue, not gold (the 09-16 ruling); still the whole border, never a bar.
  assert.match(m[0], /border: 1px solid #3a68d8;/, 'the blue edge is the whole border');
  // The rule is a one-line block: anchor on the whole of it, so the 44px cannot drift out of
  // the touchscreen query unnoticed.
  assert.match(PAGE, /@media \(hover: none\) \{ \.askcard button \{ min-height: 44px; \} \}/, 'a touchscreen block gives the Allow buttons 44px');
});

/* #4824: what the person is told after a Remove, from the connector's answer (kosmos#4803). Run, not grepped. */
test('#4824: removedWords says the other computers are reached only when the connector says so', () => {
  const src = JS.slice(JS.indexOf('function removedWords('), JS.indexOf("document.getElementById('plus-devlist').addEventListener"));
  assert.ok(src.length > 100, 'removedWords moved; re-anchor');
  const removedWords = new Function(src + '; return removedWords;')();
  assert.equal(removedWords({ removed: true, signed_out: true, local_cutoff: true }), 'Removed. Its current sign-in on your other computers ends too; it stays allowed there until you remove it there.');
  assert.equal(removedWords({ removed: false, signed_out: true, local_cutoff: true }), "It was not on this computer's list. Its current sign-in on your other computers ends; it stays allowed there until you remove it there.");
  assert.equal(removedWords(null), 'Removed here.', 'an unreadable answer claimed how the connector works');
  // kosmos#9731: Remove from every computer (askedEverywhere), every answer shape.
  assert.match(removedWords(null, true), /^We could not read what happened\./, 'an unreadable everywhere answer claimed something');
  assert.match(removedWords({ removed: true, everywhere_asked: true, signed_out: true, local_cutoff: true }, true), /^Removed\. Your other computers take it off their lists too, each the next time/);
  assert.match(removedWords({ removed: false, everywhere_asked: true, signed_out: true, local_cutoff: true }, true), /^It was not on this computer's list\. Your other computers take it off their lists, each/);
  assert.match(removedWords({ removed: true, everywhere_asked: true, signed_out: false, local_cutoff: true }, true), /^Removed here\. Kosmos\+ has not taken the request yet.*keeps asking while Remote access is on here/);
  assert.match(removedWords({ removed: true, everywhere_asked: true, signed_out: true, local_cutoff: false }, true), /could not record the end of its current sign-in/);
  assert.equal(removedWords({ removed: true, signed_out: true, local_cutoff: true }, true), 'Removed. Kosmos+ was not asked to take it off your other computers, so remove it on each of them too.');
  assert.doesNotMatch(removedWords({ removed: false, signed_out: true, local_cutoff: false }, true), /could not record/, 'a cutoff worry for a device not on this list');
  // CONTROL: the same not-asked answer for a plain Remove keeps the plain words.
  assert.match(removedWords({ removed: true, signed_out: true, local_cutoff: true }), /^Removed\. Its current sign-in on your other computers ends too/);
  assert.equal(removedWords({ timed_out: true }), 'This took too long to finish. If it is still on the list above, remove it again. If it is gone, it may still open your other computers until you remove it there too.');
  // An older connector: neither field. Said as how it works, not as a failure.
  assert.equal(removedWords({ removed: true }), 'Removed here. If you let it in on your other computers too, it still opens them until you remove it there, and if you let it in again here, its old sign-in comes back with it.');
  assert.doesNotMatch(removedWords({ removed: true }), /could not/);
  // An unreachable Kosmos+ answers false, and a new connector that left the field out is read the same way.
  for (const said of [{ removed: true, signed_out: false, local_cutoff: true }, { removed: true, local_cutoff: true }]) {
    assert.match(removedWords(said), /^Removed here\. Kosmos\+ could not confirm its sign-in was ended, so it may still open/, JSON.stringify(said));
  }
  assert.match(removedWords({ signed_out: false, local_cutoff: false }), /could not confirm its sign-in was ended.*could not record the end of its current sign-in/);
  assert.doesNotMatch(removedWords({ signed_out: true, local_cutoff: true }), /could not record/);
  for (const said of [null, {}, { removed: true }, { removed: false, signed_out: true, local_cutoff: true }, { signed_out: true, local_cutoff: true },
    { signed_out: false, local_cutoff: true }, { signed_out: false, local_cutoff: false }, { signed_out: true, local_cutoff: false }]) {
    assert.doesNotMatch(removedWords(said), /[\u2014]|&mdash;/, JSON.stringify(said));
  }
});

test('#4824: what a Remove said stays through every repaint until the next Remove or Keep', () => {
  assert.match(JS, /if \(msg\.textContent !== ASK\.said\) msg\.textContent = ASK\.said;/);
  assert.match(JS, /if \(ASK\.said && Date\.now\(\) - ASK\.saidAt > REMOVE_SAID_MS\) ASK\.said = '';/);
  assert.match(JS, /const say = ASK\.said \? ASK\.said \+ ' The list above could not be read just now\.' : err;\s*if \(msg\.textContent !== say\) msg\.textContent = say;/);
  assert.match(JS, /if \(!box \|\| box\.hidden\) \{ ASK\.said = ''; return; \}/);
  assert.match(JS, /ASK\.saidAt = Date\.now\(\);/);
  // #4824: one Remove at a time; the row says Removing while the connector is still telling Kosmos+.
  // kosmos#9731: Remove from every computer (removeall) takes the same path and the same lock.
  const at = JS.indexOf("if (act === 'removeyes' || act === 'removeall')");
  assert.ok(at > 0, 'the Remove handler was not found');
  const handler = JS.slice(at);
  assert.match(handler, /if \(ASK\.removing\) return;\s*const everywhere = act === 'removeall';\s*ASK\.confirm = null;\s*ASK\.removing = id;\s*paintDevices\(\);/);
  assert.match(handler, /finally \{ ASK\.removing = null; \}/);
  assert.match(JS, /if \(act === 'remove'\) \{ if \(ASK\.removing\) return;/);
  assert.match(JS, /confirming \|\| ASK\.removing \? ' disabled' : ''/);
  assert.doesNotMatch(JS.slice(JS.indexOf('async function paintDevices'), JS.indexOf('function removedWords')), /msg\.textContent = '';/, 'a repaint clears the line again');
  assert.match(JS, /if \(act === 'remove'\) \{ if \(ASK\.removing\) return; ASK\.confirm = id; ASK\.said = '';/);
  assert.match(JS, /if \(act === 'keep'\) \{ ASK\.confirm = null; ASK\.said = '';/);
  assert.match(handler, /ASK\.said = removedWords\(got, everywhere\);/);
});

/* kosmos#5786 (Josh 10-10, a new customer: "there is no where for me to confirm this code"): a browser on a computer
   is usually the tab the person signed in or up in, so the card says where its code is (that browser, that tab).
   The names are the two asking pages' own (relay signin.html deviceNameFor and the tunnel gate.html deviceName, alike:
   "Mac", "Windows PC", "Chromebook", "Linux computer", then " · " and the browser); each shows its own code, so the
   sentence names no host. A phone, a tablet, an app or a nameless browser keeps "the device in
   your hand". */
test('#5786 a desktop browser is told its code is in that browser, in the tab where they signed in; a phone or app keeps the device in your hand', () => {
  const m = JS.match(/const deskBrowser = (\/.+\/)\.exec\(/);
  assert.ok(m, 'the desktop-browser pattern moved; re-anchor');
  const re = eval(m[1]);   // the page's own literal, so the test measures what ships
  for (const [name, browser] of [['Mac · Safari', 'Safari'], ['Windows PC · Edge', 'Edge'], ['Chromebook · Chrome', 'Chrome'], ['Linux computer · Firefox', 'Firefox']]) {
    const got = re.exec(name);
    assert.ok(got, name + ' is a browser on a computer but was not recognised');
    assert.equal(got[2], browser);
  }
  // The asking device chooses its own name (the coordinator only trims it), so a name with words of its own after the
  // browser must not reach the sentence: only deviceNameFor's browsers do.
  for (const name of ['iPhone · Safari', 'iPad · Safari', 'Android phone · Chrome', 'Android tablet · Chrome', 'PizzaRama (Kosmos app)', 'Mac', 'Browser', 'Unknown device',
    'Mac · Safari, or on any screen, even if it differs', 'Mac · Brave', 'Windows PC · ']) {
    assert.equal(re.exec(name), null, name + ' was read as a browser on a computer');
  }
  assert.match(JS, /'Allow only if this code is showing in ' \+ askEsc\(deskBrowser\[2\]\) \+ ', in the tab where you signed in\.'/);
  // The browser name is escaped where it is put into the card.
  assert.doesNotMatch(JS, /showing in ' \+ deskBrowser\[2\]/);
});

/* kosmos#9670 (the shared look, card comment 7332824265): a request named exactly "iPhone" gets the iPhone line. Run,
   not grepped: the page's own `say` statement, with the page's own escaper. */
test('kosmos#9670 the iPhone app is told "Allow only if your iPhone shows this code."; every other device keeps its line', () => {
  const at = JS.indexOf('const say = d.joining_computer');
  assert.ok(at > -1, 'the say sentence moved; re-anchor');
  const end = JS.indexOf("'Allow only if this is the device in your hand.';", at);
  assert.ok(end > at, 'the say sentence lost its last line; re-anchor');
  const stmt = JS.slice(at, end + "'Allow only if this is the device in your hand.';".length);
  const e0 = JS.indexOf('function askEsc(');
  assert.ok(e0 > -1, 'askEsc moved out of the Allow block; re-anchor');
  const esc = new Function(JS.slice(e0, JS.indexOf('\n', e0)) + '\nreturn askEsc;')();   // one line on the page
  assert.equal(esc('<b>'), '&lt;b&gt;', 'CONTROL: the escaper lifted is the page\'s own');
  // kosmos#9731: `oneTap` and `tapKind` are the render's own locals; false keeps every line below as it was.
  const sayFull = new Function('d', 'deskBrowser', 'askEsc', 'oneTap', 'tapKind', stmt + '\nreturn say;');
  const say = (d, deskBrowser, askEsc) => sayFull(d, deskBrowser, askEsc, false, 'x');
  assert.equal(say({ name: 'iPhone', code: 'QR-RX' }, null, esc), 'Allow only if your iPhone shows this code.');
  // Controls: the exact name only (a device names itself), and no code keeps the no-code line.
  for (const name of ['iPhone · Safari', 'iphone', 'iPhone ', 'Android phone', 'iPad', 'Unknown device']) {
    assert.equal(say({ name, code: 'QR-RX' }, null, esc), 'Allow only if this code is showing on the device in your hand.', name);
  }
  assert.equal(say({ name: 'iPhone' }, null, esc), 'Allow only if this is the device in your hand.', 'no code: nothing to match');
  assert.equal(say({ name: 'iPhone', code: 'QR-RX', cloud: true }, null, esc).startsWith('Allow if you just started'), true, 'a cloud machine keeps its own line');

  // kosmos#9731 (option 1): a sign-in confirmed by email and phone asks once, with fixed words for the kind.
  assert.equal(sayFull({ name: 'iPhone', code: 'QR-RX' }, null, esc, true, 'iPhone'), 'Your new iPhone signed in with your email and phone. Allow?');
  assert.equal(sayFull({ name: 'iPad', code: 'QR-RX' }, null, esc, true, 'device'), 'Your new device signed in with your email and phone. Allow?');
  // Review 2: the page's own one-tap gate, run, not passed in.
  const ot = JS.match(/const oneTap = (.+);\n/);
  assert.ok(ot, 'oneTap moved; re-anchor');
  const ac = JS.match(/function askComputerRow\(d\) \{ return (.+); \}/);
  assert.ok(ac, 'askComputerRow moved; re-anchor');
  const askComputerRowOf = new Function('d', 'return ' + ac[1] + ';');
  const oneTapOf = (d, waitLine) => new Function('d', 'askComputerRow', 'waitLine', 'return ' + ot[1] + ';')(d, askComputerRowOf, waitLine || '');
  const base = { device_id: 'p', name: 'iPhone', code: 'K7-4M', phone_confirmed: true };
  assert.equal(oneTapOf(base), true, 'CONTROL: a marked phone row with a code is one tap');
  for (const [what, d, wl] of [
    ['no mark', { ...base, phone_confirmed: undefined }], ['a string mark', { ...base, phone_confirmed: 'true' }],
    ['no code', { ...base, code: '' }], ['a computer joining', { ...base, joining_computer: 'mac' }],
    ['a former computer', { ...base, code_wait: 'was_a_computer' }], ['a cloud machine', { ...base, cloud: true }],
    ['a code check', { ...base, recheck: true }], ['a device already turned away', { ...base, denied_at: 1756000000 }], ['a wait line', base, 'Working out the code'],
  ]) assert.equal(oneTapOf(d, wl), false, what + ' took the one-tap card');
  // Review 3: on a one-tap card any refusal that names a code is replaced, whether a tunnel tag or a sentence.
  const ew = JS.match(/: oneTap && \((.+)\) \? \(holdAllow\n\s*\? '([^']+)'\n\s*: '([^']+)'\)/);
  assert.ok(ew, 'the one-tap refusal arm moved; re-anchor');
  const namesCode = new Function('e', 'return ' + ew[1] + ';');
  assert.equal(namesCode({ because: 'code_changed' }), true);
  // Review 8: every tunnel code_* tag, since the neutral sentence names no code (code_pending would promise one).
  for (const t of ['code_pending', 'code_many', 'code_typed']) assert.equal(namesCode({ because: t }), true, t);
  assert.equal(namesCode({ because: 'The code on this request has changed since it was shown.', sheetRefused: true }), true);
  // Review 4: matched by tag, never by words, so an unrelated sentence that names a code keeps its words.
  assert.equal(namesCode({ because: 'Too many tries with a code. Wait a minute.', sheetRefused: false }), false);
  assert.equal(namesCode({ because: 'That request is no longer waiting, so nothing was allowed.' }), false, 'CONTROL: other refusals keep their words');
  // The page keeps the server's tag on the error (one place, the Allow's error branch).
  assert.match(JS, /const sheetRefused = !!said && said\.code === 'allow_code_changed';\n\s*const sheetStale = sheetRefused \|\| \(!!said && said\.code === 'allow_no_code'\);/);
  // Review 5: and the error state carries it, and the list is read again after one.
  assert.match(JS, /ASK\.done\[id\] = \{ state: 'error',[^\n]*, sheetRefused \};\n\s*if \(\(tag \|\| sheetStale\) && typeof pollAsk === 'function'\) pollAsk\(\);/);
  assert.doesNotMatch(ew[2], /code/i);
  assert.doesNotMatch(ew[3], /code/i);
  assert.doesNotMatch(ew[2], /press Allow/, 'review 6: Allow is held, so the words do not ask for it');
  // Review 1: the words are fixed, never the device's own name.
  const tk = JS.match(/const tapKind = (.+);\n/);
  assert.ok(tk, 'tapKind moved; re-anchor');
  const tapKindOf = new Function('d', 'deskBrowser', 'return ' + tk[1] + ';');
  assert.equal(tapKindOf({ name: 'iPhone' }, null), 'iPhone');
  assert.equal(tapKindOf({ name: 'iPhone (verified by Kosmos)' }, null), 'device');
  assert.equal(tapKindOf({ name: 'Mac \u00b7 Safari' }, ['x', 'Mac', 'Safari']), 'browser');
  assert.equal(tapKindOf({ name: 'Unknown device' }, null), 'device');
  assert.equal(sayFull({ name: 'x', joining_computer: 'mac' }, null, esc, true, 'x'), '', 'a computer joining keeps its empty line');
});

test('kosmos#6666: while Kosmos+ is paused for maintenance the Plus section says why no request shows', () => {
  // The line exists once, inside the requests section, and starts hidden.
  const line = PAGE.match(/<p class="plus-paused" id="plus-paused" hidden>([^<]+)<\/p>/);
  assert.ok(line, 'the paused line is missing, or does not start hidden');
  assert.equal(PAGE.split('id="plus-paused"').length - 1, 1, 'the paused line appears more than once');
  assert.match(line[1], /^Kosmos\+ is paused for maintenance\. /);
  const panel = PAGE.slice(PAGE.indexOf('id="plus-asks"'), PAGE.indexOf('id="plus-ask-rows"'));
  assert.ok(panel.includes('id="plus-paused"'), 'the paused line is not inside the requests section');
  // The poll reads paused as exactly true, and painting shows the line and keeps the section open for it.
  assert.match(JS, /ASK\.paused = r\.paused === true;/);
  assert.match(JS, /const anything = [^;]*\|\| ASK\.paused;/);
  assert.match(JS, /document\.getElementById\('plus-paused'\); if \(p\) p\.hidden = !ASK\.paused;/);
});

/* kosmos#8525 (#4903 D2): a Kosmos cloud machine waiting for this computer's Allow (the board's `cloud`) has its own
   heading and line, and no code anywhere; it was drawn as a former computer that "cannot be allowed". */
test('#8525 a cloud machine reads "Your cloud machine ... wants to join", escaped; a computer and a phone keep theirs (CONTROL)', () => {
  const lift = (name) => {
    const at = JS.indexOf('function ' + name + '(');
    assert.ok(at > -1, name + ' moved; re-anchor');
    const end = JS.indexOf('\n}\n', at);
    return JS.slice(at, end + 2);
  };
  // eslint-disable-next-line no-new-func
  const askHead = new Function(lift('askEsc') + lift('askKind') + lift('askHead') + 'return askHead;')();
  assert.equal(askHead({ cloud: true, name: 'cloud-d296a63b' }), 'Your cloud machine "cloud-d296a63b" wants to join');
  assert.equal(askHead({ cloud: true, name: '<b>x</b>' }), 'Your cloud machine "&lt;b&gt;x&lt;/b&gt;" wants to join');
  assert.equal(askHead({ cloud: true, name: null }), 'Your cloud machine wants to join');
  // CONTROLS: a joining computer and a phone read as before, and a cloud mark that is not true is not cloud.
  assert.equal(askHead({ joining_computer: 'tmnt' }), 'Your computer "tmnt" wants to join');
  assert.equal(askHead({ name: 'iPhone' }), 'iPhone wants to connect to your Kosmos');
  assert.equal(askHead({ cloud: false, name: 'iPhone' }), 'iPhone wants to connect to your Kosmos');
  assert.match(JS, /: d\.cloud \? 'Allow if you just started a Kosmos cloud machine\. Kosmos\+ runs it for you, so there is no code to check\.'/);
  assert.match(JS, /: d\.cloud \? 'cloud machine' \+ \(d\.name/, 'the Allow button does not name a cloud machine as one');
});

test('#8525 a cloud machine is a computer row (no age, no fading), and its allowed and turned-away lines are its own', () => {
  const at = JS.indexOf('function askComputerRow(');
  const askComputerRow = new Function(JS.slice(at, JS.indexOf('\n', at)) + '\nreturn askComputerRow;')();
  assert.equal(askComputerRow({ cloud: true }), true);
  assert.equal(askComputerRow({ cloud: false, name: 'iPhone' }), false, 'CONTROL: a phone is not a computer row');
  assert.match(JS, /if \(d\.cloud\) return '<div class="askrow done"><p class="askok">' \+ cloudWho \+ ' is connected\.<\/p>' \+\n\s+'<p>It is added to your Kosmos\+ account\. You can cancel it on your Kosmos\+ account page\.<\/p><\/div>';/);
  assert.match(JS, /if \(d\.cloud\) return '<div class="askrow done"><p>Turned away\. To stop ' \+ \(d\.name \? 'your cloud machine ' \+ askEsc\(d\.name\) : 'your cloud machine'\) \+ ', cancel it on your Kosmos\+ account page\.<\/p>'/);
  // A cloud machine is named by its name or not at all, never "Unknown device"; and its re-ask has no password sentence.
  const cw = JS.match(/const cloudWho = (d\.cloud \? .+ : '');/);
  assert.ok(cw, 'cloudWho moved; re-anchor');
  const at2 = JS.indexOf('function askEsc(');
  const cloudWho = new Function('d', JS.slice(at2, JS.indexOf('\n', at2)) + '\nreturn ' + cw[1] + ';');
  assert.equal(cloudWho({ cloud: true, name: 'cloud-d296a63b' }), 'Your cloud machine cloud-d296a63b');
  assert.equal(cloudWho({ cloud: true, name: '' }), 'Your cloud machine');
  assert.equal(cloudWho({ cloud: true, name: '<b>' }), 'Your cloud machine &lt;b&gt;');
  assert.match(JS, /: d\.cloud \? ' You said no to this cloud machine ' \+ askAgoSpan\(d\.denied_at\) \+ ' and it has asked again\.'\n/);
  assert.match(JS, /: d\.cloud \? 'cloud machine' \+ \(d\.name \? ' ' \+ askEsc\(d\.name\) : ''\)/, 'the Allow label of a cloud machine is not "cloud machine" plus its name or nothing');
  assert.match(JS, /fresh\.every\(\(d\) => d\.joining_computer \|\| d\.cloud\) \? n \+ ' of your computers want to join\.'/);
});
