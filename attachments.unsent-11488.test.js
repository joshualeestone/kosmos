'use strict';
/*
 * kosmos#11488: a finished file that no message ever named (taken out of the box before Send, a /giphy GIF Shuffle
 * replaced, a send refused after its upload) is moved out of the store a week on, and deleted a month after that.
 * A file any place that keeps a message's files names stays, and so does every file when one of them cannot be read.
 *
 *   node --test attachments.unsent-11488.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unsent-11488-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const attachments = require('./engine/attachments');
const store = require('./engine/store');

const DAY = 24 * 60 * 60 * 1000;
const WEEK = attachments.UNNAMED_AGE_MS;
let n = 0;
/** A finished attachment folder (file + record), `ageMs` old by its record and its files. */
function stored(scope, owner, { ageMs = WEEK + DAY, fileAgeMs = ageMs, marks } = {}) {
  n += 1;
  const id = (n.toString(16)).padStart(24, 'e');
  const dir = path.join(attachments.ROOT, scope, store.safeKey(owner), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'photo.png'), 'png bytes ' + id);
  const rec = { id, name: 'photo.png', type: 'image/png', size: 10, kind: 'image', at: new Date(Date.now() - ageMs).toISOString(), scope, owner, ...(marks ? { marks } : {}) };
  fs.writeFileSync(path.join(dir, 'record.json'), JSON.stringify(rec));
  const t = (Date.now() - fileAgeMs) / 1000;
  for (const f of ['photo.png', 'record.json']) fs.utimesSync(path.join(dir, f), t, t);
  fs.utimesSync(dir, t, t);
  return { id, dir, scope, owner: store.safeKey(owner) };
}
// Review 1: one clock for the sweep and the path it is checked against, so a run across midnight UTC cannot fail.
const NOW = Date.now();
const movedTo = (f) => path.join(attachments.UNSENT_ROOT, new Date(NOW).toISOString().slice(0, 10), f.scope, f.owner, f.id);
function clean() {
  for (const p of [attachments.ROOT, attachments.UNSENT_ROOT, ...attachments.NAME_HOLDERS.map((h) => path.join(store.ROOT, h))]) fs.rmSync(p, { recursive: true, force: true });
}
const put = (rel, text) => { const p = path.join(store.ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

test('kosmos#11488 sandbox: the sweep runs on this test\'s data root', () => {
  assert.ok(attachments.ROOT.startsWith(SANDBOX) && attachments.UNSENT_ROOT.startsWith(SANDBOX));
});

test('kosmos#11488: a week-old file no message names is moved out whole, and read() no longer finds it', () => {
  clean();
  const f = stored('agent', 'Ada');
  assert.ok(attachments.read(f.id), 'control: it is an attachment before the sweep');
  assert.equal(attachments.sweepUnnamed(NOW), 1);
  assert.equal(fs.existsSync(f.dir), false);
  assert.equal(fs.readFileSync(path.join(movedTo(f), 'photo.png'), 'utf8'), 'png bytes ' + f.id, 'moved, not deleted');
  assert.equal(attachments.read(f.id), null);
});

test('kosmos#11488: a file named in any place that keeps a message\'s files stays', () => {
  const places = {
    'a direct chat': (id) => put('chats/direct..ada.json', JSON.stringify({ messages: [{ text: 'hi', attachment: { id, name: 'photo.png' } }] })),
    'a rolled-over chat': (id) => put('chats/direct..ada.2.json', JSON.stringify({ messages: [{ attachments: [{ id }] }] })),
    'a room member thread': (id) => put('chats/p1.ada.json', JSON.stringify({ messages: [{ attachments: [{ id }] }] })),
    'the room log': (id) => put('messages.jsonl', JSON.stringify({ text: 'post', attachments: [{ id }] }) + '\n'),
    'the old spill folder': (id) => put('messages/m10.txt', 'x ' + id),
    'a task conversation': (id) => put('task-chats/p1.task-3.jsonl', JSON.stringify({ kind: 'said', attachment: { id } }) + '\n'),
    'a done-when proof': (id) => put('projects.json', JSON.stringify([{ tasks: [{ doneWhenResults: [{ file: { id } }] }] }])),
    'a message held at a limit (by path)': (id) => put('limitqueue/ada-0123456789ab.json', JSON.stringify({ trailer: '[attached file: /x/attachments/agent/ada/' + id + '/photo.png]' })),
    'beside other hex': (id) => put('messages.jsonl', 'abc' + id + 'def\n'),
  };
  for (const [where, write] of Object.entries(places)) {
    clean();
    const f = stored('project', 'p1');
    const control = stored('project', 'p1');   // CONTROL: unnamed, so the sweep is shown to run
    write(f.id);
    assert.equal(attachments.sweepUnnamed(), 1, where + ': only the control moves');
    assert.ok(fs.existsSync(f.dir), where + ': the named file stays');
    assert.equal(fs.existsSync(control.dir), false, where + ': the control moved');
  }
  assert.deepEqual(attachments.NAME_HOLDERS, ['chats', 'messages.jsonl', 'messages', 'task-chats', 'projects.json', 'limitqueue'], 'each holder above is tested');
});

test('kosmos#11488: the original of a marked copy stays while the copy does', () => {
  clean();
  const orig = stored('agent', 'Ada');
  const copy = stored('agent', 'Ada', { marks: orig.id });
  const control = stored('agent', 'Ada');   // review 1: unnamed, so a sweep that moves nothing cannot pass
  put('chats/direct..ada.json', JSON.stringify({ messages: [{ attachment: { id: copy.id } }] }));
  assert.equal(attachments.sweepUnnamed(), 1);
  assert.ok(fs.existsSync(orig.dir) && fs.existsSync(copy.dir));
  assert.equal(fs.existsSync(control.dir), false);
});

test('kosmos#11488: a file younger than a week by its record or by its files stays; a folder with no record is not this sweep\'s', () => {
  clean();
  const young = stored('agent', 'Ada', { ageMs: WEEK - DAY });
  const touched = stored('agent', 'Ada', { ageMs: WEEK * 3, fileAgeMs: DAY });
  const noRecord = stored('agent', 'Ada');
  fs.rmSync(path.join(noRecord.dir, 'record.json'));
  const badDate = stored('agent', 'Ada');
  fs.writeFileSync(path.join(badDate.dir, 'record.json'), JSON.stringify({ id: badDate.id, name: 'photo.png', at: 'soon' }));
  fs.utimesSync(path.join(badDate.dir, 'record.json'), (Date.now() - WEEK * 2) / 1000, (Date.now() - WEEK * 2) / 1000);
  const old = stored('agent', 'Ada');   // CONTROL
  assert.equal(attachments.sweepUnnamed(), 1);
  assert.deepEqual([young, touched, noRecord, badDate, old].map((f) => fs.existsSync(f.dir)), [true, true, true, true, false]);
});

test('kosmos#11488: when a holder cannot be read, nothing moves', { skip: process.platform === 'win32' || (process.getuid && process.getuid() === 0) }, () => {
  clean();
  const f = stored('agent', 'Ada');
  put('chats/direct..ada.json', '{}');
  fs.chmodSync(path.join(store.ROOT, 'chats', 'direct..ada.json'), 0o000);
  try {
    assert.equal(attachments.sweepUnnamed(), 0);
    assert.ok(fs.existsSync(f.dir));
  } finally { fs.chmodSync(path.join(store.ROOT, 'chats', 'direct..ada.json'), 0o600); }
  assert.equal(attachments.sweepUnnamed(), 1, 'control: readable again, it moves');
});

test('kosmos#11488: moved files are deleted a month on; a younger day and any other name stay', () => {
  clean();
  const day = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 10);
  const mk = (name) => { const p = path.join(attachments.UNSENT_ROOT, name, 'agent', 'ada', 'f'.repeat(24)); fs.mkdirSync(p, { recursive: true }); return path.join(attachments.UNSENT_ROOT, name); };
  const gone = mk(day(attachments.UNSENT_KEEP_MS + 2 * DAY));
  const kept = mk(day(attachments.UNSENT_KEEP_MS - 2 * DAY));
  const other = mk('not-a-day');
  attachments.purgeUnsent();
  assert.deepEqual([gone, kept, other].map((p) => fs.existsSync(p)), [false, true, true]);
});

test('kosmos#11488: NAME_HOLDERS are the places those modules write', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, 'engine', f), 'utf8');
  assert.match(src('chat.js'), /const DIR = \(\) => path\.join\(store\.ROOT, 'chats'\)/);
  assert.match(src('messages.js'), /const LOG = path\.join\(store\.ROOT, 'messages\.jsonl'\)/);
  assert.match(src('taskchat.js'), /const DIRNAME = 'task-chats'/);
  assert.match(src('projects.js'), /const FILE = 'projects\.json'/);
  assert.match(src('limitqueue.js'), /function dir\(\) \{ return path\.join\(store\.ROOT, 'limitqueue'\); \}/);
});

test('kosmos#11488: the board runs the sweep after start and daily', () => {
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(server, /setTimeout\(\(\) => \{\s*try \{ attachments\.sweepUnnamed\(\); \}[\s\S]{0,200}24 \* 60 \* 60 \* 1000\)\.unref\(\);\s*\}, 10 \* 60 \* 1000\)\.unref\(\);/);
});

test('kosmos#11488 review 1: a file looked up for a send is kept by a sweep that runs before its row is written', () => {
  clean();
  const f = stored('agent', 'Ada');
  const got = attachments.resolveForMessage({ attachment: f.id }, 'agent', 'Ada', 'not this conversation');
  assert.ok(got.ok, 'control: it is the conversation\'s own file');
  assert.equal(attachments.sweepUnnamed(), 0, 'its row is not written yet, and it is kept anyway');
  assert.ok(fs.existsSync(f.dir));
  const other = stored('agent', 'Ada');   // CONTROL: not looked up
  assert.equal(attachments.sweepUnnamed(), 1);
  assert.equal(fs.existsSync(other.dir), false);
});

test('kosmos#11488 review 1: sending a file the sweep moved says why, and asks for it again', () => {
  clean();
  const f = stored('agent', 'Ada');
  assert.equal(attachments.sweepUnnamed(), 1);
  const got = attachments.resolveForMessage({ attachment: f.id }, 'agent', 'Ada', 'not this conversation');
  assert.deepEqual(got, { ok: false, because: attachments.SWEPT_UNSENT });
  const mine = attachments.resolveForMessage({ attachment: f.id }, 'agent', 'Bea', 'not this conversation');
  assert.equal(mine.because, 'not this conversation', 'another conversation is not told about it');
  const room = stored('project', 'p1');   // review 2: a project's file, keyed by its id
  assert.equal(attachments.sweepUnnamed(), 1);
  assert.equal(attachments.resolveForMessage({ attachment: room.id }, 'project', 'p1', 'no').because, attachments.SWEPT_UNSENT);
  assert.equal(attachments.resolveForMessage({ attachment: room.id }, 'project', 'p2', 'no').because, 'no', 'another project is not told');
  const never = attachments.resolveForMessage({ attachment: 'a'.repeat(24) }, 'agent', 'Ada', 'not this conversation');
  assert.equal(never.because, 'not this conversation', 'control: an id never stored gets the usual refusal');
});

test('kosmos#11488 review 1: the places that build a message\'s file fields are the ones NAME_HOLDERS was checked against', () => {
  // A new caller of rowField or rowFields keeps a message's files somewhere: check that place is in NAME_HOLDERS (or
  // add it), then update this count. server.js: agent replies, agent room posts, direct messages (held, duplicate and
  // sent), the upload answer, room posts, task messages; gifs.js: the /giphy answer; tasks.js: a comment.
  // Review 2: every folder under engine/, and a comment that names one counts too (tasks.js), so the count is a tripwire,
  // not proof: a caller moved between files with the total unchanged passes.
  const walk = (rel) => fs.readdirSync(path.join(__dirname, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(rel + '/' + e.name)) : (e.name.endsWith('.js') && !e.name.endsWith('.test.js') ? [rel + '/' + e.name] : []));
  const files = ['server.js', ...walk('engine')];
  const got = {};
  for (const f of files) {
    if (f === 'engine/attachments.js') continue;
    const c = (fs.readFileSync(path.join(__dirname, f), 'utf8').match(/\browFields?\(/g) || []).length;
    if (c) got[f] = c;
  }
  assert.deepEqual(got, { 'server.js': 9, 'engine/gifs.js': 1, 'engine/tasks.js': 1 });
});
