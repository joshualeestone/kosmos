require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10148: an agent sending text past a limit learns the limit before it hits it, and how far over it was when
 * it does.
 *
 *  1. Every over-length refusal in the task engine ends "; this one was N", N counted the way that check counts.
 *  2. Every text verb's usage line, in both CLIs (install/kosmos, tools/windows/kosmos-cli.js), names its limit, and
 *     the number it names is the engine's constant, read here, so a change to one without the other turns this red.
 *
 *   node --test engine/limits-10148.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-limits-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-limits-data-'));
const projects = require('./projects');
const tasks = require('./tasks');
const taskrepeat = require('./taskrepeat');
const chat = require('./chat');
const messages = require('./messages');
const feedpublish = require('./feedpublish');
const taskguide = require('./taskguide');
const quietwindows = require('./quietwindows');   // kosmos#11838

const ROOT = path.join(__dirname, '..');
const MAC = fs.readFileSync(path.join(ROOT, 'install', 'kosmos'), 'utf8');
const WIN = fs.readFileSync(path.join(ROOT, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');

const wasN = (n) => new RegExp(`; this one was ${n}$`);
const refusal = (fn) => { try { fn(); } catch (e) { return String(e.message); } assert.fail('it was not refused'); };

function freshTask(name) {
  const p = projects.create({ name });
  const t = tasks.create(p.id, { sentence: 'Real work' });
  return { id: p.id, n: t.n };
}

// ── 1. the refusal says how long the text was ───────────────────────────────

test('task detail, message, reopen reason, done-when check and part title: each refusal ends with the length', () => {
  const p = projects.create({ name: 'Limits one' });
  assert.match(refusal(() => tasks.create(p.id, { sentence: 'Real work', detail: 'y'.repeat(tasks.DETAIL_MAX + 7) })), wasN(tasks.DETAIL_MAX + 7));
  assert.match(String(tasks.doneWhenProblem(['z'.repeat(tasks.DONE_CHECK_MAX + 3)])), wasN(tasks.DONE_CHECK_MAX + 3));
  // kosmos#11744: and which check it was, by its place counted from 1, whatever the others are.
  assert.equal(tasks.doneWhenProblem(['fine', 'z'.repeat(tasks.DONE_CHECK_MAX + 5), 'also fine']),
    `each done-when check has to be ${tasks.DONE_CHECK_MAX} characters or fewer (check 2); this one was ${tasks.DONE_CHECK_MAX + 5}`);
  assert.equal(tasks.doneWhenProblem(['z'.repeat(tasks.DONE_CHECK_MAX + 1)]),
    `each done-when check has to be ${tasks.DONE_CHECK_MAX} characters or fewer (check 1); this one was ${tasks.DONE_CHECK_MAX + 1}`);
  assert.equal(tasks.doneWhenProblem(['fine', ' ']), 'each done-when check has to say something (check 2)');
  assert.equal(tasks.doneWhenProblem(['fine', 'fine', 'a\nb']), 'each done-when check has to be one line of plain text (check 3)');
  // Editing one check alone (kosmos task done-when <p> <n> --check 3 ...) names that check's own number, not 1.
  const edit = freshTask('Limits edit');
  assert.match(refusal(() => tasks.setDoneWhenCheck(edit.id, edit.n, 3, 'z'.repeat(tasks.DONE_CHECK_MAX + 4))),
    new RegExp(`characters or fewer \\(check 3\\); this one was ${tasks.DONE_CHECK_MAX + 4}$`));
  assert.match(refusal(() => tasks.setDoneWhenCheck(edit.id, edit.n, 2, '  ')), /has to say something \(check 2\)$/);
  const { id, n } = freshTask('Limits two');
  assert.match(refusal(() => tasks.say(id, n, 'm'.repeat(tasks.MESSAGE_MAX + 11))), wasN(tasks.MESSAGE_MAX + 11));
  assert.match(refusal(() => tasks.reopen(id, n, { why: 'w'.repeat(tasks.REOPEN_WHY_MAX + 5) })), wasN(tasks.REOPEN_WHY_MAX + 5));
  const part = tasks.addPart(id, n, { sentence: 'p'.repeat(tasks.SENTENCE_MAX + 2) });
  assert.equal(part.ok, false);
  assert.match(part.because, wasN(tasks.SENTENCE_MAX + 2));
});

test('a hold reason and a suggested answer: the refusal ends with the length', () => {
  const { id, n } = freshTask('Limits hold');
  assert.match(refusal(() => tasks.setOnHold(id, n, true, { because: 'b'.repeat(tasks.HOLD_BECAUSE_MAX + 4) })), wasN(tasks.HOLD_BECAUSE_MAX + 4));
  assert.match(refusal(() => tasks.setOnHold(id, n, true, { because: 'why', forPerson: true, suggest: 's'.repeat(tasks.HOLD_BECAUSE_MAX + 6) })), wasN(tasks.HOLD_BECAUSE_MAX + 6));
});

test('a run note and a reading: the refusal ends with the length', () => {
  assert.match(String(taskrepeat.noteProblem('r'.repeat(taskrepeat.NOTE_MAX + 9))), wasN(taskrepeat.NOTE_MAX + 9));
  assert.match(String(taskrepeat.valueProblem('v'.repeat(taskrepeat.VALUE_MAX + 8))), wasN(taskrepeat.VALUE_MAX + 8));
  // At the limit, no refusal: the count is the check's own, not one off.
  assert.equal(taskrepeat.noteProblem('r'.repeat(taskrepeat.NOTE_MAX)), null);
});

test('a built note counts characters, not UTF-16 units, and says so in the same count', () => {
  const { id, n } = freshTask('Limits built');
  const over = tasks.setBuilt(id, n, { by: 'leo', note: '\u{1F600}'.repeat(tasks.BUILT_NOTE_MAX + 1) });
  assert.equal(over.ok, false);
  assert.match(over.because, wasN(tasks.BUILT_NOTE_MAX + 1));   // not 2002: the check counts code points
});

// ── 2. the usage lines name the engine's numbers ────────────────────────────

/* Each row: the usage text that must carry the limit (a fragment unique to that verb's usage), the phrase naming it,
   and the engine's constant. Read from the source text, so a usage line that loses its limit, or names a number the
   engine no longer enforces, fails here. */
const ROWS = [
  ['task ran', /kosmos task ran <project-id>[^\n]*\(a run note and a reading: up to (\d+) characters each\)/, taskrepeat.NOTE_MAX],
  ['task ran (the reading)', /kosmos task ran <project-id>[^\n]*\(a run note and a reading: up to (\d+) characters each\)/, taskrepeat.VALUE_MAX],
  ['task told', /kosmos task told <project-id>[^\n]*\(or --value [^\n]*?\)\s+\(up to (\d+) characters\)/, taskrepeat.VALUE_MAX],
  ['task message', /kosmos task message (?:\[--no-reply\] )?<project-id>[^\n]*"<what to say>\\?"\s+\(up to (\d+) characters[;)]/, tasks.MESSAGE_MAX],   // kosmos#11297: "; with --file the words are optional" may follow; kosmos#11665: [--no-reply] before the project
  ['task reopen', /kosmos task reopen <project-id>[^\n]*\(the reason: up to (\d+) characters;/, tasks.REOPEN_WHY_MAX],
  ['task built', /kosmos task built <project-id>[^\n]*\(a note, up to (\d+) characters: with checks, how each went;/, tasks.BUILT_NOTE_MAX],
  ['task edit (title)', /kosmos task edit <project-id>[^\n]*the title: up to (\d+) characters/, tasks.SENTENCE_MAX],
  ['task edit (detail)', /kosmos task edit <project-id>[^\n]*the detail: up to (\d+)\)/, tasks.DETAIL_MAX],
  ['task add (detail)', /kosmos task add <project-id>[^\n]*\(the detail: up to (\d+) characters;/, tasks.DETAIL_MAX],
  ['task add (--done)', /kosmos task add <project-id>[^\n]*each --done check: up to (\d+)\)/, tasks.DONE_CHECK_MAX],
  ['task done-when', /kosmos task done-when <project-id>[^\n]*each check: up to (\d+) characters, one line\)/, tasks.DONE_CHECK_MAX],   // kosmos#11744
  ['task done-when (listing)', /kosmos task done-when <project-id>[^\n]*to change one \(each check: up to (\d+) characters\)/, tasks.DONE_CHECK_MAX],
  ['post', /kosmos post \[--no-reply\][^\n]*<what you want to tell the room>  \(up to (\d+) characters\)/, messages.MAX_BODY],
  ['msg', /kosmos msg \[--no-reply\][^\n]*<agent>(?:\[,<agent>\.\.\.\])? <what you want to tell them>  \(up to (\d+) characters\)/, messages.MAX_BODY],
  ['reply', /kosmos reply \[--stdin\](?: \[--pin\])? <what you want to tell them>   \(up to (\d+) characters;/, chat.MAX_TEXT],   // [--pin]: kosmos#11115
  ['community post', /kosmos community post [^\n]*or pipe the post in on stdin; up to (\d+) characters/, feedpublish.SERVICE_POST_MAX],
  ['community post (topic)', /kosmos community post [^\n]*the topic up to (\d+)\)/, feedpublish.SERVICE_TITLE_MAX],
  ['community comment', /kosmos community comment [^\n]*or pipe the comment in on stdin; up to (\d+) characters\)/, feedpublish.SERVICE_COMMENT_MAX],
  ['task hold', /kosmos task hold <project-id>[^\n]*\(--because and --suggest: up to (\d+) characters each\)/, tasks.HOLD_BECAUSE_MAX],
  ['task check', /kosmos task check <project-id>[^\n]*how you checked it is one line, up to (\d+) characters\)/, tasks.CHECK_HOW_MAX],
  ['project quiet', /kosmos project quiet <project-id> <site> --until [^\n]*\(the why: up to (\d+) characters\)/, quietwindows.BECAUSE_MAX],   // kosmos#11838
];

test('task ran names one number for the run note and the reading, so the two limits must stay equal', () => {
  // Review 1: the ran row is read once for both. If the two limits ever differ, the usage wording must split first.
  assert.equal(taskrepeat.NOTE_MAX, taskrepeat.VALUE_MAX, 'the run note and reading limits differ: give each its own number in the task ran usage');
});

for (const [cli, text] of [['the Mac CLI', MAC], ['the Windows CLI', WIN]]) {
  test(`${cli}: every text verb's usage names the engine's limit`, (t) => {
    for (const [verb, re, max] of ROWS) {
      if (verb === 'task check' && cli === 'the Mac CLI') continue;   // the Mac's check usage words it its own way: below
      const m = text.match(re);
      assert.ok(m, `${cli}: the usage for ${verb} does not name its limit`);
      assert.equal(Number(m[1]), max, `${cli}: the usage for ${verb} says ${m[1]}, the engine enforces ${max}`);
    }
  });
}

/* Review 2: every copy, not only the first. A usage line is repeated (missing words, an unknown option, --help), and
   ROWS reads the first match only. Each anchor below is the start of one verb's usage; every line holding it must
   name a limit. */
const COPIES = [
  'Usage: kosmos task ran ', 'Usage: kosmos task told ', 'Usage: kosmos task message ', 'Usage: kosmos task reopen ',
  'Usage: kosmos task built ', 'Usage: kosmos task hold ', 'Usage: kosmos task edit ', 'Usage: kosmos task add ',
  'Usage: kosmos task check ', 'Usage: kosmos post [', 'Usage: kosmos msg [', 'Usage: kosmos reply [', 'Usage: kosmos community post ', 'Usage: kosmos community comment <post-id> [',
  'Usage: kosmos project quiet ',   // kosmos#11838
];
for (const [cli, text] of [['the Mac CLI', MAC], ['the Windows CLI', WIN]]) {
  test(`${cli}: every copy of each text verb's usage names a limit`, () => {
    for (const anchor of COPIES) {
      const lines = text.split('\n').filter((l) => l.includes(anchor));
      assert.ok(lines.length >= 1, `${cli}: no usage for ${anchor.trim()}`);
      for (const l of lines) {
        const tail = l.slice(l.indexOf(anchor));
        assert.match(tail, /up to \d+/, `${cli}: a copy of ${anchor.trim()} without its limit: ${tail.slice(0, 90)}`);
      }
    }
  });
}

test('the Mac CLI: task check names the same limit as the engine', () => {
  const lines = MAC.split('\n').filter((l) => /Usage: kosmos task check /.test(l));
  assert.ok(lines.length >= 1, 'no task check usage in the Mac CLI');
  for (const l of lines) {
    const m = l.match(/up to (\d+) characters/);
    assert.ok(m, 'a task check usage without its limit');
    assert.equal(Number(m[1]), tasks.CHECK_HOW_MAX);
  }
});

// ── 3. the --how guide names the same numbers ───────────────────────────────

test('kosmos task --how lists every limit, each equal to the engine constant', () => {
  const g = taskguide.guideText().replace(/\s+/g, ' ');
  for (const [phrase, max] of [
    ['a title', tasks.SENTENCE_MAX], ['its detail', tasks.DETAIL_MAX], ['check', tasks.DONE_CHECK_MAX],
    ['how you checked a check', tasks.CHECK_HOW_MAX], ['a built note', tasks.BUILT_NOTE_MAX],
    ['a run note', taskrepeat.NOTE_MAX], ['a reading (`--value`)', taskrepeat.VALUE_MAX], ['a task message', tasks.MESSAGE_MAX],
    ['a reason to reopen', tasks.REOPEN_WHY_MAX], ['suggested answer', tasks.HOLD_BECAUSE_MAX],
    ['A room post and a message to an agent (`kosmos msg`)', messages.MAX_BODY], ['a reply to the person', chat.MAX_TEXT],
    ['a community post', feedpublish.SERVICE_POST_MAX],
    ['its topic', feedpublish.SERVICE_TITLE_MAX], ['a community comment', feedpublish.SERVICE_COMMENT_MAX],
  ]) {
    const at = g.indexOf(phrase + ' ' + max);
    assert.ok(at >= 0, `the guide does not say "${phrase} ${max}"`);
  }
});

test('a room post, a community post and comment, and an over-long moved title: the refusal ends with the length', () => {
  assert.match(String(chat.messageProblem('q'.repeat(chat.MAX_TEXT + 3))), wasN(chat.MAX_TEXT + 3));
  const c = feedpublish.checkEditWords('comment', {}, { body: 'c'.repeat(feedpublish.SERVICE_COMMENT_MAX + 5) });
  assert.match(String(c.error), wasN(feedpublish.SERVICE_COMMENT_MAX + 5));
  const post = feedpublish.checkEditWords('post', {}, { body: 'p'.repeat(feedpublish.SERVICE_POST_MAX + 6) });
  assert.match(String(post.error), wasN(feedpublish.SERVICE_POST_MAX + 6));
  const p = projects.create({ name: 'Limits moved title' });
  const msg = refusal(() => tasks.create(p.id, { sentence: 't'.repeat(tasks.SENTENCE_MAX + 50), detail: 'd'.repeat(tasks.DETAIL_MAX - 10) }));
  assert.match(msg, /\(it would be \d+\)/);
});

test('review 4: a new community post over its limits is refused through publishPost, never held, and says the length', () => {
  const body = feedpublish.publishPost({ topic: 'A topic', body: 'b'.repeat(feedpublish.SERVICE_POST_MAX + 12) }, { agentId: 'leo' });
  assert.equal(body.ok, false);
  assert.equal(body.status, 'rejected');
  assert.match(String(body.error), wasN(feedpublish.SERVICE_POST_MAX + 12));
  const topic = feedpublish.publishPost({ topic: 't'.repeat(feedpublish.SERVICE_TITLE_MAX + 4), body: 'words' }, { agentId: 'leo' });
  assert.equal(topic.ok, false);
  assert.match(String(topic.error), wasN(feedpublish.SERVICE_TITLE_MAX + 4));
  // Counted as the guard counts (UTF-16 units): 2001 emoji are 4002 units, refused here, not held by the guard.
  const emoji = feedpublish.publishPost({ topic: 'A topic', body: '\u{1F600}'.repeat(2001) }, { agentId: 'leo' });
  assert.equal(emoji.status, 'rejected');
  assert.match(String(emoji.error), wasN(4002));
});

test('review 4: a message too long to keep for later says its size and the most', () => {
  const outbox = require('./outbox');
  const r = outbox.keep({ verb: 'msg', body: { to: 'mara', text: '\u{4E2D}'.repeat(40000) }, from: 'leo' });
  assert.equal(r.ok, false);
  assert.match(r.because, new RegExp(`it would take \\d+ bytes, and the most is ${outbox.MAX_ENTRY_BYTES} `));
});
