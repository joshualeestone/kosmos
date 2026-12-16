'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// Sandbox every root BEFORE any require.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-swarm-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const swarm = require('./swarm');
const projects = require('./projects');
const store = require('./store');
const chat = require('./chat');
const fleet = require('../test-support/fleet');

test.after(() => { try { fleet.restore(); } catch { /* ok */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

/* ---- settings ---------------------------------------------------------------- */

test('#3564 createProblem: Claude only, 2-10 helpers, a daily limit required', () => {
  assert.equal(swarm.createProblem({ provider: 'anthropic', maxHelpers: 3, dailyTokenLimit: 1000 }), null);
  assert.equal(swarm.createProblem({ dailyTokenLimit: 1000 }), null, 'no provider means Claude, and no count means the default');
  assert.match(swarm.createProblem({ provider: 'openai', dailyTokenLimit: 1000 }), /Claude/);
  for (const n of [1, 11, 2.5, '3']) assert.match(swarm.createProblem({ maxHelpers: n, dailyTokenLimit: 1000 }), /2 to 10/, String(n));
  for (const n of [2, 10]) assert.equal(swarm.createProblem({ maxHelpers: n, dailyTokenLimit: 1000 }), null, 'CONTROL: ' + n);
  for (const lim of [undefined, 0, -5, 1.5, '1000']) assert.match(swarm.createProblem({ dailyTokenLimit: lim }), /daily token limit/, String(lim));
});

test('#3564 settings: born active with the default count; a patch is checked key by key; switching on clears the reason', () => {
  const born = swarm.birthProfile({ dailyTokenLimit: 5000 });
  assert.equal(born.kind, 'swarm');
  assert.deepEqual(swarm.settingsOf(born), { maxHelpers: swarm.DEFAULT_HELPERS, dailyTokenLimit: 5000, dailyAllowancePct: null, active: true, pausedBecause: null, pausedAt: null, pausedAtLimit: null, limitOverrideDay: null });
  assert.equal(swarm.settingsOf({ role: 'pm' }), null, 'an ordinary agent has no swarm settings');
  for (const bad of [null, [], {}, { maxHelpers: 11 }, { dailyTokenLimit: 0 }, { active: 'no' }, { other: 1 }]) {
    assert.ok(swarm.patchProblem(bad), JSON.stringify(bad) + ' was accepted');
  }
  const off = swarm.applyPatch(born, { active: false });
  assert.equal(off.active, false);
  assert.equal(off.pausedBecause, 'person');
  assert.ok(off.pausedAt);
  const on = swarm.applyPatch({ ...born, swarm: off }, { active: true });
  assert.deepEqual([on.active, on.pausedBecause, on.pausedAt], [true, null, null]);
  assert.deepEqual(swarm.applyPatch(born, { maxHelpers: 7 }).maxHelpers, 7);
});

test('#3564 the lead\'s block names its own N, isolation, claims and one voice', () => {
  const flat = swarm.blockBody(6).replace(/\s+/g, ' ');
  assert.match(flat, /at most 6 at once/);
  assert.match(flat, /isolation set to "worktree"/);
  assert.match(flat, /exactly one part/);
  assert.match(flat, /Only you speak: helpers never post in a room/);
  assert.doesNotMatch(flat, /Kosmos tells you that you are paused/, 'the block relies on a pause message nothing ever sends');
  assert.ok(projects.ALL_MARKERS().includes(swarm.START) && projects.ALL_MARKERS().includes(swarm.END), 'the markers are not registered');
});

test('#3564 switching a swarm back on overrides the limit only for a pause from TODAY; yesterday\'s leftover pause gives no free day', () => {
  const base = swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 }));
  const NOW9 = new Date(2026, 8, 25, 0, 5, 0).getTime();              // 00:05, before the sweep lifted it
  const yesterdayPause = { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(base, 'limit', new Date(2026, 8, 24, 22, 0, 0).getTime()) };
  const on1 = swarm.applyPatch(yesterdayPause, { active: true }, NOW9);
  assert.equal(on1.active, true);
  assert.equal(on1.limitOverrideDay, null, 'a pause from yesterday gave today a limit override');
  const todayPause = { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(base, 'limit', new Date(2026, 8, 25, 0, 1, 0).getTime()) };
  const on2 = swarm.applyPatch(todayPause, { active: true }, NOW9);
  assert.ok(on2.limitOverrideDay, 'CONTROL: switching on after today\'s limit pause holds for today');
});

test('#3564 a NEW limit holds as soon as it is set: switching on with a new limit, or changing it later, gives no override', () => {
  const base = swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 }));
  const NOW9 = new Date(2026, 8, 25, 12, 0, 0).getTime();
  const pausedNow = { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(base, 'limit', NOW9 - 60000) };
  const same = swarm.applyPatch(pausedNow, { active: true, dailyTokenLimit: 1000 }, NOW9);
  assert.ok(same.limitOverrideDay, 'CONTROL: on again with the same limit holds for today');
  const raised = swarm.applyPatch(pausedNow, { active: true, dailyTokenLimit: 5000 }, NOW9);
  assert.equal(raised.active, true);
  assert.equal(raised.limitOverrideDay, null, 'switching on with a new limit turned the limit off for today');
  const later = swarm.applyPatch({ ...pausedNow, swarm: same }, { dailyTokenLimit: 800 }, NOW9);
  assert.equal(later.limitOverrideDay, null, 'lowering the limit after an override left it off for today');
  // The same raise in two requests, the natural order in a screen: limit first, then on.
  const raisedFirst = swarm.applyPatch(pausedNow, { dailyTokenLimit: 5000 }, NOW9);
  assert.equal(raisedFirst.active, false, 'CONTROL: raising the limit alone does not switch it on');
  const thenOn = swarm.applyPatch({ ...pausedNow, swarm: raisedFirst }, { active: true }, NOW9);
  assert.equal(thenOn.active, true);
  assert.equal(thenOn.limitOverrideDay, null, 'a limit raised in one request and switched on in the next was not enforced today');
});

/* ---- the meter ----------------------------------------------------------------- */

const NOW = new Date(2026, 8, 24, 15, 0, 0).getTime();   // 15:00 local
const today = (h, m = 0) => new Date(2026, 8, 24, h, m, 0).toISOString();
const yesterday = new Date(2026, 8, 23, 23, 0, 0).toISOString();
const asst = (at, usage, stop) => JSON.stringify({ type: 'assistant', timestamp: at, message: { role: 'assistant', stop_reason: stop || null, usage } });
const U = (i, o, cw, cr) => ({ input_tokens: i, output_tokens: o, cache_creation_input_tokens: cw || 0, cache_read_input_tokens: cr || 0 });

function transcripts(dirName, files) {
  const dir = path.join(SANDBOX, 'proj', dirName);
  for (const [rel, lines, mtime] of files) {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, lines.join('\n') + '\n');
    if (mtime) fs.utimesSync(f, new Date(mtime), new Date(mtime));
  }
  return dir;
}

test('#3564 meter: today\'s lead + helper tokens (all four counts), yesterday left out, working helpers counted honestly', () => {
  swarm.resetForTests();
  const dir = transcripts('m1', [
    ['sess1.jsonl', [asst(yesterday, U(1000, 1000)), asst(today(9), U(10, 20, 30, 40), 'end_turn')], NOW - 60000],
    // A finished helper, a working one, and one that stopped moving 11 minutes ago without finishing.
    ['sess1/subagents/agent-done.jsonl', [asst(today(10), U(100, 100), 'end_turn')], NOW - 60000],
    ['sess1/subagents/agent-busy.jsonl', [asst(today(14, 59), U(5, 5), 'tool_use')], NOW - 30000],
    ['sess1/subagents/agent-dead.jsonl', [asst(today(14, 40), U(1, 1), 'tool_use')], NOW - 11 * 60000],
    // An earlier session today (a Fresh start) still counts toward today.
    ['sess0.jsonl', [asst(today(8), U(50, 50), 'end_turn')], NOW - 7 * 3600000],
  ]);
  const m = swarm.meter(path.join(dir, 'sess1.jsonl'), NOW);
  assert.equal(m.leadTokens, 100 + 100, 'lead: 10+20+30+40 today in sess1, and 50+50 in sess0; yesterday excluded');
  assert.equal(m.helperTokens, 200 + 10 + 2);
  assert.equal(m.tokensToday, m.leadTokens + m.helperTokens);
  assert.equal(m.activeHelpers, 1, 'only the helper that is unfinished AND moving is working');
  assert.equal(m.complete, true, 'every file was read to its end');
  assert.deepEqual(swarm.meter(null, NOW), { tokensToday: 0, leadTokens: 0, helperTokens: 0, activeHelpers: 0, complete: false });
});

test('#3564 meter: a helper stopped by "stop all agents" is not working, though it never wrote end_turn; a busy one still is', () => {
  swarm.resetForTests();
  // The shape measured on Claude Code 2.1.282 (2026-09-25): the stopped helper's file ends with this user line.
  const stoppedLine = JSON.stringify({ type: 'user', timestamp: today(14, 59), message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } });
  const dir = transcripts('stop', [
    ['s.jsonl', [asst(today(9), U(1, 1), 'end_turn')], NOW - 60000],
    ['s/subagents/agent-stopped.jsonl', [asst(today(14, 58), U(5, 5), 'tool_use'), stoppedLine], NOW - 20000],
    ['s/subagents/agent-busy.jsonl', [asst(today(14, 59), U(5, 5), 'tool_use')], NOW - 20000],
  ]);
  const m = swarm.meter(path.join(dir, 's.jsonl'), NOW);
  assert.equal(m.activeHelpers, 1, 'a stopped helper was still counted as working, or the busy one was not');
  assert.equal(m.helperTokens, 20, 'CONTROL: the stopped helper\'s spend still counts toward today');
});

test('#3564 meter: a transcript several read-chunks long, full of multi-byte text, is counted exactly', () => {
  swarm.resetForTests();
  // Each line carries 3-byte characters, so chunk edges fall inside characters as well as inside lines.
  const pad = '\u2603'.repeat(2000);
  const line = (i) => JSON.stringify({ type: 'assistant', timestamp: today(9), message: { id: 'msg_' + i, role: 'assistant', stop_reason: 'tool_use', usage: U(1, 0), content: [{ type: 'text', text: pad }] } });
  const n = Math.ceil((2.5 * swarm.READ_CHUNK_BYTES) / line(0).length);
  const lines = [];
  for (let i = 0; i < n; i += 1) lines.push(line(i));
  const dir = transcripts('big', [['s.jsonl', lines, NOW - 60000]]);
  assert.ok(fs.statSync(path.join(dir, 's.jsonl')).size > 2 * swarm.READ_CHUNK_BYTES, 'CONTROL: the file spans more than two chunks');
  assert.equal(swarm.meter(path.join(dir, 's.jsonl'), NOW).leadTokens, n, 'a line was lost or double-counted across a chunk edge');
});

test('#3564 meter: helpers of a session untouched for over a day before today are not listed; one written today still counts', () => {
  swarm.resetForTests();
  const old = new Date(2026, 8, 22, 12, 0, 0).getTime();
  const dir = transcripts('aged', [
    ['cur.jsonl', [asst(today(9), U(1, 1), 'end_turn')], NOW - 60000],
    ['ancient.jsonl', [asst(new Date(old).toISOString(), U(1, 1), 'end_turn')], old],
    // Written today under a day-old session: skipped anyway. That is the cost of not listing old sessions.
    ['ancient/subagents/agent-x.jsonl', [asst(today(14, 59), U(7, 0), 'tool_use')], NOW - 30000],
    ['cur/subagents/agent-y.jsonl', [asst(today(14, 59), U(5, 0), 'tool_use')], NOW - 30000],
  ]);
  const m = swarm.meter(path.join(dir, 'cur.jsonl'), NOW);
  assert.equal(m.helperTokens, 5, 'a day-old session\'s helpers were read');
  assert.equal(m.activeHelpers, 1, 'CONTROL: today\'s session\'s working helper is counted');
});

test('#3564 meter: one message counts ONCE, however many content-block lines carry its usage (measured 2.23x overcount)', () => {
  swarm.resetForTests();
  const line = (id, stop) => JSON.stringify({ type: 'assistant', timestamp: today(9), message: { id, role: 'assistant', stop_reason: stop || null, usage: U(100, 0) } });
  const dir = transcripts('dup', [['s.jsonl', [line('msg_1', 'tool_use'), line('msg_1', 'tool_use'), line('msg_1', 'tool_use'), line('msg_2', 'end_turn')], NOW - 60000]]);
  assert.equal(swarm.meter(path.join(dir, 's.jsonl'), NOW).leadTokens, 200, 'a message was counted once per content block');
});

test('#3564 meter: reads grow incrementally and stay exact, including a line cut in half at the read point', () => {
  swarm.resetForTests();
  const line = (id, n) => JSON.stringify({ type: 'assistant', timestamp: today(9), message: { id, role: 'assistant', stop_reason: 'tool_use', usage: U(n, 0) } });
  const dir = transcripts('inc', [['s.jsonl', [line('a', 10)], NOW - 60000]]);
  const f = path.join(dir, 's.jsonl');
  assert.equal(swarm.meter(f, NOW).leadTokens, 10);
  const next = line('b', 20);
  fs.appendFileSync(f, next.slice(0, 25));            // half a line
  assert.equal(swarm.meter(f, NOW).leadTokens, 10, 'half a line was counted');
  fs.appendFileSync(f, next.slice(25) + '\n' + line('a', 10) + '\n' + line('c', 5) + '\n');
  assert.equal(swarm.meter(f, NOW).leadTokens, 35, 'the rest of the line, a repeated id and a new one: 10 + 20 + 5');
  fs.writeFileSync(f, line('z', 7) + '\n');           // rewritten shorter: read from the start
  assert.equal(swarm.meter(f, NOW).leadTokens, 7);
});

test('#3564 cardField: null for an ordinary agent; for a swarm, settings + meter + the real ratio', () => {
  swarm.resetForTests();
  let resolved = 0;
  assert.equal(swarm.cardField({ role: 'pm' }, () => { resolved += 1; return null; }, NOW), null);
  assert.equal(resolved, 0, 'an ordinary agent paid for resolving its transcript');
  const dir = transcripts('m2', [
    ['s.jsonl', [asst(today(9), U(100, 0), 'end_turn')], NOW - 60000],
    ['s/subagents/agent-a.jsonl', [asst(today(9), U(170, 0), 'end_turn')], NOW - 60000],
  ]);
  const f = swarm.cardField(swarm.birthProfile({ maxHelpers: 4, dailyTokenLimit: 9999 }), () => path.join(dir, 's.jsonl'), NOW);
  assert.deepEqual(f, { metered: true, maxHelpers: 4, activeHelpers: 0, tokensToday: 270, dailyTokenLimit: 9999, dailyAllowancePct: null, allowanceCalibrated: false, tokensPerPoint: null, active: true, pausedBecause: null, helperTokenRatio: 2.7 });
  const none = swarm.cardField(swarm.birthProfile({ maxHelpers: 4, dailyTokenLimit: 9999 }), () => null, NOW);
  assert.equal(none.metered, false, 'a swarm whose transcript was not found reads as measured');
  assert.equal(none.tokensToday, 0);
});

test('#3564 meter: a session in the lead\'s folder that another agent owns is not counted, nor its helpers; one it cannot place is', () => {
  swarm.resetForTests();
  const dir = transcripts('shared', [
    ['mine.jsonl', [asst(today(9), U(10, 0), 'end_turn')], NOW - 60000],
    ['theirs.jsonl', [asst(today(9), U(1000, 0), 'end_turn')], NOW - 60000],
    ['theirs/subagents/agent-t.jsonl', [asst(today(14, 59), U(500, 0), 'tool_use')], NOW - 30000],
    ['unknown.jsonl', [asst(today(9), U(3, 0), 'end_turn')], NOW - 60000],
  ]);
  const cur = path.join(dir, 'mine.jsonl');
  const asked = [];
  const owns = (f) => { asked.push(path.basename(f)); return f.endsWith('theirs.jsonl') ? false : f.endsWith('unknown.jsonl') ? null : true; };
  const m = swarm.meter(cur, NOW, owns);
  assert.equal(m.leadTokens, 13, 'another agent\'s session was counted, or one that cannot be placed was not');
  assert.equal(m.helperTokens, 0, 'another agent\'s helper was counted');
  assert.equal(m.activeHelpers, 0);
  assert.equal(asked.includes('mine.jsonl'), false, 'the lead\'s own current transcript is its own without asking');
  assert.equal(swarm.meter(cur, NOW).leadTokens, 1013, 'CONTROL: with no owner test, every session counts');
});

test('#3564 meter: two leads sharing one folder, metered back to back, each count only their own sessions', () => {
  swarm.resetForTests();
  // Lead A has an earlier session today (a0); lead B's only session is b. Each lead's CURRENT
  // file is never asked about, so a0 is the file whose answer differs between the two leads.
  const dir = transcripts('twolead', [
    ['a.jsonl', [asst(today(9), U(10, 0), 'end_turn')], NOW - 60000],
    ['a0.jsonl', [asst(today(8), U(5, 0), 'end_turn')], NOW - 3600000],
    ['b.jsonl', [asst(today(9), U(700, 0), 'end_turn')], NOW - 60000],
  ]);
  const a = path.join(dir, 'a.jsonl');
  const b = path.join(dir, 'b.jsonl');
  const ownsFor = (mine) => (f) => mine.includes(path.basename(f));
  assert.equal(swarm.meter(a, NOW, ownsFor(['a.jsonl', 'a0.jsonl'])).leadTokens, 15, 'CONTROL: lead A counts both its sessions');
  assert.equal(swarm.meter(b, NOW, ownsFor(['b.jsonl'])).leadTokens, 700, 'lead B was given lead A\'s cached answer about a file');
  assert.equal(swarm.meter(a, NOW, ownsFor(['a.jsonl', 'a0.jsonl'])).leadTokens, 15, 'lead A was given lead B\'s cached answer about a file');
});

test('#3564 meter: a session untouched for over a day is not asked about; a "cannot tell" answer is asked again only after a while', () => {
  swarm.resetForTests();
  const old = new Date(2026, 8, 20, 12, 0, 0).getTime();
  const dir = transcripts('asks', [
    ['cur.jsonl', [asst(today(9), U(1, 0), 'end_turn')], NOW - 60000],
    ['ancient.jsonl', [asst(new Date(old).toISOString(), U(1, 0), 'end_turn')], old],
    ['unplaced.jsonl', [asst(today(9), U(2, 0), 'end_turn')], NOW - 60000],
  ]);
  const asked = [];
  const owns = (f) => { asked.push(path.basename(f)); return null; };
  const cur = path.join(dir, 'cur.jsonl');
  assert.equal(swarm.meter(cur, NOW, owns).leadTokens, 3, 'CONTROL: the unplaced session still counts');
  assert.deepEqual(asked, ['unplaced.jsonl'], 'a session over a day old was asked about');
  swarm.meter(cur, NOW + 60000, owns);
  assert.deepEqual(asked, ['unplaced.jsonl'], 'a "cannot tell" answer was asked again a minute later');
  swarm.meter(cur, NOW + 6 * 60000, owns);
  assert.deepEqual(asked, ['unplaced.jsonl', 'unplaced.jsonl'], 'CONTROL: it is asked again after the retry time');
});

test('#3564 meter: one call reads at most its budget ACROSS all files, not per file', () => {
  swarm.resetForTests({ perCallBytes: 500 });
  const line = (id) => JSON.stringify({ type: 'assistant', timestamp: today(9), message: { id, role: 'assistant', stop_reason: 'end_turn', usage: U(1, 0), content: [{ type: 'text', text: 'y'.repeat(100) }] } });
  const lines = (p) => { const out = []; for (let i = 0; i < 4; i += 1) out.push(line(p + i)); return out; };
  const dir = transcripts('budget', [
    ['s.jsonl', lines('s'), NOW - 60000],
    ['s/subagents/agent-1.jsonl', lines('h'), NOW - 60000],
    ['t.jsonl', lines('t'), NOW - 60000],
  ]);
  const total = ['s.jsonl', 's/subagents/agent-1.jsonl', 't.jsonl'].reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  assert.ok(total > 3 * 500, 'CONTROL: the files together need several calls');
  const first = swarm.meter(path.join(dir, 's.jsonl'), NOW);
  assert.equal(first.complete, false);
  assert.ok(line('x').length < 500 && 2 * line('x').length > 500, 'CONTROL: one line fits the budget, two do not');
  assert.ok(first.tokensToday <= 1, 'one call read past its budget: ' + first.tokensToday + ' messages');
  let m = first;
  for (let i = 0; i < 50 && !m.complete; i += 1) m = swarm.meter(path.join(dir, 's.jsonl'), NOW);
  assert.equal(m.tokensToday, 12, 'CONTROL: it catches up to every message');
  swarm.resetForTests();
});

test('#3564 meter: on a new day the read goes on from where it got to, not from the start', () => {
  swarm.resetForTests({ perCallBytes: 500 });
  const at = (d, h) => new Date(2026, 8, d, h, 0, 0).toISOString();
  const line = (id, when) => JSON.stringify({ type: 'assistant', timestamp: when, message: { id, role: 'assistant', stop_reason: 'end_turn', usage: U(1, 0), content: [{ type: 'text', text: 'z'.repeat(100) }] } });
  const lines = [];
  for (let i = 0; i < 6; i += 1) lines.push(line('d' + i, at(24, 9)));
  const f = path.join(transcripts('newday', [['s.jsonl', lines, NOW - 60000]]), 's.jsonl');
  let m = swarm.meter(f, NOW);
  for (let i = 0; i < 50 && !m.complete; i += 1) m = swarm.meter(f, NOW);
  assert.equal(m.tokensToday, 6, 'CONTROL: day one read to the end');
  const DAY2 = new Date(2026, 8, 25, 10, 0, 0).getTime();
  fs.appendFileSync(f, line('n1', at(25, 9)) + '\n');
  fs.utimesSync(f, new Date(DAY2 - 60000), new Date(DAY2 - 60000));
  const next = swarm.meter(f, DAY2);
  assert.equal(next.complete, true, 'the new day read the file again from the start');
  assert.equal(next.tokensToday, 1, 'only the new day\'s line counts');
  swarm.resetForTests();
});

test('#3564 meter: a file larger than one call reads catches up over polls, and says it is not complete until it has', () => {
  swarm.resetForTests({ perCallBytes: 256 });
  const line = (id) => JSON.stringify({ type: 'assistant', timestamp: today(9), message: { id, role: 'assistant', stop_reason: 'tool_use', usage: U(1, 0), content: [{ type: 'text', text: 'x'.repeat(100) }] } });
  const lines = [];
  for (let i = 0; i < 10; i += 1) lines.push(line('m' + i));
  const f = path.join(transcripts('slow', [['s.jsonl', lines, NOW - 60000]]), 's.jsonl');
  const first = swarm.meter(f, NOW);
  assert.equal(first.complete, false, 'a partly read file was reported complete');
  assert.ok(first.leadTokens < 10, 'CONTROL: the first call really read only part of it');
  let m = first;
  for (let i = 0; i < 50 && !m.complete; i += 1) m = swarm.meter(f, NOW);
  assert.equal(m.complete, true);
  assert.equal(m.leadTokens, 10);
  swarm.resetForTests();
});

/* ---- the daily limit --------------------------------------------------------------- */

function deps(profiles) {
  const calls = { writes: [], interrupts: [], stops: [], says: [], order: [] };
  return {
    calls,
    readProfile: (n) => profiles[n],
    writeProfile: (n, patch) => { calls.writes.push([n, patch]); profiles[n] = { ...profiles[n], ...patch }; },
    interrupt: (n) => { calls.interrupts.push(n); calls.order.push('escape'); return { ok: true }; },
    stopHelpers: (n) => { calls.stops.push(n); calls.order.push('chord'); return { ok: true }; },
    say: (n, text) => { calls.says.push([n, text]); },
  };
}
const card = (name, tokensToday) => ({ name, tokensToday });   // a sweep row, not a board card (sweepRows derives these)

test('#3564 sweep: a swarm paused at its limit has all its helpers stopped too (one Escape does not); one under it is left alone', () => {
  const profiles = { over: swarm.birthProfile({ dailyTokenLimit: 1000 }), under: swarm.birthProfile({ dailyTokenLimit: 1000 }) };
  const d = deps(profiles);
  const did = swarm.sweepOnce([card('over', 1000), card('under', 999)], d, NOW);
  assert.deepEqual(d.calls.stops, ['over'], 'the helpers of a swarm paused at its limit were left running');
  assert.deepEqual(d.calls.order, ['chord', 'escape'], 'an Escape just before the stop chord swallows it (measured): the chord goes first');
  assert.deepEqual(did.map((x) => [x.name, x.stopped]), [['over', true]]);
});

test('#3564 sweep: at the limit it pauses itself, interrupts, and says so in its DM; below the limit nothing happens', () => {
  const profiles = { big: swarm.birthProfile({ dailyTokenLimit: 1000 }), small: swarm.birthProfile({ dailyTokenLimit: 1000 }) };
  const d = deps(profiles);
  const did = swarm.sweepOnce([card('big', 1000), card('small', 999)], d, NOW);
  assert.deepEqual(did.map((x) => [x.name, x.action]), [['big', 'paused']]);
  assert.equal(swarm.settingsOf(profiles.big).pausedBecause, 'limit');
  assert.equal(swarm.settingsOf(profiles.big).active, false);
  assert.deepEqual(d.calls.interrupts, ['big']);
  assert.match(d.calls.says[0][1], /paused myself at today's token limit \(1000 tokens\)/);
  assert.equal(swarm.settingsOf(profiles.small).active, true, 'CONTROL: under the limit it keeps running');
  // Already paused: a second pass does nothing more.
  assert.equal(swarm.sweepOnce([card('big', 5000)], d, NOW).length, 0);
});

test('#3564 sweep: switched back on by the person over its limit, it is NOT re-paused that day; the next day the limit applies again', () => {
  const limited = { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 })), 'limit', NOW - 3600000) };
  const on = swarm.applyPatch(limited, { active: true }, NOW);
  const profiles = { over: { ...limited, swarm: on } };
  const d = deps(profiles);
  assert.equal(swarm.sweepOnce([card('over', 5000)], d, NOW).length, 0, 'the person switched it on and the sweep paused it again');
  assert.equal(d.calls.interrupts.length, 0);
  // CONTROL: the next day, over its (new day's) limit, it pauses again.
  const tomorrow = NOW + 24 * 3600000;
  assert.deepEqual(swarm.sweepOnce([card('over', 5000)], deps(profiles), tomorrow).map((x) => x.action), ['paused']);
});

test('#3564 sweep: a LIMIT pause lifts on the next day; a person\'s pause or Stop now never lifts by itself', () => {
  const earlier = new Date(2026, 8, 23, 18, 0, 0).getTime();
  const mk = (because) => ({ ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 })), because, earlier) });
  const profiles = { lim: mk('limit'), per: mk('person'), stp: mk('stopped') };
  profiles.per.swarm.pausedBecause = 'person';
  const d = deps(profiles);
  const did = swarm.sweepOnce([card('lim', 0), card('per', 0), card('stp', 0)], d, NOW);
  assert.deepEqual(did.map((x) => [x.name, x.action]), [['lim', 'resumed']]);
  assert.equal(swarm.settingsOf(profiles.lim).active, true);
  assert.equal(swarm.settingsOf(profiles.per).active, false);
  assert.equal(swarm.settingsOf(profiles.stp).active, false);
  // CONTROL: a limit pause from EARLIER TODAY does not lift yet.
  const fresh = { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 })), 'limit', NOW - 3600000) };
  assert.equal(swarm.sweepOnce([card('fresh', 0)], deps({ fresh }), NOW).length, 0);
});

/* ---- paused means nothing is typed; Stop now sends Escape ---------------------------- */

function withFleet(specs, fn) {
  const board = fleet.install(specs);
  try { return fn(board); } finally { board.restore(); }
}
function armTmux() {
  const calls = [];
  const fn = (args) => { calls.push(args); return { ran: true, spawnFailed: false, status: 0, out: '', err: '' }; };
  fn.calls = calls;
  chat.setRunner(fn);
  chat.setDryRun(false);
  return fn;
}

test('kosmos#11295: a running swarm that refuses a direct message as paused says so on `kosmos agent list`', () => {
  const { rosterRow, agentLines } = require('./clilists');
  const set = swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 }));
  const look = (settings) => {
    store.writeProfile('lead', { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: settings });
    return withFleet([fleet.agent('lead', { state: 'idle' })], (board) => {
      const c = board.agents.find((a) => a.sessionName === 'lead');
      armTmux();
      const v = chat.deliver('lead', 'build the thing', board.agents);
      const row = rosterRow(JSON.parse(JSON.stringify(c)));   // a plain copy, as the route reads it from the status body
      return { refused: v.pausedSwarm === true, paused: row.paused, line: agentLines([row]).lines.slice(1).join('\n') };
    });
  };
  try {
    for (const because of swarm.PAUSED_BECAUSE) {
      const r = look({ ...swarm.pausedFor(set, because), pausedBecause: because });
      assert.equal(r.refused, true, because + ': the message was not refused as paused');
      assert.equal(r.paused, because, because + ': the list does not know this reason');
      assert.match(r.line, /^ {2}paused, so a direct message to it is refused: /, because + ': the list does not say so');
    }
    const on = look({ ...set, active: true });   // CONTROL
    assert.equal(on.refused, false);
    assert.equal(on.line, '');
  } finally { store.writeProfile('lead', null); chat.setRunner(null); }
});

test('#3564 a PAUSED swarm is typed at NOT AT ALL; an active one and a looking-after command get past the gate', () => {
  store.writeProfile('lead', { ...swarm.birthProfile({ dailyTokenLimit: 1000 }), swarm: swarm.pausedFor(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000 })), 'limit') });
  try {
    withFleet([fleet.agent('lead', { state: 'idle' })], (board) => {
      const c = board.agents.find((a) => a.sessionName === 'lead');
      assert.ok(c && c.swarm && c.swarm.active === false, 'CONTROL: the card carries the paused swarm');
      const tmux = armTmux();
      const v = chat.deliver('lead', 'build the thing', board.agents);
      assert.equal(v.state, chat.DELIVERY.COULD_NOT);
      assert.match(v.because, /paused itself at today's token limit/);
      assert.equal(tmux.calls.length, 0, 'something was sent to a paused swarm');
      // A path is not a command: it stays paused.
      assert.equal(chat.deliver('lead', '/Users/x/file.txt please fix this', board.agents).state, chat.DELIVERY.COULD_NOT);
      assert.equal(tmux.calls.length, 0, 'a message starting with a path got past the pause');
      // Work, even as a slash command, stays paused.
      for (const cmd of ['/pplan build it', '/make-it-so', '/plugin:tidy now', '/clear\nnow build the whole feature', '/compact\r\nwrite the code']) {
        const before = tmux.calls.length;
        assert.equal(chat.deliver('lead', cmd, board.agents).state, chat.DELIVERY.COULD_NOT, `${cmd} reached a paused swarm`);
        assert.equal(tmux.calls.length, before, `${cmd} was typed at a paused swarm`);
      }
      for (const cmd of ['/compact', '/clear', '/cost', '/context', '/status', '/compact keep the plan']) {
        const before = tmux.calls.length;
        const v = chat.deliver('lead', cmd, board.agents);
        assert.ok(tmux.calls.length > before || v.because !== require('./swarm').pausedSentence('lead', 'limit'), `${cmd} was refused as paused`);
        assert.doesNotMatch(String(v.because || ''), /paused/, `${cmd} was refused as paused`);
      }
    });
    store.writeProfile('lead', { swarm: { ...swarm.settingsOf(store.readProfile('lead')), active: true, pausedBecause: null } });
    withFleet([fleet.agent('lead', { state: 'idle' })], (board) => {
      const tmux = armTmux();
      chat.deliver('lead', 'build the thing', board.agents);
      assert.ok(tmux.calls.length > 0, 'CONTROL: an active swarm is not refused at the gate');
    });
  } finally { chat.setRunner(null); }
});

test('#3564 interrupt: Escape to our pane, through the same gate as deliver; a stranger\'s pane gets nothing', () => {
  try {
    withFleet([fleet.agent('lead2', { state: 'idle' }), fleet.stranger('other', { state: 'idle' })], (board) => {
      const tmux = armTmux();
      assert.deepEqual(chat.interrupt('lead2', board.agents), { ok: true });
      const sends = tmux.calls.filter((a) => a[0] === 'send-keys');
      assert.equal(sends.length, 1);
      assert.equal(sends[0][sends[0].length - 1], 'Escape');
      const before = tmux.calls.length;
      const r = chat.interrupt('other', board.agents);
      assert.equal(r.ok, false);
      assert.equal(tmux.calls.length, before, 'a stranger\'s pane was sent a key');
    });
  } finally { chat.setRunner(null); }
});

test('#3564 Stop now sends NO key to an agent reached by channel (Windows); an ordinary one gets them', () => {
  try {
    withFleet([fleet.agent('winlead', { state: 'idle' }), fleet.agent('maclead', { state: 'idle' })], (board) => {
      const win = board.agents.find((a) => a.sessionName === 'winlead');
      win.reachedByChannel = true;
      const tmux = armTmux();
      const i = chat.interrupt('winlead', board.agents);
      const h = chat.stopHelpers('winlead', board.agents);
      assert.equal(i.ok, false);
      assert.equal(h.ok, false);
      assert.match(i.because, /Windows/);
      assert.equal(tmux.calls.filter((a) => a[0] === 'send-keys').length, 0, 'a key was sent to a Windows agent');
      assert.deepEqual(chat.interrupt('maclead', board.agents), { ok: true }, 'CONTROL: an ordinary agent is sent the key');
    });
  } finally { chat.setRunner(null); }
});

/* ---- per project On/Off --------------------------------------------------------------- */

test('#3564 per project: a swarm switched off is off only in that project, and back on', () => {
  const p = projects.create({ name: 'Swarm Room' });
  const id = p.id || (p.project && p.project.id);
  assert.ok(id, 'CONTROL: a project exists');
  assert.equal(projects.swarmOffIn(id, 'lead'), false);
  projects.setSwarmOn(id, 'lead', false);
  assert.equal(projects.swarmOffIn(id, 'lead'), true);
  assert.equal(projects.swarmOffIn(id, 'someone-else'), false, 'another agent was switched off too');
  assert.deepEqual([...projects.swarmOffSet(id)], ['lead'], 'the set disagrees with swarmOffIn');
  projects.setSwarmOn(id, 'lead', true);
  assert.equal(projects.swarmOffIn(id, 'lead'), false);
});

test('#3564 per project: leaving a project clears its Off, so the agent re-added later starts On; a member who stays keeps it', () => {
  const p = projects.create({ name: 'Swarm Leave Room' });
  const id = p.id || (p.project && p.project.id);
  projects.mutate(id, (x) => ({ ...x, agents: ['leaver', 'stayer'] }));
  projects.setSwarmOn(id, 'leaver', false);
  projects.setSwarmOn(id, 'stayer', false);
  projects.removeAgent(id, 'leaver');
  assert.equal(projects.swarmOffIn(id, 'leaver'), false, 'an agent that left kept its Off, so it would come back switched off');
  assert.equal(projects.swarmOffIn(id, 'stayer'), true, 'CONTROL: removing one member cleared another member\'s Off');
});

test('#3564 sweepRows: only OUR swarms, as { name, tokensToday }; a plain agent and a stranger are left out', () => {
  store.writeProfile('rowlead', swarm.birthProfile({ dailyTokenLimit: 1000 }));
  store.writeProfile('rowstranger', swarm.birthProfile({ dailyTokenLimit: 1000 }));
  withFleet([fleet.agent('rowlead', { state: 'idle' }), fleet.agent('rowplain', { state: 'idle' }), fleet.stranger('rowstranger', { state: 'idle' })], (board) => {
    const rows = swarm.sweepRows(board.agents);
    assert.deepEqual(rows.map((r) => r.name), ['rowlead']);
    assert.ok(Number.isFinite(rows[0].tokensToday));
  });
});

/* A pane on Claude Code's folder-trust question, where one Escape ends the session (measured). */
const TRUST_SCREEN = [
  ' Accessing workspace:',
  ' /Users/somebody/work/workers/lead9',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
  ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  ' \u276f No, exit',
  '   Yes, I trust this folder',
  '',
].join('\n');

test('#3564 stopHelpers: the measured stop-all chord (ctrl+x ctrl+k, twice) and nothing else, same gate as deliver', () => {
  try {
    withFleet([fleet.agent('lead3', { state: 'idle' }), fleet.stranger('other3', { state: 'idle' })], (board) => {
      const tmux = armTmux();
      assert.deepEqual(chat.stopHelpers('lead3', board.agents), { ok: true });
      const keys = tmux.calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]);
      assert.deepEqual(keys, ['C-x', 'C-k', 'C-x', 'C-k'], 'not the measured chord');
      assert.equal(tmux.calls.some((a) => a[0] === 'capture-pane'), false, 'it reads the screen, which it does not need to');
      const before = tmux.calls.length;
      assert.equal(chat.stopHelpers('other3', board.agents).ok, false);
      assert.equal(tmux.calls.length, before, 'a stranger\'s pane was sent keys');
    });
  } finally { chat.setRunner(null); }
});

test('#3564 Stop now sends NO key to an agent on the trust dialog (one Escape there ends its session, measured); an idle one gets them', () => {
  try {
    withFleet([fleet.agent('lead9', { state: 'needs_you', screen: TRUST_SCREEN }), fleet.agent('lead8', { state: 'idle' })], (board) => {
      const c = board.agents.find((a) => a.sessionName === 'lead9');
      assert.ok(c && c.state === 'needs_you', 'CONTROL: the card reads as the trust dialog');
      const tmux = armTmux();
      const i = chat.interrupt('lead9', board.agents);
      const h = chat.stopHelpers('lead9', board.agents);
      assert.equal(i.ok, false, 'Escape was allowed at the trust dialog');
      assert.equal(h.ok, false, 'the stop chord was allowed at the trust dialog');
      assert.equal(tmux.calls.filter((a) => a[0] === 'send-keys').length, 0, 'a key reached a pane on the trust dialog');
      assert.equal(chat.interrupt('lead8', board.agents).ok, true, 'CONTROL: an idle lead is interrupted');
      assert.ok(tmux.calls.some((a) => a[0] === 'send-keys'), 'CONTROL: keys reach an idle lead');
    });
  } finally { chat.setRunner(null); }
});

/* #3946 item 10: a daily limit as a share of the weekly allowance. */
test('#3946: the % setting is checked, born, patched, and a new limit only when it changes the tokens', () => {
  for (const bad of [0, 21, 2.5, '3']) assert.match(swarm.createProblem({ dailyTokenLimit: 1000, dailyAllowancePct: bad }), /whole percent from 1 to 20/, String(bad));
  assert.equal(swarm.createProblem({ dailyTokenLimit: 1000, dailyAllowancePct: 3 }), null);
  assert.equal(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 })).dailyAllowancePct, 3);
  assert.equal(swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 99 })).dailyAllowancePct, null);
  assert.equal(swarm.patchProblem({ dailyAllowancePct: 5 }), null);
  assert.equal(swarm.patchProblem({ dailyAllowancePct: null }), null, 'going back to tokens is allowed');
  assert.match(swarm.patchProblem({ dailyAllowancePct: 30 }), /whole percent/);
  // A % that changes the enforced tokens after a limit pause is a new limit: the override for today is not
  // kept. A % alone (an account that cannot yet turn it into tokens) leaves today's limit and the override.
  const NOW = new Date(2026, 8, 25, 9, 0, 0).getTime();
  const base = swarm.settingsOf(swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 }));
  const paused = { ...swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 }), swarm: swarm.pausedFor(base, 'limit', NOW - 60000) };
  const on = swarm.applyPatch(paused, { active: true }, NOW);
  assert.ok(on.limitOverrideDay, 'CONTROL: switching on with the same limit holds for today');
  const onAndMoved = swarm.applyPatch({ ...paused, swarm: on }, { dailyAllowancePct: 4, dailyTokenLimit: 4000 }, NOW);
  assert.equal(onAndMoved.limitOverrideDay, null, 'a new % worth new tokens kept the override');
  assert.equal(onAndMoved.dailyAllowancePct, 4);
  // A token limit set on its own is a limit in tokens: the % goes, or the next sweep would restore it.
  const tokensOnly = swarm.applyPatch(paused, { dailyTokenLimit: 5000 }, NOW);
  assert.equal(tokensOnly.dailyAllowancePct, null, 'a token limit on its own kept the %');
  assert.equal(swarm.applyPatch(paused, { dailyTokenLimit: 5000, dailyAllowancePct: 5 }, NOW).dailyAllowancePct, 5, 'CONTROL: tokens with a % keep it');
  const pctOnly = swarm.applyPatch({ ...paused, swarm: on }, { dailyAllowancePct: 4 }, NOW);
  assert.equal(pctOnly.limitOverrideDay, on.limitOverrideDay, 'a % that changed no tokens dropped the override');
  assert.equal(pctOnly.dailyTokenLimit, 1000);
});

test('#3946: limitFromAllowance and rederiveLimits keep the token limit in step with the % on a calibrated account', () => {
  const PAUSED_AT = new Date(2026, 8, 25, 9, 0, 0).getTime();   // one fixed day, so the override arm cannot straddle midnight
  assert.equal(swarm.limitFromAllowance(3, { tokensPerPoint: 1e6 }), 3e6);
  assert.equal(swarm.limitFromAllowance(3, null), null, 'no calibration is no number');
  assert.equal(swarm.limitFromAllowance(0, { tokensPerPoint: 1e6 }), null);
  const store = {
    pct: swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 }),
    tokens: swarm.birthProfile({ dailyTokenLimit: 1000 }),
    near: swarm.birthProfile({ dailyTokenLimit: 3010000, dailyAllowancePct: 3 }),
    uncal: swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 }),
    paused: (() => { const b = swarm.birthProfile({ dailyTokenLimit: 1000, dailyAllowancePct: 3 });
      return { ...b, swarm: { ...b.swarm, active: false, pausedBecause: 'limit', pausedAt: new Date(PAUSED_AT).toISOString(), pausedAtLimit: 1000 } }; })(),
  };
  const writes = [];
  const deps = {
    readProfile: (n) => store[n],
    writeProfile: (n, patch) => { writes.push([n, patch.swarm.dailyTokenLimit]); store[n] = { ...store[n], ...patch }; },
    calibrationFor: (n) => (n === 'uncal' ? null : { tokensPerPoint: 1e6 }),
  };
  const did = swarm.rederiveLimits([{ name: 'pct' }, { name: 'tokens' }, { name: 'near' }, { name: 'uncal' }, { name: 'paused' }], deps);
  assert.deepEqual(writes, [['pct', 3e6]], 'only the ACTIVE % swarm off by more than the slack was rewritten');
  // A paused swarm keeps the limit it paused at, so switching it back on today still holds (applyPatch).
  assert.ok(swarm.applyPatch(store.paused, { active: true }, PAUSED_AT + 60000).limitOverrideDay, 'a paused swarm lost its switch-back-on override');
  assert.deepEqual(did, [{ name: 'pct', from: 1000, to: 3e6 }]);
  assert.equal(swarm.settingsOf(store.pct).dailyAllowancePct, 3, 'the % was lost in the rewrite');
});

test('#3946: a stopped swarm\'s card carries its account\'s calibration, so it keeps its % on screen', () => {
  const p = swarm.birthProfile({ dailyTokenLimit: 3e6, dailyAllowancePct: 3 });
  assert.equal(swarm.offlineCardField(p, { tokensPerPoint: 1e6 }).allowanceCalibrated, true);
  assert.equal(swarm.offlineCardField(p).allowanceCalibrated, false, 'CONTROL: no calibration given reads uncalibrated');
});

test('#3946: cardField carries the % and whether the account is calibrated', () => {
  const f = swarm.cardField(swarm.birthProfile({ dailyTokenLimit: 3e6, dailyAllowancePct: 3 }), () => null, Date.now(), null, { tokensPerPoint: 1e6 + 0.4 });
  assert.equal(f.dailyAllowancePct, 3);
  assert.equal(f.allowanceCalibrated, true);
  assert.equal(f.tokensPerPoint, 1e6);
  assert.equal(swarm.cardField(swarm.birthProfile({ dailyTokenLimit: 3e6 }), () => null).allowanceCalibrated, false);
});

test('#4433: a paused swarm\'s refusal names where the switch is now (Swarm Settings), for every reason', () => {
  /* The Active / Paused switch left the header above the conversation for the Swarm Settings view, so "switch it back
     on" points at nothing. The sentence names the view and the card's word. */
  for (const why of ['person', 'limit', 'stopped', null]) {
    const s = swarm.pausedSentence('Research crew', why);
    assert.match(s, /\b[Ss]et it to Active in Swarm Settings\b/, why + ': ' + s);
    assert.doesNotMatch(s, /switch it back on/i, why + ': ' + s);
    assert.match(s, /^Research crew /, 'the sentence names the swarm');
  }
  assert.match(swarm.pausedSentence('X', 'limit'), /starts again tomorrow/, 'a limit pause still says it resumes by itself');
});
