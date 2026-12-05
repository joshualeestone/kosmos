'use strict';
/**
 * kosmos#9948: where a Claude Code agent got to after the board restarted it to finish a change (a model or provider
 * switch), read from its screen before the change is reported.
 *
 * The switch used to answer "it is starting again now, and it will look idle until you say something to it" the moment
 * the restart was sent. Measured 2026-12-04 (Kosmos 0.8.46, Claude Code 2.1.337): twenty-five seconds later the agent
 * was not at its prompt but at a one-time question from Claude Code itself (its new auto-compact default), and a message
 * sent then would have answered that question instead. So the switch now watches the new session for a bounded time:
 *
 *   - 'prompt'  its input box is on screen on every read across STEADY_MS (a box drawn for a moment before a dialog
 *               covers it is not a prompt); the frames are not compared, only the box's presence;
 *   - 'dialog'  a startup dialog (status.startupDialogIn: trust, bypass, imports, the auto-compact notice, or one with no
 *               words of ours) stands where the box should be, on two reads in a row (or on the last read of the
 *               budget: the last thing on screen is said, not dropped);
 *   - 'unsure'  neither within the budget (still starting, or a screen we cannot read), said as that.
 *
 * Only reads under a pane pid DIFFERENT from the one before the restart count: the old session's last frame showed a
 * box too. Kosmos answers nothing on the agent's behalf here: what a first-run question asks is the person's choice,
 * and an unknown dialog's highlighted option can be the destructive one (the trust dialog's is "No, exit").
 */
const status = require('./status');

/* A numbered menu (`❯ 1. ...`) on a new session's screen with no input box: the consent rule leaves numbered rows to
   drawsOptionMenu, so the watch asks it too. Read on the last 25 rows, trailing padding off, as classify reads them. */
function numberedMenuIn(text) {
  if (status.composerText(text).ok) return null;
  const plain = status.stripEscapes(text);
  const tail = plain.replace(/\s+$/, '').split('\n').slice(-25);
  if (!status.drawsOptionMenu(tail.join('\n'))) return null;
  return { because: status.CONSENT_PROMPT_GENERIC_BECAUSE, evidence: String(tail[tail.length - 1] || '').trim() };
}

const BUDGET_MS = 25 * 1000;   // the card measured the dialog at 25 s; a healthy start reaches its box in under 10
const STEP_MS = 1000;
const STEADY_MS = 3000;

function budgetMs() {
  const raw = process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS;   // a test's seam; production keeps 25 s
  const v = raw === undefined || String(raw).trim() === '' ? NaN : Number(raw);   // set but empty is not 0
  return Number.isFinite(v) && v >= 0 ? v : BUDGET_MS;
}

/**
 * Watch one pane. `target` is the tmux target (chat.paneTarget), `pidBefore` its pane pid read before the restart ('' if
 * unread: then any readable pid counts). The waits, the clock and both reads are injectable so the decision is tested
 * without tmux. Never throws: any fault reads as 'unsure'.
 */
async function settle(target, pidBefore, opts = {}) {
  const read = opts.read || ((t) => status.captureAnsi(t));
  const pid = opts.pid || ((t) => status.panePid(t));
  const now = opts.now || (() => Date.now());
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const budget = opts.budgetMs != null ? opts.budgetMs : budgetMs();
  const step = opts.stepMs != null ? opts.stepMs : STEP_MS;
  const steady = opts.steadyMs != null ? opts.steadyMs : STEADY_MS;
  const start = now();
  let boxSince = null;
  let dialogRun = 0;
  let lastDialog = null;
  try {
    for (;;) {
      const p = pid(target);
      // No pid yet (the new session is not up), or still the old one: nothing to read this pass; wait and ask again.
      const text = p && p !== pidBefore ? read(target) : null;
      if (typeof text === 'string' && text) {
        const dialog = status.startupDialogIn(text) || numberedMenuIn(text);
        if (dialog) {
          boxSince = null;
          dialogRun += 1;
          lastDialog = dialog;
          if (dialogRun >= 2) return { at: 'dialog', because: dialog.because, evidence: dialog.evidence };
        } else {
          dialogRun = 0;
          if (status.composerText(text).ok) {
            if (boxSince === null) boxSince = now();
            if (now() - boxSince >= steady) return { at: 'prompt' };
          } else {
            boxSince = null;
          }
        }
      } else {
        boxSince = null;
        dialogRun = 0;
      }
      if (now() - start >= budget) break;
      await sleep(step);
    }
  } catch { return { at: 'unsure' }; }
  /* A dialog seen once at the very end is still the last thing on screen: said, not dropped. */
  if (lastDialog && dialogRun > 0) return { at: 'dialog', because: lastDialog.because, evidence: lastDialog.evidence };
  return { at: 'unsure', seconds: Math.round(budget / 1000) };
}

/**
 * What the switch says about the start once the watch has an answer. A 'prompt' (or no watch at all: another runner, a
 * Windows agent with no window) keeps the words the switch always said.
 */
function startWords(got) {
  if (got && got.at === 'dialog') {
    return `It started again, but it stopped before its prompt: ${got.because}. A message sent to it now would answer `
      + 'that question, so answer it in its terminal on the computer it runs on first.';
  }
  if (got && got.at === 'unsure') {
    return `It is starting again, but Kosmos did not see it reach its prompt within ${got.seconds != null ? got.seconds : Math.round(budgetMs() / 1000)} `
      + 'seconds, so look at it before you send it anything.';
  }
  return 'It is starting again now, and it will look idle until you say something to it.';
}

module.exports = { settle, startWords, BUDGET_MS, STEADY_MS };
