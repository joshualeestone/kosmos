require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const nodePath = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tasks-'));
// ⚠️ AND THE DATA ROOT: the join tests report commitments, and the
// commitments store defaults to the REAL app data of whoever runs the
// suite (sandbox-every-root: the un-sandboxed third root is the one that
// clobbers a live machine).
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tasks-data-'));
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
const projects = require('./projects');
const tasks = require('./tasks');
const fleet = require('../test-support/fleet');

function freshProject(name) {
  return projects.create({ name });
}

test('a task is validated whole-or-not-at-all before any write', () => {
  const p = freshProject('Gatekeeping');
  for (const [label, bad] of [
    ['no sentence', {}],
    ['a blank sentence', { sentence: '   ' }],
    // #6921: an over-cap title is shortened, not refused; it is refused only when moving it overflows the detail.
    ['an over-cap title whose move overflows the detail', { sentence: 'x'.repeat(tasks.SENTENCE_MAX + 1), detail: 'y'.repeat(tasks.DETAIL_MAX - 100) }],
    ['a non-string detail', { sentence: 'Real work', detail: 42 }],
    ['detail over the cap', { sentence: 'Real work', detail: 'y'.repeat(tasks.DETAIL_MAX + 1) }],
    // ⚠️ A present who that cannot be a name is REFUSED, never silently
    // stored as unassigned: a 200 with a "Nobody yet" task is an assignment
    // the person believes happened.
    ['a non-string who', { sentence: 'Real work', who: 42 }],
    ['an oversize who', { sentence: 'Real work', who: 'x'.repeat(tasks.WHO_MAX + 1) }],
  ]) {
    assert.throws(() => tasks.create(p.id, bad), Error, label);
    const after = projects.readAll().find((x) => x.id === p.id);
    assert.equal((after.tasks || []).length, 0, `${label}: the refusal wrote a task`);
    assert.ok(!after.taskCounter, `${label}: the refusal spent a number`);
  }
});

test('numbers are issued by the project, atomically with the task', () => {
  const p = freshProject('Numbering');
  const a = tasks.create(p.id, { sentence: 'First thing' });
  const b = tasks.create(p.id, { sentence: 'Second thing' });
  assert.equal(a.number, 1);
  assert.equal(b.number, 2);
  // A second project issues its own 1: numbers are project-scoped.
  const q = freshProject('Numbering Two');
  assert.equal(tasks.create(q.id, { sentence: 'Other first' }).number, 1);
  // Closing does not free a number for reuse.
  tasks.close(p.id, 1);
  assert.equal(tasks.create(p.id, { sentence: 'Third thing' }).number, 3);
});

test('who records assignment with the everSeen honesty shape', () => {
  const p = freshProject('Assigning');
  // A real card from the fleet fixture, never a hand-built stand-in (the
  // fixture-discipline lint enforces this for exactly the dead-field class).
  const roster = fleet.install([fleet.agent('april', { state: 'idle' })]).agents;
  // Assignment requires membership, so the fixtures join first -- including
  // the typo'd name, because a mistyped MEMBER is a real recorded state
  // (the everSeen machinery in projects.js exists for exactly it).
  projects.addAgent(p.id, 'april', roster);
  projects.addAgent(p.id, 'apirl', roster);
  assert.equal(tasks.create(p.id, { sentence: 'Seen', who: 'april' }, roster).whoSeen, true);
  assert.equal(tasks.create(p.id, { sentence: 'Typo', who: 'apirl' }, roster).whoSeen, false);
  assert.equal(tasks.create(p.id, { sentence: 'No roster', who: 'april' }, null).whoSeen, null);
  assert.equal(tasks.create(p.id, { sentence: 'Nobody' }).whoSeen, undefined);
});

test('close and reopen edit the record and nothing else', () => {
  const p = freshProject('Closing');
  projects.addAgent(p.id, 'april', null);
  tasks.create(p.id, { sentence: 'Done soon', who: 'april' });
  const closed = tasks.close(p.id, 1);
  assert.ok(closed.closedAt, 'close did not stamp');
  const reopened = tasks.reopen(p.id, 1);
  assert.equal(reopened.closedAt, null);
  assert.throws(() => tasks.close(p.id, 99), /no task by that number/);
});

test("the column shows a task with somebody on it that is not finished; everything else is behind the door", () => {
  const p = freshProject('Doors');
  projects.addAgent(p.id, 'april', null);
  projects.addAgent(p.id, 'mikey', null);
  tasks.create(p.id, { sentence: 'Assigned open', who: 'april' });
  tasks.create(p.id, { sentence: 'Nobody yet' });
  tasks.create(p.id, { sentence: 'Assigned closed', who: 'mikey' });
  tasks.close(p.id, 3);
  const stored = projects.readAll().find((x) => x.id === p.id);
  const col = tasks.columnTasks(stored);
  assert.deepEqual(col.map((t) => t.sentence), ['Assigned open']);
  // The whole list still holds all three: the door is a filter, not a loss.
  assert.equal(stored.tasks.length, 3);
});

test('claimFor: deterministic word-bounded matching, three answers never two', () => {
  const mk = (items, state) => ({ state: state || 'holding', commitments: items.map((w) => ({ what: w })) });
  // ⚠️ task 1 never matches task 12: the boundary is the whole point of a
  // deterministic matcher over a fuzzy one.
  assert.deepEqual(tasks.claimFor({ number: 1, who: 'a' }, mk(['working on task 12'])), { claimed: false, because: null });
  assert.deepEqual(tasks.claimFor({ number: 12, who: 'a' }, mk(['working on task 12'])), { claimed: true, because: null });
  assert.deepEqual(tasks.claimFor({ number: 3, who: 'a' }, mk(['Task 3: the checklist'])), { claimed: true, because: null });
  // Case and spacing tolerated, exactly as the block teaches it.
  assert.equal(tasks.claimFor({ number: 7, who: 'a' }, mk(['TASK  7 rewrite'])).claimed, true);
  // A fresh CLEAR report is a real "has not said so", not an unknown.
  assert.deepEqual(tasks.claimFor({ number: 1, who: 'a' }, mk([], 'clear')), { claimed: false, because: null });
  // Could-not-read is null WITH its reason, and never either boolean.
  const un = tasks.claimFor({ number: 1, who: 'a' }, { state: 'unknown', commitments: [], because: 'stale' });
  assert.equal(un.claimed, null);
  assert.equal(un.because, 'stale');
  // Nothing to compute: unassigned and closed tasks.
  assert.equal(tasks.claimFor({ number: 1, who: null }, mk(['task 1'])), null);
  assert.equal(tasks.claimFor({ number: 1, who: 'a', closedAt: 'x' }, mk(['task 1'])), null);
  // A hand-edited store can hold a non-integer number, and 1.5 in a
  // pattern is regex (it would match "task 175"); the matcher refuses to
  // guess rather than matching by accident.
  const odd = tasks.claimFor({ number: 1.5, who: 'a' }, mk(['task 175']));
  assert.equal(odd.claimed, null);
  assert.match(odd.because, /whole number/);
  // And non-number types: Number(true) is 1 and Number(null) is 0, so a
  // coercing guard would let a hand-edited `number: true` render task 1's
  // definite claim.
  assert.equal(tasks.claimFor({ number: true, who: 'a' }, mk(['task 1'])).claimed, null);
  assert.equal(tasks.claimFor({ number: '1', who: 'a' }, mk(['task 1'])).claimed, null);
  // The decimal boundary cuts the OTHER way too: \b sits happily between
  // "1" and ".", so without the lookahead "task 1.5" in a REPORT would join
  // task 1. A sentence merely ending "task 1." still counts.
  assert.equal(tasks.claimFor({ number: 1, who: 'a' }, mk(['splitting task 1.5 today'])).claimed, false);
  assert.equal(tasks.claimFor({ number: 1, who: 'a' }, mk(['finished planning task 1.'])).claimed, true);
  // A state this module does not recognize is could-not-tell, never a
  // definite answer nobody computed.
  assert.equal(tasks.claimFor({ number: 1, who: 'a' }, mk(['task 1'], 'someday-vocabulary')).claimed, null);
});

test('a task cannot be given to an agent that is not on the project', () => {
  const p = freshProject('Members Only');
  // The screen only offers members; this refusal is for the API path,
  // where a 200-with-told for a stranger would claim a block write that
  // membership-derived syncAgent never made.
  assert.throws(() => tasks.create(p.id, { sentence: 'For a stranger', who: 'outsider' }),
    /not on this project/);
  const after = projects.readAll().find((x) => x.id === p.id);
  assert.equal((after.tasks || []).length, 0, 'the refusal wrote a task');
  assert.ok(!after.taskCounter, 'the refusal spent a number');
});

test('a task number an agent holds on two projects joins as could-not-tell on both', () => {
  const commitments = require('./commitments');
  const a = freshProject('Collide A');
  const b = freshProject('Collide B');
  projects.addAgent(a.id, 'twohats', null);
  projects.addAgent(b.id, 'twohats', null);
  tasks.create(a.id, { sentence: 'First on A', who: 'twohats' });
  tasks.create(b.id, { sentence: 'First on B', who: 'twohats' });
  tasks.create(b.id, { sentence: 'Second on B', who: 'twohats' });
  commitments.report('twohats', [
    { what: 'On task 1: whichever one this is' },
    { what: 'also holding task 2: the second thing' },
  ]);
  // Both cards refuse the definite answer: "task 1" cannot say which
  // project it means, and rendering a guess is the lie the null exists for.
  const gotA = projects.get(a.id, []);
  const gotB = projects.get(b.id, []);
  assert.equal(gotA.tasks[0].claim.claimed, null, 'ambiguous task 1 rendered a definite answer on A');
  assert.match(gotA.tasks[0].claim.because, /more than one/);
  assert.equal(gotB.tasks[0].claim.claimed, null, 'ambiguous task 1 rendered a definite answer on B');
  // The guard refuses only what it cannot tell apart: the unique number joins.
  assert.equal(gotB.tasks[1].claim.claimed, true, 'the guard over-fired on a unique number');
  // And closing one twin dissolves the collision for the survivor.
  tasks.close(a.id, 1);
  assert.equal(projects.get(b.id, []).tasks[0].claim.claimed, true, 'a closed twin still blocks the join');
});

test('a removed member\'s still-assigned task joins as could-not-tell, not as a definite claim', () => {
  const commitments = require('./commitments');
  const p = freshProject('Departures');
  projects.addAgent(p.id, 'leaver', null);
  tasks.create(p.id, { sentence: 'Held at departure', who: 'leaver' });
  commitments.report('leaver', [{ what: 'On task 1: the held thing' }]);
  assert.equal(projects.get(p.id, []).tasks[0].claim.claimed, true, 'the member\'s fresh report did not join');
  // Removal does not unassign (the given-to record is the person's), but a
  // non-member's report can no longer be checked against the taught
  // convention -- so the still-fresh report must stop rendering as definite.
  projects.removeAgent(p.id, 'leaver');
  const after = projects.get(p.id, []).tasks[0];
  assert.equal(after.who, 'leaver', 'removal silently unassigned the task');
  assert.equal(after.claim.claimed, null, 'a departed agent\'s report rendered as a definite claim');
  assert.match(after.claim.because, /no longer on the project/);
  // And the leftover does not HAUNT: the ambiguity count mirrors the taught
  // convention (member tasks only), so the same agent's open task 1 on the
  // project it is STILL on joins as unique despite the departed leftover.
  const q = freshProject('Departures Two');
  projects.addAgent(q.id, 'leaver', null);
  tasks.create(q.id, { sentence: 'Current home', who: 'leaver' });
  assert.equal(projects.get(q.id, []).tasks[0].claim.claimed, true,
    'a departed project\'s leftover task suppressed the live project\'s join');
});

test('a name held by an untied pane is not spoken for', () => {
  const commitments = require('./commitments');
  const p = freshProject('Borrowed');
  projects.addAgent(p.id, 'borrowed-name', null);
  tasks.create(p.id, { sentence: 'Held under a borrowed name', who: 'borrowed-name' });
  commitments.report('borrowed-name', [{ what: 'On task 1: the held thing' }]);
  // Tied pane: the record is the agent's word and the join renders it.
  const tied = fleet.install([fleet.agent('borrowed-name', { state: 'idle' })]).agents;
  assert.equal(projects.get(p.id, tied).tasks[0].claim.claimed, true, 'a tied pane did not join');
  // A stranger's pane under the name: every consumer of the commitments
  // store refuses to speak for a borrowed name, and the join is a consumer
  // (a-new-sibling-does-not-inherit-the-guard is how this gate gets missed).
  const untied = fleet.install([fleet.stranger('borrowed-name')]).agents;
  const got = projects.get(p.id, untied).tasks[0];
  assert.equal(got.claim.claimed, null, 'a borrowed name was spoken for');
  assert.match(got.claim.because, /cannot tell whether this is the same agent/,
    'the borrowed-name arm no longer says WHY it refuses; both sibling arms end alike, so the trailing clause cannot tell them apart');
  // And the gate fails CLOSED like its siblings: a roster we could not
  // read is not "we looked and no pane holds the name".
  const gotNull = projects.get(p.id, null).tasks[0];
  assert.equal(gotNull.claim.claimed, null, 'an unreadable roster joined as definite');
  assert.match(gotNull.claim.because, /could not check which agents are running/);
});

test('the described project carries claims joined from the real commitments store', () => {
  const commitments = require('./commitments');
  const p = freshProject('Join Home');
  projects.addAgent(p.id, 'joiner', null);
  projects.addAgent(p.id, 'never-reported', null);
  tasks.create(p.id, { sentence: 'Rewrite the checklist', who: 'joiner' });
  tasks.create(p.id, { sentence: 'Second thing', who: 'joiner' });
  tasks.create(p.id, { sentence: 'Nobody task' });
  // The agent reports, in the taught spelling, holding task 1 only.
  commitments.report('joiner', [{ what: 'On task 1: rewriting the checklist' }]);
  const got = projects.get(p.id, []);
  const [t1, t2, t3] = got.tasks;
  assert.equal(t1.claim.claimed, true, 'the reported task did not join');
  assert.equal(t2.claim.claimed, false, 'an unreported task shows a claim');
  assert.equal(t3.claim, undefined, 'an unassigned task grew a claim');
  // And an assignee with NO record reads as could-not-tell, never false.
  tasks.create(p.id, { sentence: 'Ghost task', who: 'never-reported' });
  const again = projects.get(p.id, []);
  assert.equal(again.tasks[3].claim.claimed, null, 'an absent record rendered as a definite answer');
});

test('the managed block teaches the join: tasks listed in the matching spelling, for the right agent only', () => {
  const p = freshProject('Teach Home');
  projects.addAgent(p.id, 'teachee', null);
  projects.addAgent(p.id, 'other', null);
  tasks.create(p.id, { sentence: 'Mine to do', who: 'teachee' });
  tasks.create(p.id, { sentence: 'Somebody else\'s', who: 'other' });
  tasks.create(p.id, { sentence: 'Closed already', who: 'teachee' });
  tasks.close(p.id, 3);
  const stored = projects.readAll().find((x) => x.id === p.id);
  const body = projects.blockBody([stored], 'teachee');
  assert.match(body, /- task 1 of [^:\n]+: Mine to do/, 'the open task is not taught with its project (#779)');
  assert.ok(!/Somebody else/.test(body), 'another agent\'s task leaked into the block');
  assert.ok(!/Closed already/.test(body), 'a closed task is still taught');
  assert.match(body, /report it as "task <number> of <project>"/, 'the convention line is missing');
  assert.match(body, /the number alone is ambiguous/, 'the why was cut; an agent that does not know it helpfully shortens to "task 1" (#779)');
  /* #3951: the only way a task reaches "Built but waiting" is an agent running this, so the block teaches it. */
  assert.match(body, /task built <project-id> <task-number> "what is left"/, 'the built command is not taught (#3951)');
  assert.match(body, /Closing the task clears the mark/);
  // kosmos#10147: a task not needed is closed as replaced or not run, never marked built (which reads as done).
  assert.match(body, /task close <project-id> <task-number> --replaced-by <other-number>`/, 'closing as replaced is not taught (#10147)');
  assert.match(body, /older or newer, already covers it, or `--not-run` when nothing does/, 'the older task case or --not-run is not taught (#10147)');
  assert.match(body, /A task that turns out not to be needed is closed, never marked built/, 'the block does not say a task not needed is never marked built (#10147)');
  // kosmos#8948 part 1: a listed task can outlive its close if a rewrite fails, so the live list is named as the answer.
  assert.match(body, /If these lines ever disagree with `[^`]* task list <project-id> --mine`, the live list is right\./,
    'the block does not say the live task list wins over these lines');
  assert.match(body, /The note is typed to the task's other assignees and to the holders of the nearest held task above it, unless a closed task comes first; the command prints who was told\./, '#6330: agents are told who their note reaches');
  /* #4771: a pause the person asks for in the room reaches the Prompter only through this verb, so it is taught. */
  assert.match(body, /project pause <project-id>/, 'the pause command is not taught (#4771)');
  assert.match(body, /project role <project-id> "what you do here"/, 'the role command is not taught (#5300)');
  /* #5300: a member's role here is its own words; they never enter anyone's instructions (shown by project show only). */
  const withRole = projects.blockBody([{ ...stored, rolesHere: { teachee: 'ROLEHERE-CANARY-5300' } }], 'teachee');
  assert.ok(!/ROLEHERE-CANARY-5300/.test(withRole), 'a role here reached the instructions block');
  assert.ok(withRole.includes('project role <project-id>'), 'control: the block was not built');
  assert.match(body, /by your person: do not resume it yourself/);
  // One-arg compatibility: no session name, no task lines, no trailer.
  const bare = projects.blockBody([stored]);
  assert.ok(!/task 1 of /.test(bare) && !/task <number>/.test(bare), 'task lines appear with no agent to scope them');
  assert.ok(!/task built/.test(bare), 'the built line appears with no tasks to apply it to');
  assert.ok(!/project pause/.test(bare), 'the pause line appears with no agent to teach');
});

test('a task records who added it, while the answer is still free', () => {
  const p = freshProject('Provenance');
  const t = tasks.create(p.id, { sentence: 'Rewrite the handoff checklist' });
  assert.equal(t.addedBy, 'operator',
    'nothing stored who added the task, so the page can only guess');
  // And it SURVIVES the write, which is the half a return value cannot prove.
  const stored = projects.readAll().find((x) => x.id === p.id).tasks[0];
  assert.equal(stored.addedBy, 'operator');
});

/* ---- parts (#206 step 2) ------------------------------------------------
   🔑 THE SHAPE OF THIS FEATURE IS A READ-TIME MIGRATION. Every task already on
   disk has a `who` and no `parts`, and a bulk rewrite of somebody's stored
   tasks is a chance to lose them for a shape change nobody asked for. So a
   legacy task DERIVES its single part on every read, and only new writes carry
   the field. These tests pin both shapes through the same readers. */

test('a legacy task derives exactly one part, and a finished one derives it finished', () => {
  const p = freshProject('Legacy parts');
  const open = tasks.create(p.id, { sentence: 'Rewrite the handoff checklist' });
  const nobody = tasks.create(p.id, { sentence: 'Nobody on this one' });
  const done = tasks.create(p.id, { sentence: 'An old one' });
  tasks.close(p.id, done.number);
  const stored = projects.readAll().find((x) => x.id === p.id);

  for (const [t, label] of [[tasks.byNumber(stored, open.number), 'open'],
    [tasks.byNumber(stored, nobody.number), 'unassigned'],
    [tasks.byNumber(stored, done.number), 'closed']]) {
    const parts = tasks.partsOf(t);
    /* ⚠️ ONE PART, NEVER ZERO, even with nobody on it. Mona Lisa's line: a task
       with no parts and a task with one unassigned part are different screens.
       The first has nothing to show; the second says "Nobody yet", which is the
       only state that is true of an existing task. */
    assert.equal(parts.length, 1, label + ': a legacy task did not derive exactly one part');
    assert.equal(parts[0].sentence, t.sentence, label + ": the part is the whole task, so it carries its sentence");
  }
  const closed = tasks.progressOf(tasks.byNumber(stored, done.number));
  assert.deepEqual([closed.done, closed.total], [1, 1], 'a finished task derives 1 of 1, not a finished parent over an open part');
  const still = tasks.progressOf(tasks.byNumber(stored, open.number));
  assert.deepEqual([still.done, still.total], [0, 1]);
});

test('adding a part to a legacy task keeps the part that was already there', () => {
  const p = freshProject('Legacy add');
  projects.addAgent(p.id, 'april');
  const t = tasks.create(p.id, { sentence: 'Rewrite it', who: 'april' });

  /* 🛑 THE TRAP. A legacy task has `who` and no `parts`. Store only the NEW
     part and the original assignment ceases to exist, because the derivation
     only fires on an empty array: the person adds a part and loses one. */
  const out = tasks.addPart(p.id, t.number, { sentence: 'Check it against the live flow' });
  assert.equal(out.ok, true, out.because);
  const parts = tasks.partsOf(out.task);
  assert.equal(parts.length, 2, 'adding a part swallowed the one that was already on the task');
  assert.equal(parts[0].who, 'april', 'the original assignment was lost');
  assert.equal(parts[1].who, null, 'a new part starts with nobody on it');
  assert.equal(out.task.who, undefined,
    'the legacy field survived alongside parts, so two fields now answer "who is on this"');
});

test('every reader treats a parts task exactly as it treats the legacy one', () => {
  /**
   * 🔑 THE POINT OF THIS TEST. Four separate places keyed on `t.who`, and a
   * task with parts has no `who` at all. Each would have failed SILENTLY and
   * differently: the column would hide the task, the claim would never be
   * computed, and the agent's own instructions would stop listing it -- so the
   * board would say "has not said it is on this" about an agent that was never
   * told the task existed.
   */
  /* ⚠️ ITS OWN AGENT NAME, and the reason is a real product behaviour rather
     than test hygiene: `ambiguityCounts` counts (agent, task number) across
     EVERY project in the store, and an earlier test in this file already gives
     `april` a task 1. Two projects with an april task 1 makes "task 1"
     genuinely ambiguous, so the join correctly answers could-not-tell -- and my
     first version of this test read that correct answer as a bug in the parts
     work. */
  const p = freshProject('Same to every reader');
  projects.addAgent(p.id, 'onlyreader');
  const legacy = tasks.create(p.id, { sentence: 'Legacy shape', who: 'onlyreader' });
  const modern = tasks.create(p.id, { sentence: 'Modern shape', who: 'onlyreader' });
  // force the modern one into the parts shape without changing anything else
  tasks.addPart(p.id, modern.number, { sentence: 'a second piece', who: 'onlyreader' });

  const stored = projects.readAll().find((x) => x.id === p.id);
  const inColumn = tasks.columnTasks(stored).map((t) => t.number);
  assert.ok(inColumn.includes(legacy.number), 'the premise: the legacy task is in the column');
  assert.ok(inColumn.includes(modern.number), 'a task with parts fell out of the column');

  assert.deepEqual(tasks.whoOf(tasks.byNumber(stored, modern.number)), ['onlyreader'],
    'the same agent, named twice, should read as one person on the task');

  /* 🛑 THE CLAIM JOIN, and it had no test at all until a mutation went
     unnoticed: reverting `joinTaskClaims` to `t.who` broke nothing red. A task
     with parts got no claim computed, so the card silently lost its
     says-it-is-on-this line and nobody would have known which change did it. */
  const commitments = require('./commitments');
  commitments.report('onlyreader', [{ what: 'On task ' + modern.number + ': the modern one' }]);
  const described = projects.get(p.id, []);
  const modernSeen = described.tasks.find((x) => x.number === modern.number);
  assert.equal(modernSeen.claim && modernSeen.claim.claimed, true,
    'a task with parts got no claim, so the card cannot say the agent is on it');
  const legacySeen = described.tasks.find((x) => x.number === legacy.number);
  assert.equal(legacySeen.claim && legacySeen.claim.claimed, false,
    'the premise: the unreported legacy task joins as a definite no');

  const block = projects.blockBody([stored], 'onlyreader');
  assert.match(block, new RegExp('task ' + legacy.number + ' of '), 'the premise: the legacy task is in the agent\'s instructions');
  assert.match(block, new RegExp('task ' + modern.number + ' of '),
    'a task with parts vanished from the agent\'s own instructions, so it would never be told');
});

test('a part can be given to somebody, finished, and put back', () => {
  const p = freshProject('Part verbs');
  projects.addAgent(p.id, 'april');
  const t = tasks.create(p.id, { sentence: 'Three pieces' });
  tasks.addPart(p.id, t.number, { sentence: 'Write it' });
  const two = tasks.partsOf(tasks.byNumber(projects.readAll().find((x) => x.id === p.id), t.number));
  assert.equal(two.length, 2);

  const assigned = tasks.assignPart(p.id, t.number, two[1].id, 'april');
  assert.equal(assigned.ok, true, assigned.because);
  assert.equal(tasks.partsOf(assigned.task)[1].who, 'april');

  const closed = tasks.setPartClosed(p.id, t.number, two[1].id, new Date().toISOString());
  assert.equal(closed.ok, true, closed.because);
  const prog = tasks.progressOf(closed.task);
  assert.deepEqual([prog.done, prog.total, prog.closed], [1, 2, false],
    'one of two done should not close the parent');

  const back = tasks.setPartClosed(p.id, t.number, two[1].id, null);
  assert.equal(tasks.progressOf(back.task).done, 0);

  // and nobody on it again is a real state, not a refusal
  const off = tasks.assignPart(p.id, t.number, two[1].id, null);
  assert.equal(off.ok, true, off.because);
  assert.equal(tasks.partsOf(off.task)[1].who, null);
});

test('all parts done closes the parent, without anything storing that', () => {
  const p = freshProject('Derived close');
  const t = tasks.create(p.id, { sentence: 'Two pieces' });
  tasks.addPart(p.id, t.number, { sentence: 'the other piece' });
  const stored = () => tasks.byNumber(projects.readAll().find((x) => x.id === p.id), t.number);
  for (const part of tasks.partsOf(stored())) {
    tasks.setPartClosed(p.id, t.number, part.id, new Date().toISOString());
  }
  const prog = tasks.progressOf(stored());
  assert.equal(prog.closed, true, 'every part is finished and the task still reads as open');
  assert.equal(stored().closedAt, null,
    'the parent stored a closed stamp, so the derived state can now disagree with its parts');
});

test('a part needs words, and a part number that is not there is refused', () => {
  const p = freshProject('Part refusals');
  const t = tasks.create(p.id, { sentence: 'Something' });
  assert.equal(tasks.addPart(p.id, t.number, { sentence: '   ' }).ok, false);
  assert.match(tasks.addPart(p.id, t.number, {}).because, /say what this part is/);
  assert.match(tasks.assignPart(p.id, t.number, 99, 'april').because, /no part by that number/);
  assert.match(tasks.setPartClosed(p.id, t.number, 99, null).because, /no part by that number/);
});

/* #761 challenge-loop round 4: create()'s membership refusal (above) has its
   own dedicated test; addPart/assignPart's new one (#761) did not, only an
   end-to-end HTTP one. Same shape, at the same layer. */
test('a part cannot be given to, or reassigned to, an agent that is not on the project', () => {
  const p = freshProject('Part members only');
  const t = tasks.create(p.id, { sentence: 'Something' });

  // addPart: refused before any write, the same as create()'s guard.
  assert.throws(() => tasks.addPart(p.id, t.number, { sentence: 'For a stranger', who: 'outsider' }),
    /not on this project/);
  let after = tasks.byNumber(projects.readAll().find((x) => x.id === p.id), t.number);
  assert.equal((after && after.parts || []).length, 0, 'the refusal wrote a part');

  // assignPart: an existing (unassigned) part cannot be moved to a stranger either.
  const added = tasks.addPart(p.id, t.number, { sentence: 'Real part' });
  assert.equal(added.ok, true, added.because);
  const partId = tasks.partsOf(added.task)[1].id;
  assert.throws(() => tasks.assignPart(p.id, t.number, partId, 'outsider'), /not on this project/);
  after = tasks.byNumber(projects.readAll().find((x) => x.id === p.id), t.number);
  assert.equal(tasks.partsOf(after).find((x) => x.id === partId).who, null, 'the refused reassignment moved who anyway');

  // A real member still works, for both.
  projects.addAgent(p.id, 'april');
  const real = tasks.assignPart(p.id, t.number, partId, 'april');
  assert.equal(real.ok, true, real.because);
  assert.equal(tasks.partsOf(real.task).find((x) => x.id === partId).who, 'april');
});

/* #761 challenge-loop round 6: the membership check above ran unconditionally,
   so resubmitting a part's CURRENT assignee -- a no-op -- started throwing the
   moment that agent left the project (removeAgent never clears a part's
   `who`). The check now runs only when `who` is actually MOVING. */
test('reassigning a part to its own current holder is a no-op, even after that agent left the project', () => {
  const p = freshProject('Stale holder');
  projects.addAgent(p.id, 'gwen');
  const t = tasks.create(p.id, { sentence: 'Something' });
  const added = tasks.addPart(p.id, t.number, { sentence: 'Held by gwen', who: 'gwen' });
  assert.equal(added.ok, true, added.because);
  const partId = tasks.partsOf(added.task)[1].id;

  projects.removeAgent(p.id, 'gwen');
  // Resubmitting the SAME who -- nothing is moving -- must not throw.
  const resubmit = tasks.assignPart(p.id, t.number, partId, 'gwen');
  assert.equal(resubmit.ok, true, resubmit.because);
  assert.equal(resubmit.changed, false, 'nothing moved, so nothing should read as changed');
  assert.equal(tasks.partsOf(resubmit.task).find((x) => x.id === partId).who, 'gwen',
    'the stale holder is unchanged by a no-op resubmit');

  // A GENUINE new assignment to that same now-departed agent is still refused.
  const t2 = tasks.create(p.id, { sentence: 'Something else' });
  assert.throws(() => tasks.addPart(p.id, t2.number, { sentence: 'New part', who: 'gwen' }),
    /not on this project/, 'membership still gates an ACTUAL new assignment to a departed agent');
});

/* ── the parts valve (#803) ─────────────────────────────────────────────── */
test('a part records how and when it was added; a move records how and when it moved; a resubmit records nothing', () => {
  const p = freshProject('Parts provenance');
  projects.addAgent(p.id, 'april');
  projects.addAgent(p.id, 'mikey');
  const t = tasks.create(p.id, { sentence: 'Ship it' });
  const a = tasks.addPart(p.id, t.number, { sentence: 'By a process', made: { via: 'process' } });
  const b = tasks.addPart(p.id, t.number, { sentence: 'By the screen' });
  assert.equal(a.ok && b.ok, true);
  // The task itself becomes part 1 when parts arrive; the two added follow.
  const [, x, y] = tasks.partsOf(b.task);
  assert.equal(x.addedVia, 'process');
  assert.equal(y.addedVia, 'screen', 'no origin means the screen, as tasks.create treats it');
  assert.ok(Number.isFinite(Date.parse(x.createdAt)) && Number.isFinite(Date.parse(y.createdAt)));
  assert.equal(x.movedAt, undefined, 'an unmoved part carries a move');
  const m = tasks.assignPart(p.id, t.number, x.id, 'april', { via: 'process' });
  assert.equal(m.changed, true);
  const moved = tasks.partsOf(m.task)[1];
  assert.equal(moved.movedVia, 'process');
  assert.ok(Number.isFinite(Date.parse(moved.movedAt)));
  const again = tasks.assignPart(p.id, t.number, x.id, 'april', { via: 'process' });
  assert.equal(again.changed, false);
  assert.equal(tasks.partsOf(again.task)[1].movedAt, moved.movedAt, 'a resubmit of the same assignee re-stamped the move, which would count against the valve for nothing');
});

test('the valve counts process adds and moves across projects, says the number and when it lifts, ignores the screen, and ages through the seam', () => {
  const p1 = freshProject('Valve one');
  const p2 = freshProject('Valve two');
  projects.addAgent(p1.id, 'april'); projects.addAgent(p2.id, 'april');
  const t1 = tasks.create(p1.id, { sentence: 'A' });
  const t2 = tasks.create(p2.id, { sentence: 'B' });
  // The count spans every project on this Mac, by design, so build on what
  // earlier tests already put on the books rather than assuming zero.
  const before = tasks.processPartWrites().count;
  assert.ok(before < 10, 'earlier tests left ' + before + ' process writes live; this test needs room');
  tasks.setPartsLimitForTests(12);   // #3959: production is 500; the valve's behaviour is tested at twelve
  try {
    for (let i = 0; i < 2; i += 1) tasks.addPart(p2.id, t2.number, { sentence: 'q' + i, made: { via: 'process' } });
    for (let i = 0; i < 3; i += 1) tasks.addPart(p2.id, t2.number, { sentence: 's' + i });   // the screen: never counted
    assert.equal(tasks.processPartWrites().count, before + 2, 'the screen was counted, or a project was not');
    while (tasks.processPartWrites().count < 12 - 1) tasks.addPart(p1.id, t1.number, { sentence: 'p' + tasks.processPartWrites().count, made: { via: 'process' } });
    assert.equal(tasks.partValve().refused, false, 'refused under the cap');
    const parts = tasks.partsOf(tasks.byNumber(projects.readAll().find((x) => x.id === p1.id), t1.number));
    const m = tasks.assignPart(p1.id, t1.number, parts[parts.length - 1].id, 'april', { via: 'process' });
    assert.equal(m.changed, true);
    assert.equal(tasks.processPartWrites().count, 12, 'the move was not counted');
    const v = tasks.partValve();
    assert.equal(v.refused, true, 'twelve in the hour did not close the valve');
    assert.match(v.because, /agents have made \d+ part changes in the last hour/);
    assert.match(v.because, /at or over the limit of 12 an hour shared by all agents together/, 'the refusal does not name the limit, or that it is shared');
    assert.match(v.because, /Agents can make part changes again in about \d+ minutes?;/, 'the refusal does not say when it lifts');
    assert.match(v.because, /from the screen/, 'the refusal does not tell the person their own path is open');
    assert.ok(v.retryAfterSecs > 0 && v.retryAfterSecs <= 3600, String(v.retryAfterSecs));
    // Age p1's writes past the hour; p2's two adds and the earlier books remain, so the valve opens.
    tasks.agePartWritesForTests(p1.id, 3601);
    assert.equal(tasks.processPartWrites().count, before + 2);
    assert.equal(tasks.partValve().refused, false, 'the valve stayed shut after its writes aged out');
  } finally { tasks.setPartsLimitForTests(); }
});

/* ── the qualified spelling (#779) ─────────────────────────────────────── */
test('a bare "task N" is a claim when the number is unambiguous; when it is not, only "task N of <project>" is, and a bare one says which spelling settles it', () => {
  const { STATE } = require('./commitments');
  const mk = (whats) => ({ state: STATE.HOLDING, commitments: whats.map((what) => ({ what })) });
  const pj = { name: 'Midnight Inventory', id: 'midnight-inventory' };
  const t = { number: 1, who: 'a' };
  // Unambiguous: either spelling claims.
  assert.equal(tasks.claimFor(t, mk(['on task 1 now']), { project: pj, ambiguous: false }).claimed, true);
  assert.equal(tasks.claimFor(t, mk(['task 1 of Midnight Inventory: counting']), { project: pj }).claimed, true);
  // Ambiguous: the qualified spelling claims, by name or by id, any case, quotes allowed.
  for (const w of ['task 1 of Midnight Inventory', 'Task 1 on midnight-inventory', 'task 1 for "Midnight Inventory" tonight', 'task 1 in ‘Midnight Inventory’']) {
    assert.equal(tasks.claimFor(t, mk([w]), { project: pj, ambiguous: true }).claimed, true, w);
  }
  // Ambiguous: a bare number is could-not-tell, with the card's sentence and the spelling that would settle it.
  const bare = tasks.claimFor(t, mk(['working on task 1']), { project: pj, ambiguous: true });
  assert.equal(bare.claimed, null);
  assert.match(bare.because, /has a task 1 in two projects and has not said which/);
  assert.match(bare.because, /say "task 1 of Midnight Inventory"/);
  // Ambiguous: a different project's name is NOT a claim on this one, and neither is a different number.
  assert.equal(tasks.claimFor(t, mk(['task 1 of Henderson lease']), { project: pj, ambiguous: true }).claimed, null, 'another project named still read as a bare claim');
  assert.equal(tasks.claimFor(t, mk(['task 12 of Midnight Inventory']), { project: pj, ambiguous: true }).claimed, false);
  // Ambiguous: a fresh report naming no task at all is "has not said", not could-not-tell.
  assert.deepEqual(tasks.claimFor(t, mk(['reading the brief']), { project: pj, ambiguous: true }), { claimed: false, because: null });
  // A project name with regex characters is matched as text.
  const odd = { name: 'Q3 (west) + east', id: 'q3-west-east' };
  assert.equal(tasks.claimFor(t, mk(['task 1 of Q3 (west) + east']), { project: odd, ambiguous: true }).claimed, true);
  assert.equal(tasks.claimFor(t, mk(['task 1 of Q3 west east']), { project: odd, ambiguous: true }).claimed, null);
  // The name must end where it ends: "Midnight Inventory 2" is another project.
  assert.equal(tasks.claimFor(t, mk(['task 1 of Midnight Inventory 2']), { project: pj, ambiguous: true }).claimed, null);
});

/* #5678: the owner a task inherits through its parents, on the row the CLIs print. */
test('#5678 ownerIn: nearest open held ancestor; none for a task with its own holder, a finished parent, or no parent', () => {
  const p = { tasks: [
    { number: 1, sentence: 'Parent', who: 'builderA' },
    { number: 2, sentence: 'Child', parent: 1 },
    { number: 3, sentence: 'Grandchild', parent: 2 },
    { number: 4, sentence: 'Own holder', parent: 1, who: 'builderB' },
    { number: 5, sentence: 'Under a finished parent', parent: 6 },
    { number: 6, sentence: 'Finished', closedAt: '2026-10-09T00:00:00Z', parts: [{ id: 1, who: 'builderC' }] },   // review 1: a part still open
    { number: 7, sentence: 'No parent' },
  ] };
  const tasksMod = require('./tasks');
  const tree = tasksMod.treeOf(p);
  const by = (n) => p.tasks.find((t) => t.number === n);
  assert.deepEqual(tasksMod.ownerIn(tree, by(2)), { who: ['builderA'], from: 1 });
  assert.deepEqual(tasksMod.ownerIn(tree, by(3)), { who: ['builderA'], from: 1 }, 'a grandchild inherits through its parent');
  assert.equal(tasksMod.ownerIn(tree, by(4)), null, 'a task with its own holder');
  assert.equal(tasksMod.ownerIn(tree, by(5)), null, 'a finished parent owns nothing');
  assert.equal(tasksMod.ownerIn(tree, by(7)), null, 'no parent');
});

test('#5678 rootIn and treeHolders: a tree is named by its top; holders are the project\'s own agents on open work', () => {
  const tasksMod = require('./tasks');
  const p = { agents: ['a', 'b'], tasks: [
    { number: 1, sentence: 'Top' }, { number: 2, sentence: 'Mid', parent: 1, who: 'a' }, { number: 3, sentence: 'Leaf', parent: 2 },
    { number: 4, sentence: 'Other', who: 'gone' }, { number: 5, sentence: 'Loop A', parent: 6 }, { number: 6, sentence: 'Loop B', parent: 5 },
  ] };
  const tree = tasksMod.treeOf(p);
  const by = (n) => p.tasks.find((t) => t.number === n);
  assert.deepEqual([1, 2, 3].map((n) => tasksMod.rootIn(tree, by(n))), [1, 1, 1]);
  assert.deepEqual([5, 6].map((n) => tasksMod.rootIn(tree, by(n))), [5, 5], 'a loop is named by its lowest number from either side');
  const h = tasksMod.treeHolders(p, tree);
  assert.deepEqual([...(h.get(1) || [])], ['a']);
  assert.equal(h.has(4), false, 'a holder not on the project holds nothing');
});

test('#5678 ownerIn review 3: a held subtask names the owner on its unheld parent and siblings too', () => {
  const tasksMod = require('./tasks');
  const p = { tasks: [{ number: 1, sentence: 'Parent' }, { number: 2, sentence: 'Held child', parent: 1, who: 'x' }, { number: 3, sentence: 'Sibling', parent: 1 }, { number: 4, sentence: 'Elsewhere' }] };
  const tree = tasksMod.treeOf(p);
  const by = (n) => p.tasks.find((t) => t.number === n);
  assert.deepEqual(tasksMod.ownerIn(tree, by(1)), { who: ['x'], from: 2 }, 'the parent of a held subtask names no owner');
  assert.deepEqual(tasksMod.ownerIn(tree, by(3)), { who: ['x'], from: 2 }, 'a sibling of a held subtask names no owner');
  assert.equal(tasksMod.ownerIn(tree, by(2)), null, 'CONTROL: the held task names its own holder, not an owner');
  assert.equal(tasksMod.ownerIn(tree, by(4)), null, 'CONTROL: another tree names none');
});

test('#5678 ownerIn review 4: a finished task names no owner; the per-project map gives the same answer as the scan', () => {
  const tasksMod = require('./tasks');
  const p = { agents: ['x'], tasks: [{ number: 1, sentence: 'Parent' }, { number: 2, sentence: 'Held', parent: 1, who: 'x' }, { number: 3, sentence: 'Done sibling', parent: 1, closedAt: '2026-10-09T00:00:00Z' }, { number: 4, sentence: 'Open sibling', parent: 1 }] };
  const tree = tasksMod.treeOf(p);
  const by = (n) => p.tasks.find((t) => t.number === n);
  assert.equal(tasksMod.ownerIn(tree, by(3)), null, 'a finished task was given an owner');
  assert.deepEqual(tasksMod.ownerIn(tree, by(4)), { who: ['x'], from: 2 }, 'CONTROL: an open sibling names it');
  const row = tasksMod.allTasks([Object.assign({ id: 'pt', name: 'T' }, p)]).find((r) => r.number === 4);
  assert.deepEqual([row.ownerNames, row.ownerFrom], [['x'], 2], 'the task row disagrees with ownerIn');
});

test('#5678 review 7: the list names neither a former holder nor a further one; the nearest held ancestor speaks first', () => {
  const tasksMod = require('./tasks');
  const rows = (p) => tasksMod.allTasks([Object.assign({ id: 'pr', name: 'R' }, p)]);
  const gone = rows({ agents: ['A'], tasks: [{ number: 1, sentence: 'Held by one who left', who: 'gone' }, { number: 2, sentence: 'Under it', parent: 1 }] });
  assert.equal(gone.find((r) => r.number === 2).ownerNames, undefined, 'an agent who left the project was named as the owner');
  const near = rows({ agents: ['A', 'B'], tasks: [{ number: 1, sentence: 'Top', who: 'A' }, { number: 2, sentence: 'Mid', parent: 1, who: 'B' }, { number: 3, sentence: 'Leaf', parent: 2 }] });
  const leaf = near.find((r) => r.number === 3);
  assert.deepEqual([leaf.ownerNames, leaf.ownerFrom], [['B'], 2], 'the nearest held ancestor did not speak first');
  const fall = rows({ agents: ['A', 'B'], tasks: [{ number: 1, sentence: 'Top' }, { number: 2, sentence: 'First held', parent: 1, who: 'A' }, { number: 3, sentence: 'Later held', parent: 1, who: 'B' }, { number: 4, sentence: 'Free', parent: 1 }] });
  const free = fall.find((r) => r.number === 4);
  assert.deepEqual([free.ownerNames, free.ownerFrom], [['A'], 2], 'the tree did not speak through its lowest held task');
});

/* kosmos#8352: room for an honest partial; the limit still holds. */
test('kosmos#8352: what agents are told the note holds is the real limit', () => {
  const taught = fs.readFileSync(nodePath.join(__dirname, 'defaults.js'), 'utf8').match(/it holds (\d+) characters/);
  assert.ok(taught, 'the instruction no longer says what the note holds');
  assert.equal(Number(taught[1]), tasks.BUILT_NOTE_MAX);
});

test('kosmos#8352: a built note of 1000 characters is kept whole and one more is refused', () => {
  assert.equal(tasks.BUILT_NOTE_MAX, 1000);
  const id = projects.create({ name: 'Note cap ' + Math.random().toString(36).slice(2), agents: ['rex'] }).id;
  const n = tasks.create(id, { sentence: 'A partial' }).number;
  const over = tasks.setBuilt(id, n, { by: 'rex', note: 'x'.repeat(1001) });
  assert.equal(over.ok, false);
  assert.match(over.because, /1000 characters or fewer/);
  const fits = tasks.setBuilt(id, n, { by: 'rex', note: 'y'.repeat(1000) });
  assert.equal(fits.ok, true, fits.because);
  assert.equal(projects.readAll().find((p) => p.id === id).tasks.find((t) => t.number === n).builtNote.length, 1000);
  const emoji = tasks.create(id, { sentence: 'Emoji' }).number;
  assert.equal(tasks.setBuilt(id, emoji, { by: 'rex', note: '\u{1F600}'.repeat(1000) }).ok, true, 'characters, not UTF-16 units');
  assert.equal(tasks.setBuilt(id, emoji, { by: 'rex', note: '\u{1F600}'.repeat(1001) }).ok, false);
});
