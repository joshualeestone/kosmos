'use strict';
/**
 * kosmos#11697 (Talk mode slice 2, step 1, under #11642): one plain sentence on what an agent is doing now, for
 * "How is it going?" while it works. GET /api/agent/:name/progress answers with it.
 *
 * RULE-BASED, FROM THE CARD ALONE. No model call, and nothing is sent to the agent: asking must never interrupt it,
 * and a question typed into its session would be one more message it has to answer. Every fact used here is already
 * on the board's card (engine/status.js), so the sentence never says more than the board shows:
 *   - state, and `because` (a REPORTED working state carries the hook's last heartbeat, "running <tool>", sent at
 *     most once a minute and kept up to five minutes, so the tool is said as last seen, never as now);
 *   - `stateEvidence` (a SCRAPED working state carries the spinner line, whose timer is how long this turn has run;
 *     a reported card has none, so most Claude cards get no timer);
 *   - `oneStep` ({ tool, since }: one tool call running 5 minutes or more, engine/onestep.js);
 *   - `backgroundShells` (on a working or an idle card), `stateBackgroundWait`, `lastWorked`, `neverTurned`;
 *   - on a blocked card, `limitReported`, `conversationRefused`, and the automatic sign-in block's `because`;
 *   - `stateConfidence`: a screen reading (scraped) of a limit or a sign-in is said as "looks like", as the page says it;
 *   - `deliveryStall`: messages that have not reached it for half an hour are said after the state.
 * Not said: `crashLoop` ("Keeps stopping"), which GET /api/status adds and the snapshot card does not carry.
 * The spinner line's verb is never spoken: Claude Code picks it at random ("Reticulating"), so it says nothing true.
 * A Windows card (`reachedByChannel`) gets no working or idle detail, only its state and the stall note: its working
 * evidence is read another way and was not checked for this sentence.
 *
 * Pure: sentenceFor(card, { now }) never throws and returns a string for any input.
 */
const { toolName } = require('./onestep');

const TOOL_WORDS = {
  Bash: 'a shell command',
  Read: 'a file read',
  Edit: 'a file edit',
  MultiEdit: 'a file edit',
  Write: 'a file write',
  NotebookEdit: 'a notebook edit',
  Grep: 'a file search',
  Glob: 'a file search',
  WebFetch: 'a web page fetch',
  WebSearch: 'a web search',
  Agent: 'a helper agent',
  Task: 'a helper agent',
};

/* A tool as a noun phrase that reads after "running": a known tool by its plain meaning, an MCP tool by its own last
   part, and any other as "a tool" (an internal id such as TodoWrite means nothing said aloud). */
function toolWords(name) {
  if (typeof name !== 'string' || !name) return 'a tool';
  if (Object.prototype.hasOwnProperty.call(TOOL_WORDS, name)) return TOOL_WORDS[name];
  if (!/^mcp__[^_].*__[^_]/.test(name)) return 'a tool';
  return 'the ' + toolName(name) + ' tool';
}

/* A length of time as it is said aloud: "less than a minute", "1 minute", "12 minutes", "2 hours", "1 hour 5 minutes". */
function spokenDuration(ms) {
  if (!Number.isFinite(ms) || ms < 60 * 1000) return 'less than a minute';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const unit = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  if (h === 0) return unit(m, 'minute');
  return m === 0 ? unit(h, 'hour') : unit(h, 'hour') + ' ' + unit(m, 'minute');
}

/* The turn's running time from a spinner line's timer "(1h 2m 3s" or "(45s", in ms; null when the line has none. */
const TIMER = /\((?:(\d+)h\s+)?(?:(\d+)m\s+)?(\d+)s(?:\s*·|\))/u;
function turnMsOf(line) {
  if (typeof line !== 'string') return null;
  const m = TIMER.exec(line);
  if (!m) return null;
  return ((Number(m[1] || 0) * 60 + Number(m[2] || 0)) * 60 + Number(m[3])) * 1000;
}

/* The tool a reported working state names ("running Bash"), else null. Only a tool this file knows or an MCP tool
   (mcp__<server>__<tool>): an agent can report its own words ("running tests"), which name no tool. */
function reportedTool(because) {
  const m = typeof because === 'string' ? /^running (\S+)$/.exec(because.trim()) : null;
  if (!m) return null;
  const t = m[1];
  if (Object.prototype.hasOwnProperty.call(TOOL_WORDS, t)) return t;
  return /^mcp__[^_].*__[^_]/.test(t) ? t : null;
}

function cleanName(card) {
  const n = card && typeof card.name === 'string' && card.name.trim() ? card.name.trim()
    : card && typeof card.sessionName === 'string' && card.sessionName.trim() ? card.sessionName.trim() : '';
  return n || 'this agent';
}

function workingSentence(who, card, now) {
  if (card.stateBackgroundWait === true) return who + ' is waiting on background work it started.';
  const step = card.oneStep && typeof card.oneStep === 'object' ? card.oneStep : null;
  const since = step ? Date.parse(step.since) : NaN;
  let s;
  if (step && Number.isFinite(since)) {
    s = who + ' has been running ' + toolWords(step.tool) + ' for ' + spokenDuration(now - since) + '.';
  } else {
    const tool = card.stateReported === true ? reportedTool(card.because) : null;
    const turn = turnMsOf(card.stateEvidence);
    if (tool) s = who + ' is working. It was last seen running ' + toolWords(tool) + '.';
    else if (turn !== null) s = who + ' is working, ' + spokenDuration(turn) + ' into its current turn.';
    else s = who + ' is working.';
  }
  return s + jobsSentence(card);
}

function jobsSentence(card) {
  const jobs = Number.isInteger(card.backgroundShells) ? card.backgroundShells : 0;
  if (jobs === 1) return ' One job is running in the background.';
  if (jobs > 1) return ' ' + jobs + ' jobs are running in the background.';
  return '';
}

function idleSentence(who, card, now) {
  if (card.neverTurned === true) return who + ' has not started anything yet.';
  const at = card.lastWorked && typeof card.lastWorked.at === 'string' ? Date.parse(card.lastWorked.at) : NaN;
  const s = Number.isFinite(at) && now >= at ? who + ' is not working on anything right now. It last worked ' + spokenDuration(now - at) + ' ago.'
    : who + ' is not working on anything right now.';
  return s + jobsSentence(card);
}

/* A blocked card: Claude Code's own limit or sign-in report, a refused conversation, or what BLOCKED means. */
function blockedSentence(who, card) {
  if (card.limitReported === true) {
    // The report stands until its next turn; a screen back at its prompt is the limit over (chat.limitReleased).
    return card.screenState === 'idle' ? who + '\u2019s usage limit has reset, and it is ready for a message.'
      : who + ' is out of usage and is waiting for its limit to reset.';
  }
  if (card.conversationRefused === true) return who + ' cannot carry on this conversation; its page can start a new one.';
  if (/^it is waiting on provider api \(authentication_failed\)(?:,|$)/.test(String(card.because || ''))) return who + '\u2019s sign-in is not working, so it cannot carry on.';
  return who + ' is held up, waiting on something other than you.';
}

/* What the state says, before any note. */
function stateSentence(who, card, now) {
  const state = card.state;
  const looks = card.stateConfidence === 'scraped';   // a screen reading, said as the page says it
  if (card.reachedByChannel === true) {
    if (state === 'working') return who + ' is working.';
    if (state === 'idle') return who + ' is not working on anything right now.';
  } else {
    if (state === 'working') return workingSentence(who, card, now);
    if (state === 'idle') return idleSentence(who, card, now);
  }
  switch (state) {
    case 'needs_you': return who + ' is waiting for you.';
    case 'blocked': return blockedSentence(who, card);
    case 'rate_limited': return looks ? 'It looks like ' + who + ' is out of usage until its limit resets.'
      : who + ' is out of usage and is waiting for its limit to reset.';
    case 'auth_failed': return looks ? 'It looks like ' + who + '\u2019s sign-in is not working.'
      : who + '\u2019s sign-in is not working, so it cannot carry on.';
    case 'connection_lost': return who + ' has lost its connection.';
    case 'stopped': return who + ' is stopped.';
    case 'restarting': return who + ' is restarting.';
    default: return 'Kosmos cannot tell what ' + who + ' is doing right now.';
  }
}

/**
 * The sentence for one board card. `o.now` (ms) for tests. Never throws.
 */
function sentenceFor(card, o = {}) {
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    if (!card || typeof card !== 'object') return 'Kosmos cannot see that agent right now.';
    const who = cleanName(card);
    const stalled = card.deliveryStall && typeof card.deliveryStall === 'object'
      ? ' Messages to it have not been getting through for a while.' : '';
    const s = stateSentence(who, card, now) + stalled;
    return s.startsWith('this agent') ? 'T' + s.slice(1) : s;   // only the fallback; a name keeps its own spelling
  } catch { return 'Kosmos cannot tell what this agent is doing right now.'; }
}

/**
 * The card for a name from the URL, or null: one of our own agents (isNamedOurs; a stranger's session that shares a
 * name is not the agent), matched by its board name (sessionName) exactly, else by sessionName or display name with
 * case ignored, and never one in `gone` (removed agents the board hides). cardsFor answers every card the first
 * matching step found (so a caller can tell none from two); cardFor answers the card only when there is exactly one.
 * Never throws.
 */
function cardsFor(agents, name, gone) {
  try {
    if (typeof name !== 'string' || !name) return [];
    const hidden = gone instanceof Set ? gone : new Set();
    const ours = (Array.isArray(agents) ? agents : []).filter((a) => a && a.isNamedOurs === true
      && typeof a.sessionName === 'string' && !hidden.has(a.sessionName));
    const exact = ours.filter((a) => a.sessionName === name);
    if (exact.length) return exact;
    const low = name.toLowerCase();
    const bySession = ours.filter((a) => a.sessionName.toLowerCase() === low);
    if (bySession.length) return bySession;
    return ours.filter((a) => typeof a.name === 'string' && a.name.toLowerCase() === low);
  } catch { return []; }
}
function cardFor(agents, name, gone) {
  const found = cardsFor(agents, name, gone);
  return found.length === 1 ? found[0] : null;   // two matches: refuse rather than describe the wrong agent
}

/**
 * For a name with no card: one of our agents the board knows (register.survey) and has not removed, matched exactly
 * or with case ignored, as { name, shownAs }, else null. Such an agent has no pane the board can read, so the route says
 * only that Kosmos cannot see it running (GET /api/status also checks whether its job runs elsewhere; this does not).
 * Never throws.
 */
function knownWithoutCard(survey, name) {
  try {
    if (!survey || survey.ok !== true || !Array.isArray(survey.agents) || typeof name !== 'string' || !name) return null;
    const live = survey.agents.filter((x) => x && typeof x.name === 'string' && x.removed !== true);
    const exact = live.filter((x) => x.name === name);
    const low = name.toLowerCase();
    const found = exact.length ? exact : live.filter((x) => x.name.toLowerCase() === low);
    if (found.length !== 1) return null;
    const x = found[0];
    return { name: x.name, shownAs: typeof x.shownAs === 'string' && x.shownAs ? x.shownAs : x.name };
  } catch { return null; }
}

/* The sentence for a known agent with no card. */
function notSeenSentence(who) {
  return 'Kosmos cannot see ' + who + ' running right now.';
}

module.exports = { sentenceFor, cardFor, cardsFor, knownWithoutCard, notSeenSentence, spokenDuration, turnMsOf, toolWords, reportedTool };
