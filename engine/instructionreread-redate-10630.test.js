'use strict';
/* kosmos#10630 (feedback, 0.8.55): a notice that an agent's instructions changed, when the only change was a date Kosmos
   writes beside a section (the working rules' opening frame, a policy's provenance line), cost the agent a whole turn
   to find nothing. Such a section now reads as unchanged, so no notice names it; a real change still does. The blocks
   are built by the real writers (doctrine.spanBody, policy.blockBody and stackedBody), between the real markers.
   node --test engine/instructionreread-redate-10630.test.js */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-redate-10630-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');
const test = require('node:test');
const assert = require('node:assert/strict');
const ir = require('./instructionreread');
const projects = require('./projects');
const doctrine = require('./doctrine');
const policy = require('./policy');
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const DAY1 = new Date('2026-12-08T15:00:00Z');
const DAY2 = new Date('2026-12-09T15:00:00Z');
const RULES = [{ text: '## Working rules\n\nFinish what you start.' }];
const rulesFile = (frame, rules = RULES) => '# Ida\n\n' + projects.DOCTRINE_START + '\n' + doctrine.spanBody(rules, null, frame) + '\n' + projects.DOCTRINE_END + '\n';
const pol = (savedAt, text = 'Never share customer names.', source = 'pasted') => ({ id: 'p1', name: 'Legal', text, source, savedAt });
const policyFile = (body) => '# Ida\n\n' + projects.POLICY_START + '\n' + body + '\n' + projects.POLICY_END + '\n';
const told = (text, secs) => Object.fromEntries(secs.map((x) => [x, ir.printOf(text, x)]));

test('#10630: the working rules re-dated with the same rules are unchanged; a changed rule is named', () => {
  const before = rulesFile(doctrine.birthLine(DAY1));
  const redated = rulesFile(doctrine.autoLine(DAY2));
  assert.notEqual(redated, before, 'setup: the frame line really moved');
  assert.deepEqual(ir.trueSections(['rules'], redated, told(before, ['rules'])), [], 'a re-dated frame was named');
  const changed = rulesFile(doctrine.autoLine(DAY2), [{ text: '## Working rules\n\nFinish what you start, then say so.' }]);
  assert.deepEqual(ir.trueSections(['rules'], changed, told(before, ['rules'])), ['rules'], 'CONTROL: a changed rule went unnamed');
});

test('#10630: a policy re-saved with the same words (its date moved) is unchanged, in both block shapes; new words are named', () => {
  for (const source of ['pasted', 'https://example.test/policy']) {
    const before = policyFile(policy.blockBody(pol('2026-12-08T10:00:00Z', undefined, source), 'personal'));
    const redated = policyFile(policy.blockBody(pol('2026-12-09T10:00:00Z', undefined, source), 'personal'));
    assert.notEqual(redated, before, 'setup: the provenance date really moved (' + source + ')');
    assert.deepEqual(ir.trueSections(['policy'], redated, told(before, ['policy'])), [], 'a re-dated policy was named (' + source + ')');
    const reworded = policyFile(policy.blockBody(pol('2026-12-09T10:00:00Z', 'Never share customer names or emails.', source), 'personal'));
    assert.deepEqual(ir.trueSections(['policy'], reworded, told(before, ['policy'])), ['policy'], 'CONTROL: new words went unnamed (' + source + ')');
  }
  const two = (d) => policyFile(policy.stackedBody([pol(d), { ...pol(d, 'Be kind.'), id: 'p2', name: 'Tone' }], 'personal'));
  assert.deepEqual(ir.trueSections(['policy'], two('2026-12-09T10:00:00Z'), told(two('2026-12-08T10:00:00Z'), ['policy'])), [], 'stacked: a re-dated policy was named');
});

test('#10630: a date in the policy\'s own words still counts', () => {
  const before = policyFile(policy.blockBody(pol('2026-12-08T10:00:00Z', 'In force from 2026-12-08.'), 'personal'));
  const after = policyFile(policy.blockBody(pol('2026-12-08T10:00:00Z', 'In force from 2027-01-01.'), 'personal'));
  assert.deepEqual(ir.trueSections(['policy'], after, told(before, ['policy'])), ['policy']);
});

test('#10630: a mark an older Kosmos wrote (dates in its print) still matches the same file, and still sees a change', () => {
  const file = rulesFile(doctrine.birthLine(DAY1));
  const old = { rules: ir.printOf(file, 'rules', true) };
  assert.notEqual(old.rules, ir.printOf(file, 'rules'), 'setup: the two prints differ, or this test proves nothing');
  assert.deepEqual(ir.trueSections(['rules'], file, old), [], 'an unchanged file was named after the upgrade');
  const changed = rulesFile(doctrine.birthLine(DAY1), [{ text: '## Working rules\n\nSomething else.' }]);
  assert.deepEqual(ir.trueSections(['rules'], changed, old), ['rules'], 'CONTROL: a change under an old mark went unnamed');
});

/* Review 1: words a person typed into the frame comment, and a provenance-shaped line in the policy's own words, are
   real changes. */
test('#10630 review 1: a person\'s words inside the rules frame comment are named', () => {
  const frame = doctrine.birthLine(DAY1);
  const before = rulesFile(frame);
  const typed = rulesFile(frame.replace(' -->', ' Also: never delete files. -->'));
  assert.deepEqual(ir.trueSections(['rules'], typed, told(before, ['rules'])), ['rules']);
});
test('#10630 review 1: a provenance-shaped line in the policy\'s own words still counts, in both shapes', () => {
  const words = (d) => 'Rules from HR.\nFrom HR, fetched ' + d + '.';
  const one = (d) => policyFile(policy.blockBody(pol('2026-12-08T10:00:00Z', words(d)), 'personal'));
  assert.deepEqual(ir.trueSections(['policy'], one('2027-01-01'), told(one('2026-01-01'), ['policy'])), ['policy'], 'single');
  const two = (d) => policyFile(policy.stackedBody([pol('2026-12-08T10:00:00Z', words(d)), { ...pol('2026-12-08T10:00:00Z', 'Be kind.'), id: 'p2', name: 'Tone' }], 'personal'));
  assert.deepEqual(ir.trueSections(['policy'], two('2027-01-01'), told(two('2026-01-01'), ['policy'])), ['policy'], 'stacked');
});
