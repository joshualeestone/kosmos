'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11102: the marketplace's work-flow lane speaks to the reader, so the catalogue's
 * "the person approves" reads "you approve". Two functions in the page do it:
 * marketYouVerb (the word after "the person") and marketFlowSplit (one focus line to one
 * step). Until now only the browser check reached them, through a stubbed team. These run
 * the page's own functions on the words the catalogue uses and on the ones it might.
 *
 * The functions are EXTRACTED AND RUN, not matched, the way web.open-sentence-1199.test.js
 * does it: a regex over the page can say a function is there and learn nothing about it.
 *
 *   node --test web.market-flow-11102.test.js   (from the repo root)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = fs.readFileSync(process.env.PLUS_PAGE || path.join(__dirname, 'web', 'index.html'), 'utf8');

function pageFn(name) {
  const m = PAGE.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' is gone from the page');
  return m[0];
}
// marketFlowSplit calls marketYouVerb, so both are evaluated in one scope.
// eslint-disable-next-line no-new-func
const fns = new Function(pageFn('marketYouVerb') + '\n' + pageFn('marketFlowSplit') + '\nreturn { marketYouVerb, marketFlowSplit };')();

test('a verb after "the person" takes the form that follows "you", listed or not', () => {
  const f = fns.marketYouVerb;
  const cases = {
    approves: 'approve', signs: 'sign', reads: 'read', pays: 'pay', sees: 'see', agrees: 'agree', uses: 'use',
    chooses: 'choose', closes: 'close', replies: 'reply', carries: 'carry', publishes: 'publish', watches: 'watch',
    passes: 'pass', fixes: 'fix', buzzes: 'buzz', goes: 'go', does: 'do', dies: 'die', lies: 'lie',
    // Irregular, and listed for that reason.
    is: 'are', was: 'were', has: 'have',
  };
  for (const [w, want] of Object.entries(cases)) assert.equal(f(w), want, w);
  // A verb no list has ever named still reads right: this is the point of the rule.
  assert.equal(f('countersigns'), 'countersign');
  assert.equal(f('reconciles'), 'reconcile');
  // The case of the word is kept.
  assert.equal(f('Approves'), 'Approve');
});

test('a word after "the person" that is not a third-person verb is left as it is', () => {
  const f = fns.marketYouVerb;
  for (const w of ['always', 'sometimes', 'perhaps', 'its', 'as', 'his', 'yes', 'news', 'who', 'in', 'named', 'can', 'will', 'should', 'thus', 'this', 'less']) assert.equal(f(w), w, w);
});

test('a focus line reads to the reader, with its verb, its capital and nothing else changed', () => {
  const h = (line) => fns.marketFlowSplit(line).head;
  assert.equal(h('Drafts each entry for the person to approve.'), 'Drafts each entry for you to approve');
  assert.equal(h('Waits until the person approves it.'), 'Waits until you approve it');
  assert.equal(h('The person signs each one.'), 'You sign each one');
  assert.equal(h('Holds it until the person countersigns.'), 'Holds it until you countersign');
  assert.equal(h("Saves it to the person's folder."), 'Saves it to your folder');
  assert.equal(h('Routes it to the person you name.'), 'Routes it to whoever you name');
  // "The person" as an object: the word after it is not its verb, and stays as it is.
  assert.equal(h('Gives the person its first draft.'), 'Gives you its first draft');
  assert.equal(h('Hands it to the person as a draft.'), 'Hands it to you as a draft');
  assert.equal(h('Sends it to the person then files it.'), 'Sends it to you then files it');
  // An adverb between "the person" and the verb is stepped over.
  assert.equal(h('The person always reviews it first.'), 'You always review it first');
  assert.equal(h('Waits while the person still checks it.'), 'Waits while you still check it');
  // A whole word only: "the personal" and "the persona" are not "the person".
  assert.equal(h('Files the personal budget.'), 'Files the personal budget');
  assert.equal(h('Writes in the persona you chose.'), 'Writes in the persona you chose');
});

test('a step is one sentence, and a cut never ends on a joining word', () => {
  const r = fns.marketFlowSplit('Matches each payment to its invoice. Then lists what is left.');
  assert.equal(r.head, 'Matches each payment to its invoice…');
  const long = fns.marketFlowSplit('Reads every statement line and every invoice and every credit note and every refund it is given and every adjustment in the period');
  assert.ok(long.head.endsWith('…') && long.head.length <= 101, long.head);
  assert.ok(!/\s(and|or|the|of|to)…$/.test(long.head), long.head);
  assert.equal(fns.marketFlowSplit('Checks each timesheet').head, 'Checks each timesheet');
});
