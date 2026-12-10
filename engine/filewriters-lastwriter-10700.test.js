'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#10700: when an agent is about to change a project file, the LAST agent seen changing it is told as well as the
 * owner (the first, kosmos#7989), when they are not the same agent: one quiet line in its own queue, no note in the room.
 *   node --test engine/filewriters-lastwriter-10700.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lastwriter-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fw = require('./filewriters');
const fn = require('./filenotices');
const messages = require('./messages');
const projects = require('./projects');
const store = require('./store');
const { assertSandboxedDataRoot } = require('../test-support/data-root-sandbox');
assertSandboxedDataRoot(SB, [store.ROOT]);

const real = fs.realpathSync(SB);
const MEMBERS = ['mona', 'kitty', 'april', 'baron', ...Array.from({ length: fw.LAST_NOTICE_MAX + 2 }, (_, i) => 'w' + i)];
/* queue() ages notices against the real clock, so the writes here are dated near now. */
const T = Date.now() - 3 * fw.NOTICE_EVERY_MS;
const MIN = 60000;
let seq = 0;
function room(agents = MEMBERS) {
  for (const a of MEMBERS) fn.take(a);
  const id = 'last' + (++seq);
  const folder = path.join(real, 'projects', id);
  fs.mkdirSync(folder, { recursive: true });
  projects.writeAll([...projects.readAll(), { id, name: 'Last ' + seq, folder, agents, createdAt: '2026-01-01T00:00:00.000Z' }]);
  fw.resetForTests();
  const roots = [{ id, folder }];
  return {
    id, folder,
    write: (name, who, now) => assert.equal(fw.noteWrite(path.join(folder, name), who, { now, projects: roots }), true),
    notes: () => {
      let raw = '';
      try { raw = fs.readFileSync(messages.LOG, 'utf8'); } catch { return []; }
      return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'note' && r.project === id);
    },
    record: () => JSON.parse(fs.readFileSync(fw.fileFor(id), 'utf8')),
  };
}
const texts = (who) => fn.take(who).notices.map((n) => n.text);

test('kosmos#10700: the last writer is told, beside the owner, and the room gets only the owner\'s note', () => {
  const r = room();
  r.write('ref.md', 'mona', T);
  r.write('ref.md', 'kitty', T + MIN);
  assert.deepEqual(texts('kitty'), [], 'the writer was told of its own write');
  texts('mona');
  r.write('ref.md', 'april', T + 2 * MIN);
  assert.deepEqual(texts('kitty'), [fw.lastWriterNoticeText({ projectId: r.id, name: 'ref.md', last: 'kitty', writer: 'april' })]);
  assert.deepEqual(texts('mona'), [fw.ownerNoticeText({ name: 'ref.md', owner: 'mona', writer: 'april' })], 'the owner is still told, once');
  assert.deepEqual(texts('april'), []);
  assert.equal(r.record()['ref.md'].first, 'mona', 'the owner moved');
  assert.deepEqual(r.notes().map((n) => n.text), [
    fw.roomNoticeText({ name: 'ref.md', owner: 'mona', writer: 'kitty' }),
    fw.roomNoticeText({ name: 'ref.md', owner: 'mona', writer: 'april' }),
  ], 'the last writer\'s notice reached the room');
});

test('kosmos#10700: the words name the file, the project, the writer and the last agent seen, and say it is not a lock', () => {
  assert.match(fw.lastWriterNoticeText({ projectId: 'deck', name: 'ref.md', last: 'kitty', writer: 'april' }),
    /^april was about to change "ref\.md" in the project "deck" \(kitty was the last agent seen changing it here before that\)\. A notice, not a lock: kitty, read it again /);
  // The header over every notice: true of an owner's and of a last writer's.
  assert.match(fn.contextText({ notices: [{ at: '2026-12-10T20:00:00.000Z', text: 'x' }], dropped: 0 }), /a project file you were the first, or the latest, agent seen changing; /);
});

test('kosmos#10700: an owner that is also the last writer gets one notice, not two', () => {
  const r = room();
  r.write('plan.md', 'mona', T);
  r.write('plan.md', 'kitty', T + MIN);
  assert.deepEqual(texts('mona'), [fw.ownerNoticeText({ name: 'plan.md', owner: 'mona', writer: 'kitty' })]);
});

test('kosmos#10700: an owner taking its file back tells the last writer, and itself nothing', () => {
  const r = room();
  r.write('plan.md', 'mona', T);
  r.write('plan.md', 'kitty', T + MIN);
  texts('mona');
  r.write('plan.md', 'mona', T + 2 * MIN);
  assert.deepEqual(texts('kitty'), [fw.lastWriterNoticeText({ projectId: r.id, name: 'plan.md', last: 'kitty', writer: 'mona' })]);
  assert.deepEqual(texts('mona'), []);
});

test('kosmos#10700: a record from before owners were kept has no owner, and its last writer is told', () => {
  const r = room();
  r.write('old.md', 'mona', T);
  const rec = r.record();
  delete rec['old.md'].first;
  fs.writeFileSync(fw.fileFor(r.id), JSON.stringify(rec));
  r.write('old.md', 'kitty', T + MIN);
  assert.deepEqual(texts('mona'), [fw.lastWriterNoticeText({ projectId: r.id, name: 'old.md', last: 'mona', writer: 'kitty' })]);
  assert.equal(r.notes().length, 0, 'a file with no owner left a room note');
});

test('kosmos#10700: once an hour per writer and last writer, across files, and again at the hour', () => {
  const r = room();
  for (const f of ['a.md', 'b.md', 'c.md']) { r.write(f, 'mona', T); r.write(f, 'kitty', T + MIN); }
  texts('kitty');
  r.write('a.md', 'april', T + 2 * MIN);
  r.write('b.md', 'april', T + 3 * MIN);
  assert.equal(texts('kitty').length, 1, 'one writer changing two files sent two notices');
  r.write('c.md', 'april', T + 2 * MIN + fw.NOTICE_EVERY_MS);
  assert.equal(texts('kitty').length, 1, 'the hour passed and nothing was said');
});

test('kosmos#10700: at most LAST_NOTICE_MAX an hour in a project, and they take no room slot', () => {
  const r = room();
  // No owner on the record, so every notice here is a last writer's.
  r.write('busy.md', 'mona', T);
  const rec = r.record();
  delete rec['busy.md'].first;
  fs.writeFileSync(fw.fileFor(r.id), JSON.stringify(rec));
  for (let i = 0; i < fw.LAST_NOTICE_MAX + 2; i++) r.write('busy.md', 'w' + i, T + (i + 1) * MIN);
  let told = texts('mona').length;
  for (let i = 0; i < fw.LAST_NOTICE_MAX + 2; i++) told += texts('w' + i).length;
  assert.equal(told, fw.LAST_NOTICE_MAX);
  r.write('own.md', 'april', T + 20 * MIN);
  r.write('own.md', 'baron', T + 21 * MIN);
  assert.equal(r.notes().length, 1, 'the owner\'s room note lost its place to last-writer notices');
});

test('kosmos#10700: a last writer no longer on the project is not told, nor is a name that is not a session name', () => {
  const r = room(['mona', 'april', '../mona']);   // the odd name is a member, so only the name check can refuse it
  r.write('gone.md', 'mona', T);
  r.write('gone.md', 'kitty', T + MIN);
  r.write('gone.md', 'april', T + 2 * MIN);
  assert.deepEqual(texts('kitty'), []);
  assert.equal(texts('mona').length, 2, 'CONTROL: the owner, still a member, was told of both writers');
  const rec = r.record();
  rec['gone.md'].agent = '../mona';
  fs.writeFileSync(fw.fileFor(r.id), JSON.stringify(rec));
  r.write('gone.md', 'mona', T + 4 * MIN);
  assert.equal(r.record()['gone.md'].agent, 'mona', 'CONTROL: the write was recorded');
  const book = (r.record()['\u0000notices'] || {}).last || {};
  assert.deepEqual(Object.keys(book).filter((k) => k.includes('..') || k.includes('kitty')), [], 'a notice that was never sent took a place');
});
