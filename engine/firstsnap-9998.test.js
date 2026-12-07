'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9998: on Windows, the board's first snapshot after an update's swap held its only thread for 46 s (the box's
 * board.log, 0.8.47's real press): 9.1 s in one schtasks /Query per agent (create.jobPresence -> win32job.presence),
 * 15 s in one cold, synchronous `claude agents --json` (the roster cache's boot read had gone stale), and about 21 s in
 * no command (not explained here; the card keeps it open for the real press).
 * 1. jobPresence answers this Kosmos's agents from ONE listing of its task folder (win32job.list), not a query each.
 * 2. cachedRun.warm keeps the shared roster list warm in the background for the board's first minutes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-firstsnap-9998-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_HOME = SB;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SB, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SB, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));

const create = require('./create');
const job = require('./win32job');
const roster = require('./win32roster');

const NOT_THERE = { ok: false, out: 'ERROR: The system cannot find the file specified.\n', code: 1 };
const CANNOT_LOOK = { ok: false, out: 'ERROR: Access is denied.\n', code: 1 };

/* A Task Scheduler that answers the folder listing and the per-name query; `folder` false makes the listing fail. */
function scheduler(names, { folder = true } = {}) {
  const calls = [];
  job.setRunner((args) => {
    calls.push(args.join(' '));
    const tn = String(args[args.indexOf('/TN') + 1] || '');
    if (args[0] === '/Query' && tn === 'Kosmos\\') {
      if (!folder) return CANNOT_LOOK;
      return names.length ? { ok: true, out: names.map((n) => `"\\Kosmos\\agent-${n}","N/A","Ready"\n`).join('') } : NOT_THERE;
    }
    if (args[0] === '/Query') return names.some((n) => n.toLowerCase() === tn.replace('Kosmos\\agent-', '').toLowerCase()) ? { ok: true, out: 'Scheduled Task State: Enabled\n' } : NOT_THERE;
    return { ok: true, out: '' };
  });
  return calls;
}
test.after(() => { job.setRunner(null); job.setPresenceTtl(null); fs.rmSync(SB, { recursive: true, force: true }); });
/* The board's 2 s memo, which the listing needs (review 2: with the memo off, as under an injected runner, every call
   would list AND ask by name, so the listing is used only while it is on). setPresenceTtl also clears what is kept. */
test.beforeEach(() => job.setPresenceTtl(2000));

test('kosmos#9998: eleven agents in one snapshot cost ONE folder listing, not a query each', () => {
  const names = ['ava', 'basil', 'cleo', 'dana', 'eli', 'fay', 'gus', 'hal', 'ivy', 'jo', 'kit'];
  const calls = scheduler(names);
  job.setPresenceTtl(2000);   // the board's memo (a runner turns it off by default)
  for (const n of names) assert.equal(create.jobPresence(n, 'win32'), 'yes', n);
  assert.equal(create.jobPresence('nobody', 'win32'), 'no');
  const named = calls.filter((c) => /\/TN Kosmos\\agent-/.test(c));
  const listings = calls.filter((c) => /\/TN Kosmos\\ /.test(c + ' '));
  // Only the agent with no task is asked by name (a NO is confirmed by name, review 1); none of the eleven is.
  assert.deepEqual(named.map((c) => c.split(' ')[2]), ['Kosmos\\agent-nobody'], 'per-agent queries: ' + named.join(' | '));
  assert.equal(listings.length, 1, 'expected one listing, got ' + calls.join(' | '));
  job.setPresenceTtl(null);
});

test('kosmos#9998 review 1: a listing that hides tasks (ok, but nothing at this access level) never answers no; the name does', () => {
  job.setRunner((args) => {
    const tn = String(args[args.indexOf('/TN') + 1] || '');
    if (args[0] === '/Query' && tn === 'Kosmos\\') return { ok: true, out: 'INFO: There are no scheduled tasks presently available at your access level.\n' };
    return CANNOT_LOOK;   // the query by name: access denied
  });
  assert.equal(create.jobPresence('ava', 'win32'), 'unknown', 'a hidden task read as no job');
  // And a task the listing does not show, but the name finds, is yes.
  job.setRunner((args) => {
    const tn = String(args[args.indexOf('/TN') + 1] || '');
    if (args[0] === '/Query' && tn === 'Kosmos\\') return { ok: true, out: '"\\Kosmos\\agent-basil","N/A","Ready"\n' };
    return tn === 'Kosmos\\agent-ava' ? { ok: true, out: 'Scheduled Task State: Enabled\n' } : NOT_THERE;
  });
  assert.equal(create.jobPresence('ava', 'win32'), 'yes');
  assert.equal(create.jobPresence('nobody', 'win32'), 'no', 'the name still proves an absence');
});

test('kosmos#9998: the listing is case-blind, as a query by name is (agent-ava answers Ava, with no query by name)', () => {
  const calls = scheduler(['ava']);
  assert.equal(create.jobPresence('Ava', 'win32'), 'yes');
  assert.deepEqual(calls.filter((c) => /agent-/i.test(c)), [], 'Ava was asked by name: ' + calls.join(' | '));
});

test('kosmos#9998 review 2: with the memo off (an injected runner\'s default), nothing is listed: a query by name only', () => {
  job.setPresenceTtl(null);
  const calls = scheduler(['ava']);
  assert.equal(create.jobPresence('ava', 'win32'), 'yes');
  assert.deepEqual(calls, ['/Query /TN Kosmos\\agent-ava /FO LIST']);
});

test('kosmos#9998 review 2: a listing that fails is tried once per memo window, not once per agent', () => {
  const names = ['ava', 'basil', 'cleo', 'dana', 'eli'];
  const calls = scheduler(names, { folder: false });
  for (const n of names) assert.equal(create.jobPresence(n, 'win32'), 'yes', n);
  assert.equal(calls.filter((c) => /\/TN Kosmos\\ /.test(c + ' ')).length, 1, calls.join(' | '));
});

test('kosmos#9998: a listing that cannot be read falls back to the query by name, and a failed look stays unknown', () => {
  let calls = scheduler(['ava'], { folder: false });
  assert.equal(create.jobPresence('ava', 'win32'), 'yes', 'the query by name answers');
  assert.ok(calls.some((c) => /\/TN Kosmos\\agent-ava/.test(c)), 'no fallback query was made');
  job.setRunner(() => CANNOT_LOOK);
  assert.equal(create.jobPresence('ava', 'win32'), 'unknown', 'a failed look read as an answer');
  calls = scheduler([]);   // an empty folder (schtasks' own "cannot find") is a real empty fleet
  assert.equal(create.jobPresence('ava', 'win32'), 'no');
});

test('kosmos#9998 review 2: another world is asked by name: this world\'s ava is no answer for ava in world qa', () => {
  const calls = scheduler(['ava']);
  assert.equal(create.jobPresence('ava', 'win32', 'qa'), 'no', 'this world\'s task answered for another world');
  assert.ok(calls.some((c) => /\/TN Kosmos\\agent-ava\+qa/.test(c)), calls.join(' | '));
});

/* ── 2. the roster's warm-up ─────────────────────────────────────────────── */

test('kosmos#9998: a warmed roster never takes the synchronous read in the board\'s first minutes, even with slow reads', () => {
  let t = 0;
  let sync = 0;
  const pending = [];
  const timers = [];
  const cached = roster.makeCachedRun({
    now: () => t,
    run: () => { sync += 1; return []; },
    // Every background read lands READ_TIMEOUT_MS after it starts, the slowest a read can be.
    runAsync: (cb) => { pending.push({ at: t + roster.READ_TIMEOUT_MS, cb }); },
  });
  cached.warm({ setTimer: (fn, ms) => { timers.push({ fn, ms, next: ms }); return timers.length; }, clearTimer: (id) => { timers[id - 1].off = true; } });
  for (t = 0; t <= roster.WARM_MS; t += 1000) {
    for (const p of pending.splice(0).filter((x) => { if (x.at <= t) { x.cb([]); return false; } return true; })) pending.push(p);
    for (const tm of timers) if (!tm.off && t >= tm.next) { tm.next += tm.ms; tm.fn(); }
    /* Sparse snapshots, as after a swap with no page open yet (the card's first one came after the boot read was
       stale): a snapshot that polled every second would keep the list fresh by itself and hide the warm-up. */
    if ([24000, 45000, 75000, 110000].includes(t)) cached();
  }
  assert.equal(sync, 0, 'a snapshot took the synchronous read ' + sync + ' times');
  assert.ok(timers[0].off, 'the warm-up did not stop after WARM_MS');
});

test('kosmos#9998 (control): without the warm-up, the same snapshot after a stale boot read takes the synchronous read', () => {
  let t = 0;
  let sync = 0;
  const cached = roster.makeCachedRun({ now: () => t, run: () => { sync += 1; return []; }, runAsync: (cb) => cb([]) });
  cached();          // the boot read
  t = roster.STALE_MS + 1;
  cached();          // the first snapshot, after the boot read went stale
  assert.equal(sync, 2);
});

test('kosmos#9998: the warm-up cadence keeps a list younger than STALE_MS even when every read takes the whole timeout', () => {
  assert.ok(roster.WARM_EVERY_MS + roster.READ_TIMEOUT_MS < roster.STALE_MS,
    `${roster.WARM_EVERY_MS} + ${roster.READ_TIMEOUT_MS} is not under ${roster.STALE_MS}`);
});
