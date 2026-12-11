'use strict';
/**
 * kosmos#7748: the words of `kosmos agent list` and `kosmos agent roles`, once (and, kosmos#11022, `kosmos agent teams`), for the Mac CLI and the Windows CLI.
 * agentLines and roleLines answer { lines, code }. A line is printed as it is; code is the exit status.
 */

const { localStamp } = require('./localstamp');

/* kosmos#8288: one row of GET /api/agents/list, from a status card. The app-only states travel as a time and never as
   their content: an agent token reads this list for every agent on the board, and the words in another agent's box are
   not its to read. Unsent text is said for an idle card only, as the page says it: an agent at work may simply have words
   typed ahead. kosmos#8304 adds one name: the tool a working agent has been on for minutes, only when it is a plain name
   ([A-Za-z0-9_.-], an MCP tool by its last part), never its input or output. */
/* kosmos#8304: a tool's name travels only in this shape; checked where the row is made and again where it is printed. */
const PLAIN_TOOL = /^[A-Za-z0-9_.-]{1,64}$/;

/* kosmos#8665: the model line on an agent's card (web/index.html tileModelLine over modelLine), in the same words, for
   `kosmos agent list`: a helping agent can then see each agent's model without the board's page, which is the path
   that breaks when a tab is signed out (#8662). It reads the same status card the page reads. Written out here, not
   required from the page or from cardlabel, for the same reason as CANT_TELL below: the CLIs carry this file alone.
   clilists.modelline-8665.test.js runs the page's own functions on the same cards and asserts the same words. */
/* The page asks cardStOf(a).pres === 'off': a stopped agent, or a restart that did not come back (CARD_ST_FAILED_RESTART).
   Every other card (a crash loop, a delivery stall, a gave-up reconnect included) keeps a presence that is not off. */
function notRunningOf(a) {
  return a.state === 'stopped' || (a.state === 'needs_you' && !!a.disruption && a.disruption.failed === true);
}
function cardModelLine(a) {
  const notRunning = notRunningOf(a);
  const name = (notRunning && a.plannedModelName) || a.modelName || a.plannedModelName;
  const prov = a.account && a.account.provider;
  if (a.runner === 'codex' && prov === 'alibaba') return name ? (/qwen/i.test(name) ? name : 'Qwen ' + name) : 'Qwen';
  if (a.runner === 'codex') return name ? (/^(?:gpt|openai|codex)\b/i.test(name) ? name : 'OpenAI ' + name) : 'OpenAI Codex';
  if (prov === 'deepseek') return name ? (/deepseek/i.test(name) ? name : 'DeepSeek ' + name) : 'DeepSeek';
  if (prov === 'glm') return name ? (/glm/i.test(name) ? name : 'Z.ai GLM ' + name) : 'Z.ai GLM';
  if (prov === 'minimax') return name ? (/minimax/i.test(name) ? name : 'MiniMax ' + name) : 'MiniMax';
  if (prov === 'kimi') return name ? (/kimi/i.test(name) ? name : 'Kimi ' + name) : 'Kimi';   // #9793
  // #9760 piece 1b: a raw Bedrock inference-profile id (a name modelDisplayName did not already turn into 'Claude Sonnet 5.5')
  // is shown without its geography and 'anthropic.' prefix.
  if (prov === 'bedrock') return name ? (/bedrock/i.test(name) ? name : 'AWS Bedrock ' + name.replace(/^(?:us|eu|apac|global)\.anthropic\./, '')) : 'AWS Bedrock';
  if (a.runner === 'gemini' && name && !notRunning && a.settingModelName) return name + ' (set to ' + a.settingModelName + ')';
  if (a.runner === 'gemini' || a.runner === 'grok') return name || (a.runner === 'gemini' ? 'Gemini' : 'Grok');
  if (a.runner === 'antigravity') return name || 'Gemini (Google subscription)';
  if (a.runner === 'muse') return name || 'Meta Muse';
  // kosmos#8667: the card's words (#8665's rule), the full line only for an agent Kosmos started (isNamedOurs); the
  // AI Settings it names is on the board.
  if (!name) return a.neverRecorded === true ? 'Made before Kosmos recorded this' : a.isNamedOurs === true ? 'No model recorded: set it in AI Settings' : 'No model recorded';
  return /^claude/i.test(name) ? name : 'Claude ' + name;
}
/* tileModelLine: an agent with no model of its own yet names the model its earlier session ran. */
function modelWordsOf(a) {
  if (!a || typeof a !== 'object') return null;
  const line = cardModelLine(a);
  if (!a.earlierModelName || a.modelName || a.plannedModelName) return line;
  if (line !== 'Made before Kosmos recorded this' && line !== 'No model recorded: set it in AI Settings' && line !== 'No model recorded') return line;
  return /^claude/i.test(a.earlierModelName) ? a.earlierModelName : 'Claude ' + a.earlierModelName;
}

/* kosmos#7977: the word a "Can't tell" card carries, and the three shapes behind it, read from the card itself: no
   window on this computer (a paneless agent known only by its token and reports), a job running where this board cannot
   see it (#668), or an agent this board does reach (a Mac pane, a Windows supervisor's stream, a Muse pane) that tells
   it no state now, such as a stale "working" report against an idle screen (#7977's first case). A fixed word each,
   never the card's own sentence (#3729). Only our own agents' cards: a stranger's session that shares a name is not
   the agent, so it gets neither a shape nor the agent's report (review 1). */
/* cardlabel's STATE_COPY.unknown and selfreport.STATES, kept equal by clilists.test.js. Written out, not required: the
   CLIs carry this file without the rest of the engine (cli.agent-create-3734 goes red on a require here). */
const CANT_TELL = "Can't tell";
const REPORT_STATES = new Set(['started', 'working', 'idle', 'needs_you', 'blocked', 'stopped']);
function cantTellOf(a) {
  if (a.paneless === true) return 'no-window';
  if (a.running === false && a.jobRunningUnseen === true) return 'unseen';
  return 'unread';
}

/* `lastReport` (kosmos#7977): the agent's latest self-report for a "Can't tell" card, as the route makes it: { state, at }
   when it has one, { never: true } only when it has no record at all (never for a record that could not be read, review
   1), else null. Its state and time travel, never its words. */
function rosterRow(a, lastReport, signin, now = Date.now(), update = null, copy = null) {
  const row = { name: a.name, role: (a.profile && a.profile.role) || a.role || null, state: a.cardWord || null };
  row.model = modelWordsOf(a);   // kosmos#8665: the card's model line, in its words
  /* kosmos#9977: the board's login notice (status loginAdvisories, #3532) for one of our own cards. Only the date, the
     account and the stop time travel, never the credential. */
  const ends = a.isNamedOurs === true && signin && typeof signin === 'object' && Number.isFinite(signin.expiresAt) ? new Date(signin.expiresAt) : null;
  if (ends && Number.isFinite(ends.getTime())) {
    row.signinEndsAt = ends.toISOString();
    if (signin.expired === true || ends.getTime() <= now) {
      row.signinEnded = true;
      if (Number.isFinite(signin.worksUntil) && signin.worksUntil > now) row.signinWorksUntil = new Date(signin.worksUntil).toISOString();
      else if (signin.expired !== true) row.signinStopUnknown = true;   // ended by the clock before the notice was re-read
    }
    if (typeof signin.email === 'string' && signin.email) row.signinAccount = signin.email;
  }
  /* kosmos#9977 slice 3: an update to its Claude Code that waits for its restart (status clientUpdates). Versions only. */
  const ver = (v) => typeof v === 'string' && /^\d+(?:\.\d+){1,3}$/.test(v);
  if (a.isNamedOurs === true && update && typeof update === 'object' && ver(update.running) && ver(update.installed)) {
    row.clientRunning = update.running;
    row.clientInstalled = update.installed;
  }
  /* kosmos#10781: which Claude Code it started on, Kosmos's held copy or the person's own, and why, as its last start
     recorded it, as engine/heldclaude.js shown() gives it: only when the hold matters, so a board that never held is
     unchanged. Falling back is never silent. */
  if (a.isNamedOurs === true && copy && typeof copy === 'object' && ['held', 'own', 'unknown'].includes(copy.copy) && typeof copy.why === 'string') {
    row.claudeCopy = copy.copy;
    row.claudeCopyWhy = copy.why;
    if (ver(copy.version)) row.claudeCopyVersion = copy.version;
  }
  if (row.state === CANT_TELL && a.isNamedOurs === true) {
    row.cantTell = cantTellOf(a);
    const r = lastReport && typeof lastReport === 'object' ? lastReport : null;
    const at = r && typeof r.at === 'string' ? Date.parse(r.at) : NaN;
    if (r && REPORT_STATES.has(r.state) && Number.isFinite(at)) {
      row.lastReportState = r.state;
      row.lastReportAt = new Date(at).toISOString();
    } else if (r && r.never === true) row.neverReported = true;
  }
  /* kosmos#11295: a swarm switched off while it runs refuses a direct message (chat.js typingGate reads this same
     field), and its card's word does not say so. One that is not running is refused for that instead. */
  if (a.isNamedOurs === true && a.running !== false && a.swarm && a.swarm.active === false) {
    row.paused = Object.hasOwn(PAUSED_WORDS, String(a.swarm.pausedBecause)) ? a.swarm.pausedBecause : 'person';
  }
  const since = (f) => (f && typeof f.since === 'string' ? f.since : null);
  if (a.state === 'idle' && since(a.unsentInput)) row.unsentSince = a.unsentInput.since;
  const stall = a.deliveryStall;
  if (since(stall) && stall.lastWhy === 'turn' && stall.unstarted === true) {   // kosmos#8951
    row.notStartedSince = stall.since;
    row.notStartedCount = Number.isInteger(stall.count) && stall.count > 0 ? stall.count : 1;
    if (stall.lost === true) row.notStartedLost = true;
  }
  else if (since(stall) && stall.lastWhy === 'turn') row.oneStepSince = stall.since;
  else if (since(stall) && typeof stall.words === 'string') row.noMessageSince = stall.since;
  if (a.crashLoop && a.crashLoop.looping === true) row.restartsLately = Number(a.crashLoop.count) || 3;
  /* kosmos#8304: #8286's long tool call (a working Claude agent on one call for minutes, from its transcript), as the page
     says it: a working card only. Its own fields, apart from oneStepSince (#7368's Windows turn stall, which also has
     messages waiting). The tool's name comes from the agent's transcript, where the model or an MCP server chose it, so it
     travels only in the PLAIN_TOOL shape: no input, output or screen words can. The transcript's fallback "a tool" is not
     one, so the list then names none (the page says "a tool"). */
  if (a.state === 'working' && since(a.oneStep) && Number.isFinite(Date.parse(a.oneStep.since))) {   // as the page
    row.longStepSince = new Date(Date.parse(a.oneStep.since)).toISOString();   // re-emitted, never the raw string
    if (typeof a.oneStep.tool === 'string' && PLAIN_TOOL.test(a.oneStep.tool)) row.longStepTool = a.oneStep.tool;
  }
  return row;
}

/* kosmos#11295: why a swarm is switched off, by swarm.js PAUSED_BECAUSE (kept equal by swarm.test.js). */
const PAUSED_WORDS = {
  limit: 'it reached today\'s token limit and starts again tomorrow, or when the person sets it to Active in Swarm Settings',
  stopped: 'it was stopped, until the person sets it to Active in Swarm Settings',
  person: 'until the person sets it to Active in Swarm Settings',
};

/* The indented lines under an agent's row, one per state it is in now. None for an agent in none of them. */
function stateLines(a) {
  const when = (iso) => {
    const stamp = typeof iso === 'string' ? localStamp(Date.parse(iso)) : null;
    return stamp ? stamp.slice(0, 16) : 'a time Kosmos could not read';
  };
  const lines = [];
  if (typeof a.paused === 'string' && Object.hasOwn(PAUSED_WORDS, a.paused)) lines.push('  paused, so a direct message to it is refused: ' + PAUSED_WORDS[a.paused]);
  if (a.unsentSince) lines.push('  text unsent in its input box since ' + when(a.unsentSince));
  if (a.notStartedSince) {   // kosmos#8951 review 3: counted, and the stopped case worded apart, as the page
    const n = Number.isInteger(a.notStartedCount) && a.notStartedCount > 0 ? a.notStartedCount : 1;
    const what = n === 1 ? 'a message' : n + ' messages';
    const them = n === 1 ? 'it' : 'them';
    lines.push(a.notStartedLost === true
      ? '  stopped right after ' + what + ' reached it at ' + when(a.notStartedSince) + ', before running ' + them + ': send ' + them + ' again'
      : '  took in ' + what + ' from ' + when(a.notStartedSince) + ' and never started on ' + them + ': send ' + them + ' again');
  }
  if (a.oneStepSince) lines.push('  no activity on its current step since ' + when(a.oneStepSince) + ', with messages waiting behind it');
  if (a.noMessageSince) lines.push('  no message seen to reach it since ' + when(a.noMessageSince));
  if (a.longStepSince) lines.push('  on one step since ' + when(a.longStepSince) + (typeof a.longStepTool === 'string' && PLAIN_TOOL.test(a.longStepTool) ? ': ' + a.longStepTool : ''));
  /* kosmos#7977: why a "Can't tell" agent reads that way, and when it last reported, so the reader can tell an agent that
     went quiet from one this board cannot see. */
  if (a.cantTell === 'no-window') lines.push('  no window on this computer to read: Kosmos knows it only from its own reports');
  else if (a.cantTell === 'unseen') lines.push('  its job is running, but not anywhere Kosmos can see it');
  else if (a.cantTell === 'unread') lines.push('  Kosmos reaches it on this computer but cannot tell what it is doing now');
  if (a.cantTell && typeof a.lastReportState === 'string' && REPORT_STATES.has(a.lastReportState)) {
    lines.push('  last report: ' + a.lastReportState.replace('_', ' ') + ' at ' + when(a.lastReportAt));
  } else if (a.cantTell && a.neverReported === true) lines.push('  it has never reported to this board');
  if (Number.isInteger(a.restartsLately)) lines.push('  restarted ' + a.restartsLately + ' times in the last half hour, stopping within minutes each time');
  /* kosmos#10781: the data first; the words for a person come in a later slice. */
  if (a.claudeCopy === 'held') lines.push('  it runs Kosmos\'s held Claude Code' + (typeof a.claudeCopyVersion === 'string' ? ' ' + oneLine(a.claudeCopyVersion) : ''));
  else if (a.claudeCopy === 'own') lines.push('  it runs its own Claude Code, not Kosmos\'s held copy (' + oneLine(String(a.claudeCopyWhy || 'reason not known')) + ')');
  else if (a.claudeCopy === 'unknown') lines.push('  which Claude Code it runs is not recorded' + (a.claudeCopyWhy && a.claudeCopyWhy !== 'not-recorded' ? ' (' + oneLine(String(a.claudeCopyWhy)) + ')' : ''));
  if (typeof a.clientRunning === 'string' && typeof a.clientInstalled === 'string') {   // kosmos#9977 slice 3
    lines.push('  it runs Claude Code ' + oneLine(a.clientRunning) + '; ' + oneLine(a.clientInstalled) + ' is installed and takes over when the agent restarts');
  }
  if (typeof a.signinEndsAt === 'string') {   // kosmos#9977
    const acct = typeof a.signinAccount === 'string' && a.signinAccount ? ' (' + oneLine(a.signinAccount) + ')' : '';
    const again = 'the person signs in again in Settings, AI Models';
    const runsOut = 'it stops when its current access runs out, unless ' + again;
    if (a.signinEnded !== true) lines.push('  its sign-in' + acct + ' ends at ' + when(a.signinEndsAt) + '; after that ' + runsOut);
    else if (typeof a.signinWorksUntil === 'string') lines.push('  its sign-in' + acct + ' ended at ' + when(a.signinEndsAt) + '; it stops at ' + when(a.signinWorksUntil) + ' unless ' + again);
    else if (a.signinStopUnknown === true) lines.push('  its sign-in' + acct + ' ended at ' + when(a.signinEndsAt) + '; ' + runsOut);
    else lines.push('  its sign-in' + acct + ' ended at ' + when(a.signinEndsAt) + '; it cannot work until ' + again);
  }
  return lines;
}

/* One agent on `kosmos agent list`. `state` is the word on the agent's card, sent by the board. */
function agentLine(a) {
  const role = typeof a.role === 'string' && a.role.trim() ? a.role.trim() : 'no role recorded';
  /* kosmos#8665: the card's model line last, so a reader that splits the first three columns is unchanged. A row from a
     board too old to send it says nothing rather than a guess. */
  const model = typeof a.model === 'string' && a.model.trim() ? '  ' + oneLine(a.model) : '';
  return a.name + '  ' + role + '  ' + (typeof a.state === 'string' && a.state ? a.state : 'state not known') + model;
}
/* A model name comes from a transcript or a job file; it is printed on one line, never as a line break it carries. */
function oneLine(s) { return String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); }

/* kosmos#9829 item 4: the agents that were "Can't tell" at this caller's last look and are not now, so a shrinking list
   reads as shrinking (one that recovered otherwise just leaves it, which looks the same as one that was never there).
   `before`: the names of the caller's own Can't tell agents at its last look (rows rosterRow marked cantTell). `rows`: this answer's rows. -> [{ name, state }], in the
   order of `rows`; a name gone from the board entirely is not listed (it did not recover, it left). */
function recoveredSince(before, rows) {
  const was = new Set(Array.isArray(before) ? before : []);
  const list = (Array.isArray(rows) ? rows : []).filter((a) => a && typeof a.name === 'string');
  /* Review 2: a row that still reads Can't tell is not recovered, whether or not rosterRow marked it cantTell (it does
     so only for a card that is ours), and a name with any such row is skipped, so two rows sharing a name never read
     as one recovered. Each name once. */
  const stillCantTell = (a) => a.cantTell || a.state === CANT_TELL;
  const still = new Set(list.filter(stillCantTell).map((a) => a.name));
  const seen = new Set();
  return list
    .filter((a) => was.has(a.name) && !still.has(a.name) && !seen.has(a.name) && seen.add(a.name))
    .map((a) => ({ name: a.name, state: typeof a.state === 'string' && a.state ? a.state : 'state not known' }));
}

/* kosmos#9829 item 4: one list look by one caller. `store`: a Map, caller -> the names that caller's last look showed
   as Can't tell. `who`: the caller's key, null for a caller with no look of its own (nothing read, nothing kept). A
   partial answer neither lists nor records, since an agent missing from it proves nothing. Otherwise answers
   recoveredSince and keeps this look as the caller's last, the most recent caller last, at most `cap` callers (the
   oldest look is dropped first). -> recoveredSince's answer, [] when nothing was compared. */
function takeLook(store, who, rows, partial, cap = 500) {
  if (!(store instanceof Map) || typeof who !== 'string' || !who || partial) return [];
  const recovered = recoveredSince(store.get(who), rows);
  store.delete(who);   // re-inserted last, so the oldest caller is the one the cap drops
  store.set(who, (Array.isArray(rows) ? rows : []).filter((r) => r && r.cantTell && typeof r.name === 'string').map((r) => r.name));
  while (store.size > cap) store.delete(store.keys().next().value);
  return recovered;
}

/* `partial`: the board could not read every agent, so a stopped one may be missing and an empty list proves nothing.
   `recovered` (kosmos#9829): recoveredSince's answer, as the route sends it; a board too old to send it says nothing. */
function agentLines(agents, partial, recovered) {
  const rows = (Array.isArray(agents) ? agents : []).filter((a) => a && typeof a.name === 'string' && a.name);
  const lines = rows.flatMap((a) => [agentLine(a), ...stateLines(a)]);
  // Review 7: never beside a partial list (the route sends none then, and a partial list proves nothing).
  const back = (!partial && Array.isArray(recovered) ? recovered : []).filter((r) => r && typeof r.name === 'string' && r.name);
  if (back.length) {
    lines.push('No longer Can\'t tell since your last look: ' + back.map((r) => r.name + ' (' + oneLine(typeof r.state === 'string' && r.state ? r.state : 'state not known') + ')').join(', '));
  }
  if (partial) lines.push('This list may be incomplete: Kosmos could not read every agent just now, so a stopped one may be missing.');
  else if (!rows.length) lines.push('There are no agents on this board yet.');
  return { lines, code: 0 };
}

const OTHER_GROUP = 'Other';

/* A word narrows the list to roles whose key, label or group holds it. With no word every role shows, under its group. */
function roleLines(roles, word) {
  const rows = (Array.isArray(roles) ? roles : []).filter((r) => r && r.key);
  if (!rows.length) return { lines: ['Kosmos has no roles to list right now.'], code: 0 };
  const want = String(word || '').trim().toLowerCase();
  const groupOf = (r) => (typeof r.group === 'string' && r.group.trim() ? r.group.trim() : OTHER_GROUP);
  const hits = want
    ? rows.filter((r) => [r.key, r.label, groupOf(r)].some((t) => String(t || '').toLowerCase().includes(want)))
    : rows;
  if (want && !hits.length) return { lines: ['No role matches "' + word + '". kosmos agent roles lists them all.'], code: 1 };
  const groups = new Map();
  for (const r of hits) {
    const g = groupOf(r);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r.key + '  ' + (r.label || ''));
  }
  const lines = [];
  for (const [g, list] of groups) {
    if (lines.length) lines.push('');
    lines.push(g + ':', ...list.map((l) => '  ' + l));
  }
  return { lines, code: 0 };
}

/* kosmos#11022: `kosmos agent teams [<word>]`, the ready-made teams (and modules) this board offers, as GET
   /api/teams/seeded?modules=1 lists them (engine/teamseed.js list): already in the catalogue's order, so they are
   printed in the order given. Each under its heading: the catalogue's group, else the kind (as the page heads a team
   with none), and modules under their own. The blurb goes on the next line, because what a team is FOR is what an
   agent choosing between them needs. Every string is from the downloaded catalogue, so each is put on one line. */
const KIND_HEADING = { business: 'Business', personal: 'Personal and family' };   // web/index.html SEEDED_KIND_HEADING
const OTHER_TEAMS = 'Other teams';
function teamLines(teams, word) {
  const rows = (Array.isArray(teams) ? teams : []).filter((t) => t && typeof t.key === 'string' && t.key);
  if (!rows.length) return { lines: ['Kosmos has no ready-made teams to list right now.'], code: 0 };
  const want = String(word || '').trim().toLowerCase();
  const headingOf = (t) => {
    if (t.module === true || t.kind === 'module') return 'Modules';
    if (typeof t.group === 'string' && t.group.trim()) return oneLine(t.group);
    return KIND_HEADING[t.kind] || OTHER_TEAMS;
  };
  const hits = want
    ? rows.filter((t) => [t.key, t.label, headingOf(t), t.blurb].some((s) => String(s || '').toLowerCase().includes(want)))
    : rows;
  if (want && !hits.length) return { lines: ['No team matches "' + oneLine(word) + '". kosmos agent teams lists them all.'], code: 1 };
  const groups = new Map();
  for (const t of hits) {
    const h = headingOf(t);
    if (!groups.has(h)) groups.set(h, []);
    const n = Number.isInteger(t.count) && t.count > 0 ? t.count : null;
    const tags = [n === null ? null : n === 1 ? '1 agent' : n + ' agents', t.workflow ? 'workflow included' : null, t.plus ? 'Kosmos+' : null]
      .filter(Boolean);
    const row = ['  ' + oneLine(t.key) + '  ' + oneLine(t.label || '') + (tags.length ? '  (' + tags.join(', ') + ')' : '')];
    const blurb = typeof t.blurb === 'string' ? oneLine(t.blurb) : '';
    if (blurb) row.push('      ' + blurb);
    groups.get(h).push(...row);
  }
  const lines = [];
  for (const [h, list] of groups) {
    if (lines.length) lines.push('');
    lines.push(h + ':', ...list);
  }
  return { lines, code: 0 };
}

module.exports = { agentLines, recoveredSince, takeLook, roleLines, teamLines, rosterRow, modelWordsOf };
