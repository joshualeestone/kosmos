'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4409: voice in Kosmos. Talk to an agent (a mic in each composer, the Mac app's ON-DEVICE recognizer)
 * and hear an agent (read aloud, the page's on-device voices).
 *
 * The pure helpers are EXECUTED (lifted out of the page, the way web.quoteb.test.js runs page code),
 * because a grep for a function name proves nothing about what it does with an input. What cannot run
 * here (a WKWebView bridge, a microphone, a signature) is read from source, and each read names the
 * silent failure it guards: the native half's decisions run as rows in --kosmos-app-voice-selftest at
 * bundle build.
 *
 *   node --test web.voice-4409.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/* The page's CURRENT is a board card, so the harness gets REAL cards from test-support/fleet (the fixture-discipline
   rule: a hand-built card is free to carry fields the producer never emits). Sandboxed data root first. */
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-4409-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
const fleet = require('./test-support/fleet');
const BOARD = fleet.install([fleet.agent('april'), fleet.agent('casey')]);
test.after(() => BOARD.restore());
const CARD = (name) => {
  const c = BOARD.agents.find((a) => a.sessionName === name);
  assert.ok(c && c.sessionName, 'the fixture produced no card for ' + name);
  return c;
};

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SWIFT = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');
const ENTS = fs.readFileSync(path.join(__dirname, 'native-app', 'kosmos-app.entitlements'), 'utf8');

function fn(name) {
  const at = PAGE.indexOf('\nfunction ' + name + '(');
  assert.notEqual(at, -1, name + ' is gone from the page');
  const end = PAGE.indexOf('\n}\n', at);
  return PAGE.slice(at + 1, end + 2);
}
// eslint-disable-next-line no-new-func
const lifted = new Function(fn('voiceSplice') + fn('speechTidy') + fn('speechChunks')
  + 'return { voiceSplice, speechTidy, speechChunks };')();

test('#4409: the instrument is reading the real files', () => {
  assert.ok(PAGE.length > 1000000, 'index.html read back only ' + PAGE.length + ' bytes');
  assert.ok(SWIFT.length > 40000, 'main.swift read back only ' + SWIFT.length + ' bytes');
});

test('#4409: heard words land at the caret, spaced from their neighbours, and never past the box\'s cap', () => {
  const { voiceSplice } = lifted;
  assert.deepEqual(voiceSplice('', 'hello there', '', 0), { text: 'hello there', caret: 11 });
  assert.deepEqual(voiceSplice('Hi', 'there', '', 0), { text: 'Hi there', caret: 8 }, 'glued to the word before it');
  assert.deepEqual(voiceSplice('Hi ', 'there', 'now', 0), { text: 'Hi there now', caret: 8 }, 'glued to the word after it');
  assert.deepEqual(voiceSplice('a\n', 'b', '\nc', 0), { text: 'a\nb\nc', caret: 3 }, 'an existing line break is a space');
  assert.deepEqual(voiceSplice('keep', '   ', ' this', 0), { text: 'keep this', caret: 4 }, 'nothing heard leaves the box as it was');
  assert.deepEqual(voiceSplice('abc', 'long text', '', 6), { text: 'abc lo', caret: 6 }, 'the 10,000 cap is a property of the box, and dictation does not get around it');
  // Review 7: at the cap the HEARD words give way, never the person's text after the caret.
  assert.deepEqual(voiceSplice('ab', 'hello', 'XYZ', 8), { text: 'ab h XYZ', caret: 4 }, 'the person\'s text after the caret was cut to fit the heard words');
  assert.deepEqual(voiceSplice('abcd', 'hello', 'XYZ', 8), { text: 'abcdXYZ', caret: 4 }, 'with no room the box changed');
  assert.deepEqual(voiceSplice('ab', 'hi', 'XYZ', 100), { text: 'ab hi XYZ', caret: 5 }, 'control: under the cap nothing is trimmed');
  // Review 8: a selection is replaced only when words land; nothing heard, or no room, gives it back.
  assert.deepEqual(voiceSplice('a ', '  ', ' z', 0, 'old paragraph'), { text: 'a old paragraph z', caret: 15 }, 'an empty result deleted the selected text');
  assert.deepEqual(voiceSplice('abcd', 'hello', 'XYZ', 9, 'ss'), { text: 'abcdssXYZ', caret: 6 }, 'no room deleted the selected text');
  assert.deepEqual(voiceSplice('a ', 'new words', ' z', 0, 'old'), { text: 'a new words z', caret: 11 }, 'control: heard words replace the selection');
  // Review 8 NITs: never half an emoji at the cap, no trailing space from the cut.
  const e = voiceSplice('ab', 'go\uD83D\uDE00x', '', 6);   // room 3: the cut lands between the emoji's two halves
  assert.doesNotMatch(e.text, /[\uD800-\uDBFF]$/, 'a lone surrogate (half an emoji) went into the box');
  assert.equal(e.text, 'ab go', 'the cut words kept a trailing space or half an emoji');
  assert.equal(voiceSplice('ab', 'go xy', '', 6).text, 'ab go', 'the cut words kept a trailing space');
});

test('#4409: a message is read as words: code announced, links named, markdown marks silent', () => {
  const { speechTidy } = lifted;
  assert.equal(speechTidy('Run this:\n```sh\nrm -rf build\n```\nthen check.'), 'Run this: Code block. then check.');
  assert.equal(speechTidy('Open ```unclosed code to the end'), 'Open Code block.', 'an unclosed fence still is not spelled out');
  assert.equal(speechTidy('See [the card](https://github.com/x/y/issues/1).'), 'See the card.');
  assert.equal(speechTidy('It is at https://github.com/x/y.'), 'It is at link.', 'the sentence keeps its full stop');
  assert.equal(speechTidy('## Plan\n**Bold** and `npm test`\n- one\n1. two\n> quoted'), 'Plan Bold and npm test one two quoted');
  assert.equal(speechTidy(''), '');
});

test('#4409: long text is spoken in pieces at sentence ends, none over the cap, nothing lost', () => {
  const { speechChunks } = lifted;
  const long = 'One. Two! ' + 'word '.repeat(90) + 'end.';
  const parts = speechChunks(long, 100);
  assert.ok(parts.length > 3, 'a long message went as one utterance');
  for (const p of parts) assert.ok(p.length <= 100, 'a piece over the cap: ' + p.length);
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), long.trim().replace(/\s+/g, ' '), 'words were dropped or reordered');
  assert.deepEqual(speechChunks('Short. Also short.', 220), ['Short. Also short.']);
  assert.deepEqual(speechChunks('', 220), []);
});

test('#4409: the mic is drawn only where the on-device bridge exists; a browser never gets a network recognizer', () => {
  assert.equal((PAGE.match(/class="micbtn"/g) || []).length, 3, 'the DM, the room and the Guide each have one mic');
  for (const [id, box] of [['d-mic', 'd-say'], ['pj-mic', 'pj-post'], ['asp-mic', 'asp-say']]) {
    assert.match(PAGE, new RegExp('id="' + id + '" type="button" data-voice-for="' + box + '"'), id + ' does not point at its own box');
  }
  assert.match(PAGE, /\.micbtn \{ display: none;/, 'the mic is drawn by default, in a browser with no bridge');
  assert.match(PAGE, /html\.has-voice \.micbtn \{ display: grid; \}/);
  assert.match(PAGE, /\n  if \(vb\) document\.documentElement\.classList\.add\('has-voice'\);/);
  assert.match(fn('voiceBridge'), /window\.webkit\.messageHandlers\.kosmosVoice/);
  // Slice 3: the browser's recognizer is reached ONLY inside voicePhoneBridge, ONLY on a phone (a coarse pointer with no
  // hover), and ONLY when the Mac app's bridge is absent. Anywhere else in the page it would put a mic on a computer.
  const phone = fn('voicePhoneBridge');
  assert.match(phone, /window\.SpeechRecognition \|\| window\.webkitSpeechRecognition/);
  assert.match(phone, /matchMedia\('\(hover: none\) and \(pointer: coarse\)'\)/, 'the recognizer is no longer limited to phones');
  assert.match(phone, /if \(!Rec \|\| !phone\) return null;/);
  assert.match(fn('voiceBridge'), /if \(native\) return native;[\s\S]*return voicePhoneBridge\(\);/, 'the Mac app\'s on-device bridge no longer comes first');
  const rest = PAGE.replace(phone, '');
  assert.doesNotMatch(rest, /new\s+\(?\s*(window\.)?(webkit)?SpeechRecognition\b/i, 'the page builds a browser recognizer outside the phone shim');
  assert.doesNotMatch(rest, /=\s*(window\.)?(webkitSpeechRecognition|SpeechRecognition)\b/, 'the page reaches for a browser recognizer outside the phone shim');
});

test('#4409: sending, typing or leaving while listening drops anything still coming', () => {
  // #4409 slice 2: a composer's Send still stops listening (slice 1), and a dialog mic's box stops on any button too.
  assert.match(PAGE, /closest\('#d-send, #pj-post-go, #asp-send'\)/, 'a word heard after Send would land in the emptied box');
  assert.match(PAGE, /VOICE\.btn\.classList\.contains\('fieldmic'\) && e\.target\.closest\('button, \[role="button"\], input\[type="submit"\]'\)/, 'a dialog mic no longer stops on Save or Create');
  const cancel = fn('voiceCancel');
  assert.match(cancel, /VOICE\.btn = null; VOICE\.box = null;/, 'late events are not cut off at once');
  assert.match(cancel, /postMessage\(\{ op: 'cancel' \}\)/);
  assert.match(PAGE, /if \(!ev \|\| !VOICE\.btn\) return;   \/\/ a late word after a cancel goes nowhere/);
  assert.match(PAGE, /voiceCancel\(\);   \/\/ typing \(or Enter to send\) takes the box back/);
  // hashchange covers a hand-typed address only; opening another agent fires no event (history.replaceState), so the
  // guard that matters is the view check below, which the next test EXECUTES.
  assert.match(PAGE, /window\.addEventListener\('hashchange', \(\) => voiceCancel\(\)\);/);
});

/* The page's own functions, run against stubs: the view check in voiceOnEvent is what keeps one agent's words out of
   the next agent's box, so it is driven, not grepped. */
/* One statement of the page's, by its opening words, so the harness runs on the page's own state shapes. */
function pageLine(head) {
  const at = PAGE.indexOf('\n' + head);
  assert.notEqual(at, -1, head + ' is gone from the page');
  return PAGE.slice(at + 1, PAGE.indexOf(';', at) + 1);
}
function voiceHarness() {
  const posted = [];
  const mkBtn = () => ({ attrs: {}, classList: { toggle() {} }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] || null; }, title: '' });
  const mkBox = (id) => ({ id, value: '', maxLength: 0, isConnected: true, shown: true, focused: 0, focus() { this.focused += 1; }, getClientRects() { return this.shown ? [1] : []; }, setSelectionRange() {}, dispatchEvent() {} });
  // eslint-disable-next-line no-new-func
  const timers = [];
  const make = new Function('window', 'document', 'posted', 'setInterval', 'clearInterval',
    'let CURRENT = null; let PJ_CURRENT = null; const VOICE_SAYS = { \'speech-denied\': \'(speech refused)\', \'mic-denied\': \'(mic refused)\', \'mic-restricted\': \'(mic restricted)\' }; const VOICE_SAYS_PHONE = {};\n'
    + ['const VOICE = {', 'const SPEAK = {', 'let VOICE_WATCH =', 'const VOICE_LISTENING =', 'let VOICE_PHONE =', 'const VOICE_SETTINGS_PANE =', 'const VOICE_SETTINGS =', 'const VOICE_SETTINGS_WAIT =', 'const VOICE_SETTINGS_WAIT_MS ='].map(pageLine).join('\n') + '\n'   // the page's own state, not a copy
    + ['viewKey', 'shownNow', 'voiceWhere', 'voiceBridge', 'voicePhoneWho', 'voicePhoneBridge', 'voiceListeningLine', 'voiceSplice', 'voicePaint', 'voiceSay', 'voiceMsgEl', 'voiceMsgEmpty', 'voiceUnsayOwn', 'voiceUnsay', 'voiceSettingsClear', 'voiceSettingsOffer', 'voiceWho', 'voiceStop', 'voiceToggle', 'voiceCancel', 'voiceOnEvent', 'voiceSpeakWatch', 'speakStop', 'speakPaint', 'speakSameText', 'speakFollow', 'speechTidy', 'speechTextOfRow'].map(fn).join('\n')
    + '\nreturn { VOICE, SPEAK, voiceWhere, voiceToggle, voiceOnEvent, speakFollow, viewKey, watching() { return VOICE_WATCH; }, set(card, room) { CURRENT = card || null; PJ_CURRENT = room; } };');
  const win = { webkit: { messageHandlers: { kosmosVoice: { postMessage(m) { posted.push(m); } } } }, speechSynthesis: { cancel() {} } };
  const doc = { hidden: false, boxes: {}, getElementById(id) { return this.boxes[id] || null; }, querySelectorAll: () => [] };
  const h = make(win, doc, posted, (f) => { timers.push(f); return timers.length; }, (n) => { timers[n - 1] = null; });
  const tick = () => timers.forEach((f) => f && f());
  return { h, posted, mkBtn, mkBox, doc, tick, timers };
}

test('#4409 review 1: a word heard after switching to another agent goes nowhere and stops the mic', () => {
  const { h, posted, mkBtn, mkBox } = voiceHarness();
  const box = mkBox('d-say');
  h.set(CARD('april'), null);
  box.value = 'Please check';
  Object.assign(h.VOICE, { btn: mkBtn(), box, before: 'Please check', after: '', where: h.voiceWhere(box), last: 'Please check' });
  h.voiceOnEvent({ kind: 'partial', text: 'the build' });
  assert.equal(box.value, 'Please check the build', 'control: the same agent gets the words');
  /* Opened Casey: no hashchange, the same #d-say box. The box value is left EXACTLY as dictation left it, so the
     review-6 "box changed" guard cannot be what stops this: only the view check can. */
  h.set(CARD('casey'), null);
  h.voiceOnEvent({ kind: 'final', text: 'the build now' });
  assert.equal(box.value, 'Please check the build', 'April\'s words kept landing after the switch to Casey');
  assert.equal(h.VOICE.btn, null, 'still listening after the switch');
  assert.deepEqual(posted.at(-1), { op: 'cancel' }, 'the mic was not told to stop');
});

test('#4409 review 1: closing the Guide (its box hidden) or a hidden page also stops the words', () => {
  const { h, mkBtn, mkBox, doc } = voiceHarness();
  const box = mkBox('asp-say');
  Object.assign(h.VOICE, { btn: mkBtn(), box, before: '', after: '', where: h.voiceWhere(box) });
  box.shown = false;
  h.voiceOnEvent({ kind: 'partial', text: 'hello' });
  assert.equal(box.value, '', 'words landed in a closed Guide');
  const box2 = mkBox('d-say');
  Object.assign(h.VOICE, { btn: mkBtn(), box: box2, before: '', after: '', where: h.voiceWhere(box2) });
  doc.hidden = true;
  h.voiceOnEvent({ kind: 'partial', text: 'hello' });
  assert.equal(box2.value, '', 'words landed while the window was hidden');
});

test('#4409 review 2: moving from one mic to another, the old session\'s late "stopped" does not end the new one', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  doc.boxes['d-say'] = mkBox('d-say'); doc.boxes['asp-say'] = mkBox('asp-say');
  const dm = mkBtn(); dm.attrs['data-voice-for'] = 'd-say';
  const guide = mkBtn(); guide.attrs['data-voice-for'] = 'asp-say';
  h.voiceToggle(dm);
  const first = posted.at(-1);
  assert.equal(first.op, 'start');
  assert.equal(doc.boxes['d-say'].focused, 1, 'the box does not get focus back, so Escape from the keyboard cannot stop the mic');
  h.voiceOnEvent({ kind: 'listening', id: first.id });
  h.voiceToggle(guide);   // cancel(first) then start(second), in one turn
  assert.deepEqual(posted.slice(-2).map((m) => m.op), ['cancel', 'start']);
  const second = posted.at(-1);
  assert.notEqual(second.id, first.id, 'two starts share one id');
  h.voiceOnEvent({ kind: 'stopped', id: first.id });   // the cancel's answer, arriving late
  assert.equal(h.VOICE.btn, guide, 'the old stopped ended the new session: mic on, button off');
  h.voiceOnEvent({ kind: 'partial', text: 'hello', id: second.id });
  assert.equal(doc.boxes['asp-say'].value, 'hello', 'the new session\'s words were dropped');
  h.voiceOnEvent({ kind: 'partial', text: 'stale', id: first.id });
  assert.equal(doc.boxes['asp-say'].value, 'hello', 'a word from the old session landed');
  h.voiceOnEvent({ kind: 'stopped', id: second.id });
  assert.equal(h.VOICE.btn, null, 'control: the new session\'s own stopped ends it');
});

test('#4409 review 2: the watch stops the mic after a switch with nothing heard, and stops itself after', () => {
  const { h, posted, mkBtn, mkBox, doc, tick, timers } = voiceHarness();
  doc.boxes['d-say'] = mkBox('d-say');
  const dm = mkBtn(); dm.attrs['data-voice-for'] = 'd-say';
  h.set(CARD('april'), null);
  h.voiceToggle(dm);
  assert.ok(h.watching(), 'no watch while listening');
  tick();
  assert.equal(h.VOICE.btn, dm, 'control: the watch cancelled with nothing moved');
  h.set(CARD('casey'), null);
  tick();
  assert.equal(h.VOICE.btn, null, 'the mic listened on after a silent switch');
  assert.equal(posted.at(-1).op, 'cancel');
  tick();
  assert.equal(h.watching(), 0, 'the watch never stops');
  assert.equal(timers.filter(Boolean).length, 0);
});

test('#4409 review 5: a read-only or closed box takes no spoken words', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  const guide = mkBox('asp-say'); guide.readOnly = true; doc.boxes['asp-say'] = guide;
  const g = mkBtn(); g.attrs['data-voice-for'] = 'asp-say';
  h.voiceToggle(g);
  assert.equal(posted.length, 0, 'the mic started on an ended Guide chat');
  const dm = mkBox('d-say'); doc.boxes['d-say'] = dm;
  const b = mkBtn(); b.attrs['data-voice-for'] = 'd-say';
  h.voiceToggle(b);
  const id = posted.at(-1).id;
  h.voiceOnEvent({ kind: 'partial', text: 'one', id });
  assert.equal(dm.value, 'one', 'control: an open box gets the words');
  dm.disabled = true;   // the agent went offline mid-dictation
  h.voiceOnEvent({ kind: 'partial', text: 'one two', id });
  assert.equal(dm.value, 'one', 'words landed in a box the person can no longer type in');
  assert.equal(h.VOICE.btn, null, 'still listening into a closed box');
});

test('#4409 review 6: anything else writing the box while listening (an emoji, a Reply mention, undo) stops dictation instead of being wiped', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  const box = mkBox('pj-post'); box.value = 'hi'; doc.boxes['pj-post'] = box;
  const b = mkBtn(); b.attrs['data-voice-for'] = 'pj-post';
  h.voiceToggle(b);
  const id = posted.at(-1).id;
  h.voiceOnEvent({ kind: 'partial', text: 'there', id });
  assert.equal(box.value, 'hi there', 'control: words land');
  box.value = '@april hi there';   // Reply added the mention (no key, no paste)
  h.voiceOnEvent({ kind: 'partial', text: 'there friend', id });
  assert.equal(box.value, '@april hi there', 'the next word wiped what the page wrote');
  assert.equal(h.VOICE.btn, null, 'still listening after the box changed under it');
});

test('#4409 review 6: starting the mic keeps another message\'s line; the listening line waits for an empty one', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  const msg = { textContent: 'Still sending your last message.' };
  doc.boxes['d-say'] = mkBox('d-say'); doc.boxes['d-say-msg'] = msg;
  const b = mkBtn(); b.attrs['data-voice-for'] = 'd-say'; b.attrs['data-voice-msg'] = 'd-say-msg';
  h.voiceToggle(b);
  h.voiceOnEvent({ kind: 'listening', id: posted.at(-1).id });
  assert.equal(msg.textContent, 'Still sending your last message.', 'the mic wiped or overwrote another message');
});

test('#4409 review 5: listening is said in the box\'s message line, and cleared when it ends', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  const msg = { textContent: '' };
  doc.boxes['d-say'] = mkBox('d-say'); doc.boxes['d-say-msg'] = msg;
  const b = mkBtn(); b.attrs['data-voice-for'] = 'd-say'; b.attrs['data-voice-msg'] = 'd-say-msg';
  h.voiceToggle(b);
  h.voiceOnEvent({ kind: 'listening', id: posted.at(-1).id });
  assert.match(msg.textContent, /Press Escape to stop/, 'a screen reader in the box hears nothing about listening');
  h.voiceOnEvent({ kind: 'stopped', id: posted.at(-1).id });
  assert.equal(msg.textContent, '', 'the listening line stays after it stopped');
});

test('#4409 review 1: read-aloud follows its message through a repaint, and stops when the view moves', () => {
  const { h, mkBtn, doc } = voiceHarness();
  const row = { isConnected: true, getClientRects: () => [1], querySelector: () => null, cloneNode() { return { querySelectorAll: () => [], textContent: 'Hello there.' }; } };
  const oldBtn = Object.assign(mkBtn(), { isConnected: false, closest: () => row });
  const newBtn = Object.assign(mkBtn(), { isConnected: true, closest: () => row });
  doc.querySelectorAll = () => [newBtn];
  h.set(CARD('april'), null);
  Object.assign(h.SPEAK, { btn: oldBtn, text: 'Hello there.', where: h.viewKey() });
  h.speakFollow();
  assert.equal(h.SPEAK.btn, newBtn, 'the repainted button lost the reading');
  assert.equal(newBtn.attrs['aria-pressed'], 'true', 'the repainted button says it is not reading');
  h.set(CARD('casey'), null);
  h.speakFollow();
  assert.equal(h.SPEAK.btn, null, 'reading went on after switching agent');
});

test('#4409 review 2: two messages with the same words: read-aloud stays on the one it started on', () => {
  const { h, mkBtn, doc } = voiceHarness();
  const mkRow = () => ({ isConnected: true, getClientRects: () => [1], querySelector: () => null, cloneNode() { return { querySelectorAll: () => [], textContent: 'Done.' }; } });
  const r1 = mkRow(), r2 = mkRow();
  const a = Object.assign(mkBtn(), { isConnected: true, closest: () => r1 });
  const b = Object.assign(mkBtn(), { isConnected: true, closest: () => r2 });
  doc.querySelectorAll = () => [a, b];
  h.set(CARD('april'), null);
  Object.assign(h.SPEAK, { btn: Object.assign(mkBtn(), { isConnected: false, closest: () => r2 }), text: 'Done.', where: h.viewKey(), nth: 1 });
  h.speakFollow();
  assert.equal(h.SPEAK.btn, b, 'the pressed state jumped to the other "Done."');
});

test('#4409: read aloud uses on-device voices only, and only an agent\'s message offers it', () => {
  assert.match(fn('speakVoice'), /\.filter\(\(v\) => v\.localService\)/, 'a network voice would send the message text off the Mac');
  assert.match(PAGE, /const agent = !!m && m\.operator !== true;/);
  assert.match(PAGE, /rxnsInner\(m && m\.reactions, true, agent, id, m && m\.claim\)/, 'the room offers read-aloud on the person\'s own post');   // #4631: the post's id follows, for Copy reference; #6949: then its claim
  assert.match(PAGE, /box\.hasAttribute\('data-speak'\),   \/\/ #4409/, 'a reaction repaint drops the read-aloud button');   // #4631's row id follows it as the fourth argument
  assert.match(PAGE, /if \(m\.from === session\) d\.appendChild\(speakButtonEl\(\)\);/, 'the Guide\'s answers cannot be read aloud');
  assert.match(fn('speechTextOfRow'), /'\.msg-nm, \.msg-t, \.msg-replyto, \.vh, \.rxns, button/, 'the name, the time or a button label is read out as the message');
  assert.match(fn('speechTextOfRow'), /querySelectorAll\('pre, \.mdcb'\)\.forEach\(\(n\) => n\.replaceWith\(document\.createTextNode\(' Code block\. '\)\)\)/, 'a rendered code block (span.mdcb) is spelled out');
  assert.match(fn('speechTextOfRow'), /\.msg-alsoans'\)\.forEach\(\(n\) => n\.remove\(\)\)/, 'a combined reply\'s "Also answers:" line is read out as the message (kosmos#9424)');
  assert.match(fn('speechTextOfRow'), /querySelectorAll\('br, p, li, div'\)/, 'lines run together when read');
});

test('#4409: the native recognizer is on-device only, and only the board\'s own page can start it', () => {
  assert.match(SWIFT, /^import Speech\b/m);
  assert.match(SWIFT, /req\.requiresOnDeviceRecognition = true/, 'dictation could go to Apple\'s servers');
  assert.match(SWIFT, /config\.userContentController\.add\(voice, name: "kosmosVoice"\)/);
  const at = SWIFT.indexOf('final class VoiceBridge');
  assert.notEqual(at, -1);
  const bridge = SWIFT.slice(at, SWIFT.indexOf('\n}\n', at));
  assert.match(bridge, /guard message\.frameInfo\.isMainFrame, let owner else \{ return \}/, 'a subframe could turn the mic on');
  assert.match(bridge, /owner\.isBoardOrigin\(host: origin\.host, port: origin\.port, scheme: origin\.protocol\)/, 'any local page could turn the mic on');
  assert.match(bridge, /guard Self\.usageStringsPresent\(Bundle\.main\.infoDictionary\) else \{ refuse\("not-set-up"\); return \}/,
    'with a usage string missing macOS kills the app at the request');
  assert.ok(bridge.indexOf('usageStringsPresent(Bundle') < bridge.indexOf('SFSpeechRecognizer.requestAuthorization'), 'the check runs after the request');
  assert.match(bridge, /refuse\("no-on-device"\)/);
  assert.doesNotMatch(bridge, /requiresOnDeviceRecognition = false/);
  assert.match(bridge, /weak var owner: AppDelegate\?\n    weak var webView: WKWebView\?/, 'the handler holds the app or the view strongly (a cycle)');
  // Review 1, read from source (a mic cannot run here): each names the failure it guards.
  assert.match(bridge, /private var recognizer: SFSpeechRecognizer\?/, 'the recognizer is released while its task runs');
  assert.match(bridge, /self\.recognizer = recognizer/, 'the recognizer is never held');
  assert.match(bridge, /DispatchQueue\.main\.asyncAfter\(deadline: \.now\(\) \+ 5, execute: wait\)/, 'a stop with no final answer leaves "Stop listening" for good');
  assert.match(SWIFT, /voice\?\.hostCancel\("window hidden"\)   \/\/ #4409: a hidden window never leaves the mic on/, 'closing the window leaves the mic on');
  assert.match(SWIFT, /func windowDidMiniaturize\(_ notification: Notification\) \{\n        voice\?\.hostCancel\("window minimised"\)/, 'minimising leaves the mic on');
  // Review 3: a page that died or was replaced draws every mic off, so the listening ends with it.
  assert.match(SWIFT, /func webViewWebContentProcessDidTerminate\(_ webView: WKWebView\) \{\n[^\n]*\n        voice\?\.hostCancel\("page process ended"\)/, 'a crashed page leaves the mic on with no button');
  assert.match(SWIFT, /didCommit navigation: WKNavigation!\) \{\n        voice\?\.hostCancel\("new page loaded"\)/, 'a reload draws the mic off while it listens');
  assert.match(SWIFT, /delegate\.voice = voice/, 'the app has no handle on the bridge, so hostCancel is never reached');
  assert.match(bridge, /event\["id"\] = pageId/, 'events carry no session id, so a late one ends the next session');
  assert.match(bridge, /private func emit\(_ event: \[String: Any\]\) \{\n        let event = Self\.stampId\(event, pageId: pageId\)/, 'emit no longer stamps the session id (#5481 moved it into stampId)');
  // #5481: the page and the app agree on the Settings message only by these names; a rename on one side would leave a
  // button that does nothing, which no pure selftest row can see.
  assert.match(bridge, /case "settings":[\s\S]{0,300}body\["pane"\] as\? String[\s\S]{0,900}body\["id"\] as\? String/, 'the app no longer reads pane and id from the settings op');
  assert.match(PAGE, /h\.postMessage\(\{ op: 'settings', pane: VOICE_SETTINGS\.pane, id: VOICE_SETTINGS\.id \}\)/, 'the page no longer posts op settings with pane and id');
  // ...and the names the app answers with, each seen on both sides.
  for (const kind of ['allowed', 'settings-next', 'refused']) {
    assert.ok(bridge.includes('"kind": "' + kind + '"'), 'the app no longer sends ' + kind);
    assert.ok(PAGE.includes("ev.kind === '" + kind + "'"), 'the page no longer reads ' + kind);
  }
  assert.ok(bridge.includes('"canOpenSettings": true') && PAGE.includes('ev.canOpenSettings === true'), 'the app and the page no longer agree on canOpenSettings');
  // The app's guards are pure and selftested; these pin that they are wired in where they act.
  assert.match(bridge, /case "settings":[\s\S]{0,400}Self\.settingsAccepted\(lastRefusal: lastRefusal, pane: pane\) else \{ return \}/, 'Settings opens without a denial to answer');
  assert.match(bridge, /private func refuse\(_ reason: String\) \{\n        pending = false\n        lastRefusal = reason/, 'refuse no longer records the denial Settings answers');
  assert.match(bridge, /if Self\.pageGone\(why\) \{ awaitingAllow = false; lastRefusal = "" \}/, 'a gone page no longer drops its Settings visit');
  assert.match(bridge, /self\.refuse\(Self\.micRefusal\(micAfter\)\)/, 'a refused mic is no longer told apart (restricted, never asked)');
  assert.match(bridge, /forName: NSApplication\.didBecomeActiveNotification[^\n]*\{ \[weak self\] _ in\s+self\?\.recheckAfterSettings\(\)/, 'nothing looks again when the person comes back from Settings');
  assert.match(bridge, /guard pending \|\| engine != nil/, 'a window hidden during the permission prompt leaves the next start listening');
});

test('#4409: the signature carries the microphone entitlement and the bundle carries both usage strings', () => {
  assert.match(ENTS, /<key>com\.apple\.security\.device\.audio-input<\/key><true\/>/);
  assert.equal((ENTS.match(/<key>/g) || []).length, 1, 'the entitlements file grants more than the mic');
  assert.match(BUILD, /--entitlements "\$REPO\/native-app\/kosmos-app\.entitlements" -s "\$_codesign_id" "\$STAGE\/app\/bin\/kosmos-app"/);
  assert.match(BUILD, /codesign -d --entitlements - --xml "\$STAGE\/app\/bin\/kosmos-app"/, 'the entitlement is not read back from the signature');
  assert.match(BUILD, /\*"com\.apple\.security\.device\.audio-input"\*\) echo/);
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-voice-selftest/, 'the build never runs the voice selftest');
  assert.match(BUILD, /\*"voice-check: all good"\*\) ;;/, 'the build accepts an exit 0 with no verdict');
  assert.match(SWIFT, /--kosmos-app-voice-selftest/);
  assert.match(SWIFT, /NO ON-DEVICE MODEL AT ALL REFUSES/, 'the row the promise rests on is gone');
  assert.match(SETUP, /<key>NSMicrophoneUsageDescription<\/key><string>Kosmos listens only while the microphone button is on, [^<]+<\/string>/);
  assert.match(SETUP, /<key>NSSpeechRecognitionUsageDescription<\/key><string>[^<]+<\/string>/);
});

test('#4409 CI: speakCan, which runs at boot, never reads window.speechSynthesis (that getter starts the speech service)', () => {
  // eslint-disable-next-line no-new-func
  const speakCan = new Function('window', fn('speakCan') + '\nreturn speakCan;');
  let reads = 0;
  const win = { SpeechSynthesisUtterance: function SpeechSynthesisUtterance() {} };
  Object.defineProperty(win, 'speechSynthesis', { enumerable: true, get() { reads += 1; return {}; } });
  assert.equal(speakCan(win)(), true, 'a page with speech is not seen as having it');
  assert.equal(reads, 0, 'speakCan read window.speechSynthesis at boot (measured: ~750ms off the first paint in Chromium)');
  assert.equal(speakCan({ SpeechSynthesisUtterance: function () {} })(), false, 'CONTROL: no speechSynthesis property is no speech');
  assert.equal(speakCan({ speechSynthesis: {} })(), false, 'CONTROL: no SpeechSynthesisUtterance is no speech');
});

test('#4409 slice 2: the New task mic line is cleared each time the dialog opens, like every other dialog mic line', () => {
  const open = fn('openNewTask');
  assert.match(open, /getElementById\('nt-voice-msg'\)\.textContent = '';/, 'a mic refusal would be shown again when New task reopens');
});

test('#4409 slice 3: a second press on the listening mic stops it through voiceStop, keeping the session for its last words', () => {
  const { h, posted, mkBtn, mkBox, doc } = voiceHarness();
  const box = mkBox('d-say');
  doc.boxes['d-say'] = box;
  const btn = mkBtn();
  btn.attrs['data-voice-for'] = 'd-say';
  h.voiceToggle(btn);
  assert.equal(posted.at(-1).op, 'start', 'control: the first press starts');
  h.voiceToggle(btn);
  assert.deepEqual(posted.at(-1), { op: 'stop' }, 'the second press did not stop');
  assert.equal(h.VOICE.stopping, true, 'the stop was not marked, so a late start could undo Finishing');
  assert.equal(h.VOICE.btn, btn, 'a stop ends the session only when the last words are back (stopped)');
});

test('#4409 slice 3 review 25: on the Mac, a press while Finishing is one more stop, never a cancel (a cancel drops the final words)', () => {
  const { h, posted, mkBtn, mkBox } = voiceHarness();
  const box = mkBox('d-say');
  h.set(CARD('april'), null);
  const btn = mkBtn();
  Object.assign(h.VOICE, { btn, box, before: '', after: '', where: h.voiceWhere(box), last: '', stopping: true });
  h.voiceToggle(btn);
  assert.equal(posted.at(-1).op, 'stop', 'a press while Finishing on the Mac sent ' + JSON.stringify(posted.at(-1)) + ', which throws away the final words');
  assert.equal(h.VOICE.btn, btn, 'the Mac session ended at once instead of waiting for its final words');
});

test('#5481 (Josh): on the Mac app a denied mic becomes ONE pill in its place, [X   Turn on in Settings], with no sentence; the label asks for that pane, X puts the mic back, "allowed" starts the same mic', async () => {
  const { h, posted, mkBtn, mkBox, doc, tick } = voiceHarness();
  const pills = [];
  const listeners = [];
  doc.addEventListener = (e, f) => { if (e === 'visibilitychange') listeners.push(f); };
  doc.removeEventListener = (e, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); };
  const cls = () => { const set = new Set(); return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle() {} }; };
  const el = () => ({ className: '', textContent: '', type: '', title: '', attrs: {}, kids: [], handlers: {},
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(e, f) { this.handlers[e] = f; }, append(...k) { k.forEach((c) => { c.parentNode = this; }); this.kids.push(...k); },
    replaceChild(now, was) { const i = this.kids.indexOf(was); if (i >= 0) { this.kids[i] = now; now.parentNode = this; } },
    focus() { doc.activeElement = this; }, remove() { const i = pills.indexOf(this); if (i >= 0) pills.splice(i, 1); } });
  doc.createElement = el;
  const btn = Object.assign(mkBtn(), { classList: cls(), parentNode: {}, focus() { doc.activeElement = this; }, insertAdjacentElement(where, e) { assert.equal(where, 'afterend', 'the pill is not where the mic is'); pills.push(e); } });
  doc.querySelectorAll = (sel) => (sel === '.voice-pill' ? pills.slice() : sel === '.micbtn.has-pill' ? (btn.classList.contains('has-pill') ? [btn] : []) : []);
  doc.body = { contains: () => true };
  doc.boxes['d-say-msg'] = { id: 'd-say-msg', textContent: '', classList: cls() };
  doc.boxes['d-say'] = mkBox('d-say');
  doc.boxes['d-say'].focus = function () { this.focused += 1; doc.activeElement = this; };   // as the page's box does: a start puts the caret here
  btn.attrs['data-voice-for'] = 'd-say'; btn.attrs['data-voice-msg'] = 'd-say-msg';
  const go = () => pills[0].kids.find((k) => k.className === 'vp-go');
  const x = () => pills[0].kids.find((k) => k.className === 'vp-x');
  h.set(CARD('april'), null);
  btn.focus();
  h.voiceToggle(btn);
  const first = posted.at(-1);
  assert.equal(first.op, 'start', 'fixture: the mic did not start');
  h.voiceOnEvent({ kind: 'error', reason: 'speech-denied', canOpenSettings: true, id: first.id });
  h.voiceOnEvent({ kind: 'stopped', id: first.id });
  assert.equal(pills.length, 1, 'not exactly one pill');
  assert.ok(btn.classList.contains('has-pill'), 'the mic still shows beside the pill instead of being replaced by it');
  assert.deepEqual(pills[0].kids.map((k) => k.className), ['vh', 'vp-x', 'vp-go'], 'the pill is not [X   Turn on in Settings] with its hidden alert');
  assert.equal(go().attrs['aria-label'], 'Turn on in Settings');
  assert.match(go().innerHTML, /^<span class="vp-pre">Turn on in&nbsp;<\/span>Settings$/, 'the narrow label is not [X  Settings]');
  assert.equal(doc.activeElement, doc.boxes['d-say'], 'the pill moved the caret out of the box the start put it in');
  const msg = doc.boxes['d-say-msg'];
  const alert = pills[0].kids[0];
  assert.ok(alert.attrs.role === 'alert' && alert.textContent === '', 'the alert was born with its text, which is not announced');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(alert.textContent, '(speech refused)', 'the refusal is not said to a screen reader');
  assert.equal(msg.textContent, '', 'a sentence was said below the input (and that line is shared with other messages)');
  go().handlers.click();
  const ask = posted.at(-1);
  assert.deepEqual([ask.op, ask.pane], ['settings', 'speech'], 'the label did not ask for the Speech Recognition pane');
  // both were off. Back with speech on and the mic still refused, the same pill opens the Microphone pane.
  h.voiceOnEvent({ kind: 'settings-next', pane: 'mic', id: 'not-this-visit' });
  h.voiceOnEvent({ kind: 'settings-next', pane: 'https://example.com', id: ask.id });
  go().handlers.click();
  assert.equal(posted.at(-1).pane, 'speech', 'a next pane from another visit, or one that is not a pane, was taken');
  h.voiceOnEvent({ kind: 'settings-next', pane: 'mic', id: posted.at(-1).id });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(pills[0].kids[0].textContent, '(mic refused)', 'the pill now opens the Microphone pane and a screen reader is not told why');
  go().handlers.click();
  const ask2 = posted.at(-1);
  assert.deepEqual([ask2.op, ask2.pane], ['settings', 'mic'], 'after speech was turned on the pill still opens the Speech pane');
  h.voiceOnEvent({ kind: 'allowed', id: 'not-this-visit' });
  h.voiceOnEvent({ kind: 'allowed' });
  assert.equal(pills.length, 1, 'an "allowed" for another visit, or with no visit id, took the pill away');
  assert.equal(ask2.id, ask.id, 'a second press minted a new visit id the app never saw (it ignores a press within a second)');
  doc.hidden = true;   // the page can still read hidden at the instant the app comes back from Settings
  const beforeAllowed = posted.length;
  go().focus();
  h.voiceOnEvent({ kind: 'allowed', id: ask2.id });
  assert.equal(doc.activeElement, btn, 'the pill had focus and the restart left it on the page');
  assert.equal(posted.length, beforeAllowed, 'the mic started while the page still read hidden (the watcher would cancel it on its first look)');
  doc.hidden = false;
  listeners.slice().forEach((f) => f());
  assert.equal(listeners.length, 0, 'the wait for the page to show was left behind');
  assert.equal(pills.length, 0, 'the pill stayed after both were allowed');
  assert.ok(!btn.classList.contains('has-pill'), 'the mic did not come back');
  assert.equal(posted.at(-1).op, 'start', 'the mic did not start again by itself');
  // ...and it stays on: the watcher's next look and the first word must not cancel it.
  h.voiceOnEvent({ kind: 'listening', id: posted.at(-1).id });
  tick();
  h.voiceOnEvent({ kind: 'partial', text: 'hello', id: posted.at(-1).id });
  tick();
  assert.equal(h.VOICE.btn, btn, 'the restarted mic was cancelled by its own watcher: ' + JSON.stringify(posted.slice(-3)));
  assert.ok(!posted.slice(-3).some((m) => m.op === 'cancel'), 'the restarted mic was cancelled: ' + JSON.stringify(posted.slice(-3)));
  // X: dismissed, the plain mic is back and nothing is asked of the app.
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', canOpenSettings: true, id: posted.at(-1).id });
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  const n = posted.length;
  go().focus();   // a keyboard user on the pill
  x().handlers.click();
  assert.equal(pills.length, 0, 'X did not dismiss the pill');
  assert.ok(!btn.classList.contains('has-pill'), 'X did not put the mic back');
  assert.equal(doc.activeElement, btn, 'X pressed from the keyboard left the focus nowhere');
  assert.equal(posted.length, n, 'X asked the app for something');
  // A mouse click on X (it focuses nothing in the app) leaves the caret in the box.
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', canOpenSettings: true, id: posted.at(-1).id });
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  x().handlers.click();
  assert.equal(doc.activeElement, doc.boxes['d-say'], 'a mouse click on X took the caret out of the box');
  // the Microphone pane for a mic refusal
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', canOpenSettings: true, id: posted.at(-1).id });
  go().handlers.click();
  assert.equal(posted.at(-1).pane, 'mic');
  // "allowed" after the person moved to another agent clears the pill but does not start the mic there.
  const visit = posted.at(-1).id;
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });   // the app always ends a refusal with stopped
  assert.equal(h.VOICE.btn, null, 'fixture: the mic is still on, so nothing below could start it either way');
  h.set(CARD('casey'), null);
  const before = posted.length;
  go().focus();
  h.voiceOnEvent({ kind: 'allowed', id: visit });
  assert.equal(doc.activeElement, btn, 'the pill had focus and went with no restart, leaving focus on the page');
  assert.equal(pills.length, 0, 'the pill stayed after allowed in another view');
  assert.equal(posted.length, before, 'the mic started in a view the person had left: ' + JSON.stringify(posted.slice(before)));
  h.set(CARD('april'), null);
  // The pill belongs to the chat it was offered in: switching agent (the DM's mic is shared) puts the plain mic back.
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', canOpenSettings: true, id: posted.at(-1).id });
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  assert.equal(pills.length, 1, 'fixture: no pill');
  tick();
  assert.equal(pills.length, 1, 'the pill went while nothing changed');
  h.set(CARD('casey'), null);
  tick();
  assert.equal(pills.length, 0, 'the pill stayed in a chat that was never refused');
  assert.ok(!btn.classList.contains('has-pill'), 'the mic stayed hidden in another chat');
  h.set(CARD('april'), null);
  // back with the mic restricted, the pill gives way to the restricted sentence.
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'speech-denied', canOpenSettings: true, id: posted.at(-1).id });
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  go().handlers.click();
  h.voiceOnEvent({ kind: 'refused', reason: 'mic-denied', id: posted.at(-1).id });
  assert.equal(pills.length, 1, 'a refused that is not a restriction replaced the pill');
  h.voiceOnEvent({ kind: 'refused', reason: 'mic-restricted', id: posted.at(-1).id });
  assert.equal(pills.length, 0, 'a restricted mic left the Settings pill up');
  assert.equal(msg.textContent, '(mic restricted)', 'a restricted mic was not said');
  msg.textContent = '';
  // A new start retires the pill; a late "allowed" for its visit then matches nothing and starts nothing.
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', canOpenSettings: true, id: posted.at(-1).id });
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  go().handlers.click();
  const retired = posted.at(-1).id;
  h.voiceToggle(btn);
  assert.equal(pills.length, 0, 'a new start left the pill up');
  const late = posted.length;
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  h.voiceOnEvent({ kind: 'allowed', id: retired });
  assert.equal(posted.length, late, 'a late allowed for a retired visit started the mic');
  // A restart waiting for the page to show expires after a minute, and a new start drops it.
  const pend = () => {
    h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
    h.voiceToggle(btn);
    h.voiceOnEvent({ kind: 'error', reason: 'speech-denied', canOpenSettings: true, id: posted.at(-1).id });
    h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
    go().handlers.click();
    const v = posted.at(-1).id;
    doc.hidden = true;
    h.voiceOnEvent({ kind: 'allowed', id: v });
    assert.equal(listeners.length, 1, 'fixture: no restart is waiting for the page to show');
  };
  pend();
  const realNow = Date.now;
  const waitFrom = posted.length;
  try { Date.now = () => realNow() + 61000; doc.hidden = false; listeners.slice().forEach((f) => f()); } finally { Date.now = realNow; }
  assert.equal(posted.length, waitFrom, 'the page showed a minute later and the mic started with no press');
  assert.equal(listeners.length, 0, 'the expired wait was left behind');
  pend();
  doc.hidden = false;
  h.voiceToggle(btn);
  assert.equal(listeners.length, 0, 'a new start left an old restart waiting for the page to show');
  // An older app still running after an update cannot open Settings (no `canOpenSettings` on its refusal): the sentence, no pill.
  h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
  h.voiceToggle(btn);
  h.voiceOnEvent({ kind: 'error', reason: 'mic-denied', id: posted.at(-1).id });
  assert.equal(pills.length, 0, 'a pill was offered by an app that cannot open Settings');
  assert.equal(msg.textContent, '(mic refused)', 'an older app\'s refusal lost its directions');
  msg.textContent = '';
  // CONTROL: not a denial, or restricted (Settings cannot undo it), offers no pill and says a sentence instead.
  for (const reason of ['speech-unanswered', 'mic-unanswered', 'speech-restricted', 'mic-restricted']) {
    h.voiceOnEvent({ kind: 'stopped', id: h.VOICE.id });
    h.voiceToggle(btn);
    assert.equal(pills.length, 0, 'a new start left the pill up');
    h.voiceOnEvent({ kind: 'error', reason, canOpenSettings: true, id: posted.at(-1).id });   // an app that can open Settings
    assert.equal(pills.length, 0, reason + ' offered a Settings pill');
    assert.ok(!btn.classList.contains('has-pill'), reason + ' hid the mic');
  }
});
