'use strict';
/* kosmos#5297: the owed "read this section again" lines. node --test engine/instructionreread.test.js */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-instructionreread-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
const test = require('node:test');
const assert = require('node:assert/strict');
const ir = require('./instructionreread');
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const D = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const T = Date.parse('2026-10-05T15:00:00Z');

test('the file is in the sandboxed data root, and an absent or odd file reads as empty', () => {
  assert.ok(ir.file().startsWith(SANDBOX), 'the debt file is outside the sandbox');
  assert.deepEqual(ir.readOwed(), {});
  fs.mkdirSync(path.dirname(ir.file()), { recursive: true });
  fs.writeFileSync(ir.file(), '[1,2]');
  assert.deepEqual(ir.readOwed(), {});
  fs.writeFileSync(ir.file(), JSON.stringify({ a: { at: T, sections: ['community', 'nonsense'] }, b: { at: 'x', sections: ['rules'] }, c: { at: T, sections: [] } }));
  assert.deepEqual(ir.readOwed(), { a: { at: T, last: T, n: 1, sections: ['community'] } });
});

test('owe adds a section once and keeps the first time; an unknown section is ignored', () => {
  let o = ir.owe({}, 'ann', 'community', T);
  o = ir.owe(o, 'ann', 'rules', T + 1000);
  o = ir.owe(o, 'ann', 'community', T + 2000);
  o = ir.owe(o, 'ann', 'bogus', T + 3000);
  assert.deepEqual(o, { ann: { at: T, last: T + 2000, n: 3, sections: ['community', 'rules'] } });
  assert.ok(ir.writeOwed(o));
  assert.deepEqual(ir.readOwed(), o);
  assert.ok(ir.oweNow('bea', 'rules', T));
  assert.deepEqual(ir.readOwed().bea, { at: T, last: T, n: 1, sections: ['rules'] });
});

test('settle: a line that landed clears the debt; a held, busy or refused one keeps it; past GIVE_UP_MS it is dropped', () => {
  const o = { ann: { at: T, sections: ['community'] } };
  assert.deepEqual(ir.settle(o, 'ann', { state: D.PLACED }, D, T), {});
  assert.deepEqual(ir.settle(o, 'ann', { state: D.UNCONFIRMED }, D, T), {});
  assert.deepEqual(ir.settle(o, 'ann', { state: D.COULD_NOT, held: true }, D, T), o, 'a quota-held refusal cleared the debt');
  assert.deepEqual(ir.settle(o, 'ann', { state: D.PLACED, busy: true }, D, T), o);
  assert.deepEqual(ir.settle(o, 'ann', null, D, T), o, 'no verdict at all cleared the debt');
  assert.deepEqual(ir.settle(o, 'ann', { state: D.COULD_NOT }, D, T + ir.GIVE_UP_MS + 1), {});
});

test('kosmos#7875 item 2: lineFor names the connections section by the short block\'s own heading', () => {
  const heading = require('./connections').blockBody().split('\n')[0].replace(/^## /, '');
  assert.ok(ir.lineFor(['connections']).includes('"' + heading + '"'), ir.lineFor(['connections']));
});

test('lineFor names every owed section, the community one by its own heading', () => {
  const cb = require('./communityblock');
  const heading = cb.blockBody().split('\n')[0].replace(/^## /, '');
  assert.ok(ir.lineFor(['community']).includes('"' + heading + '"'));
  const both = ir.lineFor(['community', 'rules']);
  assert.ok(both.includes(heading) && both.includes('the working rules'));
  // #5636 F7a: a notice, not a task. Every section alone and all at once: the reading is asked first, then the line
  // says it is not itself a task while the new text applies wherever it does (a rule saying take the next thing still
  // moves the idle agent); the notice never names posting or Kosmos's internal words.
  const every = Object.keys(ir.SECTIONS);
  for (const l of [...every.map((k) => ir.lineFor([k])), ir.lineFor(every)]) {
    assert.match(l, /Read .+ in it now\. What it says now replaces anything you read there when you started\. .*Apart from that reading, this notice is not itself a task: follow the new text from here wherever it applies\.$/, l);
    assert.doesNotMatch(l, /\bpost/i, 'the notice itself names posting: ' + l);
    assert.doesNotMatch(l, /community turn/i, 'the notice uses Kosmos\'s internal name, which agents never see: ' + l);
  }
  // The community clause scopes itself to now and keeps the new community text in force; only when that section is named.
  for (const l of [ir.lineFor(['community']), both, ir.lineFor(every)]) {
    assert.match(l, /started\. Do not take part in the Kosmos\+ community now because of this notice, even with a daily minimum still open there; its new text applies the next time you take part\. How to take part \(the steps, the commands, what to do when something is held\) is printed by kosmos community --how: read it there before you next take part\. Apart from that reading/, l);
  }
  for (const k of every.filter((x) => x !== 'community')) assert.doesNotMatch(ir.lineFor([k]), /community/i, 'a notice naming ' + k + ' mentions the community');
  assert.equal(ir.lineFor([]), null);
  assert.equal(ir.lineFor(['bogus']), null);
});

test('review 2: startedSince ends a debt only on a session start AFTER it began; unknown history keeps it', () => {
  assert.equal(ir.startedSince([{ state: 'started', at: T - 1000 }, { state: 'working', at: T + 1000 }], T), false);
  assert.equal(ir.startedSince([{ state: 'started', at: T + 1000 }], T), true);
  assert.equal(ir.startedSince(null, T), null);
});

test('review 2: mergeCleared removes only the debt the pass ended; one owed again meanwhile (same section) survives', () => {
  const sent = ir.owe({}, 'ann', 'rules', T);                 // n 1: what the pass read and sent
  const reOwed = ir.owe(sent, 'ann', 'rules', T + 5000);      // n 2: owed again while the line was in flight
  assert.deepEqual(ir.mergeCleared(reOwed, { ann: sent.ann.n }), reOwed, 'a debt owed during the send was dropped');
  assert.deepEqual(ir.mergeCleared(sent, { ann: sent.ann.n }), {}, 'CONTROL: the debt the pass ended is removed');
  assert.deepEqual(ir.mergeCleared({ bea: { at: T, n: 1, sections: ['rules'] } }, { ann: 1 }), { bea: { at: T, n: 1, sections: ['rules'] } });
});

/* ---- passOnce, behaviourally (review 3), with real cards from the real producer ---- */
const fleet = require('../test-support/fleet');
const status = require('./status');
const CARDS = (() => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' }), fleet.agent('ned', { state: 'needs_you' }), fleet.agent('wes', { state: 'working' })]);
  try { return status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
})();
const nudgeable = require('./agentnudge').nudgeableCard;

function passArgs(over = {}) {
  let file = over.owed || {};
  const sent = [];
  return {
    sent, file: () => file,
    o: {
      roster: () => CARDS, isIdle: nudgeable, seenIdle: new Set(['ida', 'ned', 'wes']), now: T + 1000,
      history: () => [], allowed: () => true, DELIVERY: D,
      deliver: async (s, line) => { sent.push([s, line]); return { state: D.PLACED }; },
      read: () => file, write: (o) => { file = o; return true; },
      ...over.o,
    },
  };
}
const debt = (sections = ['community']) => ({ at: T, last: T, n: 1, sections });

test('fixture: real cards, ida idle, ned on a question, wes working', () => {
  for (const s of ['ida', 'ned', 'wes']) assert.equal((CARDS.find((c) => c.sessionName === s) || {}).isNamedOurs, true, s);
  assert.equal(nudgeable(CARDS.find((c) => c.sessionName === 'ida')), true);
  assert.equal(nudgeable(CARDS.find((c) => c.sessionName === 'ned')), false, 'fixture: a needs_you card reads idle');
});

test('review 3 BLOCKER: an agent on a question or permission prompt, or working, is never typed into; its debt is kept', async () => {
  const p = passArgs({ owed: { ned: debt(), wes: debt() } });
  const r = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'a line was typed into an agent that is not idle');
  assert.deepEqual(r.map((x) => [x.session, x.act]).sort(), [['ned', 'not-idle'], ['wes', 'not-idle']]);
  assert.deepEqual(Object.keys(p.file()).sort(), ['ned', 'wes']);
});

test('passOnce: an idle agent seen idle at the previous pass gets the line once, and its debt ends; CONTROL: not seen before, it waits', async () => {
  const wait = passArgs({ owed: { ida: debt(['community', 'rules']) }, o: { seenIdle: new Set() } });
  await ir.passOnce(wait.o);
  assert.deepEqual(wait.sent, [], 'sent to an agent not idle at the previous pass');
  assert.ok(wait.o.seenIdle.has('ida'), 'this pass did not remember the idle card for the next');
  await ir.passOnce(wait.o);
  assert.equal(wait.sent.length, 1);
  assert.equal(wait.sent[0][1], ir.lineFor(['community', 'rules']));
  assert.deepEqual(wait.file(), {});
});

test('passOnce: a refused or held line keeps the debt; live execution off sends nothing', async () => {
  const held = passArgs({ owed: { ida: debt() }, o: { deliver: async () => ({ state: D.COULD_NOT, held: true }) } });
  assert.deepEqual((await ir.passOnce(held.o)).map((x) => x.act), ['kept']);
  assert.ok(held.file().ida);
  const off = passArgs({ owed: { ida: debt() }, o: { allowed: () => false } });
  await ir.passOnce(off.o);
  assert.deepEqual(off.sent, []);
  assert.ok(off.file().ida);
});

test('passOnce: restarted since, gone, and expired debts end without a line; an unreadable or empty roster changes nothing', async () => {
  const p = passArgs({ owed: { ida: debt(), zed: debt(), wes: { at: T - ir.GIVE_UP_MS - 1, last: T - ir.GIVE_UP_MS - 1, n: 1, sections: ['rules'] } },
    o: { history: (s) => (s === 'ida' ? [{ state: 'started', at: T + 500 }] : []), allowed: () => false } });
  const r = await ir.passOnce(p.o);
  assert.deepEqual(r.map((x) => [x.session, x.act]).sort(), [['ida', 'restarted'], ['wes', 'expired'], ['zed', 'gone']]);
  assert.deepEqual(p.sent, []);
  assert.deepEqual(p.file(), {}, 'expiry waited for live execution');
  for (const roster of [() => null, () => []]) {
    const q = passArgs({ owed: { ida: debt() }, o: { roster } });
    await ir.passOnce(q.o);
    assert.deepEqual(q.file(), { ida: debt() });
    assert.deepEqual(q.sent, []);
  }
});

test('passOnce: a debt owed again while its line was being sent survives the write', async () => {
  const p = passArgs({ owed: { ida: debt(['rules']) } });
  p.o.deliver = async (s, line) => { p.sent.push([s, line]); p.o.write(ir.owe(p.file(), 'ida', 'rules', T + 2000)); return { state: D.PLACED }; };
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1);
  assert.equal(p.file().ida && p.file().ida.n, 2, 'the debt owed during the send was cleared');
});

test('review 4: oweChanged owes a community re-read to exactly the agents whose rules changed', () => {
  const told = [{ agent: 'ann', changed: true, rulesChanged: true }, { agent: 'bea', changed: true, rulesChanged: false },
    { agent: 'cal', changed: false, rulesChanged: false }, { agent: null, state: 'could_not', rulesChanged: false }];
  const next = ir.oweChanged(told, { dot: { at: T - 5, n: 1, sections: ['rules'] } }, T);
  assert.deepEqual(next, { dot: { at: T - 5, n: 1, sections: ['rules'] }, ann: { at: T, last: T, n: 1, sections: ['community'] } });
  assert.deepEqual(ir.oweChanged(null, {}, T), {});
});

test('review 5: just before typing, the card is read again; one that stopped being idle is not typed into', async () => {
  // The same fleet a moment later, with ida now on a question (a real second snapshot, not a hand-built card).
  const ASKING = (() => {
    const board = fleet.install([fleet.agent('ida', { state: 'needs_you' }), fleet.agent('ned', { state: 'needs_you' }), fleet.agent('wes', { state: 'working' })]);
    try { return status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
  })();
  assert.equal(nudgeable(ASKING.find((c) => c.sessionName === 'ida')), false, 'fixture: ida does not read as asking');
  let calls = 0;
  const flip = () => { calls += 1; return calls === 1 ? CARDS : ASKING; };
  const p = passArgs({ owed: { ida: debt() }, o: { roster: flip } });
  const r = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'typed into a card that was no longer idle at the moment of sending');
  assert.deepEqual(r.map((x) => x.act), ['not-idle']);
  assert.ok(p.file().ida, 'the debt was lost');
});

test('review 5: an agent missing from one roster keeps its debt; missing at two passes ends it', async () => {
  const seenMissing = new Set();
  const p = passArgs({ owed: { zed: debt() }, o: { seenMissing } });
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['missing']);
  assert.ok(p.file().zed);
  assert.ok(seenMissing.has('zed'));
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['gone']);
  assert.deepEqual(p.file(), {});
});

test('review 5: a landed line is recorded with its time (the community turn reads it); a refused one is not', async () => {
  const rec = [];
  const ok = passArgs({ owed: { ida: debt() }, o: { recordSent: (s, at) => rec.push([s, at]) } });
  await ir.passOnce(ok.o);
  assert.deepEqual(rec.map((x) => x[0]), ['ida']);
  const no = passArgs({ owed: { ida: debt() }, o: { recordSent: (s, at) => rec.push([s, at]), deliver: async () => ({ state: D.COULD_NOT }) } });
  await ir.passOnce(no.o);
  assert.equal(rec.length, 1);
  assert.ok(ir.recordSent('ida', T));
  assert.ok(ir.sentTimes('ida').includes(T));
  assert.ok(ir.sentFile().startsWith(SANDBOX));
});

test('review 7: a start between two owes does not end the newer one; a start after the latest owe does', async () => {
  let o = ir.owe({}, 'ida', 'rules', T);            // rules accepted at T
  o = ir.owe(o, 'ida', 'community', T + 2000);     // the community block changed at T+2s
  const between = passArgs({ owed: o, o: { history: () => [{ state: 'started', at: T + 1000 }], allowed: () => false } });
  assert.deepEqual((await ir.passOnce(between.o)).map((x) => x.act), [], 'a start before the latest owe ended the debt');
  assert.ok(between.file().ida);
  const after = passArgs({ owed: o, o: { history: () => [{ state: 'started', at: T + 3000 }] } });
  assert.deepEqual((await ir.passOnce(after.o)).map((x) => x.act), ['restarted']);
  assert.deepEqual(after.file(), {});
});

test('review 7: a throw from deliver counts as reached (it may have pasted), so the line is never typed twice', async () => {
  const p = passArgs({ owed: { ida: debt() }, o: { deliver: async () => { throw new Error('after the paste'); } } });
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['sent']);
  assert.deepEqual(p.file(), {});
});

test('review 7: a stood-down agent (every project paused for it) is held, not typed into; its debt is kept', async () => {
  const p = passArgs({ owed: { ida: debt() }, o: { stoodDown: (s) => s === 'ida' } });
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['stood-down']);
  assert.deepEqual(p.sent, []);
  assert.ok(p.file().ida);
  const ctl = passArgs({ owed: { ida: debt() }, o: { stoodDown: () => false } });
  assert.deepEqual((await ir.passOnce(ctl.o)).map((x) => x.act), ['sent'], 'CONTROL');
});

test('review 8: an unreadable debt file is never replaced (oweNow refuses); a missing one starts empty', () => {
  fs.mkdirSync(path.dirname(ir.file()), { recursive: true });
  fs.writeFileSync(ir.file(), '{not json');
  assert.equal(ir.readOwedStrict(), null);
  assert.equal(ir.oweNow('ann', 'rules', T), false);
  assert.equal(fs.readFileSync(ir.file(), 'utf8'), '{not json', 'the unreadable file was replaced');
  fs.rmSync(ir.file());
  assert.deepEqual(ir.readOwedStrict(), {});
  assert.equal(ir.oweNow('ann', 'rules', T), true);
  assert.deepEqual(ir.readOwed().ann.sections, ['rules']);
});

test('review 9: a debt naming a section that is switched off is held, not sent; CONTROL: on, it is sent', async () => {
  const off = passArgs({ owed: { ida: debt(['community']) }, o: { sectionOn: (sec) => sec !== 'community' } });
  assert.deepEqual((await ir.passOnce(off.o)).map((x) => x.act), ['section-off']);
  assert.deepEqual(off.sent, []);
  assert.ok(off.file().ida);
  const on = passArgs({ owed: { ida: debt(['community']) }, o: { sectionOn: () => true } });
  assert.deepEqual((await ir.passOnce(on.o)).map((x) => x.act), ['sent']);
});

test('review 9: a pass that ends nothing does not rewrite the file', async () => {
  let writes = 0;
  const p = passArgs({ owed: { ned: debt() } });
  const write = p.o.write;
  p.o.write = (o) => { writes += 1; return write(o); };
  await ir.passOnce(p.o);
  assert.equal(writes, 0);
});

test('review 13: with one section switched off, the line names the others and the off one stays owed; CONTROL: all off holds', async () => {
  const p = passArgs({ owed: { ida: debt(['community', 'rules']) }, o: { sectionOn: (sec) => sec !== 'community' } });
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['sent']);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0][1], ir.lineFor(['rules']), 'the line named a switched-off section');
  assert.deepEqual(p.file().ida && p.file().ida.sections, ['community'], 'the switched-off section was dropped');
  const all = passArgs({ owed: { ida: debt(['community']) }, o: { sectionOn: () => false } });
  assert.deepEqual((await ir.passOnce(all.o)).map((x) => x.act), ['section-off']);
  assert.deepEqual(all.sent, []);
});

test('review 15: give-up counts from the latest owe, so a section owed late is not given up with an older held one', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  let o = ir.owe({}, 'ida', 'community', T - 7 * DAY + 60e3);   // held for almost a week (Community off)
  o = ir.owe(o, 'ida', 'rules', T);                              // the person accepts a rules refresh today
  const p = passArgs({ owed: o, o: { now: T + 120e3, sectionOn: (sec) => sec !== 'community' } });
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['sent'], 'the late rules debt was given up');
  assert.equal(p.sent[0][1], ir.lineFor(['rules']));
  const old = passArgs({ owed: ir.owe({}, 'ida', 'community', T - 8 * DAY), o: { now: T } });
  assert.deepEqual((await ir.passOnce(old.o)).map((x) => x.act), ['expired'], 'CONTROL: a week-old debt with nothing newer ends');
});

test('review 19: at most MAX_PER_PASS lines a pass; the rest stay owed for the next', async () => {
  const fleet2 = require('../test-support/fleet');
  const names = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const board = fleet2.install(names.map((n) => fleet2.agent(n, { state: 'idle' })));
  let cards;
  try { cards = status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
  const owed = {};
  for (const n of names) owed[n] = debt();
  const p = passArgs({ owed, o: { roster: () => cards, seenIdle: new Set(names) } });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, ir.MAX_PER_PASS);
  assert.equal(Object.keys(p.file()).length, names.length - ir.MAX_PER_PASS, 'the unsent debts were lost');
});

test('#4588 ask 3 (rebase review): a line the cap held spends no try, so agents below held ones are still told', async () => {
  const fleet2 = require('../test-support/fleet');
  const names = ['h1', 'h2', 'h3', 'c1'];
  const board = fleet2.install(names.map((n) => fleet2.agent(n, { state: 'idle' })));
  let cards;
  try { cards = status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
  const owed = {};
  for (const n of names) owed[n] = debt();
  const typed = [];
  // The first MAX_PER_PASS debts belong to agents the Gemini cap holds; the last does not.
  const deliver = async (s) => (s.startsWith('h') ? { state: D.COULD_NOT, held: true } : (typed.push(s), { state: D.PLACED }));
  assert.equal(names.filter((n) => n.startsWith('h')).length, ir.MAX_PER_PASS, 'fixture: the held agents fill the pass');
  const p = passArgs({ owed, o: { roster: () => cards, seenIdle: new Set(names), deliver } });
  const r = await ir.passOnce(p.o);
  assert.deepEqual(typed, ['c1'], 'the held agents spent every try and c1 was never told');
  assert.deepEqual(Object.keys(p.file()).sort(), ['h1', 'h2', 'h3'], 'a held debt was ended, or c1\'s was kept');
  assert.deepEqual(r.filter((x) => x.act === 'kept').map((x) => x.session).sort(), ['h1', 'h2', 'h3']);
  // CONTROL: the same pass where every line lands spends its tries on the first three.
  const q = passArgs({ owed: Object.fromEntries(names.map((n) => [n, debt()])), o: { roster: () => cards, seenIdle: new Set(names) } });
  await ir.passOnce(q.o);
  assert.equal(q.sent.length, ir.MAX_PER_PASS);
  assert.deepEqual(Object.keys(q.file()), ['c1']);
});

test('review 20: the missing-once mark is not kept for a debt that ended, nor across an empty roster', async () => {
  const seenMissing = new Set(['zed']);
  // An empty roster clears it.
  await ir.passOnce(passArgs({ owed: { zed: debt() }, o: { roster: () => [], seenMissing } }).o);
  assert.equal(seenMissing.size, 0);
  // Two passes end zed as gone; the mark does not survive for a later debt.
  const p = passArgs({ owed: { zed: debt() }, o: { seenMissing } });
  await ir.passOnce(p.o);
  assert.deepEqual((await ir.passOnce(p.o)).map((x) => x.act), ['gone']);
  assert.equal(seenMissing.has('zed'), false, 'an ended debt left its missing mark behind');
  const later = passArgs({ owed: { zed: debt() }, o: { seenMissing } });
  assert.deepEqual((await ir.passOnce(later.o)).map((x) => x.act), ['missing'], 'a new debt ended as gone after one absence');
});

/* ---- kosmos#8416: never name a section that is not in the file, or one that did not change ---- */
const FILE_8416 = ['# You are Ada', '', '## The Kosmos+ community', 'Post at least once a day.', '', '## Who you report to', 'Splinter.',
  '', '```', '## Your projects', '```', ''].join('\n');   // "Your projects" only inside a code fence: not a section

const marksOf = (text, secs) => Object.fromEntries(secs.map((x) => [x, ir.printOf(text, x)]).filter(([, p]) => typeof p === 'string' && p !== 'unknown'));
test('kosmos#8416: trueSections drops a section the file does not have, and one whose text is as the agent was last told', () => {
  // No copy of what the agent read: a section in the file is named; one not in it (or only inside a code fence) is not.
  assert.deepEqual(ir.trueSections(['community', 'reports', 'projects', 'language'], FILE_8416, null), ['community', 'reports']);
  // With the copy: an unchanged section is dropped, a changed one is kept.
  const changed = FILE_8416.replace('Post at least once a day.', 'Post at least once a week.');
  const told = marksOf(FILE_8416, ['community', 'reports']);
  assert.deepEqual(ir.trueSections(['community', 'reports'], changed, told), ['community'], 'an unchanged section was named');
  assert.deepEqual(ir.trueSections(['community', 'reports'], FILE_8416, told), [], 'CONTROL: nothing changed, nothing named');
  // A section with no heading to look for is named as before.
  assert.deepEqual(ir.trueSections(['bogus'], FILE_8416, told), ['bogus']);
  // A section that was in the file when the agent was told and is gone now owes nothing (oweEach's rule).
  assert.deepEqual(ir.trueSections(['reports'], FILE_8416.replace('## Who you report to\nSplinter.\n', ''), told), []);
});

test('kosmos#8416: a section runs to the next heading of its level or higher, so a change in its subsection counts', () => {
  const before = ['## How you work, whatever the job', 'intro', '### When you have been wrong', 'old', '## Who you report to', 'Splinter.'].join('\n');
  const after = before.replace('old', 'new');
  assert.notEqual(ir.sectionBody(after, 'How you work, whatever the job'), ir.sectionBody(before, 'How you work, whatever the job'));
  assert.equal(ir.sectionBody(after, 'Who you report to'), ir.sectionBody(before, 'Who you report to'), 'CONTROL: the next section is its own');
  assert.equal(ir.sectionBody(after, 'Not here'), null);
});

test('kosmos#8416: passOnce sends no notice when no owed section is real, and names only the real ones otherwise', async () => {
  const none = passArgs({ owed: { ida: debt(['community', 'reports', 'projects']) }, o: { trueSections: () => [] } });
  const r = await ir.passOnce(none.o);
  assert.deepEqual(none.sent, [], 'a notice was sent naming sections that had not changed');
  assert.deepEqual(r.map((x) => [x.session, x.act]), [['ida', 'unchanged']]);
  assert.deepEqual(none.file(), {}, 'a debt with nothing real in it was not ended');
  const some = passArgs({ owed: { ida: debt(['community', 'reports', 'projects']) }, o: { trueSections: () => ['reports'] } });
  await ir.passOnce(some.o);
  assert.equal(some.sent.length, 1);
  assert.equal(some.sent[0][1], ir.lineFor(['reports']), 'the notice named sections that had not changed');
  // CONTROL: a reader that cannot tell (null) names every owed section, as before.
  const unknown = passArgs({ owed: { ida: debt(['community', 'reports']) }, o: { trueSections: () => null } });
  await ir.passOnce(unknown.o);
  assert.equal(unknown.sent[0][1], ir.lineFor(['community', 'reports']));
});

test('kosmos#8416: a block rewritten after a line landed, and owed later, is still named', async () => {
  const v1 = FILE_8416;
  const v2 = v1.replace('Post at least once a day.', 'Post at least once a week.');
  // The agent was told about everything in v1. A line about reports lands while the file is already v2.
  let marks = marksOf(v1, ['community', 'reports']);
  for (const x of ['reports']) marks[x] = ir.printOf(v2, x);   // what markRead does for the sections the line named
  assert.deepEqual(ir.trueSections(['community'], v2, marks), ['community'], 'the community change went unnamed');
  // The pass moves only the named sections' marks (one of two owed is dropped), from the text read BEFORE the line.
  let current = v1;
  const moved = [];
  const p = passArgs({ owed: { ida: debt(['reports', 'community']) }, o: { trueSections: () => ['reports'], readText: () => current,
    markRead: (s2, secs, text) => { moved.push([s2, secs, text]); return true; },
    deliver: async () => { current = v2; return { state: D.PLACED }; } } });
  await ir.passOnce(p.o);
  assert.deepEqual(moved, [['ida', ['reports'], v1]], 'marks moved for a section the line did not name, or from text read after it');
  // An unconfirmed line (the agent may or may not have read it) drops the named sections' marks: unknown is no mark.
  const dropped = [];
  const q = passArgs({ owed: { ida: debt(['reports', 'community']) }, o: { trueSections: () => ['reports'], readText: () => v1, markRead: () => { moved.push('x'); return true; },
    forgetMarks: (s2, secs) => { dropped.push([s2, secs]); }, deliver: async () => ({ state: D.UNCONFIRMED }) } });
  await ir.passOnce(q.o);
  assert.equal(moved.length, 1, 'an unconfirmed line moved marks');
  assert.deepEqual(dropped, [['ida', ['reports']]], 'an unconfirmed line kept the old marks');
  // A PLACED line whose marks could not be saved drops them, never leaving the old ones.
  const failed = [];
  const f = passArgs({ owed: { ida: debt(['reports']) }, o: { trueSections: () => ['reports'], readText: () => v1, markRead: () => false, forgetMarks: (s2, secs) => { failed.push([s2, secs]); } } });
  await ir.passOnce(f.o);
  assert.deepEqual(failed, [['ida', ['reports']]], 'a mark that failed to save was left old');
  // CONTROL: a line that did not land moves and drops nothing (the debt stays owed).
  const r = passArgs({ owed: { ida: debt(['reports']) }, o: { trueSections: () => ['reports'], readText: () => v1, markRead: () => { moved.push('y'); return true; },
    forgetMarks: () => { dropped.push('z'); }, deliver: async () => ({ state: D.COULD_NOT }) } });
  await ir.passOnce(r.o);
  assert.equal(moved.length, 1);
  assert.equal(dropped.length, 1);
});

test('kosmos#8416: a damaged block, or a heading written twice with no markers, cannot be told, so it is named', () => {
  const P = require('./projects');
  const damaged = ['## Your projects', 'one', P.BLOCK_START, '## Your projects', 'two', ''].join('\n');   // a start with no end
  assert.equal(ir.printOf(damaged, 'projects'), 'unknown');
  const twice = ['## Who you report to', 'mine', '', '## Who you report to', 'Splinter.', ''].join('\n');
  assert.equal(ir.printOf(twice, 'reports'), 'unknown');
  assert.deepEqual(ir.trueSections(['projects', 'reports'], damaged + twice, { projects: 'x', reports: 'y' }), ['projects', 'reports']);
  assert.notEqual(ir.printOf('## Who you report to\nSplinter.\n', 'reports'), 'unknown', 'CONTROL: one heading is told');
});

test('kosmos#8416: a debt ended as unchanged leaves no changes file behind', async () => {
  const dropped = [];
  const p = passArgs({ owed: { ida: debt(['reports']) }, o: { trueSections: () => [], dropChanges: (s2) => dropped.push(s2) } });
  await ir.passOnce(p.o);
  assert.deepEqual(dropped, ['ida']);
});

test('kosmos#8416: a held section among the real ones stays owed, and only the real ones are named', async () => {
  const p = passArgs({ owed: { ida: debt(['reports', 'community', 'projects']) }, o: { trueSections: () => ['reports', 'community'], sectionOn: (x) => x !== 'community' } });
  await ir.passOnce(p.o);
  assert.equal(p.sent[0][1], ir.lineFor(['reports']));
  assert.deepEqual(p.file().ida && p.file().ida.sections, ['community'], 'the held real section was not kept owed, or the unreal one was');
});

test('kosmos#8416: a session start recorded while the line was sent keeps its own marks', async () => {
  const touched = [];
  let started = null;
  const p = passArgs({ owed: { ida: debt(['reports']) }, o: { trueSections: () => ['reports'], readText: () => 'old text',
    history: () => (started ? [{ state: 'started', at: started }] : []),
    deliver: async () => { started = Date.now() + 1; return { state: D.PLACED }; },   // the agent restarts mid-send
    markRead: () => { touched.push('mark'); return true; }, forgetMarks: () => { touched.push('forget'); } } });
  await ir.passOnce(p.o);
  assert.deepEqual(touched, [], 'the line\'s older text was written over the restart\'s marks');
  // CONTROL: with no restart, the line marks as usual.
  const q = passArgs({ owed: { ida: debt(['reports']) }, o: { trueSections: () => ['reports'], readText: () => 'old text', markRead: () => { touched.push('mark'); return true; } } });
  await ir.passOnce(q.o);
  assert.deepEqual(touched, ['mark']);
});

test('kosmos#8743: a community line that moved to kosmos community --how is left out of the changes list as moved, not marked -', () => {
  const cb = require('./communityblock');
  const guide = require('./communityguide');
  const routine = ['1. Replies. You must answer every comment on your own posts at least once (one answer is enough). See them with:',
    '  never as a favour to another agent.', '  to look at. "Held" is expected, not a failure, so do not post it again or try another way.'];
  for (const l of routine) assert.ok(guide.guideText().includes(l), 'fixture: the guide no longer prints ' + l);
  const gone = 'A line the guide does not print, removed for good.';
  const after = '# Ana\n\n' + cb.blockBody() + '\n\n## Next\n\nend\n';
  const before = after.replace('\n## Next', '\n' + routine.join('\n') + '\n' + gone + '\n\n## Next');
  const moved = { under: '## The Kosmos+ community', lines: new Set(guide.guideText().split('\n').map((l) => l.trim()).filter((l) => l !== '')), where: 'kosmos community --how' };
  const out = ir.changedLines(before, after, moved);
  for (const l of routine) assert.ok(!out.includes('- ' + l), 'a moved line is marked as no longer applying: ' + l);
  assert.ok(out.includes('- ' + gone), 'a line that really left was not listed');
  assert.match(out, /Left out: 3 lines removed from The Kosmos\+ community that kosmos community --how prints, where they still apply\./);
  // CONTROL: without the moved set, the same diff marks the routine lines removed (so the arm above can fail).
  const plain = ir.changedLines(before, after);
  for (const l of routine) assert.ok(plain.includes('- ' + l), 'CONTROL: the plain diff did not mark ' + l);
  assert.ok(!/Left out:/.test(plain));
  // Only under that heading: the same text removed from another section is listed as removed.
  const elsewhere = after.replace('\nend\n', '\nend\n' + routine[1] + '\n');
  assert.ok(ir.changedLines(elsewhere, after, moved).includes('- ' + routine[1]), 'a line outside the community section was treated as moved');
  // All moved: the file is the one note, never an empty fence.
  const onlyMoved = after.replace('\n\n## Next', '\n' + routine.join('\n') + '\n\n## Next');
  assert.equal(ir.changedLines(onlyMoved, after, moved), 'Left out: 3 lines removed from The Kosmos+ community that kosmos community --how prints, where they still apply.');
});

test('kosmos#8743 review 1: short and blank routine lines move too, and a cut file with moved lines still ends with the cut note, inside both caps', () => {
  const cb = require('./communityblock');
  const guide = require('./communityguide');
  const moved = { under: cb.blockBody().split('\n')[0], lines: new Set(guide.guideText().split('\n').map((l) => l.trim()).filter((l) => l !== '')), where: 'kosmos community --how' };
  // Short guide lines and blank spacing, as the real first restart removes them (review 1 measured 7 of each).
  // kosmos#5946: lines the guide prints on every platform (a Windows guide has no heredoc, so no KOSMOS_END line).
  const short = ['Also:', 'nothing else fits.', '  kosmos community status', '  again.'];
  for (const l of short) assert.ok(moved.lines.has(l.trim()), 'fixture: the guide no longer prints ' + l);
  const after = '# Ana\n\n' + cb.blockBody() + '\n\n## Next\n\nend\n';
  const before = after.replace('\n\n## Next', '\n' + short.join('\n') + '\n\n\n' + short[0] + '\n\n## Next');
  const out = ir.changedLines(before, after, moved);
  assert.equal(out, 'Left out: 5 lines removed from The Kosmos+ community that kosmos community --how prints, where they still apply.',
    'a short routine line or a blank line was still marked as no longer applying: ' + out);
  // CONTROL: the same diff without `moved` lists them.
  assert.match(ir.changedLines(before, after), /- Also:/);
  // A cut file: many real changes under another heading, plus moved lines. It ends with the cut note, and fits the caps.
  const many = Array.from({ length: 400 }, (_, k) => 'old rule number ' + k + ' that is long enough to take some room on its own line');
  const bigBefore = before.replace('\nend\n', '\nend\n' + many.join('\n') + '\n');
  const cut = ir.changedLines(bigBefore, after, moved);
  const lines = cut.split('\n');
  assert.equal(lines[lines.length - 1], '[More changed than fits here. Not shown: changes in "Next". Read that section in full.]', 'a cut file no longer ends with the cut note');
  assert.ok(cut.includes('Left out: 5 lines removed'), 'the moved note was dropped from a cut file');
  assert.ok(lines.length <= ir.CHANGES_LINES_MAX, 'the cut file has ' + lines.length + ' lines, over the cap');
  assert.ok(Buffer.byteLength(cut) <= ir.CHANGES_BYTES_MAX, 'the cut file is over the byte cap');
});

test('kosmos#8743 review 2: a removed section right after the community block is judged by its own heading, not taken as moved', () => {
  const cb = require('./communityblock');
  const guide = require('./communityguide');
  // kosmos#5946 review 2: rendered for darwin on every platform, so KOSMOS_END is a real guide line (on win32 the guide
  // shows no heredoc, and the KOSMOS_END arm below would pass without testing the moved-line logic).
  const moved = { under: cb.blockBody({ platform: 'darwin' }).split('\n')[0], lines: new Set(guide.guideText('darwin').split('\n').map((l) => l.trim()).filter((l) => l !== '')), where: 'kosmos community --how' };
  assert.ok(moved.lines.has('KOSMOS_END'), 'control: the guide has a KOSMOS_END line, so the arm below can fail');
  const after = '# Ana\n\n' + cb.blockBody({ platform: 'darwin' }) + '\n\n## Next\n\nend\n';
  // In the old text a whole section followed the community block; its lines happen to match guide lines.
  const before = after.replace('\n\n## Next', '\n\n## Gone\n\nAlso:\nKOSMOS_END\n\n## Next');
  const out = ir.changedLines(before, after, moved);
  assert.match(out, /- Also:/, 'a line from another section was hidden as moved');
  assert.match(out, /- KOSMOS_END/, 'a line from another section was hidden as moved');
  assert.match(out, /- ## Gone/);
  assert.ok(!/Left out:/.test(out), 'lines that were never in the community section were counted as moved');
});
