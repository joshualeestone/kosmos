'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#7535: a record sent AFTER the write (Meta Muse) is dated by the file's own recent change, and only the
 * record's date moves: the notice throttles keep the real clock, and another agent's newer record is never taken.
 * Set up as engine/filewriters-owner-7989.test.js is.
 *   node --test engine/filewriters-after-7535.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fileafter-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fw = require('./filewriters');
const messages = require('./messages');
const store = require('./store');
const projects = require('./projects');

test('sandbox: the store root is inside this test\'s temp dir', () => {
  assert.ok(path.resolve(store.ROOT).startsWith(fs.realpathSync(SB)) || path.resolve(store.ROOT).startsWith(SB), store.ROOT);
});

const real = fs.realpathSync(SB);
let seq = 0;
function room() {
  const id = 'aft' + (++seq);
  const folder = path.join(real, 'projects', id);
  fs.mkdirSync(folder, { recursive: true });
  projects.writeAll([...projects.readAll(), { id, name: 'Aft ' + seq, folder, agents: ['cy', 'mo'], createdAt: '2026-01-01T00:00:00.000Z' }]);
  const roots = [{ id, folder }];
  return {
    id,
    /* The file is really on disk with its change time `changed`; the report arrives at `now`. */
    file: (name, changed) => { const p = path.join(folder, name); fs.writeFileSync(p, 'x'); const d = new Date(changed); fs.utimesSync(p, d, d); return p; },
    write: (name, who, now, after) => fw.noteWrite(path.join(folder, name), who, { now, projects: roots, after }),
    at: (name) => Date.parse(JSON.parse(fs.readFileSync(fw.fileFor(id), 'utf8'))[name].at),
    agent: (name) => JSON.parse(fs.readFileSync(fw.fileFor(id), 'utf8'))[name].agent,
    notes: () => {
      let raw = '';
      try { raw = fs.readFileSync(messages.LOG, 'utf8'); } catch { return []; }
      return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'note' && r.project === id);
    },
  };
}
/* Each test on its own day, as the 7989 tests are: the project and member lists are kept for ten seconds of the clock
   the test passes in. */
const day = (n) => Date.parse('2026-11-' + String(n).padStart(2, '0') + 'T10:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

test('#7535: an after-the-write record is dated by the file\'s change, inside the bound only', () => {
  const r = room(); const T = day(5);
  r.file('late.md', T - 6000); r.file('edge.md', T - fw.AFTER_WRITE_MAX_MS); r.file('past.md', T - fw.AFTER_WRITE_MAX_MS - 1000);
  r.file('ahead.md', T + 3000); r.file('plain.md', T - 6000);
  for (const n of ['late.md', 'edge.md', 'past.md', 'ahead.md']) assert.equal(r.write(n, 'mo', T, true), true);
  assert.equal(r.write('plain.md', 'mo', T), true);
  assert.equal(r.write('gone.md', 'mo', T, true), true);
  assert.equal(r.at('late.md'), T - 6000);
  assert.equal(r.at('edge.md'), T - fw.AFTER_WRITE_MAX_MS);
  assert.equal(r.at('past.md'), T, 'a change older than the bound was back-dated');
  assert.equal(r.at('ahead.md'), T, 'a change time in the future dated the record');
  assert.equal(r.at('plain.md'), T, 'CONTROL: without the flag the record is dated now');
  assert.equal(r.at('gone.md'), T, 'a file that is not there is dated now');
  // What it buys: the six-second-late report names the writer; the same report without the flag names nobody.
  assert.equal(fw.writerOf({ agent: 'mo', at: iso(r.at('late.md')) }, iso(T - 6000)), 'mo');
  assert.equal(fw.writerOf({ agent: 'mo', at: iso(r.at('plain.md')) }, iso(T - 6000)), null);
  // Only the literal true.
  r.file('str.md', T - 6000);
  r.write('str.md', 'mo', T, 'true');
  assert.equal(r.at('str.md'), T);
});

test('#7535 review 2 (W2): a late report does not take a change that another agent\'s record is within two seconds of, or newer than', () => {
  const r = room(); const T = day(6);
  // Mo wrote at T-8 s; Cy recorded at T-4 s and wrote at T-3.5 s; Mo's report lands at T. The file's time is Cy's write.
  r.file('f.md', T - 3500);
  r.write('f.md', 'cy', T - 4000);
  r.write('f.md', 'mo', T, true);
  assert.equal(r.agent('f.md'), 'mo');
  assert.equal(r.at('f.md'), T, 'the late report was dated by another agent\'s change');
  assert.equal(fw.writerOf({ agent: 'mo', at: iso(r.at('f.md')) }, iso(T - 3500)), null, 'Mo was named for Cy\'s change');
  // Review 3 (W1): Mo edited twice before Cy's write, so a SECOND late report arrives. It must not undo the first.
  r.write('f.md', 'mo', T + 200, true);
  assert.equal(fw.writerOf({ agent: r.agent('f.md'), at: iso(r.at('f.md')) }, iso(T - 3500)), null, 'the second late report named Mo for Cy\'s change');
  // Review 3 (N1): Cy recorded half a second ago and has not written yet; Mo's late report is about an older change.
  r.file('p.md', T - 8000);
  r.write('p.md', 'cy', T - 500);
  assert.equal(r.write('p.md', 'mo', T, true), true);
  assert.equal(r.agent('p.md'), 'cy', 'a report about an older change replaced the record of the agent about to write');
  assert.equal(r.at('p.md'), T - 500);
  // CONTROL: the other agent's record is a minute before the change, outside the two seconds, so the date moves.
  r.file('g.md', T - 3500);
  r.write('g.md', 'cy', T - 60000);
  r.write('g.md', 'mo', T, true);
  assert.equal(r.at('g.md'), T - 3500);
  // The same agent's own earlier record does not block it (an edit in two steps more than five seconds apart).
  r.file('h.md', T - 3500);
  r.write('h.md', 'mo', T - 9500, false);
  r.write('h.md', 'mo', T, true);
  assert.equal(r.at('h.md'), T - 3500);
  // Nor does its own record made just before the change (the first of two steps): the late report for the second
  // step must not move the date to now, six seconds after the change, where nobody would be named.
  r.file('i.md', T - 6000);
  r.write('i.md', 'mo', T - 7000, false);
  r.write('i.md', 'mo', T, true);
  assert.ok(r.at('i.md') <= T - 6000, 'its own earlier record made the late report date itself now');
  assert.equal(fw.writerOf({ agent: 'mo', at: iso(r.at('i.md')) }, iso(T - 6000)), 'mo');
});

test('#7535 review 2 (W1): a back-dated record does not say an owner notice twice in the hour', () => {
  const r = room(); const T = day(7);
  r.file('a.md', T - 60000); r.file('b.md', T - 60000);
  r.write('a.md', 'cy', T - 60000); r.write('b.md', 'cy', T - 60000);   // Cy owns both
  r.write('a.md', 'mo', T);                                             // dated now: the pair's notice is stamped T
  assert.equal(r.notes().length, 1, 'CONTROL: the first notice was not written');
  // Mo's report for b.md arrives one second later, and the file changed two seconds BEFORE that stamp.
  r.file('b.md', T - 2000);
  r.write('b.md', 'mo', T + 1000, true);
  assert.equal(r.at('b.md'), T - 2000, 'CONTROL: this record was back-dated, so the arm above the stamp is the one tested');
  assert.equal(r.notes().length, 1, 'the notice was said twice: the throttle read a date in the past');
});
