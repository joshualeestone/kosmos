'use strict';

/**
 * kosmos#10962: the task page's Conversation can show only the lines carrying a done-when check result.
 * tkActOnlyChecks (which lines) and tkActFilterPaint (the filter line, and what to draw under it), lifted from the page
 * and run against a stub of the three elements they touch; then the real paintTaskActivity and tkMarkSeen with them,
 * for what counts as seen (#6947), with the row builder stubbed. The click handler and the real rows are covered only
 * by the browser check render-checkfilter-10962 (gated, so not part of this file's run).
 *
 *   node --test web.task-checkfilter-10962.test.js
 */
require('./test-support/tmpscope'); // kosmos#4273
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];
function fnSource(name) {
  const start = SCRIPT.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'premise: the page defines ' + name);
  let depth = 0;
  for (let i = SCRIPT.indexOf('{', start); i < SCRIPT.length; i += 1) {
    if (SCRIPT[i] === '{') depth += 1;
    else if (SCRIPT[i] === '}') { depth -= 1; if (depth === 0) return SCRIPT.slice(start, i + 1); }
  }
  throw new Error('unbalanced ' + name);
}

function load() {
  const els = {
    'tk-act-filter': { hidden: true },
    'tk-act-only': { textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    'tk-act-filter-say': { textContent: '' },
  };
  const document = { getElementById: (id) => els[id] || null };
  // eslint-disable-next-line no-new-func
  const api = new Function('document', fnSource('tkActOnlyChecks') + '\n' + fnSource('tkActFilterPaint') + '\nreturn { tkActOnlyChecks, tkActFilterPaint };')(document);
  return { ...api, els };
}

const EV = [
  { kind: 'created', at: '2026-12-12T10:00:00.000Z' },
  { kind: 'check-reported', check: 1, met: true, at: '2026-12-12T10:01:00.000Z' },
  { kind: 'said', who: 'otto', text: 'working on it', at: '2026-12-12T10:02:00.000Z' },
  { kind: 'run', by: 'otto', note: 'check 2 is met', at: '2026-12-12T10:03:00.000Z' },   // a note, not a check result
  { kind: 'check-corrected', check: 2, met: false, at: '2026-12-12T10:04:00.000Z' },
  { kind: 'done-when-set', at: '2026-12-12T10:05:00.000Z' },
];

test('#10962 the check-result lines are the reported and corrected checks, in order, and nothing else', () => {
  const { tkActOnlyChecks } = load();
  assert.deepEqual(tkActOnlyChecks(EV).map((e) => e.kind), ['check-reported', 'check-corrected']);
  assert.deepEqual(tkActOnlyChecks(EV).map((e) => e.check), [1, 2], 'in the order they happened');
  assert.deepEqual(tkActOnlyChecks([]), []);
  assert.deepEqual(tkActOnlyChecks(null), [], 'a missing list is no lines');
  assert.deepEqual(tkActOnlyChecks([null, { kind: 'said', text: 'check 1 is met' }, { kind: 'run', note: 'check 2 is met' }]), [], 'CONTROL: a message or a run note naming a check is not a check result');
});

test('#10962 the filter line shows only when there is something to filter, and is off until chosen', () => {
  const { tkActFilterPaint, els } = load();
  const holder = {};
  assert.equal(tkActFilterPaint(holder, EV, 'p1#3'), EV, 'off: every line is drawn');
  assert.equal(els['tk-act-filter'].hidden, false, 'check results among other lines: the line shows');
  assert.equal(els['tk-act-only'].textContent, 'Only check results');
  assert.equal(els['tk-act-only'].attrs['aria-pressed'], undefined, 'review 1: the label names the action, so no pressed state');
  assert.equal(els['tk-act-filter-say'].textContent, '');
  const noChecks = EV.filter((e) => !/^check-/.test(e.kind));
  tkActFilterPaint(holder, noChecks, 'p1#3');
  assert.equal(els['tk-act-filter'].hidden, true, 'no check result: nothing to filter');
  const onlyChecks = EV.filter((e) => /^check-/.test(e.kind));
  tkActFilterPaint(holder, onlyChecks, 'p1#3');
  assert.equal(els['tk-act-filter'].hidden, true, 'nothing but check results: nothing to filter either');
  tkActFilterPaint(holder, [], 'p1#3');
  assert.equal(els['tk-act-filter'].hidden, true, 'an empty Conversation');
});

test('#10962 on, it draws only the check results and says how many it hides; the choice is the task\'s alone', () => {
  const { tkActFilterPaint, els } = load();
  const holder = { tkOnlyChecks: 'p1#3' };
  const drawn = tkActFilterPaint(holder, EV, 'p1#3');
  assert.deepEqual(drawn.map((e) => e.kind), ['check-reported', 'check-corrected']);
  assert.equal(els['tk-act-only'].textContent, 'Show everything');
  assert.equal(els['tk-act-filter-say'].textContent, 'Showing 2 check results; 4 other lines hidden.');
  // Another task (a different key) shows everything, though the holder still remembers the first task's choice.
  assert.equal(tkActFilterPaint(holder, EV, 'p1#4'), EV, 'another task is not filtered');
  assert.equal(els['tk-act-only'].textContent, 'Only check results');
  // One of each: the words agree in number.
  tkActFilterPaint(holder, [EV[0], EV[1]], 'p1#3');
  assert.equal(els['tk-act-filter-say'].textContent, 'Showing 1 check result; 1 other line hidden.');
  // On, but the task no longer has other lines: the line goes, and every line is drawn.
  const only = [EV[1], EV[4]];
  assert.equal(tkActFilterPaint(holder, only, 'p1#3'), only);
  assert.equal(els['tk-act-filter'].hidden, true);
});

/* Review 3: what counts as seen (#6947). The real paintTaskActivity and tkMarkSeen, with the filter's two functions,
   against stand-ins for the page: lines the filter hides are not marked seen; a draw with nothing hidden is. */
function seenPage(holderInit) {
  const posts = [];
  const acts = { innerHTML: '', ...holderInit };
  const els = {
    'tk-act-filter': { hidden: true },
    'tk-act-only': { textContent: '' },
    'tk-act-filter-say': { textContent: '' },
    'tk-back': { getClientRects: () => [{}] },
  };
  const document = { visibilityState: 'visible', getElementById: (id) => (id === 'tk-activity' ? acts : els[id] || null) };
  const fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') { posts.push(url); return { ok: true, status: 200 }; }
    return { ok: true, json: async () => ({ events: EV }) };
  };
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'fetch', 'pjById', 'tkActRowsHtml', 'setTimeout',
    'let PJ_CURRENT = "p1"; let TK_OPEN = 3;\n' + fnSource('tkActOnlyChecks') + '\n' + fnSource('tkActFilterPaint') + '\n'
    + 'async ' + fnSource('paintTaskActivity') + '\n' + fnSource('tkMarkSeen') + '\nreturn { paintTaskActivity };')(
    document, fetch, (id) => (id ? { id, tasks: [{ number: 3 }] } : null), (evs) => evs.map((e) => e.kind).join(','), () => {});
  return { ...api, acts, posts };
}

test('#10962 review 3: with the filter on, the hidden lines are not marked seen; with it off, the draw is', async () => {
  const on = seenPage({ tkOnlyChecks: 'p1#3' });
  await on.paintTaskActivity(3);
  await new Promise((r) => setImmediate(r));
  assert.equal(on.acts.innerHTML, 'check-reported,check-corrected', 'premise: the filter drew only the check results');
  assert.deepEqual(on.posts, [], 'four lines hidden: nothing is marked seen');
  const off = seenPage({});
  await off.paintTaskActivity(3);
  await new Promise((r) => setImmediate(r));
  assert.equal(off.posts.length, 1, 'CONTROL: the same conversation drawn in full is marked seen');
  assert.match(off.posts[0], /\/task\/3\/seen$/);
});

test('#10962 review 4: after "Show everything", the click\'s read of the unchanged conversation marks it seen', async () => {
  const p = seenPage({ tkOnlyChecks: 'p1#3' });
  await p.paintTaskActivity(3);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(p.posts, [], 'premise: filtered, nothing marked');
  // What the click does on "Show everything": the choice cleared, nothing hidden, then the read it starts.
  p.acts.tkOnlyChecks = null; p.acts.tkHid = false;
  await p.paintTaskActivity(3, { onlyIfChanged: true, quiet: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(p.posts.length, 1, 'the unchanged conversation, now all in view, is marked seen');
  // CONTROL: the same read while the filter still hides lines marks nothing.
  const q = seenPage({ tkOnlyChecks: 'p1#3' });
  await q.paintTaskActivity(3);
  await q.paintTaskActivity(3, { onlyIfChanged: true, quiet: true });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(q.posts, []);
});
