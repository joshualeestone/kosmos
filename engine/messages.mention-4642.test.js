'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4642: a room post addresses a member by its session name OR its display name, whatever the case and
 * punctuation, and only in the @ form. Before this, only the exact, case-sensitive session name counted, so
 * `@Kano` and `@Sub-Zero` reached kano and subzero marked "not addressed to you" (measured: 10 such posts in
 * one week on a real board).
 *
 * Every root is sandboxed (data, workers, launch, claude config): a display name is read from the agent's
 * creation record before its instruction file, and an unsandboxed launch root reads the real fleet's records.
 *
 *   node --test engine/messages.mention-4642.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-mention-4642-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const fleet = require('../test-support/fleet');
const roomhold = require('./roomhold');
const roomloop = require('./roomloop');

const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'kano', 'subzero', 'mara'];

function arm() {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  // Every envelope and the pane it was typed at (the paste-buffer's -t, which the submit Enter follows).
  return () => {
    const out = []; let cur = ''; let target = null; let has = false;
    for (const a of calls) {
      if (a[0] === 'set-buffer') { cur += a[a.length - 1]; has = true; }
      else if (a[0] === 'paste-buffer') target = a[a.length - 1];
      else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && has) { out.push({ text: cur, target }); cur = ''; target = null; has = false; }
    }
    return out;
  };
}

/* Who each post reached as ADDRESSED ([message from ...]) and as BACKGROUND, by pane. `agents` is the
   fleet (display names included); `members` is the room. */
const FLEET = () => [
  fleet.agent('leo', { state: 'idle' }),
  fleet.agent('kano', { state: 'idle' }),
  fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
  fleet.agent('mara', { state: 'idle' }),
];
function post(text, agents = FLEET(), members = MEMBERS) {
  const board = fleet.install(agents);
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    const typed = arm();
    const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text }, board.agents, members);
    assert.equal(sent.state, chat.DELIVERY.PLACED, sent.because || '');
    const who = (s) => (/=([a-z0-9_-]+)-discord:/.exec(s.target || '') || [])[1];
    const envelopes = typed().filter((s) => s.text.startsWith('['));
    /* kosmos#7246 slice 2: an agent's post reaches only the members it addresses; every other member but the sender
       is quiet (not typed, not held). So "background" is now the quiet members, read from the outcomes. */
    const others = members.filter((m) => m !== 'leo').sort();
    assert.deepEqual(Object.keys(sent.outcomes || {}).sort(), others, 'every member but the sender has an outcome');
    const addressed = envelopes.filter((s) => s.text.startsWith('[message from your colleague')).map(who).sort();
    assert.equal(envelopes.length, addressed.length, 'only the addressed members are typed to');
    return {
      addressed,
      background: others.filter((m) => sent.outcomes[m] === roomhold.QUIET),
      row: messages.readLog().filter((m) => m && m.kind === 'post').pop(),
      note: sent.ambiguousNote,
      sent,
    };
  } finally { board.restore(); }
}

// kosmos#7246 slice 2: roomloop.resetForTests, so the per-project agent-wake cap never quiets a later test's post.
test.beforeEach(() => { chat.resetForTests(); messages.resetForTests(); roomloop.resetForTests(); try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ } });
test.after(() => { chat.setRunner(null); chat.setDryRun(true); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('#4642: @Kano and @KANO address kano (the session name, any case)', () => {
  assert.deepEqual(post('can you check the lease, @Kano?').addressed, ['kano']);
  assert.deepEqual(post('@KANO the numbers, please').addressed, ['kano']);
});

test('#4642: @Sub-Zero addresses subzero through its display name', () => {
  const r = post('@Sub-Zero please review the lease');
  assert.deepEqual(r.addressed, ['subzero'], 'the display name did not address its agent');
  assert.deepEqual(r.background, ['kano', 'mara']);
});

test('#4642: punctuation in the mention is ignored (@sub_zero, @SUBZERO, a trailing full stop)', () => {
  assert.deepEqual(post('thanks @sub_zero').addressed, ['subzero']);
  assert.deepEqual(post('over to @SUBZERO.').addressed, ['subzero']);
});

test('#4642 control: a plain word never addresses (kano, Sub-Zero with no @)', () => {
  const r = post('kano and Sub-Zero are both on this, no need to reply');
  assert.deepEqual(r.addressed, [], 'a word without @ was promoted to a request');
});

test('#4642 control: a longer token does not address the shorter name (@kanobot, @subzerox)', () => {
  assert.deepEqual(post('@kanobot please').addressed, [], '@kanobot must not name kano');
  assert.deepEqual(post('@subzerox please').addressed, [], '@subzerox must not name subzero');
});

test('#4642 control: an email-shaped string and an unknown @name address nobody', () => {
  assert.deepEqual(post('mail admin@kano.example and ask @Somebody').addressed, []);
});

test('#4642 control: the exact session name still addresses, as before', () => {
  assert.deepEqual(post('@mara have a look').addressed, ['mara']);
});

test('#4642 control: two members sharing a normalised name are addressed by neither (ambiguity demotes)', () => {
  const agents = [
    fleet.agent('leo', { state: 'idle' }),
    fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
    fleet.agent('frost', { state: 'idle', displayName: 'Sub Zero' }),
    fleet.agent('mara', { state: 'idle' }),
  ];
  const room = ['leo', 'subzero', 'frost', 'mara'];
  const r = post('@Sub-Zero please', agents, room);
  assert.deepEqual(r.addressed, [], 'an ambiguous mention was promoted to a request');
  assert.deepEqual(r.background, ['frost', 'mara', 'subzero']);
  assert.deepEqual(r.row.ambiguousMentions, ['Sub-Zero'], 'the dropped request is not findable on the post row');
  assert.equal(r.row.mentioned, undefined);
  // the exact session name still wins over the ambiguity
  const exact = post('@subzero please', agents, room);
  assert.deepEqual(exact.addressed, ['subzero']);
  assert.equal(exact.row.ambiguousMentions, undefined, 'an exact name is not ambiguous');
  assert.deepEqual(exact.row.mentioned, ['subzero']);
});

test('#4642 control: a display name of an agent NOT in the room adds no alias', () => {
  const agents = [...FLEET(), fleet.agent('kitana', { state: 'idle', displayName: 'Mara' })];
  // Mara the display name of kitana, who is not a member, must not make @Mara ambiguous or reach kitana
  assert.deepEqual(post('@Mara look', agents).addressed, ['mara']);
  assert.deepEqual(post('@Kitana look', agents).addressed, []);
});

test('#4642 control: a display name that normalises to under two characters addresses nobody', () => {
  const agents = [
    fleet.agent('leo', { state: 'idle' }),
    fleet.agent('kano', { state: 'idle', displayName: 'K' }),
    fleet.agent('subzero', { state: 'idle' }),
    fleet.agent('mara', { state: 'idle' }),
  ];
  assert.deepEqual(post('@k and @K. please', agents).addressed, []);
});

test('#4642: the sender is never addressed, so its own display name can only reach another member who holds it', () => {
  const agents = [
    fleet.agent('leo', { state: 'idle', displayName: 'Leo' }),
    fleet.agent('kano', { state: 'idle' }),
    fleet.agent('subzero', { state: 'idle' }),
    fleet.agent('mara', { state: 'idle' }),
  ];
  // leo is the sender: @Leo names nobody else, so it addresses nobody (and never leo itself)
  assert.deepEqual(post('note to self, @Leo', agents).addressed, []);
});

/* #4653: the sender is told when an @-word named two members and so reached neither. */
const CLASH = () => [
  fleet.agent('leo', { state: 'idle' }),
  fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
  fleet.agent('frost', { state: 'idle', displayName: 'Sub Zero' }),
  fleet.agent('mara', { state: 'idle' }),
];
const CLASH_ROOM = ['leo', 'subzero', 'frost', 'mara'];

test('#4653: the post answer tells the sender who an ambiguous @-word could mean, by the names the page shows', () => {
  const dotted = post('@Sub-Zero. please', CLASH(), CLASH_ROOM);
  assert.deepEqual(dotted.row.ambiguousMentions, ['Sub-Zero'], 'the log row keeps the word without its full stop');
  assert.equal(dotted.note,
    '@Sub-Zero could mean Sub Zero (@frost) or Sub-Zero (@subzero), so it reached neither as a request. To ask one of them, use the exact name, like @frost.');
  assert.equal(post('@subzero please', CLASH(), CLASH_ROOM).note, undefined, 'a unique mention carried a note');
  // kosmos post reads the note anchored on the end of the answer, so it must stay the last key
  const r = post('@Sub-Zero please', CLASH(), CLASH_ROOM);
  assert.equal(Object.keys(r.sent).pop(), 'ambiguousNote', 'the note is no longer the last key of the delivery answer');
  assert.equal(post('no mention at all', CLASH(), CLASH_ROOM).note, undefined);
});

// kosmos#8270: homer and Ice Cream are agents on this board, not on the project.
const WITH_OUTSIDER = () => [...FLEET(), fleet.agent('homer', { state: 'idle' }), fleet.agent('icecream', { state: 'idle', displayName: 'Ice Cream' })];
const HOMER = 'The agent named homer is not on this project, so this post did not reach that agent. To reach it: kosmos msg homer. The person can read every post here.';
test('#8270: a header or @-word for an agent off the project says so and how to reach them; nobody is typed to', () => {
  const head = post('Leo -> Homer: please check the Windows job', WITH_OUTSIDER());
  assert.deepEqual(head.addressed, [], 'CONTROL: an outsider was typed to');
  assert.equal(head.note, HOMER);
  assert.equal(Object.keys(head.sent).pop(), 'ambiguousNote', 'the note is no longer the last key, which kosmos post reads anchored');
  assert.equal(post('@homer can you look', WITH_OUTSIDER()).note, HOMER);
  assert.equal(post('Leo to Homer: the numbers', WITH_OUTSIDER()).note, HOMER);
  assert.equal(post('Leo -> Ice Cream: hello', WITH_OUTSIDER()).note, 'The agent named Ice Cream is not on this project, so this post did not reach that agent. To reach it: kosmos msg icecream. The person can read every post here.');
  const beside = post('Leo -> Homer, Kano: the numbers', WITH_OUTSIDER());
  assert.deepEqual(beside.addressed, ['kano'], 'the member beside the outsider was not reached');
  assert.equal(beside.note, HOMER);
});
test('#8270: nothing is said about anyone it cannot identify (review 1: a false statement is worse than none)', () => {
  for (const text of ['Leo -> Kano: the numbers', 'Leo -> all: the numbers', 'Before -> After: values flow', 'Mara -> Homer: quoted from elsewhere',
    '-> Homer: no sender', 'Leo -> Kano, Leo: both', 'a note for later: nothing here', 'Leo -> Everyone on the project: hi',

    'no address at all', '@notanagent please', 'see `@homer` in the log', '@kano please']) {
    assert.equal(post(text, WITH_OUTSIDER()).note, undefined, text);
  }
  /* kosmos#8566: a header name of the poster's own that names no member gets that sentence, which is true whoever it
     meant; never the outsider sentence, which would not be. */
  // kosmos#9871: a capitalised @-name of no member gets the same sentence, as the header name does (lower case stays silent above).
  for (const text of ['Leo -> Josh: done', 'Leo -> Dana: over on the other computer', 'Leo -> the team: the numbers', 'Leo -> The team: the numbers', '@Notanagent, please']) {
    const note = post(text, WITH_OUTSIDER()).note;
    assert.match(note, /is not the name of any member of this project/, text);
    assert.doesNotMatch(note, /is not on this project/, text);
  }
});
test('#8270 review 1: a terminal session that is not one of our agents, a word of a display name after @, and a name members share say nothing', () => {
  const stray = [...FLEET(), { ...fleet.agent('build', { state: 'idle' }) }];
  const board = fleet.install(stray);
  const cards = board.agents.map((c) => (c.sessionName === 'build' ? { ...c, isNamedOurs: false } : c));
  board.restore();
  assert.equal(messages.outsidersNote('@build please', MEMBERS.filter((m) => m !== 'leo'), cards, 'leo', '@build please'), '', 'a stray session was offered to kosmos msg');
  assert.equal(post('@cream please', WITH_OUTSIDER()).note, undefined, 'one word of a display name after @ named an agent');
  assert.equal(post('@all please', [...FLEET(), fleet.agent('all', { state: 'idle' })]).note, undefined, 'a broadcast was reported as an agent named all');
  // kosmos#8566: whatever else they get, never the outsider sentence.
  assert.doesNotMatch(post('Leo -> Cream: please', WITH_OUTSIDER()).note || '', /is not on this project/, 'one word of a display name in a header named an agent');
  assert.equal(post('Leo -> Homer on m702: please', WITH_OUTSIDER()).note, undefined, 'a run of leading words named an agent (review 5)');
  assert.doesNotMatch(post('Leo -> Homer team: please', WITH_OUTSIDER()).note || '', /is not on this project/, 'a phrase starting with an agent name named it');
  // The guard's real case: two members share the name and an agent off the project has it too.
  const twins = [fleet.agent('leo', { state: 'idle' }), fleet.agent('a1', { state: 'idle', displayName: 'Twin' }), fleet.agent('a2', { state: 'idle', displayName: 'Twin' }),
    fleet.agent('a3', { state: 'idle', displayName: 'Twin' }), fleet.agent('homer', { state: 'idle' })];
  const room = ['leo', 'a1', 'a2'];
  assert.equal(post('Leo -> Twin: hello', twins, room).note, undefined, 'a name members answer to was reported as the outsider\'s');
  assert.equal(post('Leo -> Twin on m702: hello', twins, room).note, undefined, 'the words after a name got past the guard');
  assert.doesNotMatch(post('@twin hello', twins, room).note, /is not on this project/, 'an @-word members answer to was reported as the outsider\'s');
  assert.equal(post('Leo -> Homer: hello', twins, room).note, HOMER, 'CONTROL: an outsider with no shared name went unsaid');
});
test('#8270: an outsider beside an ambiguous word gets both sentences, in one note', () => {
  const r = post('@Sub-Zero and @homer please', [...CLASH(), fleet.agent('homer', { state: 'idle' })], CLASH_ROOM);
  assert.match(r.note, /^@Sub-Zero could mean .* The agent named homer is not on this project, so this post did not reach that agent\. To reach it: kosmos msg homer\. The person can read every post here\.$/, r.note);
});
test('#8270: a person\'s own post gets no such note (their page shows who is on the project)', () => {
  const board = fleet.install(WITH_OUTSIDER());
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    assert.equal(messages.sendPost({ operator: true, project: PROJECT, text: '@homer please' }, board.agents, MEMBERS).ambiguousNote, undefined);
  } finally { board.restore(); }
});

test('#4653: when the post also names one of them exactly, the note says only who was not asked', () => {
  const r = post('@Sub-Zero and @frost please', CLASH(), CLASH_ROOM);
  assert.deepEqual(r.addressed, ['frost']);
  assert.equal(r.note, '@Sub-Zero could mean Sub Zero (@frost) or Sub-Zero (@subzero), so it did not ask Sub-Zero (@subzero). To ask that one, use the exact name, like @subzero.');
  assert.equal(post('@Sub-Zero, @frost and @subzero', CLASH(), CLASH_ROOM).note, undefined, 'everyone was named exactly, yet a note said someone was not asked');
});

test('#4653: one sentence per name, however it is spelled in the post', () => {
  const r = post('@Sub-Zero and @sub_zero and @SUBZERO.', CLASH(), CLASH_ROOM);
  assert.equal((r.note.match(/could mean/g) || []).length, 1, r.note);
  assert.deepEqual(r.row.ambiguousMentions, ['Sub-Zero', 'sub_zero', 'SUBZERO'], 'the log row lost a spelling; each must stay findable');
});

test('#4653: ambiguousNote words three candidates, strips quotes and backslashes, and says nothing when nothing was lost', () => {
  const amb = new Map([['x1', { word: 'X-1', members: ['a1', 'b1', 'c1'] }]]);
  assert.equal(messages.ambiguousNote(amb, new Set(), new Map()),
    '@X-1 could mean @a1, @b1 or @c1, so it reached none of them as a request. To ask one of them, use the exact name, like @a1.');
  const shown = new Map([['a1', 'Al "the" \\Bot\u0007']]);
  const note = messages.ambiguousNote(amb, new Set(['b1']), shown);
  assert.equal(note, '@X-1 could mean Al the Bot (@a1), @b1 or @c1, so it did not ask Al the Bot (@a1) or @c1. To ask one of them, use the exact name, like @a1.');
  assert.doesNotMatch(note, /["\\\u0000-\u001f]/, 'the note carries a character the CLI would cut on');
  assert.equal(messages.ambiguousNote(amb, new Set(['a1', 'b1', 'c1']), shown), '');
  // a handle that is not typeable as it stands is never offered as the name to type
  const spaced = messages.ambiguousNote(new Map([['q', { word: 'Q', members: ['q 1', 'q2'] }]]), new Set(), new Map([['q 1', 'Quinn']]));
  assert.equal(spaced, '@Q could mean Quinn or @q2, so it reached neither as a request. To ask one of them, use the exact name, like @q2.');
  const blank = messages.ambiguousNote(new Map([['q', { word: 'Q', members: ['\u200b\u200b', 'q2'] }]]), new Set(), new Map([['\u200b\u200b', 'Quinn']]));
  assert.equal(blank, '@Q could mean Quinn or @q2, so it reached neither as a request. To ask one of them, use the exact name, like @q2.');
  assert.doesNotMatch(blank, /@[.)\s]|\(@\)/);
  const none = messages.ambiguousNote(new Map([['q', { word: 'Q', members: ['\u200b', '\u200c'] }]]), new Set(), new Map());
  assert.match(none, /use the exact name\.$/, none);
  // printed to a terminal: C1 controls (U+009B is a CSI), bidi overrides, zero-widths and lone surrogates go too
  const hostile = messages.ambiguousNote(amb, new Set(), new Map([['a1', 'Al\u009b31m\u202eX\u200bY\ud800Z\u2028W\u2060V\ufeffU\u061cT\u00adS']]));
  assert.ok(hostile.startsWith('@X-1 could mean Al31mXYZWVUTS (@a1), '), hostile);
  assert.doesNotMatch(hostile, /[\u0080-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ud800-\udfff]/);
});
