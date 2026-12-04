'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9552: `kosmos feedback day note "<what you did>"`, an agent's own line for work done outside Kosmos, so a build
   day does not read as idle in its day. Kept in a sandbox data root here; the unreadable cases use injected readers. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-daynote-9552-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');
const fb = require('./feedback');

test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const NOON = new Date(2026, 10, 30, 12, 0, 0).getTime();
const TODAY = fb.dateKey(new Date(NOON));
const notesDir = () => path.join(require('./store').ROOT, 'day-notes');
const clear = () => { try { fs.rmSync(notesDir(), { recursive: true, force: true }); } catch { /* none */ } };
const quiet = { readLog: () => ({ ok: true, rows: [] }), readThread: () => [], listTaskFiles: () => [], readTask: () => [], replyChannel: () => null, isGuide: () => false };
const digest = (name, o) => day.digest({ name, date: TODAY, ...quiet, ...(o || {}) }).join('\n');

test('kosmos#9552: a note is kept on this computer and shows in the day, with its time', () => {
  clear();
  const r = day.addNote({ name: 'kitty', also: [] }, ['opened', 'a change', 'for the', 'split'], { now: NOON });
  assert.deepEqual(r, { ok: true, count: 1 });
  const text = digest('kitty');
  assert.ok(text.includes('Work you noted today outside Kosmos:\n  12:00 opened a change for the split'), text);
  assert.ok(!text.includes('Nothing here today'), 'a noted day is not an empty day: ' + text);
});

test('kosmos#9552: no note says none, and how to add one', () => {
  clear();
  const text = digest('kitty');
  assert.ok(text.includes('Work you noted today outside Kosmos: none.'), text);
  assert.ok(text.includes('kosmos feedback day note "<what you did>"'), text);
  assert.ok(text.includes('Nothing here today'), 'CONTROL: with nothing at all, the earlier-day hint still shows');
});

test('kosmos#9552: only this agent\'s notes, and only this day\'s', () => {
  clear();
  day.addNote({ name: 'angel', also: [] }, ['angel built the relay'], { now: NOON });
  day.addNote({ name: 'kitty', also: [] }, ['kitty reviewed a change'], { now: NOON - 86400000 });   // yesterday
  const text = digest('kitty');
  assert.ok(!text.includes('angel built the relay'), 'another agent\'s note: ' + text);
  assert.ok(!text.includes('kitty reviewed a change'), 'yesterday\'s note on today: ' + text);
  assert.ok(day.digest({ name: 'kitty', date: fb.dateKey(new Date(NOON - 86400000)), asked: true, ...quiet }).join('\n')
    .includes('kitty reviewed a change'), 'CONTROL: yesterday shows it');
  assert.ok(digest('angel').includes('angel built the relay'), 'CONTROL: its own agent sees it');
});

test('kosmos#9552: the limits refuse and keep nothing', () => {
  clear();
  const who = { name: 'kitty', also: [] };
  assert.equal(day.addNote(who, [], { now: NOON }).error, day.NOTE_USAGE, 'no words');
  assert.equal(day.addNote(who, ['  \n '], { now: NOON }).error, day.NOTE_USAGE, 'only whitespace');
  assert.match(day.addNote(who, ['x'.repeat(day.NOTE_MAX + 1)], { now: NOON }).error, /at most 300 characters/);
  assert.match(day.addNote(null, ['words'], { now: NOON }).error, /cannot tell which agent/);
  assert.equal(fs.existsSync(path.join(notesDir(), TODAY + '.jsonl')), false, 'nothing was written');
  assert.deepEqual(day.addNote(who, ['x'.repeat(day.NOTE_MAX)], { now: NOON }), { ok: true, count: 1 }, 'CONTROL: exactly the limit is kept');
  for (let i = 2; i <= day.NOTES_PER_DAY; i += 1) assert.equal(day.addNote(who, ['note ' + i], { now: NOON }).count, i);
  assert.match(day.addNote(who, ['one too many'], { now: NOON }).error, /most a day keeps/);
  assert.ok(day.addNote({ name: 'angel', also: [] }, ['another agent'], { now: NOON }).ok, 'CONTROL: the limit is per agent');
});

test('kosmos#9552: a note is one line: newlines and runs of spaces become one space', () => {
  clear();
  day.addNote({ name: 'kitty', also: [] }, ['built\nthe\t\tthing'], { now: NOON });
  assert.ok(digest('kitty').includes('  12:00 built the thing'));
  clear();
  day.addNote({ name: 'kitty', also: [] }, ['red \x1b[31mtext\x07 done'], { now: NOON });
  const t = digest('kitty');
  assert.ok(!/[\x00-\x08\x0b-\x1f\x7f]/.test(t), 'no control character reaches the day');
  assert.ok(t.includes('  12:00 red [31mtext done'), t);
});

test('kosmos#9552: notes it cannot read are said so, and count as a day (fails open)', () => {
  const o = { readNotesFile: () => { throw new Error('EACCES'); } };
  assert.ok(digest('kitty', o).includes('Work you noted today outside Kosmos: Kosmos could not read it on this computer.'));
  assert.equal(day.hadDay({ names: ['kitty'], date: TODAY, ...quiet, readLog: () => ({ ok: true, rows: [] }), ...o }), true);
  assert.match(day.addNote({ name: 'kitty', also: [] }, ['x'], { now: NOON, ...o }).error, /could not read your notes/);
});

test('kosmos#9552: a day with only a note is a day; control: nothing at all is not', () => {
  const base = { names: ['kitty'], date: TODAY, ...quiet, readLog: () => ({ ok: true, rows: [] }) };
  assert.equal(day.hadDay({ ...base, readNotesFile: () => '' }), false, 'CONTROL: an empty day');
  const row = JSON.stringify({ at: new Date(NOON).toISOString(), by: 'kitty', text: 'built it' }) + '\n';
  assert.equal(day.hadDay({ ...base, readNotesFile: () => row }), true);
  assert.equal(day.hadDay({ ...base, readNotesFile: () => row.replace('"kitty"', '"angel"') }), false, 'another agent\'s note is not this agent\'s day');
});

test('kosmos#9552: both CLIs route `feedback day note` to addNote and list it in their help', () => {
  const root = path.join(__dirname, '..');
  const sh = fs.readFileSync(path.join(root, 'install', 'kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(root, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  for (const [name, src] of [['install/kosmos', sh], ['kosmos-cli.js', win]]) {
    assert.ok(/day\.addNote\(day\.recordWho\(/.test(src), name + ' calls addNote with the asking agent');
    assert.ok(src.includes('kosmos feedback day note \\"<what you did>\\"') || src.includes('kosmos feedback day note "<what you did>"'), name + ' help');
  }
});
