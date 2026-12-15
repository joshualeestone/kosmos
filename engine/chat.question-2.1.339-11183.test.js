'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11183 (Josh, 12-15, iPhone): a new agent on Claude Code 2.1.339 asked two questions in one form, and the phone
 * showed only "asked you something", with no question and no options. 2.1.339 draws the newer question layout ("Ask
 * Goal   Format   Submit", kosmos#10763 and #10769) with the older capitals in its footer ("Enter to select · Esc to
 * cancel", "Space to toggle", "Enter to confirm"), and the readers took only the lower case 2.1.341 and later write.
 * The screens are real captures of 2.1.339 at 100 columns (test-support/claude-screens/*-2.1.339.txt).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-question-11183-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const status = require('./status');
const fleet = require('../test-support/fleet');

const screen = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', f + '.txt'), 'utf8');
const GOAL = screen('question-menu-multiquestion-2.1.339');
const FORMAT = screen('question-menu-multiquestion-tab2-2.1.339');
const SUBMIT = screen('question-menu-multiquestion-submit-2.1.339');
const BREADS = screen('question-menu-multiselect-2.1.339');
const IDLE = '⏺ Done\n\n────────\n❯ \n────────\n  bypass permissions on (shift+tab to cycle)';
const labels = (m) => m && m.options.map((o) => o.n + ' ' + o.label);
// The same screen in the lower case 2.1.341 and later write: what the readers took before this card.
const lower = (s) => s.replace(/Enter to/g, 'enter to').replace(/Esc to/g, 'esc to').replace(/Space to/g, 'space to');

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
function arm(screens) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.339\t\t0\n');
    if (args[0] === 'capture-pane') return ok(screens.length > 1 ? screens.shift() : screens[0]);
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return { keys: () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]) };
}
test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('#11183 fixture: the captures are 2.1.339 with its capitals, as Claude Code drew them', () => {
  for (const [name, s] of [['GOAL', GOAL], ['FORMAT', FORMAT], ['SUBMIT', SUBMIT]]) {
    assert.match(s, /^ {2}Ask {2}Goal {3}Format {3}Submit$/m, name);
    assert.match(s, /Enter to select · Esc to cancel$/m, name);
  }
  assert.match(BREADS, /^ {2}Ask · Breads$/m);
  assert.match(BREADS, /Space to toggle · Esc to cancel$/m);
});

test('#11183 each tab of a 2.1.339 form of several questions reads as its question with its choices', () => {
  const goal = status.claudeQuestionMenu(GOAL);
  assert.ok(goal, 'the first tab read nothing');
  assert.match(goal.question, /^What is the goal of the report\?/);
  assert.deepEqual(labels(goal), ['1 Summary', '2 Deep dive', '3 Comparison']);
  assert.equal(goal.many, true);
  const format = status.claudeQuestionMenu(FORMAT);
  assert.match(format.question, /^Which format do you want\?/);
  assert.deepEqual(labels(format), ['1 PDF', '2 Slides']);
  // CONTROL: the lower-case screen reads the same, so the capitals are the only difference this card reads.
  assert.deepEqual(status.claudeQuestionMenu(lower(GOAL)), goal);
  assert.deepEqual(status.claudeQuestionMenu(lower(FORMAT)), format);
});

test('#11183 the 2.1.339 tick-several form is known to be up and reads with its ticks', () => {
  assert.equal(status.claudeQuestionMenuUp(BREADS), true, 'a message could be typed into the form');
  const m = status.claudeQuestionMenu(BREADS);
  assert.ok(m, 'the tick-several form read nothing');
  assert.deepEqual(labels(m), ['1 Tick Rye', '2 Tick Sourdough', '3 Tick Wheat']);
  assert.deepEqual([m.multi, m.where, m.ticked], [true, 'choice', []]);
  assert.deepEqual(status.claudeQuestionMenu(lower(BREADS)), m);   // CONTROL, as above
  // CONTROL: a footer that is neither case is still no form, so the rule did not become "any footer".
  const other = BREADS.replace('Space to toggle · Esc to cancel', 'Space to toggle · Esc to leave');
  assert.equal(status.claudeQuestionMenu(other), null);
});

test('#11183 the 2.1.339 Submit tab with nothing answered is up but offers nothing, as on 2.1.345', () => {
  assert.equal(status.claudeQuestionMenuUp(SUBMIT), true);
  assert.equal(status.claudeQuestionMenu(SUBMIT), null);
  assert.equal(status.claudeQuestionMenu(lower(SUBMIT)), null);
});

test('#11183 a press on a 2.1.339 tab answers it by its digit', async () => {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: GOAL })]);
  try {
    const m = status.claudeQuestionMenu(GOAL);
    const t = arm([GOAL, FORMAT]);
    const r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Deep dive' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['2']], JSON.stringify(r));
    const idle = arm([IDLE]);   // CONTROL: with no form up, nothing is pressed
    const r2 = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Deep dive' });
    assert.deepEqual([r2.ok, idle.keys()], [false, []]);
  } finally { board.restore(); }
});

test('#11183 the 2.1.339 permission prompt, with its capitals, is read as one', () => {
  const p = screen('permission-prompt-create-2.1.339');
  assert.match(p, /^ Tab to amend · ctrl\+x r to report unwanted prompt · Esc to cancel$/m, 'fixture: not the capitalised footer');
  assert.equal(status.claudePermissionPromptKind(p), 'wording');
  const r = status.claudePermissionPrompt(p);
  assert.ok(r, 'the 2.1.339 permission prompt read nothing');
  assert.match(r.question, /^Do you want to create outside-11183\.txt\?/);
  assert.deepEqual(r.options.map((o) => o.n), [1, 2, 3]);
  assert.equal(status.claudeQuestionMenuUp(p), false, 'a permission prompt read as a question form');
  assert.equal(status.classify({ command: '2.1.339', dead: false, width: 100, height: 40 }, p).because, 'it is waiting for your approval');
});

/* Every capture in test-support/claude-screens, with "enter/esc/space/tab to" capitalised as 2.1.339 writes them, reads
   exactly as the capture does: the capitals change nothing else, on any form or prompt (and on a highlighted Submit or
   free row of the tick-several form, whose hint is compared in lower case by claudeQuestionMenu and by the walk to Submit).
   It compares the branch with itself, so it cannot see an older screen that reads differently from main: the older-layout
   tests below are for that. */
test('#11183 every capture reads the same with its key words capitalised', () => {
  const dir = path.join(__dirname, '..', 'test-support', 'claude-screens');
  const cap = (s) => s.replace(/\b(enter|esc|space|tab) to /g, (m, w) => w[0].toUpperCase() + w.slice(1) + ' to ');
  const read = (t) => JSON.stringify([status.claudeQuestionMenu(t), status.claudeQuestionMenuUp(t), status.claudePermissionPromptKind(t),
    status.claudePermissionPrompt(t), status.claudeAskMultiWhere(t), status.classify({ command: '2.1.345', dead: false, width: 100, height: 40 }, t).because]);
  let changed = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.txt'))) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8');
    if (cap(t) === t) continue;
    changed += 1;
    assert.equal(read(cap(t)), read(t), f);
  }
  assert.ok(changed > 40, 'fixture: few captures had a lower-case key word to capitalise (' + changed + ')');
});

/* The older layout writes the same capitals in its own footer ("Enter to select · ↑/↓ to navigate · Esc to cancel"), and
   that footer must not read as the newer layout's: there "No, and tell Claude what to do differently" is a plain option,
   not a text field, and the footer is no model picker. (server.question-menu-5406's screen, which caught this in CI.) */
test('#11183 an older-layout permission prompt still reads with all its options', () => {
  const OLD = '⏺ Update(a.js)\n\n────────────────────────────────\n Edit file\n a.js\n\n Do you want to make this edit to a.js?\n ❯ 1. Yes\n   2. Yes, allow all edits during this session (shift+tab)\n   3. No, and tell Claude what to do differently (esc)\n\n Enter to select · ↑/↓ to navigate · Esc to cancel';
  assert.equal(status.claudePermissionPromptKind(OLD), 'wording');
  const r = status.claudePermissionPrompt(OLD);
  assert.ok(r, 'the older permission prompt read nothing');
  assert.deepEqual(r.options.map((o) => [o.n, o.lasting === true]), [[1, false], [2, true], [3, false]]);
  // The same with "Esc to cancel" alone as its footer.
  assert.ok(status.claudePermissionPrompt(OLD.replace('Enter to select · ↑/↓ to navigate · Esc to cancel', 'Esc to cancel')));
});

/* Under a footer of "Esc to cancel" alone (a narrow 2.1.339 window, or the older layout), the label tells the layouts
   apart: the newer layout's "No, and tell Claude what to do differently" is a text field a digit is typed into, and the
   older layout's ends "(esc)" and is a plain option. */
test('#11183 under a bare "Esc to cancel", a "No, and ..." text field is refused and the older plain option is not', () => {
  const amend = screen('permission-prompt-create-amend-no-2.1.345');
  const foot = amend.replace(/\s+$/, '').split('\n').pop();
  assert.match(foot, /esc to cancel$/, 'fixture: the capture does not end in its footer');
  assert.equal(status.claudePermissionPrompt(amend), null, 'premise: the 2.1.345 text field is refused');
  const narrow339 = amend.replace(foot, ' Esc to cancel');
  assert.equal(status.claudePermissionPromptKind(narrow339), 'wording');
  assert.equal(status.claudePermissionPrompt(narrow339), null, 'a digit would be typed into the text field');
  // CONTROL: the same screen with the older layout's "(esc)" label is read, so the refusal is the label's.
  const older = narrow339.replace(/No, and tell Claude what to do differently\s*$/m, 'No, and tell Claude what to do differently (esc)');
  assert.notEqual(older, narrow339, 'fixture: the label was not changed');
  assert.ok(status.claudePermissionPrompt(older), 'the older plain option was refused');
  // Words typed into the highlighted field replace its label ("No, use bye"): still the field, still refused.
  const typed = narrow339.replace(/No, and tell Claude what to do differently\s*$/m, 'No, use bye');
  assert.notEqual(typed, narrow339, 'fixture: the label was not changed');
  assert.equal(status.claudePermissionPrompt(typed), null, 'a digit would be typed into the field holding typed words');
  // ... and so is the field holding typed words when another option is highlighted: the label cannot say it is no field.
  const lines = typed.split('\n');
  const hi = lines.findIndex((l) => /^\s*❯ 3\. No, use bye/.test(l));
  const one = lines.findIndex((l) => /^\s+1\. Yes\s*$/.test(l));
  assert.ok(hi > 0 && one > 0, 'fixture: the options were not found');
  lines[hi] = lines[hi].replace('❯ 3.', '  3.');
  lines[one] = lines[one].replace('  1. Yes', '❯ 1. Yes');
  assert.equal(status.claudePermissionPrompt(lines.join('\n')), null, 'a button was offered for the field holding typed words');
});

test('#11183 a capitalised "↑/↓ to navigate · Esc to cancel" footer is a picker: no buttons', () => {
  const s = '   Select model\n   ❯ 1. Default\n     2. Opus\n   ↑/↓ to navigate · Esc to cancel\n';
  assert.equal(status.claudePermissionPromptKind(s), 'shape');
  assert.equal(status.claudePermissionPrompt(s), null);
});

/* "Enter to confirm · Esc to cancel" is 2.1.287's footer under its usage-limit menu (status.test's BLOCKER 2 screen) and
   its startup dialogs: none is a permission prompt, and it reads as it did before this card. */
test('#11183 the older "Enter to confirm · Esc to cancel" menu is still no permission prompt', () => {
  const menu = '   What do you want to do?\n   ❯ 1. Stop and wait for limit to reset\n     2. Wait here, then continue automatically at Oct 5 at 12am\n'
    + '     3. Switch to usage credits\n   Enter to confirm · Esc to cancel\n';
  assert.equal(status.claudePermissionPromptKind(menu), null);
  assert.equal(status.claudePermissionPrompt(menu), null);
  // CONTROL: the newer layout's lower-case footer over the same rows is read (as a menu shape), so the rule is the case.
  assert.equal(status.claudePermissionPromptKind(menu.replace('Enter to confirm · Esc to cancel', 'enter to confirm · esc to cancel')), 'shape');
  // And under the capitals a web fetch's question IS read (2.1.345's capture, capitalised as 2.1.339 writes it).
  const fetch = screen('permission-prompt-fetch-2.1.345').replace('enter to confirm · esc to cancel', 'Enter to confirm · Esc to cancel');
  assert.match(fetch, /Enter to confirm · Esc to cancel/, 'fixture: the footer was not capitalised');
  assert.equal(status.claudePermissionPromptKind(fetch), 'wording');
  assert.ok(status.claudePermissionPrompt(fetch));
});
