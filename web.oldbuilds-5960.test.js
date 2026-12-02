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
const FNS = ['machineSize', 'oldBuildsSay', 'oldBuildsOutcome', 'paintOldBuilds', 'loadOldBuilds', 'oldBuildsPress', 'oldBuildsOldClick', 'oldBuildsKeptClick'];

function el(extra) {
  const classes = new Set();
  return { hidden: true, textContent: '', disabled: false, dataset: {}, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), has: (c) => classes.has(c) }, ...extra };
}
/* `answers`: what GET /api/update/old-builds returns, in order (the last repeats). `post`: the POST's answer. */
function harness(answers, post = { status: 200, body: { ok: true } }) {
  const els = {};
  for (const id of ['upd-oldbuilds-row', 'upd-oldbuilds-line', 'upd-oldbuilds-remove', 'upd-keptbuild-row', 'upd-keptbuild-line', 'upd-keptbuild-remove', 'upd-oldbuilds-msg', 'upd-rollback']) els[id] = el();
  els['upd-rollback'].hidden = false; els['upd-rollback'].dataset.version = '0.8.39';
  const calls = [];
  let i = 0;
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url === '/api/update/old-builds/remove') return { ok: post.status < 300, json: async () => post.body };
    if (url !== '/api/update/old-builds') throw new Error('unexpected fetch ' + url);
    const a = answers[Math.min(i++, answers.length - 1)];
    return { ok: true, json: async () => ({ state: a }) };
  };
  const doc = { getElementById: (id) => els[id] || null };
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'fetch', 'setTimeout',
    'let OLD_BUILDS_GEN = 0; let OLD_BUILDS_WAS_REMOVING = null;\n' + page.liftAll(SCRIPT, FNS)
    + '\nreturn { ' + FNS.join(', ') + ' };')(doc, fetch, (f) => f());
  return { els, calls, api };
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
  assert.equal(btn.textContent, 'Remove it? Roll back goes too');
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
    { removing: null, old: null, rollback: null, last: { which: 'rollback', removed: 1, held: 0, left: 0, finished: true } }]);
  await removed.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(removed.els['upd-rollback'].hidden, true, 'Roll back still offered a copy that is gone');
  assert.match(removed.els['upd-oldbuilds-msg'].textContent, /The copy kept for Roll back was removed\./);
  const held = harness([{ removing: 'rollback', old: null, rollback: { version: '0.8.39', bytes: 1 } },
    { removing: null, old: null, rollback: { version: '0.8.39', bytes: 1 }, last: { which: 'rollback', removed: 0, held: 1, left: 0, finished: true } }]);
  await held.api.oldBuildsPress({ which: 'rollback', expect: '0.8.39' });
  assert.equal(held.els['upd-rollback'].hidden, false, 'Roll back was hidden though its copy was left whole');
  assert.match(held.els['upd-oldbuilds-msg'].textContent, /One is still in use .* left whole/);
});

test('the outcome sentences', () => {
  const { api } = harness([]);
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 2, held: 0, finished: true }), 'Removed 2 older versions.');
  assert.equal(api.oldBuildsOutcome({ which: 'old', removed: 1, held: 2, finished: true }),
    'Removed 1 older version. 2 are still in use by a part of Kosmos that has not restarted, so they were left whole. Kosmos tries again when it next starts.');
  assert.match(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, finished: true }), /^Nothing could be removed\./);
  assert.match(api.oldBuildsOutcome({ which: 'old', removed: 0, held: 0, finished: false }), /could not finish/);
  for (const s of [api.oldBuildsOutcome({ which: 'rollback', removed: 1, held: 0, finished: true })]) assert.doesNotMatch(s, /—/);
});
