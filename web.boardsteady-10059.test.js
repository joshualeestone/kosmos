'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10059, reopened 12-15: whole runs of polls through the page's own functions, lifted from web/index.html.
 * The first fix compared the two readings rightly once, and a run of late or missing board polls still made a member
 * row alternate, so these count what the row says over minutes, not one comparison.
 *
 *   node --test web.boardsteady-10059.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const RAW = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function pageFnSource(name) {
  const start = RAW.indexOf('function ' + name + '(');
  assert.ok(start > -1, name + ' vanished from web/index.html');
  let depth = 0;
  for (let k = RAW.indexOf('{', start); k < RAW.length; k += 1) {
    if (RAW[k] === '{') depth += 1;
    else if (RAW[k] === '}') { depth -= 1; if (depth === 0) return RAW.slice(start, k + 1); }
  }
  throw new Error('unbalanced ' + name);
}
function limit(name) {
  const m = RAW.match(new RegExp('^const ' + name + ' = \\d+;', 'm'));
  assert.ok(m, name + ' vanished from web/index.html');
  return m[0];
}

/* Both polls go out every 5 s. board(i, at) gives the i-th board poll's answer time in ms, or null for one that never
   answers; the projects poll goes out a second later and answers in 0.3 s. The board reading says working and the
   projects one idle throughout, so every change counted is the page changing its mind, never the agent.
   projects(i) is the projects poll's answer time, null for none. hold: false leaves out boardPollLanded, the rule under
   test; storeOlder: true ignores its word that an answer is older than the one held. */
function runPolls({ ms, board, projectsFrom = 0, quietFrom = null, quietTo = null, inFlightLost = false, projects = () => 300, hold = true, storeOlder = false }) {
  // eslint-disable-next-line no-new-func
  const page = new Function([
    'let LAST_ASKED_AT = 0, PJ_ASKED_AT = 0, LAST_POLL_SEQ = 0, BOARD_SHAKY_AT = 0;',
    limit('ONE_STATE_STALE_MS'), limit('ONE_STATE_STEADY_MS'), limit('ONE_STATE_POLL_GAP_MS'),
    pageFnSource('boardReadingBehind'), pageFnSource('boardReadingStale'), pageFnSource('boardPollLanded'),
    'return {',
    '  board(seq, at, now) { ' + (hold ? 'if (!boardPollLanded(seq, at, now) && !' + storeOlder + ') return;' : '') + ' LAST_ASKED_AT = at; },',
    '  projects(at) { PJ_ASKED_AT = at; },',
    '  stale: boardReadingStale, shaky: () => BOARD_SHAKY_AT > 0, seen: () => LAST_ASKED_AT > 0 && PJ_ASKED_AT > 0 };',
  ].join('\n'))();
  const T0 = 1e12, events = [];
  let seq = 0;
  for (let t = 0; t < ms; t += 5000) {
    if (quietFrom !== null && t >= quietFrom && t < quietTo) continue;   // asleep: no poll goes out
    const n = ++seq;
    let took = board(n, t);
    if (inFlightLost && quietFrom !== null && t < quietFrom && t + 5000 >= quietFrom) took = null;   // out when the computer slept
    if (took !== null) events.push({ at: t + took, go: () => page.board(n, T0 + t, T0 + t + took) });
    const pj = projects(n);
    if (t >= projectsFrom && pj !== null) events.push({ at: t + 1000 + pj, go: () => page.projects(T0 + t + 1000) });
  }
  events.sort((a, b) => a.at - b.at);
  const says = [];
  let everShaky = false;
  for (const e of events) {
    e.go();
    everShaky = everShaky || page.shaky();
    if (!page.seen()) continue;
    const word = page.stale() ? 'idle' : 'working';
    if (!says.length || says[says.length - 1].word !== word) says.push({ at: e.at, word });
  }
  return { changes: says.length - 1, says, shaky: page.shaky(), everShaky };
}
const everyNth = (n, took) => (i) => (n === 1 || i % n === 1 ? took : null);
const TEN_MINUTES = 600000;

test('kosmos#10059: a board poll that answers only now and then does not make a member row alternate', () => {
  for (const [label, board] of [
    ['9 s late, 1 in 2 answers', everyNth(2, 9000)],
    ['9 s late, 1 in 3 answers', everyNth(3, 9000)],
    ['9 s late, 1 in 4 answers', everyNth(4, 9000)],
    ['quick, 1 in 4 answers', everyNth(4, 300)],
    ['quick, 1 in 6 answers', everyNth(6, 300)],
  ]) {
    const got = runPolls({ ms: TEN_MINUTES, board });
    assert.ok(got.changes <= 1, label + ': the row changed ' + got.changes + ' times in ten minutes: ' + JSON.stringify(got.says.slice(0, 6)));
  }
  const without = runPolls({ ms: TEN_MINUTES, board: everyNth(3, 9000), hold: false });
  assert.ok(without.changes > 20, 'CONTROL: without the steadiness rule the same polls must alternate; got ' + without.changes);
});

test('kosmos#10059: a board poll that keeps up, quick or slow, is always the reading used', () => {
  for (const took of [300, 4000, 9000]) {
    const got = runPolls({ ms: TEN_MINUTES, board: everyNth(1, took) });
    assert.deepEqual(got.says.map((x) => x.word), ['working'], took + ' ms');
  }
});

test('kosmos#10059: answers landing out of order do not make the row alternate (nothing is lost, latency varies)', () => {
  // Review 1: every eighth poll is quick and the one before it slow, so the older answer lands last.
  const board = (i) => (i % 8 === 4 || i % 8 === 6 || i % 8 === 7 ? 9900 : i % 8 === 5 ? 300 : 4000);
  assert.equal(runPolls({ ms: TEN_MINUTES, board }).changes, 0);
  const without = runPolls({ ms: TEN_MINUTES, board, storeOlder: true });
  assert.ok(without.changes > 5, 'CONTROL: storing the older answer must make the same polls alternate; got ' + without.changes);
});

test('kosmos#10059: with both polls poor, the row settles on one reading', () => {
  const got = runPolls({ ms: TEN_MINUTES, board: everyNth(3, 9000), projects: (i) => (i % 5 === 1 ? 300 : null) });
  assert.ok(got.changes <= 1, 'changed ' + got.changes + ' times: ' + JSON.stringify(got.says.slice(0, 6)));
});

test('kosmos#10059: after an outage the board reading comes back once it has kept up for a minute, and stays', () => {
  const got = runPolls({ ms: 400000, board: (i, t) => (t >= 60000 && t < 120000 ? null : 300) });
  assert.deepEqual(got.says.map((x) => x.word), ['working', 'idle', 'working']);
  assert.ok(got.says[2].at >= 180000 && got.says[2].at <= 190000, 'it came back at ' + got.says[2].at + ' ms; the board answered again at 120300');
  assert.equal(got.everShaky, true, 'CONTROL: a real outage is seen as one');
  assert.equal(got.shaky, false);
});

test('kosmos#10059: waking from sleep, or opening a project late, is not the board failing', () => {
  const woke = runPolls({ ms: 4000000, board: everyNth(1, 2000), quietFrom: 60000, quietTo: 3660000 });
  assert.equal(woke.everShaky, false, 'an hour asleep was counted as an hour of failed polls');
  assert.equal(woke.says[woke.says.length - 1].word, 'working');
  const lost = runPolls({ ms: 4000000, board: everyNth(1, 2000), quietFrom: 60000, quietTo: 3660000, inFlightLost: true });
  assert.equal(lost.everShaky, false, 'the poll that was out when the computer slept was counted as the board failing');
  assert.equal(lost.says[lost.says.length - 1].word, 'working');
  const late = runPolls({ ms: 300000, board: everyNth(1, 300), projectsFrom: 200000 });
  assert.equal(late.changes, 0);
  const first = runPolls({ ms: 100000, board: (i) => (i < 5 ? null : 300) });
  assert.equal(first.everShaky, false, 'the first answer, however late, has no reading before it to have gone stale');
});

test('kosmos#10059: a clock set back does not stretch the wait', () => {
  // eslint-disable-next-line no-new-func
  const after = new Function(['let LAST_ASKED_AT = 1e12, PJ_ASKED_AT = 1e12, LAST_POLL_SEQ = 1, BOARD_SHAKY_AT = 1e12;',
    limit('ONE_STATE_STALE_MS'), limit('ONE_STATE_STEADY_MS'), limit('ONE_STATE_POLL_GAP_MS'), pageFnSource('boardReadingBehind'), pageFnSource('boardPollLanded'),
    'return (now) => { boardPollLanded(2, now, now); return BOARD_SHAKY_AT; };'].join('\n'))();
  assert.equal(after(1e12 + 5000), 1e12, 'CONTROL: five seconds on, the wait still stands');
  assert.equal(after(1e12 - 3600000), 0, 'an hour set back kept the wait for an hour');
});

test('kosmos#10059: an unsteady board reading is still used when the projects reading is the older one', () => {
  const stale = (pjAt) => new Function('LAST_ASKED_AT', 'PJ_ASKED_AT', 'BOARD_SHAKY_AT', [limit('ONE_STATE_STALE_MS'), limit('ONE_STATE_STEADY_MS'),   // eslint-disable-line no-new-func
    pageFnSource('boardReadingBehind'), pageFnSource('boardReadingStale'), 'return boardReadingStale();'].join('\n'))(1e12, pjAt, 1e12);
  assert.equal(stale(1e12 - 61000), false, 'a projects reading over a minute old reading was preferred over a board answer that just landed');
  assert.equal(stale(1e12 - 30000), true, 'a projects reading 30 s behind gave way: with both polls poor the row would alternate');
  assert.equal(stale(1e12), true, 'CONTROL: with both readings current, an unsteady board is not used');
});

test('kosmos#10059: the board poll repaints an open project, and nothing while it is out of sight or a question is open', () => {
  const run = (over) => {
    const st = { current: 'p1', hidden: false, panelHidden: false, addHidden: true, confirmHidden: true, ...over };
    let painted = 0;
    const els = { 'panel-projects': { hidden: st.panelHidden }, 'pj-add-view': { hidden: st.addHidden }, 'pj-one-confirm': { hidden: st.confirmHidden } };
    // eslint-disable-next-line no-new-func
    new Function('PJ_CURRENT', 'document', 'paintOneProject', 'pjById', 'paintSettingsMembers', pageFnSource('pjRepaintOnBoardPoll') + '\npjRepaintOnBoardPoll();')(
      st.current, { hidden: st.hidden, getElementById: (id) => els[id] || null }, () => { painted += 1; }, () => ({ id: 'p1' }), () => {});
    return painted;
  };
  assert.equal(run({}), 1, 'CONTROL: an open, visible project is repainted');
  assert.equal(run({ hidden: true }), 0, 'a hidden browser tab');
  assert.equal(run({ panelHidden: true }), 0, 'another tab of Kosmos is showing');
  assert.equal(run({ addHidden: false }), 0, 'the add-project view is open');
  assert.equal(run({ confirmHidden: false }), 0, 'a removal is being confirmed');
  assert.equal(run({ current: null }), 0, 'no project is open');
});
