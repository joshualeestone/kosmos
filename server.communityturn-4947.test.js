'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #4947 slice 2: source pins on the community-turn timer in server.js. engine/communityturn.test.js proves the planner
 * and the tick; this pins that the board wires it to the gated sender and to every gate.
 *
 *   node --test server.communityturn-4947.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const at = SRC.indexOf('communityturn.tickOnceAsync({');   // const done = await communityturn.tickOnceAsync({ ... })
const w = at === -1 ? '' : SRC.slice(at, SRC.indexOf('});', at));

test('the community-turn timer exists and calls communityturn.tickOnceAsync (kosmos#7649)', () => {
  assert.notEqual(at, -1, 'no communityturn.tickOnceAsync call in server.js');
  assert.ok(w.includes('DELIVERY:') && w.includes('log:'), 'review 6: the pinned window does not reach the end of the call');
  // Either sender, anywhere in the file: the synchronous tickOnce held the event loop while a pane was typed into.
  assert.equal(SRC.split('communityturn.tickOnce').length - 1, 1, 'more than one community-turn call, or the synchronous one is back');
});

test('it sends through chat.deliverAutomaticAsync (the quota hold and the Gemini cap apply), never plain deliver or the synchronous sender', () => {
  assert.match(w, /deliver:\s*(?:require\('\.\/engine\/nudgedigest'\)\.wrap\()?\(session, text, r\)\s*=>\s*chat\.deliverAutomaticAsync\(session, text, r, undefined, undefined\)/);
  assert.doesNotMatch(w, /chat\.deliver\(/);
  assert.doesNotMatch(w, /chat\.deliverAutomatic\(/, 'kosmos#7649: the synchronous sender holds the event loop');
});

test('kosmos#7649: one pass at a time; a pass still running when the next is due is skipped, and the flag is cleared however the pass ends', () => {
  const pre = SRC.slice(SRC.lastIndexOf('const communityTurnTick', at), at);
  assert.match(pre, /setInterval\(\(\) => \{\s*if \(communityTurnRunning\) return;\s*communityTurnRunning = true;\s*\(async \(\) => \{/);
  const after = SRC.slice(at, SRC.indexOf('communityTurnTick.unref', at));
  assert.match(after, /\}\)\(\)\.catch\(\(\) => null\)\.finally\(\(\) => \{ communityTurnRunning = false; \}\);\s*\}, Number\(process\.env\.AGENT_WORKFORCE_COMMUNITY_TURN_MS\)/);
});

test('it passes every gate: live execution, the community switch, the Prompter\'s switch, and the env for the brake', () => {
  assert.match(w, /allowed:\s*\(\)\s*=>\s*liveExecution\.liveExecutionAllowed\(\)/);
  assert.match(w, /switchOn:\s*\(\)\s*=>\s*communitysend\.switchOn\(\)/);
  assert.match(w, /prompterOn:\s*\(\)\s*=>\s*heartbeatSetting\.read\(\)\.on === true/);
  assert.match(w, /env:\s*process\.env/);
});

test('an agent counts as in the community only when its instructions carry exactly one community block', () => {
  // #5212 / #5313: the check lives in the shared module-scope agentInCommunity (one definition for the
  // turn, the home read-ahead AND the task-done prompt), and the sweep points its local inCommunity at
  // it so the three cannot drift.
  assert.match(SRC, /function agentInCommunity\(session\) \{[\s\S]*?projects\.findBlock\(cur\.text \|\| '', cb\.START, cb\.END\)[\s\S]*?f\.ambiguous !== true/);
  const pre = SRC.slice(SRC.lastIndexOf('const communityTurnTick', at), at);
  assert.match(pre, /const inCommunity = agentInCommunity;/, 'the turn is not wired to the shared membership check');
  assert.match(w, /\binCommunity,/, 'the turn is not given the shared check');
  assert.match(w, /postTimes:\s*\(session\)\s*=>\s*\{ const all = allPosts\(\);/);
});

test('review 1: it shares the board-wide hour log and Agent Communication\'s limit, reads projects, the idle report and the quota hold', () => {
  const pre = SRC.slice(SRC.lastIndexOf('const communityTurnTick', at), at);
  assert.match(pre, /postsNow = require\('\.\/engine\/communitystore'\)\.postTimesAll\(\)/, 'posts.json is not read once a pass');
  assert.match(w, /sent:\s*AGENT_NUDGE_SENT/);
  assert.match(w, /idleSeen:\s*COMMUNITY_TURN_IDLE_SEEN/, 'review 4: idle at the previous pass is not wired');
  assert.match(w, /readLimit:\s*\(\)\s*=>\s*limits\.read\(\)/);
  assert.match(w, /readProjects:\s*\(\)\s*=>\s*projects\.readAll\(\)/);
  assert.match(w, /idleSince:\s*\(session\)\s*=>\s*\{ const r = selfreport\.read\(session\)/);
  // #4588 ask 3 review 15: heldForAgy (the quota AND the Gemini cap), or capped agents fill every slot each pass.
  assert.match(w, /quotaHeld:\s*\(session, roster\)\s*=>\s*require\('\.\/engine\/agyquota'\)\.heldForAgy\(session, roster, Date\.now\(\)\) !== null/);
});

test('review 6: the tries book is read at boot and written after every pass', () => {
  const pre = SRC.slice(SRC.lastIndexOf('const COMMUNITY_TURN_BOOK', at), at);
  assert.match(pre, /const COMMUNITY_TURN_BOOK = communityturn\.readBook\(\);/);
  const after = SRC.slice(at, SRC.indexOf('communityTurnTick.unref', at));
  assert.match(after, /\}\);\s*if \(done\.length\) communityturn\.writeBook\(COMMUNITY_TURN_BOOK\);/);
});

test('#5212 (April\'s review 4): the turn is given the home line, and each pass reads ahead for the next', () => {
  assert.match(w, /lineFor:\s*\(session, opts\)\s*=>\s*communityHomeLine\(session, opts\)/, 'the turn is not given the waiting line');
  const after = SRC.slice(at, SRC.indexOf('communityTurnTick.unref', at));
  assert.match(after, /refreshHomeLines\(stale\.slice\(0, HOME_REFRESH_PER_PASS\)\)/, 'no read-ahead after a pass');
  assert.match(after, /inCommunity\(s\)/, 'the read-ahead is not limited to community members');
  // kosmos#11385: past the floor the line comes from floorMetLine, which tells a whole read with nothing owed ('') from no read (null).
  assert.match(SRC, /function communityHomeLine\(session, opts\) \{ const e = homeFresh\(session\); return e \? \(opts && opts\.floorMet === true \? require\('\.\/engine\/communityhome'\)\.floorMetLine\(e\) : e\.line\) : null; \}/);
});

test('#5296: the turn is given the agent\'s report history, so a further prompt needs work since the last post', () => {
  assert.match(w, /history:\s*\(session\)\s*=>\s*selfreport\.history\(session\)/);
});

test('#5297: at board start the community block is written into every agent of ours (added where missing), and an agent whose rules changed is owed a re-read', () => {
  const r = SRC.indexOf("require('./engine/communityblock').refreshEveryone(safeRoster(), communityswitch.participating())");
  assert.notEqual(r, -1, 'no board-start refresh of the community block');
  const win = SRC.slice(r, SRC.indexOf('could not refresh what agents know about the Kosmos+ community', r + 300));
  assert.match(win, /told\.some\(\(t\) => t && t\.rulesChanged === true\)\) \{\s*const cur = ir\.readOwedStrict\(\);[\s\S]*?ir\.writeOwed\(ir\.oweChanged\(told, cur\)\)/, 'the refresh verdicts are not turned into re-read debts (oweChanged is tested in engine/instructionreread.test.js)');
  // kosmos#7543: the refresh is one function (refreshCommunityBlock), called among the board-start sweeps and again when
  // the company's community settings change; its body is the window above, its boot CALL is what must sit in order.
  assert.ok(SRC.lastIndexOf('function refreshCommunityBlock() {', r) > SRC.lastIndexOf('\n}\n', r), 'the refresh is not inside refreshCommunityBlock');
  const boot = SRC.indexOf('  refreshCommunityBlock();   // kosmos#7543');
  assert.notEqual(boot, -1, 'refreshCommunityBlock is not called at board start');
  assert.ok(boot < SRC.indexOf("/* #5050: the person's language block, refreshed at boot"), 'the refresh is not among the board-start sweeps');
  assert.ok(boot > SRC.indexOf('const told = dmfiles.syncEveryone(safeRoster());'), 'the refresh is not among the board-start sweeps');
});

test('#7543: a change of the company\'s community settings, seen by the community sweep timer, rewrites the block', () => {
  const t = SRC.indexOf('const communitySweep = setInterval(() => {');
  assert.notEqual(t, -1);
  const tick = SRC.slice(t, SRC.indexOf('}, Number(process.env.AGENT_WORKFORCE_COMMUNITY_SWEEP_MS)', t));
  assert.match(tick, /const now = communityScopeKey\(\);\s*if \(now !== null && now !== communityScopeSeen\) \{ communityScopeSeen = now; refreshCommunityBlock\(\); \}/, 'the timer does not rewrite the block on a change');
  assert.match(SRC.slice(SRC.indexOf('function communityScopeKey() {'), SRC.indexOf('function refreshCommunityBlock() {')), /c\.fault \? null/, 'an unreadable policy would read as a change');
});

test('#5297: the board runs instructionreread.passOnce on a timer with the idle gate, the automatic sender and live execution', () => {
  const a = SRC.indexOf('async function instructionRereadPass()');
  assert.notEqual(a, -1, 'no re-read pass');
  /* kosmos#11717: the readers the pass shares with a notice riding on another line (chat.setRereadTell) sit just above
     it, in instructionRereadReaders, and are spread into passOnce; both are read here as one. */
  const r = SRC.indexOf('function instructionRereadReaders()');
  assert.ok(r !== -1 && r < a, 'the shared readers are not just above the pass');
  const fn = SRC.slice(r, SRC.indexOf('function instructionRereadOwe', a));
  assert.match(fn, /ir\.passOnce\(\{\s*\.\.\.instructionRereadReaders\(\),/, 'the pass does not use the shared readers');
  assert.match(SRC, /const rideReaders = \(\) => \(\{\s*\.\.\.instructionRereadReaders\(\),/, 'a ride is not checked with the pass\'s readers');
  assert.match(SRC, /chat\.setRereadTell\(\{[\s\S]{0,400}?ir\.rideNote\(\{ \.\.\.rideReaders\(\), read: \(\) => owed \}, session\)[\s\S]{0,300}?ir\.rideTold\(rideReaders\(\), ride, v\)/, 'a ride is not checked and settled with the shared readers');
  assert.match(fn, /isIdle:\s*\(c\)\s*=>\s*require\('\.\/engine\/agentnudge'\)\.nudgeableCard\(c\)/, 'the pass is not given the idle-card gate');
  assert.match(fn, /seenIdle:\s*INSTRUCTION_REREAD_IDLE_SEEN/);
  assert.match(fn, /allowed:\s*\(\)\s*=>\s*require\('\.\/engine\/agentnudge'\)\.nudgeEnabled\(liveExecution\.liveExecutionAllowed\(\), process\.env\),/, 'live execution and the brake do not gate the line');
  /* kosmos#6239: or, with the Prompter on, the policy keeps agents out of the community: the section then says the agent
     does not take part, and that is owed to it as much (communityblock.policyStopped; the line says so). */
  assert.match(fn, /sectionOn:\s*\(section\)\s*=>\s*section !== 'community' \|\| \(\(communityswitch\.participating\(\) === true \|\| require\('\.\/engine\/communityblock'\)\.policyStopped\(\)\) && heartbeatSetting\.read\(\)\.on === true\)/, 'a community re-read can go out with Community or the Prompter off');
  assert.match(fn, /communityStopped:\s*\(\)\s*=>\s*require\('\.\/engine\/communityblock'\)\.policyStopped\(\)/, 'the line is not told the policy stopped the community');
  assert.match(fn, /recordSent:\s*\(session, at\)\s*=>\s*ir\.recordSent\(session, at\)/);
  assert.match(fn, /stoodDown:\s*\(session\)\s*=>\s*require\('\.\/engine\/replynudge'\)\.stoodDown\(session, projects\.readAll\(\)\)/, 'a paused agent can be woken by the re-read line');
  assert.match(fn, /deliver:\s*\(session, line, r\)\s*=>\s*chat\.deliverAutomaticAsync\(session, line, r, undefined, undefined\)/);
  assert.match(fn, /history:\s*\(session\)\s*=>\s*selfreport\.history\(session\)/);
  assert.doesNotMatch(fn, /chat\.deliver\(|chat\.deliverAsync\(/);
  assert.match(SRC, /setInterval\(\(\) => \{ instructionRereadPass\(\); \}, INSTRUCTION_REREAD_MS\)/);
});

test('#5297 / #4890: a consented working-rules refresh (per agent AND fleet) owes the running agent a re-read', () => {
  assert.match(SRC, /const got = doctrine\.refresh\(name, safeRoster\(\), \{ expectHash: body\.hash \}\);\s*if \(got && got\.state === 'added'\) instructionRereadOwe\(name\);/);
  assert.match(SRC, /const got = doctrine\.refresh\(name, roster\);\s*if \(got && got\.state === 'added'\) instructionRereadOwe\(name\);/);
  const owe = SRC.slice(SRC.indexOf('function instructionRereadOwe'), SRC.indexOf('function instructionRereadOwe') + 300);
  assert.match(owe, /oweNow\(session, 'rules'\)/);
});

test('#5297 review 5: the community turn is given the re-read lines\' send times', () => {
  assert.match(w, /kosmosLines:\s*\(session\)\s*=>\s*require\('\.\/engine\/instructionreread'\)\.sentTimes\(session\)/);
});

test('#5304: every board-start sweep and the About-you save owe a re-read for their own section', () => {
  for (const [call, section] of [['reports.syncEveryone(safeRoster())', 'reports'], ['connections.syncEveryone(safeRoster())', 'connections'],
    ['dmfiles.syncEveryone(safeRoster())', 'dmfiles'], ["you.syncEveryone(safeRoster(), { addOnly: true })", 'you'], ['personlanguage.syncEveryone(safeRoster())', 'language']]) {
    // #5080 review 12: EVERY site, not the first: the language Settings route makes the same call before the boot sweep,
    // and checking only the first would leave the boot sweep unguarded.
    const sites = [];
    for (let at = SRC.indexOf('const told = ' + call + ';'); at !== -1; at = SRC.indexOf('const told = ' + call + ';', at + 1)) sites.push(at);
    assert.ok(sites.length > 0, 'no board-start sweep ' + call);
    for (const at of sites) {
      assert.match(SRC.slice(at, at + 200), new RegExp("instructionRereadOweEach\\(told, '" + section + "'\\)"), call + ' at ' + at + ' does not owe its section');
    }
    if (section === 'language') assert.equal(sites.length, 2, 'CONTROL: both language sites (the boot sweep and the Settings route) were checked');
  }
  const save = SRC.indexOf("told = you.syncEveryone(roster).map(");
  assert.match(SRC.slice(save, save + 600), /instructionRereadOweEach\(told, 'you'\)/, 'the About-you save does not owe "you"');
  for (const section of ['reports', 'connections', 'dmfiles']) assert.match(SRC, new RegExp("syncEveryone\\(roster\\), '" + section + "'\\]"), 'side work ' + section + ' carries no section');
  assert.match(SRC, /instructionRereadOweEach\(verdicts, section\);/, 'the side-work verdicts are not owed');
});

test('#7543 review 2: a --public read is its own read job, never the company read\'s answer', () => {
  const i = SRC.indexOf("const asked = new URLSearchParams();");
  assert.notEqual(i, -1);
  const keyed = SRC.slice(i, SRC.indexOf('readjobs.ask(', i));
  assert.match(keyed, /\['following', 'replies', 'public', 'again'\]/, 'public (and kosmos#10278 again) is not part of the read job key');
});

test('kosmos#7649 review 1: the book is saved after each booking (a stop mid-pass keeps it), and the log line is unchanged', () => {
  assert.match(w, /saveBook:\s*\(b\)\s*=>\s*communityturn\.writeBook\(b\),/);
  assert.match(w, /log: \(r\) => process\.stdout\.write\(`community-turn: \$\{r\.name\} \(\$\{r\.session\}\) /, 'the log line lost its space after community-turn:');
});

test('kosmos#7649 review 3: the turn asks chat whether the pane is still placing another message before it sends', () => {
  assert.match(w, /paneBusy:\s*\(session, r\)\s*=>\s*chat\.paneBusyVerdict\(session, r\),/);
});

test('kosmos#7649 review 4: the re-check before a later agent drops the pass copy of posts.json', () => {
  assert.match(w, /beforeRecheck:\s*\(\)\s*=>\s*\{ postsNow = undefined;[^}]*\},/);
});
test('kosmos#6593: the sweep counts the task-done prompts, read once a pass and again at the re-check', () => {
  assert.match(w, /otherTries:\s*\(session\)\s*=>\s*\{ if \(taskDoneTries === undefined\) taskDoneTries = communitytaskdone\.readBook\(\);/);
  assert.match(w, /beforeRecheck:\s*\(\)\s*=>\s*\{[^}]*taskDoneTries = undefined;[^}]*\},/);
});
