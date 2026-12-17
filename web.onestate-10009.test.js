'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10009 review 5: every branch of the page's one-state overlay (memberWithOneState), lifted from web/index.html
 * and run in node, so the rules hold without a browser: no card, in step, out of step (state; a question's words),
 * an untied window, a member only the board poll carries (the engine's #6341 quiet kept), a held question that is also
 * red, a project id the page does not know, and running twice.
 *
 *   node --test web.onestate-10009.test.js
 */
const os = require('node:os');
const SANDBOX = require('node:fs').mkdtempSync(require('node:path').join(os.tmpdir(), 'kosmos-onestate-10009-'));
/* Sandboxed before fleet and projects are required (engine/projects-needsquiet-6341.test.js's harness): real cards and
   real member rows, never hand-built ones (fixture-discipline). */
process.env.AGENT_WORKFORCE_DATA = require('node:path').join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = require('node:path').join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = require('node:path').join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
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
function constBlock(name) {
  const m = RAW.match(new RegExp('^const ' + name + ' = \\[[\\s\\S]*?\\];', 'm'));
  assert.ok(m, name + ' vanished from web/index.html');
  return m[0];
}

function limit(name) {
  const m = RAW.match(new RegExp('^const ' + name + ' = \\d+;', 'm'));
  assert.ok(m, name + ' vanished from web/index.html');
  return m[0];
}

/* The overlay with a given board poll (LAST) and known projects; nothing else from the page. times.askedAt is when the
   board poll in LAST was sent (LAST_ASKED_AT), times.pjAt when the projects poll was (PJ_ASKED_AT); LAST_AT is now. */
function overlay(LAST, PROJECTS = [{ id: 'p1' }], times = {}) {
  const stale = RAW.match(/^const ONE_STATE_STALE_MS = \d+;/m);
  assert.ok(stale, 'ONE_STATE_STALE_MS vanished from web/index.html');
  // eslint-disable-next-line no-new-func
  return new Function('LAST', 'PROJECTS', 'LAST_AT', 'LAST_ASKED_AT', 'PJ_ASKED_AT', [
    'const DM_SPOKE_AT = new Map();',
    stale[0],
    constBlock('ONE_STATE_FIELDS'),
    pageFnSource('memberInStep'),
    pageFnSource('workingSampleIsStale'),
    pageFnSource('agentStateOf'),
    'const BOARD_SHAKY_AT = ' + (times.shakyAt || 0) + ';',
    pageFnSource('boardReadingBehind'),
    pageFnSource('boardReadingStale'),
    limit('ONE_STATE_STEADY_MS'),
    pageFnSource('boardReadingStaleFor'),
    pageFnSource('memberPresent'),
    pageFnSource('boardCardOf'),
    pageFnSource('memberWithOneState'),
    'return { memberWithOneState, memberPresent };',
  ].join('\n'))(LAST, PROJECTS, Date.now(), times.askedAt == null ? Date.now() : times.askedAt, times.pjAt == null ? Date.now() : times.pjAt);
}
const fleet = require('./test-support/fleet');
const projects = require('./engine/projects');
const WORK = nodePath.join(SANDBOX, 'work');
fs.mkdirSync(WORK, { recursive: true });
const PROJECT = projects.create({ name: 'One', folder: (() => { const d = nodePath.join(WORK, 'one'); fs.mkdirSync(d, { recursive: true }); return d; })(), agents: ['a'] });
/* A real board card for agent a, with the fields under test laid on. */
function card(n, more) {
  const board = fleet.install([fleet.agent(n, { state: 'idle' })]);   // a real card; the state under test is laid on below
  try { return { ...board.agents[0], ...more }; } finally { board.restore(); }
}
/* A real projects-poll member row for a (on the live roster, or not), with the projects reading under test laid on. */
function member(n, more) {
  const onRoster = !more || more.present !== false;
  const board = fleet.install(onRoster ? [fleet.agent(n, { state: 'idle' })] : []);
  try {
    const row = projects.list(board.agents).find((p) => p.id === PROJECT.id).agents.find((x) => x.sessionName === n);
    return { ...row, ...more };
  } finally { board.restore(); }
}

test('kosmos#10009: no board card, the projects reading stands unchanged', () => {
  const { memberWithOneState } = overlay([]);
  const m = member('a', { state: 'idle', needsYouHere: null });
  assert.equal(memberWithOneState(m), m);
});

test('kosmos#10009: in step, the card\'s state is laid over and the project\'s own flags are kept', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'needs_you', because: 'Which?', stateReportedBy: 'agent' })]);
  const r = memberWithOneState(member('a', { state: 'needs_you', because: 'Which?', needsYouHere: 'question', needsYouKey: 'question:Which?' }));
  assert.equal(r.state, 'needs_you');
  assert.equal(r.needsYouHere, 'question');
  assert.equal(r.needsYouKey, 'question:Which?');
  assert.equal(r.oneState, true);
});

test('kosmos#10009: out of step (the state, or a question\'s words), the project\'s flags wait for the next projects poll', () => {
  let { memberWithOneState } = overlay([card('a', { state: 'working' })]);
  // A real reason (rebase review 4): the projects poll saw a trust prompt the card no longer shows (it is working now).
  let r = memberWithOneState(member('a', { state: 'needs_trust', needsYouHere: 'trust', needsYouKey: 'trust' }));
  assert.equal(r.state, 'working');
  assert.deepEqual([r.needsYouHere, r.needsYouKey], [null, null]);
  assert.equal(r.needsYouQuiet, null, 'review 6: out of step quieted the card own red as well (the engine sent no quiet)');
  ({ memberWithOneState } = overlay([card('a', { state: 'needs_you', because: 'A new question?' })]));
  r = memberWithOneState(member('a', { state: 'needs_you', because: 'The old one?', needsYouHere: 'question', needsYouKey: 'question:The old one?' }));
  assert.deepEqual([r.needsYouHere, r.needsYouKey], [null, null], 'Dismiss would send the old question\'s key');
});

test('kosmos#10009: an untied window keeps its screen\'s state, is quiet here, and borrows neither its words nor a project', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'needs_you', isNamedOurs: false, because: 'screen words', stateProject: 'p1' })]);
  const r = memberWithOneState(member('a', { state: 'unknown', tied: false, because: 'something is running under this name', needsYouHere: null }));
  assert.equal(r.state, 'needs_you');
  assert.equal(r.needsYouQuiet, true);
  assert.equal(r.because, 'something is running under this name', 'the engine\'s wording for an untied window was replaced');
  assert.notEqual(r.stateProject, 'p1', 'the project of an untied window was borrowed');
});

test('kosmos#10009 review 5: a member only the board poll carries keeps the engine\'s #6341 quiet (paused, silent room)', () => {
  /* Not 'dismissed' (rebase review 4): the engine no longer sends a dismissal for a member off its live roster
     (engine/projects-stall-10009.test.js pins that); the page keeps whatever quiet the engine does send. */
  const { memberWithOneState, memberPresent } = overlay([card('a', { state: 'needs_trust', running: false })]);
  for (const because of ['paused', 'inactive']) {
    const q = { reason: 'elsewhere', because };
    const r = memberWithOneState(member('a', { present: false, tied: false, state: 'unknown', needsYouHere: null, needsYouQuiet: q, needsYouKey: null }));
    assert.deepEqual(r.needsYouQuiet, q, because + ': the engine\'s quiet was wiped');
    assert.equal(r.state, 'needs_trust');
  }
  const loud = memberWithOneState(member('a', { present: false, tied: false, state: 'unknown', needsYouHere: null, needsYouQuiet: null }));
  assert.equal(loud.needsYouQuiet, null, 'CONTROL: with no quiet from the engine, its card\'s red stands');
  assert.equal(memberPresent(loud), true, 'a board card makes it present for the row and the notice alike');
});

test('kosmos#10009 review 5: a held question that is also red (a failed restart, a crash loop) is not held', () => {
  for (const red of [{ disruption: { failed: true } }, { crashLoop: { looping: true } }]) {
    const { memberWithOneState } = overlay([card('a', Object.assign({ state: 'needs_you', stateHeld: true }, red))]);
    assert.equal(memberWithOneState(member('a', { state: 'needs_you' })).stateHeld, false, JSON.stringify(red));
  }
  const { memberWithOneState } = overlay([card('a', { state: 'needs_you', stateHeld: true })]);
  assert.equal(memberWithOneState(member('a', { state: 'needs_you' })).stateHeld, true, 'CONTROL: a calm held question is held');
});

test('kosmos#10009 review 5: a project id the page does not know is not borrowed', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'needs_you', stateProject: 'gone' })]);
  assert.equal(memberWithOneState(member('a', { state: 'needs_you', stateProject: null })).stateProject, null);
  const known = overlay([card('a', { state: 'needs_you', stateProject: 'p1' })]).memberWithOneState(member('a', { state: 'needs_you' }));
  assert.equal(known.stateProject, 'p1', 'CONTROL: a known project is');
});

test('kosmos#10009: laid over once (the notice and the row both ask)', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'working' })]);
  const once = memberWithOneState(member('a', { state: 'idle', needsYouHere: null }));
  assert.equal(memberWithOneState(once), once);
});

test('kosmos#10009 review 6: a board reading well behind the projects one is not laid over (the board poll failing)', () => {
  const now = Date.now();
  const m = member('a', { state: 'needs_you', needsYouHere: 'question' });
  const stale = overlay([card('a', { state: 'idle' })], undefined, { askedAt: now - 60000, pjAt: now });
  assert.equal(stale.memberWithOneState(m), m, 'a minute-old board card was laid over a fresh projects reading');
  const fresh = overlay([card('a', { state: 'idle' })], undefined, { askedAt: now - 2000, pjAt: now });
  assert.equal(fresh.memberWithOneState(m).state, 'idle', 'CONTROL: a board reading one poll behind is laid over');
});

test('kosmos#10009 review 7: a counted reason the card still shows stays in step though its state word flips', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'working', crashLoop: { looping: true, count: 4 } })]);
  const r = memberWithOneState(member('a', { state: 'idle', crashLoop: { looping: true, count: 4 }, needsYouHere: 'crash_loop', needsYouKey: 'crash_loop' }));
  assert.equal(r.needsYouHere, 'crash_loop', 'a looping agent between runs dropped its counted reason');
  assert.equal(r.needsYouKey, 'crash_loop', 'its Dismiss key would no longer match the engine\'s');
  assert.notEqual(r.pjPending, true);
});

test('kosmos#10009 (rebase review): EVERY counted reason the card still shows stays in step though its state word flips (kos_refused included)', () => {
  /* One row per reason engine/projects.js NEEDS_REASONS can give a member ('question' is judged by its because, 'other' and
     'elsewhere' have no card field), with the card field that keeps it. The working/idle flip is the out-of-step case. */
  const listed = fs.readFileSync(nodePath.join(__dirname, 'engine', 'projects.js'), 'utf8').match(/^const NEEDS_REASONS = \[([^\]]+)\];/m);
  assert.ok(listed, 'NEEDS_REASONS vanished from engine/projects.js');
  const reasons = [...listed[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
  assert.ok(reasons.includes('kos_refused') && reasons.includes('delivery_stall'), 'the engine\'s list was not read');
  const keeps = {
    trust: { state: 'needs_trust' }, crash_loop: { crashLoop: { looping: true, count: 4 } },
    stuck_auth: { stuckError: { stuck: true, state: 'auth_failed' } }, gave_up: { state: 'connection_lost', reconnect: { phase: 'gave_up' } },
    own_bound: { ownBound: { raised: true, items: [{ cls: 'gaveup' }] } }, kos_refused: { ownBound: { raised: true, items: [{ cls: 'kosrefused' }] } },
    delivery_stall: { deliveryStall: { since: new Date().toISOString(), count: 2 } },
  };
  /* Both ways (rebase review 2): every reason listed in NEEDS_REASONS has a row here, so a reason added to that list but
     not to memberInStep fails this test, not only a row whose reason the engine dropped. */
  for (const r of reasons) if (!['question', 'other', 'elsewhere'].includes(r)) assert.ok(r in keeps, r + ' has no memberInStep case (add one, and a row here)');
  for (const why of Object.keys(keeps)) {
    assert.ok(reasons.includes(why), why + ' is no longer one of the engine\'s reasons');
    const onCard = { state: 'working', ...keeps[why] };
    const onRow = { state: 'idle', ...keeps[why], needsYouHere: why, needsYouKey: why };
    // trust and gave_up carry a state of their own in `keeps`; the row's word is set back to idle so it differs from the card's.
    if (why === 'trust' || why === 'gave_up') onRow.state = 'idle';
    const r = overlay([card('a', onCard)]).memberWithOneState(member('a', onRow));
    assert.equal(r.needsYouHere, why, why + ': a member whose card still shows it dropped its counted reason');
    assert.notEqual(r.pjPending, true, why + ': marked pending though its card still shows the reason');
  }
  /* CONTROL: the same flip with the card no longer showing it is out of step. */
  const gone = overlay([card('a', { state: 'working' })]).memberWithOneState(member('a', { state: 'idle', needsYouHere: 'kos_refused', needsYouKey: 'kos_refused' }));
  assert.equal(gone.pjPending, true, 'CONTROL: a reason the card no longer shows is not held in step');
});

test('kosmos#10009 review 7: out of step, the member is marked pending, so the notice waits for the projects poll', () => {
  const { memberWithOneState } = overlay([card('a', { state: 'needs_you', stateReportedBy: 'agent', because: 'New?', stateProject: 'p1' })]);
  const r = memberWithOneState(member('a', { state: 'idle', needsYouHere: null }));
  assert.equal(r.pjPending, true, 'an out-of-step member would be listed with words and a Dismiss key the engine has not given');
  const inStep = overlay([card('a', { state: 'idle' })]).memberWithOneState(member('a', { state: 'idle' }));
  assert.notEqual(inStep.pjPending, true, 'CONTROL: in step, nothing is pending');
});

test('kosmos#10009 review 8: a stale board reading does not make an off-roster member present either', () => {
  const now = Date.now();
  const m = member('a', { present: false, tied: false, state: 'unknown' });
  const stale = overlay([card('a', { state: 'stopped', running: false })], undefined, { askedAt: now - 60000, pjAt: now });
  assert.equal(stale.memberPresent(m), false, 'a minute-old board card made a member we cannot see read as present');
  const fresh = overlay([card('a', { state: 'stopped', running: false })], undefined, { askedAt: now - 2000, pjAt: now });
  assert.equal(fresh.memberPresent(m), true, 'CONTROL: a fresh board card does');
});

test('kosmos#10009 rebase review 5: every card field the row\'s word, red and dot are read from is laid over (main\'s reportsOff included)', () => {
  /* A field main adds to stateCopyOf, cardStOf or memberDotClass but not to ONE_STATE_FIELDS splits the agent's own page
     from the project row (reportsOff, kosmos#10422: "Not reporting" on the page, "Idle" on the row). */
  const fields = RAW.match(/^const ONE_STATE_FIELDS = (\[[\s\S]*?\]);/m);
  assert.ok(fields, 'ONE_STATE_FIELDS vanished from web/index.html');
  const list = [...fields[1].matchAll(/'([A-Za-z]+)'/g)].map((x) => x[1]);
  assert.ok(list.includes('reportsOff'), 'reportsOff is not laid over: a Windows agent reads Not reporting on its page and Idle on the row');
  for (const name of ['stateCopyOf', 'cardStOf', 'memberDotClass']) {
    const src = pageFnSource(name);
    const read = new Set();
    for (const x of src.matchAll(/\b(?:a|m|card|c|row)\.([A-Za-z]+)\b/g)) read.add(x[1]);
    for (const x of src.matchAll(/'([A-Za-z]+)' in (?:a|m|card|c|row)\b/g)) read.add(x[1]);
    assert.ok(read.size > 0, name + ': no field read was found (the pattern no longer matches the page)');
    const missing = [...read].filter((f) => !list.includes(f));
    assert.deepEqual(missing, [], name + ' reads fields the overlay never lays over');
  }
});

test('kosmos#10059: an unsteady board poll is not laid over a member, but a member only it knows keeps its red', () => {
  const now = Date.now(), times = { askedAt: now, pjAt: now, shakyAt: now - 5000 };
  const on = member('a', { state: 'idle', needsYouHere: null });
  assert.equal(overlay([card('a', { state: 'working' })], undefined, times).memberWithOneState(on), on, 'an unsteady board reading was laid over a member the projects poll reads');
  const off = member('a', { present: false, tied: false, state: 'unknown', needsYouHere: null, needsYouQuiet: null });
  const page = overlay([card('a', { state: 'needs_trust', running: false })], undefined, times);
  assert.equal(page.memberWithOneState(off).state, 'needs_trust', 'an agent waiting on a trust prompt lost its red while the board poll was unsteady');
  assert.equal(page.memberPresent(off), true);
});

test('kosmos#10059: the 15 s rule is applied to the two send times (a board poll asked 16 s before the projects poll is stale)', () => {
  const now = Date.now();
  const m = member('a', { state: 'needs_you', needsYouHere: 'question' });
  // A board poll sent 16 s before the projects poll, answering after it (a slow /api/status): its reading is the older.
  const late = overlay([card('a', { state: 'idle' })], undefined, { askedAt: now - 16000, pjAt: now });
  assert.equal(late.memberWithOneState(m), m, 'a board reading asked 16 s before the projects one was laid over it');
  const near = overlay([card('a', { state: 'idle' })], undefined, { askedAt: now - 4000, pjAt: now });
  assert.equal(near.memberWithOneState(m).state, 'idle', 'CONTROL: one asked 4 s before is laid over');
});

test('kosmos#10059: each poll stamps the moment it was sent, not the moment its answer landed', () => {
  const tickSrc = pageFnSource('tick');
  assert.match(tickSrc, /const pollStartAt = Date\.now\(\);/, 'tick no longer notes when its poll went out');
  assert.match(tickSrc, /const askedAt = early && typeof early\.at === 'number' \? early\.at : pollStartAt;/, 'the board reading is not stamped with its poll\'s send time (or the start-up request\'s, for the first poll)');
  assert.match(tickSrc, /LAST_ASKED_AT = askedAt;/, 'the board reading is not stamped with its send time');
  // Judged against the reading it replaces, so before LAST and its stamp are stored.
  assert.match(tickSrc, /!boardPollLanded\(pollSeq, askedAt, Date\.now\(\)\)\) return;[^\n]*\n\s*LAST = data\.agents;/, 'tick does not judge the answer before storing it');
  // Stamped with the reading it describes, before any painter reads boardReadingStale off the new LAST: between the
  // two lines there is only a comment and the typeof guard.
  const set = tickSrc.indexOf('LAST = data.agents;');
  const stamp = tickSrc.indexOf('LAST_ASKED_AT = ');
  assert.ok(set !== -1 && stamp > set, 'LAST_ASKED_AT is not set after LAST');
  const between = tickSrc.slice(set + 'LAST = data.agents;'.length, stamp).replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
  assert.equal(between, "if(typeofLAST_ASKED_AT!=='undefined')", 'code runs between storing LAST and stamping its send time');
  const pj = pageFnSource('loadProjects');
  const asked = pj.indexOf('const askedAt = Date.now();');
  const sent = pj.indexOf("await fetch('/api/projects')");
  assert.ok(asked !== -1 && sent !== -1 && asked < sent, 'the projects poll does not note its send time before it asks');
  assert.match(pj, /PJ_ASKED_AT = askedAt;/, 'the projects reading is not stamped with its send time');
});

test('kosmos#11361: for a reason that carries a delivery stall, the stall half must agree too, or the Dismiss key waits', () => {
  const stall = { since: new Date().toISOString(), count: 2 };
  const keeps = {
    crash_loop: { crashLoop: { looping: true, count: 4 } },
    own_bound: { ownBound: { raised: true, items: [{ cls: 'gaveup' }] } },
    kos_refused: { ownBound: { raised: true, items: [{ cls: 'kosrefused' }] } },
  };
  for (const why of Object.keys(keeps)) {
    /* The stall cleared on the card since the projects poll: the row's key still names it. */
    const cleared = overlay([card('a', { state: 'idle', ...keeps[why] })])
      .memberWithOneState(member('a', { state: 'idle', ...keeps[why], deliveryStall: stall, needsYouHere: why, needsYouKey: why + '+delivery_stall' }));
    assert.equal(cleared.pjPending, true, why + ': a stall that cleared on the card kept the projects poll\'s with-stall key');
    assert.equal(cleared.needsYouKey, null, why + ': the stale with-stall key would be sent by a Dismiss');
    /* A stall began on the card since the projects poll: the row's key is still the bare reason. */
    const began = overlay([card('a', { state: 'idle', ...keeps[why], deliveryStall: stall })])
      .memberWithOneState(member('a', { state: 'idle', ...keeps[why], needsYouHere: why, needsYouKey: why }));
    assert.equal(began.pjPending, true, why + ': a stall that began on the card kept the bare key');
    assert.equal(began.needsYouKey, null, why + ': the stale bare key would be sent by a Dismiss');
    /* CONTROL: both readings agree on the stall, and the state word flips (the case review 7 keeps in step). */
    const agree = overlay([card('a', { state: 'working', ...keeps[why], deliveryStall: stall })])
      .memberWithOneState(member('a', { state: 'idle', ...keeps[why], deliveryStall: stall, needsYouHere: why, needsYouKey: why + '+delivery_stall' }));
    assert.notEqual(agree.pjPending, true, why + ' CONTROL: readings that agree on the stall were held back');
    assert.equal(agree.needsYouKey, why + '+delivery_stall', why + ' CONTROL: the current with-stall key was dropped');
  }
});

test('kosmos#11361: the page\'s list of reasons that carry a stall is the engine\'s STALL_COMPOUNDABLE', () => {
  const eng = fs.readFileSync(nodePath.join(__dirname, 'engine', 'projects.js'), 'utf8').match(/^const STALL_COMPOUNDABLE = \[([^\]]+)\];/m);
  assert.ok(eng, 'STALL_COMPOUNDABLE vanished from engine/projects.js');
  const page = pageFnSource('memberInStep').match(/const withStall = \[([^\]]+)\]\.includes\(why\)/);
  assert.ok(page, 'memberInStep no longer names the reasons that carry a stall');
  const names = (s) => [...s.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  assert.deepEqual(names(page[1]), names(eng[1]), 'the page and the engine disagree on which reasons carry a stall');
});
