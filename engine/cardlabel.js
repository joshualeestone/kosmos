'use strict';
/**
 * #5959: the word a person sees on an agent's card, for the agent itself (`kosmos report show`), so an agent can check
 * its own card without reading the board.
 *
 * The page owns these words (web/index.html STATE_COPY, restartingLabel, stateCopyOf, and the card render's offline
 * branch). This is a second copy, kept equal by cardlabel-5959.test.js: it lifts the page's functions and compares
 * answers on every state and special case, and pins the offline branch (a template) by its text. A special case the
 * page gains later is compared only once the test lists a card for it. A state named like an Object member reads
 * "Can't tell" here, where the page has no word.
 * #7004: toneOf and NEEDS_YOU_WORDS below are the phone's tone for each word; server.statusword-7004.test.js keeps the
 * iPhone app's fallback copy (ios/Kosmos/BoardLogic.swift) equal to these words and this set.
 */

const STATE_COPY = Object.freeze({
  working: 'Working',
  needs_you: 'Issue',
  question: 'Question',
  approval: 'Needs permission',   // #6091; #6727 (Josh, 10-20): says what it waits for
  rate_limited: 'Rate Limit',   // #6398 (Josh 2026-10-17), kept equal to the page by cardlabel-5959
  auth_failed: 'Sign-in Issue',   // #6716 (Josh 2026-10-20), kept equal to the page by cardlabel-5959
  connection_lost: 'Connection lost',
  blocked: 'Waiting',
  idle: 'Idle',
  restarting: 'Restarting agent',
  stopped: 'Not running',
  unknown: "Can't tell",
  needs_trust: 'Waiting on a trust prompt',
});

/* #7915: the agent's own question, held until the person is back (`kosmos report needs_you --held`). Calm, and the
   phone's tone is a question's (toneOf), so it reads as a question waiting rather than one being pressed. */
const QUESTION_HELD = 'Question held';

function restartingLabel(a) {
  const cause = a && a.disruption && a.disruption.cause;
  const base = cause === 'model' ? (a.modelName ? 'Switching to ' + a.modelName : 'Switching model')
    : cause === 'provider' ? 'Switching provider'
    : cause === 'instructions' ? 'Restarting to apply your changes'
    : cause === 'account' ? 'Switching account'
    : 'Restarting agent';
  if (a && a.disruption && a.disruption.timedOut === true) return base + ', not back yet';
  return base;
}

/** The card's label for board card `a`: the card render's offline branch, then the page's stateCopyOf. */
function labelOf(a) {
  /* The page's offline card (renderAgentCard's `a.running === false` branch) comes before stateCopyOf: a trust prompt,
     a job running where Kosmos cannot see it ("Can't tell"), or "Not running". */
  if (a && a.running === false && a.state !== 'restarting') {
    if (a.needsTrust === true) return STATE_COPY.needs_trust;
    return a.jobRunningUnseen === true ? STATE_COPY.unknown : 'Not running';
  }
  if (a && a.crashLoop && a.crashLoop.looping === true) return 'Keeps stopping';
  if (a && a.deliveryStall) return 'Messages stuck';   // #7212 slice 2: the page's stateCopyOf, as the crash loop above
  if (a && a.state === 'idle' && a.reportsMissing === true) return 'Not reporting';   // kosmos#9422: the page's stateCopyOf
  if (a && a.state === 'idle' && 'reportsOff' in a && a.reportsOff === true) return 'Not reporting';   // kosmos#10422: the page's stateCopyOf
  if (a && a.state === 'idle' && a.neverTurned === true) return 'Not started yet';   // #7786: the page's stateCopyOf
  if (a && a.state === 'restarting') return restartingLabel(a);
  if (a && a.state === 'needs_you' && a.stateReportedBy === 'agent' && a.stateHeld === true) return QUESTION_HELD;   // #7915
  if (a && a.state === 'needs_you' && a.stateReportedBy === 'agent') return STATE_COPY.question;
  // kosmos#11183: on Claude Code's own question form (status.askingQuestionOf), as the page's stateCopyOf.
  if (a && a.state === 'needs_you' && a.askingQuestion === true) return STATE_COPY.question;
  // #6091: the card is on its permission prompt (status.awaitingApprovalOf), as the page's stateCopyOf.
  if (a && a.state === 'needs_you' && a.awaitingApproval === true) return STATE_COPY.approval;
  if (a && a.state === 'connection_lost' && a.reconnect
    && (a.reconnect.phase === 'waiting' || a.reconnect.phase === 'retried')) return 'Reconnecting…';
  const s = a && typeof a.state === 'string' && Object.prototype.hasOwnProperty.call(STATE_COPY, a.state) ? a.state : 'unknown';
  return STATE_COPY[s];
}

/* #7004 (the iPhone plan's slice 2, #6838): the tone a card's word has in the phone's Agents list, Mona Lisa's slice 1
   table. It sets the dot and the word's colour there, and the list's order. Built from STATE_COPY's own values, so a
   word changed above changes here too ('Not running' twice: labelOf's offline branch writes it as a literal). */
const NEEDS_YOU_WORDS = new Set([STATE_COPY.approval, STATE_COPY.needs_you, STATE_COPY.rate_limited, STATE_COPY.auth_failed,
  STATE_COPY.connection_lost, STATE_COPY.blocked, STATE_COPY.stopped, 'Not running', STATE_COPY.unknown]);

/** 'asked' (a question), 'needs_you', 'working' or 'quiet' for board card `a`. `needsPerson` is the board's own answer
 * for the card (engine/status.js needsPerson), passed in: an agent the board counts as needing the person is needs_you
 * whatever its word (a crash loop reads "Keeps stopping"). A state this copy has no word for (one added later) is
 * quiet, never red at the top, unless the board counts it as needing the person. */
function toneOf(a, needsPerson) {
  const known = Boolean(a) && typeof a.state === 'string' && Object.prototype.hasOwnProperty.call(STATE_COPY, a.state);
  const offline = Boolean(a) && a.running === false;
  const looping = Boolean(a && a.crashLoop && a.crashLoop.looping === true);
  if (!offline && !looping && !needsPerson && !known) return 'quiet';
  const word = labelOf(a);
  if (word === STATE_COPY.question || word === QUESTION_HELD) return 'asked';
  if (NEEDS_YOU_WORDS.has(word) || needsPerson) return 'needs_you';
  if (word === STATE_COPY.working) return 'working';
  return 'quiet';
}

/* #7030 (the iPhone plan's slice 4, #6838): why an agent on the phone's Today needs the person, as a code the phone turns
   into the board's own sentence (web/index.html PJ_NEEDS_WHY), so the phone keeps no copy of the rule. Null unless the
   card's tone puts it on Today (asked or needs_you). In the board's own order (pjAlsoWhy, and labelOf for the word): a
   restart that did not come back (a needs_you row with no question behind it, #4006), a trust prompt on a card that is
   not running, a crash loop, then a needs_you state: the agent's own question (#7924: 'held' when it holds it until the
   person is back, by projects.heldOwnQuestion), its permission prompt
   (status.awaitingApprovalOf, the card's "Needs permission"), or a wait read off its screen ('waiting'). Anything
   else is the engine's own reason (projects.needsYouReasonPastUsage, so a rate limit never hides a real reason), and 'other' where
   it has none: a stopped agent, a rate limit not yet counted as stuck, or a state added later.
   ⚠️ A status row is not a project member row: it carries no `present` or `tied`, which needsYouReason requires. A row
   is present by being on the roster and tied (review 2: the tie gate is for crediting a wait to a project, which Today
   does not do; an untied pane whose reconnect gave up is on Today, and its reason is gave_up). Without them every
   reason but the question fell to 'other' (review 1, measured on real rows). */
const NEEDS_REASONS = ['question', 'held' /* #7924 */, 'permission', 'waiting', 'restart_failed', 'trust', 'gave_up', 'crash_loop', 'stuck_auth', 'stuck_rate',
  'own_bound', 'kos_refused' /* kosmos#10454 */, 'other'];
function reasonOf(a, needsPerson) {
  const tone = toneOf(a, needsPerson);
  if (tone !== 'asked' && tone !== 'needs_you') return null;
  if (a.disruption && a.disruption.failed === true) return 'restart_failed';
  // Review 2: an offline card on its trust prompt reads "Waiting on a trust prompt" (labelOf's offline branch comes
  // first), and the engine ranks trust above a crash loop too, so it is trust even when its short runs loop.
  if (a.running === false && a.needsTrust === true) return 'trust';
  if (a.crashLoop && a.crashLoop.looping === true) return 'crash_loop';
  if (a.state === 'needs_you') {
    /* #7924: the agent's own question held until the person is back, by the one rule every held surface reads
       (projects.heldOwnQuestion), so Today says it is held, with no age, under the card word Question held. */
    let held = false;
    try { held = require('./projects').heldOwnQuestion(a); } catch { held = false; }   // as needsYouReasonPastUsage below
    if (held) return 'held';
    if (a.stateReportedBy === 'agent') return 'question';   // labelOf's order: the card's word is Question
    if (a.askingQuestion === true) return 'question';   // kosmos#11183: Claude Code's own question form, the same word
    // Mona Lisa, 10-24: a wait read off the screen that is neither the agent's question nor a permission prompt (a Codex
    // hooks screen, the safeguards menu) is 'waiting' ("Waiting for you. Open it to see what it shows."), never
    // "Waiting for your answer.", which would be false there.
    return a.awaitingApproval === true ? 'permission' : 'waiting';
  }
  let why = null;
  try {
    why = require('./projects').needsYouReasonPastUsage({ ...a, present: true, tied: true }, null);
  } catch { why = null; }
  return NEEDS_REASONS.includes(why) ? why : 'other';
}

/** The sentence `kosmos report show` leads with; a label that already ends in punctuation gets no second. */
function cardLine(label) {
  return 'Your card on the board shows: ' + label + (/[.…]$/.test(label) ? '' : '.');
}

/** How long a report has stood, in words, from its age alone (whole hours, then whole 24-hour periods), so the words
    never depend on where the stale threshold sits. */
function standingFor(ageMs) {
  const hours = Math.floor(ageMs / 3600e3);
  if (hours < 24) return hours === 1 ? '1 hour' : hours + ' hours';
  const days = Math.floor(hours / 24);
  return days >= 2 ? days + ' days' : 'over a day';
}

module.exports = { labelOf, toneOf, reasonOf, NEEDS_REASONS, cardLine, standingFor, STATE_COPY, NEEDS_YOU_WORDS, QUESTION_HELD };
