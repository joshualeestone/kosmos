'use strict';
/**
 * kosmos#9827 (Josh 12-05 12:53: "I don't know that it ever prompted me to allow notifications from Kosmos on my computer
 * or where that would happen at"; 12:54: "Do we have anything in settings on the app that would allow me to find that
 * easily, or adjust it, or link out to it?"). Splinter's call: the box says which state this Mac is in, with the one
 * button that helps, and the state reaches the board's log so the next report can be read without the person's Mac.
 *
 *   - the box's words and buttons for each state, with controls (switched off, denied keeps its own line);
 *   - an app from before notices (the Dock badge bridge, no notice bridge) shows the box saying a restart brings them;
 *   - an app from before the state was sent still paints (refused -> denied, else nothing said);
 *   - the poll carries the state as one short word; the board logs each change, and ignores junk and agents;
 *   - the app acts only on the exact three button messages.
 *
 *   node --test native-app.noticebox-9827.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const SWIFT = fs.readFileSync(nodePath.join(__dirname, 'native-app', 'main.swift'), 'utf8');
/* The state words are a const, not a function, so page.lift cannot take them: sliced from their declaration to its `};`. */
const WORDS = (() => {
  const at = SCRIPT.indexOf('const MAC_NOTICE_STATE_WORDS = {');
  assert.ok(at > 0, 'MAC_NOTICE_STATE_WORDS vanished from the page');
  return SCRIPT.slice(at, SCRIPT.indexOf('\n};', at) + 3);
})();

function fakeDoc() {
  const els = {};
  for (const id of ['mn-box', 'mn-row', 'mn-state', 'mn-actions', 'mn-ask', 'mn-open', 'mn-test', 'mn-refused']) els[id] = { hidden: true, textContent: '' };
  return { els, document: { getElementById: (id) => els[id] || null } };
}
function paint(state, on) {
  const { els, document } = fakeDoc();
  els['mn-row'].hidden = false;
  const fn = new Function('document', WORDS + '\n' + page.lift(SCRIPT, 'macNoticeStatePaint') + '\nreturn macNoticeStatePaint;');
  fn(document)(state, on);
  return els;
}
const shown = (els) => ['mn-ask', 'mn-open', 'mn-test'].filter((id) => !els[id].hidden);

test('never asked: the box says so and offers Ask macOS now, only that', () => {
  const els = paint('ask', true);
  assert.match(els['mn-state'].textContent, /macOS has not asked yet/);
  assert.equal(els['mn-state'].hidden, false);
  assert.deepEqual(shown(els), ['mn-ask']);
  assert.equal(els['mn-actions'].hidden, false);
});

test('not allowed: Open System Settings; the existing refusal line carries the words', () => {
  const els = paint('denied', true);
  assert.equal(els['mn-state'].hidden, true, 'mn-refused already says it; no second line');
  assert.deepEqual(shown(els), ['mn-open']);
});

test('allowed but alerts off or None: says nothing appears on screen, and opens System Settings', () => {
  const els = paint('quiet', true);
  assert.match(els['mn-state'].textContent, /nothing appears on screen/);
  assert.deepEqual(shown(els), ['mn-open']);
});

test('allowed: says they show, and offers a test notification', () => {
  const els = paint('allowed', true);
  assert.match(els['mn-state'].textContent, /shows notifications from Kosmos/);
  assert.deepEqual(shown(els), ['mn-test']);
});

test('CONTROL: switched off in Kosmos, no state words and no buttons, whatever macOS says', () => {
  for (const st of ['ask', 'denied', 'quiet', 'allowed']) {
    const els = paint(st, false);
    assert.equal(els['mn-state'].hidden, true, st);
    assert.deepEqual(shown(els), [], st);
    assert.equal(els['mn-actions'].hidden, true, st);
  }
});

test('CONTROL: an app that does not say its state paints no words and no buttons', () => {
  const els = paint('unknown', true);
  assert.equal(els['mn-state'].hidden, true);
  assert.deepEqual(shown(els), []);
});

test('an app too old for notices: the switch row hides, and the box says to quit and reopen', () => {
  const els = paint('old', null);
  assert.equal(els['mn-row'].hidden, true);
  assert.match(els['mn-state'].textContent, /Quit Kosmos and open it again/);
  assert.deepEqual(shown(els), []);
});

test('macNoticePaint: the Mac app with no notice bridge shows the box as old; a browser shows nothing', () => {
  const run = (window) => {
    const { els, document } = fakeDoc();
    const state = { state: null, askedAt: 0 };
    const src = WORDS + '\n' + ['macNoticeHandler', 'macNoticeAppPresent', 'macNoticeStatePaint', 'macNoticePaint'].map((n) => page.lift(SCRIPT, n)).join('\n');
    new Function('window', 'document', 'MAC_NOTICE_STATE', src + '\nmacNoticePaint();')(window, document, state);
    return { els, state };
  };
  const old = run({ webkit: { messageHandlers: { kosmosBadge: { postMessage() {} } } } });
  assert.equal(old.els['mn-box'].hidden, false, 'an older Mac app: the box shows');
  assert.equal(old.state.state, 'old');
  assert.match(old.els['mn-state'].textContent, /older version/);
  const browser = run({});
  assert.equal(browser.els['mn-box'].hidden, true, 'CONTROL: a browser: no box');
  assert.equal(browser.state.state, null);
  const asked = [];
  const cur = run({ webkit: { messageHandlers: { kosmosBadge: {}, kosmosNotify: { postMessage: (m) => asked.push(m) } } } });
  assert.equal(cur.els['mn-box'].hidden, false);
  assert.notEqual(cur.state.state, 'old', 'CONTROL: a current app is never called old');
  assert.deepEqual(asked, [{ ask: 'setting' }]);
});

test('the setting listener: a current app\'s state is used; an older app\'s refused reads as denied in the log, with no buttons', () => {
  const at = SCRIPT.indexOf("  window.addEventListener('kosmos-notice-setting'");
  const end = SCRIPT.indexOf("for (const [id, said] of [['mn-ask'");
  assert.ok(at > 0 && end > at);
  const handlers = [];
  const painted = [];
  const st = { state: null };
  new Function('window', 'document', 'paintSwitch', 'MAC_NOTICE_STATE', 'macNoticeStatePaint', '{\n' + SCRIPT.slice(at, end))(
    { addEventListener: (n, f) => handlers.push([n, f]) }, { getElementById: () => null }, () => {}, st, (s, on) => painted.push([s, on]));
  const fire = (detail) => handlers.find(([n]) => n === 'kosmos-notice-setting')[1]({ detail });
  fire({ on: true, refused: false, state: 'ask' });
  fire({ on: true, refused: true });
  assert.equal(st.state, 'denied', 'an older app\'s refusal: the board hears denied');
  fire({ on: true, refused: false });
  assert.deepEqual(painted, [['ask', true], ['unknown', true], ['unknown', true]],
    'an older app (no state) gets no buttons: it has no handler for them');
  fire({ on: false, refused: false, state: 'allowed' });
  assert.equal(st.state, 'off', 'switched off in Kosmos: the board hears off');
});

test('the three buttons send exactly their own message', () => {
  assert.match(SCRIPT, /\[\['mn-ask', \{ ask: 'permission' \}\], \['mn-open', \{ open: 'settings' \}\], \['mn-test', \{ test: true \}\]\]/);
  assert.match(PAGE, /<button class="btn" id="mn-ask" type="button" hidden>Ask macOS now<\/button>/);
  assert.match(PAGE, /<button class="btn" id="mn-open" type="button" hidden>Open System Settings<\/button>/);
  assert.match(PAGE, /<button class="btn" id="mn-test" type="button" hidden>Send me a test notification<\/button>/);
  assert.match(PAGE, /<p class="dhint" id="mn-state" role="status"/);
});

test('the app acts only on those exact words, and opens only its fixed Notifications URL', () => {
  assert.match(SWIFT, /if \(d\["ask"\] as\? String\) == "permission" \{ askNoticePermission\(\); return \}/);
  assert.match(SWIFT, /if \(d\["open"\] as\? String\) == "settings" \{\s*if let url = Self\.notificationSettingsURL\(bundleId: Bundle\.main\.bundleIdentifier\)/);
  assert.match(SWIFT, /CFGetTypeID\(\$0\) == CFBooleanGetTypeID\(\) && \$0\.boolValue \}\) == true \{ postTestNotice\(\); return \}/);
  const st = SWIFT.slice(SWIFT.indexOf('if CommandLine.arguments.contains("--kosmos-app-notice-selftest")'));
  for (const row of ['state(.notDetermined, false, false, "ask"', 'state(.authorized, false, true, "quiet", "CONTROL', 'url("a&b=c"'])
    assert.ok(st.includes(row), 'missing self-test row: ' + row);
});

test('the poll carries the state as one short word, beside macuse', () => {
  const q = (presence, state, now) => new Function('MAC_PRESENCE', 'MAC_NOTICE_STATE', 'Date', page.lift(SCRIPT, 'macNoticeUseQuery') + '\nreturn macNoticeUseQuery;')(presence, state, { now: () => now })();
  assert.equal(q({ use: true, at: 1000 }, { state: 'ask' }, 2000), '?macuse=1&macnotice=ask');
  assert.equal(q({ use: false, at: 0 }, { state: 'old' }, 2000), '?macnotice=old');
  assert.equal(q({ use: false, at: 0 }, { state: null }, 2000), '', 'CONTROL: nothing known, nothing sent');
  assert.equal(q({ use: false, at: 0 }, { state: 'x&y=1' }, 2000), '', 'only a short lowercase word');
});

test('the presence ask also asks the state once a minute, and marks an old app', () => {
  const asked = [];
  const st = { state: null, askedAt: 0 };
  let now = 100000;
  const run = (window) => new Function('window', 'MAC_NOTICE_STATE', 'Date', page.lift(SCRIPT, 'macNoticeAppPresent') + '\n' + page.lift(SCRIPT, 'macNoticeAskPresence') + '\nreturn macNoticeAskPresence;')(window, st, { now: () => now })();
  const win = { webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => asked.push(m) } } } };
  run(win); now += 5000; run(win); now += 60000; run(win);
  assert.deepEqual(asked, [{ presence: true }, { ask: 'setting' }, { presence: true }, { presence: true }, { ask: 'setting' }]);
  run({ webkit: { messageHandlers: { kosmosBadge: {} } } });
  assert.equal(st.state, 'old');
});
