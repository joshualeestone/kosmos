'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9945: a task marked built that has had new input since the mark says so on its own row of the Tasks screen:
 * in the built sentence, before its Undo button, and as plain words in the row's meta line (drawn as "project paused"
 * is). No tile, state, colour or badge of its own. The board sends the time (`builtInputAt`) until any mark restamps
 * the built time, whoever makes it. The row is the REAL tskRow lifted from web/index.html, with the
 * page's real agoWords and esc.
 *
 *   node --test web.tasks-builtinput-9945.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// The roster is REAL board cards (fixture-discipline): sandbox the roots before requiring the fleet.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtinput-web-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');
const BOARD = fleet.install([fleet.agent('rex')]);
const REX = BOARD.agents.find((c) => c.sessionName === 'rex');
test.after(() => { try { BOARD.restore(); } catch { /* restored */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const GROUPS = SCRIPT.match(/const TSK_GROUPS = \[[\s\S]*?\n\];/)[0];
const FNS = page.liftAll(SCRIPT, ['esc', 'agoWords', 'claimNotReported', 'tskBuiltWaitsWords', 'tskAgentName', 'pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']);
const tskRow = new Function('TSK', 'LAST', 'tskKey', GROUPS + '\n' + FNS + '\nreturn tskRow;')(
  { sel: new Set(), by: 'status' }, [REX], (x) => x.projectId + '#' + x.number);
const NAME = new Function('LAST', page.liftAll(SCRIPT, ['tskAgentName']) + '\nreturn tskAgentName;')([REX])('rex');

const NOW = Date.parse('2026-11-01T12:00:00Z');
const row = (over) => {
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    return tskRow(Object.assign({ number: 3, projectId: 'p', projectName: 'Launch', sentence: 'Do it', whoNames: ['rex'], state: 'built',
      createdAt: '2026-10-25T00:00:00Z', lastActivityAt: '2026-11-01T11:50:00Z', claim: null,
      builtAt: '2026-11-01T10:00:00Z', builtBy: 'rex', builtWaitingOn: 'person' }, over));
  } finally { Date.now = realNow; }
};
const builtLineOf = (html) => { const m = html.match(/<div class="why">Marked built[\s\S]*?<\/button><\/div>/); assert.ok(m, 'no built line in: ' + html); return m[0]; };
const metaOf = (html) => { const m = html.match(/<div class="meta">[\s\S]*?<\/div>/); assert.ok(m, 'no meta line in: ' + html); return m[0]; };
const textOf = (html) => html.replace(/<[^>]*>/g, '');

test('with new input since the mark, the built sentence says so before Undo, in the card\'s words', () => {
  const line = builtLineOf(row({ builtInputAt: '2026-11-01T11:50:00Z' }));
  assert.equal(textOf(line), 'Marked built by ' + NAME + ' 2 hours ago, waiting on you. New input 10 minutes ago. Undo');
  assert.ok(line.indexOf('New input') < line.indexOf('<button'), 'the new words came after the Undo button');
  assert.ok(line.includes('<span class="tsk-newinput">New input 10 minutes ago.</span>'), 'the sentence is not in its own span: ' + line);
  assert.match(PAGE, /\.tsk-newinput \{ color: var\(--k-ink\); font-weight: 600; \}/, 'the span has no ink rule, so the row reads like an idle one');
  // Review 5: after the sentence, Undo starts its own line (the class a note already gives it, kosmos#8158), so it does not read as the sentence's last word.
  assert.match(line, /New input 10 minutes ago\.<\/span> <button type="button" class="tsk-unbuild tsk-unbuild-own"/);
  assert.match(builtLineOf(row({})), /<button type="button" class="tsk-unbuild" /, 'CONTROL: with no note and no new input, Undo stays inline');
  assert.match(builtLineOf(row({ builtNote: 'done' })), /class="tsk-unbuild tsk-unbuild-own"/, 'CONTROL: a note alone still gives it');
  assert.match(builtLineOf(row({ builtNote: 'done', builtInputAt: '2026-11-01T11:50:00Z' })), /class="tsk-unbuild tsk-unbuild-own"/);
  assert.match(PAGE, /\.tsk-row \.tsk-unbuild-own \{ display: block;/, 'premise: the class is the one that starts Undo on its own line');
  assert.match(textOf(line), /^Marked built by .+ Undo$/, 'the line no longer ends with Undo (render-tasks-view-3559 expects it)');
});

test('CONTROL: with no new input the row says neither thing, and the built sentence is as it was', () => {
  for (const over of [{}, { builtInputAt: null }, { builtInputAt: '' }, { builtInputAt: 'not a date' }, { builtInputAt: 12345 }]) {
    const html = row(over);
    assert.doesNotMatch(html, /New input|new input since built|tsk-revised|tsk-newinput/, JSON.stringify(over));
    assert.equal(textOf(builtLineOf(html)), 'Marked built by ' + NAME + ' 2 hours ago, waiting on you Undo', JSON.stringify(over));
  }
});

test('the meta line gains the plain words, drawn as "project paused" is: a bare span, no pill, no colour', () => {
  const html = row({ builtInputAt: '2026-11-01T11:50:00Z', projectPaused: true });
  const meta = metaOf(html);
  assert.ok(meta.includes('<span class="tsk-revised">new input since built</span>'), meta);
  assert.ok(meta.includes('<span class="tsk-paused">project paused</span>'), 'CONTROL: the paused word it copies is in the same line: ' + meta);
  assert.ok(meta.indexOf('tsk-paused') < meta.indexOf('tsk-revised') && meta.indexOf('tsk-revised') < meta.indexOf('>added '), 'it sits after "project paused" and before "added": ' + meta);
  assert.equal((html.match(/new input since built/g) || []).length, 1, 'said more than once on the row');
  // No rule of its own: it takes the meta line's span style, as .tsk-paused does (and so no colour, pill or left bar).
  const css = PAGE.slice(0, PAGE.indexOf('</style>'));
  assert.ok(css.includes('.tsk-paused'), 'CONTROL: the style block read here is the one that names .tsk-paused');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /\.tsk-revised/, 'tsk-revised was given a style rule of its own');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /\.tsk-paused/, 'premise: tsk-paused has no rule of its own either');
});

test('a note stays in front of it, and a note that ends its own sentence gets no second full stop', () => {
  const at = { builtInputAt: '2026-11-01T11:50:00Z', builtWaitingOn: undefined };
  assert.equal(textOf(builtLineOf(row(Object.assign({ builtNote: 'the file is in the folder' }, at)))),
    'Marked built by ' + NAME + ' 2 hours ago: the file is in the folder. New input 10 minutes ago. Undo');
  assert.equal(textOf(builtLineOf(row(Object.assign({ builtNote: 'It is in the folder.' }, at)))),
    'Marked built by ' + NAME + ' 2 hours ago: It is in the folder. New input 10 minutes ago. Undo');
  assert.equal(textOf(builtLineOf(row(at))), 'Marked built by ' + NAME + ' 2 hours ago. New input 10 minutes ago. Undo');
  // Review 2: a note that ends its sentence inside a quote or a bracket, in an ellipsis or in a colon gets no second mark.
  const tail = (builtNote) => textOf(builtLineOf(row(Object.assign({ builtNote }, at)))).replace('Marked built by ' + NAME + ' 2 hours ago: ', '');
  assert.equal(tail('She said "done."'), 'She said &quot;done.&quot; New input 10 minutes ago. Undo');   // textOf strips tags, not esc's entities
  assert.equal(tail('It is done (see the folder.)'), 'It is done (see the folder.) New input 10 minutes ago. Undo');
  assert.equal(tail('More to come\u2026'), 'More to come\u2026 New input 10 minutes ago. Undo');
  assert.equal(tail('Still to do:'), 'Still to do: New input 10 minutes ago. Undo');
  assert.equal(tail('Is it right?'), 'Is it right? New input 10 minutes ago. Undo');
  // CONTROLS: a note that does not end its sentence gets the stop, bracket or not.
  assert.equal(tail('the file is in the folder'), 'the file is in the folder. New input 10 minutes ago. Undo');
  assert.equal(tail('in the folder (the shared one)'), 'in the folder (the shared one). New input 10 minutes ago. Undo');
});

test('a time ahead of this device\'s clock leaves no stray space, and still says there is new input', () => {
  const line = textOf(builtLineOf(row({ builtInputAt: '2026-11-01T12:30:00Z' })));
  assert.equal(line, 'Marked built by ' + NAME + ' 2 hours ago, waiting on you. New input. Undo');
});

test('a closed row, or one with no mark, says nothing even if the field is sent', () => {
  const closed = row({ state: 'closed', closedAt: '2026-11-01T11:55:00Z', builtInputAt: '2026-11-01T11:50:00Z' });
  assert.doesNotMatch(closed, /New input|new input since built/);
  const unmarked = row({ state: 'assigned', builtAt: undefined, builtBy: undefined, builtInputAt: '2026-11-01T11:50:00Z' });
  assert.doesNotMatch(unmarked, /New input|new input since built/);
  assert.match(row({ builtInputAt: '2026-11-01T11:50:00Z' }), /New input/, 'CONTROL: the same field on an open built row is said');
});

test('a built task sitting under Needs your decision says it too (the built sentence is on any marked open row)', () => {
  const html = row({ state: 'decision', builtInputAt: '2026-11-01T11:50:00Z' });
  assert.match(textOf(builtLineOf(html)), /New input 10 minutes ago\. Undo$/);
  assert.ok(metaOf(html).includes('new input since built'));
});

test('no em dash in the new words, and the page says them in one place each', () => {
  const dash = String.fromCharCode(0x2014);
  const html = row({ builtInputAt: '2026-11-01T11:50:00Z' });
  assert.equal(html.includes(dash), false);
  assert.equal(SCRIPT.split('<span class="tsk-newinput">New input').length - 1, 1, 'the sentence is written more than once in the page');
  // Review 2: the row states the fact only. The inference it used to add is nowhere in the page.
  assert.equal(PAGE.includes('may change' + ' again'), false, 'the page still says what the new input means');
  assert.ok(PAGE.includes('new input since built'), 'CONTROL: the page text searched is the one with the new words');
  assert.equal(SCRIPT.split("esc('new input since built')").length - 1, 1, 'the meta words are written more than once in the page');
});
