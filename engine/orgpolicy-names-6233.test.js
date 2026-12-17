'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #6233 (found in the #5622 Enterprise run): a company policy refusal names the provider as the screen does
 * ("OpenAI", "Google Gemini (API key)"), never by its internal id ('openai', 'google'), and an id it does not know never
 * reads as another vendor.
 *   node --test engine/orgpolicy-names-6233.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const orgpolicy = require('./orgpolicy');

// Every provider id a policy can name, with the name the screen's provider menus show for it.
const NOT_ON_PAGE_YET = Object.freeze({});   // empty since kosmos#9760 piece 1b put Bedrock on the page
const SCREEN = {
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI (ChatGPT)',   // #10831
  google: 'Google Gemini (API key)',
  antigravity: 'Google Gemini (Google subscription)',
  xai: 'xAI Grok',
  meta: 'Meta Muse',
  alibaba: 'Alibaba Qwen',
  deepseek: 'DeepSeek',   // #7206: the create menu's row (web/index.html)
  glm: 'Z.ai GLM',   // #7206 slice 2a: the menus' coming-soon row
  minimax: 'MiniMax',   // #7206 slice 3
  kimi: 'Kimi',   // #9793
  bedrock: 'AWS Bedrock',   // #9760
};

/* A policy that allows another provider than `id` (the provider-not-allowed sentence). */
const policyAgainst = (id) => ({ providers_allowed: [id === 'anthropic' ? 'openai' : 'anthropic'] });
/* A policy that allows `id` with a list of models on it (the two model sentences). */
const policyModels = (id) => ({ providers_allowed: [id], models_allowed: { [id]: ['only-this-one'] } });

test('#6233: every refusal names the provider as the screen does, never by its id', () => {
  for (const [id, name] of Object.entries(SCREEN)) {
    const sentences = [
      orgpolicy.allows({ provider: id, model: 'm' }, policyAgainst(id)).because,
      orgpolicy.allows({ provider: id }, policyModels(id)).because,
      orgpolicy.allows({ provider: id, model: 'another-model' }, policyModels(id)).because,
    ];
    for (const s of sentences) {
      assert.equal(typeof s, 'string', 'CONTROL: ' + id + ' was not refused, so this proves nothing');
      assert.ok(s.includes(name), id + ': the refusal does not say ' + JSON.stringify(name) + ': ' + s);
      assert.doesNotMatch(s, new RegExp('\\b' + id + '\\b'), id + ': the refusal prints the internal id: ' + s);
    }
  }
});

test('#6233: an id the names do not know reads "this provider", never another vendor', () => {
  for (const id of ['moonshot', 'some-new-vendor', '', undefined]) {
    const s = orgpolicy.allows({ provider: id, model: 'm' }, { providers_allowed: ['anthropic'] }).because;
    assert.match(s, /does not allow this provider for new agents/, 'unknown id ' + String(id) + ': ' + s);
    for (const name of Object.values(SCREEN)) assert.ok(!s.includes(name), 'unknown id ' + String(id) + ' was refused as ' + name);
  }
  // The inherited key of a plain object is not a provider name either.
  assert.match(orgpolicy.allows({ provider: 'toString' }, { providers_allowed: ['anthropic'] }).because, /this provider/);
});

test('#6233: the names are the provider menus\' own words (a rename on either side reds here)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const optionText = (value) => [...html.matchAll(new RegExp('<option value="' + value + '"[^>]*>([^<]*)', 'g'))].map((m) => m[1]);
  // The Add a provider menu says "Anthropic Claude" on its 'claude' row; the create menu's 'anthropic' row says "Anthropic / Claude".
  const menuValue = { anthropic: 'claude' };
  // Exact, except a row the menu marks as not yet available ("Meta Muse \u00b7 coming soon").
  const soon = (t, name) => t.startsWith(name + ' &middot; ') || t.startsWith(name + ' \u00b7 ');
  for (const [id, name] of Object.entries(SCREEN)) {
    const texts = optionText(menuValue[id] || id);
    /* #9760: AWS Bedrock is built dark in the engine first; its menu rows come with its page slice (piece 1b). This
       exemption reds the moment a row appears, so it cannot outlive that slice. */
    if (NOT_ON_PAGE_YET[id]) { assert.equal(texts.length, 0, id + ' now has a menu row: remove it from NOT_ON_PAGE_YET (' + NOT_ON_PAGE_YET[id] + ')'); continue; }
    assert.ok(texts.length > 0, 'CONTROL: no <option value="' + (menuValue[id] || id) + '"> in web/index.html');
    assert.ok(texts.some((t) => t === name || soon(t, name)), id + ': no provider menu row reads ' + JSON.stringify(name) + ' (it has ' + JSON.stringify(texts) + ')');
  }
});

test('#6233: every provider the board accepts for a new agent has a name (a new provider cannot fall to "this provider")', () => {
  const src = fs.readFileSync(path.join(__dirname, 'create.js'), 'utf8');
  // createAgentInner's accept test: every id it names, compared either way (provider !== 'x' / provider === 'x').
  const at = src.indexOf("const steps = [];\n  if (provider !== 'anthropic'");
  assert.ok(at >= 0, 'CONTROL: createAgentInner\'s provider accept test moved; find the new list');
  const block = src.slice(at, src.indexOf('{', src.indexOf(')) {', at)));
  const ids = [...new Set([...block.matchAll(/provider [!=]== '([a-z0-9-]+)'/g)].map((m) => m[1]))];
  assert.ok(ids.length >= 7, 'CONTROL: only ' + ids.length + ' provider ids read from the accept test: ' + ids.join(', '));
  // #7206: a vendor is accepted through its table (anthropiccompat VENDORS), not a literal in the test above.
  for (const v of Object.keys(require('./anthropiccompat').VENDORS)) if (!ids.includes(v)) ids.push(v);
  for (const id of ids) {
    assert.notEqual(orgpolicy.providerName(id), 'this provider', id + ' is accepted for a new agent but its policy refusal would say "this provider"');
    assert.equal(orgpolicy.providerName(id), SCREEN[id], id + ': the name differs from the one this test checks against the menus');
  }
});
