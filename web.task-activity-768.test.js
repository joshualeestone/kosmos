'use strict';

/**
 * The task activity list (#768/#992): paintTaskActivity + tkActPhrase, run for
 * real against a stub DOM + stubbed fetch. These prove the RENDER logic --
 * oldest-first order, the per-kind phrasing, the empty state, the unknown-kind
 * fallback, the stale-fetch guard, and the escaping the module header demands
 * (stored transcript text is RAW). They cannot see pixels; the headed pass is
 * the browser check docs/browser-checks/render-tasks.js.
 *
 *   node --test web.task-activity-768.test.js
 */
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

/* 🛑 SANDBOX EVERY ROOT BEFORE REQUIRING fleet/projects -- they resolve their
   roots at require time, and an unsandboxed run reads/writes the operator's real
   app data and instruction files (the same hazard web.task-page.test.js records).
   The roster row this test resolves names through comes from the REAL producer
   (fleet + projects.describe), not a hand-built literal -- fixture-discipline.test.js
   forbids the literal, because a hand-built row is free to carry or miss fields the
   producer never would. */
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tkact-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tkact-data-'));
process.env.AGENT_WORKFORCE_HOME = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tkact-home-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-tkact-wk-'));
const fleet = require('./test-support/fleet');
const projects = require('./engine/projects');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];

/* Brace-anchored extractor, the sibling suites' shared shape: a function whose
   name PREFIXES the wanted one must not be captured, so match `function name(`. */
function fnSource(name) {
  let start = SCRIPT.indexOf('function ' + name + '(');
  assert.ok(start > -1, name + ' vanished from the page');
  // Keep a leading `async ` so an async function does not lose its keyword when
  // lifted -- without this the extracted body has a bare `await` and cannot run.
  if (SCRIPT.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0; let end = -1;
  for (let k = SCRIPT.indexOf('{', start); k < SCRIPT.length; k += 1) {
    if (SCRIPT[k] === '{') depth += 1;
    else if (SCRIPT[k] === '}') { depth -= 1; if (depth === 0) { end = k + 1; break; } }
  }
  assert.ok(end > -1, 'could not find the end of ' + name);
  return SCRIPT.slice(start, end);
}

const FIXED_NOW = Date.parse('2026-09-07T12:00:00Z');
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
  static now() { return FIXED_NOW; }
}
// A stored `at` this many ms before FIXED_NOW; agoWords turns 5min -> "5 minutes ago".
const minsAgo = (m) => new Date(FIXED_NOW - m * 60000).toISOString();

/* Built from the real producer in test.before -- a project with one real roster
   row (session 'mona', display name 'Mona'), so tkMemberName resolves a real
   member the way the page does. */
let PROJECT = null;
test.before(() => {
  const board = fleet.install([fleet.agent('mona', { state: 'idle', displayName: 'Mona' })]);
  try {
    const made = projects.create({ name: 'Alpha' });
    projects.addAgent(made.id, 'mona');
    PROJECT = projects.describe(projects.readAll().find((x) => x.id === made.id), board.agents);
    assert.ok(PROJECT.agents.length === 1 && PROJECT.agents[0].sessionName === 'mona'
      && PROJECT.agents[0].name === 'Mona', 'the premise: a real roster row for mona/Mona');
  } finally { board.restore(); }
});

/* Build the real render fns (esc, agoWords, tkMemberName, tkActPhrase,
   paintTaskActivity) against a stub document + a stubbed fetch that yields
   `events`. Returns the #tk-activity element so a test can read its innerHTML. */
async function render(events, { openNum, fetchOk = true, files = false } = {}) {
  // kosmos#11297: with `files`, the room's file-card renderers too (a task message's files are drawn with them).
  const src = [fnSource('esc'), fnSource('agoWords'), fnSource('tkMemberName'),
    fnSource('tkActPhrase'), fnSource('tkActRowsHtml'), fnSource('paintTaskActivity'),
    ...(files ? ['const PV_ATTS = new Map();', fnSource('pjFiles'), fnSource('pjWords'), fnSource('pjAttachmentCards'),
      fnSource('pjAttachmentCard'), fnSource('pjFileWord'), fnSource('pjSize')] : [])].join('\n');
  const acts = { innerHTML: '' };
  const doc = { getElementById: (id) => (id === 'tk-activity' ? acts : null) };
  const fetchStub = async () => ({
    ok: fetchOk,
    json: async () => ({ events, count: events.length }),
  });
  const TK_OPEN = openNum === undefined ? 7 : openNum;
  const paint = new Function('document', 'pjById', 'PJ_CURRENT', 'TK_OPEN', 'fetch', 'Date', 'tkMarkSeen',
    src + '\n; return paintTaskActivity;')(
    doc, () => PROJECT, PROJECT.id, TK_OPEN, fetchStub, FixedDate, () => {});   // #6947: seen is tested in web.task-seen-6947
  await paint(7);   // the task being viewed is #7
  return acts;
}

test('renders each recorded event, oldest first, with its phrase and a time', async () => {
  const acts = await render([
    { at: minsAgo(20), kind: 'created', who: 'mona' },
    { at: minsAgo(5), kind: 'closed' },
  ]);
  const html = acts.innerHTML;
  assert.match(html, /Created and given to Mona/, 'the created phrase (with the resolved name) is missing');
  assert.match(html, /Marked done/, 'the closed phrase is missing');
  assert.match(html, /minutes ago/, 'no relative time rendered');
  assert.ok(html.indexOf('Created and given to Mona') < html.indexOf('Marked done'),
    'events are not oldest-first: created must render before closed');
});

test('an assignee that does not resolve falls back to nothing, never a broken name', async () => {
  // 'created' with no who -> "Created" (not "Created and given to null").
  const acts = await render([{ at: minsAgo(1), kind: 'created', who: null }]);
  assert.match(acts.innerHTML, /Created</, 'the bare "Created" phrase is missing');
  assert.doesNotMatch(acts.innerHTML, /given to/, 'an unassigned created event should not say "given to"');
});

test('#3861: put under a task, taken out from under it, and created as a subtask read as words', async () => {
  const acts = await render([
    { at: minsAgo(9), kind: 'created', who: null, parent: 4 },
    { at: minsAgo(6), kind: 'parent-set', parent: 12 },
    { at: minsAgo(3), kind: 'parent-cleared' },
  ]);
  const html = acts.innerHTML;
  assert.match(html, /Created, under task 4/);
  assert.match(html, /Put under task 12/);
  assert.match(html, /Taken out from under its task/);
  assert.doesNotMatch(html, /parent-set|parent-cleared/, 'a bare event kind reached the screen');
});

test('empty transcript renders the "Nothing yet" state, not a blank box', async () => {
  const acts = await render([]);
  assert.match(acts.innerHTML, /Nothing yet/, 'an empty activity must say so');
});

test('an unknown event kind renders its bare name rather than vanishing', async () => {
  // A kind the engine adds later must SHOW (as itself), so a new event is never
  // silently dropped from the history.
  const acts = await render([{ at: minsAgo(2), kind: 'future-thing' }]);
  assert.match(acts.innerHTML, /future-thing/, 'an unknown kind was dropped instead of shown');
});

test('stored text is escaped -- an injection payload in a part sentence stays inert', async () => {
  // The DANGEROUS-ANSWER control. engine/taskchat.js stores raw text; the render
  // site owns escaping. A part sentence carrying markup must render as text.
  const acts = await render([
    { at: minsAgo(3), kind: 'part-added', sentence: '<img src=x onerror=alert(1)>' },
  ]);
  assert.doesNotMatch(acts.innerHTML, /<img/, 'a raw <img survived: the stored text was not escaped');
  assert.match(acts.innerHTML, /&lt;img/, 'the payload should render as escaped, visible text');
});

test('#768: a composer message (said) renders its text in the activity', async () => {
  const acts = await render([
    { at: minsAgo(2), kind: 'said', text: 'checked the draft with the client' },
  ]);
  assert.match(acts.innerHTML, /checked the draft with the client/, 'the said message text is missing');
});

test('#768: a said message with an author renders "Name: text"; without one, bare text', async () => {
  const withWho = await render([{ at: minsAgo(2), kind: 'said', who: 'mona', text: 'on it' }]);
  assert.match(withWho.innerHTML, /Mona: on it/, 'an authored said message should read "Name: text"');
  const authorless = await render([{ at: minsAgo(2), kind: 'said', text: 'a note' }]);
  assert.match(authorless.innerHTML, />\s*a note\s*</, 'an authorless said message should render bare text');
  assert.doesNotMatch(authorless.innerHTML, /: a note/, 'an authorless message must not render a stray colon prefix');
});

test('#768: said text is escaped -- it is user input stored raw, escaped once at render', async () => {
  const acts = await render([
    { at: minsAgo(1), kind: 'said', text: '<img src=x onerror=alert(1)>' },
  ]);
  assert.doesNotMatch(acts.innerHTML, /<img/, 'a raw <img survived: the said text was not escaped');
  assert.match(acts.innerHTML, /&lt;img/, 'the payload should render as escaped, visible text');
});

/* kosmos#11297: a task message's files, drawn as a room post's (pjAttachmentCards): a picture as a card with its
   thumbnail that opens it full page, under the message's words. */
const PIC_ID = '0123456789abcdef01234567';
const PIC = { id: PIC_ID, name: 'shot.png', type: 'image/png', size: 2048, kind: 'image',
  url: '/api/attachment/' + PIC_ID, preview: '/api/attachment/' + PIC_ID + '/preview' };
test('#11297: a task message with a picture draws the picture as a card, with its thumbnail, under its words', async () => {
  const acts = await render([{ at: minsAgo(1), kind: 'said', who: 'mona', text: 'the cracked hinge', attachments: [PIC], attachment: PIC }], { files: true });
  assert.match(acts.innerHTML, /Mona: the cracked hinge/, 'the words are said as before');
  assert.match(acts.innerHTML, /class="tkact-files"><a class="att att-image haspic" href="\/api\/attachment\/0123456789abcdef01234567"/, 'the picture is a card linking to its file');
  assert.match(acts.innerHTML, /<img src="\/api\/attachment\/0123456789abcdef01234567\/preview"/, 'with its thumbnail');
  assert.match(acts.innerHTML, /data-att="0123456789abcdef01234567"/, 'a click opens it full page (the room\'s preview)');
});
test('#11297: a message of only files leaves out the names it carries as words, and the colon', async () => {
  const acts = await render([{ at: minsAgo(1), kind: 'said', who: 'mona', text: 'shot.png', attachments: [PIC] }], { files: true });
  assert.match(acts.innerHTML, /<span class="tkact-what">Mona<\/span>/, 'the writer alone, no "Mona: shot.png" over a card that says it');
  assert.match(acts.innerHTML, /att-name">shot\.png</, 'the card names the file');
});
test('#11297: a file whose link is not the board\'s own is not drawn, and a row without files is as before', async () => {
  const forged = { ...PIC, url: 'https://elsewhere.example/x.png', preview: 'https://elsewhere.example/x.png' };
  const acts = await render([{ at: minsAgo(2), kind: 'said', who: 'mona', text: 'look', attachments: [forged] },
    { at: minsAgo(1), kind: 'said', who: 'mona', text: 'plain' }], { files: true });
  assert.doesNotMatch(acts.innerHTML, /elsewhere\.example/, 'a link off the board was drawn');
  assert.match(acts.innerHTML, /Mona: plain<\/span><\/div>/, 'a message with no files draws no files line');
});

test('a fetch that lands after the person left the task does not paint the wrong page', async () => {
  // paintTaskActivity(7) resolves, but TK_OPEN has moved to 9 -> it must return
  // without writing, so a slow read cannot stamp task 7 onto task 9. This
  // exercises the guard at the FIRST await (fetch).
  const acts = await render([{ at: minsAgo(1), kind: 'created' }], { openNum: 9 });
  assert.equal(acts.innerHTML, '', 'a stale fetch painted over a page the person had left');
});

test('the guard also fires at the SECOND await (res.json), not only after fetch', async () => {
  // The person leaves DURING the body parse: n === TK_OPEN at the fetch check,
  // then TK_OPEN moves before json() resolves. Only the post-json guard catches
  // this. TK_OPEN is read as a free global here so the stub can flip it mid-call
  // (the real page reads the `let TK_OPEN` global the same way).
  const src = [fnSource('esc'), fnSource('agoWords'), fnSource('tkMemberName'),
    fnSource('tkActPhrase'), fnSource('tkActRowsHtml'), fnSource('paintTaskActivity')].join('\n');
  const acts = { innerHTML: '' };
  const doc = { getElementById: (id) => (id === 'tk-activity' ? acts : null) };
  const prev = globalThis.TK_OPEN;
  globalThis.TK_OPEN = 7;   // on task 7 when the fetch resolves...
  const fetchStub = async () => ({
    ok: true,
    // ...but the person opens task 9 before the body finishes parsing.
    json: async () => { globalThis.TK_OPEN = 9; return { events: [{ at: minsAgo(1), kind: 'created' }], count: 1 }; },
  });
  try {
    const paint = new Function('document', 'pjById', 'PJ_CURRENT', 'fetch', 'Date', 'tkMarkSeen',
      src + '\n; return paintTaskActivity;')(doc, () => PROJECT, PROJECT.id, fetchStub, FixedDate, () => {});   // #6947
    await paint(7);
    assert.equal(acts.innerHTML, '', 'the post-json guard did not fire: task 7 events painted after the page moved to 9');
  } finally {
    if (prev === undefined) delete globalThis.TK_OPEN; else globalThis.TK_OPEN = prev;
  }
});

test('a failed read leaves a quiet could-not-read line, never a false empty state', async () => {
  const acts = await render([], { fetchOk: false });
  assert.match(acts.innerHTML, /could not read/i, 'a failed read must not read as "nothing happened"');
  assert.doesNotMatch(acts.innerHTML, /Nothing yet/, 'a read failure must not show the empty state');
});

test('#3951: marked built (by an agent, with its note; by the person) and the mark going read as words', async () => {
  const acts = await render([
    { at: minsAgo(9), kind: 'built', by: 'mona', note: 'waiting on the release' },
    { at: minsAgo(7), kind: 'built', person: true },
    { at: minsAgo(5), kind: 'unbuilt', reason: 'new work' },
    { at: minsAgo(3), kind: 'unbuilt', person: true },
  ]);
  const html = acts.innerHTML;
  assert.match(html, /Mona marked it built: waiting on the release/);
  assert.match(html, /You marked it built</);
  assert.match(html, /No longer built: there is new work on it/);
  assert.match(html, /You took the built mark off/);
  assert.doesNotMatch(html, />built<|>unbuilt</, 'a bare kind word leaked through');
});

/* #5842 slice 2: a message kept for an agent out of usage, then sent after the reset or dropped a day later, reads as
   such in the task's activity: "Your" only for the person's (`person`), an agent by name, and an unnamed agent as "A
   message", never as the person's. */
test('#5842: a kept message sent once the agent was back, or dropped, reads plainly with names resolved', async () => {
  const html = (await render([
    { at: minsAgo(30), kind: 'kept-sent', to: 'mona', from: '', person: true, state: 'placed' },
    { at: minsAgo(20), kind: 'kept-sent', to: 'mona', from: '', person: true, state: 'unconfirmed' },
    { at: minsAgo(10), kind: 'kept-dropped', to: 'mona', from: '', person: true },
    { at: minsAgo(5), kind: 'kept-dropped', to: 'mona', from: 'leo' },
  ])).innerHTML;
  assert.match(html, /Your message to Mona, kept while Mona was out of usage, was sent once Mona was back</);
  assert.match(html, /Kosmos tried to send your message to Mona once Mona was back, but could not confirm Mona got it/);
  assert.match(html, /Your message to Mona was never sent: Kosmos kept it while Mona was out of usage and could not send it within a day/);
  assert.match(html, /A message from leo to Mona was never sent/, 'from and to mixed up, or the sender lost');
  assert.doesNotMatch(html, /was sent[^<]*could not confirm/, 'an unconfirmed message read as sent');
  assert.doesNotMatch(html, /reset/, 'a reset nobody saw was named');
});

test('#5842: a kept message from an agent the route could not name is never called the person\'s', async () => {
  const html = (await render([
    { at: minsAgo(20), kind: 'kept-sent', to: 'mona', from: '', state: 'placed' },
    { at: minsAgo(10), kind: 'kept-dropped', to: 'mona', from: '' },
  ])).innerHTML;
  assert.match(html, /A message to Mona, kept while Mona was out of usage, was sent once Mona was back</);
  assert.match(html, /A message to Mona was never sent/);
  assert.doesNotMatch(html, /[Yy]our message/, 'an unnamed agent\'s message was called the person\'s');
});

test('#5842: an agent\'s unconfirmed message, and one kept behind earlier messages, read without a limit or reset that did not apply', async () => {
  const agent = (await render([{ at: minsAgo(30), kind: 'kept-sent', to: 'mona', from: 'leo', state: 'unconfirmed' }])).innerHTML;
  assert.match(agent, /Kosmos tried to send the message from leo to Mona once Mona was back, but could not confirm Mona got it/);
  const behind = (await render([
    { at: minsAgo(20), kind: 'kept-sent', to: 'mona', from: '', person: true, state: 'placed', behind: true },
    { at: minsAgo(10), kind: 'kept-dropped', to: 'mona', from: '', person: true, behind: true },
  ])).innerHTML;
  assert.match(behind, /Your message to Mona, kept behind earlier messages, was sent once the messages ahead of it had gone</);
  assert.match(behind, /Your message to Mona was never sent: Kosmos kept it behind earlier messages and could not send it within a day/);
  assert.doesNotMatch(behind, /out of usage|reset/, 'a message kept behind others spoke of a usage limit');
  assert.doesNotMatch(agent + behind, /kept-sent|kept-dropped/, 'a raw event kind reached the screen');
});

test('#6923: a close or a later mark as replaced reads as words, with the replacing task as a link', async () => {
  const acts = await render([
    { at: minsAgo(9), kind: 'closed', replacedBy: 12 },
    { at: minsAgo(4), kind: 'replaced', replacedBy: 13 },
    { at: minsAgo(2), kind: 'closed' },
  ]);
  const html = acts.innerHTML;
  assert.match(html, /Closed as replaced by <button type="button" class="linkish" data-sub="12">task 12<\/button>/);
  assert.match(html, /Marked as replaced by <button type="button" class="linkish" data-sub="13">task 13<\/button>/);
  assert.match(html, /Marked done/, 'CONTROL: a plain close is still Marked done, with no link');
  assert.equal((html.match(/data-sub=/g) || []).length, 2, 'only the two replaced rows carry a link');
});
