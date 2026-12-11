'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10826 (an admin's first day), the page's half of the app items. Lifts the page's real functions and runs them
 * against a small fake page (the repo has no jsdom; the pattern of web.policy-company-5534 and web.membertold-8938):
 *   item 4: AI Policies names the AI providers the company's policy allows, set by the company, instead of
 *           "No policies here yet";
 *   item 5: New agent says the same line under its provider menu, and its untouched default moves off a provider the
 *           list does not allow.
 *
 *   node --test web.adminday-10826.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);
const REGION = SCRIPT.slice(SCRIPT.indexOf('async function paintPolicy'), SCRIPT.indexOf('function polCard(p)'));

function el(tag) {
  return {
    tag, className: '', textContent: '', hidden: false, children: [], attrs: {},
    append(...c) { this.children.push(...c); }, setAttribute(k, v) { this.attrs[k] = v; },
    get text() { return [this.textContent, ...this.children.map((c) => c.text)].join(' '); },
  };
}
async function paint(answer) {
  const box = el('div');
  const document = { createElement: el, getElementById: (id) => (id === 'pol-state' ? box : el('p')) };
  const fetch = async () => ({ json: async () => answer });
  const polCard = (p) => { const c = el('div'); c.className = 'polcard'; c.textContent = 'MINE ' + p.name; return c; };
  const pjSentence = (s) => s;
  const lifted = page.lift(SCRIPT, 'plusOrgIn') + '\n' + page.lift(SCRIPT, 'acctPolicyNoteText') + '\n';
  const run = new Function('document', 'fetch', 'polCard', 'pjSentence', lifted + REGION + '\nreturn paintPolicy();');
  await run(document, fetch, polCard, pjSentence);
  return box;
}
const OPENAI = { names: ['OpenAI'], kind: 'company' };
const cards = (box) => box.children.filter((c) => /polcard/.test(c.className));

test('the lifted pieces exist (a rename here would make every assertion vacuous)', () => {
  assert.ok(REGION.includes('function polProvidersCard'), 'the region holds the providers card');
  assert.ok(REGION.length > 500);
});

test('#10826 item 4: a member whose company set only a provider rule is told the rule, set by the company, not "none"', async () => {
  const box = await paint({ state: 'absent', policies: [], because: null, company: null, providers: OPENAI });
  assert.doesNotMatch(box.text, /No policies here yet/, 'said none while the company rule is in force');
  assert.match(box.children[0].textContent, /^Your company sets which AI providers this Kosmos may use, below\./);
  const c = cards(box);
  assert.equal(c.length, 1);
  assert.match(c[0].className, /polcompany/, 'not drawn as the company\'s read-only entry');
  assert.match(c[0].text, /AI providers/);
  assert.match(c[0].text, /Your company allows only OpenAI for new agents in this Kosmos\./);
  assert.match(c[0].text, /Set by your company in its Kosmos policy\. Only your company can change or remove it\./);
  // CONTROL: no list, no company policy: the old sentence, and no card.
  const none = await paint({ state: 'absent', policies: [], because: null, company: null });
  assert.match(none.text, /No policies here yet/);
  assert.equal(cards(none).length, 0);
});

test('#10826 item 4: beside the company\'s own policy and the person\'s, the rule comes first and is not counted as handed to agents', async () => {
  const company = { name: 'Acme legal', chars: 10, opening: 'Be careful' };
  const saved = await paint({ state: 'saved', policies: [{ id: 'a', name: 'Branding' }], because: null, company, providers: OPENAI });
  assert.deepEqual(cards(saved).map((c) => c.text.includes('AI providers')), [true, false, false]);
  assert.match(saved.children[0].textContent, /all of these/, 'the count is the company policy and the person\'s, two');
  const one = await paint({ state: 'saved', policies: [{ id: 'a', name: 'Branding' }], because: null, company: null, providers: OPENAI });
  assert.match(one.children[0].textContent, /^Every agent gets it;/, 'the provider rule was counted as a policy handed to agents');
  const onlyCompany = await paint({ state: 'absent', policies: [], because: null, company, providers: OPENAI });
  assert.match(onlyCompany.children[0].textContent, /^Every agent gets your company's policy below/);
  assert.equal(cards(onlyCompany).length, 2);
});

test('#10826 item 4: a family\'s rule is said as the family\'s, and a list allowing none says so', async () => {
  const fam = await paint({ state: 'absent', policies: [], company: null, providers: { names: ['OpenAI', 'Anthropic Claude'], kind: 'family' } });
  assert.match(fam.text, /Your family sets which AI providers/);
  assert.match(fam.text, /Your family allows only OpenAI and Anthropic Claude for new agents in this Kosmos\./);
  assert.match(fam.text, /Set by your family in its Kosmos policy/);
  const no = await paint({ state: 'absent', policies: [], company: null, providers: { names: [], kind: 'company' } });
  assert.match(no.text, /Your company allows no AI provider for new agents in this Kosmos\./);
});

test('#10826 item 5: New agent says the rule under its provider menu, and nothing without a list', () => {
  assert.match(HTML, /<\/select>\n\s+<\/div>\n\s+<!-- kosmos#10826 item 5:[^]*?-->\n\s+<p class="fhint" id="create-policy-note" hidden><\/p>/, 'the line sits right under the provider menu');
  const note = { textContent: 'stale', hidden: false };
  const document = { getElementById: (id) => (id === 'create-policy-note' ? note : null) };
  const fn = new Function('document', page.lift(SCRIPT, 'acctPolicyNoteText') + '\n' + page.lift(SCRIPT, 'createPolicyNote') + '\nreturn createPolicyNote;')(document);
  fn({ state: 'absent', policies: [], providers: { names: ['OpenAI'], ids: ['openai'], kind: 'company' } });
  assert.deepEqual(note, { textContent: 'Your company allows only OpenAI for new agents in this Kosmos.', hidden: false });
  fn(null);
  assert.deepEqual(note, { textContent: '', hidden: true });
  fn({ state: 'absent', policies: [] });
  assert.deepEqual(note, { textContent: '', hidden: true }, 'no list, yet a line');
  fn({ state: 'absent', policies: [], providers: { names: ['OpenAI'], ids: ['openai'], kind: 'family' } });
  assert.equal(note.textContent, 'Your family allows only OpenAI for new agents in this Kosmos.');
});

test('#10826 item 5: the untouched default moves to an allowed provider; a deliberate pick is left for create to refuse', () => {
  const at = SCRIPT.indexOf('async function loadCreateExtras');
  const body = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', at));
  assert.ok(body.includes("const polRead = fetch('/api/policy'"), 'the policy read starts with the accounts read');
  assert.ok(!/fetch\(\s*['"]\/api\/org['"]/.test(body), 'New agent reads /api/org, whose GET spends one-time notes');
  assert.ok(body.includes('polRead.then((j) => { if (gen === EXTRAS_GEN) createPolicyNote(j); });'), 'the line is said on its own answer, for this open only');
  assert.ok(body.includes('const pol = await Promise.race([polRead, new Promise((r) => setTimeout(() => r(null), 3000))]);'), 'a slow policy read does not hold a kept form back for long');
  const gate = body.indexOf('if (prov && allowed && !CREATE_PROVIDER_TOUCHED && !allowed.includes(prov.value)) {');
  assert.ok(gate > 0, 'only an untouched default on a provider the list does not allow moves');
  assert.ok(gate > body.indexOf('else if (!hasClaude && !hasOpenai && known)'), 'it runs after every other default, so the move is the last word');
  assert.ok(gate < body.indexOf('if (kept) createKeptRestore(kept);\n  })();'), 'and before a kept form is put back');
  // The move itself, run: enabled allowed options only, one with an account first.
  const move = body.slice(gate, body.indexOf('\n    }\n', gate) + 6);
  assert.ok(move.includes('applyCreateProviderUI();') && move.trimEnd().endsWith('}'), 'premise: the whole move was lifted');
  const run = (value, options, accounts) => {
    const prov = { value, options };
    let applied = 0;
    new Function('prov', 'allowed', 'CREATE_PROVIDER_TOUCHED', 'CREATE_ACCOUNTS', 'acctProvider', 'applyCreateProviderUI', move)(
      prov, ['openai', 'google'], false, accounts, (x) => x.provider, () => { applied += 1; });
    return { value: prov.value, applied };
  };
  const opts = [{ value: 'anthropic', disabled: false }, { value: 'openai', disabled: false }, { value: 'google', disabled: false }];
  assert.deepEqual(run('anthropic', opts, [{ provider: 'google' }]), { value: 'google', applied: 1 }, 'the allowed one with an account first');
  assert.deepEqual(run('anthropic', opts, []), { value: 'openai', applied: 1 }, 'else the first allowed one offered');
  assert.deepEqual(run('openai', opts, []), { value: 'openai', applied: 0 }, 'an allowed default is left alone');
  const picked = { value: 'anthropic', options: opts };
  new Function('prov', 'allowed', 'CREATE_PROVIDER_TOUCHED', 'CREATE_ACCOUNTS', 'acctProvider', 'applyCreateProviderUI', move)(
    picked, ['openai'], true, [], (x) => x.provider, () => { throw new Error('moved a deliberate pick'); });
  assert.equal(picked.value, 'anthropic', 'a deliberate pick is left for create to refuse');
  assert.deepEqual(run('anthropic', [opts[0], { value: 'openai', disabled: true }], []), { value: 'anthropic', applied: 0 }, 'nothing allowed is offered: left for create to say why');
});
