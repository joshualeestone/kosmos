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
 *      kosmos#11913). A row that gives no reading of that (null) is never restarted: never on a maybe;
 *   4. 1 to 3 held on STEADY_PASSES passes in a row (a pass a minute) with the handoff file unchanged between them, so a
 *      handoff written in two edits, or an agent between two turns, is not cut off;
 *   5. and again on a fresh reading just before the restart (the caller's job: `fresh` below).
 * It never interrupts: an agent that keeps working is waited for, however long. One restart a pass across all agents.
 *
 * WHO: a Claude agent only (the card's runner). Condition 3 reads Claude Code's own footer and transcript; another
 * runner's row has no such reading, so "nothing running" would be a guess there. Mac and Linux only: a Windows row
 * gives no reading (runningLines answers null), and the caller does not run the pass there.
 *
 * WHEN IT STOPS WAITING: the agent's fill drops under the threshold (it compacted, or was restarted another way: its new
 * session must not be restarted for the old one's handoff), its card goes away (removed), or a restart that did not
 * come back RESTARTED has been tried MAX_TRIES times on this climb. A new climb asks again and waits again.
 *
 * PURE: every read and act is injected, so a pass is tested without a board, a clock, a disk or tmux.
 */
const { handoffIsFresh } = require('./handoff-restart');

const STEADY_PASSES = 2;
const MAX_TRIES = 3;

/**
 * Record that Kosmos asked this agent for its handoff. Only the climb's FIRST ask sets the baseline: a later band's ask
 * on the same climb keeps it, so a handoff written after the 85% ask still counts at the 90% ask.
 * @param {Map} pending  session -> entry (mutated)
 * @param {string} session
 * @param {{before:{exists:boolean,mtimeMs:?number}, path:string, at:number, fill:number}} ask
 */
function noteAsked(pending, session, ask) {
  if (!(pending instanceof Map) || !session || !ask || !ask.before) return false;
  if (pending.has(session)) { const e = pending.get(session); if (Number.isFinite(ask.fill)) e.fill = ask.fill; return false; }
  pending.set(session, { before: ask.before, path: ask.path, at: ask.at, fill: ask.fill, steady: 0, lastMtime: null, tries: 0 });
  return true;
}

/**
 * Whether one agent is ready to be restarted now, from its card and its handoff file now. Mutates the entry's
 * steady-pass count. Returns { ready: true } or { ready: false, why, drop? } (drop: stop waiting on this climb).
 */
function judge(entry, card, threshold, snapNow, running, isIdle) {
  if (!card) return { ready: false, why: 'its card is gone', drop: true };
  const runner = card.runner == null ? 'claude' : String(card.runner);
  if (runner !== 'claude') return { ready: false, why: 'only a Claude agent is restarted on its own', drop: true };
  const fill = card.context && Number.isFinite(card.context.percent) ? card.context.percent : null;
  if (fill !== null && fill < threshold) return { ready: false, why: 'its memory is no longer over the threshold', drop: true };
  const reset = (why) => { entry.steady = 0; return { ready: false, why }; };
  if (!handoffIsFresh(entry.before, snapNow)) return reset('its handoff is not written yet');
  if (!isIdle(card)) return reset('it is working');
  const r = running(card);
  if (!Array.isArray(r)) return reset('what it has running could not be read');
  if (r.length) return reset('it has ' + r.join(' and ') + ' running');
  const mt = snapNow && Number.isFinite(snapNow.mtimeMs) ? snapNow.mtimeMs : null;
  if (entry.steady === 0 || mt !== entry.lastMtime) { entry.steady = 1; entry.lastMtime = mt; }
  else entry.steady += 1;
  if (entry.steady < STEADY_PASSES) return { ready: false, why: 'ready; checking once more next minute' };
  return { ready: true };
}

/**
 * One pass. At most one restart. Never throws.
 * o = {
 *   pending: Map (mutated), roster: cards, threshold,
 *   snap(session) -> {exists, mtimeMs}, running(card) -> array|null, isIdle(card) -> boolean,
 *   allowedNow() -> {ok, because}   quiet hours and the usage cap, read before anything is restarted,
 *   heldByMove(session) -> boolean, fresh() -> Promise<cards|null>, restart(session) -> Promise<{outcome,because}>,
 *   RESTARTED,
 * }
 * Returns { acts: [{ session, act: 'wait'|'dropped'|'restarted'|'not-restarted'|'gave-up', why, fill, path, outcome }] }.
 */
async function passOnce(o) {
  const acts = [];
  try {
    if (!o || !(o.pending instanceof Map) || !Array.isArray(o.roster)) return { acts };
    const ready = [];
    for (const [session, entry] of [...o.pending]) {
      const card = o.roster.find((c) => c && c.sessionName === session) || null;
      let snapNow = null;
      try { snapNow = o.snap(session); } catch { snapNow = null; }
      let v;
      try { v = judge(entry, card, o.threshold, snapNow, (c) => { try { return o.running(c); } catch { return null; } }, (c) => { try { return o.isIdle(c) === true; } catch { return false; } }); }
      catch { v = { ready: false, why: 'it could not be read' }; }
      if (v.drop) { o.pending.delete(session); acts.push({ session, act: 'dropped', why: v.why }); continue; }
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
    // Condition 5: a fresh reading just before the restart, so an agent that took up work in the last seconds is left.
    let now = null;
    try { now = await o.fresh(); } catch { now = null; }
    const card = Array.isArray(now) ? now.find((c) => c && c.sessionName === session) || null : null;
    const r = card ? (() => { try { return o.running(card); } catch { return null; } })() : null;
    const fill = card && card.context && Number.isFinite(card.context.percent) ? card.context.percent : null;
    const idleNow = !!card && (() => { try { return o.isIdle(card) === true; } catch { return false; } })();
    if (!idleNow || !Array.isArray(r) || r.length || (fill !== null && fill < o.threshold)) {
      entry.steady = 0;
      acts.push({ session, act: 'wait', why: 'it was busy, or could not be read, just before the restart' });
      return { acts };
    }
    let out = null;
    try { out = await o.restart(session); } catch (err) { out = { outcome: 'error', because: String((err && err.message) || err) }; }
    if (out && out.outcome === o.RESTARTED) {
      o.pending.delete(session);
      acts.push({ session, act: 'restarted', fill: fill !== null ? fill : entry.fill, path: entry.path, outcome: out.outcome });
      return { acts };
    }
    entry.tries += 1;
    entry.steady = 0;
    const why = (out && out.because) || 'the restart did not answer';
    if (entry.tries >= MAX_TRIES) { o.pending.delete(session); acts.push({ session, act: 'gave-up', why, outcome: out && out.outcome }); }
    else acts.push({ session, act: 'not-restarted', why, outcome: out && out.outcome });
    return { acts };
  } catch { return { acts }; }
}

/* The line in each room the agent is on (or its direct conversation when it is on none), once it is restarted. Kosmos's
   own words. `picked`: whether its fresh session was pointed at the handoff (false: the pointer did not land). */
function restartedNote(name, fill, picked) {
  const named = String(name || '').trim() || 'An agent';
  const pct = Number.isFinite(fill) ? Math.min(100, Math.max(0, Math.round(fill))) + '%' : 'nearly';
  return picked
    ? named + ' restarted with its handoff, because its memory was ' + pct + ' full. Its fresh session is reading the handoff and carrying on.'
    : named + ' restarted after writing its handoff, because its memory was ' + pct + ' full, but Kosmos could not point its fresh session at the handoff. Ask it to read its handoff before it carries on.';
}

/* The board log line for one act, or '' for one not worth a line (a wait, said only when its reason changes). */
function logLine(a) {
  if (!a || !a.session) return '';
  if (a.act === 'restarted') return 'autorestart: ' + a.session + ' restarted with its handoff at ' + Math.round(Number(a.fill)) + '%\n';
  if (a.act === 'not-restarted' || a.act === 'gave-up' || a.act === 'dropped') return 'autorestart: ' + a.session + ' ' + a.act + ' (' + String(a.why || '').replace(/\s+/g, ' ').slice(0, 200) + ')\n';
  return '';
}

module.exports = { noteAsked, judge, passOnce, restartedNote, logLine, STEADY_PASSES, MAX_TRIES };
