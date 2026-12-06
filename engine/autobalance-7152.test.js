'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
/* kosmos#7152 slice 2: which agents WOULD move off a Claude account that is running out, and where (engine/autobalance.js),
   and its setting (engine/autobalance-setting.js). Pure: rows in the /api/accounts shape, no files but the setting's. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ab = require('./autobalance');
const fleet = require('../test-support/fleet');

test.after(() => fleet.restore());

const NOW = Date.parse('2026-10-25T22:00:00Z');
const H = 3600000;
const row = (dir, o = {}) => {
  const r = { provider: 'anthropic', dir, email: `${dir}@example.test`, memoryShared: true, apiKey: false,
    connection: { badge: 'working' }, weekly: { usedPct: 20, resetsAt: NOW + 72 * H, at: NOW - H }, fiveHour: null,
    agentsHere: { names: [], complete: true }, ...o };
  if (r.agentsHere && r.agentsHere.complete === undefined) r.agentsHere = { ...r.agentsHere, complete: true };   // a list is whole unless a test says not
  return r;
};
const all = () => true;
/* Real board cards (snapshot().agents, wrapped so a field the producer does not emit throws), never hand-built ones
   (fixture-discipline.test.js). [name, state] pairs; looked up by name, since the board can hold other agents too. */
const realCards = (...specs) => {
  const b = fleet.install(specs.map(([name, state = 'idle']) => fleet.agent(name, { state })));
  return specs.map(([name]) => b.card(name));
};

test('#7152, kosmos#8846: agents on an account at 93% (at risk from 80%) that does not reset soon would move to the emptiest measured account', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 93, resetsAt: NOW + 35 * H }, agentsHere: { names: ['raph', 'leo'] } }),
    row('/u/.claude-b', { weekly: { usedPct: 40, resetsAt: NOW + 50 * H } }),
    row('/u/.claude-c', { weekly: { usedPct: 10, resetsAt: NOW + 100 * H } }),
  ];
  const d = ab.decide({ rows, movable: all, nowMs: NOW });
  assert.deepEqual(d.moves.map((m) => [m.agent, m.from, m.to]), [['leo', '/u/.claude-a', '/u/.claude-c'], ['raph', '/u/.claude-a', '/u/.claude-c']]);
  assert.match(d.moves[0].why, /93% of its weekly limit, which resets in 35 h/);
  rows[0].weekly.usedPct = 80;
  assert.equal(ab.decide({ rows, movable: all, nowMs: NOW }).moves.length, 2, 'kosmos#8846: at 80% it is at risk');
  rows[0].weekly.usedPct = 79;
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).moves, [], 'CONTROL: at 79% nothing is at risk');
});

test('#7152: an account that resets within six hours is waited out, not left', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 99, resetsAt: NOW + 5 * H }, agentsHere: { names: ['raph'] } }),
    row('/u/.claude-b', { weekly: { usedPct: 10, resetsAt: NOW + 50 * H } }),
  ];
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).moves, [], 'an account resetting in 5 h was left');
  rows[0].weekly.resetsAt = NOW + 7 * H;
  assert.equal(ab.decide({ rows, movable: all, nowMs: NOW }).moves.length, 1, 'CONTROL: resetting in 7 h, it is left');
});

test('#7152: a login that has stopped working is at risk whatever its usage', () => {
  for (const badge of ['rejected', 'signed_out']) {
    const rows = [
      row('/u/.claude-a', { connection: { badge }, weekly: null, agentsHere: { names: ['raph'] } }),
      row('/u/.claude-b'),
    ];
    const d = ab.decide({ rows, movable: all, nowMs: NOW });
    assert.equal(d.moves.length, 1, `a ${badge} login kept its agents`);
    assert.match(d.moves[0].why, /login has stopped working/);
  }
});

test('#7152: an account that is not measured is never a target, however empty it looks', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph'] } }),
    row('/u/.claude-b', { weekly: null }),
    row('/u/.claude-c', { weekly: { usedPct: 5, resetsAt: NOW - H } }),   // a week that has already reset
  ];
  const d = ab.decide({ rows, movable: all, nowMs: NOW });
  assert.deepEqual(d.moves, [], 'an unmeasured account was taken as headroom');
  assert.deepEqual(d.held, [{ from: '/u/.claude-a', why: d.held[0].why, agents: d.held[0].agents }], 'the page was not told nothing could take them');
  assert.ok(Array.isArray(d.held[0].agents) && d.held[0].agents.length > 0, 'kosmos#8862: the held entry does not name who is held');
  rows[1].weekly = { usedPct: 60, resetsAt: NOW + 10 * H };
  assert.equal(ab.decide({ rows, movable: all, nowMs: NOW }).moves[0].to, '/u/.claude-b', 'CONTROL: once measured, it is a target');
});

test('#7152: a target must be under 70%, with shared memory, signed in, and not an API key', () => {
  const from = () => row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph'] } });
  const cases = [
    ['at 70%', { weekly: { usedPct: 70, resetsAt: NOW + 40 * H } }],
    ['without shared memory', { memoryShared: false }],
    ['signed out', { connection: { badge: 'signed_out' } }],
    ['rejected', { connection: { badge: 'rejected' } }],
    ['an API key', { apiKey: true }],
    ['not offerable', { offerable: false }],
    ['at its five-hour limit', { fiveHour: { usedPct: 100, resetsAt: NOW + H } }],
  ];
  for (const [label, o] of cases) {
    const d = ab.decide({ rows: [from(), row('/u/.claude-b', o), row('/u/.claude-x', { apiKey: true })], movable: all, nowMs: NOW });
    assert.deepEqual(d.moves, [], `a target ${label} was chosen`);
  }
  assert.equal(ab.decide({ rows: [from(), row('/u/.claude-b', { weekly: { usedPct: 69, resetsAt: NOW + 40 * H } })], movable: all, nowMs: NOW }).moves.length, 1,
    'CONTROL: at 69% it is a target');
});

test('#7152: the same login in another folder is the same account, so it is never a target', () => {
  const rows = [
    row('/u/.claude', { email: 'Josh@example.test', organization: 'Org A', weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph'] } }),
    row('/u/.claude-d', { email: 'josh@example.test', organization: 'Org A', weekly: { usedPct: 10, resetsAt: NOW + 40 * H } }),
  ];
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).moves, [], 'agents were moved to the account they are on');
  rows[1].organization = 'Org B';
  assert.equal(ab.decide({ rows, movable: all, nowMs: NOW }).moves.length, 1, 'CONTROL: another organization is another account');
});

test('#7152: ties go to the earlier reset, then the folder, so the answer is stable', () => {
  /* Review 1: the earlier reset is on the folder that sorts LATER, so the reset rule and the folder rule disagree. */
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph'] } }),
    row('/u/.claude-b', { weekly: { usedPct: 30, resetsAt: NOW + 80 * H } }),
    row('/u/.claude-c', { weekly: { usedPct: 30, resetsAt: NOW + 20 * H } }),
  ];
  assert.equal(ab.decide({ rows, movable: all, nowMs: NOW }).moves[0].to, '/u/.claude-c', 'the later reset won a tie');
  rows[2].weekly.resetsAt = NOW + 80 * H;
  /* The folder that should win is listed LAST, so an order-keeping sort without the folder rule gets it wrong. */
  assert.equal(ab.decide({ rows: [rows[0], rows[2], rows[1]], movable: all, nowMs: NOW }).moves[0].to, '/u/.claude-b', 'a full tie was not settled by the folder');
});

test('#7152 review 1: an automatic target must be positively signed in; the page\'s bulk move still offers an unchecked one', () => {
  const from = row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph'] } });
  const unchecked = row('/u/.claude-b', { connection: { badge: 'unchecked' } });
  assert.deepEqual(ab.decide({ rows: [from, unchecked], movable: all, nowMs: NOW }).moves, [], 'agents would move onto a login nobody has checked');
  assert.equal(ab.bulkTargetable(unchecked, NOW), true, 'CONTROL: the page still offers it, labelled, as before');
  const unverified = row('/u/.claude-b', { connection: { badge: 'signed_in_unverified' } });
  assert.equal(ab.decide({ rows: [from, unverified], movable: all, nowMs: NOW }).moves.length, 1, 'CONTROL: a signed-in login is a target');
});

test('#7152 review 1: an at-risk account whose agent list may be short is named, so "nothing to move" is not the whole truth', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: [], complete: false } }),
    row('/u/.claude-b'),
  ];
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).short, ['/u/.claude-a'], 'a short list read as the whole list');
  rows[0].agentsHere.complete = true;
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).short, [], 'CONTROL: a whole list is not named');
  rows[0].weekly.usedPct = 50;
  rows[0].agentsHere.complete = false;
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).short, [], 'CONTROL: an account not at risk is not named');
});

test('#7152 review 1: every row the route sends carries the engine\'s answer, and a row that throws is not a target', () => {
  const rows = [row('/u/.claude-a'), row('/u/.claude-b', { memoryShared: false })];
  const bad = { get provider() { throw new Error('boom'); } };
  ab.markTargets([...rows, bad], NOW);
  assert.equal(rows[0].bulkTargetable, true);
  assert.equal(rows[1].bulkTargetable, false, 'CONTROL: a row the rule refuses says so');
  assert.equal(bad.bulkTargetable, false, 'a row that could not be read was left without an answer');
});

test('#7152 review 1: the route marks every Claude row and reads the switch before the decision can fail', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('ab.markTargets(claude, sentAt);');   // review 2: the clock as the answer is sent (review 3: one clock)
  assert.ok(at > 0, 'the route does not mark its Claude rows');
  assert.match(src.slice(Math.max(0, at - 400), at), /const sentAt = Date\.now\(\);/, 'the marks are not stamped with the clock as the answer is sent');
  const block = src.slice(at, src.indexOf('sendJson(res, 200, { accounts: [...claude', at));
  assert.match(block, /ab\.decide\(\{ rows: claude, movable, nowMs: sentAt, \.\.\.\(skipTarget \? \{ skipTarget \} : \{\}\), modelOf: ab\.modelOfFrom\(cards, sentAt\) \}\)/, 'the decision does not use the same clock as the marks');   // kosmos#8862: and each agent's model
  assert.match(block, /const movable = ab\.movableOnDemand\(\(\) => ab\.movableFor\(/, 'review 8: the route builds the movable test eagerly, so an unreadable roster fails every read');
  assert.ok(block.length > 0, 'CONTROL: the block is found whole');
  const read = block.indexOf('setting = autobalanceSetting.read()');
  const guarded = block.indexOf('try {', block.indexOf('const eligibleCount'));
  assert.ok(read > 0 && guarded > read, 'the switch is read inside the guarded decision, so a failure hides the row');
});

test('#7152: only movable agents would move, and nothing with fewer than two accounts', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['raph', 'leo'] } }),
    row('/u/.claude-b'),
  ];
  const d = ab.decide({ rows, movable: (n) => n === 'leo', nowMs: NOW });
  assert.deepEqual(d.moves.map((m) => m.agent), ['leo'], 'a busy agent was named to move');
  assert.deepEqual(ab.decide({ rows: [rows[0]], movable: all, nowMs: NOW }), { moves: [], held: [], short: [], atRisk: [] }, 'one account did something');
  assert.deepEqual(ab.decide({ rows: [rows[0], row('/u/.claude-k', { apiKey: true })], movable: all, nowMs: NOW }), { moves: [], held: [], short: [], atRisk: [] },
    'an API key counted as a second account (the decision ran, and said nothing could take them)');
});

test('#7152: the setting reads on when never set, off when unreadable, and saves a change', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autobalance-7152-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const saved = process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_DATA = dir;
  t.after(() => { if (saved === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = saved; });
  for (const k of Object.keys(require.cache)) if (/engine[\\/](store|autobalance-setting)\.js$/.test(k)) delete require.cache[k];
  const setting = require('./autobalance-setting');
  assert.ok(setting.FILE.startsWith(dir), 'CONTROL: the setting lives in the test folder');
  assert.deepEqual(setting.read(), { on: true, ok: true }, 'a person who never set it did not get it on');
  assert.equal(setting.write({ on: false }).ok, true);
  assert.deepEqual(setting.read(), { on: false, ok: true }, 'turning it off did not stick');
  fs.writeFileSync(setting.FILE, 'not json');
  assert.deepEqual(setting.read(), { on: false, ok: false }, 'an unreadable setting read on');
});

test('#7152 slice 2: the bulk-move target rule moved from the page unchanged (five-hour limit, a reading past its reset)', () => {
  const tgt = (o) => row('/u/.claude-t', { connection: { state: 'connected' }, weekly: null, ...o });
  assert.equal(ab.bulkTargetable(tgt({ fiveHour: { usedPct: 100, resetsAt: NOW + H } }), NOW), false, 'a target at its five-hour limit was offered');
  assert.equal(ab.bulkTargetable(tgt({ fiveHour: { usedPct: 99, resetsAt: NOW + H } }), NOW), true, 'CONTROL: at 99% it is offered');
  assert.equal(ab.bulkTargetable(tgt({ fiveHour: { usedPct: 100, resetsAt: NOW - 60000 } }), NOW), true, 'CONTROL: a five-hour reading past its reset is over');
  assert.equal(ab.bulkTargetable(tgt({ weekly: { usedPct: 100 } }), NOW), false, 'a full week with no reset time was offered (the page counted it)');
  assert.equal(ab.bulkTargetable(tgt({ weekly: { usedPct: 100, resetsAt: NOW - 60000 } }), NOW), true, 'CONTROL: a week that has reset is not full');
  assert.equal(ab.bulkTargetable(tgt({ connection: { state: 'none' } }), NOW), false, 'a badge-less row with no connection was offered');
  assert.equal(ab.bulkTargetable(tgt({ connection: undefined }), NOW), true, 'CONTROL: a row with no connection info is offered, as the page did');
});

test('#7152 slice 2: movable is the Assigner\'s own free test: idle, commitments free, no open part anywhere', () => {
  const task = (who, o = {}) => ({ id: 't1', parts: [{ who, title: 'x' }], ...o });
  const records = [{ id: 'p1', archived: true, tasks: [task('busy')] }];
  const rec = { clear: { state: 'clear' }, list: { state: 'unknown', commitments: ['a release'] } };
  const m = ab.movableFor({
    cards: realCards(['free'], ['busy'], ['working', 'working'], ['promised'], ['unread']),
    records,
    readCommitment: (s) => { if (s === 'unread') throw new Error('no'); return s === 'promised' ? rec.list : rec.clear; },
  });
  assert.equal(m('free'), true, 'CONTROL: an idle agent with nothing held is movable');
  assert.equal(m('busy'), false, 'an agent holding an open part (in an archived project) was movable');
  assert.equal(m('working'), false, 'a working agent was movable');
  assert.equal(m('promised'), false, 'an agent whose commitments name work was movable');
  assert.equal(m('unread'), false, 'an agent whose commitments could not be read was movable');
  assert.equal(m('absent'), false, 'an agent not on the board was movable');
});

test('#7152 review 2: the guide is kept out by the walk, not here, and an agent already being moved is not named again', () => {
  const [ada] = realCards(['ada']);
  /* movableFor has no guide check because a roster card is never marked isGuide (only the status rows are). If the
     producer starts emitting it, this goes red: then a check here could fire, and should be written. */
  assert.equal('isGuide' in ada, false, 'a roster card now carries isGuide: movableFor should check it');
  const m = ab.movableFor({ cards: [ada], records: [], readCommitment: () => ({ state: 'clear' }) });
  assert.equal(m('ada'), true, 'CONTROL: an ordinary idle agent is movable');
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['ada', 'bo'], complete: true, moving: ['bo'] } }),
    row('/u/.claude-b'),
  ];
  assert.deepEqual(ab.decide({ rows, movable: all, nowMs: NOW }).moves.map((x) => x.agent), ['ada'], 'an agent mid-move was named again');
});

test('#7152 review 3: every at-risk account is named, even with no idle agent, and the projects are read only when needed', () => {
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['ada'], complete: true } }),
    row('/u/.claude-b'),
  ];
  const d = ab.decide({ rows, movable: () => false, nowMs: NOW });
  assert.deepEqual(d.atRisk.map((x) => x.from), ['/u/.claude-a'], 'an at-risk account with no idle agent was silent');
  assert.deepEqual(d.moves, []);
  rows[0].weekly.usedPct = 50;
  assert.deepEqual(ab.decide({ rows, movable: () => false, nowMs: NOW }).atRisk, [], 'CONTROL: an account not at risk is not named');
  let reads = 0;
  const m = ab.movableFor({ cards: realCards(['ada']), records: () => { reads += 1; return []; }, readCommitment: () => ({ state: 'clear' }) });
  assert.equal(reads, 0, 'the projects were read before anyone was asked about');
  assert.equal(m('ada'), true);
  assert.equal(reads, 1, 'CONTROL: asking about an agent reads them');
});

test('#7152 review 3: a roster that could not be read is refused, not taken as an empty one', () => {
  assert.throws(() => ab.movableFor({ cards: null, records: [], readCommitment: () => null }), /roster could not be read/, 'an unreadable roster read as nobody to move');
  assert.doesNotThrow(() => ab.movableFor({ cards: [], records: [], readCommitment: () => null }), 'CONTROL: an empty roster is fine');
});

test('#7152 review 7: the reset is never said as 6 h or less beside the 6-hour rule, and a far one is said in days', () => {
  const at = (h) => ab.decide({ rows: [row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + h * H }, agentsHere: { names: ['raph'] } }), row('/u/.claude-b')], movable: all, nowMs: NOW }).atRisk;
  assert.match(at(6.3)[0].why, /resets in 7 h$/, 'a reset 6.3 h away read as 6 h');
  assert.match(at(150)[0].why, /resets in 6 days$/, 'a reset 150 h away was said in hours');
  assert.match(at(48)[0].why, /resets in 48 h$/, 'CONTROL: two days is still said in hours');
});

test('#7152 review 8: the movable test is built only when an at-risk account has agents, so an unreadable roster stays quiet otherwise', () => {
  let built = 0;
  const failing = ab.movableOnDemand(() => { built += 1; return ab.movableFor({ cards: null, records: [], readCommitment: () => null }); });
  const calm = [row('/u/.claude-a', { agentsHere: { names: ['ada'], complete: true } }), row('/u/.claude-b')];
  assert.doesNotThrow(() => ab.decide({ rows: calm, movable: failing, nowMs: NOW }), 'an unreadable roster failed a read with nothing at risk');
  assert.equal(built, 0, 'the movable test was built with nothing at risk');
  const risky = [row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H }, agentsHere: { names: ['ada'], complete: true } }), row('/u/.claude-b')];
  assert.throws(() => ab.decide({ rows: risky, movable: failing, nowMs: NOW }), /roster could not be read/, 'CONTROL: once it matters, the failure is said');
  let calls = 0;
  const once = ab.movableOnDemand(() => { calls += 1; return () => true; });
  once('a'); once('b');
  assert.equal(calls, 1, 'the movable test was built more than once');
});

test('#7152 review 9: one bad entry in the projects file is skipped, not a failed decision; the rest of the moved rule', () => {
  const m = ab.movableFor({ cards: realCards(['ada']), records: [null, { id: 'p1', tasks: [] }], readCommitment: () => ({ state: 'clear' }) });
  assert.equal(m('ada'), true, 'a null project entry failed the movable test');
  const tgt = (o) => row('/u/.claude-t', { connection: { state: 'connected' }, weekly: null, ...o });
  assert.equal(ab.bulkTargetable(tgt({ weekly: { usedPct: 99.5, resetsAt: NOW + H } }), NOW), false, 'a week at 99.5% (shown as 100%) was offered');
  assert.equal(ab.bulkTargetable(tgt({ weekly: { usedPct: 99.4, resetsAt: NOW + H } }), NOW), true, 'CONTROL: 99.4% shows as 99% and is offered');
  assert.equal(ab.bulkTargetable(tgt({ memoryShared: false }), NOW), false, 'an account that shares no memory was offered');
  assert.equal(ab.bulkTargetable(tgt({ apiKey: true }), NOW), false, 'an API key was offered');
  assert.equal(ab.bulkTargetable(tgt({ provider: 'openai' }), NOW), false, 'another provider was offered');
  assert.equal(ab.bulkTargetable(tgt({ offerable: false }), NOW), false, 'a row that says it is not offerable was offered');
  assert.equal(ab.bulkTargetable(tgt(), NOW), true, 'CONTROL: the plain row is offered');
  const stopped = ab.decide({ rows: [row('/u/.claude-a', { connection: { badge: 'signed_out' }, weekly: null }), row('/u/.claude-b')], movable: () => false, nowMs: NOW });
  assert.equal(stopped.atRisk[0].kind, 'login', 'a stopped login was not told apart from usage');
  assert.equal(ab.decide({ rows: [row('/u/.claude-a', { weekly: { usedPct: 95, resetsAt: NOW + 40 * H } }), row('/u/.claude-b')], movable: () => false, nowMs: NOW }).atRisk[0].kind, 'usage', 'CONTROL');
});

test('kosmos#8048: an agent stopped at a dated limit is movable, whatever it holds; an undated or past one, unsent words or the guide are not', () => {
  const [base] = realCards(['lim']);
  const at = (line, o = {}) => ({ ...base, state: 'rate_limited', stateEvidence: line, ...o });
  const weekly = "You've hit your weekly limit · resets Nov 7 at 4am (America/Chicago)";   // as Claude Code prints it: no year
  const records = [{ id: 'p1', tasks: [{ id: 't1', parts: [{ who: 'lim', title: 'x' }] }] }];   // it holds an open part
  const promised = () => ({ state: 'unknown', commitments: ['a release'] });                    // and names a commitment
  const m = (card, o = {}) => ab.movableFor({ cards: [card], records, readCommitment: promised, isGuide: () => false, guideName: () => null, nowMs: NOW, ...o })('lim');
  assert.equal(m(at(weekly)), true, 'an agent at a weekly limit with its reset days away was not movable: the mover can never reach the agents that hit the wall');
  assert.equal(m({ ...base }, {}), false, 'CONTROL: the same idle agent holding that part and commitment is still not movable (the free test stands)');
  assert.equal(m(at("You've hit your limit · resets 4pm (America/Chicago)")), false, 'an undated (five-hour) limit, as Claude Code prints it, moved: it is waited out');
  assert.equal(m(at(weekly, { screenRead: 'remembered' })), false, 'a remembered limit reading moved an agent that may be back mid-turn');
  assert.equal(m(at(weekly, { swarm: { active: false } })), false, 'a switched-off swarm agent at its limit was moved');
  assert.equal(m(at("You've hit your limit · resets Jan 1, 2000 at 3pm (America/Chicago)")), false, 'a limit whose reset has passed moved');
  assert.equal(m(at(weekly, { unsentInput: 'half a reply' })), false, 'words sitting in its box were dropped by a move');
  assert.equal(m(at(weekly), { isGuide: () => true }), false, 'the guide was moved');
  assert.equal(m(at(weekly, { isNamedOurs: false })), false, 'an agent that is not ours was moved');
  // End to end: the decision names it, onto the account with room.
  const rows = [
    row('/u/.claude-a', { weekly: { usedPct: 100, resetsAt: NOW + 40 * H }, agentsHere: { names: ['lim'], complete: true } }),
    row('/u/.claude-b', { weekly: { usedPct: 0, resetsAt: NOW + 100 * H } }),
  ];
  const movable = ab.movableFor({ cards: [at(weekly)], records, readCommitment: promised, isGuide: () => false, guideName: () => null, nowMs: NOW });
  assert.deepEqual(ab.decide({ rows, movable, nowMs: NOW }).moves.map((x) => [x.agent, x.to]), [['lim', '/u/.claude-b']], 'the decision did not move the agent at the wall');
});
