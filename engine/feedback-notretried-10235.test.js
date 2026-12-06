'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10235: a daily report listed three fixed items as still present, copied from its previous report without
 * trying them again, and that reopened a closed card. The daily ask now tells the reporter to put such items under
 * "## Not retried on <version>", and triage keeps that section apart from the candidates.
 *
 *   node --test engine/feedback-notretried-10235.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-notretried-'));   // before the store is read
const test = require('node:test');
const assert = require('node:assert/strict');
const t = require('./feedback-triage');
// kosmos#10235: the parser triage calls is parseSections; these tests read only the item texts.
const parseItems = (body) => t.parseSections(body).map((x) => x.text);

const FIXED = 'The export button crashes the board every time a project has more than a hundred files.';
const NEW = 'Saving a task with an emoji in its title fails with an error every time.';
const body = (heading) => [
  '## What bugs did you hit today?',
  '- ' + NEW,
  '',
  heading,
  '- ' + FIXED,
].join('\n');
const report = (b) => ({ date: '2026-12-06', body: b, version: '0.8.50', platform: 'mac' });

test('#10235 an item under "Not retried on <version>" is listed apart, never as a candidate', () => {
  const r = t.triage([report(body('## Not retried on 0.8.50'))]);
  assert.deepEqual(r.candidates.map((c) => c.text), [NEW]);
  assert.deepEqual(r.notRetried.map((n) => n.text), [FIXED]);
  assert.equal(r.notRetried[0].on, t.versionLabel(report('')), 'the version it was carried on is kept');
  assert.equal(r.summary.notRetried, 1);
  assert.equal(r.summary.items, 1, 'a carried item is not counted as raised again');
  // Control, same items: under any other heading it is a candidate, so the heading is what moved it.
  const plain = t.triage([report(body('## Is anything broken?'))]);
  assert.deepEqual(plain.candidates.map((c) => c.text).sort(), [FIXED, NEW].sort());
  assert.equal(plain.notRetried.length, 0);
});

test('#10235 the heading is matched in the spellings a reporter writes, and a later heading ends the section', () => {
  for (const h of ['## Not retried on 0.8.50', '### not re-tried (0.8.50)', '## **Not tried again** on 0.8.51', '# Not retried',
    // the shapes a reporter copies: `kosmos version`'s own output, the product name, a platform, the unfilled placeholder
    '## Not retried on 0.8.50 (build 1a2b3c4d5e)', '## Not retried on Kosmos 0.8.50', '## Not retried on 0.8.50 (mac)',
    '## Not retried on <version>', '## Not retried on 0.8.50 (build 1a2b3c4d5e-dirty)']) {
    assert.equal(t.triage([report(body(h))]).notRetried.length, 1, h);
  }
  for (const h of ['## Retried on 0.8.50: still broken', '## Notes', '## Not fixed yet', '## Not retried, still broken on 0.8.50',
    '## Not tried again but confirmed still failing', '## Not retried on 0.8.50 (still broken)', '## Not retried on v0.8.50-still-broken', '## Not retried on 0.broken']) {
    assert.equal(t.triage([report(body(h))]).notRetried.length, 0, 'not the not-retried heading: ' + h);
  }
  const after = t.triage([report(body('## Not retried on 0.8.50') + '\n\n## Is anything broken?\n- ' + NEW.replace('emoji', 'accent'))]);
  assert.equal(after.notRetried.length, 1);
  assert.equal(after.summary.items, 2, 'the item under the next heading is an ordinary item again');
});

test('#10235 the digest names the carried items in their own section, and has none when there are none', () => {
  const d = t.renderDigest(t.triage([report(body('## Not retried on 0.8.50'))]), {});
  assert.match(d, /## Carried from an earlier report, not retried \(1\)\nThe reporter says these were not tried again[^\n]*Read them too[^\n]*\n- The export button crashes/);
  assert.match(d, /; and 1 carried, not retried \(not among the items\)\./);
  const none = t.renderDigest(t.triage([report(body('## Is anything broken?'))]), {});
  assert.doesNotMatch(none, /not retried/i);
});

test('#10235 the daily ask names the heading triage reads, so the two cannot drift apart', () => {
  const ask = require('./feedbacknudge').nudgeText();
  const m = ask.match(/`(## Not retried on <version>)`/);
  assert.ok(m, 'the daily ask no longer names the not-retried heading');
  const written = m[1].replace('<version>', '0.8.50');
  assert.equal(t.triage([report(body(written))]).notRetried.length, 1, 'triage does not read the heading the ask gives');
  // The example the ask spells out, and the heading built from what `kosmos version` prints (install/kosmos cmd_version).
  const example = ask.match(/such as `(## Not retried on [^`]+)`/);
  assert.ok(example, 'the ask no longer gives an example heading');
  assert.equal(t.triage([report(body(example[1]))]).notRetried.length, 1, 'triage does not read the ask\'s own example');
});

test('#10235 a note added later, or a closing paragraph, after the section is an ordinary item again', () => {
  const fb = require('./feedback');
  assert.ok(fb.dir().startsWith(process.env.AGENT_WORKFORCE_DATA), 'CONTROL: the store is the throwaway folder');
  const DAY = '2026-12-06';
  const LATER = 'Pasting an image into a chat now freezes the composer until the page is reloaded.';
  fb.write(body('## Not retried on 0.8.50'), { from: 'mara', date: DAY });
  const r = fb.note('mara', LATER, DAY, Date.UTC(2026, 11, 6, 20, 0));
  assert.ok(r && r.ok !== false, 'the note was not added: ' + JSON.stringify(r));
  const written = fs.readFileSync(fb.pathFor(DAY), 'utf8');
  assert.match(written, /Added later \(/, 'CONTROL: the note is marked as the board writes it');
  const t1 = t.triage([{ date: DAY, body: written }]);
  assert.deepEqual(t1.notRetried.map((n) => n.text), [FIXED], 'the note was swallowed into the not-retried section');
  assert.ok(t1.candidates.some((c) => c.text.includes('freezes the composer')), 'the note added later is a candidate');
  // A bare closing paragraph after the section is ordinary too.
  const closing = body('## Not retried on 0.8.50') + '\n\nEverything else worked, but the settings page now crashes on save every time.';
  const t2 = t.triage([report(closing)]);
  assert.equal(t2.notRetried.length, 1);
  assert.ok(t2.candidates.some((c) => c.text.includes('crashes on save')), 'a closing paragraph was swallowed');
});

test('#10235 an intro line under the heading is an ordinary item and leaves the section\'s bullets carried', () => {
  const INTRO = 'These were copied from yesterday and the cache page now crashes when it opens.';
  const r = t.triage([report(body('## Not retried on 0.8.50\n' + INTRO))]);
  assert.deepEqual(r.notRetried.map((n) => n.text), [FIXED], 'the intro line ended the section before its bullets');
  assert.ok(r.candidates.some((c) => c.text === INTRO), 'the intro line was carried: it must stay an ordinary item');
});

test('#10235 nothing new hides inside a carried item: a plain line or a sub-point under one is an ordinary item', () => {
  const NEWLINE = 'Also new today: saving settings crashes the app every time on this version.';
  const folded = t.triage([report(body('## Not retried on 0.8.50') + '\n' + NEWLINE)]);
  assert.deepEqual(folded.notRetried.map((n) => n.text), [FIXED]);
  assert.ok(folded.candidates.some((c) => c.text === NEWLINE), 'a plain line under a carried item was carried with it');
  const sub = t.triage([report(body('## Not retried on 0.8.50') + '\n  - ' + NEWLINE + '\n- The second carried item still shows an old warning banner on start.')]);
  assert.deepEqual(sub.notRetried.map((n) => n.text), [FIXED, 'The second carried item still shows an old warning banner on start.']);
  assert.ok(sub.candidates.some((c) => c.text === NEWLINE), 'a sub-point under a carried item was carried with it');
  // A plain line after a sub-point of a carried item ends the section too, and stands alone.
  const afterSub = t.triage([report(body('## Not retried on 0.8.50') + '\n  - a sub-point of the old item\n' + NEWLINE
    + '\n- The second carried item still shows an old warning banner on start.')]);
  assert.deepEqual(afterSub.notRetried.map((n) => n.text), [FIXED], 'the section stayed open after a plain line');
  assert.ok(afterSub.candidates.some((c) => c.text === NEWLINE), 'the plain line was folded into the sub-point');
  // An indented wrap is the carried bullet's own text: it folds in, and the bullets after it stay carried.
  const SECOND = 'The second carried item still shows an old warning banner on start.';
  const wrapped = t.triage([report('## Not retried on 0.8.50\n- The export button crashes the board every time a project\n  has more than a hundred files.\n- ' + SECOND)]);
  assert.deepEqual(wrapped.notRetried.map((n) => n.text), [FIXED, SECOND], 'an indented wrap broke the section');
  assert.equal(wrapped.summary.items, 0);
  // Control: outside the section, a sub-point still folds into its parent as it always has.
  assert.deepEqual(parseItems('- parent item\n  - its sub-point'), ['parent item its sub-point']);
});

test('#10235 a note added later ends the section even before its first bullet', () => {
  const NOTE = 'Pasting an image into a chat now freezes the composer until the page is reloaded.';
  const r = t.triage([report('## Not retried on 0.8.50\nThese came from yesterday.\nAdded later (2026-12-06 20:00 UTC):\n- ' + NOTE)]);
  assert.equal(r.notRetried.length, 0, 'the note was carried');
  assert.ok(r.candidates.some((c) => c.text === NOTE), 'the note added later is a candidate');
});

test('#10235 the #admin post counts the carried items, so a day of them never reads as empty', () => {
  const s = t.adminSummary([report(body('## Not retried on 0.8.50'))], '', '');
  assert.match(String(s.text || s), /1 carried from an earlier report, not retried/);
});
