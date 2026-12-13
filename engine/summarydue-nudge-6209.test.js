'use strict';
require('../test-support/tmpscope');   // first: every temp dir this file makes is swept at exit (#4273)

/**
 * #6209 part 2: an agent whose running summary is overdue while it has been working is told once per stale summary,
 * typed into its session. Real board cards (test-support/fleet); the folder, history, screen, pause and delivery are
 * injected.
 *   node --test engine/summarydue-nudge-6209.test.js
 */

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-summarydue-6209-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const nudge = require('./summarydue-nudge');

test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const H = 3600 * 1000;
const NOW = Date.parse('2026-10-15T12:00:00Z');
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
/* A working stretch as a Claude agent reports it: a `working` heartbeat every ten minutes from `from` to `to`. */
const beats = (from, to) => { const out = []; for (let t = from; t <= to; t += 10 * 60000) out.push({ state: 'working', at: t }); return out; };

function cardsFor(specs) {
  const board = fleet.install(specs.map(([name]) => fleet.agent(name, { state: 'idle' })));
  try {
    return specs.map(([name, state]) => {
      const c = board.agents.find((x) => x.name === name || (x.sessionName || '').startsWith(name));
      assert.ok(c, 'CONTROL: no card for ' + name);
      return { ...c, state, runner: c.runner || 'claude' };
    });
  } finally { board.restore(); }
}

/* An agent folder with one summary written `agoMs` before NOW. */
function folderWith(name, agoMs, file = '2026-10-15-06.md') {
  const dir = path.join(SANDBOX, 'folders', name, 'summaries');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, file);
  fs.writeFileSync(f, 'what moved\n');
  const t = (NOW - agoMs) / 1000;
  fs.utimesSync(f, t, t);
  return path.join(SANDBOX, 'folders', name);
}

function memPrompted() { const m = new Map(); return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => { m.set(k, v); return true; }, m }; }

function run(cards, folders, histories, opts = {}) {
  const sent = [];
  const out = nudge.sweepOnce({
    roster: cards,
    book: opts.book || new Map(),
    prompted: opts.prompted || memPrompted(),
    screen: opts.screen || (() => null),
    now: opts.now || NOW,
    folder: (s) => folders[s] || null,
    history: (s) => histories[s] || [],
    paused: () => ({ paused: false }),
    deliver: (s, text) => { sent.push({ s, text }); return { state: DELIVERY.PLACED }; },
    DELIVERY,
  });
  return { out, sent };
}

test('#6209 part 2: an idle agent whose summary is 6 hours old and that worked since is told once; one that was idle is not', () => {
  const [busy, rested] = cardsFor([['sumbusy', 'idle'], ['sumrest', 'idle']]);
  const folders = { [busy.sessionName]: folderWith('sumbusy', 6 * H), [rested.sessionName]: folderWith('sumrest', 6 * H) };
  const histories = {
    [busy.sessionName]: [...beats(NOW - 7 * H, NOW - 10 * 60000), { state: 'idle', at: NOW - 5 * 60 * 1000 }],   // worked ~6h since
    [rested.sessionName]: [{ state: 'idle', at: NOW - 7 * H }],   // idle the whole time
  };
  const prompted = memPrompted();
  const { sent } = run([busy, rested], folders, histories, { prompted });
  assert.deepEqual(sent.map((x) => x.s), [busy.sessionName], 'not exactly the agent that worked was told');
  assert.match(sent[0].text, /your running summary is overdue/);
  assert.match(sent[0].text, /summaries\/2026-10-15-06\.md/);
  assert.match(sent[0].text, /6 hours ago/);
  // Once per stale summary: a second sweep tells nobody.
  const again = run([busy, rested], folders, histories, { prompted });
  assert.equal(again.sent.length, 0, 'the same stale summary was told twice');
});

test('#6209 part 2: a current summary, no summary at all, a working agent and a non-Claude agent are not told', () => {
  const [fresh, none, working, codex] = cardsFor([['sumfresh', 'idle'], ['sumnone', 'idle'], ['sumwork', 'working'], ['sumcodex', 'idle']]);
  const worked = beats(NOW - 9 * H, NOW - H);
  const folders = {
    [fresh.sessionName]: folderWith('sumfresh', 2 * H),
    [none.sessionName]: path.join(SANDBOX, 'folders', 'sumnone-empty'),
    [working.sessionName]: folderWith('sumwork', 6 * H),
    [codex.sessionName]: folderWith('sumcodex', 6 * H),
  };
  fs.mkdirSync(folders[none.sessionName], { recursive: true });
  const histories = { [fresh.sessionName]: worked, [none.sessionName]: worked, [working.sessionName]: worked, [codex.sessionName]: worked };
  const { sent } = run([fresh, none, working, { ...codex, runner: 'codex' }], folders, histories);
  assert.deepEqual(sent, [], 'one of them was told: ' + JSON.stringify(sent.map((x) => x.s)));
  // CONTROL (review 3): the same history and a stale folder on an idle Claude card IS told, so the inputs can reach a nudge.
  const [ctl] = cardsFor([['sumctl', 'idle']]);
  const c = run([ctl], { [ctl.sessionName]: folderWith('sumctl', 6 * H) }, { [ctl.sessionName]: beats(NOW - 9 * H, NOW - H) });
  assert.equal(c.sent.length, 1, 'CONTROL: the shared inputs never produce a nudge');
});

test('#6209 part 2: a new summary that goes stale later is a new stretch and is told again; an open screen types nothing', () => {
  const [a] = cardsFor([['sumagain', 'idle']]);
  const prompted = memPrompted();
  const folder = folderWith('sumagain', 6 * H);
  const hist = { [a.sessionName]: [...beats(NOW - 30 * H, NOW - H), ...beats(NOW + H, NOW + 5 * H + 30 * 60000)] };
  assert.equal(run([a], { [a.sessionName]: folder }, hist, { prompted }).sent.length, 1);
  // A newer summary, itself stale six hours later: told again.
  folderWith('sumagain', 0, '2026-10-15-12.md');
  const later = NOW + 6 * H;
  assert.equal(run([a], { [a.sessionName]: folder }, hist, { prompted, now: later }).sent.length, 1, 'a new stale summary was not told');
  // An open menu on its screen: nothing typed.
  const [b] = cardsFor([['sumscreen', 'idle']]);
  const r = run([b], { [b.sessionName]: folderWith('sumscreen', 6 * H) }, { [b.sessionName]: beats(NOW - 8 * H, NOW - H) }, { screen: () => 'a menu is open on its screen' });
  assert.equal(r.sent.length, 0);
  assert.equal(r.out.results[0].act, 'screen');
});

test('#6209 part 2: the tick is inert unless live execution is allowed, and off with the operator brake', () => {
  assert.equal(nudge.nudgeEnabled(false, {}), false);
  assert.equal(nudge.nudgeEnabled(true, { AGENT_WORKFORCE_SUMMARYDUE_NUDGE_OFF: '1' }), false);
  assert.equal(nudge.nudgeEnabled(true, {}), true);
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /require\('\.\/engine\/summarydue-nudge'\)\.makeTick\(\{\s*allowed: \(\) => liveExecution\.liveExecutionAllowed\(\)/, 'the board does not wire the sweep behind the live-execution gate');
});

test('#6209 review 1: no history, an empty one, or a state carried across a crash is not work: nobody is told', () => {
  const W0 = NOW - 6 * 24 * H;
  const summary = { state: 'stale', file: 'summaries/x.md', at: new Date(W0).toISOString() };
  assert.equal(nudge.workedSinceMs(null, W0, NOW), null);
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs(null, W0, NOW), null, NOW, null).act, 'none', 'no history read as work');
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs([], W0, NOW), null, NOW, null).act, 'none', 'an empty history read as work');
  const crash = [{ state: 'working', at: W0 - H }, { state: 'started', at: W0 + 5 * 24 * H }, { state: 'idle', at: W0 + 5 * 24 * H + 60000 }];
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs(crash, W0, NOW), null, NOW, null).act, 'none', 'a state carried across a crash read as days of work');
  // CONTROL: real reported work after the summary is told.
  const worked = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + 7 * H), { state: 'idle', at: W0 + 7 * H + 60000 }];
  const p = nudge.plan({}, summary, nudge.workedSinceMs(worked, W0, NOW), null, NOW, null);
  assert.equal(p.act, 'nudge');
  assert.match(nudge.nudgeText(summary, NOW, p.workedMs), /about 6 hours of work has been reported on this card since/);
});

test('#6209 review 1: the on-disk record stops a repeat after a restart; failed deliveries retry and then give up; paused and channel cards are skipped', () => {
  const [a] = cardsFor([['sumdisk', 'idle']]);
  const folders = { [a.sessionName]: folderWith('sumdisk', 6 * H) };
  const hist = { [a.sessionName]: beats(NOW - 8 * H, NOW - H) };
  const base = { roster: [a], folder: (s) => folders[s], history: (s) => hist[s], screen: () => null, paused: () => ({ paused: false }), now: NOW, DELIVERY };
  const sent = [];
  nudge.sweepOnce({ ...base, book: new Map(), deliver: (s) => { sent.push(s); return { state: DELIVERY.PLACED }; } });
  assert.equal(sent.length, 1);
  assert.ok(fs.existsSync(nudge.promptedFile()), 'the record was not written');
  // A fresh book (a board restart) with the real on-disk record: not told again.
  nudge.sweepOnce({ ...base, book: new Map(), deliver: (s) => { sent.push(s); return { state: DELIVERY.PLACED }; } });
  assert.equal(sent.length, 1, 'a restart told it again');
  // Deliveries that reach nothing: retried, then left alone after MAX_TRIES.
  const [b] = cardsFor([['sumretry', 'idle']]);
  const fb = { [b.sessionName]: folderWith('sumretry', 6 * H) };
  const hb = { [b.sessionName]: beats(NOW - 8 * H, NOW - H) };
  const book = new Map(); let tries = 0;
  for (let k = 0; k < nudge.MAX_TRIES + 2; k += 1) {
    nudge.sweepOnce({ ...base, roster: [b], folder: (s) => fb[s], history: (s) => hb[s], prompted: memPrompted(), book, deliver: () => { tries += 1; return { state: DELIVERY.COULD_NOT }; } });
  }
  assert.equal(tries, nudge.MAX_TRIES, 'not exactly MAX_TRIES deliveries before giving up');
  // Paused, or reached through a channel: nothing typed.
  const [c, d] = cardsFor([['sumpause', 'idle'], ['sumchan', 'idle']]);
  const fc = { [c.sessionName]: folderWith('sumpause', 6 * H), [d.sessionName]: folderWith('sumchan', 6 * H) };
  const hc = { [c.sessionName]: hb[b.sessionName], [d.sessionName]: hb[b.sessionName] };
  const out = [];
  nudge.sweepOnce({ ...base, roster: [c, { ...d, reachedByChannel: true }], folder: (s) => fc[s], history: (s) => hc[s], prompted: memPrompted(), book: new Map(),
    paused: (s) => ({ paused: s === c.sessionName }), deliver: (s) => { out.push(s); return { state: DELIVERY.PLACED }; } });
  assert.deepEqual(out, [], 'a paused or channel-reached agent was typed to');
});

test('#6209 reviews 2 and 3: a last busy report does not run to now; a cut history is a lower bound; an operator clear is not a report', () => {
  const W0 = NOW - 6 * 24 * H;
  // Worked an hour after the summary, then the turn was interrupted (no Stop): only the reported hour counts, not 6 days.
  const interrupted = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + 2 * H)];
  assert.equal(nudge.workedSinceMs(interrupted, W0, NOW), H, 'the last busy report ran to now');
  // Review 3: a history cut short after the summary is a lower bound, not unknown (a days-stale summary must be told).
  const cut = beats(W0 + 5 * 24 * H, W0 + 5 * 24 * H + 10 * H);
  cut.truncated = true;
  assert.equal(nudge.workedSinceMs(cut, W0, NOW), 10 * H, 'a cut history was read as unknown, silencing a stale summary');
  const empty = []; empty.truncated = true;
  assert.equal(nudge.workedSinceMs(empty, W0, NOW), null);
  // Review 3: a wait is not work: a provider block overnight, then a prompt in the morning, is not 12 hours of work.
  const waited = [{ state: 'idle', at: W0 - H }, { state: 'blocked', at: W0 + H }, { state: 'working', at: W0 + 13 * H }, { state: 'idle', at: W0 + 13 * H + 60000 }];
  assert.equal(nudge.workedSinceMs(waited, W0, NOW), 60000, 'a wait was counted as work');
  // An operator clear in the middle is not the agent's report (as projectview.workExcused).
  const op = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + 2 * H - 60000), { state: 'idle', at: W0 + 2 * H, by: 'operator' }, ...beats(W0 + 2 * H + 60000, W0 + 6 * H), { state: 'idle', at: W0 + 6 * H + 60000 }];
  assert.ok(nudge.workedSinceMs(op, W0, NOW) >= 5 * H, 'an operator clear ended the agent\'s reported work');
});

test('#6209 review 2: a held delivery spends no try; the tick does nothing when live execution is not allowed', () => {
  const [a] = cardsFor([['sumheld', 'idle']]);
  const folders = { [a.sessionName]: folderWith('sumheld', 6 * H) };
  const hist = { [a.sessionName]: beats(NOW - 8 * H, NOW - H) };
  const book = new Map(); let asks = 0;
  for (let k = 0; k < nudge.MAX_TRIES + 2; k += 1) {
    nudge.sweepOnce({ roster: [a], folder: (s) => folders[s], history: (s) => hist[s], screen: () => null, paused: () => ({ paused: false }), now: NOW, DELIVERY,
      prompted: memPrompted(), book, deliver: () => { asks += 1; return { state: DELIVERY.COULD_NOT, held: true, heldBy: 'test hold' }; } });
  }
  assert.equal(asks, nudge.MAX_TRIES + 2, 'a held delivery spent a try');
  assert.ok(!Number.isInteger((book.get(a.sessionName) || {}).tries), 'a held delivery counted a try');
  let rosterRead = false;
  const tick = nudge.makeTick({ allowed: () => false, roster: () => { rosterRead = true; return []; }, deliver: () => { throw new Error('typed'); } });
  assert.equal(tick(), null);
  assert.equal(rosterRead, false, 'the tick read the roster with live execution off');
});

test('#6209 review 4: a gap between working reports counts at most WORK_GAP_CAP_MS (an interrupted turn sends no Stop)', () => {
  const W0 = NOW - 6 * 24 * H;
  // Worked 20 minutes, interrupted (no Stop), then prompted two days later and worked 10 more minutes.
  const gap = [{ state: 'idle', at: W0 - H }, { state: 'working', at: W0 + H }, { state: 'working', at: W0 + H + 20 * 60000 },
    { state: 'working', at: W0 + 49 * H }, { state: 'working', at: W0 + 49 * H + 10 * 60000 }, { state: 'idle', at: W0 + 49 * H + 11 * 60000 }];
  const w = nudge.workedSinceMs(gap, W0, NOW);
  assert.ok(w <= 20 * 60000 + nudge.WORK_GAP_CAP_MS + 11 * 60000, 'a two-day gap was counted as work: ' + w);
  // kosmos#11009: any reported work since the summary is owed a line now, so this bounded work is told; what this test
  // pins is the bound above, not the threshold.
  assert.equal(nudge.plan({}, { state: 'stale', file: 'summaries/x.md', at: new Date(W0).toISOString() }, w, null, NOW, null).act, 'nudge');
});

test('#6209 reviews 5 and 6: work counts across a restart (the summary is the card\'s); kosmos#11009: any work is the threshold (none not told, 3.5 h and 4.5 h told)', () => {
  const W0 = NOW - 24 * H;
  const summary = { state: 'stale', file: 'summaries/x.md', at: new Date(W0).toISOString() };
  const restarted = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + 6 * H), { state: 'started', at: W0 + 7 * H }, { state: 'idle', at: W0 + 7 * H + 60000 }];
  assert.equal(nudge.workedSinceMs(restarted, W0, NOW), 5.5 * H, 'a restart wiped the work reported on the card');
  const [rc] = cardsFor([['sumrestart', 'idle']]);
  const ctl = run([rc], { [rc.sessionName]: folderWith('sumrestart', 6 * H) }, { [rc.sessionName]: beats(NOW - 9 * H, NOW - H) });
  assert.equal(ctl.sent.length, 1);
  assert.match(ctl.sent[0].text, /reported on this card/);
  const under = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + H + 3.5 * H)];
  const over = [{ state: 'idle', at: W0 - H }, ...beats(W0 + H, W0 + H + 4.5 * H)];
  const none = [{ state: 'idle', at: W0 - H }, { state: 'idle', at: W0 + H }];
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs(none, W0, NOW), null, NOW, null).act, 'none', 'no work since the summary was told');
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs(under, W0, NOW), null, NOW, null).act, 'nudge', '3.5 hours of work was not told (kosmos#11009)');
  assert.equal(nudge.plan({}, summary, nudge.workedSinceMs(over, W0, NOW), null, NOW, null).act, 'nudge', '4.5 hours of work was not told');
});

test('#6209 review 7: real report density, read through the real selfreport file: a day-stale summary IS told', () => {
  const selfreport = require('./selfreport');
  const [a] = cardsFor([['sumdense', 'idle']]);
  // As measured on busy agents: a row about every 2.4 minutes, a quarter of them working (about 15 minutes of counted
  // work an hour), each row about 190 bytes. 30 hours of it: the 64 KB tail holds about 14 hours (about 3.5 h of work).
  const lines = [];
  const pad = 'x'.repeat(120);
  for (let k = 0, t = NOW - 30 * H; t < NOW - 10 * 60000; k += 1, t += 144000) {
    lines.push(JSON.stringify({ v: 1, state: k % 4 === 0 ? 'working' : 'idle', because: 'running Bash ' + pad, at: new Date(t).toISOString() }));
  }
  fs.mkdirSync(path.dirname(selfreport.fileFor(a.sessionName)), { recursive: true });
  fs.writeFileSync(selfreport.fileFor(a.sessionName), lines.join('\n') + '\n');
  const wroteAt = NOW - 30 * H - 60000;
  const small = selfreport.history(a.sessionName);
  assert.equal(small.truncated, true, 'CONTROL: the default tail does not reach the summary');
  assert.ok(!(nudge.workedSinceMs(small, wroteAt, NOW) > 4 * H), 'CONTROL: the default tail already holds the rhythm, so this proves nothing');
  // tailBytes below the default reads the default; a larger one reads more (clamped).
  assert.equal(selfreport.history(a.sessionName, 10).length, small.length, 'a small tailBytes read less than the default');
  assert.ok(selfreport.history(a.sessionName, nudge.HISTORY_TAIL_BYTES).length > small.length, 'a larger tailBytes read no further');
  const folders = { [a.sessionName]: folderWith('sumdense', 30 * H + 60000) };
  const sent = [];
  nudge.sweepOnce({ roster: [a], book: new Map(), prompted: memPrompted(), screen: () => null, now: NOW, folder: (s) => folders[s],
    paused: () => ({ paused: false }), DELIVERY, deliver: (s, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } });
  assert.equal(sent.length, 1, 'a day-stale summary on a busy agent was not told (the sweep read too short a tail)');
});

test('#6209: a dormant agent (no working report within RECENT_WORK_MS) is not woken; a recent one with the same work is', () => {
  const [old, recent] = cardsFor([['sumdormant', 'idle'], ['sumrecent', 'idle']]);
  const folders = { [old.sessionName]: folderWith('sumdormant', 5 * 24 * H), [recent.sessionName]: folderWith('sumrecent', 5 * 24 * H) };
  const hist = {
    [old.sessionName]: [...beats(NOW - 4 * 24 * H, NOW - 4 * 24 * H + 6 * H), { state: 'idle', at: NOW - 3 * 24 * H }],
    [recent.sessionName]: [...beats(NOW - 8 * H, NOW - 2 * H), { state: 'idle', at: NOW - H }],
  };
  const { sent } = run([old, recent], folders, hist);
  assert.deepEqual(sent.map((x) => x.s), [recent.sessionName], 'not exactly the recently working agent was told');
  assert.equal(nudge.lastWorkingAt([{ state: 'working', at: 5, by: 'operator' }, { state: 'idle', at: 9 }]), null);
});

test('kosmos#11009: short bursts of work between nudges, never four hours in all, are told once; a fresh summary and no work are not', () => {
  const [bursty, fresh, still] = cardsFor([['sumbursty', 'idle'], ['sumfresh', 'idle'], ['sumstill', 'idle']]);
  // Three 20-minute bursts over two days since a summary written two days ago: an hour of work in all.
  const bursts = [{ state: 'idle', at: NOW - 49 * H },
    ...beats(NOW - 40 * H, NOW - 40 * H + 20 * 60000), { state: 'idle', at: NOW - 40 * H + 21 * 60000 },
    ...beats(NOW - 20 * H, NOW - 20 * H + 20 * 60000), { state: 'idle', at: NOW - 20 * H + 21 * 60000 },
    ...beats(NOW - 3 * H, NOW - 3 * H + 20 * 60000), { state: 'idle', at: NOW - 3 * H + 21 * 60000 }];
  const folders = {
    [bursty.sessionName]: folderWith('sumbursty', 48 * H),
    [fresh.sessionName]: folderWith('sumfresh', 2 * H),          // the control: current, though it worked since
    [still.sessionName]: folderWith('sumstill', 48 * H),         // the control: stale, and no work since
  };
  const histories = {
    [bursty.sessionName]: bursts,
    [fresh.sessionName]: [{ state: 'idle', at: NOW - 3 * H }, ...beats(NOW - H, NOW - 30 * 60000), { state: 'idle', at: NOW - 20 * 60000 }],
    [still.sessionName]: [{ state: 'idle', at: NOW - 49 * H }, { state: 'working', at: NOW - 50 * H }].reverse(),
  };
  const w = nudge.workedSinceMs(bursts, NOW - 48 * H, NOW);
  assert.ok(w > 0 && w < nudge.WORK_GAP_CAP_MS * 3, 'CONTROL: the bursts are not short work: ' + w);
  assert.ok(!(w > 4 * H), 'CONTROL: the bursts already add up to the rhythm, so this proves nothing about #11009');
  const prompted = memPrompted();
  const { sent } = run([bursty, fresh, still], folders, histories, { prompted });
  assert.deepEqual(sent.map((x) => x.s), [bursty.sessionName], 'not exactly the agent with short bursts of work was told');
  assert.match(sent[0].text, /was written 2 days ago, and about 1 hour of work has been reported on this card since/);
  assert.equal(run([bursty, fresh, still], folders, histories, { prompted }).sent.length, 0, 'the same stale summary was told twice');
  // Under an hour of work reads as "some work", never as "about 0 hours".
  assert.match(nudge.nudgeText({ file: 'summaries/x.md', at: new Date(NOW - 6 * H).toISOString() }, NOW, 10 * 60000), /6 hours ago, and some work has been reported/);
  assert.doesNotMatch(nudge.nudgeText({ file: 'summaries/x.md', at: new Date(NOW - 6 * H).toISOString() }, NOW, 10 * 60000), /0 hours/);
});
