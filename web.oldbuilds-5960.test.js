'use strict';
/**
 * kosmos#5960 slice 2: Settings' old-builds row (web/index.html). The REAL page functions, lifted, against stand-in
 * elements and a scripted fetch: what the row says, that the rollback copy's press arms first and names the version it
 * was shown, and that the Roll back button goes once that copy is removed (and stays when it was not).
 *
 *   node --test web.oldbuilds-5960.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const FNS = ['machineSize', 'oldBuildsSay', 'oldBuildsOutcome', 'oldBuildsText', 'paintOldBuilds', 'loadOldBuilds', 'oldBuildsPress', 'oldBuildsOldClick', 'oldBuildsArmedLabel', 'oldBuildsClearArmSentence', 'oldBuildsDisarm', 'oldBuildsKeptClick'];

function el(extra) {
  const classes = new Set();
  return { hidden: true, textContent: '', disabled: false, dataset: {}, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), has: (c) => classes.has(c) }, ...extra };
}
/* `answers`: what GET /api/update/old-builds returns, in order (the last repeats). `post`: the POST's answer. */
function harness(answers, post = { status: 200, body: { ok: true } }) {
  const els = {};
  for (const id of ['upd-oldbuilds-row', 'upd-oldbuilds-line', 'upd-oldbuilds-remove', 'upd-keptbuild-row', 'upd-keptbuild-line', 'upd-keptbuild-remove', 'upd-oldbuilds-msg', 'upd-rollback']) els[id] = el();
  els['upd-rollback'].hidden = false; els['upd-rollback'].dataset.version = '0.8.39'; els['upd-rollback'].textContent = 'Roll back to 0.8.39';
  els['upd-oldbuilds-msg'].hidden = false;   // as in the markup: never hidden, only empty
  els['upd-oldbuilds-msg'].focused = false; els['upd-oldbuilds-msg'].focus = function () { this.focused = true; doc.activeElement = this; };
  const calls = [];
  let i = 0;
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url === '/api/update/old-builds/remove') return { ok: post.status < 300, json: async () => post.body };
    if (url !== '/api/update/old-builds') throw new Error('unexpected fetch ' + url);
    const a = answers[Math.min(i++, answers.length - 1)];
    if (a === 'fail') throw new Error('the read failed');   // a read that does not reach the board
    return { ok: true, json: async () => ({ state: a }) };
  };
  const doc = { activeElement: null, getElementById: (id) => els[id] || null };
  /* The poller's two-second wait runs at once; any other timer (the arming's ten seconds) waits for the test to fire it. */
  const timers = [];
  const setTimeout = (f, ms) => { if (ms === 2000) f(); else timers.push({ f, ms }); };
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'fetch', 'setTimeout',
    'let OLD_BUILDS_GEN = 0; let OLD_BUILDS_WAS_REMOVING = null; let OLD_BUILDS_ARMS = 0; let OLD_BUILDS_FOCUS = null;\n'
    + page.liftConst(SCRIPT, 'OLD_BUILDS_ARM_SAYS') + '\n' + page.liftAll(SCRIPT, FNS)
    + '\nreturn { ' + FNS.join(', ') + ' };')(doc, fetch, setTimeout);
  return { els, calls, api, timers, doc };
}
const GB = 1024 * 1024 * 1024;

test('the row says what old builds use, and hides when there is nothing (or no answer)', () => {
  const { els, api } = harness([]);
  api.paintOldBuilds(null);
  assert.equal(els['upd-oldbuilds-row'].hidden, true); assert.equal(els['upd-keptbuild-row'].hidden, true);
  api.paintOldBuilds({ old: { count: 0, bytes: 0 }, rollback: null });
  assert.equal(els['upd-oldbuilds-row'].hidden, true, 'CONTROL: nothing to remove showed the row');
  api.paintOldBuilds({ old: { count: 2, bytes: 1.2 * GB }, rollback: { version: '0.8.39', bytes: 310 * 1048576 } });
  assert.equal(els['upd-oldbuilds-row'].hidden, false);
  assert.equal(els['upd-oldbuilds-line'].textContent, '2 older versions of Kosmos use 1.2 GB on this computer.');
  assert.equal(els['upd-oldbuilds-remove'].textContent, 'Remove them');
  assert.equal(els['upd-keptbuild-line'].textContent, 'The copy kept for Roll back to 0.8.39 uses 310 MB.');
  assert.equal(els['upd-keptbuild-remove'].textContent, 'Remove it');
  api.paintOldBuilds({ old: { count: 1, bytes: 400 * 1048576 }, rollback: null, removing: 'old' });
  assert.equal(els['upd-oldbuilds-line'].textContent, 'An older version of Kosmos uses 400 MB on this computer.');
  api.paintOldBuilds({ old: { count: 1, bytes: 400 * 1048576 }, rollback: null });
  assert.equal(els['upd-oldbuilds-remove'].textContent, 'Remove the older version', 'one old build\'s press reads like the rollback copy\'s');
  api.paintOldBuilds({ old: { count: 1, bytes: 400 * 1048576 }, rollback: null, removing: 'old' });
  assert.equal(els['upd-oldbuilds-remove'].disabled, true, 'a press was offered while a removal runs');
  assert.equal(els['upd-oldbuilds-remove'].textContent, 'Removing…');
  assert.equal(els['upd-keptbuild-row'].hidden, true);
});

test('the rollback copy\'s press arms first, then removes exactly the version it showed', async () => {
  const { els, calls, api } = harness([{ old: null, rollback: { version: '0.8.39', bytes: 1 } }]);
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.39', bytes: 1 } });
  const btn = els['upd-keptbuild-remove'];
  api.oldBuildsKeptClick({ currentTarget: btn });
  assert.equal(calls.length, 0, 'the first press removed something');
  assert.equal(btn.textContent, 'Remove it? Roll back to 0.8.39 goes too');
  assert.ok(btn.classList.has('armed'));
  await api.oldBuildsKeptClick({ currentTarget: btn });
  const post = calls.find((c) => c.url === '/api/update/old-builds/remove');
  assert.ok(post, 'the second press did not ask');
  assert.deepEqual(JSON.parse(post.opts.body), { which: 'rollback', expect: '0.8.39' });
  /* A new kept version disarms the button: a press armed for one version never removes another. */
  btn.dataset.armed = '1';
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.40', bytes: 1 } });
  assert.equal(btn.dataset.armed, undefined, 'an armed press survived a change of the kept version');
  assert.equal(btn.textContent, 'Remove it');
});

test('Remove them asks once; a refusal is said in the server\'s words', async () => {
  const { els, calls, api } = harness([{ old: { count: 1, bytes: 1 }, rollback: null }], { status: 409, body: { error: 'Kosmos is still looking at its old versions. Try again in a moment.' } });
  await api.oldBuildsOldClick({ currentTarget: els['upd-oldbuilds-remove'] });
  const posts = calls.filter((c) => c.url === '/api/update/old-builds/remove');
  assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0].opts.body), { which: 'old' });
  assert.equal(els['upd-oldbuilds-msg'].textContent, 'Kosmos is still looking at its old versions. Try again in a moment.');
  assert.equal(els['upd-oldbuilds-msg'].hidden, false);
});

test('when the rollback copy is removed, Roll back goes with it; when it was left (in use), Roll back stays', async () => {
  const removed = harness([{ removing: 'rollback', old: null, rollback: { version: '0.8.39', bytes: 1 } },
    { removing: null, old: null, rollback: null, last: { which: 'rollback', version: '0.8.39', removed: 1, held: 0, aside: 0, left: 0, finished: true } }]);
  await removed.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(removed.els['upd-rollback'].hidden, true, 'Roll back still offered a copy that is gone');
  assert.match(removed.els['upd-oldbuilds-msg'].textContent, /The copy kept for Roll back to 0\.8\.39 was removed\. Roll back comes back after the next update\./);
  const held = harness([{ removing: 'rollback', old: null, rollback: { version: '0.8.39', bytes: 1 } },
    { removing: null, old: null, rollback: { version: '0.8.39', bytes: 1 }, last: { which: 'rollback', version: '0.8.39', removed: 0, held: 1, aside: 0, left: 0, finished: true } }]);
  await held.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(held.els['upd-rollback'].hidden, false, 'Roll back was hidden though its copy was left whole');
  assert.equal(held.els['upd-oldbuilds-msg'].textContent,
    'The copy kept for Roll back to 0.8.39 is still in use (perhaps by a part of Kosmos that has not restarted), or Kosmos could not tell, so it was left whole. You can press Remove it again later.');
});

test('the outcome sentences', () => {
  const { api } = harness([]);
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 2, held: 0, finished: true }), 'Removed 2 older versions.');
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 1, held: 2, finished: true }),
    'Removed 1 older version. 2 are still in use (perhaps by a part of Kosmos that has not restarted), or Kosmos could not tell, so they were left whole. Kosmos tries again when it next starts.');
  assert.match(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, finished: true }), /^Nothing could be removed\./);
  assert.match(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, finished: false }), /could not finish/);
  for (const s of [api.oldBuildsOutcome({ which: 'rollback', removed: 1, held: 0, finished: true })]) assert.doesNotMatch(s, /—/);
});

test('review 1: the arming lasts ten seconds; a press after it arms again instead of removing', async () => {
  const { els, calls, api, timers } = harness([{ old: null, rollback: { version: '0.8.39', bytes: 1 } }]);
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.39', bytes: 1 } });
  const btn = els['upd-keptbuild-remove'];
  api.oldBuildsKeptClick({ currentTarget: btn });
  assert.equal(timers.length, 1); assert.equal(timers[0].ms, 10000);
  timers[0].f();
  assert.equal(btn.dataset.armed, undefined, 'the arming outlived its ten seconds');
  assert.equal(btn.textContent, 'Remove it');
  api.oldBuildsKeptClick({ currentTarget: btn });
  assert.equal(calls.length, 0, 'a press after the arming lapsed removed the copy');
  assert.ok(btn.dataset.armed, 'the press after the lapse did not arm again');
  /* An earlier arming's timer never ends a later arming; the later one's own timer does. */
  timers[0].f();
  assert.ok(btn.dataset.armed, 'an earlier arming\'s timer ended a later one');
  timers[1].f();
  assert.equal(btn.dataset.armed, undefined, 'CONTROL: the arming\'s own timer did not end it');
});

test('review 1: a rollback copy set aside but not wholly removed takes Roll back with it, and says so', async () => {
  const h = harness([{ removing: 'rollback', old: null, rollback: { version: '0.8.39', bytes: 1 } },
    { removing: null, old: null, rollback: null, offer: null, last: { which: 'rollback', version: '0.8.39', removed: 0, held: 0, aside: 1, left: 1, finished: true } }]);
  await h.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(h.els['upd-rollback'].hidden, true, 'Roll back still offered a copy that was set aside');
  assert.equal(h.els['upd-oldbuilds-msg'].textContent,
    'The copy kept for Roll back to 0.8.39 was set aside, and Kosmos finishes removing it when it next starts. Roll back comes back after the next update.');
  const { api } = harness([]);
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 1, held: 0, aside: 1, finished: true }),
    'Removed 1 older version. One more was set aside, and Kosmos finishes removing it when it next starts.');
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, aside: 2, finished: true }),
    '2 were set aside, and Kosmos finishes removing them when it next starts.');
});

test('review 2: the status line is in the markup and never hidden, so what is written into it is announced', () => {
  const m = /<p [^>]*id="upd-oldbuilds-msg"[^>]*>/.exec(PAGE);
  assert.ok(m, 'no status line');
  assert.match(m[0], /role="status"/);
  assert.doesNotMatch(m[0], /\shidden[\s>]/, 'the status line starts hidden, and an unhide in the same step is not announced');
});

test('review 2: removing the kept copy with an older build left: the button names that build, and the sentence says so', async () => {
  const h = harness([{ removing: 'rollback', old: null, rollback: { version: '0.8.39', bytes: 1 }, offer: { version: '0.8.39' } },
    { removing: null, measuring: true, old: null, rollback: null, offer: { version: '0.8.30' }, last: { which: 'rollback', version: '0.8.39', removed: 1, held: 0, aside: 0, left: 0, finished: true } }]);
  await h.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(h.els['upd-rollback'].hidden, false, 'Roll back was hidden though 0.8.30 is still kept');
  assert.equal(h.els['upd-rollback'].textContent, 'Roll back to 0.8.30', 'the button still named the removed copy');
  assert.equal(h.els['upd-rollback'].dataset.version, '0.8.30');
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'The copy kept for Roll back to 0.8.39 was removed. Roll back now goes to 0.8.30.');
});

test('review 2: while a measure runs no press is offered, and the arming is announced', () => {
  const { els, api } = harness([]);
  api.paintOldBuilds({ measuring: true, old: { count: 2, bytes: 1 }, rollback: { version: '0.8.39', bytes: 1 } });
  assert.equal(els['upd-oldbuilds-remove'].disabled, true, 'Remove them was live during a measure');
  assert.equal(els['upd-keptbuild-remove'].disabled, true);
  api.paintOldBuilds({ old: { count: 2, bytes: 1 }, rollback: { version: '0.8.39', bytes: 1 } });
  assert.equal(els['upd-oldbuilds-remove'].disabled, false, 'CONTROL: the press stayed off with nothing running');
  api.oldBuildsKeptClick({ currentTarget: els['upd-keptbuild-remove'] });
  assert.equal(els['upd-oldbuilds-msg'].textContent, 'Press again to remove it. Roll back to 0.8.39 goes with it.');
});

test('review 2: a press that had the keyboard hands it to the outcome; one that did not, does not', async () => {
  const done = { removing: null, old: null, rollback: null, last: { which: 'old', removed: 1, held: 0, aside: 0, left: 0, finished: true } };
  const h = harness([{ removing: 'old', old: { count: 1, bytes: 1 }, rollback: null }, done]);
  const btn = h.els['upd-oldbuilds-remove'];
  h.doc.activeElement = btn;
  await h.api.oldBuildsOldClick({ currentTarget: btn });
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'Removed 1 older version.');
  assert.equal(h.els['upd-oldbuilds-msg'].focused, true, 'the keyboard was left on a disabled button');
  const k = harness([{ removing: 'old', old: { count: 1, bytes: 1 }, rollback: null }, done]);
  await k.api.oldBuildsOldClick({ currentTarget: k.els['upd-oldbuilds-remove'] });
  assert.equal(k.els['upd-oldbuilds-msg'].focused, false, 'CONTROL: focus was taken from someone who never pressed with the keyboard');
});

test('review 2 and 4: a read that fails during a removal keeps polling, leaves the rows, and the outcome is still said', async () => {
  const h = harness([{ removing: 'old', old: { count: 3, bytes: 1 }, rollback: null }, 'fail', 'fail',
    { removing: null, old: null, rollback: null, last: { which: 'old', version: null, removed: 3, held: 0, aside: 0, left: 0, finished: true } }]);
  h.api.paintOldBuilds({ old: { count: 3, bytes: 1 }, rollback: null });
  await h.api.oldBuildsPress({ which: 'old' });
  assert.equal(h.calls.filter((c) => c.url === '/api/update/old-builds').length, 4, 'the poll stopped at a failed read');
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'Removed 3 older versions.', 'the outcome was lost with the failed read');
  /* CONTROL: a failed read with nothing running ends the poll and hides the row, as before. */
  const idle = harness(['fail']);
  idle.els['upd-oldbuilds-row'].hidden = false;
  await idle.api.loadOldBuilds();
  assert.equal(idle.calls.length, 1);
  assert.equal(idle.els['upd-oldbuilds-row'].hidden, true);
});

test('review 4: a failed read while busy does not hide the rows', async () => {
  /* Every read after the first fails ('fail' repeats), so the poll runs to its cap of 450 reads and then stops. Busy with
     a measure, not a press of this page's, so only the poll's own `busy` keeps the rows. */
  const h = harness([{ removing: null, measuring: true, old: { count: 2, bytes: 1 }, rollback: null }, 'fail']);
  await h.api.loadOldBuilds();
  assert.equal(h.calls.length, 450, 'the poll did not stop at its cap');
  assert.equal(h.els['upd-oldbuilds-row'].hidden, false, 'a failed read hid the row while a removal ran');
});

test('review 3: the arming\'s lapse clears only its own sentence, never an outcome written since; the other press disarms it', async () => {
  const h = harness([{ removing: 'old', old: { count: 2, bytes: 1 }, rollback: { version: '0.8.39', bytes: 1 } },
    { removing: null, old: null, rollback: { version: '0.8.39', bytes: 1 }, last: { which: 'old', version: null, removed: 2, held: 0, aside: 0, left: 0, finished: true } }]);
  h.api.paintOldBuilds({ old: { count: 2, bytes: 1 }, rollback: { version: '0.8.39', bytes: 1 } });
  const kept = h.els['upd-keptbuild-remove'];
  h.api.oldBuildsKeptClick({ currentTarget: kept });
  assert.match(h.els['upd-oldbuilds-msg'].textContent, /^Press again to remove it\./);
  await h.api.oldBuildsOldClick({ currentTarget: h.els['upd-oldbuilds-remove'] });
  assert.equal(kept.dataset.armed, undefined, 'Remove them left the rollback copy\'s press armed');
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'Removed 2 older versions.');
  h.timers[0].f();   // the arming's ten seconds end after the outcome
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'Removed 2 older versions.', 'the lapse wiped an outcome it does not own');
  /* CONTROL: with nothing written since, the lapse does clear its sentence. */
  const k = harness([]);
  k.api.paintOldBuilds({ old: null, rollback: { version: '0.8.39', bytes: 1 } });
  k.api.oldBuildsKeptClick({ currentTarget: k.els['upd-keptbuild-remove'] });
  k.timers[0].f();
  assert.equal(k.els['upd-oldbuilds-msg'].textContent, '');
});

test('review 3: no sentence about the rollback copy promises a retry the start sweep never makes', () => {
  const { api } = harness([]);
  const unfinished = api.oldBuildsOutcome({ which: 'rollback', version: '0.8.39', removed: 0, held: 0, aside: 0, finished: false });
  const held = api.oldBuildsOutcome({ which: 'rollback', version: '0.8.39', removed: 0, held: 1, aside: 0, finished: true });
  for (const t of [unfinished, held]) assert.doesNotMatch(t, /tries again when it next starts/, t);
  assert.match(unfinished, /If it is still listed, you can press Remove it again; anything already set aside is removed when Kosmos next starts\./);
  /* CONTROL: old builds are retried at the next start, and say so. */
  assert.match(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, finished: false }), /tries again when it next starts/);
});

test('review 3: the keyboard goes to the outcome only if it is still where the press left it', async () => {
  const states = () => [{ removing: 'old', old: { count: 1, bytes: 1 }, rollback: null },
    { removing: null, old: null, rollback: null, last: { which: 'old', version: null, removed: 1, held: 0, aside: 0, left: 0, finished: true } }];
  const moved = harness(states());
  const btn = moved.els['upd-oldbuilds-remove'];
  moved.doc.activeElement = btn;
  const field = { id: 'somewhere-else' };
  /* The person moves on while the removal runs: they click into a field before it ends. */
  const p = moved.api.oldBuildsOldClick({ currentTarget: btn });
  moved.doc.activeElement = field;
  await p;
  assert.equal(moved.els['upd-oldbuilds-msg'].focused, false, 'the outcome took the keyboard from a field the person moved to');
  const stayed = harness(states());
  stayed.doc.activeElement = stayed.els['upd-oldbuilds-remove'];
  await stayed.api.oldBuildsOldClick({ currentTarget: stayed.els['upd-oldbuilds-remove'] });
  assert.equal(stayed.els['upd-oldbuilds-msg'].focused, true, 'CONTROL: the keyboard stayed on the button and was not handed over');
});

test('review 3: a refused press whose follow-up read fails leaves its button working and no hand-off pending', async () => {
  const h = harness(['fail'], { status: 409, body: { error: 'Kosmos cannot remove its old versions right now (an update or rollback is running).' } });
  const btn = h.els['upd-oldbuilds-remove'];
  h.doc.activeElement = btn;
  await h.api.oldBuildsOldClick({ currentTarget: btn });
  assert.equal(btn.disabled, false, 'the button stayed disabled after a refusal');
  assert.match(h.els['upd-oldbuilds-msg'].textContent, /an update or rollback is running/);
  assert.equal(h.els['upd-oldbuilds-msg'].focused, false);
});

test('review 3: a disarm by a changed version, or a vanished row, clears the arming sentence', () => {
  const { els, api } = harness([]);
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.39', bytes: 1 } });
  api.oldBuildsKeptClick({ currentTarget: els['upd-keptbuild-remove'] });
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.40', bytes: 1 } });
  assert.equal(els['upd-oldbuilds-msg'].textContent, '', 'the arming sentence outlived its arming (a new version)');
  api.oldBuildsKeptClick({ currentTarget: els['upd-keptbuild-remove'] });
  api.paintOldBuilds({ old: null, rollback: null });
  assert.equal(els['upd-oldbuilds-msg'].textContent, '', 'the arming sentence outlived its row');
  assert.equal(els['upd-keptbuild-remove'].dataset.armed, undefined);
});

test('review 3: while armed, a sentence another writer puts in the line survives the lapse', () => {
  const { els, api, timers } = harness([]);
  api.paintOldBuilds({ old: null, rollback: { version: '0.8.39', bytes: 1 } });
  api.oldBuildsKeptClick({ currentTarget: els['upd-keptbuild-remove'] });
  api.oldBuildsSay('Removed 2 older versions.');   // any later writer (an outcome, a refusal)
  timers[0].f();
  assert.equal(els['upd-keptbuild-remove'].dataset.armed, undefined, 'CONTROL: the lapse did not disarm');
  assert.equal(els['upd-oldbuilds-msg'].textContent, 'Removed 2 older versions.', 'the lapse wiped a sentence it does not own');
});

test('review 3: a refused keyboard press does not take the keyboard at a later removal it did not start (another tab\'s)', async () => {
  const h = harness([{ removing: null, old: { count: 1, bytes: 1 }, rollback: null },
    { removing: 'old', old: { count: 1, bytes: 1 }, rollback: null },
    { removing: null, old: null, rollback: null, last: { which: 'old', version: null, removed: 1, held: 0, aside: 0, left: 0, finished: true } }],
  { status: 409, body: { error: 'Kosmos is still looking at its old versions. Try again in a moment.' } });
  const btn = h.els['upd-oldbuilds-remove'];
  h.doc.activeElement = btn;
  await h.api.oldBuildsOldClick({ currentTarget: btn });   // refused; its follow-up read sees nothing running
  await h.api.loadOldBuilds();   // later: another tab's removal is seen starting, then ending
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, 'Removed 1 older version.', 'CONTROL: the other removal\'s outcome was not seen');
  assert.equal(h.els['upd-oldbuilds-msg'].focused, false, 'a refused press\'s hand-off fired at a removal it did not start');
});

test('review 4: the board-start sweep ending says nothing here, and never repeats an earlier press\'s outcome', async () => {
  const h = harness([{ removing: 'start', old: { count: 2, bytes: 1 }, rollback: null },
    { removing: null, old: null, rollback: null, last: { which: 'old', version: null, removed: 5, held: 0, aside: 0, left: 0, finished: true } }]);
  await h.api.loadOldBuilds();
  assert.equal(h.calls.length, 2, 'CONTROL: the poll did not follow the start sweep to its end');
  assert.equal(h.els['upd-oldbuilds-msg'].textContent, '', 'an earlier press\'s outcome was said again at the start sweep\'s end');
});

test('Homer\'s PC: a partly removed build is counted, and said apart', () => {
  const { els, api } = harness([]);
  api.paintOldBuilds({ old: { count: 1, bytes: 89 * 1048576, partial: 1 }, rollback: { version: '0.8.39', bytes: 122 * 1048576 } });
  assert.equal(els['upd-oldbuilds-line'].textContent, 'An older version of Kosmos uses 89 MB on this computer (partly removed by an earlier update).');
  api.paintOldBuilds({ old: { count: 3, bytes: 300 * 1048576, partial: 1 }, rollback: null });
  assert.equal(els['upd-oldbuilds-line'].textContent, '3 older versions of Kosmos use 300 MB on this computer (1 partly removed by an earlier update).');
  api.paintOldBuilds({ old: { count: 2, bytes: 300 * 1048576, partial: 0 }, rollback: null });
  assert.equal(els['upd-oldbuilds-line'].textContent, '2 older versions of Kosmos use 300 MB on this computer.');
});
