'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11183 (Josh, 12-15, iPhone): an agent asking through Claude Code's own question form (AskUserQuestion) read
 * "Issue", the red word for something broken. Only a question the agent reported itself (`kosmos report needs_you`, by
 * 'agent') read "Question"; #2808 keeps every screen read red. The agent's own question form is the deliberate kind, so
 * the card now carries `askingQuestion` (engine/status.js askingQuestionOf, read from the SCREEN like #6091's
 * awaitingApproval), and the page, `kosmos report show`, project rows and both phone apps call it a Question.
 * A permission prompt keeps "Needs permission", and any other screen read stays "Issue".
 *
 *   node --test web.question-pill-11183.test.js
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-11183-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./engine/status');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const screen = (f) => fs.readFileSync(path.join(__dirname, 'test-support', 'claude-screens', f + '.txt'), 'utf8');
const ASKS = ['question-menu-2.1.345', 'question-menu-multiquestion-2.1.345', 'question-menu-2.1.29x', 'question-menu-multiquestion-2.1.29x'];
const PERMISSION = screen('permission-prompt-bash-2.1.296');
// A native Claude pane (its command is the version), so classify takes the Claude path.
const PANE = { command: '2.1.345', title: '✳ x', session: 'x', name: 'x' };

function constBlock(name) {
  const at = PAGE.indexOf('const ' + name + ' = {');
  assert.notEqual(at, -1, name + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n};', at) + 3);
}
function oneLiner(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n', at));
}
function multiLine(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n}', at) + 2);
}
const derive = new Function(`
  ${constBlock('CARD_ST')}
  ${constBlock('STATE_COPY')}
  function restartingLabel() { return 'Restarting agent'; }
  ${oneLiner('function cardStOf(a)')}
  ${multiLine('function stateCopyOf(a)')}
  return { cardStOf, stateCopyOf };
`)();

const card = (over) => Object.assign({ state: 'needs_you', stateReportedBy: null, askingQuestion: true }, over);
// What a PermissionRequest hook writes (engine/kosmos-report-hook.js), as selfreport.read returns it.
const hookReport = (nowMs) => ({ found: true, state: 'needs_you', because: 'asking permission to use AskUserQuestion', by: 'auto', at: new Date(nowMs - 2000).toISOString(), project: null });

test('#11183 engine: Claude Code\'s question form, with no report or with a hook\'s, sets askingQuestion', () => {
  const now = Date.now();
  for (const f of ASKS) {
    const text = screen(f);
    const scraped = status.classify(PANE, text);
    assert.equal(scraped.state, 'needs_you', f + ': CONTROL: the capture reads needs_you');
    assert.equal(status.askingQuestionOf(scraped, status.reconcileReport({ found: false }, scraped, now), text), true, f + ': no report');
    assert.equal(status.askingQuestionOf(scraped, status.reconcileReport(hookReport(now), scraped, now), text), true, f + ': a hook report');
  }
});

test('#11183 engine control: a permission prompt is not a question form', () => {
  const now = Date.now();
  const scraped = status.classify(PANE, PERMISSION);
  assert.equal(scraped.state, 'needs_you', 'CONTROL: the permission prompt reads needs_you');
  assert.equal(status.askingQuestionOf(scraped, status.reconcileReport({ found: false }, scraped, now), PERMISSION), false);
  assert.equal(status.awaitingApprovalOf(scraped, status.reconcileReport({ found: false }, scraped, now)), true, 'CONTROL: it is a permission prompt');
});

test('#11183 engine control: only while the reconciled card is needs_you, and only with the form on screen', () => {
  const text = screen(ASKS[0]);
  const scraped = status.classify(PANE, text);
  assert.equal(status.askingQuestionOf(scraped, { state: 'working' }, text), false);
  assert.equal(status.askingQuestionOf(null, { state: 'needs_you' }, text), false);
  // The same reading with a screen that shows no form (a prose question at the bottom reads needs_you too).
  const prose = '⏺ Should I go ahead and delete the old files?';
  const proseScraped = status.classify(PANE, prose);
  assert.equal(status.askingQuestionOf(proseScraped, { state: 'needs_you' }, prose), false);
  assert.equal(status.askingQuestionOf(scraped, { state: 'needs_you' }, prose), false, 'the form is read from the text given');
});

test('#11183 engine: both card builders carry the field, and project members carry it with the same gate', () => {
  const SRC = fs.readFileSync(path.join(__dirname, 'engine', 'status.js'), 'utf8');
  assert.ok(SRC.includes('askingQuestion: askingQuestionOf(scrapedStatus, status, text),'), 'the pane card no longer sets it from its screen');
  assert.ok(SRC.includes('askingQuestion: false,'), 'the paneless card no longer carries it');
  const PROJ = fs.readFileSync(path.join(__dirname, 'engine', 'projects.js'), 'utf8');
  assert.ok(PROJ.includes('askingQuestion: Boolean(card && card.isNamedOurs && card.askingQuestion === true)'), 'project members no longer carry it');
});

test('#11183 page: an agent on Claude Code\'s question form reads "Question", calm, not "Issue"', () => {
  const copy = derive.stateCopyOf(card());
  assert.equal(copy.label, 'Question');
  assert.equal(copy.attn, false);
  assert.equal(derive.cardStOf(card()).st, derive.cardStOf(card({ askingQuestion: false, stateReportedBy: 'agent' })).st, 'the same look as a reported question');
});

test('#11183 page control: any other screen read is still "Issue", and the field alone relabels nothing else', () => {
  assert.equal(derive.stateCopyOf(card({ askingQuestion: false })).label, 'Issue');
  assert.equal(derive.stateCopyOf(card({ askingQuestion: undefined })).label, 'Issue', 'a card without the field');
  assert.equal(derive.stateCopyOf(card({ askingQuestion: 'true' })).label, 'Issue', 'only the boolean true');
  assert.equal(derive.cardStOf(card({ askingQuestion: false })).st, 'attn', 'CONTROL: a screen read stays on the needs-you look');
  assert.equal(derive.stateCopyOf(card({ state: 'working' })).label, 'Working');
  assert.equal(derive.stateCopyOf(card({ askingQuestion: false, awaitingApproval: true })).label, 'Needs permission');
});

test('#11183 page: the reason sentence says it asked a question, hedged as a screen read', () => {
  const at = PAGE.indexOf("if (a.askingQuestion === true) return 'Looks like it has asked you a question. Open it to answer.';");
  assert.notEqual(at, -1, 'the sentence is gone');
  assert.ok(at < PAGE.indexOf("if (a.awaitingApproval === true) return 'Looks like it is waiting for your permission", at), 'in stateCopyOf\'s order');
});

test('#11183: engine/cardlabel.js (`kosmos report show`, Today) says the same', () => {
  const { labelOf, reasonOf, toneOf } = require('./engine/cardlabel');
  assert.equal(labelOf(card()), 'Question');
  assert.equal(labelOf(card({ askingQuestion: false })), 'Issue');
  assert.equal(toneOf(card(), true), 'asked', 'Today ranks it as a question');
  assert.equal(reasonOf(card(), true), 'question');
  assert.equal(reasonOf(card({ askingQuestion: false }), true), 'waiting');
});

test('#11183: the iPhone and Android apps read the field into their Question word and their asks pill', () => {
  const IOS = fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', 'BoardLogic.swift'), 'utf8');
  assert.ok(IOS.includes('askingQuestion: (row["askingQuestion"] as? Bool) == true,'));
  assert.ok(IOS.includes('if agent.state == "needs_you" && (agent.reportedByAgent || agent.askingQuestion) { return "Question" }'));
  assert.ok(IOS.includes('case "needs_you": return a.reportedByAgent || a.askingQuestion || a.awaitingApproval ? .asks : .problem'));
  const AND = fs.readFileSync(path.join(__dirname, 'android', 'app', 'src', 'main', 'java', 'io', 'kosmos', 'app', 'board', 'AgentsLogic.kt'), 'utf8');
  assert.ok(AND.includes('askingQuestion = row["askingQuestion"] == true,'));
  assert.ok(AND.includes('if (agent.state == "needs_you" && (agent.reportedByAgent || agent.askingQuestion)) return "Question"'));
  assert.ok(AND.includes('"needs_you" -> if (a.reportedByAgent || a.askingQuestion || a.awaitingApproval) Pill.ASKS else Pill.PROBLEM'));
});
