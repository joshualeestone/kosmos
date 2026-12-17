'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11395 (Josh 12-17 10:21, "absolute simplification"): an agent whose model the agent page cannot change shows
   no model block and no line about changing the model. One rule, oneModelAgent, decides it for the three places that
   hide them. These run the page's own function. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

function grab(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n}', at) + 2);
}
// eslint-disable-next-line no-new-func
const oneModelAgent = new Function(grab('function oneModelAgent(') + '\nreturn oneModelAgent;')();

test('#11395: every agent whose model this page cannot change is one-model', () => {
  const one = [
    ['Qwen (codex on an Alibaba account)', { runner: 'codex', account: { provider: 'alibaba' } }],
    ['DeepSeek', { runner: 'claude', account: { provider: 'deepseek' } }],
    ['Z.ai GLM', { runner: 'claude', account: { provider: 'glm' } }],
    ['MiniMax', { runner: 'claude', account: { provider: 'minimax' } }],
    ['Kimi', { runner: 'claude', account: { provider: 'kimi' } }],
    ['AWS Bedrock', { runner: 'claude', account: { provider: 'bedrock' } }],
    ['Gemini', { runner: 'gemini' }],
    ['Grok', { runner: 'grok' }],
    ['Antigravity', { runner: 'antigravity' }],
    ['Meta Muse', { runner: 'muse', provider: 'meta' }],
  ];
  for (const [name, a] of one) assert.equal(oneModelAgent(a), true, name + ' would show a model menu with one choice');
});

test('#11395 CONTROL: an agent whose model can change keeps its block', () => {
  const many = [
    ['Claude on a Claude account', { runner: 'claude', provider: 'anthropic', account: { dir: '/h/.claude' } }],
    ['Claude with no account recorded', { runner: 'claude' }],
    ['OpenAI Codex', { runner: 'codex', account: { dir: '/h/.codex' } }],
    ['codex on a DeepSeek account (not a vendor agent: only claude agents run on vendor accounts)', { runner: 'codex', account: { provider: 'deepseek' } }],
  ];
  for (const [name, a] of many) assert.equal(oneModelAgent(a), false, name + ' lost its model block');
  assert.equal(oneModelAgent(null), false, 'no agent: nothing to hide');
});

test('#11395: the model block and both restart lines hide on the one rule', () => {
  assert.match(PAGE, /const oneModel = oneModelAgent\(a\);\n\s*if \(modelStep\) modelStep\.hidden = neverRec \|\| oneModel;/,
    'paintModelPicker no longer hides the block for a one-model agent');
  assert.match(PAGE, /h\.id === 'd-model-restart-hint' && !!a && \(a\.neverRecorded === true \|\| oneModelAgent\(a\)\)/,
    'paintProviderPicker shows the line about changing the model under a one-model agent');
  assert.match(PAGE, /h\.id === 'd-model-restart-hint' && !!CURRENT && \(CURRENT\.neverRecorded === true \|\| oneModelAgent\(CURRENT\)\)/,
    'fillSwitchAccounts shows the line about changing the model under a one-model agent');
  // The one-choice menu is gone, not only hidden: nothing paints "Runs on ..." or "... picks its own model" into it.
  const painter = grab('async function paintModelPicker(');
  assert.doesNotMatch(painter, /picks its own model/, 'the one-choice menu came back in paintModelPicker');
  assert.doesNotMatch(PAGE, /function menuRunsOn\(/, 'menuRunsOn came back with no menu to name');
});
