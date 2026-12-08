'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * #2808 class-1 (c) ARMED sweep, against REAL reconciled cards.
 *
 * sweepOnce consumes board cards (safeRoster()), so it must be tested against cards the
 * real snapshot() pipeline produces - not hand-built literals (fixture-discipline forbids a
 * hand-built card key, because a hand-built card is free to carry fields the producer
 * never emits). test-support/fleet installs real panes + self-reports; status.snapshot()
 * reconciles them into the cards the board shows, and those drive the sweep here. The
 * executor is still injected (a fake recording its calls), so NO real restart happens.
 *
 *   node --test class1-autohandle-sweep-2808.test.js
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Sandbox EVERY root the pipeline touches BEFORE requiring status/fleet/selfreport (they
// resolve their roots at require time). selfreport writes under DATA; createAgent answers
// the trust question into CLAUDE_CONFIG - both must be the sandbox, never the operator's.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'c1-sweep-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');

const fleet = require('../test-support/fleet');
const status = require('./status');
const selfreport = require('./selfreport');
const class1 = require('./class1-autohandle');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

/* Claude Code's trust dialog, the same capture the engine tests pin (2.1.258+). A pane
   showing this scrapes to needs_you WITH the trust row as stateEvidence and, because
   reconcileReport leads with the live dialog, stateReportedBy null - the exact shape the
   by:'auto'-only trigger would miss and the scrape trigger must catch. */
const TRUST_DIALOG_SCREEN = [
  'Worked for 2m',
  ' Accessing workspace:',
  ' /Users/somebody/work/workers/zeta',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
  ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  '',
].join('\n');

// A fake executor that records every call, so a test asserts WHICH sessions were acted on
// and that the key passed is the SESSION name (not the display name).
function fakeDeps() {
  const calls = [];
  return {
    calls,
    trustAgentFolder: (n) => { calls.push(['trust', n]); return { wrote: true }; },
    restart: (n, cause) => { calls.push(['restart', n, cause]); return { outcome: 'restarted' }; },
    RESTARTED: 'restarted',
    isTrustDialogEvidence: status.isTrustDialogEvidence,
  };
}

// Install a set of agents, write their self-reports, return the reconciled cards + a
// session-name lookup by the fleet name. Caller restores.
function installBoard(specs) {
  const board = fleet.install(specs.map((s) => fleet.agent(s.name, { state: s.paneState || 'idle', screen: s.screen, displayName: s.displayName, runner: s.runner, command: s.command })));
  // Map fleet name -> the sessionName the reconciled card actually carries (the selfreport key).
  const keyOf = {};
  for (const s of specs) {
    const card = board.agents.find((c) => c.name === s.name || c.sessionName === s.name || (c.sessionName || '').startsWith(s.name));
    keyOf[s.name] = card ? card.sessionName : s.name;
    if (s.report) selfreport.record(keyOf[s.name], s.report);
  }
  // Re-snapshot so the self-reports are reconciled into the cards.
  const agents = status.snapshot().agents;
  return { agents, keyOf, restore: board.restore };
}

test('sweepOnce acts on a trust-dialog scrape ONLY; never on a by:auto tool prompt / by:agent / non-trust scrape / working', () => {
  const b = installBoard([
    // #4169: the hook's tool-permission prompt. It used to be restarted (53 restarts on Mortals in one night); a restart
    // cannot answer it and wipes the agent's context, so it now keeps its needs_you for a person.
    { name: 'autoperm', report: { state: 'needs_you', because: 'asking permission to use Bash: kill 4242', auto: true } }, // by:auto -> none
    { name: 'trustdlg', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },                                   // trust scrape -> handle
    { name: 'question', report: { state: 'needs_you', because: 'Which venue?' } },                               // by:agent -> none
    { name: 'scrapeq', paneState: 'needs_you' },                                                                 // scraped non-trust needs_you -> none
    { name: 'busy', paneState: 'working', report: { state: 'working', because: 'building', auto: true } },        // working -> none
  ]);
  try {
    const d = fakeDeps();
    const { results } = class1.sweepOnce({ roster: b.agents, attempts: new Map(), now: 1e6, ...d });
    const act = {};
    for (const r of results) act[r.session] = r.act;
    assert.equal(act[b.keyOf.autoperm], 'none', '#4169: a by:auto tool-permission prompt was planned for a restart');
    const autopermCard = b.agents.find((c) => c.sessionName === b.keyOf.autoperm);
    assert.equal(autopermCard.state, 'needs_you', 'precondition: the tool prompt reads needs_you on the card');
    assert.equal(autopermCard.stateReportedBy, 'auto', 'precondition: reported by:auto, the shape that was restarted');
    assert.equal(act[b.keyOf.trustdlg], 'trust-and-restart', 'a live trust-dialog scrape is handled (no by:auto self-report exists for it)');
    assert.equal(act[b.keyOf.question], 'none', 'a by:agent question is NEVER auto-handled');
    assert.equal(act[b.keyOf.scrapeq], 'none', 'a scraped non-trust needs_you stays red');
    assert.equal(act[b.keyOf.busy], 'none', 'a working agent is not touched');
    // The executor was called ONLY for the trust-dialog agent, keyed on its sessionName.
    const restarted = d.calls.filter((c) => c[0] === 'restart').map((c) => c[1]).sort();
    assert.deepEqual(restarted, [b.keyOf.trustdlg]);
  } finally { b.restore(); }
});

test('#4006: a quiet Grok agent whose by:auto needs_you reached the card is NEVER restarted; the Claude one at the trust dialog still is', () => {
  // Josh's Elon, 2026-09-26: grok's turn-end "Waiting for your next prompt" arrived as needs_you by:auto (the bridge no
  // longer sends it, but a report already on file, or another runner's, must still never trigger a restart).
  const b = installBoard([
    { name: 'elon', runner: 'grok', command: 'grok-native', report: { state: 'needs_you', because: 'Waiting for your next prompt', auto: true } },
    // #4169 made a bare by:auto report plan 'none' before the runner rule is reached, so a Grok agent AT the trust dialog
    // (the one class-1 trigger left) is what still proves the runner rule on a real card.
    { name: 'elontrust', runner: 'grok', command: 'grok-native', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'casey', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },   // CONTROL: a Claude agent at the trust dialog (#4169)
  ]);
  try {
    const elon = b.agents.find((a) => a.sessionName === b.keyOf.elon);
    assert.equal(elon.runner, 'grok', 'precondition: the real card carries the grok runner');
    assert.equal(elon.state, 'needs_you', 'precondition: the real card reads the by:auto needs_you');
    assert.equal(elon.stateReportedBy, 'auto', 'precondition: reported by:auto, the shape that tripped the handler');
    const d = fakeDeps();
    const { results } = class1.sweepOnce({ roster: b.agents, attempts: new Map(), now: 1e6, ...d });
    const act = {};
    for (const r of results) act[r.session] = r.act;
    const elonTrust = b.agents.find((a) => a.sessionName === b.keyOf.elontrust);
    assert.equal(elonTrust.runner, 'grok', 'precondition: the trust-dialog Grok card carries the grok runner');
    assert.ok(status.isTrustDialogEvidence(elonTrust.stateEvidence), 'precondition: the Grok card shows the trust dialog: ' + JSON.stringify(elonTrust.stateEvidence));
    assert.equal(act[b.keyOf.elon], 'none', 'the grok agent was planned for a restart');
    assert.equal(act[b.keyOf.elontrust], 'none', 'a grok agent at a trust-dialog screen was planned for a restart (the #4006 runner rule)');
    assert.equal(act[b.keyOf.casey], 'trust-and-restart', 'CONTROL: the Claude agent is still handled');
    assert.deepEqual(d.calls.filter((c) => c[0] === 'restart').map((c) => c[1]), [b.keyOf.casey]);
  } finally { b.restore(); }
});

test('the REACHABLE case: a standing by:agent question + a LIVE trust-dialog screen -> handled (correctly)', () => {
  // reconcileReport leads with the live trust dialog and DROPS `by` (status.js:5837), so the
  // card carries stateReportedBy null + trust evidence even though a by:'agent' report exists.
  // The sweep restarts it - which is CORRECT: a trust-dialog scrape means the agent is at
  // STARTUP, so the prior question is from a now-ended session (orphaned, un-answerable while
  // stuck), and restarting is the only recovery. This is the sequence the earlier hand-built
  // "by:agent + evidence" defense-in-depth test could not represent (status.js never emits both).
  const b = installBoard([
    { name: 'staleq', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN, report: { state: 'needs_you', because: 'Which venue? (from a prior, now-ended session)' } },
  ]);
  try {
    const key = b.keyOf.staleq;
    const card = b.agents.find((c) => c.sessionName === key);
    assert.equal(card.state, 'needs_you');
    assert.equal(card.stateReportedBy, null, 'the live trust dialog leads, so by is dropped (a real by:agent report is laundered to null here)');
    assert.match(String(card.stateEvidence || ''), /^Quick safety check:/, 'the trust dialog is the evidence');
    const d = fakeDeps();
    const { results } = class1.sweepOnce({ roster: b.agents, attempts: new Map(), now: 1e6, ...d });
    assert.equal(results.find((r) => r.session === key).act, 'trust-and-restart', 'the startup trust wedge is cleared by restart');
    assert.deepEqual(d.calls, [['trust', key], ['restart', key, 'restart']]);
  } finally { b.restore(); }
});

test('BLOCKER regression: the executor is keyed on the card sessionName, not the display name', () => {
  const b = installBoard([
    // A NAMED agent: display name 'Splinterish' differs from the session key 'blkperm',
    // exactly like the real fleet (session claudebot -> display Splinter).
    { name: 'blkperm', displayName: 'Splinterish', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },   // #4169: the trust dialog, the one class-1 trigger
  ]);
  try {
    const card = b.agents.find((c) => c.sessionName === b.keyOf.blkperm);
    assert.ok(card, 'the agent is on the board');
    // The card's display name and its session key are not the same string; the executor must
    // use the session key (what create.trustAgentFolder / remove.restart resolve by).
    assert.notEqual(card.name, card.sessionName, 'fixture: display name differs from session key');
    const d = fakeDeps();
    class1.sweepOnce({ roster: b.agents, attempts: new Map(), now: 1e6, ...d });
    assert.deepEqual(d.calls, [['trust', card.sessionName], ['restart', card.sessionName, 'restart']],
      'the executor must be called with the SESSION key, not the display name');
  } finally { b.restore(); }
});

test('the loop-guard escalates across ticks (real card, carried attempts Map)', () => {
  const b = installBoard([
    { name: 'stuck', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }, // stays a live trust dialog every tick
  ]);
  try {
    const key = b.keyOf.stuck;
    const d = fakeDeps();
    const book = new Map();
    const r1 = class1.sweepOnce({ roster: b.agents, attempts: book, now: 1_000, ...d });
    const r2 = class1.sweepOnce({ roster: b.agents, attempts: book, now: 2_000, ...d });
    const r3 = class1.sweepOnce({ roster: b.agents, attempts: book, now: 3_000, ...d });
    const actOf = (r) => r.results.find((x) => x.session === key).act;
    assert.equal(actOf(r1), 'trust-and-restart');
    assert.equal(actOf(r2), 'trust-and-restart');
    assert.equal(actOf(r3), 'escalate', 'a still-standing dialog escalates after maxAttempts, it does not restart forever');
    assert.equal(d.calls.filter((c) => c[0] === 'restart').length, 2, 'exactly two restarts, then escalate');
  } finally { b.restore(); }
});

test('best-effort: a throwing restart still records the attempt and does not abort the sweep', () => {
  const b = installBoard([
    { name: 'boom', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'beok', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },   // #4169: the trust dialog, the one class-1 trigger
  ]);
  try {
    const boomKey = b.keyOf.boom;
    const okKey = b.keyOf.beok;
    const book = new Map();
    const { results } = class1.sweepOnce({
      roster: b.agents, attempts: book, now: 1e6,
      trustAgentFolder: () => ({ wrote: true }),
      restart: (n) => { if (n === boomKey) throw new Error('kaboom'); return { outcome: 'restarted' }; },
      RESTARTED: 'restarted',
      isTrustDialogEvidence: status.isTrustDialogEvidence,
    });
    const boom = results.find((r) => r.session === boomKey);
    const ok = results.find((r) => r.session === okKey);
    assert.equal(boom.handled, false, 'the throwing restart is caught, not handled');
    assert.equal(ok.handled, true, 'the sweep continued to the next agent');
    assert.equal((book.get(boomKey) || []).length, 1, 'the attempt was recorded despite the throw');
  } finally { b.restore(); }
});

test('#4169: the log record names the arm that fired and the prompt behind it', () => {
  const b = installBoard([
    { name: 'logtrust', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'logperm', report: { state: 'needs_you', because: 'asking permission to use Bash: pkill -f scratch', auto: true } },
  ]);
  try {
    const d = fakeDeps();
    const logged = [];
    class1.sweepOnce({ roster: b.agents, attempts: new Map(), now: 1e6, ...d, log: (r) => logged.push(r) });
    assert.equal(logged.length, 1, 'only the trust-dialog agent is handled, so only it is logged: ' + JSON.stringify(logged));
    assert.equal(logged[0].session, b.keyOf.logtrust);
    assert.equal(logged[0].arm, 'trust-dialog');
    assert.match(logged[0].prompt, /^Quick safety check:/, 'the log does not name the screen line behind the restart');
  } finally { b.restore(); }
});

test('#4169: an ESCALATE log record names the arm and the prompt too', () => {
  const b = installBoard([{ name: 'escstuck', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const d = fakeDeps();
    const book = new Map();
    const logged = [];
    for (const now of [1_000, 2_000, 3_000]) class1.sweepOnce({ roster: b.agents, attempts: book, now, ...d, log: (r) => logged.push(r) });
    const esc = logged.find((r) => r.act === 'escalate');
    assert.ok(esc, 'setup: the third tick did not escalate: ' + JSON.stringify(logged.map((r) => r.act)));
    assert.equal(esc.arm, 'trust-dialog');
    assert.match(esc.prompt, /^Quick safety check:/);
  } finally { b.restore(); }
});

test('#4169: a REAL by:auto report through reconciliation keeps only the tool name as its prompt, never the command', () => {
  // The unit tests set `because` by hand; this proves the reconciled card still carries the hook's raw text, so the cut
  // before the command (which can hold a secret) works on what the board really sees.
  const b = installBoard([
    { name: 'secretcmd', report: { state: 'needs_you', because: 'asking permission to use Bash: curl -H "Authorization: Bearer sk-live-SECRET123" https://x', auto: true } },
  ]);
  try {
    const card = b.agents.find((c) => c.sessionName === b.keyOf.secretcmd);
    assert.equal(card.stateReportedBy, 'auto', 'precondition: reported by:auto');
    const st = class1.standingFromAgent(card, status.isTrustDialogEvidence);
    assert.equal(st.arm, 'tool-permission');
    assert.equal(st.prompt, 'asking permission to use Bash', 'the prompt from a real card: ' + JSON.stringify(st.prompt));
    assert.doesNotMatch(st.prompt, /SECRET|Bearer|curl/, 'a command line reached the prompt');
  } finally { b.restore(); }
});

test('#6173 review 2: an agent an account move holds is left to the move: no trust write, no restart, no attempt counted', () => {
  const b = installBoard([
    { name: 'inmove', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'notmoved', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
  ]);
  try {
    const held = b.keyOf.inmove;
    const d = fakeDeps();
    const book = new Map();
    for (const now of [1_000, 2_000, 3_000]) {
      const { results } = class1.sweepOnce({ roster: b.agents, attempts: book, now, ...d, heldByMove: (n) => n === held });
      assert.equal(results.find((r) => r.session === held).act, 'wait', 'a held agent was acted on, or escalated');
    }
    assert.deepEqual(d.calls.filter((c) => c[1] === held), [], 'the sweep wrote trust or restarted an agent the move holds');
    assert.equal((book.get(held) || []).length, 0, 'a wait was counted as an attempt');
    assert.ok(d.calls.some((c) => c[0] === 'restart' && c[1] === b.keyOf.notmoved), 'the control: an agent no move holds is still handled');
  } finally { b.restore(); }
});

/* kosmos#9486 slice 4: the board decides on the sweeps' shared reading (up to its TTL old) and passes fresh(), the
   cards read NOW; an agent is handled only if its fresh card still plans trust-and-restart. Real cards on both sides. */
test('kosmos#9486: a trust dialog gone on the fresh read is not handled, and no attempt is counted', () => {
  const stale = installBoard([{ name: 'gone', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  let staleRows; let key;
  try { staleRows = stale.agents; key = stale.keyOf.gone; } finally { stale.restore(); }
  const now = installBoard([{ name: 'gone', paneState: 'idle' }]);   // the person answered it meanwhile
  try {
    const card = now.agents.find((c) => c.sessionName === key);
    assert.ok(card, 'precondition: the same session is on the fresh read (else this passes for the wrong reason)');
    assert.notEqual(card.state, 'needs_you', 'precondition: the fresh card no longer shows the dialog');
    const d = fakeDeps();
    const attempts = new Map();
    let reads = 0;
    const { results } = class1.sweepOnce({ roster: staleRows, fresh: () => { reads += 1; return now.agents; }, attempts, now: 1e6, ...d });
    const r = results.find((x) => x.session === key);
    assert.equal(r.act, 'wait', 'an agent whose dialog was already answered was handled from the shared reading');
    assert.match(r.because, /fresh read no longer shows the dialog/);
    assert.deepEqual(d.calls, [], 'a trust write or a restart happened');
    assert.equal(attempts.size, 0, 'a held agent was counted as an attempt');
    assert.equal(reads, 1);
  } finally { now.restore(); }
});

test('kosmos#9486: still at the dialog on the fresh read: handled; a failed fresh read holds; nothing to handle reads nothing', () => {
  const b = installBoard([
    { name: 'still', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'also', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'calm', paneState: 'idle' },
  ]);
  try {
    let reads = 0;
    const d = fakeDeps();
    class1.sweepOnce({ roster: b.agents, fresh: () => { reads += 1; return b.agents; }, attempts: new Map(), now: 1e6, ...d });
    assert.deepEqual(d.calls.filter((c) => c[0] === 'restart').map((c) => c[1]).sort(), [b.keyOf.also, b.keyOf.still].sort());
    assert.equal(reads, 1, 'the cards were read again for each agent, not once a sweep');
    // A fresh read that throws, or answers no list, holds every handle.
    for (const fresh of [() => { throw new Error('tmux'); }, () => null]) {
      const d2 = fakeDeps();
      const attempts = new Map();
      const { results } = class1.sweepOnce({ roster: b.agents, fresh, attempts, now: 1e6, ...d2 });
      assert.deepEqual(d2.calls, [], 'a handle went ahead without a fresh read');
      assert.equal(attempts.size, 0);
      assert.match(results.find((x) => x.session === b.keyOf.still).because, /could not be read again/);
    }
    // Review 3: fresh() answering a promise holds every handle, and says why (this sweep is synchronous).
    const d3 = fakeDeps();
    const { results: r3 } = class1.sweepOnce({ roster: b.agents, fresh: async () => b.agents, attempts: new Map(), now: 1e6, ...d3 });
    assert.deepEqual(d3.calls, []);
    assert.match(r3.find((x) => x.session === b.keyOf.still).because, /answered a promise/);
    // Nobody to handle: fresh() is never asked.
    let quiet = 0;
    const calm = b.agents.filter((c) => c.sessionName === b.keyOf.calm);
    class1.sweepOnce({ roster: calm, fresh: () => { quiet += 1; return calm; }, attempts: new Map(), now: 1e6, ...fakeDeps() });
    assert.equal(quiet, 0, 'the cards were read again with nothing to handle');
  } finally { b.restore(); }
});

/* kosmos#9486 (#10056): an escalation is a red line a person reads, decided on a reading up to its TTL old. With
   fresh(), it stands only if the fresh card still plans the escalation. Two ticks restart, so the third plans one. */
function escalationBook(key) {
  const book = new Map();
  book.set(key, [1_000, 2_000]);   // two recent attempts: the next plan for a standing dialog is escalate
  return book;
}

test('kosmos#9486 (#10056): an escalation whose dialog was answered on the fresh read waits, logs nothing, counts nothing', () => {
  const stale = installBoard([{ name: 'escgone', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  let staleRows; let key;
  try { staleRows = stale.agents; key = stale.keyOf.escgone; } finally { stale.restore(); }
  const now = installBoard([{ name: 'escgone', paneState: 'idle' }]);
  try {
    assert.ok(now.agents.find((c) => c.sessionName === key), 'precondition: the same session is on the fresh read');
    // CONTROL: without fresh(), the stale reading escalates (so the arm below can fail).
    const control = class1.sweepOnce({ roster: staleRows, attempts: escalationBook(key), now: 3_000, ...fakeDeps() });
    assert.equal(control.results.find((x) => x.session === key).act, 'escalate', 'CONTROL: the stale reading does not plan an escalation');
    const logged = [];
    const book = escalationBook(key);
    const d = fakeDeps();
    const { results } = class1.sweepOnce({ roster: staleRows, fresh: () => now.agents, attempts: book, now: 3_000, ...d, log: (r) => logged.push(r) });
    const r = results.find((x) => x.session === key);
    assert.equal(r.act, 'wait', 'an escalation went out for a dialog already answered');
    assert.match(r.because, /no longer plans an escalation/);
    assert.deepEqual(logged, [], 'a red line was logged for it');
    assert.deepEqual(d.calls, []);
    assert.deepEqual(book.get(key), [1_000, 2_000], 'the attempt record changed');
  } finally { now.restore(); }
});

test('kosmos#9486 (#10056): still at the dialog on the fresh read, the escalation stands and its log reads the fresh card', () => {
  const b = installBoard([{ name: 'escstill', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const key = b.keyOf.escstill;
    const logged = [];
    let reads = 0;
    const d = fakeDeps();
    // The fresh card's evidence carries a marker the stale one lacks, so the log line shows which card it read.
    const freshCards = b.agents.map((c) => (c.sessionName === key ? { ...c, stateEvidence: String(c.stateEvidence) + ' [read again]' } : c));
    assert.ok(status.isTrustDialogEvidence(freshCards.find((c) => c.sessionName === key).stateEvidence), 'precondition: the marked evidence is still the trust dialog');
    const { results } = class1.sweepOnce({ roster: b.agents, fresh: () => { reads += 1; return freshCards; }, attempts: escalationBook(key), now: 3_000, ...d, log: (r) => logged.push(r) });
    assert.equal(results.find((x) => x.session === key).act, 'escalate');
    assert.equal(reads, 1);
    assert.equal(logged.length, 1);
    assert.equal(logged[0].act, 'escalate');
    assert.equal(logged[0].arm, 'trust-dialog');
    assert.match(logged[0].prompt, /^Quick safety check:/);
    assert.match(logged[0].prompt, /\[read/, 'the escalation log read the stale card, not the one that confirmed it');
    assert.deepEqual(d.calls, [], 'an escalation restarted something');
  } finally { b.restore(); }
});

test('kosmos#9486 (#10056) review 1: a fresh read that fails, or answers a promise, never hides an escalation: it is logged, marked not confirmed', () => {
  const b = installBoard([{ name: 'escfail', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const key = b.keyOf.escfail;
    for (const [fresh, why] of [[() => { throw new Error('tmux'); }, /not confirmed: the cards could not be read again/], [() => null, /not confirmed: the cards could not be read again/], [async () => b.agents, /not confirmed: fresh\(\) answered a promise/]]) {
      const logged = [];
      const { results } = class1.sweepOnce({ roster: b.agents, fresh, attempts: escalationBook(key), now: 3_000, ...fakeDeps(), log: (r) => logged.push(r) });
      const r = results.find((x) => x.session === key);
      assert.equal(r.act, 'escalate', 'a broken fresh read hid the escalation');
      assert.match(r.because, why);
      assert.equal(logged.length, 1);
      assert.match(logged[0].because, why);
    }
    // Review 2: a failed read is not taken as a confirmation: the next tick reads again, and its line is still marked.
    const book = escalationBook(key);
    let reads = 0;
    const logged = [];
    const broken = () => { reads += 1; throw new Error('tmux'); };
    for (const now of [3_000, 63_000]) class1.sweepOnce({ roster: b.agents, fresh: broken, attempts: book, now, ...fakeDeps(), log: (r) => logged.push(r) });
    assert.equal(reads, 2, 'a failed fresh read was cached as a confirmation');
    assert.equal(logged.length, 2);
    for (const r of logged) assert.match(r.because, /not confirmed/, 'a later tick logged the escalation as if confirmed');
  } finally { b.restore(); }
});

test('kosmos#9486 (#10056) review 1: an escalating agent missing from the fresh read waits (it left); a restart in the same sweep shares the one read', () => {
  const stale = installBoard([
    { name: 'escleft', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
    { name: 'restartme', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN },
  ]);
  try {
    const left = stale.keyOf.escleft;
    const other = stale.keyOf.restartme;
    const freshCards = stale.agents.filter((c) => c.sessionName !== left);
    let reads = 0;
    const d = fakeDeps();
    const logged = [];
    const { results } = class1.sweepOnce({ roster: stale.agents, fresh: () => { reads += 1; return freshCards; }, attempts: escalationBook(left), now: 3_000, ...d, log: (r) => logged.push(r) });
    const r = results.find((x) => x.session === left);
    assert.equal(r.act, 'wait');
    assert.match(r.because, /fresh read no longer shows the dialog/);
    assert.equal(logged.filter((x) => x.act === 'escalate').length, 0);
    assert.deepEqual(d.calls.filter((c) => c[0] === 'restart').map((c) => c[1]), [other], 'the other agent was not restarted');
    assert.equal(reads, 1, 'the escalation and the restart read the cards separately');
  } finally { stale.restore(); }
});

test('kosmos#9486 (#10056) review 1: a confirmed escalation is not read again on later ticks; a new episode is', () => {
  const b = installBoard([{ name: 'escrepeat', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const key = b.keyOf.escrepeat;
    const book = escalationBook(key);
    let reads = 0;
    const fresh = () => { reads += 1; return b.agents; };
    const logged = [];
    for (const now of [3_000, 63_000, 123_000]) class1.sweepOnce({ roster: b.agents, fresh, attempts: book, now, ...fakeDeps(), log: (r) => logged.push(r) });
    assert.equal(logged.filter((x) => x.act === 'escalate').length, 3, 'the escalation stopped being logged each tick');
    assert.equal(reads, 1, 'a standing escalation took a blocking fresh read every tick');
    // A new episode (a later attempt in the book) is confirmed afresh.
    book.set(key, [100_000, 110_000]);
    class1.sweepOnce({ roster: b.agents, fresh, attempts: book, now: 120_000, ...fakeDeps() });
    assert.equal(reads, 2, 'a new escalation episode was not confirmed on a fresh read');
    // CONTROL: a different book (a fresh board) confirms again.
    class1.sweepOnce({ roster: b.agents, fresh, attempts: escalationBook(key), now: 3_000, ...fakeDeps() });
    assert.equal(reads, 3);
  } finally { b.restore(); }
});

test('kosmos#9486 (#10056) review 1: a restart log names the card that was acted on, as the escalation log does', () => {
  const b = installBoard([{ name: 'rslog', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const key = b.keyOf.rslog;
    const freshCards = b.agents.map((c) => (c.sessionName === key ? { ...c, stateEvidence: String(c.stateEvidence).replace('Quick safety check:', 'Quick safety check: [read] ') } : c));
    assert.ok(status.isTrustDialogEvidence(freshCards.find((c) => c.sessionName === key).stateEvidence), 'precondition: still the trust dialog');
    const logged = [];
    class1.sweepOnce({ roster: b.agents, fresh: () => freshCards, attempts: new Map(), now: 1e6, ...fakeDeps(), log: (r) => logged.push(r) });
    assert.equal(logged.length, 1);
    assert.equal(logged[0].act, 'trust-and-restart');
    assert.match(logged[0].prompt, /\[read\]/, 'the restart log read the shared reading, not the card it acted on');
  } finally { b.restore(); }
});

test('kosmos#9486 (#10056) review 3: a fresh card that cannot be planned never holds an escalation; confirmations leave with the book entry', () => {
  const b = installBoard([{ name: 'escthrow', paneState: 'needs_you', screen: TRUST_DIALOG_SCREEN }]);
  try {
    const key = b.keyOf.escthrow;
    const bad = b.agents.map((c) => (c.sessionName === key ? Object.defineProperty({ ...c }, 'state', { get() { throw new Error('bad card'); } }) : c));
    const logged = [];
    const book = escalationBook(key);
    const { results } = class1.sweepOnce({ roster: b.agents, fresh: () => bad, attempts: book, now: 3_000, ...fakeDeps(), log: (r) => logged.push(r) });
    const r = results.find((x) => x.session === key);
    assert.equal(r.act, 'escalate', 'an unplannable fresh card hid the escalation');
    assert.match(r.because, /not confirmed: its fresh card could not be planned/);
    assert.equal(logged.length, 1);
    // A confirmed episode, then the book entry ages out: a later episode is confirmed afresh (the record went too).
    let reads = 0;
    const fresh = () => { reads += 1; return b.agents; };
    const book2 = escalationBook(key);
    class1.sweepOnce({ roster: b.agents, fresh, attempts: book2, now: 3_000, ...fakeDeps() });
    assert.equal(reads, 1);
    class1.sweepOnce({ roster: [], fresh, attempts: book2, now: 10 * 60 * 60 * 1000, ...fakeDeps() });   // hours later: pruned
    assert.equal(book2.has(key), false, 'precondition: the attempts aged out of the book');
    book2.set(key, [1_000, 2_000]);   // the same episode key again, as after a restart that lost its newer stamps
    class1.sweepOnce({ roster: b.agents, fresh, attempts: book2, now: 3_000, ...fakeDeps() });
    assert.equal(reads, 2, 'a confirmation outlived its book entry');
  } finally { b.restore(); }
});
