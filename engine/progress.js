'use strict';
/**
 * kosmos#11697 (Talk mode slice 2, step 1, under #11642): one plain sentence on what an agent is doing now, for
 * "How is it going?" while it works. GET /api/agent/:name/progress answers with it.
 *
 * RULE-BASED, FROM THE BOARD'S OWN ROW. No model call, and nothing is sent to the agent: asking must never interrupt
 * it. The row is one of GET /api/status's agents (running cards and the offline rows), and the sentence starts from
 * the word the board shows on that card (`cardWord`, engine/cardlabel.js labelOf, which the page owns). Every other
 * state is said in that word, so this file keeps no second copy of the page's rules for them.
 *
 * Only two words get more, from fields on the same row:
 *   - Working: a wait on background work it started (`stateBackgroundWait`), else one long step (`oneStep`), else
 *     the reported tool as last seen (`because` "running <tool>", the hook's heartbeat), else the turn's timer from a
 *     scraped spinner line (`stateEvidence`); then background jobs.
 *   - Idle: when it last worked (`lastWorked`), then background jobs.
 * No detail on a Windows row (`reachedByChannel`), and none from a held reading (`stateRead` or `screenRead`
 * 'remembered'). The spinner line's verb is never spoken.
 *
 * Pure: sentenceFor(row, { now }) never throws and returns a string for any input.
 */
const { toolName } = require('./onestep');
const cardlabel = require('./cardlabel');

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

/* A tool as a noun phrase that reads after "running": a known tool by its plain meaning, a full MCP id
   (mcp__<server>__<tool>) by its own last part with spaces for _ and -, and any other name as "a tool". A full MCP id
   comes only from a reported tool: oneStep keeps the last part alone, which reads as "a tool". */
function toolWords(name) {
  if (typeof name !== 'string' || !name) return 'a tool';
  if (Object.prototype.hasOwnProperty.call(TOOL_WORDS, name)) return TOOL_WORDS[name];
  if (/^mcp__[^_].*__[^_]/.test(name)) return 'the ' + toolName(name).replace(/[_-]+/g, ' ').trim() + ' tool';   // said aloud: no underscores
  return 'a tool';
}

/* A length of time as it is said aloud: "less than a minute", "1 minute", "12 minutes", "2 hours", "1 hour 5 minutes",
   and from a day on whole days ("1 day", "3 days"). */
function spokenDuration(ms) {
  if (!Number.isFinite(ms) || ms < 60 * 1000) return 'less than a minute';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const unit = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  if (h >= 24) return unit(Math.floor(h / 24), 'day');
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

/* The tool a reported working state names ("running Bash"), else null. Only a tool this file knows or an MCP tool:
   an agent can report its own words ("running tests"), which name no tool. */
function reportedTool(because) {
  const m = typeof because === 'string' ? /^running (\S+)$/.exec(because.trim()) : null;
  if (!m) return null;
  const t = m[1];
  if (Object.prototype.hasOwnProperty.call(TOOL_WORDS, t)) return t;
  return /^mcp__[^_].*__[^_]/.test(t) ? t : null;
}

function cleanName(row) {
  const n = row && typeof row.name === 'string' && row.name.trim() ? row.name.trim()
    : row && typeof row.sessionName === 'string' && row.sessionName.trim() ? row.sessionName.trim() : '';
  return n || 'this agent';
}

function jobsSentence(row) {
  // kosmos#11999: helper agents from the task list under the footer are background work too.
  // Review 15: not when the wait line already says it (one helper said once, as restartrunning does).
  const tasks = row.stateBackgroundWait === true ? 0 : (Number.isInteger(row.backgroundTasks) ? row.backgroundTasks : 0);
  const jobs = (Number.isInteger(row.backgroundShells) ? row.backgroundShells : 0) + tasks;
  if (jobs === 1) return ' One job is running in the background.';
  if (jobs > 1) return ' ' + jobs + ' jobs are running in the background.';
  return '';
}

function workingSentence(who, row, now) {
  if (row.stateBackgroundWait === true) return who + ' is waiting on background work it started.' + jobsSentence(row);
  const step = row.oneStep && typeof row.oneStep === 'object' ? row.oneStep : null;
  const since = step ? Date.parse(step.since) : NaN;
  let s;
  if (step && Number.isFinite(since)) {
    s = who + ' has been running ' + toolWords(step.tool) + ' for ' + spokenDuration(now - since) + '.';
  } else {
    const tool = row.stateReported === true ? reportedTool(row.because) : null;
    const turn = turnMsOf(row.stateEvidence);
    if (tool) s = who + ' is working. It was last seen running ' + toolWords(tool) + '.';
    else if (turn !== null) s = who + ' is working, ' + spokenDuration(turn) + ' into its current turn.';
    else s = who + ' is working.';
  }
  return s + jobsSentence(row);
}

function idleSentence(who, row, now) {
  const at = row.lastWorked && typeof row.lastWorked.at === 'string' ? Date.parse(row.lastWorked.at) : NaN;
  const s = Number.isFinite(at) && now >= at ? who + ' is not working on anything right now. It last worked ' + spokenDuration(now - at) + ' ago.'
    : who + ' is not working on anything right now.';
  return s + jobsSentence(row);
}

/* The board's word for this row: the one GET /api/status stamped, else labelOf on the row itself. */
function wordOf(row) {
  if (typeof row.cardWord === 'string' && row.cardWord) return row.cardWord;
  try { return cardlabel.labelOf(row); } catch { return cardlabel.STATE_COPY.unknown; }
}

/**
 * The sentence for one board row. `o.now` (ms) for tests. Never throws.
 */
function sentenceFor(row, o = {}) {
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    if (!row || typeof row !== 'object') return 'Kosmos cannot see that agent right now.';
    const who = cleanName(row);
    const word = wordOf(row);
    const plain = row.reachedByChannel === true || row.stateRead === 'remembered' || row.screenRead === 'remembered';
    let s;
    if (word === cardlabel.STATE_COPY.working) s = plain ? who + ' is working.' : workingSentence(who, row, now);
    else if (word === cardlabel.STATE_COPY.idle) s = plain ? who + ' is not working on anything right now.' : idleSentence(who, row, now);
    else s = who + "'s card says " + word + (/[.…]$/.test(word) ? '' : '.');
    return s.startsWith('this agent') ? 'T' + s.slice(1) : s;   // only the fallback; a name keeps its own spelling
  } catch { return 'Kosmos cannot tell what this agent is doing right now.'; }
}

/**
 * The rows for a name from the URL: our own agents (isNamedOurs; a stranger's session that shares a name is not the
 * agent), matched by board name exactly through the board's one exact-name rule (projects.ourCard; board names are
 * unique, so that step finds one or none), else by board name or display name with case ignored. Removed agents are not
 * here to match: the status body leaves them out. Answers every row the first matching step found, so a caller can tell
 * none from two. Never throws.
 */
function cardsFor(rows, name) {
  try {
    if (typeof name !== 'string' || !name) return [];
    const list = Array.isArray(rows) ? rows : [];
    const exact = require('./projects').ourCard(name, list);
    if (exact) return [exact];
    const ours = list.filter((a) => a && a.isNamedOurs === true);
    const low = name.toLowerCase();
    const bySession = ours.filter((a) => String(a.sessionName || '').toLowerCase() === low);
    if (bySession.length) return bySession;
    return ours.filter((a) => typeof a.name === 'string' && a.name.toLowerCase() === low);
  } catch { return []; }
}
/* The row only when exactly one matches: two is refused rather than describing the wrong agent. */
function cardFor(rows, name) {
  const found = cardsFor(rows, name);
  return found.length === 1 ? found[0] : null;
}

/**
 * A reader that shares one build: `read(build)` answers the last result while it is under `reuseMs` old, else starts
 * `build()` (an async function, passed on each read: the caller's may be declared per request) unless one is already in flight, and every caller waits on that one. A build that
 * fails is not kept, and one that has not answered after `giveUpMs` is given up on (its callers get an error and the
 * next read starts afresh), so one hang cannot hold every later read. `builds()` counts builds started.
 */
function sharedReader({ reuseMs, giveUpMs, now = () => performance.now() }) {   // a monotonic clock: a clock set back cannot keep old rows
  let kept = null;
  let keptAt = 0;
  let pending = null;
  let started = 0;
  async function read(build) {
    if (kept && now() - keptAt <= reuseMs) return kept;
    if (!pending) {
      started += 1;
      let timer = null;
      const gaveUp = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the build did not answer')), giveUpMs); });
      const mine = Promise.race([Promise.resolve().then(build), gaveUp])
        .then((value) => { kept = value; keptAt = now(); return value; })
        .finally(() => { clearTimeout(timer); if (pending === mine) pending = null; });
      pending = mine;
    }
    return pending;
  }
  return { read, builds: () => started, reset: () => { kept = null; keptAt = 0; pending = null; } };
}

module.exports = { sentenceFor, wordOf, sharedReader, cardFor, cardsFor, spokenDuration, turnMsOf, toolWords, reportedTool };
