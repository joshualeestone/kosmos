'use strict';
/*
 * kosmos#11999: Auto-save restarts the agent once its handoff is written. Josh, through Splinter 2026-12-30 11:05: "this
 * should be happening automatically". Before this, Auto-save (#1724) only ASKED for a handoff at 85, 90, 95 and 100%;
 * nothing ever restarted the agent (measured on the card from git history: no commit ever did), so an agent could sit
 * at 100% for hours and its person was told to press Restart under Fresh start.
 *
 * PART OF AUTO-SAVE, NO SWITCH OF ITS OWN (Josh's simplification rule): with Auto-save on, an agent asked for its
 * handoff is restarted once ALL of these hold, read on the board's own row:
 *   1. its handoff was written (appeared, or rewritten) since Kosmos asked for it (handoff-restart.handoffIsFresh, the
 *      same test the restart dialog's "Write a handoff, then restart" and an account move use);
 *   2. it is idle: its turn has ended (assigner.idleCard: a card of ours, a fresh idle reading, never a remembered one);
 *   3. it has nothing running: no background command, no helper agent, no long tool step (restartrunning.runningLines,
 *      kosmos#11913). A row that gives no reading of that (null) is never restarted: never on a maybe. Nor is one with
 *      words sitting unsent in its box (the card's unsentInput, and a live read of the box just before the restart):
 *      they are a person's or a peer's, and a restart would drop them (the Auto-balance mover's rule, autobalance.js);
 *   4. 1 to 3 held on STEADY_PASSES passes in a row (a pass a minute) with the handoff file unchanged between them, so a
 *      handoff written in two edits, or an agent between two turns, is not cut off;
 *   5. and again on a fresh reading just before the restart (the caller's job: `fresh` below).
 * It never interrupts: an agent that keeps working is waited for, however long. One restart a pass across all agents.
 *
 * WHO: a Claude agent only (the card's runner). Condition 3 reads Claude Code's own footer and transcript; another
 * runner's row has no such reading, so "nothing running" would be a guess there. Mac and Linux only: a Windows row
 * gives no reading (runningLines answers null), and the caller does not run the pass there.
 *
 * WHEN IT STOPS WAITING: the agent's fill drops under the threshold (it compacted), its session start changes (it was
 * restarted another way: that session must not be restarted for the old one's handoff), its card goes away (removed),
 * a restart answered PARTIAL (it may have happened: the caller says so in words true either way), or a restart that
 * was refused has been tried MAX_TRIES times on this climb (the caller then tells the agent to carry on, and its
 * person how to restart it), or the person pressed Clear (the caller removes the wait, so nothing is said) or Compact
 * (the caller marks it ended with endedBy 'compact', kosmos#12005). A new climb asks again and waits again.
 *
 * PURE: every read and act is injected, so a pass is tested without a board, a clock, a disk or tmux.
 */
const { handoffIsFresh } = require('./handoff-restart');

const STEADY_PASSES = 2;
const MAX_TRIES = 3;
const MIN_GAP_MS = 45 * 1000;   // two steady passes are at least this far apart (one a minute, with slack)

/**
 * Record that Kosmos asked this agent for its handoff. Only the climb's FIRST ask sets the baseline: a later band's ask
 * on the same climb keeps it, so a handoff written after the 85% ask still counts at the 90% ask.
 * @param {Map} pending  session -> entry (mutated)
 * @param {string} session
 * @param {{before:{exists:boolean,mtimeMs:?number}, path:string, at:number, fill:number}} ask
 */
function noteAsked(pending, session, ask) {
  if (!(pending instanceof Map) || !session || !ask || !ask.before) return false;
  if (pending.has(session) && pending.get(session).ended !== true) {
    const e = pending.get(session);
    if (Number.isFinite(ask.fill)) e.fill = ask.fill;
    /* Review 5: a later band's prompt asks it to refresh the handoff and starts a turn; the minute's restart pass can read
       the same cached, pre-prompt idle row seconds later. So the steady count starts again from this ask. Review 10: only a
       prompt known to have landed (`placed`): an unconfirmed one is sent again every minute (its band does not advance),
       and resetting on each would never let the count reach STEADY_PASSES; the idle, box and handoff checks still see any
       turn it started. */
    if (ask.placed !== false) e.steady = 0;
    return false;
  }
  // start: the session's start, read on the first pass (the ask's send cannot wait for it); a different one later is a new session.
  pending.set(session, { before: ask.before, path: ask.path, at: ask.at, fill: ask.fill, steady: 0, lastMtime: null, tries: 0, start: null });
  return true;
}

/**
 * Whether one agent is ready to be restarted now, from its card and its handoff file now. Mutates the entry's
 * steady-pass count. Returns { ready: true } or { ready: false, why, drop? } (drop: stop waiting on this climb).
 */
function judge(entry, card, threshold, snapNow, running, isIdle, complete, now) {
  /* Review 2: a card missing from a read that could not account for every pane (the roster's `complete`, kosmos#9217)
     is not gone: it waits. Only a complete read that lacks it drops the wait. */
  if (!card) {
    if (complete !== false) return { ready: false, why: 'its card is gone', drop: true };
    entry.steady = 0;   // review 4: a pass it was missing from breaks "in a row"
    return { ready: false, why: 'it was not in this reading' };
  }
  const runner = card.runner == null ? 'claude' : String(card.runner);
  if (runner !== 'claude') return { ready: false, why: 'only a Claude agent is restarted on its own', drop: true };
  // Review 5: no longer one the idle test can pass (not ours, or switched off since the ask): it would wait with no end.
  if (card.isNamedOurs !== true || (card.swarm && card.swarm.active === false)) return { ready: false, why: 'it is no longer an agent Kosmos restarts (switched off, or not ours)', drop: true };
  const fill = card.context && Number.isFinite(card.context.percent) ? card.context.percent : null;
  if (fill !== null && fill < threshold) return { ready: false, why: 'its memory is no longer over the threshold', drop: true, tellAgent: true };
  // Review 10: the minute's sweep saw its memory fall since the ask (its climb ended), so this ask's handoff is not this climb's.
  if (entry.ended === true) return { ready: false, why: entry.endedBy === 'compact' ? 'it was sent /compact since the ask' : 'its memory fell under the threshold since the ask', drop: true, tellAgent: true };
  const reset = (why) => { entry.steady = 0; return { ready: false, why }; };
  /* Review 8: no fill reading is never "full". A cleared session (Clear, or /clear) reads null until its first turn, with
     the same tmux start, so restarting on null would undo the clear and point it at the old handoff. It waits, without
     dropping: an agent whose reading is merely late keeps its place. */
  if (fill === null) return reset('its memory could not be read');
  if (!handoffIsFresh(entry.before, snapNow)) return reset('its handoff is not written yet');
  if (!isIdle(card)) return reset('it is working');
  if (card.state === 'stopped') return reset('it is stopped');   // review 11: runningLines answers null for a stopped card on purpose
  const r = running(card);
  if (!Array.isArray(r)) return reset('what it has running could not be read');
  if (r.length) return reset('it has ' + r.join(' and ') + ' running');
  if (card.unsentInput) return reset('it has words unsent in its box');
  const mt = snapNow && Number.isFinite(snapNow.mtimeMs) ? snapNow.mtimeMs : null;
  /* Review 2: a pass counts as a new steady one only MIN_GAP_MS after the last counted one, so two passes run seconds
     apart (a slow minute's tick catching up) do not count as two minutes. `now` is the pass's clock. */
  if (entry.steady === 0 || mt !== entry.lastMtime) { entry.steady = 1; entry.lastMtime = mt; entry.countedAt = now; }
  // Review 17: with no clock reading the gap cannot be shown, so no new steady pass is counted (it waits).
  else if (Number.isFinite(now) && Number.isFinite(entry.countedAt) && now - entry.countedAt >= MIN_GAP_MS) { entry.steady += 1; entry.countedAt = now; }
  if (entry.steady < STEADY_PASSES) return { ready: false, why: 'ready; checking once more next minute' };
  return { ready: true };
}

/**
 * One pass. At most one restart. Never throws.
 * o = {
 *   pending: Map (mutated), roster: cards, threshold,
 *   snap(session) -> {exists, mtimeMs}, running(card) -> array|null, isIdle(card) -> boolean,
 *   allowedNow() -> {ok, because}   quiet hours and the usage cap, read before anything is restarted,
 *   heldByMove(session) -> boolean, fresh() -> Promise<cards|null>,
 *   restart(session, start) -> Promise<{outcome,because,cannotStart?}>   start: the session's start read this pass, or null,
 *   now() -> ms   the pass's clock (default Date.now), optional,
 *   startOf(session) -> Promise<?number>   the session's start (a change is a new session), optional,
 *   boxEmpty(card) -> boolean   a live read of its input box, just before the restart (false for unread or holding text),
 *   RESTARTED, PARTIAL,
 * }
 * Returns { acts: [{ session, act: 'wait'|'dropped'|'restarted'|'maybe-restarted'|'not-restarted'|'gave-up', why, fill, path,
 *   outcome, cannotStart?, tellAgent? (a dropped wait the asked session is to be told of), endedBy? ('compact': a dropped
 *   wait a Compact ended, kosmos#12005), changed? (a wait whose reason changed: logLine logs it) }] }.
 */
async function passOnce(o) {
  const out = await passOnceInner(o);
  /* Review 6: a wait is logged only when its reason changes (logLine reads `changed`), so an agent that is never restarted
     still leaves a trace in the board log, without a line every minute. */
  try {
    for (const a of out.acts) {
      if (a.act !== 'wait') continue;
      const e = o.pending.get(a.session);
      if (!e) continue;
      // Review 14: a long step's phrase carries its duration ("running for 6 minutes"), which is not a new reason.
      const key = String(a.why || '').replace(/, running for [^,)]*/g, '');
      if (e.lastWhyKey !== key) { a.changed = true; e.lastWhyKey = key; }
      e.lastWhy = a.why;
      /* kosmos#12016, for stuckFor: a failing wait counts only while the agent is idle with nothing running (judge's
         first reason can hide "it is working"), and failingSince is when that stretch began. */
      let busy = false;
      if (FAILING_WAITS.has(a.why) || NEUTRAL_WAITS.has(a.why)) try {
        const card = (o.roster || []).find((c) => c && c.sessionName === a.session);
        const r = card ? o.running(card) : null;
        busy = !!card && (!o.isIdle(card) || (Array.isArray(r) && r.length > 0));
      } catch { busy = false; }
      /* A ready pass disproves the earlier reasons (the handoff is written, the box is empty) and keeps only a fallback at
         the last check, which a ready pass is expected to precede. */
      const disproved = NEUTRAL_WAITS.has(a.why) && !LAST_CHECK_WAITS.has(e.lastFailingWhy);
      if (busy || disproved || (!FAILING_WAITS.has(a.why) && !NEUTRAL_WAITS.has(a.why))) { e.lastFailingWhy = null; e.failingSince = null; }
      // Working again (or any designed wait) after a refusal: the refusal is no longer what holds it.
      if (busy || (!FAILING_WAITS.has(a.why) && !NEUTRAL_WAITS.has(a.why))) e.lastRefusal = null;
      else if (FAILING_WAITS.has(a.why)) {
        if (!e.lastFailingWhy) e.failingSince = Date.now();   // the wall clock, as autosaveMemoryText's `now`
        e.lastFailingWhy = a.why;
      }
    }
  } catch { /* best effort */ }
  return out;
}
async function passOnceInner(o) {
  const acts = [];
  try {
    if (!o || !(o.pending instanceof Map) || !Array.isArray(o.roster)) return { acts };
    const ready = [];
    let nowMs = null;
    try { nowMs = typeof o.now === 'function' ? o.now() : Date.now(); } catch { nowMs = null; }
    for (const [session, entry] of [...o.pending]) {
      const card = o.roster.find((c) => c && c.sessionName === session) || null;
      if (typeof o.startOf === 'function') {
        let start = null;
        try { start = await o.startOf(session); } catch { start = null; }
        if (Number.isFinite(start)) {
          /* Review 6: the first start read is the baseline only if that session was already up at the ask (ms, with a
             second of slack, as the pickup's own test); one started after it was restarted another way meanwhile. */
          if (!Number.isFinite(entry.start) && Number.isFinite(entry.at) && start > entry.at + 1000) { o.pending.delete(session); acts.push({ session, act: 'dropped', why: 'it was restarted another way since the ask' }); continue; }
          if (!Number.isFinite(entry.start)) entry.start = start;
          else if (start !== entry.start) { o.pending.delete(session); acts.push({ session, act: 'dropped', why: 'it was restarted another way since the ask' }); continue; }
        }
        if (o.pending.get(session) !== entry) continue;   // kosmos#12005: a Clear removed it (or a new ask replaced it) during the read
      }
      let snapNow = null;
      try { snapNow = o.snap(session); } catch { snapNow = null; }
      let v;
      try { v = judge(entry, card, o.threshold, snapNow, (c) => { try { return o.running(c); } catch { return null; } }, (c) => { try { return o.isIdle(c) === true; } catch { return false; } }, o.roster.complete, nowMs); }
      catch { v = { ready: false, why: 'it could not be read' }; }
      /* Review 11: told only when the session is known to be the one asked (its start read and unchanged): an unreadable start
         could be a fresh session that never heard of the restart. Review 13: nor after a wait on an unread memory, which is
         how a Clear (same session, new conversation) shows before its low reading. */
      if (v.drop) { o.pending.delete(session); acts.push({ session, act: 'dropped', why: v.why, tellAgent: v.tellAgent === true && Number.isFinite(entry.start) && entry.lastWhy !== 'its memory could not be read', ...(entry.endedBy ? { endedBy: entry.endedBy } : {}) }); continue; }
      if (!v.ready) { acts.push({ session, act: 'wait', why: v.why }); continue; }
      ready.push(session);
    }
    if (!ready.length) return { acts };
    let allowed = { ok: true };
    try { allowed = o.allowedNow() || { ok: true }; } catch { allowed = { ok: true }; }
    if (allowed.ok !== true) {
      for (const session of ready) acts.push({ session, act: 'wait', why: 'not now: ' + (allowed.because || 'Kosmos is not starting agents just now') });
      return { acts };
    }
    const held = new Set(ready.filter((s) => { try { return o.heldByMove(s) === true; } catch { return true; } }));
    const session = ready.find((s) => !held.has(s));
    for (const s of ready) if (s !== session) acts.push({ session: s, act: 'wait', why: held.has(s) ? 'an account move holds it' : 'one restart a minute; its turn comes next' });
    if (!session) return { acts };
    const entry = o.pending.get(session);
    if (!entry) return { acts };   // kosmos#12005: a Clear removed it during an earlier agent's read
    // Condition 5: a fresh reading just before the restart, so an agent that took up work in the last seconds is left.
    let now = null;
    try { now = await o.fresh(); } catch { now = null; }
    const card = Array.isArray(now) ? now.find((c) => c && c.sessionName === session) || null : null;
    const r = card ? (() => { try { return o.running(card); } catch { return null; } })() : null;
    const fill = card && card.context && Number.isFinite(card.context.percent) ? card.context.percent : null;
    // Review 9: the Claude-only premise read again too (isIdle already covers ours and switched off).
    const claudeNow = !!card && (card.runner == null || String(card.runner) === 'claude');
    const idleNow = claudeNow && (() => { try { return o.isIdle(card) === true; } catch { return false; } })();
    // The fresh read took time: an account move may have taken the agent meanwhile (restartAsync does not refuse a HELD one).
    const heldNow = (() => { try { return o.heldByMove(session) === true; } catch { return true; } })();
    /* Review 11: the fresh read awaited, and the minute's sweep may have run meanwhile (a slow callback): a later band's
       placed prompt resets the count, and a new climb replaces the entry. Either means this judgement is stale. */
    const sameWait = o.pending.get(session) === entry && entry.steady >= STEADY_PASSES && entry.ended !== true;   // kosmos#12005: a Compact during the fresh read
    const boxEmpty = !!card && !card.unsentInput && (() => { try { return o.boxEmpty(card) === true; } catch { return false; } })();
    // Review 7: condition 1 is read again too: the handoff still fresh and unchanged since the last steady pass.
    const snapLast = (() => { try { return o.snap(session); } catch { return null; } })();
    const handoffSame = handoffIsFresh(entry.before, snapLast) && Number.isFinite(snapLast && snapLast.mtimeMs) && snapLast.mtimeMs === entry.lastMtime;
    if (!idleNow || !Array.isArray(r) || r.length || fill === null || fill < o.threshold || heldNow || !boxEmpty || !handoffSame || !sameWait) {
      if (o.pending.get(session) === entry) entry.steady = 0;
      // kosmos#12016: working is a designed wait; a fresh read that failed or lost the card is not (it stays failing).
      const workingNow = !!card && claudeNow && (!idleNow || (Array.isArray(r) && r.length > 0));
      /* kosmos#12005: a wait a Compact ended, or a Clear removed, during the fresh read is said first. Neither reason is in
         FAILING_WAITS or NEUTRAL_WAITS, so passOnce clears the failing state of an ended entry; a removed one it skips, so
         `changed` is set here for the board log. */
      acts.push({ session, act: 'wait', ...(o.pending.has(session) ? {} : { changed: true }), why: entry.ended === true ? 'its wait ended just before the restart' : !o.pending.has(session) ? 'its wait was removed just before the restart' : !sameWait ? 'it was asked again just before the restart' : heldNow ? 'an account move took it just before the restart' : !handoffSame ? 'its handoff changed just before the restart' : workingNow ? 'it was working just before the restart' : 'it held text in its box, or could not be read, just before the restart' });
      return { acts };
    }
    let out = null;
    try { out = await o.restart(session, Number.isFinite(entry.start) ? entry.start : null); } catch (err) { out = { outcome: 'error', because: String((err && err.message) || err) }; }
    if (out && out.outcome === o.RESTARTED) {
      o.pending.delete(session);
      acts.push({ session, act: 'restarted', fill: fill !== null ? fill : entry.fill, path: entry.path, outcome: out.outcome });
      return { acts };
    }
    const why = (out && out.because) || 'the restart did not answer';
    /* PARTIAL: it may have happened (the window closed and the start did not confirm, or it ran out of time). Not tried
       again on this ask: the caller tells the agent in words true in either session. A later band's ask on the same climb
       may restart it again (review 3): if it is still over the threshold, the restart never happened. */
    if (out && out.outcome === o.PARTIAL) {
      o.pending.delete(session);
      acts.push({ session, act: 'maybe-restarted', why, path: entry.path, outcome: out.outcome, cannotStart: out.cannotStart === true });
      return { acts };
    }
    entry.tries += 1;
    entry.steady = 0;
    entry.lastRefusal = why;   // kosmos#12016: what failed, for stuckNote (the next pass's wait reason is not this)
    /* Review 2: a restart that says it can never start this agent (cannotStart: no launch job, a window it cannot tie to
       the agent) is given up at once; trying twice more cannot help. */
    const never = !!(out && out.cannotStart === true);
    if (never || entry.tries >= MAX_TRIES) { o.pending.delete(session); acts.push({ session, act: 'gave-up', why, outcome: out && out.outcome, cannotStart: never }); }
    else acts.push({ session, act: 'not-restarted', why, outcome: out && out.outcome });
    return { acts };
  } catch { return { acts }; }
}

/* kosmos#12016 (Josh 12-30: a restart happens in the background, and the person hears only of a failure): the line in
   each room the agent is on (or its direct conversation when it is on none) when the agent restarted but its fresh
   session was NOT pointed at the handoff. A restart whose pointer landed gets no line at all. Kosmos's own words. */
function pointerMissedNote(name) {
  const named = String(name || '').trim() || 'an agent';
  return 'Kosmos restarted ' + named + ' after its Auto-save handoff, but could not point its fresh session at the handoff.'
    + ' Ask it to read its handoff before it carries on.';
}

/* kosmos#12016: a restart Kosmos promised is STUCK, and told in the agent's direct conversation, only when it is failing,
   never while it waits as designed (it is working, it has something running, quiet hours or the usage cap: "it never
   interrupts"). Failing: a restart that was tried and refused (lastRefusal, before the give-up), or a stretch of STUCK_MS
   (from failingSince) with the agent idle and nothing running, on one of FAILING_WAITS (the handoff never written, words left in its box, what it
   runs unreadable). An unreadable memory is not one: a Clear gives it by design, and the direct conversation shows no
   line without a reading anyway. stuckFor says which, or null. */
const STUCK_MS = 30 * 60 * 1000;
const FAILING_WAITS = new Set(['its handoff is not written yet', 'it has words unsent in its box',
  'what it has running could not be read',
  'it held text in its box, or could not be read, just before the restart', 'its handoff changed just before the restart']);
const LAST_CHECK_WAITS = new Set(['it held text in its box, or could not be read, just before the restart',
  'its handoff changed just before the restart']);
/* Waits that say nothing either way (a ready pass, a fresh ask): they neither set nor clear lastFailingWhy, so a restart
   that keeps falling back at the last check is still seen as failing between its fallbacks. Any other wait is by design
   and clears it. passOnce keeps lastFailingWhy. */
const NEUTRAL_WAITS = new Set(['ready; checking once more next minute', 'it was asked again just before the restart']);
function stuckFor(entry, idle, now) {
  if (!entry || entry.ended === true) return null;
  if (typeof entry.lastRefusal === 'string' && entry.lastRefusal) return { why: entry.lastRefusal, minutes: null, fromRefusal: true };
  const why = typeof entry.lastFailingWhy === 'string' ? entry.lastFailingWhy : null;
  const since = entry.failingSince;
  if (idle !== true || !why || !Number.isFinite(since) || !Number.isFinite(now) || now - since < STUCK_MS) return null;
  return { why, minutes: Number.isFinite(entry.at) ? (now - entry.at) / 60000 : null };
}
/* The words, Kosmos's own. Not posted: derived on each read, gone once the restart happens or the climb ends. */
function stuckNote(name, minutes, why, boxHolds) {
  const named = String(name || '').trim() || 'this agent';
  const mins = Number.isFinite(minutes) && minutes >= 1 ? Math.floor(minutes) : null;
  const said = String(why || '').replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  return 'Kosmos asked ' + named + ' for its Auto-save handoff' + (mins ? ' ' + mins + ' minutes ago' : '')
    + ' and has not been able to restart it yet' + (said ? ' (' + said.slice(0, 200) + ')' : '') + '.'
    + (said === 'it has words unsent in its box' ? BOX_STEP : boxHolds === true ? BOX_HOLDS : BOX_WAITS.has(said) ? BOX_FIRST : '')
    + (said === 'it has words unsent in its box' ? '' : ' If it does not restart, open ' + (named === 'this agent' ? 'its' : named + '\u2019s')
      + ' AI Settings in Kosmos on your computer, press Restart under Fresh start, then choose \u201cWrite a handoff, then restart\u201d.');
}
/* kosmos#12016: words left in the agent's box hold the restart dialog's ask too (chat.deliverAsync refuses on them), so the
   step for a box is to send or clear them; Kosmos then restarts it by itself. */
const BOX_WAITS = new Set(['it has words unsent in its box', 'it held text in its box, or could not be read, just before the restart']);
// Only when the box is all that holds it (judge reaches that reason after the handoff is written) is the restart promised.
const BOX_STEP = ' Send or clear the words in its box, and Kosmos restarts it by itself once the box is empty.';
// boxHolds: the card shows unsent words whatever the reason (judge may name another reason first); they block the dialog too.
const BOX_HOLDS = ' Its box holds words that were never sent: send or clear them first.';
const BOX_FIRST = ' If its box holds words, send or clear them first.';
/* kosmos#12016: when every ask of the climb has reached nothing for STUCK_MS (`input`: the last was held by words left in
   its box), the restart cannot even begin, so that is told too, in fixed words (a delivery's own reason can carry
   internal detail). */
function heldNote(name, minutes, input) {
  const named = String(name || '').trim() || 'this agent';
  const mins = Number.isFinite(minutes) && minutes >= 1 ? Math.floor(minutes) : null;
  const head = 'Kosmos has not been able to ask ' + named + ' for its Auto-save handoff' + (mins ? ' for ' + mins + ' minutes' : '');
  if (input !== false) return head + ', because its box holds words that were never sent, so it cannot restart it yet.'
    + ' Send or clear them, and Kosmos asks for the handoff and restarts it by itself.';
  // Any other failed ask (a scrolled window, a failed send): the restart dialog sends the same way, so it is not offered.
  return head + ', so it cannot restart it yet. Kosmos keeps trying. If nothing changes, look at '
    + (named === 'this agent' ? 'its' : named + '\u2019s') + ' window in Kosmos on your computer: it may be scrolled up or waiting on something.';
}
/* To the agent, when its restart was given up (refused MAX_TRIES times): it was told Kosmos would restart it, so it is
   told that will not happen and to carry on. */
function carryOnLine() {
  return 'Kosmos could not restart you after your handoff, so carry on with your work in this session.'
    + ' Your handoff stays where you wrote it; refresh it as the work moves.';
}
/* To the person, in each room the agent is on (or its direct conversation when it is on none): what to do instead. */
function gaveUpNote(name, why, cannotStart) {
  const named = String(name || '').trim() || 'An agent';
  const said = String(why || '').replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  const head = 'Kosmos could not restart ' + named + ' after it wrote its handoff' + (said ? ' (' + said.slice(0, 200) + ')' : '') + '.';
  // Review 2: the restart dialog needs the same launch job, so it is not offered when the restart said it cannot start it.
  if (cannotStart === true) return head;
  return head
    + ' To start it fresh without losing its place, open its AI Settings in Kosmos on your computer, press Restart under'
    + ' Fresh start, then choose \u201cWrite a handoff, then restart\u201d.';
}
/* To the person after a PARTIAL restart (review 2: it may have failed, and the agent's own line may reach nothing if the
   window closed). True whichever way it went. */
function maybeRestartedNote(name, cannotStart) {
  const named = String(name || '').trim() || 'An agent';
  const head = 'Kosmos tried to restart ' + named + ' after it wrote its handoff, but could not confirm the restart finished.';
  // Review 4: a PARTIAL that cannot start it again (its launch file gone) is not sent to a restart that would refuse too.
  if (cannotStart === true) return head;
  return head
    + ' If ' + named + ' does not answer, open its AI Settings in Kosmos on your computer and press Restart under Fresh start.';
}
/* To each agent still waiting when Auto-save is switched off (review 11): it was told Kosmos would restart it. */
function autoSaveOffLine() {
  return 'Auto-save was switched off, so Kosmos will not restart you for this handoff. Carry on with your work in this session.';
}
/* kosmos#12005: after the Compact button, true whether or not the compaction worked. */
function compactSentLine() {
  return 'You were sent /compact, so Kosmos will not restart you for this handoff. Carry on with your work in this session.';
}
/* To the agent whose wait was dropped because its memory fell under the threshold (it compacted, or review 16: the person
   raised the level): it was told Kosmos would restart it, so it is told not to wait for that (review 9). */
function notRestartingLine() {
  return 'Your memory is under the Auto-save level now, so Kosmos will not restart you for this handoff. Carry on with your work in this session.';
}
/* To the agent after a PARTIAL restart: it reaches the old session or the new one, so it is true in both. */
function maybeRestartedLine(path) {
  return 'Your restart after your handoff may not have finished. If you are still in the same session as before, carry on'
    + ' with your work.' + (path ? ' If you have just started, read your handoff at ' + path + ' first, then continue from where it says.' : '');
}

/* The board log line for one act, or '' for one not worth a line (a wait, said only when its reason changes). */
function logLine(a) {
  if (!a || !a.session) return '';
  if (a.act === 'wait') return a.changed === true ? 'autorestart: ' + a.session + ' waiting (' + String(a.why || '').replace(/\s+/g, ' ').slice(0, 200) + ')\n' : '';
  if (a.act === 'restarted') return 'autorestart: ' + a.session + ' restarted with its handoff at ' + Math.round(Number(a.fill)) + '%\n';
  if (a.act === 'not-restarted' || a.act === 'gave-up' || a.act === 'dropped' || a.act === 'maybe-restarted') return 'autorestart: ' + a.session + ' ' + a.act + ' (' + String(a.why || '').replace(/\s+/g, ' ').slice(0, 200) + ')\n';
  return '';
}

module.exports = { noteAsked, judge, passOnce, pointerMissedNote, stuckNote, stuckFor, heldNote, FAILING_WAITS, NEUTRAL_WAITS, STUCK_MS, carryOnLine, gaveUpNote, maybeRestartedLine, logLine, maybeRestartedNote, notRestartingLine, compactSentLine, autoSaveOffLine, STEADY_PASSES, MAX_TRIES, MIN_GAP_MS };
