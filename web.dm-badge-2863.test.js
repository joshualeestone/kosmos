'use strict';
/**
 * #2863 (Josh): a red numbered bubble on an agent shows unread direct messages
 * from that agent, so you can see who is notifying you. This is the grid-card
 * half; the engine half (a.dmUnread on the fleet payload + POST /seen) shipped in
 * Angel's #2881. The list-view badge, the org node and the top tallies are the
 * follow-up.
 *
 *   node --test web.dm-badge-2863.test.js
 */
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

/* Sandboxed before the fleet loads, as web.org-view.test.js does: install()
   writes worker folders and reads a data root, neither of which belongs to a
   test about a badge. */
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-dm-'));
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-dm-w-'));
const fleet = require('./test-support/fleet');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);

/* Real cards from the fleet, per fixture discipline. `dmUnread` is a
   server-payload field the pane/roster fixture does not emit, so it is SET on a
   real card here (a mutation, not a hand-built stand-in). */
const board = fleet.install([fleet.agent('mara', { state: 'working' }), fleet.agent('bo', { state: 'idle' })]);
const [mara, bo] = board.agents;

/* dmBadge reads the module global CURRENT and, for the open agent, whether the chat panel is on screen
   (kosmos#11757), so it lifts and evaluates in isolation with both supplied. */
const dmBadgeSrc = page.lift(SCRIPT, 'dmBadge');
const panelDoc = (hidden) => ({ getElementById: (id) => (id === 'panel-detail' ? { hidden } : null) });
const makeDmBadge = (current, doc = panelDoc(false)) =>
  new Function('CURRENT', 'document', dmBadgeSrc + '\nreturn dmBadge;')(current, doc);
const withUnread = (agentCard, n) => { const a = { ...agentCard }; a.dmUnread = n; return a; };

test('dmBadge shows the count for unread, nothing for none/unknown', () => {
  const fn = makeDmBadge(null);
  assert.match(fn(withUnread(mara, 3)), /class="dmbadge"[^>]*>3<\/span>/, 'a 3-unread agent drew no numbered bubble');
  assert.equal(fn(withUnread(mara, 0)), '', 'a 0 count still drew a bubble');
  assert.equal(fn(withUnread(mara, null)), '', 'unknown (null) drew a bubble');
  assert.equal(fn(withUnread(mara, undefined)), '', 'a card with no dmUnread drew a bubble');
  assert.match(fn(withUnread(mara, 150)), />99\+<\/span>/, 'a big count did not cap at 99+');
});

test('dmBadge is suppressed for the agent being read (CURRENT), like the open project shows 0', () => {
  const fn = makeDmBadge(mara);
  assert.equal(fn(withUnread(mara, 5)), '', 'the agent being read still showed a badge');
  assert.match(fn(withUnread(bo, 5)), /dmbadge/, 'a different agent wrongly lost its badge');
});

test('kosmos#11757: the last agent opened shows its count again once its chat is left', () => {
  assert.equal(makeDmBadge(mara, panelDoc(false))(withUnread(mara, 2)), '', 'CONTROL: the open chat on screen still hid its count');
  assert.match(makeDmBadge(mara, panelDoc(true))(withUnread(mara, 2)), /class="dmbadge"[^>]*>2<\/span>/,
    'back on the board (the chat panel hidden), the last agent opened showed no count');
  assert.match(makeDmBadge(mara, { getElementById: () => null })(withUnread(mara, 2)), /dmbadge/,
    'with no chat panel in the page, the count was hidden');
});

test('both the running AND the offline card render the DM badge (a stopped agent that DM you still shows it)', () => {
  assert.match(SCRIPT, /<div class="agauge">\$\{ring\(a\)\}\$\{pres\}\$\{badge\}\$\{dmBadge\(a\)\}<\/div>/,
    'the running card gauge does not render dmBadge alongside the memory badge');
  /* The engine attaches dmUnread to offline agents too, so the not-running card
     must show it -- Josh's ask carries no running-only qualifier. */
  assert.match(SCRIPT, /<span class="pres off" aria-hidden="true"><\/span>\$\{dmBadge\(a\)\}<\/div>/,
    'the offline (not-running) card drops the DM badge, so a stopped agent that messaged you shows nothing');
});

test('#2863: the list row and the org node wire the DM badge (source guard, no browser needed)', () => {
  // The list badge is a direct .lrow child (the .lav avatar is overflow:hidden, so it
  // cannot live inside the avatar), in BOTH branches.
  /* #4823: the phone's availability dot (.lpres) sits inside .lav, so the badge follows it, still outside .lav. */
  assert.match(SCRIPT, /\$\{m\.st === 'attn' \? LROW_WARN : ''\}<span class="pres lpres \$\{m\.pres\}" aria-hidden="true"><\/span><\/div>\$\{dmBadge\(a\)\}/,
    'the running list row does not render dmBadge as a direct .lrow child');
  assert.match(SCRIPT, /<div class="lav">\$\{off\}<span class="pres lpres off" aria-hidden="true"><\/span><\/div>\$\{dmBadge\(a\)\}/,
    'the offline list row does not render dmBadge');
  // The org node concatenates dmBadge(a) (distinct from the grid card's ${dmBadge(a)}),
  // AND folds the unread count into the button aria-label -- a descendant badge's
  // aria-label is inert inside the labeled button, so the fold is the real signal.
  assert.match(SCRIPT, /\+ dmBadge\(a\)/,
    'the org node does not concatenate dmBadge(a)');
  // The fold this guard is about is `+ dmAria + '">'` at the END of the aria-label expression;
  // the leading state ternary (`needsYou ? ', needs you' : ...`) is a separate concern (#2808
  // added a `: hasQuestion ? ', has a question'` arm to it), so pin the dmAria fold itself, not
  // the exact ternary preceding it.
  assert.match(SCRIPT, /\) \+ dmAria \+ '">'/,
    'the org node button aria-label does not fold in the unread-DM count (dmAria)');
});

test('reading a thread clears the unread count via a GATED POST /api/agent/<name>/seen', () => {
  const talk = page.lift(SCRIPT, 'paintTalk');   // the whole function, not a fixed slice (kosmos#11757 grew it)
  assert.match(talk, /fetch\('\/api\/agent\/' \+ encodeURIComponent\(sessionName\) \+ '\/seen' \+ \(dmHidden \? '\?hidden=1' : ''\), \{ method: 'POST' \}\)/,
    'opening a thread does not advance the DM cursor, so the badge would never clear');
  assert.match(talk, /\.then\(\(r\) => r\.text\(\)\)/, 'the /seen response body is not read+dropped (the #39 networkidle rule)');
  /* paintTalk re-runs every ~5s poll while the panel is open; the POST must be
     gated so it does not do a full dm-seen.json write every tick. Gated on
     unread, and zero the local copy first (like the project p.unread = 0) so the
     re-run sees 0 and does not re-fire. */
  assert.match(talk, /if \(dmRec && \(dmRec\.dmUnread > 0 \|\| \(dmRec\.openAckDue === true && !dmHidden\)\)\) \{[\s\S]*?dmRec\.dmUnread = 0;[\s\S]*?if \(!dmHidden\) dmRec\.openAckDue = false;[\s\S]*?fetch\('\/api\/agent\//,
    'the /seen POST is not gated on unread + local-zero, so it fires a full write every ~5s poll');
});

test('the DM badge CSS is the red bubble, absolute, with a dark twin and the membadge co-occurrence offset', () => {
  // The BASE `.dmbadge` rule sits at line-start (no selector prefix). Anchor to the
  // preceding newline so this does not match the #2863 descendant selectors that also
  // contain ".dmbadge {" -- `.lrow > .dmbadge` and `.onode .dmbadge` -- one of which
  // now precedes the base rule in source order and would otherwise be read instead.
  const rule = PAGE.match(/\n\.dmbadge \{[^}]*\}/);
  assert.ok(rule, 'no .dmbadge rule');
  assert.match(rule[0], /position: absolute/, 'the badge is not absolute (would shift layout)');
  assert.match(rule[0], /background: #b3261e/, 'the badge is not the app red #b3261e');
  assert.match(rule[0], /pointer-events: none/, 'the badge would eat the card click');
  assert.match(PAGE, /:root\[data-theme="dark"\] \.dmbadge \{[^}]*#ff8c82/, 'no forced-dark twin for the DM badge');
  /* #3501: the unknown-word badge (.membadge.unk) was removed, so the co-occurrence
     offset now targets the plain .membadge (the near-full number) directly. */
  assert.match(PAGE, /\.agauge:has\(\.dmbadge\) \.membadge \{ top: 24px; \}/,
    'the memory number badge is not dropped below the DM bubble on co-occurrence');
});

/* kosmos#11757: three places decide "the agent being read" for the unread count a person sees or hears: the badge,
   the org node's spoken count and the Messages total. Each must read it as that chat being on screen, not as CURRENT
   alone, or they disagree once the chat is left. The new-message sound (ringNewAgentMessages) is left on CURRENT on
   purpose: the Mac notice rings for exactly the agent it leaves out (#9827), so moving one alone sounds twice. */
test('kosmos#11757: every unread site reads "being read" as the chat panel on screen', () => {
  const onScreen = "CURRENT.sessionName === a.sessionName && (typeof document !== 'undefined' && !!document.getElementById('panel-detail') && !document.getElementById('panel-detail').hidden)";
  // Only the part of each function that decides the unread count: the whole badge, the org node's dmAria, the
  // Messages total's reducer. Elsewhere in tick a CURRENT-only check about something else is fine.
  const part = (fn, from, to) => { const b = page.lift(SCRIPT, fn); const i = b.indexOf(from); return i < 0 ? '' : b.slice(i, b.indexOf(to, i)); };
  const parts = {
    dmBadge: page.lift(SCRIPT, 'dmBadge'),
    'paintOrg dmAria': part('paintOrg', 'const dmAria', ': \'\';'),
    'tick dmTotal': part('tick', 'const dmTotal', "document.getElementById('st-dm').textContent = String(dmTotal)"),
  };
  for (const [name, body] of Object.entries(parts)) {
    assert.ok(body.includes(onScreen), name + ' does not ask whether the chat is on screen (the three copies are compared as exact text: edit them together)');
    const bare = body.split(onScreen).join('').match(/CURRENT\.sessionName === a\.sessionName\)/g);
    assert.equal(bare, null, name + ' still hides the count on CURRENT alone');
  }
  assert.ok(!page.lift(SCRIPT, 'card').includes(onScreen), 'CONTROL: a function that does not decide it does not match');
});

/* kosmos#11757: once the badge no longer hides the last agent opened, a poll asked before her read was answered could
   paint the count from before the read. dmSeenStale zeroes it in such an answer, and only in such an answer. */
test('kosmos#11757: a poll asked before the read landed shows no count; one asked after does', () => {
  let map;
  const run = (landed, askedAt, n) => {
    map = new Map(landed === undefined ? [] : [[mara.sessionName, landed]]);
    const fn = new Function('DM_SEEN_LANDED', page.lift(SCRIPT, 'dmSeenStale') + '\nreturn dmSeenStale;')(map);
    const agents = [withUnread(mara, n), withUnread(bo, n)];
    fn(agents, askedAt);
    return agents.map((a) => a.dmUnread);
  };
  assert.deepEqual(run(1000, 900, 2), [0, 2], 'a poll asked before the read landed still showed its count');
  // Two old polls on ONE map: the first must not retire the mark the second still needs.
  {
    const one = new Map([[mara.sessionName, 1000]]);
    const fn = new Function('DM_SEEN_LANDED', page.lift(SCRIPT, 'dmSeenStale') + '\nreturn dmSeenStale;')(one);
    const first = [withUnread(mara, 2)], second = [withUnread(mara, 2)];
    fn(first, 800); fn(second, 900);
    assert.deepEqual([first[0].dmUnread, second[0].dmUnread], [0, 0], 'the second old poll showed a count the first left it to hide');
    assert.ok(one.has(mara.sessionName), 'an old poll retired the mark');
  }
  assert.deepEqual(run(20000, 5000, 2), [0, 2], 'a poll asked while the read was on its way showed its count');
  assert.deepEqual(run(20000, 20001, 2), [2, 2], 'a read that never answered kept hiding a real count past its wait');
  assert.deepEqual(run(1000, 1001, 2), [2, 2], 'CONTROL: a poll asked after the read landed lost a real reply');
  assert.ok(!map.has(mara.sessionName), 'a poll asked after the read landed did not retire its mark');
  const later = Date.now() + 60 * 60 * 1000;   // a mark an hour ahead: the clock went back an hour after the read
  assert.deepEqual(run(later, Date.now(), 2), [2, 2], 'after the clock went back, a read kept hiding a real count');
  assert.ok(!map.has(mara.sessionName), 'a mark from before the clock went back was kept');
  assert.deepEqual(run(undefined, 900, 2), [2, 2], 'CONTROL: an agent never read lost its count');
  assert.deepEqual(run(1000, 900, null), [null, null], 'an unknown (null) count was turned into a number');
});

test('kosmos#11757: the poll corrects the answer right after storing it, before any reader, and the read records it', () => {
  const tick = page.lift(SCRIPT, 'tick');
  const store = tick.indexOf('LAST = data.agents;');
  const fix = tick.indexOf('dmSeenStale(LAST, askedAt)');
  const notice = tick.indexOf('macNoticeTell(data.agents');
  assert.ok(store > -1 && fix > store && notice > fix, 'dmSeenStale must run after LAST = data.agents and before macNoticeTell');
  assert.ok(!/dmUnread/.test(tick.slice(store, fix)), 'something reads dmUnread before the answer is corrected');
  const talk = page.lift(SCRIPT, 'paintTalk');
  const post = talk.indexOf("'/seen'");
  assert.ok(post > -1 && talk.lastIndexOf('DM_SEEN_LANDED.set(sessionName, seenMark)', post) > -1, 'the read is not marked on its way before it is sent');
  assert.match(talk, /const seenMark = [^\n]*Date\.now\(\) \+ DM_SEEN_WAIT_MS/, 'a read on its way has no deadline, so a hung read hides the count forever');
  assert.match(talk, /\.then\(\(r\) => r\.text\(\)\)\s*\.then\(\(\) => \{ if \(seenMark && DM_SEEN_LANDED\.get\(sessionName\) === seenMark\) DM_SEEN_LANDED\.set\(sessionName, Date\.now\(\)\); \}\)/,
    'the read does not record when it was answered, or an older read can overwrite a newer one');
});
