'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #11666: after `kosmos task message` on a task with no other assignee, the summary said "Nobody else is assigned to
 * it, so no agent was told." A reviewer read that as "my decision did not get there" when it was on the task, acted on
 * it, and had to withdraw. The summary now says no agent was woken and that the message stays on the task; when an
 * agent was not (or may not have been) told, it ends by saying the message stays on the task either way.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-words-11666-'));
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

const STAYS = /\byour message stays on the task\b/i;

test('#11666: a task message with no other assignee says it stays on the task, and never "no agent was told"', () => {
  for (const [delivered, assigned] of [[[], 0], [[], 1]]) {
    const s = taskMessageSummary(delivered, assigned);
    assert.match(s, STAYS, s);
    assert.match(s, /so no agent was woken/, s);
    assert.doesNotMatch(s, /no agent was told/, s);
  }
});

test('#11666: an agent not told, or maybe not told, is followed by the message staying on the task either way', () => {
  for (const d of [{ agent: 'zed', state: 'could_not', because: 'zed is switched off in this project.' }, { agent: 'zed' }]) {
    const s = taskMessageSummary([d], 1);
    assert.match(s, /Your message stays on the task either way\.$/, s);
  }
});

test('#11666 CONTROL: a woken assignee still reads "Told", with no stays-on-the-task line', () => {
  const s = taskMessageSummary([{ agent: 'mara', state: 'placed' }], 1);
  assert.equal(s, 'Told mara.');
  assert.doesNotMatch(s, STAYS);
});

test('#11666 CONTROL: a built mark keeps its own sentences (it records the built notice, not a message)', () => {
  assert.equal(taskMessageSummary([], 1, 'built'), 'Nobody else is assigned to it, so no agent was told.');
  assert.doesNotMatch(taskMessageSummary([{ agent: 'zed', state: 'could_not' }], 1, 'built'), STAYS);
});
