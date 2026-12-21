'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4540: after `kosmos task message` both CLIs used to print "any agents assigned to it were notified", which was
 * false for a switched-off swarm and for an assignee no longer on the project. The board now returns one plain
 * sentence (`summary`) built from `delivered`, and the CLIs print that. The Mac CLI reads it with sed, so it must
 * carry no double quote or backslash.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-summary-4540-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { taskMessageSummary } = require('./server');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

test('each delivery state is said as it is: told, may have been told, not told with the reason', () => {
  const s = taskMessageSummary([
    { agent: 'mara', state: 'placed' },
    { agent: 'zed', state: 'unconfirmed' },
    { agent: 'gone-agent', state: 'could_not', because: 'gone-agent is not on this project any more, so it was not told' },
  ], 3);
  assert.equal(s, 'Told mara. zed may have been told (Kosmos could not confirm it). Not told: gone-agent is not on this project any more, so it was not told. Your message stays on the task either way.');
  assert.doesNotMatch(s, /were notified/);
});

test('an unconfirmed delivery is never reported as told', () => {
  assert.doesNotMatch(taskMessageSummary([{ agent: 'zed', state: 'unconfirmed' }], 1), /^Told/);
});

test('nobody assigned, and only the sender assigned, each say no agent was woken and the message stays on the task (#11666)', () => {
  assert.equal(taskMessageSummary([], 0), 'Nobody is assigned to it, so no agent was woken; your message stays on the task.');
  assert.equal(taskMessageSummary([], 1), 'Nobody else is assigned to it, so no agent was woken; your message stays on the task.');
});

test('the sentence carries no double quote, backslash or newline, whatever the reason says (the Mac CLI reads it with sed)', () => {
  const s = taskMessageSummary([{ agent: 'a"b', state: 'could_not', because: 'it said "no"\\ and\nstopped' }], 1);
  assert.doesNotMatch(s, /["\\\r\n]/, s);
  assert.match(s, /^Not told: a b \(it said no/);
});

test('control characters are stripped too, so JSON never puts a backslash back into the sentence', () => {
  const s = taskMessageSummary([{ agent: 'zed', state: 'could_not', because: 'bell\u0007 and escape\u001b[31m red\u007f c1\u0085 ls\u2028 ps\u2029' }], 1);
  assert.doesNotMatch(JSON.stringify(s), /\\/, JSON.stringify(s));
  assert.doesNotMatch(s, /[\u0080-\u009f\u2028\u2029]/, 'a C1 control or line separator would reach the terminal raw');
});

test('a reason that does not name the agent (chat\'s own) is said after the name', () => {
  assert.equal(taskMessageSummary([{ agent: 'mara', state: 'could_not', because: 'we could not type it into its window.' }], 1),
    'Not told: mara (we could not type it into its window). Your message stays on the task either way.');
  assert.equal(taskMessageSummary([{ agent: 'mona', state: 'could_not', because: 'mona is switched off in this project.' }], 1),
    'Not told: mona is switched off in this project. Your message stays on the task either way.', 'a reason that already starts with the name is not doubled');
});

test('an emoji in a name is kept, a broken half is replaced, and a name that cleans to nothing is still said', () => {
  assert.equal(taskMessageSummary([{ agent: 'a\u{1F600}', state: 'placed' }], 1), 'Told a\u{1F600}.');
  assert.doesNotMatch(JSON.stringify(taskMessageSummary([{ agent: 'x\ud800y', state: 'placed' }], 1)), /\\/);
  assert.equal(taskMessageSummary([{ agent: '"', state: 'placed' }], 1), 'Told an agent.');
});

test('an agent listed twice gets one sentence, the worst outcome winning', () => {
  assert.equal(taskMessageSummary([{ agent: 'a', state: 'placed' }, { agent: 'a', state: 'could_not', because: 'we could not type it' }], 2),
    'Not told: a (we could not type it). Your message stays on the task either way.');
});

test('a delivery with no known state is never claimed as not told: it may have been told', () => {
  assert.equal(taskMessageSummary([{ agent: 'zed' }], 1), 'zed may have been told (Kosmos could not confirm it). Your message stays on the task either way.');
});

test('duplicates are said once, and a blank reason falls back to the name', () => {
  assert.equal(taskMessageSummary([{ agent: 'a', state: 'placed' }, { agent: 'a', state: 'placed' }], 2), 'Told a.');
  assert.equal(taskMessageSummary([{ agent: 'zed', state: 'could_not', because: '   ' }], 1), 'Not told: zed could not be reached. Your message stays on the task either way.');
});

test('a could-not with no reason still names the agent', () => {
  assert.equal(taskMessageSummary([{ agent: 'zed', state: 'could_not' }], 1), 'Not told: zed could not be reached. Your message stays on the task either way.');
});

test('#5805: an assignee out of usage is said as kept, not told and not "may have been told"', () => {
  const s = taskMessageSummary([
    { agent: 'mara', state: 'placed' },
    { agent: 'casey', state: 'held', heldUntil: '2026-10-12T20:00:00.000Z', because: 'held: casey is out of usage until 2026-10-12T20:00:00.000Z; Kosmos types it after the reset' },
  ], 2);
  assert.equal(s, 'Told mara. Kept, not typed yet: casey is out of usage until 2026-10-12T20:00:00.000Z; Kosmos types it after the reset. Do not send it again.');
  assert.doesNotMatch(s, /casey may have been told|Told [^.]*casey|Not told: casey/);
  assert.doesNotMatch(s, /["\\\r\n]/);
});

test('#5805: a kept outcome with no reason still names the agent and says it is kept', () => {
  assert.equal(taskMessageSummary([{ agent: 'casey', state: 'held' }], 1), 'Kept, not typed yet: casey is out of usage; Kosmos types it after the reset. Do not send it again.');
});

test('#5805: an assignee kept behind earlier kept messages is said as kept, with that reason', () => {
  assert.equal(taskMessageSummary([{ agent: 'casey', state: 'held', heldUntil: null, because: 'held: casey still has messages kept from while it was out of usage; Kosmos types this one after them' }], 1),
    'Kept, not typed yet: casey still has messages kept from while it was out of usage; Kosmos types this one after them. Do not send it again.');
});

test('#6359: a built mark\'s answer for a kept notice does not tell the marker not to send it again', () => {
  const held = { agent: 'casey', state: require('./engine/messages').HELD_STATE, because: 'held: casey is out of usage; Kosmos types it after the reset' };
  const built = taskMessageSummary([held], 1, 'built');
  assert.equal(built, 'Kept, not typed yet: casey is out of usage; Kosmos types it after the reset.');
  // CONTROL: a task message's answer still says it, so the absence above is the kind.
  assert.match(taskMessageSummary([held], 1), /Do not send it again\.$/);
});
