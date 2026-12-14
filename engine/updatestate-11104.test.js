'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11104: the update state as one read-only answer (engine/updatestate.js build) and the words both CLIs print
 * from it (engine/updatestatewords.js renderLines). An agent verifying an update or a rollback on Windows read the
 * update helper's journal by hand for this (feedback collector, 2026-12-14).
 *
 * The two wrong conclusions these tests guard: "nothing newer is out" when the last look never read the release list,
 * and "the last update succeeded" from an empty record (a finished update leaves none).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('./updatestate');
const { renderLines, OUTCOMES, ROLLBACK_OUTCOMES } = require('./updatestatewords');

const AT = Date.UTC(2026, 11, 14, 18, 40, 0);
const AT_ISO = new Date(AT).toISOString();

/** A fake of engine/update.js's exports: a board installed here, nothing on offer, a good look. */
function fake(over = {}) {
  return {
    RUNNING: '0.8.60',
    updateChannel: () => 'prod',
    lastLook: () => ({ looked: true, reached: true, readable: true, at: AT }),
    installedRoot: () => '/Applications/Kosmos',
    available: () => null,
    installOffer: () => null,
    manualOffer: () => null,
    rollbackOffer: () => null,
    rolledBackTo: () => false,
    updatePhase: () => null,
    lastAttempt: () => null,
    windowsJournalRead: () => ({ state: 'none' }),
    ...over,
  };
}
const lines = (over, platform = 'darwin') => renderLines(build(fake(over), platform));

test('kosmos#11104: a board on the latest build says what runs, that nothing newer is out, and when it looked', () => {
  const s = build(fake(), 'darwin');
  assert.deepEqual(s, {
    platform: 'darwin', running: '0.8.60', installed: true, channel: 'prod',
    look: { looked: true, reached: true, readable: true, at: AT_ISO },
    newer: null, offer: null, manual: null, rollback: null, rolledBackHere: false, phase: null, attempt: null, journal: null,
  });
  assert.deepEqual(renderLines(s), [
    'Kosmos 0.8.60 is running, on the prod channel.',
    'Nothing newer is out (Kosmos last looked at ' + AT_ISO + ').',
    'This board holds no record of a failed or unfinished update. A finished update leaves no record: the version running above is its proof.',
  ]);
});

test('kosmos#11104: no offer after a look that did not read the release list is "cannot say", never "nothing newer"', () => {
  for (const look of [{ looked: true, reached: false, readable: false, at: AT }, { looked: true, reached: true, readable: false, at: AT }]) {
    const l = lines({ lastLook: () => look });
    assert.ok(l.includes('Kosmos could not read the list of releases when it last looked at ' + AT_ISO + ', so it cannot say whether a newer version is out.'), l.join('\n'));
    assert.ok(!l.some((x) => /Nothing newer/.test(x)), l.join('\n'));
  }
  const never = lines({ lastLook: () => ({ looked: false, reached: false, readable: false, at: 0 }) });
  assert.ok(never.includes('Kosmos has not looked for a newer version since this board started, so it cannot say whether one is out.'), never.join('\n'));
  const thrown = lines({ lastLook: () => { throw new Error('boom'); } });
  assert.ok(thrown.some((x) => /has not looked/.test(x)) && !thrown.some((x) => /Nothing newer/.test(x)), thrown.join('\n'));
});

test('kosmos#11104: an offer, and each of the three manual forms, say the version and how it is installed', () => {
  assert.ok(lines({ installOffer: () => ({ version: '0.8.61', artifact: 'x' }) }).includes('Kosmos 0.8.61 is out, and this board can install it.'));
  assert.ok(lines({ manualOffer: () => ({ version: '0.8.61', command: "'/home/a/.kosmos/bin/kosmos' update --if-newer --install" }) }, 'linux')
    .includes("Kosmos 0.8.61 is out. Install it with: '/home/a/.kosmos/bin/kosmos' update --if-newer --install"));
  assert.ok(lines({ manualOffer: () => ({ version: '0.8.61', download: 'https://installkosmos.com/dist/kosmos-0.8.61-win-x64.zip' }) }, 'win32')
    .includes('Kosmos 0.8.61 is out, but this folder cannot update itself. Download it from: https://installkosmos.com/dist/kosmos-0.8.61-win-x64.zip'));
  assert.ok(lines({ manualOffer: () => ({ version: '0.8.61', held: 'Another Kosmos runs this install, so this one does not update it.' }) })
    .includes('Kosmos 0.8.61 is out, but this board does not install it: Another Kosmos runs this install, so this one does not update it.'));
  // Only the fields the words use are passed on: a stray field in the offer never reaches the answer.
  const s = build(fake({ manualOffer: () => ({ version: '0.8.61', command: 'c', secret: 'x' }) }), 'linux');
  assert.deepEqual(s.manual, { version: '0.8.61', command: 'c', download: null, held: null });
});

test('kosmos#11104: a Kosmos that is not an install says so, and still says what is published', () => {
  const NOT = 'This Kosmos is not an install that updates itself, so it offers no update here.';
  const l = lines({ installedRoot: () => null });
  assert.ok(l.includes(NOT), l.join('\n'));
  assert.ok(l.includes('Nothing newer is out (Kosmos last looked at ' + AT_ISO + ').'), 'nothing newer is a fact about the release list: ' + l.join('\n'));
  const out = lines({ installedRoot: () => null, available: () => ({ version: '0.8.61' }) });
  assert.ok(out.includes(NOT) && out.includes('Kosmos 0.8.61 is out.'), out.join('\n'));
});

test('kosmos#11104: "nothing newer" rests on what is published, not on the offers: a newer build with no offer says so', () => {
  const l = lines({ available: () => ({ version: '0.8.61' }) }, 'linux');
  assert.ok(l.includes('Kosmos 0.8.61 is out, but this board offers no way to install it from here.'), l.join('\n'));
  assert.ok(!l.some((x) => /Nothing newer/.test(x)), l.join('\n'));
});

test('kosmos#11104: an install that could not be read is never called a source run', () => {
  const s = build(fake({ installedRoot: () => { throw new Error('boom'); } }), 'darwin');
  assert.equal(s.installed, null);
  const l = renderLines(s);
  assert.ok(!l.some((x) => /not an install|source folder/.test(x)), l.join('\n'));
  assert.ok(l.includes('Nothing newer is out (Kosmos last looked at ' + AT_ISO + ').'), l.join('\n'));
  // An offer still reads as an offer: it is only the no-offer sentence that needs to know the install.
  assert.ok(renderLines(build(fake({ installedRoot: () => { throw new Error('boom'); }, installOffer: () => ({ version: '0.8.61' }) }), 'darwin'))
    .includes('Kosmos 0.8.61 is out, and this board can install it.'));
});

test('kosmos#11104: Windows names the rollback target, or that there is none, and a version a rollback landed on', () => {
  assert.ok(lines({ rollbackOffer: () => ({ version: '0.8.59' }) }, 'win32').includes('The Roll back button would return to Kosmos 0.8.59, the build kept from before the last update.'));
  assert.ok(lines({}, 'win32').includes('This board offers no rollback right now.'));
  assert.ok(!lines({}, 'win32').some((x) => /No earlier build is kept/.test(x)), 'a withheld rollback is not "nothing kept"');
  assert.ok(!lines({}, 'darwin').some((x) => /roll back/i.test(x)), 'the Mac has no rollback, so it says nothing about one');
  assert.ok(lines({ rolledBackTo: (v) => v === '0.8.60' }, 'win32').includes('This version is where a rollback landed.'));
  assert.ok(!lines({ rolledBackTo: () => false }, 'win32').some((x) => /rollback landed/.test(x)));
});

test('kosmos#11104: the last attempt reads as under way, failed with its reason, or refused, never as a success', () => {
  const going = lines({ lastAttempt: () => ({ startedAt: AT_ISO, endedAt: null, code: null, because: null, log: null }) });
  assert.ok(going.includes('An update started at ' + AT_ISO + ' is under way.'), going.join('\n'));
  const failed = lines({ lastAttempt: () => ({ startedAt: AT_ISO, endedAt: AT_ISO, code: 1, because: 'the installer stopped before it could restart the board', log: '/x/install.log' }) });
  assert.ok(failed.includes('The last update, started at ' + AT_ISO + ', did not bring the board back on a new version: the installer stopped before it could restart the board.'), failed.join('\n'));
  const refused = lines({ lastAttempt: () => ({ startedAt: AT_ISO, endedAt: AT_ISO, code: 3, because: 'x.', refused: { why: 'locked', at: '/a' } }) });
  assert.ok(refused.some((x) => x.endsWith(' The installer refused before removing anything (locked).')), refused.join('\n'));
  // The install.log path is the board's own, not the agent's business here: it is not passed on.
  assert.equal(build(fake({ lastAttempt: () => ({ startedAt: AT_ISO, endedAt: AT_ISO, code: 1, log: '/x/install.log' }) }), 'darwin').attempt.log, undefined);
  for (const l of [lines({}), going, failed, refused]) assert.ok(!l.some((x) => /succeed/i.test(x)), l.join('\n'));
});

test('kosmos#11104: the Windows journal says how the helper\'s last run ended, in its own word when it is a new one', () => {
  for (const [outcome, words] of Object.entries(OUTCOMES)) {
    const l = lines({ windowsJournalRead: () => ({ state: 'finished', phase: 'done', outcome, because: 'why.', rollback: false, at: AT_ISO }) }, 'win32');
    assert.ok(l.includes('The update helper\'s last run at ' + AT_ISO + ' ' + words + ': why.'), outcome + ': ' + l.join('\n'));
  }
  // A rollback is worded as a rollback, never as an update (an agent checking a rollback reads this line).
  for (const [outcome, words] of Object.entries(ROLLBACK_OUTCOMES)) {
    const l = lines({ windowsJournalRead: () => ({ state: 'finished', outcome, because: null, rollback: true, at: AT_ISO }) }, 'win32');
    assert.ok(l.includes('The update helper\'s last rollback at ' + AT_ISO + ' ' + words + '.'), outcome + ': ' + l.join('\n'));
    assert.ok(!l.some((x) => /rollback.*the update/.test(x)), l.join('\n'));
  }
  // A journal kept from an older update names its version, so beside a newer running version it cannot read as this one.
  const old = lines({ RUNNING: '0.8.60', available: () => ({ version: '0.8.61' }), installOffer: () => ({ version: '0.8.61' }),
    windowsJournalRead: () => ({ state: 'finished', outcome: 'updated', because: null, rollback: false, at: AT_ISO, to: '0.8.58' }) }, 'win32');
  assert.ok(old.includes('The update helper\'s last run to Kosmos 0.8.58 at ' + AT_ISO + ' finished the update.'), old.join('\n'));
  assert.equal(build(fake({ windowsJournalRead: () => ({ state: 'finished', outcome: 'updated', to: '0.8.58' }) }), 'win32').journal.to, '0.8.58');
  const back = lines({ windowsJournalRead: () => ({ state: 'finished', outcome: 'updated', because: null, rollback: true }) }, 'win32');
  assert.ok(back.includes('The update helper\'s last rollback finished.'), 'no time when the journal has none: ' + back.join('\n'));
  const newer = lines({ windowsJournalRead: () => ({ state: 'finished', outcome: 'paused-by-owner', because: null }) }, 'win32');
  assert.ok(newer.includes('The update helper\'s last run ended "paused-by-owner".'), newer.join('\n'));
  assert.ok(lines({ windowsJournalRead: () => ({ state: 'unfinished', phase: 'stopping', outcome: null }) }, 'win32')
    .includes('The update helper\'s journal is unfinished, at its stopping step.'));
  // Mid-swap: the new board holds no attempt while the journal is unfinished. The answer must not also say "nothing on record".
  for (const jr of [{ state: 'unfinished', phase: 'starting', outcome: null }, { state: 'finished', outcome: 'stuck' }, { state: 'unreadable' }]) {
    const l = lines({ lastAttempt: () => null, windowsJournalRead: () => jr }, 'win32');
    assert.ok(!l.some((x) => /no record of a failed or unfinished update/.test(x)), JSON.stringify(jr) + ': ' + l.join('\n'));
  }
  const ok = lines({ lastAttempt: () => null, windowsJournalRead: () => ({ state: 'finished', outcome: 'updated' }) }, 'win32');
  assert.ok(ok.some((x) => /no record of a failed or unfinished update/.test(x)), 'a finished update keeps the no-record line: ' + ok.join('\n'));
  // A finished journal with no outcome still says something.
  assert.ok(lines({ windowsJournalRead: () => ({ state: 'finished', to: '0.8.58', at: AT_ISO }) }, 'win32')
    .includes('The update helper\'s last run to Kosmos 0.8.58 at ' + AT_ISO + ' finished, and its journal does not say how.'));
  assert.ok(lines({ windowsJournalRead: () => ({ state: 'unfinished', phase: 'stopping', outcome: null, at: AT_ISO }) }, 'win32')
    .includes('The update helper\'s journal is unfinished, at its stopping step (last written at ' + AT_ISO + ').'));
  assert.ok(lines({ windowsJournalRead: () => ({ state: 'unreadable' }) }, 'win32').includes('The update helper\'s journal is there but could not be read.'));
  assert.equal(build(fake(), 'win32').journal, null, 'no journal file is no line');
});

test('kosmos#11104: one getter that throws leaves its own field empty and every other field as it was', () => {
  const names = ['updateChannel', 'lastLook', 'installedRoot', 'available', 'installOffer', 'manualOffer', 'rollbackOffer', 'rolledBackTo', 'updatePhase', 'lastAttempt', 'windowsJournalRead'];
  const all = build(fake({ installOffer: () => ({ version: '0.8.61' }), rollbackOffer: () => ({ version: '0.8.59' }), updatePhase: () => 'staged' }), 'win32');
  for (const n of names) {
    const one = build(fake({ installOffer: () => ({ version: '0.8.61' }), rollbackOffer: () => ({ version: '0.8.59' }), updatePhase: () => 'staged', [n]: () => { throw new Error(n); } }), 'win32');
    const differ = Object.keys(all).filter((k) => JSON.stringify(all[k]) !== JSON.stringify(one[k]));
    assert.ok(differ.length <= 1, n + ' changed ' + differ.join(', '));
  }
});

test('kosmos#11104: an answer that is not an object gets one sentence, not a throw', () => {
  for (const bad of [null, undefined, 'x', 3, []]) assert.equal(renderLines(bad).length, 1);
  assert.deepEqual(renderLines({}), [
    'Kosmos could not say which version is running.',
    'Kosmos has not looked for a newer version since this board started, so it cannot say whether one is out.',
    'This board holds no record of a failed or unfinished update. A finished update leaves no record: the version running above is its proof.',
  ]);
});

test('kosmos#11104: the route only reads (a source pin: an install, look or rollback call in it turns this red)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf("pathname === '/api/update/state'");
  assert.ok(start > 0, 'the /api/update/state route moved; re-pin this test');
  const body = src.slice(start, src.indexOf('\n  }\n', start));
  assert.ok(body.includes('sendJson(res, 200, out)'), 'the slice must hold the whole route, or this test checks nothing');
  assert.match(body, /require\('\.\/engine\/updatestate'\)\.build\(updates, process\.platform\)/);
  assert.doesNotMatch(body, /beginInstall|poke|refresh|rollback\(|checkNow|readBody|writeFile/);
  const mod = fs.readFileSync(path.join(__dirname, 'updatestate.js'), 'utf8');
  assert.doesNotMatch(mod, /beginInstall|\bpoke\b|refresh\(|checkNow|writeFile|require\(/, 'the assembler only calls the getters it is handed');
  const words = fs.readFileSync(path.join(__dirname, 'updatestatewords.js'), 'utf8');
  assert.doesNotMatch(words, /require\(/, 'the words module requires nothing, so the Windows CLI can load it alone');
});
