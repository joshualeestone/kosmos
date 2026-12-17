'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11375: a Grok, Muse or Gemini agent whose resting screen reads `unknown` is known to be between turns from its
 * own turn-end report, so a reminder or task wake reaches it while it waits. Real reports, real cards, real screens.
 *
 *   node --test engine/turnover-11375.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'turnover-11375-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const fleet = require('../test-support/fleet');
const selfreport = require('./selfreport');
const activity = require('./activity');
const rem = require('./reminders');
const taskwake = require('./taskwake');

/* As the board reads a pane: plain text, without the colours some recordings carry. */
const screen = (dir, file) => fs.readFileSync(path.join(__dirname, '..', 'test-support', dir, file), 'utf8').replace(/\x1b\[[0-9;]*m/g, '');
const AT_REST = {
  grok: { runner: 'grok', command: 'grok-native', screen: screen('grok-screens', 'after-answer-1.0.41.txt') },
  gemini: { runner: 'gemini', command: 'node', screen: screen('gemini-screens', 'prompt-80x40-empty-0.61.0.ansi') },
  muse: { runner: 'muse', command: 'node', screen: 'Kosmos is running Muse Code for this agent.\n> \n' },
};
const QUESTION = { state: 'needs_you', because: 'which plan should I use?' };
const BLOCKED = { state: 'blocked', on: 'a PR merging', owner: 'a colleague' };

/* The card after `report`, with the marks at these offsets from the report's own time (ms; undefined = no mark). */
function cardWith(spec, report, { worked, ended } = {}) {
  fs.rmSync(selfreport.DIR, { recursive: true, force: true });
  fs.rmSync(activity.DIR, { recursive: true, force: true });
  const kept = selfreport.record('ann', report);
  assert.equal(kept.recorded, true);
  const at = (ms) => new Date(Date.parse(kept.at) + ms).toISOString();
  if (worked !== undefined) assert.equal(activity.record('ann', 'working', 1, at(worked)).ok, true);
  if (ended !== undefined) assert.equal(activity.record('ann', 'turnend', 1, at(ended)).ok, true);
  const b = fleet.install([fleet.agent('ann', { state: null, ...spec })], { strict: false });
  try { return { ...b.card('ann') }; } finally { b.restore(); }
}

for (const [runner, spec] of Object.entries(AT_REST)) {
  test('#11375: ' + runner + ', its turn over after it asked, can be told a reminder', () => {
    const card = cardWith(spec, QUESTION, { worked: -5000, ended: 5000 });
    assert.equal(card.state, 'needs_you', 'CONTROL: the question still decides the card');
    assert.equal(card.askingAtPrompt, true);
    assert.equal(rem.tellableCard(card), true);
  });

  test('#11375: ' + runner + ', its turn over after its own blocked report, can be told a reminder and a task wake', () => {
    const card = cardWith(spec, BLOCKED, { worked: -5000, ended: 5000 });
    assert.equal(card.state, 'blocked');
    assert.equal(card.blockedAtPrompt, true);
    assert.equal(rem.tellableCard(card), true);
    assert.equal(taskwake.tellableCard(card), true);
  });

  test('#11375 CONTROLS: ' + runner + ' is held when the turn is not known to be over', () => {
    const held = (report, marks, why) => assert.equal(rem.tellableCard(cardWith(spec, report, marks)), false, why);
    held(QUESTION, {}, 'no turn end was ever reported');
    held(QUESTION, { ended: 5000 }, 'no sign of work was ever kept, so a later turn cannot be ruled out');
    held(QUESTION, { worked: -5000 }, 'the turn it asked in is still running');
    held(QUESTION, { worked: -5000, ended: -1000 }, 'the last turn end is older than the question');
    held(QUESTION, { worked: -5000, ended: 0 }, 'the turn end and the question at the same moment: not known to be over');
    held(QUESTION, { worked: 9000, ended: 5000 }, 'a later turn has started');
    held(QUESTION, { worked: 5000, ended: 5000 }, 'the two at the same moment: not known to be over');
    held(BLOCKED, { worked: 9000, ended: 5000 }, 'blocked, and a later turn has started');
    const auto = cardWith(spec, { ...QUESTION, auto: true }, { worked: -5000, ended: 5000 });
    assert.equal(auto.askingAtPrompt, false, 'an automatic report is a prompt on its screen, not the agent\'s own question');
    // Gemini's prompt standing there again ends its automatic question (kosmos#10792), so that card is idle, not waiting.
    assert.equal(auto.state, runner === 'gemini' ? 'idle' : 'needs_you');
    assert.equal(rem.tellableCard(auto), runner === 'gemini');
  });
}

test('#11375: an open question on the screen still holds, whatever the turn end says', () => {
  for (const [runner, file] of [['grok', 'question-1.0.41.txt'], ['grok', 'question-multiselect-1.0.41.txt'], ['gemini', 'question-0.61.0.txt'], ['gemini', 'question-multiselect-0.61.0.txt'], ['gemini', 'question-prompt-below-0.61.0.txt']]) {
    const card = cardWith({ ...AT_REST[runner], screen: screen(runner + '-screens', file) }, QUESTION, { worked: -5000, ended: 5000 });
    assert.equal(card.state, 'needs_you');
    assert.equal(rem.tellableCard(card), false, runner + ' ' + file);
  }
});

test('#11375: a screen that does not show the prompt holds, and so does one that could not be read', () => {
  const blank = '\n\n\n';
  const other = {
    grok: [blank, '  Select a model\n\n  grok-4\n  grok-code\n', null],
    gemini: [blank, '  Settings\n\n  Theme\n  Vim mode\n', null],
    muse: [null],
  };
  for (const [runner, screens] of Object.entries(other)) {
    for (const shown of screens) {
      const card = cardWith({ ...AT_REST[runner], screen: shown }, QUESTION, { worked: -5000, ended: 5000 });
      assert.equal(card.state, 'needs_you');
      assert.equal(rem.tellableCard(card), false, runner + ' ' + JSON.stringify(shown));
    }
  }
});

test('#11375: Gemini\'s running turn on the screen holds, even if the report of its start was lost', () => {
  const rows = AT_REST.gemini.screen.split('\n');
  const at = rows.findIndex((r) => /^\u2584{10,}/.test(r) && !/^\s*$/.test(r));
  assert.ok(at > 0, 'CONTROL: the prompt is found');
  // Made up from the row geminiAskEnded reads; there is no recording of one.
  const busy = [...rows.slice(0, at), ' \u280f Thinking... (esc to cancel, 12s)', ...rows.slice(at)].join('\n');
  const marks = { worked: -5000, ended: 5000 };
  assert.equal(rem.tellableCard(cardWith({ ...AT_REST.gemini, screen: busy }, QUESTION, marks)), false);
  assert.equal(rem.tellableCard(cardWith(AT_REST.gemini, QUESTION, marks)), true, 'CONTROL: the same screen without that row');
});

test('#11375: every recorded prompt of Grok\'s and Gemini\'s is seen as one', () => {
  for (const runner of ['grok', 'gemini']) {
    const dir = path.join(__dirname, '..', 'test-support', runner + '-screens');
    const files = fs.readdirSync(dir).filter((f) => /^(prompt|after)-/.test(f));
    assert.ok(files.length >= 10, 'CONTROL: the recordings are there');
    for (const f of files) {
      const card = cardWith({ ...AT_REST[runner], screen: screen(runner + '-screens', f) }, QUESTION, { worked: -5000, ended: 5000 });
      assert.equal(rem.tellableCard(card), true, runner + ' ' + f);
    }
  }
});

test('#11375: only those three: another agent with an unreadable screen is held', () => {
  for (const spec of [{ runner: 'antigravity', command: 'agy' }, { runner: 'codex', command: 'codex' }, {}]) {
    const card = cardWith({ ...spec, screen: 'something nobody here can read\n' }, QUESTION, { worked: -5000, ended: 5000 });
    assert.equal(card.state, 'needs_you');
    assert.equal(rem.tellableCard(card), false, spec.runner || 'claude');
  }
});
