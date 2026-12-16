'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * Smart triage for the daily product-feedback reports (kosmos#2246). The module
 * is pure -- it takes reports and open-card titles as arguments and returns a
 * draft digest -- so these tests need no disk or network sandbox.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const triage = require('./feedback-triage');
// kosmos#10235: the parser triage calls is parseSections; these tests read only the item texts.
const parseItems = (body) => triage.parseSections(body).map((x) => x.text);

test('parseItems splits a real report shape into items, dropping headings and folding continuations', () => {
  const body = [
    '## What did not work',
    '',
    '- The create form hangs when I pick GPT and there is no key saved.',
    '- Model picker showed snapshots twice',
    '  extra detail on the second line about the duplicate rows',
    '',
    'The dock icon is easy to lose among other apps.',
    '',
    '### Suggestions',
    '* Add a confirm before the big download',
  ].join('\n');
  const items = parseItems(body);
  assert.equal(items.length, 4, 'expected 4 items (2 bullets, 1 paragraph, 1 suggestion), got ' + JSON.stringify(items));
  assert.match(items[0], /create form hangs/);
  // The wrapped continuation folded into the bullet it belongs to.
  assert.match(items[1], /snapshots twice extra detail on the second line/);
  assert.match(items[2], /dock icon is easy to lose/);
  assert.match(items[3], /confirm before the big download/);
  // No heading text leaked in as an item.
  assert.ok(!items.some((i) => /^What did not work$/i.test(i) || /^Suggestions$/i.test(i)));
});

test('parseItems folds a bullet only when it is MORE indented than the current item, not by an absolute depth', () => {
  // A whole list that happens to be indented (every bullet at 4 spaces) must
  // stay N items, not collapse into one with the rest folded in.
  const indentedList = [
    '    - first indented point',
    '    - second indented point',
    '    - third indented point',
  ].join('\n');
  assert.equal(parseItems(indentedList).length, 3, 'a uniformly-indented list collapsed into one item');

  // A genuine sub-bullet (more indented than its parent) folds into the parent.
  const nested = [
    '- parent point about the export',
    '    - a detail under the parent',
    '- second top-level point',
  ].join('\n');
  const items = parseItems(nested);
  assert.equal(items.length, 2, 'a nested sub-bullet should fold into its parent, leaving 2 items');
  assert.match(items[0], /parent point about the export a detail under the parent/);
});

test('classify scores an actionable specific high and pure sentiment as noise', () => {
  const actionable = triage.classify('The create form hangs when I pick GPT and no key is saved');
  assert.ok(actionable.score >= 1, 'an actionable bug report should clear the bar: ' + JSON.stringify(actionable));
  assert.ok(actionable.reasons.some((r) => /change or fix/.test(r)));

  const sentiment = triage.classify('I really love this, it is great and awesome');
  assert.equal(sentiment.score, 0, 'pure sentiment must be below the bar');
  assert.ok(sentiment.reasons.some((r) => /sentiment/.test(r)));

  const fragment = triage.classify('nice');
  assert.equal(fragment.score, 0, 'a one-word fragment is noise');
  assert.ok(fragment.reasons.some((r) => /too short/.test(r)));

  // A visual/layout bug is a real report even without the classic error words.
  const visual = triage.classify('the export button label overlaps the icon');
  assert.ok(visual.score >= 1, 'a layout bug (overlaps) should clear the bar, not land in noise: ' + JSON.stringify(visual));
});

test('similar phrasings of one issue cluster together; unrelated ones do not', () => {
  const a = 'the model picker shows the same model twice as duplicate rows';
  const b = 'model picker is showing duplicate rows for the same model twice';
  const c = 'the dock icon is hard to find among other applications';
  assert.ok(triage.similarity(a, b) >= 0.6, 'two phrasings of the duplicate-rows issue should be similar: ' + triage.similarity(a, b));
  assert.ok(triage.similarity(a, c) < 0.3, 'unrelated items should not be similar: ' + triage.similarity(a, c));

  const entries = [{ text: a, date: '2026-09-01' }, { text: b, date: '2026-09-02' }, { text: c, date: '2026-09-02' }];
  const clusters = triage.groupDuplicates(entries, 0.6);
  assert.equal(clusters.length, 2, 'the two duplicate-rows items should collapse to one cluster, leaving 2 total');
});

test('groupDuplicates is true single-linkage: a transitive chain clusters regardless of input order', () => {
  // A~B and B~C but A!~C (B is the bridge). A forward-only pass leaves C in its
  // own cluster when the input arrives as [A,C,B], because C is only compared
  // to A. True single-linkage must give ONE cluster in either order.
  const A = 'export button missing its label';
  const B = 'export button label overlaps the icon';
  const C = 'the icon overlaps the timestamp';
  assert.ok(triage.similarity(A, B) >= 0.3 && triage.similarity(B, C) >= 0.3, 'chain links must hold');
  assert.ok(triage.similarity(A, C) < 0.3, 'the chain ends must NOT be directly similar, or the test is not testing single-linkage');
  const mk = (arr) => arr.map((t, i) => ({ text: t, date: '2026-09-0' + (i + 1) }));
  assert.equal(triage.groupDuplicates(mk([A, B, C]), 0.3).length, 1, '[A,B,C] should be one cluster');
  assert.equal(triage.groupDuplicates(mk([A, C, B]), 0.3).length, 1, '[A,C,B] must ALSO be one cluster (order-independence)');
});

test('matchOpenCard flags a duplicate of an open card and passes a novel item', () => {
  const cards = ['Model picker shows duplicate model rows for snapshots', 'Install copy for the Dock'];
  const dup = triage.matchOpenCard('the model picker is showing duplicate rows for a model', cards, 0.4);
  assert.ok(dup && /duplicate model rows/.test(dup.title), 'a near-duplicate of an open card should be flagged: ' + JSON.stringify(dup));

  const novel = triage.matchOpenCard('the create form hangs when I pick GPT with no key', cards, 0.4);
  assert.equal(novel, null, 'a novel item must not be flagged against an unrelated card');
});

test('triage end-to-end splits candidates, open-card duplicates, and noise, and ranks recurring first', () => {
  const reports = [
    { date: '2026-09-01', body: [
      '- The create form hangs when I pick GPT and there is no key saved.',
      '- Model picker shows the same model twice as duplicate rows.',
      '- Love it, works great!',
    ].join('\n') },
    { date: '2026-09-02', body: [
      '- Model picker is showing duplicate rows for the same model twice.',
      '- The dock icon is easy to lose among other apps.',
    ].join('\n') },
  ];
  const openCards = ['The dock icon is easy to lose among other applications'];
  const r = triage.triage(reports, { openCards, cardThreshold: 0.4 });

  // The recurring duplicate-rows issue is the top candidate (raised twice).
  assert.ok(r.candidates.length >= 2, 'expected the hang and the duplicate-rows candidates: ' + JSON.stringify(r.summary));
  assert.match(r.candidates[0].text, /duplicate rows/, 'the twice-raised issue should rank first');
  assert.equal(r.candidates[0].count, 2, 'the duplicate-rows issue was raised in both reports');
  assert.deepEqual(r.candidates[0].dates, ['2026-09-01', '2026-09-02']);

  // The dock item resembles an open card, so it is flagged, not a fresh candidate.
  assert.equal(r.duplicatesOfOpenCards.length, 1, 'the dock item should be flagged as an open-card duplicate');
  assert.match(r.duplicatesOfOpenCards[0].matchesCard.title, /dock icon/);
  assert.ok(!r.candidates.some((c) => /dock icon/.test(c.text)), 'an open-card duplicate must not also be a fresh candidate');

  // The sentiment line is noise, and nothing about a card was created.
  assert.ok(r.noise.some((n) => /love it/i.test(n.text)), 'the sentiment line should be noise');
  assert.equal(r.summary.reports, 2);
});

test('renderDigest states plainly that no card was opened and lists the candidate', () => {
  const r = triage.triage([{ date: '2026-09-01', body: '- The create form hangs when I pick GPT with no key saved.' }], {});
  const md = triage.renderDigest(r, { range: '2026-09-01' });
  assert.match(md, /No card was opened and nothing was changed/);
  assert.match(md, /Candidates for review/);
  assert.match(md, /create form hangs/);
});

test('the module has no card-creation surface -- triage cannot open a card by construction', () => {
  // A structural guard against scope creep: the safeguard is that nothing here
  // can write to GitHub. If a future edit adds such a method, this test fails
  // and forces a deliberate decision.
  // Anchored to the start of the name so an ACTION verb (createCard, openCard,
  // fileCard, postCard, submitCard, writeIssue) is caught while a read-only
  // matcher like matchOpenCard is not (its "Open" is a noun, not the verb).
  const surface = Object.keys(triage);
  const writeVerbs = surface.filter((k) => /^(create|open|file|post|submit|write|issue)/i.test(k));
  assert.deepEqual(writeVerbs, [], 'feedback-triage must expose no card-writing verb, found: ' + writeVerbs.join(', '));
});

/* kosmos#4415: measured on the 39 live reports (2026-09-28), the digest's top "candidate" was "Nothing appears broken
   in the interactions checked", raised 7 times: a clean report, flagged for the word "broken". */
test('#4415: a negated action word is not an action; a report that nothing went wrong is below the bar', () => {
  const t = require('./feedback-triage');
  for (const clean of ['Nothing appears broken in the interactions checked.', 'No errors today in any of the flows I ran.',
    'Everything worked as expected across the three rooms.', 'The update ran without any issues on this Mac.',
    'The queue is completely idle and ready for work rather than stuck or blocked.']) {
    assert.equal(t.classify(clean).score, 0, clean + ' scored as a candidate');
  }
  assert.ok(t.classify('The room scroll is broken: it lands higher up on every return.').score > 0, 'control: a real report still scores');
});

test('#4415: a negation reaches only within its own clause, and a negated word is neutral, not proof of a clean report', () => {
  const t = require('./feedback-triage');
  /* Each problem word must COUNT, not merely leave the item a candidate by its length: "score > 0" alone passed with
     the clause rule removed, because a long neutral item still earns the detail point. */
  for (const [bug, word] of [['Update never finishes, stuck forever on the progress bar.', 'stuck'],
    ['Kosmos quit without saving and I lost my draft.', 'lost'],
    ['No response from the agent, stuck on thinking for ten minutes.', 'stuck'],
    ['Nothing loads: the Files panel is broken on a fresh install.', 'broken']]) {
    assert.match(t.classify(bug).reasons.join(' | '), new RegExp('names something to change or fix \\([^)]*\\b' + word + '\\b'),
      bug + ': the negation reached across a clause, so "' + word + '" did not count');
  }
  const reasons = (s) => t.classify(s).reasons.join(' | ');
  // The reach, exactly: normalize keeps every word, so `stuck` is 4 words after `never` here (inside the reach) ...
  assert.doesNotMatch(reasons('never alpha bravo charlie stuck in the build queue today'), /\(stuck/, 'a negation 4 words back did not reach');
  // ... and 5 words after it here (outside the reach).
  assert.match(reasons('never alpha bravo charlie delta stuck in the build queue today'), /\(stuck/, 'a negation 5 words back still reached');
  assert.doesNotMatch(reasons('The build never alpha bravo charlie stuck, and that is all.'), /reports that nothing was wrong/,
    'a negated word alone made the item clean');
});

test('#4415: the report form\'s own questions are not items, matched exactly, and a real question still scores', () => {
  const t = require('./feedback-triage');
  // kosmos#8735 slice 3: the questions live in the board's daily ask (feedbacknudge.nudgeText), their one copy.
  const flat = require('./feedbacknudge').nudgeText().replace(/\s+/g, ' ');
  for (const q of t.FORM_QUESTIONS) {
    assert.ok(flat.includes(q.replace(/\?$/, '')), 'FORM_QUESTIONS has drifted from the daily ask (feedbacknudge.nudgeText): ' + q);
    assert.equal(t.classify(q).score, 0, q);
  }
  assert.equal(t.classify('What bugs did you hit today, or what did your user ask').score, 0, 'the first line of a wrapped question');
  assert.ok(t.classify('Why does the export crash every time on a large project?').score > 0, 'control: a real question is a report');
  assert.equal(t.classify('What would make it better:').score, 0, 'an agent\'s own heading, in its own words');
  assert.ok(t.classify('Export fails with this error:').score > 0, 'control: a lead-in with a problem word is a report');
  assert.ok(t.classify('Is anything broken? Yes: the export crashes every time on a large project.').score > 0,
    'control: a question followed by its answer is an answer');
});

test('#9949: a negative answer to "is anything wrong?" after the problem word is below the bar; any other answer is kept', () => {
  const t = require('./feedback-triage');
  // Each of these cleared the bar before #9949, as "names something to change or fix".
  const below = [
    'Is anything broken? No.', '**Is anything broken?** No.', 'Is anything broken? Nothing that I hit today.',
    'Broken: nothing today.', 'Any errors? None so far.', 'Errors hit today: none.', 'Did you hit any errors today? No.',
    'What broke today? Nothing.', 'Is anything broken or wrong? No.', 'Have you seen any crashes? No.',
    'Any errors? None. Any crashes? No.', 'Is anything broken? No. All good.', 'Is anything broken? No, everything is fine. Thanks!',
    'Is anything broken? No, everything works. Any errors? None.', 'Today. Is anything broken? No.', 'Any errors? None that I could find.',
  ];
  for (const l of below) {
    const c = t.classify(l);
    assert.equal(c.score, 0, 'a nothing-is-broken line cleared the bar: ' + JSON.stringify(l) + ' => ' + c.reasons.join(' | '));
  }
  const kept = [
    // Mixed: nothing broke, then a real gap, in a problem word or in words the tool does not know.
    'Is anything broken? No, but the settings page is slow to open.',
    'Broken: nothing today, but the export button is missing on the phone.',
    'Is anything broken? No. The board is sluggish after an hour of use.',
    'Any issues? No. Settings page loads slowly on the phone.',
    'Problems: none so far, though the sync is flaky.',
    'Bugs: none today. The export to PDF cuts off the last page.',
    'Anything wrong? No. Would love a way to pin a project to the top of the list.',
    'Anything wrong? Nothing, the agent froze and I had to restart it.',
    'What is wrong? Nothing, it just takes forever to load the board.',
    // The answer is not "nothing went wrong".
    'Broken: nothing works after the update.',
    'Broken: nothing on the settings page responds.',
    'Is anything broken? Yes: the export crashes every time on a large project.',
    // The question asks whether something works or was fixed, so "No" is the problem.
    'Is the crash fixed? No.', 'Did the crash fix land? No.', 'Is the stuck task resolved yet? No.',
    'Can I add a provider? No.', 'Any way to add a provider? None.',
    // The label names the problem; the answer describes it.
    'Upload broken: nothing in the logs.', 'Export crashes: nothing in the console.',
    'Agent stuck: nothing on screen for ten minutes.', 'Export still failing: no.',
    'Why does export crash? No idea, it just does.',
    // A negative statement after the answer in plain words, a second question answered no, or a script the tool cannot read.
    'Any errors? None, nothing works.', 'Is anything broken? No. Nothing works.', 'Any errors? None. Nothing worked today.',
    'Is anything broken? No. Not good.', 'Is anything broken? No. Not everything works.', 'Any errors? None. Not all good.',
    'Is anything broken? No. Everything ok? No.', 'Any crashes? No. Fine? No.', 'Any errors? None. \u540c\u6b65\u5f88\u6162',
    // The same words after the answer, outside a "that I/we ..." clause, and a cause question with other verbs.
    'Is anything broken? No. We hit that.', 'Any errors? No. I hit that today.', 'Anything broken? No, i saw that.',
    'Did you hit what went wrong? No.', 'Have you run into what is wrong? No.',
    // Words before the question that may be the report itself.
    'We hit that. Is anything broken? No.', 'I found that. Any errors? None.',
    // After "nothing", the rest of its clause is governed by it: these say everything is broken.
    'Is anything broken? Nothing that I saw works.', 'What broke? Nothing that I hit worked.', 'Is anything broken? Nothing so far that works.',
    // A question asking for the cause: its "No" is the problem.
    'Did you find what went wrong? No.', 'Do you see what is wrong? No.', 'Have you found what is wrong? No.',
    // A sentence BEFORE the question, in words the tool does not know.
    'How are tasks going? Slowly, the board takes a minute to load. Is anything broken? No.',
    'The board is sluggish after an hour. Is anything broken? No.', 'Would be nice to have dark mode. Is anything broken? No.',
    'Tasks are going well, though the sync is flaky on the phone. Is anything broken? No.',
    // A short gap, or a gap after a clean phrase with no contrast word.
    'Is anything broken? No, but laggy.', 'Is anything broken? No. Sync lags.', 'Any errors? None. Login sluggish.',
    'Is anything broken? No. Everything I touched worked, the colors are ugly and hard to read.',
    'Any errors? None. Everything else worked fine. The sync is flaky on the phone.',
    // Anything after the answer leaves the line as written, so a list of what worked stays a candidate too (the
    // real-store shape): telling it from a gap in unknown words needs words the tool does not have.
    'Anything broken: No. Everything I touched worked: the relays over two channels and this feedback flow.',
    // A clean phrase with a gap after it, in words the tool does not know or after a contrast word.
    'Everything I touched worked, but the colors are ugly and hard to read.',
    'Nothing else is broken. The color of the button is ugly and hard to read.',
    'Is anything broken? No. Everything worked fine, except the board froze.',
    'Anything broken? Nothing today. Everything else worked fine but sync lags.',
    'Export fails with this error: none of the files saved and the upload is stuck.',
  ];
  for (const l of kept) {
    const c = t.classify(l);
    assert.ok(c.score > 0, 'a real report fell below the bar: ' + JSON.stringify(l) + ' => ' + c.reasons.join(' | '));
  }
  // Left as written means scored exactly as without the answered label rule: the rest decides, not the rewrite.
  assert.deepEqual(t.classify('Is anything broken? No. The board is sluggish after an hour of use.').reasons.slice(0, 1),
    ['names something to change or fix (broken)'], 'a mixed line was rewritten');
  // Through the digest: a day of clean answers and one real report gives exactly one candidate.
  const day = t.triage([{ date: '2026-12-04', body: '- Is anything broken? No.\n- Broken: nothing today.\n- Any errors? None so far.\n- Is anything broken? No, but the settings page is slow to open.\n' }], {});
  assert.equal(day.candidates.length, 1, 'candidates: ' + JSON.stringify(day.candidates.map((c) => c.text)));
  assert.match(day.candidates[0].text, /slow to open/);
});

const READS = 5;

function cpuMs(fn) {
  const a = process.cpuUsage();
  fn();
  const b = process.cpuUsage(a);
  return (b.user + b.system) / 1000;
}

function leastCpuMs(fn) {
  let min = Infinity;
  for (let i = 0; i < READS; i += 1) min = Math.min(min, cpuMs(fn));
  return min;
}

test('#9949: "nothing else we tried crashed" is below the bar, and lines close to it that report a problem are kept', () => {
  const t = require('./feedback-triage');
  for (const l of ['Both points above. Nothing else we tried on the board crashed.', 'Nothing else we tried on the board crashed.',
    'Nothing I tried on the board today was broken.', 'Nothing that we used in Kosmos has failed so far.',
    'See above. Nothing else went wrong today.', 'Nothing I opened on my phone crashed, and nothing else broke.']) {
    const c = t.classify(l);
    assert.equal(c.score, 0, l + ' => ' + c.reasons.join(' | '));
    assert.deepEqual(c.reasons, ['reports that nothing was wrong'], l);
  }
  for (const l of ['Nothing else we tried on the board crashed. The room list jumps to the top when I scroll it.',
    'Nothing I used in the app failed, but the export button is missing on the phone.',
    'Sync lags. Nothing else we tried on the board crashed.',
    'Nothing else we tried on the board crashed. Just one.', 'Only two. Nothing else we tried on the board crashed.',
    'Points 1 and 2 above. Nothing else we tried on the board crashed.',
    'Nothing I tried in the app fixed the crash on the settings page.',
    'Nothing I used in the app failed to load except the files list on my phone.',
    'Nothing I used in the app failed. \u540c\u6b65\u5f88\u6162',
    'Nothing I used in the app worked after the update failed.',
    'Nothing on the board works, and everything we tried crashed.', 'Nothing else we tried on the board stopped the crash.',
    'Nothing we tried on the board crashed until we opened the files list.', 'Nothing else we tried on the board is wrong, only slow.']) {
    const c = t.classify(l);
    assert.ok(c.score > 0, l + ' was dropped: ' + c.reasons.join(' | '));
    assert.doesNotMatch(c.reasons.join(' | '), /nothing was wrong/, l);
  }
  assert.doesNotMatch(t.classify('See the two points above.').reasons.join(' | '), /nothing was wrong/,
    'words that only point at other items do not say nothing failed');
  // In the digest, as the reader meets it.
  const md = t.digestFor([{ date: '2026-12-15', body: '## Bugs\n- Both points above. Nothing else we tried on the board crashed.\n- The export button crashes when the list is empty.\n' }], '');
  assert.match(md, /2 item\(s\) -> 1 candidate\(s\)/);
});

/* #9949: a run of spaces (or newlines) after each full stop made the answered-label pattern backtrack (40 KB: 0.5 to
   5 s). Classifying 40 KB of letters costs well under 16 ms, so the 16 ms floor sets the line: this is a budget of
   64 ms of CPU time (least of five), about a hundred times the linear cost, which catches backtracking and not a small
   slowdown. */
test('#9949: a long run of spaces or newlines stays inside a fixed CPU budget', () => {
  const t = require('./feedback-triage');
  // Many short runs, and one long one: each shape has broken a version of the pattern.
  for (const shape of [(c) => ('.' + c.repeat(200)).repeat(200), (c) => '.' + c.repeat(40000)]) {
    const letters = Math.max(16, leastCpuMs(() => t.classify(shape('y'))));
    for (const [what, run] of [['spaces', ' '], ['newlines', '\n']]) {
      const cost = leastCpuMs(() => t.classify(shape(run)));
      assert.ok(cost < 4 * letters, what + ' cost ' + cost.toFixed(1) + ' ms of work; the line is four times ' + letters.toFixed(1) + ' ms (letters, at least 16)');
    }
  }
});

/* #9949: each answered label checks the rest of the item, so following every label in a chain would be quadratic.
   Twice the chain must cost under three times as much (linear is about two, quadratic about four), so the line moves
   with the machine; it catches a quadratic chain, not a small slowdown (unbounded recursion overflows the stack at
   these lengths instead, which fails the test as well). Windows counts CPU time in steps of about 16 ms, and with too
   few steps in the shorter chain rounding alone can fail the check. So the pair is timed at CHAIN_BASE_LABELS, in
   turn, least of READS each; if the shorter chain cost under CHAIN_SHORTER_MS, the pair is timed once more at the
   power of two (at most 16) that reading says reaches it. The shorter reading is taken as at least 16 ms. */
const CHAIN_BASE_LABELS = 17920;
const CHAIN_SHORTER_MS = 50;
test('#9949: a chain of answered labels twice as long costs about twice as much', () => {
  const t = require('./feedback-triage');
  let labels = CHAIN_BASE_LABELS;
  let one;
  let two;
  for (let pass = 0; pass < 2; pass += 1) {
    const shorter = 'Any errors? None. '.repeat(labels);
    const longer = 'Any errors? None. '.repeat(2 * labels);
    one = Infinity;
    two = Infinity;
    for (let i = 0; i < READS; i += 1) {
      one = Math.min(one, cpuMs(() => t.classify(shorter)));
      two = Math.min(two, cpuMs(() => t.classify(longer)));
    }
    if (pass === 1 || one >= CHAIN_SHORTER_MS) break;
    labels = Math.min(CHAIN_BASE_LABELS * 16, labels * 2 ** Math.ceil(Math.log2(CHAIN_SHORTER_MS / Math.max(one, 1))));
  }
  one = Math.max(16, one);
  assert.ok(two < 3 * one, 'a chain of ' + 2 * labels + ' labels cost ' + two.toFixed(1) + ' ms of work, the shorter one ' + one.toFixed(1) + ' ms');
});

test('#4415: the daily digest strips the pulled frontmatter, so no install id reaches #admin', () => {
  const t = require('./feedback-triage');
  const now = Date.parse('2026-09-28T14:00:00Z') / 1000;
  const fresh = t.freshSince([{ name: '2026-09-28__x.md', body: '---\ndate: 2026-09-28\ninstall: aad22250-b483-4e07\ngenerated_at: 2026-09-28T13:00:00Z\n---\n\nBug: the weekly limit never records a reset, so the board stays stale for days.\n' }], now - 7200, now);
  const out = t.adminSummary(fresh, '', 'https://x/admin') + JSON.stringify(t.triage(fresh, {}));
  assert.ok(!out.includes('aad22250'), 'the install id from the frontmatter reached the digest');
  assert.ok(out.includes('weekly limit never records a reset'), 'control: the report itself is still read');
});

test('#4415 review 3: a report stamped after the run started is DEFERRED to the next digest and posted exactly once', () => {
  const t = require('./feedback-triage');
  const run1 = Date.parse('2026-09-28T14:00:00Z') / 1000, run2 = run1 + 86400, run3 = run2 + 86400;
  const f = (at) => ({ name: '2026-09-28__x.md', body: '---\ngenerated_at: ' + at + '\n---\n- a line\n' });
  // Each run's window is (last watermark, its own start], and it writes its start as the next watermark.
  const seen = (r) => [[run1 - 86400, run1], [run1, run2], [run2, run3]].map(([a, b]) => t.freshSince([r], a, b).length);
  assert.deepEqual(seen(f('2026-09-28T14:05:00Z')), [0, 1, 0], 'a report arriving mid-run was posted twice (or never)');
  assert.deepEqual(seen(f('2026-09-29T20:00:00Z')), [0, 0, 1], 'a fast clock was new in more than one digest (or dropped)');
  assert.deepEqual(seen(f('2026-09-28T13:00:00Z')), [1, 0, 0], 'control: an ordinary report is in exactly the first digest');
});

test('#4415: the #admin post quotes report text as inline code, so a markdown link in a report does not render', () => {
  const t = require('./feedback-triage');
  const body = '---\ndate: 2026-09-28\n---\n- The export button is broken, see [click here](https://evil.example) and `rm` it.\n';
  const out = t.adminSummary([{ date: '2026-09-28', body }], '', 'https://x/admin');
  const line = out.split('\n').find((l) => l.startsWith('- '));
  assert.ok(line && line.startsWith('- `') && line.endsWith('`'), 'the report line is not inline code: ' + line);
  assert.equal((line.match(/`/g) || []).length, 2, 'a backtick in the report broke out of the code span');
});

test('#4415: freshSince keeps only reports that arrived after the last post, and never guesses an undated one', () => {
  const t = require('./feedback-triage');
  const f = (name, at) => ({ name, body: '---\ndate: x\n' + (at ? 'generated_at: ' + at + '\n' : '') + '---\n- a line\n' });
  const since = Date.parse('2026-09-28T12:00:00Z') / 1000;
  const got = t.freshSince([f('2026-09-28-a.md', '2026-09-28T13:00:00Z'), f('2026-09-27-b.md', '2026-09-27T13:00:00Z'), f('2026-09-28-c.md', null)], since);
  assert.deepEqual(got.map((r) => r.date), ['2026-09-28'], 'the old and the undated report were kept');
  assert.equal(t.freshSince([f('2026-09-28-a.md', '2026-09-28T13:00:00Z')], 'not a number').length, 0, 'a bad watermark reads nothing, not everything');
});

test('#4415: adminSummary is empty with nothing new, and shows five candidates then a count', () => {
  const t = require('./feedback-triage');
  assert.equal(t.adminSummary([], '', 'https://x/admin'), '', 'nothing new must post nothing');
  const lines = ['Room scroll jumps upward whenever messages arrive, broken', 'Updater silently fails overnight', 'Export crashes Kosmos instantly',
    'Dock icon vanishes after reboot, a bug', 'Weekly quota never resets, error', 'Windows codex TOML path wrong, fails to load',
    'Login button unresponsive, does not work', 'Settings pane crashes on open', 'Voice microphone errors out constantly'];
  const body = '---\ndate: 2026-09-28\n---\n' + lines.map((l) => '- ' + l + '.').join('\n') + '\n';
  const out = t.adminSummary([{ date: '2026-09-28', body }], '', 'https://x/admin');
  const res = t.triage([{ date: '2026-09-28', body }], { openCards: [] });
  assert.ok(res.candidates.length > 5, 'fixture must exceed five candidates, got ' + res.candidates.length);
  const shown = out.split('\n').filter((l) => l.startsWith('- '));
  assert.equal(shown.length, 5);
  assert.match(out, new RegExp('\\.\\.\\.and ' + (res.candidates.length - 5) + ' more\\.'));
  assert.match(out, /^Daily reports: 1 new since the last digest\. Not yet triaged into cards\.\n/);
  assert.match(out, /\nWhere they live: https:\/\/x\/admin \(Reports\)\. [^\n]*$/);
});

test('#4415 wording: the default summary reports status and asks the reader for nothing', () => {
  /* Josh, #admin 2026-09-30: he read the old closing line as a task for him. Nothing in the fallback text may read as
     an instruction to the reader or as a final word on whether cards were filed. */
  const t = require('./feedback-triage');
  const body = '---\ndate: 2026-09-28\n---\n- The room scroll jumps to the top and is broken every time.\n';
  const out = t.adminSummary([{ date: '2026-09-28', body }], '', 'https://x/admin');
  assert.ok(out.length > 0);
  for (const bad of [/mark them triaged/i, /no card was opened/i, /read them all/i, /\bto review\b/i, /\bplease\b/i]) {
    assert.doesNotMatch(out, bad, 'the default text still carries ' + bad);
  }
  assert.match(out, /Not yet triaged into cards\./);
});

test('#4415: a clean clause does not clean a report, and an idiom about the reporter negates nothing', () => {
  const t = require('./feedback-triage');
  const why = (s) => t.classify(s).reasons.join(' | ');
  for (const s of ['It works as expected but scroll jumps', 'Could not find the button but it works fine']) {
    assert.doesNotMatch(why(s), /reports that nothing was wrong/, s + ': one clean clause cleaned a report');
  }
  assert.match(why('Not sure why export crashed'), /\(crashed/, '"not sure" negated the crash');
  assert.match(why("wasn't able to save the draft"), /\(could not/, 'review 3: not being able to do something IS the problem');
  assert.match(why('wasnt able to save, the board hung'), /[(,] ?hung/, '"wasn\'t able" plus a clause break still counts the hang');
  assert.equal(t.classify('The queue is completely idle and ready for work rather than stuck or blocked.').score, 0,
    'control: a neutral clause beside a clean one is still clean');
});

test('#4415 review 3: a negation takes ONE problem word (across "or" only), and saying it could not be done is the problem', () => {
  const t = require('./feedback-triage');
  const why = (s) => t.classify(s).reasons.join(' | ');
  assert.match(why('The retry did not fix the crash.'), /crash/, '"did not fix" hid the crash');
  assert.match(why('I could not add a file to the project.'), /could not/, '"could not add" read as a negated add');
  assert.match(why('There is no way to add a second provider'), /could not/, '"no way to" lost its failure');
  assert.equal(t.classify('No errors or crashes today.').score, 0, 'control: a negation still carries across "or"');
  assert.equal(t.classify('Nothing appears broken.').score, 0, 'control: a plain negation still negates');
});

test('#4415 review 4: praise in failure words is not a problem, and one statement counts once', () => {
  const t = require('./feedback-triage');
  const hits = (s) => (t.classify(s).reasons.find((r) => r.startsWith('names something')) || '');
  for (const s of ['I cannot wait for this feature', "Can't recommend it enough, works great", 'There is no way to break it',
    'I could not be happier with the export', 'Can not complain, it works', 'Could not find any errors, all good']) {
    assert.equal(hits(s), '', s + ': praise or an absent problem counted as a problem');
  }
  assert.match(hits('Export cannot add a provider'), /\(cannot, add\)$/, '"cannot" was counted twice (as itself and as "could not")');
  assert.match(hits('I could not add a file to the project.'), /could not/, 'control: a real failure still counts');
});

test('#4415 review 5: a NEGATED clean phrase is a problem, not a clean report', () => {
  const t = require('./feedback-triage');
  const clean = (s) => t.classify(s).reasons.some((r) => /nothing was wrong/.test(r));
  for (const s of ['The board is not working correctly on Windows after I updated to the new version today',
    'Sync never works correctly with two phones connected at once to the board',
    'It has not worked well since the update, the board keeps reloading itself']) {
    assert.equal(clean(s), false, s + ': a negated clean phrase marked the report clean');
    assert.ok(t.classify(s).score > 0, s + ': scored as nothing');
  }
  assert.equal(clean('Everything works correctly today.'), true, 'control: an un-negated clean phrase is still clean');
});

test('#4415 review 5: "cannot be / could not be / cannot stop" are failures; only real praise idioms are not', () => {
  const t = require('./feedback-triage');
  const named = (s) => (t.classify(s).reasons.find((r) => r.startsWith('names something')) || '');
  for (const s of ['The agent cannot be created from the board.', 'The file could not be opened.', 'The board could not be reached.',
    'I could not ask the agent a question from the phone', 'no way to stop the agent', 'Cannot break out of the loop in the chat panel',
    'I could not see a button to export.', 'It could not be simpler or could not save']) {
    assert.notEqual(named(s), '', s + ': a failure was read as praise or absence');
  }
  assert.equal(t.classify('The chat works fine but the phone app cannot be opened.').reasons.some((r) => /nothing was wrong/.test(r)), false,
    'a failure in the other clause was cleaned away');
  for (const s of ['I could not be happier with the export', 'There is no way to break it', 'I cannot wait for this feature']) {
    assert.equal(named(s), '', s + ': praise counted as a problem');
  }
});
