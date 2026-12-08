'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9871 (feedback 12-04): an agent @-named a person outside Kosmos in a project room for two weeks. Nobody could
 * receive it, and nothing told the agent: #8566's sentence covered a name in the post's own header, not an @-name. Now
 * an @-name that names no member gets the same sentence, and the sentence says that no room reaches someone outside
 * Kosmos, naming the command that parks the waiting task on the person who runs this computer instead.
 *
 * The harness is messages.unmatched-8566.test.js's: every root sandboxed, a room of four, a fleet that knows them.
 *
 *   node --test engine/messages.outsider-9871.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-outsider-9871-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const fleet = require('../test-support/fleet');
const roomloop = require('./roomloop');

const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'kano', 'subzero', 'mara'];
const FLEET = () => [
  fleet.agent('leo', { state: 'idle' }),
  fleet.agent('kano', { state: 'idle' }),
  fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
  fleet.agent('mara', { state: 'idle' }),
];

function arm() {
  chat.setRunner((args) => (args[0] === 'display-message'
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : { ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  chat.setDryRun(false);
}
function send(input, agents = FLEET(), members = MEMBERS) {
  const board = fleet.install(agents);
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, ...input }, board.agents, members);
    assert.equal(sent.state, chat.DELIVERY.PLACED, sent.because || '');
    return sent;
  } finally { board.restore(); }
}
const note = (text, agents, members) => send({ text }, agents, members).ambiguousNote;

test.beforeEach(() => { chat.resetForTests(); messages.resetForTests(); roomloop.resetForTests(); try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ } });
test.after(() => { chat.setRunner(null); chat.setDryRun(true); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const OUTSIDE = " If it is someone outside Kosmos, no room reaches them: for a task that waits on them, use kosmos task hold " + PROJECT + " <task-number> --for-you --because '<what you need>'.";

test('an @-name no member has is told, as a header name is, alone or inside a sentence', () => {
  for (const [text, name] of [['@Marla can you sign it', '@Marla'], ['Hi @Marla, can you sign it?', '@Marla'], ['done, @Marla.', '@Marla']]) {
    const sent = send({ text });
    assert.ok(!Object.values(sent.outcomes).includes('placed'), text + ': PRE-CONTROL, it woke no one');
    assert.ok(sent.ambiguousNote && sent.ambiguousNote.startsWith(name + ' is not the name of any member of this project, so this post woke no one by it'), text + ': ' + sent.ambiguousNote);
    assert.ok(sent.ambiguousNote.includes('Members you can address: @kano, Sub-Zero (@subzero), @mara.' + OUTSIDE), text);
  }
  assert.match(send({ text: '@Marla, @Quist: please' }).ambiguousNote, /^@Marla and @Quist are not names of any member/, 'two are said together');
  assert.match(send({ text: "@O'Brien, can you sign it" }).ambiguousNote, /^@O'Brien is not the name/, 'an apostrophe is part of a name');
  assert.match(send({ text: '@José, can you sign it' }).ambiguousNote, /^@José is not the name/, 'a letter outside ASCII is part of a name');
  assert.match(send({ text: '@Иван, @Пётр: sign it' }).ambiguousNote, /^@Иван and @Пётр are not names/, 'two names in another script stay two');
  assert.match(send({ text: '@Иван, @Иван: sign it' }).ambiguousNote, /^@Иван is not the name/, 'one name in another script said twice is said once');
  assert.match(send({ text: 'the lease is ready\n@Marla, can you sign it' }).ambiguousNote, /^@Marla is not the name/, 'a post of lines still speaks before a comma');
  assert.match(send({ text: 'Thanks. @Marla, @Quist, can you both sign it' }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: a run of @-names after a sentence is still addressed');
  assert.match(send({ text: 'ok @Marla, can you sign it' }).ambiguousNote, /^@Marla is not the name/, 'kosmos#9872: after a greeting word');
  assert.match(send({ text: '@Marla, I need you to sign it' }).ambiguousNote, /^@Marla is not the name/, 'kosmos#9872: one name before a comma keeps the placement rule');
  assert.match(send({ text: 'mail bob@x.com, @Marla: please' }).ambiguousNote, /^@Marla is not the name/, 'kosmos#9872: an e-mail domain is no @-word of a run');
  assert.match(send({ text: 'see @Marla. @Quist: please' }).ambiguousNote, /@Quist/, 'kosmos#9872: a full stop ends a run');
  assert.match(send({ text: '@Marla AND @Quist: please' }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: a joining word in capitals');
  assert.match(send({ text: '@Marla and @Quist please sign it' }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: a run before a lower-case word');
  assert.match(send({ text: 'Thanks. @Marla, @Quist can you sign' }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: after a sentence, before a lower-case word');
  assert.match(send({ text: '@Marla, @Quist, I need you to sign' }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: a run, a comma and a capitalised word');
  { const text = 'Hi @Marla, @Quist,\nCan you both sign the lease?'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'cc @Marla, @Quist'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'Hi team, @Marla and @Quist: sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'Good morning @Marla and @Quist, can you sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'Hi all, @Marla and @Quist, can you sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'Team, @Marla and @Quist please sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  { const text = 'bump deps, etc. @Marla, @Quist can you sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, 'kosmos#9872: ' + text); }
  assert.match(send({ text: '@Marla, @scope/pkg: please' }).ambiguousNote, /^@Marla is not the name/, 'kosmos#9872: a package joins no run');
  assert.match(send({ text: 'Leo -> Marla: and @Marla' }).ambiguousNote, /^Marla is not the name/, 'one name said both ways is said once');
  assert.match(send({ text: 'Leo -> Marla: sign it' }).ambiguousNote, new RegExp(OUTSIDE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'the header form says the outside sentence too');
});

test('CONTROL: an @-name that is not a name, or may mean a member, or woke someone, says nothing', () => {
  for (const text of ['see @types/node for it', 'write to marla@example.com', 'it is in `@Marla` the fixture', '@all heads up', '@everyone look',
    '@Mar can you', '@Kano please', '@kano and @Marla', '@Sub please', '@Marla2 x', 'Marla, a bare first name',
    // A lower-case word and the commonest code words after @ are not taken for a person (review round 1).
    '@marla can you', 'use @media for it', 'add @Override there', 'the @param line', 'tag it @Deprecated',
    // Round 2: an @-word mid-sentence is not placed as an address; code annotations are endless, a list is not.
    'fixed the @Transactional handler', 'it runs on @MainActor now', 'I asked @Marla about it yesterday',
    // Round 4: an annotation inside a post, or before a bracket or a capitalised word, is code. (One that OPENS the post
    // before a lower-case word reads as '@Marla can you' does and is told: a known residual, written in the plan.)
    'the fix:\n@Transactional\npublic void x() {}', '@GetMapping("/x")\nhandler', '@RestController Foo', 'fixed it\n@State private var x',
    // Round 6: either end of a pasted block of lines.
    '@Published var x\nvar y = 1', 'add this:\n@Transactional', '@MainActor func f()\n{}',
    // kosmos#9872: a comma-separated list of annotations mid-sentence is code, not addresses.
    'added @Transactional, @Cacheable and @Async to the service', 'marked it @MainActor, @Sendable for now',
    'added @Transactional, @Cacheable and @Async', 'fix:\n@Transactional, @Cacheable\nclass X {}',
    'add these:\n@Transactional, @Cacheable', 'e.g. @Transactional, @Cacheable or @Async are fine',
    'see this:\n@Service @Transactional public class Foo {\n}']) {
    assert.equal(send({ text }).ambiguousNote, undefined, text);
  }
  assert.ok(send({ text: '@Marla x' }).ambiguousNote, 'CONTROL: the same room speaks of @Marla');
});

test('an agent off the project gets the outsider sentence only, not this one too', () => {
  const n = send({ text: '@homer please' }, [...FLEET(), fleet.agent('homer', { state: 'idle' })]).ambiguousNote;
  assert.equal(n, 'The agent named homer is not on this project, so this post did not reach that agent. To reach it: kosmos msg homer. The person can read every post here.');
});

test('a room with no member but the poster says nothing (as for a header name)', () => {
  assert.equal(send({ text: '@Marla x' }, [fleet.agent('leo', { state: 'idle' })], ['leo']).ambiguousNote, undefined, 'only the poster');
});

test('kosmos#9872: the @-names of a post are read in time linear in the post (patterns that backtracked or rescanned took seconds)', () => {
  // Every word followed by a comma reaches the run reading, the case a quadratic loop pays for. The time at the post's
  // length cap is checked against the time at a tenth of it, floored at 5 ms. Measured 12-04: this code about 9 ms at the
  // cap, under 2x; the same code reading the runs once per word about 200 ms, about 40x.
  // Each sample is a different text and must come back with the note: the room answers a repeated post as a duplicate
  // without reading its @-names, so repeating one text timed a path that never reached them (measured 12-04: the slow
  // version took 2 ms through send that way, and 200 ms when it was actually read).
  let sample = 0;
  const once = (n, sep, end) => {
    sample += 1;
    const text = ('@Ab' + sep).repeat(n) + end + ' ' + sample; const t0 = process.hrtime.bigint(); const sent = send({ text });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.match(sent.ambiguousNote || '', /@Zed/, 'the @-names were read');
    return ms;
  };
  const time = (n, sep, end = 'x @Zed, hi') => Math.min(once(n, sep, end), once(n, sep, end), once(n, sep, end));   // the best of three, so a pause on a busy machine is not read as growth
  for (const sep of [', ', ',  ', '  ', ' and ']) {
    const n = Math.floor(9000 / (3 + sep.length));
    time(n, sep);   // warm
    const small = Math.max(time(Math.floor(n / 10), sep), 5);   // a 5 ms floor: below it, send's own cost is noise
    const big = time(n, sep);
    assert.ok(big < 1000, 'separator ' + JSON.stringify(sep) + ': ' + n + ' words took ' + big.toFixed(0) + ' ms');
    // 20, not 12: linear code on a slow runner was projected at about 10.6x once the small sample clears the floor.
    assert.ok(big / small < 20, 'separator ' + JSON.stringify(sep) + ': ' + (big / small).toFixed(1) + 'x for 10x the words');
  }
});

test('kosmos#9874: in a post of several lines, a run before a lower-case word is told only when the word reads as a request', () => {
  { const text = 'Hi all\n@Marla and @Quist please sign'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, text); }
  { const text = '@Marla and @Quist can you sign this?\nThanks'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, text); }
  { const text = 'Hi\n@Marla and @Quist let me know if it works'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, text); }
  { const text = 'Hi\n@Marla and @Quist can you sign the form(s)?'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, text); }
  { const text = 'Hi\n@Marla, @Quist, can you check that x = 2 in prod'; assert.match(send({ text }).ambiguousNote, /^@Marla and @Quist are not names/, text); }
  { const text = 'see this:\n@Service @Transactional public class Foo {\n}'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@IBOutlet @Published weak var label: UILabel!'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@Test @Composable fun render() {'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@Serializable @Immutable data object Empty'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@NotNull @Valid final UserDto dto,'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@MainActor @Sendable let handler: Handler'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@Input @Optional readonly foo: string'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  { const text = 'fix:\n@Sendable @MainActor any Foo'; assert.equal(send({ text }).ambiguousNote, undefined, 'CONTROL: ' + text); }
  // Accepted, the quiet side: a request that opens with another verb is silent in a post of several lines.
  assert.equal(send({ text: 'Hi\n@Marla and @Quist open the PR when ready' }).ambiguousNote, undefined);
});

/* kosmos#9874: the note names the room's own id in the hold step, so it can be run as written. An id that is not a
   plain one keeps the placeholder: a shell character, a space, a leading - (read as an option), upper case (no room id
   has it), empty, over 128, or not a string. So no command it prints runs anything but the hold. */
test('kosmos#9874: the hold step names this room by its id, and only a plain id', () => {
  const roster = [];
  const note = (pid) => messages.unmatchedNote('@Marla: sign', ['kano'], roster, 'leo', '@Marla: sign', [], false, pid);
  assert.match(note('henderson-lease'), /kosmos task hold henderson-lease <task-number> --for-you/);
  assert.match(note('fleet_2'), /kosmos task hold fleet_2 <task-number>/);
  assert.match(note('_x'), /kosmos task hold _x <task-number>/);
  assert.ok(note('x'.repeat(128)).includes('kosmos task hold ' + 'x'.repeat(128) + ' <task-number>'), 'a 128-character id is printed');
  for (const pid of ['a;rm -rf x', 'two words', '$(id)', '-x', '--help', 'Fleet', '', undefined, null, 7, 'x'.repeat(129)]) {
    const n = note(pid);
    assert.match(n, /kosmos task hold <project-id> <task-number>/, 'kosmos#9874: ' + JSON.stringify(pid) + ': ' + n);
  }
});

test('kosmos#9874 item 1: a list introduced as annotations (a kind word, then a colon straight before the list) is code', () => {
  const told = (text) => assert.match(send({ text }).ambiguousNote || '', /^@Marla and @Quist are not names/, text);
  const quiet = (text) => assert.equal(send({ text }).ambiguousNote, undefined, text);
  // The clause that introduces the list says what the @-words are: a signal that is not placement.
  quiet('Annotations used: @Transactional, @Cacheable and @Async.');
  quiet('I added two annotations: @Transactional, @Cacheable');
  quiet('The decorators are: @Cached, @Retry');
  quiet('Two property wrappers: @Published, @Binding');
  quiet('Annotations in Foo.java as of v2.1: @Transactional, @Cacheable');
  quiet('Done. Annotations used: @Transactional, @Cacheable');
  quiet('Done - annotations: @Transactional, @Cacheable');
  // CONTROLS: the same shapes with no kind word are still told.
  told('Reviewers used: @Marla, @Quist and nobody else.');
  told('I added two reviewers: @Marla, @Quist');
  told('@Marla, @Quist: both need to sign');
  // Reviews 1 and 2: the kind word must be in the clause that ends in the colon. In an earlier sentence or clause, or
  // with no colon before the list, it says nothing about the run; each of these was told before this change.
  told('The annotations are in. @Marla and @Quist please sign.');
  told('Annotations done; @Marla and @Quist please sign.');
  told('The annotations are in, @Marla and @Quist: please sign');
  told('Annotations done - @Marla and @Quist: please sign');
  told('Per the directive, @Marla and @Quist: please sign');
  told('QA attributes the bug to @Marla and @Quist: can you check?');
  told('Annotations done. Reviewers: @Marla, @Quist');
  told('The annotations are done, reviewers: @Marla and @Quist');
  told('Review the macro changes please, approvers: @Marla and @Quist');
  told('Annotations done - reviewers: @Marla and @Quist');
  // Review 3: only plain words may stand between the kind word and the colon.
  for (const text of ['Annotations: reviewers: @Marla, @Quist', '(Annotations done.) Reviewers: @Marla, @Quist',
    'He said "fix the annotations." Reviewers: @Marla, @Quist', '**Annotations done.** Reviewers: @Marla, @Quist',
    'Annotations done \u2013 reviewers: @Marla and @Quist', 'Annotations done -- reviewers: @Marla and @Quist',
    'Annotations done (reviewers: @Marla, @Quist, please sign)', 'Annotations done\nReviewers: @Marla, @Quist: please sign',
    'The annotations that we added in the last three sprints all went in: @Marla, @Quist',
    'New directive: @Marla, @Quist please own the rollout', 'Macros for lunch: @Marla, @Quist?']) told(text);
  // A kind word inside another word, or cut out of one by the 64-character look-back, is no kind word.
  told('He misattributes it: @Marla, @Quist');
  told('He misattributes it to the two of them as we agreed on the call earl: @Marla, @Quist');
  told('A macroscopic view: @Marla, @Quist');
  // ...but past the look-back, a kind word that starts its own line has a non-letter (the line break) before it.
  quiet('z'.repeat(70) + '\nannotations: @Transactional, @Cacheable: both needed');
  // The 64 characters read before the list, further into a post: a kind word that begins them may be a longer word's
  // tail, so it does not count; one with a space before it inside them does. And more than six words is no introduction.
  told('He mis' + 'attributes ' + 'w'.repeat(51) + ': @Marla, @Quist');
  quiet('z'.repeat(10) + ' annotations ' + 'w'.repeat(49) + ': @Transactional, @Cacheable');
  told('Annotations we put in on that day last week: @Marla, @Quist');
  // Review 2: spelling is no signal. Agents here are named like identifiers, so these stay told.
  for (const text of ['@PigeonPete and @BaronDraxum: sign', 'Fixed. @MainActor and @Sendable were missing']) {
    assert.match(send({ text }).ambiguousNote || '', / are not names of any member/, text);
  }
  // Not built, by design: a list with no introduction stands where the people line stands (told above).
  assert.match(send({ text: 'Fixed. @Transactional and @Cacheable were missing' }).ambiguousNote || '', /^@Transactional and @Cacheable are not names/, 'the known residual');
});

test('kosmos#9872 review 10/12: after a weak opener only a request counts; a run ending a post is silent, since placement cannot tell code', () => {
  const told = (text) => assert.match(send({ text }).ambiguousNote || '', /^@Marla and @Quist are not names/, text);
  const quiet = (text) => assert.equal(send({ text }).ambiguousNote, undefined, text);
  // Weak openers (so, ok, okay, a bare short phrase and a comma): an annotation list after them is silent (it spoke).
  quiet('So @Transactional and @Cacheable fix it');
  quiet('Also, @Transactional and @Cacheable are needed');
  quiet('done, @Marla and @Quist.');   // commalist-9872.md: silent; a later opener rule had made it speak
  // ...but a request after a weak opener still speaks, as do a real greeting and a plain clause start.
  told('So @Marla and @Quist can you sign');
  told('Hi team, @Marla and @Quist review this');
  told('Thanks. @Marla, @Quist, can you sign');
  told('Thanks all, @Marla and @Quist.');
  // Review 12, measured: the end of a post, thanks and a dash were tried and reverted. Each pair stands in the same place,
  // so telling the first would tell the second; the rule stays silent on both (the plan's side).
  for (const [person, code] of [
    ['lgtm @Marla @Quist', 'LGTM @Transactional @Cacheable'],
    ['Can you two check the lease draft @Marla, @Quist?', 'Can you add @Transactional and @Cacheable?'],
    ['thanks for the review @Marla and @Quist', 'Thanks for the fix @Transactional and @Cacheable'],
    ['@Marla @Quist - can you sign', '@Transactional, @Cacheable - can you explain the difference?'],
  ]) { quiet(person); quiet(code); }
  // CONTROL: kosmos#9872's own shape.
  quiet('added @Transactional, @Cacheable and @Async');
});
