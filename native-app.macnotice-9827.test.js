'use strict';
/**
 * kosmos#9827 (Josh 12-03 15:18): the ding on his Mac was the PHONE's push mirrored by macOS, so a click opened
 * iPhone Mirroring. The Mac app now posts its own notification for an agent's new direct message, and a click opens
 * Kosmos on that conversation.
 *
 *   node --test native-app.macnotice-9827.test.js
 *
 * What this covers, by what it reads:
 *   - the page's rise rule (macNoticeRises), run on real fleet cards: first sight only records, a rise is a notice,
 *     an unknown count keeps the last known one, the Guide is left out;
 *   - what the page tells the app (macNoticeTell): the phone's kind, the session, the name, and whether that
 *     conversation is the one open, and never a message's words;
 *   - WHERE in the poll it runs: before paintTalk, which zeroes the open conversation's count on the same object
 *     (control: a copy with the call after paintTalk fails);
 *   - the click target (kosmosOpenFromNotice) opens only an agent the board knows;
 *   - the app side, read from main.swift: the handler's name and who it trusts, the permission asked with .badge
 *     (without it the Dock badge would go dark), the delegate, and the bundle build running its selftest.
 * NOT covered here, and said so on the card: posting and the click themselves need a window server and an installed
 * bundle. The pure parts of the app (the words, when to post) are rows of --kosmos-app-notice-selftest, which the
 * bundle build runs.
 */
require('./test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const fleet = require('./test-support/fleet');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const SWIFT = fs.readFileSync(nodePath.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(nodePath.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');

/* Real cards from the fleet (fixture discipline). dmUnread and isGuide are server-payload fields the roster fixture
   does not emit, so they are SET on real cards here. */
const board = fleet.install([fleet.agent('mara', { state: 'working' }), fleet.agent('bo', { state: 'idle' }),
  fleet.agent('gil', { state: 'idle' }), fleet.agent('nova', { state: 'idle' })]);
const [mara, bo, gil, nova] = board.agents;
const cards = (m, b, extra = []) => [{ ...mara, dmUnread: m }, { ...bo, dmUnread: b }, ...extra];

const rises = new Function(page.lift(SCRIPT, 'macNoticeRises') + '\nreturn macNoticeRises;')();

test('#9827: the first reading after a load only records; it never rings for what was already unread', () => {
  const r = rises(null, cards(3, 1));
  assert.deepEqual(r.rises, []);
  assert.equal(r.next.get(mara.sessionName), 3);
  assert.equal(r.next.get(bo.sessionName), 1);
});

test('#9827: a rise in one agent\'s count is one notice for that agent, by its name', () => {
  const first = rises(null, cards(0, 1));
  const r = rises(first.next, cards(1, 1));
  assert.deepEqual(r.rises, [{ session: mara.sessionName, agent: mara.name }]);
  // CONTROL: the same count again, or a fall (the person read it), is no notice.
  assert.deepEqual(rises(r.next, cards(1, 1)).rises, []);
  assert.deepEqual(rises(r.next, cards(0, 0)).rises, []);
});

test('#9827: an unknown count keeps the last known one, so the next message is still a rise', () => {
  const a = rises(null, cards(1, 0));
  const b = rises(a.next, cards(null, 0));
  assert.deepEqual(b.rises, [], 'an unknown count is not a notice');
  assert.equal(b.next.get(mara.sessionName), 1, 'the last known count is kept');
  assert.deepEqual(rises(b.next, cards(2, 0)).rises.map((x) => x.session), [mara.sessionName]);
  // and an unknown is never taken as zero (which would make 1 read as a rise from nothing)
  assert.deepEqual(rises(b.next, cards(1, 0)).rises, []);
});

test('#9827: the Guide is left out, as in the Messages tally; an agent seen for the first time only records', () => {
  const a = rises(null, cards(0, 0, [{ ...gil, dmUnread: 0, isGuide: true }]));
  assert.deepEqual(rises(a.next, cards(0, 0, [{ ...gil, dmUnread: 2, isGuide: true }])).rises, [], 'the Guide is left out');
  // The Guide was never recorded, so gil without isGuide is a first sight here, and only records.
  assert.deepEqual(rises(a.next, cards(0, 0, [{ ...gil, dmUnread: 2 }])).rises, [], 'first sight of a non-Guide only records');
  // CONTROL: the same card without isGuide, recorded first, does ring, so the Guide line above is about isGuide.
  const b = rises(a.next, cards(0, 0, [{ ...gil, dmUnread: 0 }]));
  assert.deepEqual(rises(b.next, cards(0, 0, [{ ...gil, dmUnread: 2 }])).rises.map((x) => x.session), [gil.sessionName]);
  // an agent seen for the first time (nova) only records, whatever its count
  assert.deepEqual(rises(a.next, cards(0, 0, [{ ...nova, dmUnread: 4 }])).rises, []);
});

/* macNoticeTell with a stand-in for the app's handler: what the page actually sends. */
/* A stand-in document whose Talk section is laid out (rects) or not, and a tab. */
const docWith = (laidOut, panelHidden = false) => ({ getElementById: (id) => (id === 'd-sec-talk' ? { hidden: false, getClientRects: () => (laidOut ? [{}] : []) }
  : id === 'panel-detail' ? { hidden: panelHidden } : null) });
/* The tab openDetail itself writes, read from the page, so the fixture cannot agree with a wrong guess in the code. */
const OPEN_TAB = (() => {
  const body = page.liftAll(SCRIPT, ['openDetail']);
  const m = body.match(/URL_TAB = '([a-z]+)';/);
  assert.ok(m, 'openDetail no longer sets URL_TAB to a literal');
  return m[1];
})();
const TELL_FNS = ['macNoticeRises', 'macNoticeTell', 'macNoticeOnScreen', 'macNoticeRings', 'macNoticeNew', 'macNoticeTargetOnScreen'];
const TELL_ARGS = ['window', 'CURRENT', 'MAC_NOTICE', 'URL_TAB', 'document', 'soundMasterOn', 'soundIsQuietedByDnd', 'PJ_CURRENT', 'PJ_VIEW'];
function tellWith(current, seen, agents, { tab = OPEN_TAB, laidOut = true, panelHidden = false, sound = true, dnd = false } = {}) {
  const sent = [];
  const window = { webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => sent.push(m) } } } };
  const fn = new Function(...TELL_ARGS, page.liftAll(SCRIPT, TELL_FNS) + '\nreturn macNoticeTell;');
  const state = { seen };
  fn(window, current, state, tab, docWith(laidOut, panelHidden), () => sound, () => dnd)(agents);
  return { sent, state };
}

test('#9827: the page tells the app the phone\'s kind, who, and whether that conversation is open; never words', () => {
  const seen = rises(null, cards(0, 0)).next;
  const { sent } = tellWith(bo, seen, cards(1, 2));
  assert.deepEqual(sent, [
    { kind: 'replied', session: mara.sessionName, agent: mara.name, open: false, ring: false },
    { kind: 'replied', session: bo.sessionName, agent: bo.name, open: true, ring: true },
  ]);
  for (const m of sent) assert.deepEqual(Object.keys(m).sort(), ['agent', 'kind', 'open', 'ring', 'session'], 'no other field, so no words');
});

test('#9827: outside the Mac app the page sends nothing and keeps no record', () => {
  const state = { seen: null };
  new Function(...TELL_ARGS, page.liftAll(SCRIPT, TELL_FNS) + '\nreturn macNoticeTell;')({}, null, state, OPEN_TAB, docWith(true), () => true, () => false)(cards(1, 1));
  assert.equal(state.seen, null);
});

test('#9827: open means the conversation is ON SCREEN, not merely the last agent opened', () => {
  const seen = () => rises(null, cards(0, 0)).next;
  const openOf = (opts) => tellWith(bo, seen(), cards(0, 1), opts).sent.map((m) => m.open);
  assert.equal(OPEN_TAB, 'detail');
  assert.deepEqual(openOf({ tab: OPEN_TAB, laidOut: true }), [true], 'on the agent page openDetail shows, Talk laid out');
  assert.deepEqual(openOf({ tab: 'agents', laidOut: true }), [false], 'back on the agents list, CURRENT still set: not on screen');
  assert.deepEqual(openOf({ tab: 'projects', laidOut: true }), [false], 'on another tab, CURRENT still set: not on screen');
  assert.deepEqual(openOf({ tab: OPEN_TAB, laidOut: false }), [false], 'the Talk section not laid out: not on screen');
  assert.deepEqual(openOf({ tab: OPEN_TAB, panelHidden: true }), [false], 'the agent panel hidden: not on screen');
  assert.deepEqual(tellWith(mara, seen(), cards(0, 1)).sent.map((m) => m.open), [false], 'another agent open: not this one');
});

test('#9827: one message, one sound: the notice rings only for the open agent, whom the page\'s pop leaves out', () => {
  const seen = () => rises(null, cards(0, 0)).next;
  const ringOf = (current, opts) => tellWith(current, seen(), cards(1, 1), opts).sent.map((m) => [m.session, m.ring]);
  assert.deepEqual(ringOf(bo), [[mara.sessionName, false], [bo.sessionName, true]], 'the page pops for mara; bo, open, rings by the notice');
  assert.deepEqual(ringOf(bo, { tab: 'projects' }), [[mara.sessionName, false], [bo.sessionName, true]],
    'bo still open (CURRENT) on another tab: the page still leaves bo out, so the notice rings');
  assert.deepEqual(ringOf(null), [[mara.sessionName, false], [bo.sessionName, false]], 'nobody open: the page pops for both');
  assert.deepEqual(ringOf(bo, { sound: false }), [[mara.sessionName, false], [bo.sessionName, false]], 'Sounds off: silent');
  assert.deepEqual(ringOf(bo, { dnd: true }), [[mara.sessionName, false], [bo.sessionName, false]], 'Do Not Disturb: silent');
  // CONTROL: the page's own pop really does leave the open agent out, which is the premise of ring.
  const pop = page.lift(SCRIPT, 'ringNewAgentMessages');
  assert.match(pop, /if \(CURRENT && CURRENT\.sessionName === a\.sessionName\) continue;/);
  const post = SWIFT.slice(SWIFT.indexOf('private func postMacNotice('), SWIFT.indexOf('private func tellPageNoticeSetting('));
  assert.match(post, /if notice\.ring \{ content\.sound = \.default \}/);
  assert.equal((post.match(/content\.sound\s*=/g) || []).length, 1, 'the sound is set in one place, on ring');
});

test('#9827, #10069: a Don\'t Allow hides the Dock badge, as macOS does; permission is asked once', () => {
  const allowed = SWIFT.slice(SWIFT.indexOf('static func badgesAllowed('), SWIFT.indexOf('static func badgesAllowed(') + 1400);
  // kosmos#10069: read once on the fleet Mac, the Dock had no number under a refusal, so the app no longer claims one.
  // Both settings are asked: 0.8.62 asked only badgeSetting, and went on logging "shows N" there under a refusal.
  assert.match(allowed, /let allowed = badgeAllowed\(status: settings\.authorizationStatus, badge: settings\.badgeSetting\)\n/);
  assert.match(SWIFT, /static func badgeAllowed\([^\n]*\{\n        return status != \.denied && badge != \.disabled\n/, 'a refusal alone, or badges off alone, must hide it');
  const said = SWIFT.slice(SWIFT.indexOf('func pageSaidNotice('), SWIFT.indexOf('private func postMacNotice('));
  // Josh 12-05: the one ask is shared with Settings' "Ask macOS now" (askNoticePermissionOnce); still asked once at a time.
  assert.match(said, /self\.askNoticePermissionOnce\(from: "a message"\) \{ granted in\s*self\.tellPageNoticeSetting\(\)/, 'the box repaints after the answer');
  const once = SWIFT.slice(SWIFT.indexOf('func askNoticePermissionOnce('), SWIFT.indexOf('func askNoticePermissionOnce(') + 900);
  assert.match(once, /guard !noticeAskOpen else \{ return \}\s*noticeAskOpen = true/);
  assert.match(once, /self\.noticeAskOpen = false/);
});

/* The poll's own order: the notice reads the counts before paintTalk zeroes the open conversation's. */
function orderOk(script) {
  const tick = page.lift(script, 'tick');
  const call = tick.indexOf('macNoticeTell(data.agents, data.macNotices, data.macReplied)');
  const paint = tick.indexOf('paintTalk(CURRENT.sessionName');
  const store = tick.indexOf('LAST = data.agents;');
  return call > -1 && paint > -1 && store > -1 && store < call && call < paint;
}

test('#9827: the poll tells the app BEFORE paintTalk zeroes the open conversation\'s count', () => {
  assert.ok(orderOk(SCRIPT), 'macNoticeTell must run after LAST = data.agents and before paintTalk');
  // CONTROL: the call moved after paintTalk (where it first was) must fail this check.
  const line = SCRIPT.match(/^ *if \(!\(tick\.answeredSeq > pollSeq\)\) \{ try \{ macNoticeTell\(data\.agents, data\.macNotices, data\.macReplied\);[^\n]*\n/m);
  assert.ok(line, 'the call line is where this test looks for it');
  const moved = SCRIPT.replace(line[0], '').replace(/(\n *paintTalk\(CURRENT\.sessionName[^\n]*\n)/, '$1' + line[0]);
  assert.notEqual(moved, SCRIPT, 'the control copy changed nothing');
  assert.equal(orderOk(moved), false, 'a call after paintTalk still passed, so this test cannot see that defect');
});

test('#9827: a click opens only an agent the board knows', () => {
  const opened = [];
  const fn = new Function('LAST', 'openDetail', 'MAC_NOTICE', page.lift(SCRIPT, 'kosmosOpenFromNotice') + '\nreturn kosmosOpenFromNotice;');
  const open = fn(cards(0, 0), (s) => opened.push(s), { pendingOpen: null });
  assert.equal(open(mara.sessionName), true);
  assert.equal(open('nobody-here'), false);
  assert.equal(open(''), false);
  assert.equal(open(42), false);
  assert.deepEqual(opened, [mara.sessionName]);
});

test('#9827: Settings has the switch, only in the Mac app, hidden until the app answers', () => {
  const box = PAGE.match(/<section class="dbox" id="mn-box"[^>]*>/);
  assert.ok(box, 'the Notifications on this computer section is there');
  assert.match(box[0], /\bhidden\b/, 'it ships hidden; macNoticePaint shows it only in the Mac app');
  assert.match(box[0], /data-win-hide/);
  assert.match(PAGE, /<button class="toggle" id="mn-toggle" role="switch"[^>]*hidden>/, 'the switch ships hidden (no guessed On)');
  assert.match(PAGE, /Allow notifications from iPhone/, 'it says how to stop the phone\'s copy on this computer');
  assert.match(page.lift(SCRIPT, 'macNoticePaint'), /postMessage\(\{ ask: 'setting' \}\)/);
});

test('#9827: the app hears kosmosNotify from the board or a Kosmos+ page, and nothing else', () => {
  assert.match(SWIFT, /config\.userContentController\.add\(NoticeMessageProxy\(delegate\), name: "kosmosNotify"\)/);
  const cls = SWIFT.slice(SWIFT.indexOf('final class NoticeMessageProxy'), SWIFT.indexOf('struct MacNotice'));
  assert.match(cls, /guard message\.frameInfo\.isMainFrame/);
  assert.match(cls, /owner\.isBoardOrigin\(host: origin\.host, port: origin\.port, scheme: origin\.protocol\)\s*\|\| \(page\.map\(isKosmosPlusURL\) \?\? false\) else \{ return \}/);
});

test('#9827: permission is asked with .badge, at the first notice, and the click comes back to the app', () => {
  // Without .badge an app that has asked reads badgeSetting .disabled, and badgesAllowed would hide the Dock badge.
  assert.match(SWIFT, /requestAuthorization\(options: \[\.alert, \.sound, \.badge\]\)/);
  const launch = SWIFT.slice(SWIFT.indexOf('func applicationDidFinishLaunching'), SWIFT.indexOf('func applicationDidFinishLaunching') + 400);
  assert.match(launch, /UNUserNotificationCenter\.current\(\)\.delegate = self/);
  assert.match(SWIFT, /extension AppDelegate: UNUserNotificationCenterDelegate/);
  assert.match(SWIFT, /kosmosOpenFromNotice\(/, 'the click calls the page\'s own opener');
  // The click opens a conversation only on the page that asked for the notice.
  assert.match(SWIFT, /case \.open:\s*pendingNoticeOpen = nil\s*\}\s*webView\?\.evaluateJavaScript\("typeof kosmosOpenFromNotice === 'function' && kosmosOpenFromNotice\(\\\(arr\)\[0\]\)"/,
    'only an open runs script in the page, and the session goes in as JSON');
});

test('#9827: the bundle build runs the notice selftest and needs its verdict line', () => {
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-notice-selftest/);
  assert.match(BUILD, /\*"notice: all good \("\*\) ;;/);
  assert.match(SWIFT, /print\("\\nnotice: all good \(\\\(ran\) rows\)"\)/);
});

test('#9827: while notices are on, a hidden window keeps polling (WebKit would slow it), from macOS 14', () => {
  const make = SWIFT.slice(SWIFT.indexOf('static func makeWebView('), SWIFT.indexOf('let web = KosmosWKWebView(frame: frame, configuration: config)'));
  assert.match(make, /if #available\(macOS 14\.0, \*\), delegate\.macNoticesOn \{ config\.preferences\.inactiveSchedulingPolicy = \.none \}/,
    'without it the page that sees a message stops polling exactly when the window is behind other apps');
});

test('#9827: a click that relaunched Kosmos waits for the first poll to list the agent, for a minute', () => {
  const src = page.liftAll(SCRIPT, ['kosmosOpenFromNotice', 'macNoticeOpenPending']);
  let now = 1000;
  const opened = [];
  const LAST = [];
  const state = { seen: null, pendingOpen: null };
  const fns = new Function('LAST', 'MAC_NOTICE', 'openDetail', 'Date', src + '\nreturn { kosmosOpenFromNotice, macNoticeOpenPending };')(
    LAST, state, (s) => opened.push(s), { now: () => now });
  assert.equal(fns.kosmosOpenFromNotice(bo.sessionName), false, 'no agents listed yet');
  assert.deepEqual(opened, []);
  fns.macNoticeOpenPending();
  assert.deepEqual(opened, [], 'still not listed: still held');
  LAST.push(bo);
  fns.macNoticeOpenPending();
  assert.deepEqual(opened, [bo.sessionName], 'the poll that lists it opens it');
  assert.equal(state.pendingOpen, null);
  fns.macNoticeOpenPending();
  assert.deepEqual(opened, [bo.sessionName], 'opened once');
  // CONTROL: past a minute the held click is dropped, never opened late.
  LAST.length = 0;
  fns.kosmosOpenFromNotice(mara.sessionName);
  now += 60001;
  LAST.push(mara);
  fns.macNoticeOpenPending();
  assert.deepEqual(opened, [bo.sessionName]);
  assert.equal(state.pendingOpen, null);
});

test('#9827: the app holds a click made while the page loads and opens it when the page finishes', () => {
  // What a click does is the pure noticeClickAction (its rows are in --kosmos-app-notice-selftest); here, the wiring.
  const open = SWIFT.slice(SWIFT.indexOf('func openFromNotice('), SWIFT.indexOf('final class ModeMessageProxy'));
  assert.match(open, /switch Self\.noticeClickAction\(showing: pageOrigin\(of: webView\?\.url\), loading: webView\?\.isLoading \?\? true,\s*pageJustLoaded: pageJustLoaded, asked: origin\)/);
  assert.match(open, /case \.hold:[\s\S]*?pendingNoticeOpen = \(session, origin, at\)/);
  const at = SWIFT.indexOf('func webView(_ webView: WKWebView, didFinish navigation');
  const fin = SWIFT.slice(at, at + 1500);
  assert.match(fin, /if ProcessInfo\.processInfo\.systemUptime - p\.at < 60 \{\s*openFromNotice\(session: p\.session, origin: p\.origin, pageJustLoaded: true\)/);
  assert.doesNotMatch(fin.slice(0, fin.indexOf('openFromNotice(')), /pendingNoticeOpen = nil/,
    'didFinish must not drop the held click before asking: a first page that is not the one that asked keeps it');
  const t = SCRIPT.indexOf('try { macNoticeTell(data.agents, data.macNotices, data.macReplied); }');
  assert.match(SCRIPT.slice(t, t + 300), /if \(MAC_NOTICE\.pendingOpen\) setTimeout\(\(\) => \{ try \{ macNoticeOpenPending\(\); \} catch \{\} \}, 0\);/);
});

test('#9827: after a Don\'t Allow, Settings says macOS is not showing them, and where to allow them', () => {
  assert.match(PAGE, /<p class="dhint" id="mn-refused"[^>]*hidden>macOS is not showing notifications from Kosmos/);
  const tell = SWIFT.slice(SWIFT.indexOf('private func tellPageNoticeSetting('), SWIFT.indexOf('func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent'));
  assert.match(tell, /let refused = settings\.authorizationStatus == \.denied/);
  assert.match(tell, /refused: \\\(refused \? "true" : "false"\)/);
  // The page shows the line only for a real refusal with the switch on.
  const handlers = [];
  const els = { 'mn-refused': { hidden: true }, 'wb-refused': { hidden: true } };
  const fake = { addEventListener: (n, f) => handlers.push([n, f]) };
  const src = SCRIPT.slice(SCRIPT.indexOf("  window.addEventListener('kosmos-notice-setting'"), SCRIPT.indexOf("document.getElementById('mn-toggle') && document.getElementById('mn-toggle').addEventListener"));
  // The slice starts inside the page's `if (window.addEventListener) {` and ends after its closing brace.
  new Function('window', 'document', 'paintSwitch', '{\n' + src)(fake, { getElementById: (id) => els[id] || null }, () => {});
  const fire = (detail) => handlers.find(([n]) => n === 'kosmos-notice-setting')[1]({ detail });
  fire({ on: true, refused: true });
  assert.equal(els['mn-refused'].hidden, false, 'on, and macOS refuses: the line shows');
  fire({ on: true, refused: false });
  assert.equal(els['mn-refused'].hidden, true, 'CONTROL: macOS allows: no line');
  fire({ on: false, refused: true });
  assert.equal(els['mn-refused'].hidden, true, 'switched off here: nothing to explain');
  fire({ on: true, refused: 'yes' });
  assert.equal(els['mn-refused'].hidden, true, 'only a real true');
});

test('#10069: under App icon, a refusal says the Dock shows no count, only while the count is switched on', () => {
  assert.match(PAGE, /<p class="dhint" id="wb-refused"[^>]*hidden>macOS is not showing notifications from Kosmos, so the Dock shows no count\. To show it:/);
  const handlers = [];
  const tog = { attr: null, getAttribute: () => tog.attr };
  const els = { 'mn-refused': { hidden: true }, 'wb-refused': { hidden: true }, 'wb-toggle': tog };
  const fake = { addEventListener: (n, f) => handlers.push([n, f]) };
  const paint = SCRIPT.slice(SCRIPT.indexOf('let WB_MAC_REFUSED = false;'), SCRIPT.indexOf('async function saveWaitingBadge() {'));
  assert.match(paint, /function wbRefusedPaint\(\)/, 'the paint function is where the test reads it');
  const src = SCRIPT.slice(SCRIPT.indexOf("  window.addEventListener('kosmos-notice-setting'"), SCRIPT.indexOf("document.getElementById('mn-toggle') && document.getElementById('mn-toggle').addEventListener"));
  const api = new Function('window', 'document', 'paintSwitch', paint + '\n{\n' + src + '\nreturn wbRefusedPaint;')(fake, { getElementById: (id) => els[id] || null }, () => {});
  const fire = (detail) => handlers.find(([n]) => n === 'kosmos-notice-setting')[1]({ detail });
  tog.attr = 'true';
  fire({ on: false, refused: true });
  assert.equal(els['wb-refused'].hidden, false, 'count on, notifications switched off here, macOS refuses: the Dock line shows');
  assert.equal(els['mn-refused'].hidden, true, 'while the notifications line stays hidden');
  fire({ on: true, refused: false });
  assert.equal(els['wb-refused'].hidden, true, 'CONTROL: macOS allows: no line');
  fire({ on: true, refused: 'yes' });
  assert.equal(els['wb-refused'].hidden, true, 'only a real true');
  fire({ on: true, refused: true });
  assert.equal(els['wb-refused'].hidden, false, 'refused again: it shows');
  tog.attr = 'false'; api();
  assert.equal(els['wb-refused'].hidden, true, 'the person switched the count off: nothing to fix, no line');
  tog.attr = null; api();
  assert.equal(els['wb-refused'].hidden, true, 'the setting is unread or failed to read: no line');
  tog.attr = 'true'; api();
  assert.equal(els['wb-refused'].hidden, false, 'switched back on: it shows again');
  // Every place the count switch is painted repaints the line.
  const painted = (SCRIPT.match(/paintSwitch\('wb-toggle', [^)]*\);[^\n]*\n\s*if \(typeof wbRefusedPaint === 'function'\) wbRefusedPaint\(\);/g) || []).length;
  assert.equal(painted, (SCRIPT.match(/paintSwitch\('wb-toggle'/g) || []).length, 'each paint of wb-toggle is followed by wbRefusedPaint()');
});

test('#9827: the person\'s own click or key press drops a held click, so it never pulls them away later', () => {
  const at = SCRIPT.indexOf('const drop = () => { try { MAC_NOTICE.pendingOpen = null; }');
  assert.ok(at > 0, 'the drop is there');
  const block = SCRIPT.slice(SCRIPT.lastIndexOf('if (typeof document', at), SCRIPT.indexOf('function macNoticeOpenPending()', at));
  const listeners = {};
  const state = { pendingOpen: { session: bo.sessionName, at: 1 } };
  new Function('document', 'MAC_NOTICE', block)({ addEventListener: (n, f, capture) => { listeners[n] = [f, capture]; } }, state);
  assert.deepEqual(Object.keys(listeners).sort(), ['keydown', 'pointerdown']);
  assert.ok(listeners.pointerdown[1] === true, 'capture, so a handler that stops the event cannot keep it held');
  listeners.pointerdown[0]();
  assert.equal(state.pendingOpen, null);
  state.pendingOpen = { session: bo.sessionName, at: 1 };
  listeners.keydown[0]();
  assert.equal(state.pendingOpen, null);
  // CONTROL: no navigation clears it; only openDetail by the held click itself does (kosmosOpenFromNotice).
  assert.doesNotMatch(page.lift(SCRIPT, 'showTab'), /pendingOpen/);
});

test('#9827: when the page clears the open agent\'s count, the notice record follows, so the next message is still a rise', () => {
  // The sequence: a rise (0 -> 1) notices; the conversation is on screen, so the page clears it (server and record);
  // the next message reads 1 again, which must be a rise from 0, not "1 is not more than 1".
  const a = rises(rises(null, cards(0, 0)).next, cards(0, 1));
  assert.deepEqual(a.rises.map((r) => r.session), [bo.sessionName]);
  const cleared = new Map(a.next); cleared.set(bo.sessionName, 0);   // what the clear line does
  assert.deepEqual(rises(cleared, cards(0, 1)).rises.map((r) => r.session), [bo.sessionName], 'the next message is a rise');
  // CONTROL: without the clear, the same reading is no rise, which is the defect.
  assert.deepEqual(rises(a.next, cards(0, 1)).rises, []);
  // And the clear line is beside the page's own clear, inside the same branch.
  const at = SCRIPT.indexOf('    dmRec.dmUnread = 0;');
  assert.ok(at > 0);
  assert.match(SCRIPT.slice(at, at + 600), /MAC_NOTICE\.seen\.set\(sessionName, 0\)/);
});

test('#9827 review 12: an agent missing from one poll keeps its count, so its return with a new message is a rise', () => {
  const first = rises(null, cards(0, 0)).next;
  const gone = rises(first, [cards(0, 0)[0]]);   // bo missing this poll
  assert.equal(gone.next.get(bo.sessionName), 0, 'bo keeps its last count while missing');
  assert.deepEqual(rises(gone.next, cards(0, 1)).rises.map((r) => r.session), [bo.sessionName], 'its return with a message is a rise');
  // CONTROL: a record that forgot bo treats the return as a first sight, which is the defect.
  const forgot = new Map(gone.next); forgot.delete(bo.sessionName);
  assert.deepEqual(rises(forgot, cards(0, 1)).rises, []);
});

test('#9827 review 12: only the newest poll answer tells the app (an older one answering late is skipped)', () => {
  const at = SCRIPT.indexOf('macNoticeTell(data.agents, data.macNotices, data.macReplied)');
  assert.ok(at > 0);
  const line = SCRIPT.slice(SCRIPT.lastIndexOf('\n', at), SCRIPT.indexOf('\n', at));
  assert.match(line, /if \(!\(tick\.answeredSeq > pollSeq\)\)/, 'the call is gated on this being the newest answer');
  // And answeredSeq is set before it, from this poll, so the newest answer passes its own gate.
  const set = SCRIPT.lastIndexOf('if (!(tick.answeredSeq > pollSeq)) tick.answeredSeq = pollSeq;', at);
  assert.ok(set > 0 && at - set < 2000, 'answeredSeq is recorded just before the call');
});

/* kosmos#10618 slice 2: "When an agent answers me" switched off (the board's poll says macReplied: false), the page sends
   no message notice, and still marks the messages seen, so switching it back on does not ring for them. An older board
   (nothing said) is on. */
test('#10618 slice 2: with "When an agent answers me" off no message notice is sent, and the messages are still seen', () => {
  const run = (seen, agents, replied) => {
    const sent = [];
    const window = { webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => sent.push(m) } } } };
    const state = { seen };
    new Function(...TELL_ARGS, page.liftAll(SCRIPT, TELL_FNS) + '\nreturn macNoticeTell;')(window, bo, state, OPEN_TAB, docWith(true), () => true, () => false)(agents, [], replied);
    return { sent, state };
  };
  const start = rises(null, cards(0, 0)).next;
  const off = run(start, cards(1, 2), false);
  assert.deepEqual(off.sent, [], 'a message notice went with the switch off');
  const back = run(off.state.seen, cards(1, 2), true);
  assert.deepEqual(back.sent, [], 'switched back on, it rang for messages that came while it was off');
  assert.equal(run(start, cards(1, 2), true).sent.length, 2, 'CONTROL: on, the same messages are told');
  assert.equal(run(start, cards(1, 2), undefined).sent.length, 2, 'CONTROL: an older board that says nothing is on');
});
