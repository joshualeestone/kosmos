'use strict';
/* kosmos#10848: the "Kosmos has been updated" window opens at most once a week. A version that arrives in between opens
   nothing and is recorded quietly; its highlights are kept and shown in the next window, beside that version's own.
   Played day by day here, as a page does it: ask what to show, then record the version, as shown or not. */
require('../test-support/tmpscope'); // this process's temp folders, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const whatsnew = require('./whatsnew');
const { newer } = require('./update');

const DAY = 24 * 60 * 60 * 1000;
const START = Date.parse('2026-12-01T15:00:00Z');
const item = (title, more) => ({ icon: 'spark', title, line: title + ', in a sentence.', ...more });
const file = (version, ...titles) => ({ key: version, highlights: titles.map((t) => (typeof t === 'string' ? item(t) : t)) });
/* One computer. day(): a page opens on `version`; answers the titles its window showed, or null for no window. */
function computer(rec) {
  const c = {
    rec: rec === undefined ? { version: '0.9.0' } : rec,
    day(n, version, got, { rolledBack = false, noPage = false } = {}) {
      const now = START + n * DAY;
      if (c.rec && c.rec.version === version) return null;   // the page asks for nothing more
      const up = !!c.rec && !rolledBack && newer(version, c.rec.version) === true;
      const show = up && !noPage ? whatsnew.offer({ rec: c.rec, got, version, now, newer }) : null;
      c.rec = JSON.parse(JSON.stringify(whatsnew.seenNext({ rec: c.rec, got, version, shown: !!show, rolledBack, now, newer })));
      return show && show.map((h) => h.title);
    },
  };
  return c;
}

test('#10848: two daily updates in a row give one window, and a week later one window has both versions\' news', () => {
  const c = computer();
  assert.deepEqual(c.day(0, '0.9.1', file('0.9.1', 'One')), ['One']);
  assert.equal(c.day(1, '0.9.2', file('0.9.2', 'Two')), null);
  assert.equal(c.day(6, '0.9.3', file('0.9.3', 'Three')), null);
  assert.deepEqual(c.day(7, '0.9.4', file('0.9.4', 'Four')), ['Four', 'Three', 'Two']);
  assert.equal(c.rec.kept, undefined, 'shown news was kept');
  assert.equal(c.day(8, '0.9.5', file('0.9.5', 'Five')), null);
  assert.deepEqual(c.day(14, '0.9.6', file('0.9.6', 'Six')), ['Six', 'Five'], 'an item was shown in two windows');
});

test('#10848: a version with nothing to tell opens nothing, also when a window is due; what is kept waits for the next one', () => {
  const c = computer();
  c.day(0, '0.9.1', file('0.9.1', 'One'));
  c.day(1, '0.9.2', file('0.9.2', 'Two'));
  assert.equal(c.day(9, '0.9.3', null), null);
  assert.deepEqual(c.day(10, '0.9.4', file('0.9.4', 'Four')), ['Four', 'Two']);
});

test('#10848: more news than the window holds: every version\'s first item before any second one, newest first, each title once', () => {
  const c = computer();
  c.day(0, '0.9.1', file('0.9.1', 'One'));
  c.day(1, '0.9.2', file('0.9.2', '2a', '2b', '2c'));
  c.day(2, '0.9.3', file('0.9.3', '3a', '2a', '3c'));
  assert.deepEqual(c.day(8, '0.9.4', file('0.9.4', '4a', '4b', '4c')), ['4a', '3a', '2a', '4b', '2b']);
  // One badge: the page draws it across both columns, and the Mac app carries five items at most.
  const badge = { badge: 'app-store' };
  const d = computer();
  d.day(0, '0.9.1', file('0.9.1', 'One'));
  d.day(1, '0.9.2', file('0.9.2', item('Old badge', badge), 'Two'));
  assert.deepEqual(d.day(8, '0.9.3', file('0.9.3', item('New badge', badge))), ['New badge', 'Two']);
});

test('#10848: a fresh install is told nothing and keeps nothing; a record from before this shows its next version at once', () => {
  const c = computer(null);
  assert.equal(c.day(0, '0.9.1', file('0.9.1', 'One')), null);
  assert.deepEqual(c.rec, { version: '0.9.1', highlightsFor: '0.9.1' });
  assert.deepEqual(computer({ version: '0.9.1', highlightsFor: '0.9.1' }).day(0, '0.9.2', file('0.9.2', 'Two')), ['Two']);
});

test('#10848: the same words under a second number (#4928) are kept once, and shown once', () => {
  const c = computer();
  c.day(0, '0.9.1', file('0.9.1', 'One'));
  c.day(1, '0.9.2', file('0.9.3', 'Two'));
  assert.equal(c.day(2, '0.9.3', file('0.9.3', 'Two')), null);
  assert.equal(c.rec.kept.length, 1);
  assert.deepEqual(c.day(8, '0.9.4', file('0.9.3', 'Two')), ['Two'], 'words nobody was shown were taken for shown');
  assert.equal(c.day(20, '0.9.5', file('0.9.3', 'Two')), null, 'the same words again');
});

test('#10848: a rollback tells nothing, and drops what was kept of the versions it went back from', () => {
  const c = computer();
  c.day(0, '0.9.1', file('0.9.1', 'One'));
  c.day(1, '0.9.2', file('0.9.2', 'Two'));
  c.day(2, '0.9.3', file('0.9.3', 'Three'));
  assert.equal(c.day(3, '0.9.2', file('0.9.2', 'Two'), { rolledBack: true }), null);
  assert.deepEqual(c.rec.kept.map((e) => e.version), ['0.9.2']);
  // The Windows case of kosmos#9980: the record is older than the version gone back to, so it looks like an update.
  const w = computer({ version: '0.8.40' });
  assert.equal(w.day(0, '0.8.46', file('0.8.46', 'Old news'), { rolledBack: true }), null);
  assert.equal(w.rec.kept, undefined, 'a rollback was kept as news');
  // The rollback press writes the record before the older build starts (kosmos#9980): the same rule, and the week stands.
  const pressed = whatsnew.seenAfterRollback({ ...c.rec, version: '0.9.0' }, '0.9.1', newer);
  assert.deepEqual([pressed.version, pressed.shownAt, pressed.kept], ['0.9.1', c.rec.shownAt, undefined]);
});

test('#10848: a window that could not open in time (a tour on screen) is not lost: its news comes with the next one', () => {
  const c = computer();
  assert.equal(c.day(0, '0.9.1', file('0.9.1', 'One'), { noPage: true }), null);
  assert.deepEqual(c.day(1, '0.9.2', file('0.9.2', 'Two')), ['Two', 'One']);
});

test('#10848: a damaged record never holds the window back, and nothing the window cannot draw comes out of it', () => {
  const got = file('0.9.4', 'Four');
  const at = (rec) => { const l = whatsnew.offer({ rec, got, version: '0.9.4', now: START, newer }); return l && l.map((h) => h.title); };
  for (const shownAt of [undefined, 7, 'soon', new Date(START + DAY).toISOString()]) assert.deepEqual(at({ version: '0.9.3', shownAt }), ['Four'], String(shownAt));
  const ok = { version: '0.9.3', key: '0.9.3', highlights: [item('Good')] };
  const bad = [null, 4, {}, { ...ok, version: 'x' }, { ...ok, key: 3 }, { ...ok, highlights: 'no' },
    { ...ok, highlights: [null, { icon: 'skull', title: 'A', line: 'B' }, { icon: 'spark', title: 'x'.repeat(200), line: 'B' }, { icon: 'spark', title: 'A' }, item('Bad badge', { badge: 'else' })] }];
  assert.deepEqual(at({ version: '0.9.3', kept: bad }), ['Four']);
  assert.deepEqual(at({ version: '0.9.3', kept: [...bad, ok] }), ['Four', 'Good'], 'CONTROL: a good entry beside them is shown');
  assert.deepEqual(at({ version: '0.9.3', kept: 'no' }), ['Four']);
});

test('#10848: what is kept stays small, however long no window opens', () => {
  let rec = { version: '0.9.0', shownAt: new Date(START).toISOString() };
  for (let i = 1; i <= 60; i += 1) rec = whatsnew.seenNext({ rec, got: file('0.9.' + i, 'N' + i), version: '0.9.' + i, shown: false, rolledBack: false, now: START, newer });
  assert.equal(rec.kept.length, 14);
  assert.equal(rec.kept[13].version, '0.9.60');
});
