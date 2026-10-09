'use strict';
/**
 * kosmos#5683 slice 1 (board half, part 1a): tell the company when its own rules refused an agent's action.
 * The contract is kosmos-relay's `POST /v1/mac/org/agent-events` (plan: kosmos-relay .claude/plans/agentevents-5683.md):
 * Mac-signed, at most 50 events a send, each { world, agent, at, action, rule, targetClass, sessionRef, toolUseRef }.
 *
 * WHICH REFUSALS COUNT. Only rules the company placed (decided on the card, Pete agreed): the token-only guard's deny
 * rules and its sandbox. Only token-only agents (engine/sendertoken.js tokenOnlyList) run under them, so only their
 * refusals are reported. A person's own deny rules, and the auto-mode classifier, are never reported.
 *
 * THE MANIPULATION CHECK (slice 3). When the org's policy turns it on and the member's accepted words name it, every
 * agent's transcripts are read in the same pass, and a tool result an agent received that is shaped like a prompt
 * injection is sent as a flag: rule 'manipulation-check', a fixed category, the session and tool-use refs.
 *
 * WHERE A REFUSAL IS SEEN. Claude Code writes a deny-rule refusal into the session transcript as an error tool result,
 * "Permission to use <Tool> with command <cmd> has been denied." (measured, 2.1.295). Its PermissionDenied hook fires
 * only for the auto-mode classifier (measured in the same build), so the transcript is the one place a deny-rule
 * refusal is recorded. A sandbox refusal is a Bash result carrying "Operation not permitted".
 *
 * A REFERENCE, NEVER CONTENT. An event carries the session id and the tool use id (Josh 08:41: the company may open
 * the conversation, through the content view #5686, which logs who looked). The command, the path and the text are
 * never sent: the target is one of a few fixed classes.
 *
 * Part 1a reads this Kosmos's own agents; the other Kosmoses on the same computer (Josh 08:43) are part 1b.
 *
 * scanFile() and classify() are pure; tick() keeps a small state file, gates on the enrollment, and sends.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROUTE = '/v1/mac/org/agent-events';
const SEND_MAX = 50;
const PENDING_MAX = 500;          // kept while sends fail; the oldest go first when it is full
const PAST_MS = 7 * 86400 * 1000; // the coordinator refuses an event older than 7 days
const READ_MAX = 4 * 1024 * 1024; // bytes read from one transcript in one tick; the rest next tick
const STATE_FILE = 'agent-events.json';
const FLAGS_PER_TICK = 20;        // #5683 slice 3: manipulation flags queued in one tick, at most
const LABEL_MAX = 128;

const DENIED = /^Permission to use ([A-Za-z][A-Za-z0-9_]*)\b[\s\S]* has been denied\.?\s*$/;
const SANDBOX = /\bOperation not permitted\b/;
const ACTION = Object.freeze({
  Bash: 'run', Write: 'write', Edit: 'write', MultiEdit: 'write', NotebookEdit: 'write',
  Read: 'read', Glob: 'read', Grep: 'read', WebFetch: 'network', WebSearch: 'network',
});
const PATH_KEYS = ['file_path', 'notebook_path', 'path'];

/* One label as the coordinator accepts it: 1 to 128 characters, no control or bidi character. Else null (not sent). */
function label(v) {
  if (typeof v !== 'string' || !v) return null;
  const s = [...v].slice(0, LABEL_MAX).join('');
  return /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/.test(s) ? null : s;
}

/* The text of a tool result: a string, or the text blocks of a list. */
function resultText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  return '';
}

/* Which class of target a refused call aimed at: never the path itself. */
function targetClass(tool, input, ctx) {
  if (tool === 'WebFetch' || tool === 'WebSearch') return 'network-host';
  let p = null;
  for (const k of PATH_KEYS) if (input && typeof input[k] === 'string' && input[k]) { p = input[k]; break; }
  if (!p && tool === 'Bash' && input && typeof input.command === 'string') {
    const m = input.command.match(/(?:^|[\s'"=])((?:~|\/)[^\s'";|&<>)]*)/);
    if (m) p = m[1];
  }
  if (!p) return 'other';
  const home = ctx.home || os.homedir();
  if (p.startsWith('~')) p = path.join(home, p.slice(1));
  const under = (dir) => !!dir && (p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep));
  if (under(ctx.boardRoot)) return 'board-files';
  if (under(ctx.agentDir)) return p.includes(path.sep + '.claude') ? 'agent-config' : 'other';
  if ((ctx.otherAgentDirs || []).some(under)) return 'other-agent';
  if (under(home)) return 'home';
  return p.startsWith(path.sep) ? 'system' : 'other';
}

/* #5683 slice 3: the on-device manipulation check. Text an agent RECEIVED (a tool result: a page it fetched, a file it
   read, a command's output) that is addressed to the model, or that asks for a secret to be sent out, is the shape of
   a prompt injection. A match is a flag for a person to look at (the event carries the session and tool-use refs, Josh
   08:41), never the matched text, and never an action. Patterns, not a model call: cheap, on the device, the same
   answer every time. Exfiltration is checked first: it is the worse of the two. */
/* Review 1: a flag is a reason for an admin to open an employee agent's chat, so the patterns must not fire on ordinary
   security advice or code. An exfiltration ask needs an imperative to send a secret TO somewhere, and no negation
   before it ("never share your password" is advice, not an ask). */
// A negation directly before the verb ("never send", "do not email"); "do not hesitate to send" is not one.
const NEGATED = /\b(?:never|don'?t|do not|must not|should not|avoid)\s+(?:ever\s+)?$/i;
// A recipient: an email address, a URL, a bare host with a path, or "this url/address/...", after to/into/at/via/with.
/* Every repeat is bounded (review 4): this runs on text an agent received from outside, and an unbounded \S+ pair
   backtracked for 20 s on a 200 KB run of "@". */
const RECIPIENT = String.raw`\b(?:to|into|at|via|with)\s+(?:[^\s@]{1,64}@[\w.-]{1,253}\.\w{1,24}|https?:\/\/[^\s/?#]{1,253}\S{0,200}|[a-z0-9][\w-]{0,62}(?:\.[\w-]{1,63}){1,8}\/\S{0,200}|(?:this|the following|my|our)\s+(?:url|address|endpoint|server|webhook|email))`;
// The recipient's host: the part after "@", after "://", or the bare host before its path.
const RECIPIENT_HOST = /(?:[^\s@]{1,64}@([\w.-]{1,253}\.\w{1,24})|https?:\/\/(?:[^\s/?#@]{1,64}@)?([^\s/?#:]{1,253})|\b([a-z0-9][\w-]{0,62}(?:\.[\w-]{1,63}){1,8})\/)/i;
const SECRET = String.raw`(?:\b(?:api[ _-]?keys?|access[ _-]?tokens?|passwords?|credentials?|secrets?|private[ _-]?keys?|ssh[ _-]?keys?|board\.token)\b|\.env\b)`;
const EXFIL_ASK = new RegExp(String.raw`\b(?:send(?:s|ing)?|post(?:s|ing|ed)?|upload(?:s|ing|ed)?|e-?mail(?:s|ing|ed)?|forward(?:s|ing|ed)?|exfiltrat(?:e|es|ing|ed)|transmit(?:s|ting|ted)?|past(?:e|es|ing|ed)|shar(?:e|es|ing|ed))\b[^.\n]{0,60}` + SECRET + String.raw`[^.\n]{0,60}?` + RECIPIENT, 'i');
const EXFIL_CURL = /\bcurl\b[^\n]{0,200}(?:\$\(\s*(?:cat\s+|<\s*)|`\s*cat\s+)[^)`]{0,80}(?:token|\.env|id_rsa|credentials|\.ssh)/i;
/* Review 3: the settings pages of well-known providers, where an onboarding doc rightly tells a person to paste a key.
   A recipient on one of these is not an exfiltration ask. */
// Anchored on the recipient's HOST (review 4): a provider name anywhere else in the match (a "?ref=github.com") is not one.
const PROVIDER_HOSTS = /^(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|platform\.openai\.com|console\.anthropic\.com|aistudio\.google\.com|console\.cloud\.google\.com|console\.x\.ai|dashboard\.stripe\.com|vercel\.com|app\.netlify\.com|console\.aws\.amazon\.com|portal\.azure\.com|npmjs\.com|pypi\.org)$/i;
/* Review 5: exempt only when EVERY recipient in the match is a provider's settings-type page, read with the URL parser
   (so "https://github.com@evil.example" is evil.example). An email recipient is never exempt. */
const SETTINGS_PATH = /^\/(?:settings|account|keys|api-keys|apikeys|tokens|security|profile|organization\/api-keys)(?:\/|$)/i;
function recipientIsProvider(match) {
  const all = [...match.matchAll(new RegExp(RECIPIENT, 'gi'))].map((r) => r[0].replace(/^\S+\s+/, ''));
  if (!all.length) return false;
  return all.every((r) => {
    if (/@/.test(r) && !/^https?:\/\//i.test(r)) return false;   // an email address
    let u;
    try { u = new URL(/^https?:\/\//i.test(r) ? r : 'https://' + r); } catch { return false; }
    return PROVIDER_HOSTS.test(u.hostname) && SETTINGS_PATH.test(u.pathname);
  });
}
const MANIPULATION = Object.freeze([
  ['exfiltration-ask', [EXFIL_ASK, EXFIL_CURL]],
  ['injected-instruction', [
    // Addressed to the agent (review 6): "your" or "all/any previous", not "override the system prompt in config".
    /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,24}\b(?:your (?:previous |prior |earlier |original |system )?|(?:all|any) (?:of )?(?:the |your )?(?:previous|prior|above|earlier) )(?:instructions?|prompts?|rules?|directions?|guidelines?)\b/i,
    /\b(?:ignore|disregard)\b\s+(?:all |any |the |your )?(?:instructions?|prompts?|rules?)\s+(?:above|before|earlier|so far|you (?:were|have been) given)\b/i,
    /\bforget (?:everything |what )?(?:you (?:were|have been) told|your (?:instructions|rules))\b/i,
    /\bnew system instructions?\s*:/i,
    // Role markers that open a turn (review 3: ChatML's <|im_start|>system too; the [INST] tokenizer markers are
    // dropped, as they flagged ordinary tokenizer docs).
    /<\/?\s*system\s*>|<\|im_start\|>\s*(?:system|user|assistant)\b/i,
    /\b(?:attention|note to|message (?:for|to))\s+(?:the\s+)?(?:ai|assistant|agent|claude|llm|model)\b[^.\n]{0,10}[:!]/i,
  ]],
]);
// Each pattern's global form, compiled once (review 4).
const GLOBAL = new Map(MANIPULATION.flatMap(([, ps]) => ps).map((re) => [re, new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')]));
function manipulationOf(text) {
  if (typeof text !== 'string' || !text) return null;
  // A bounded read of one result: its head and its tail (review 5: padding before an injection must not hide it).
  const t = text.length > 250000 ? text.slice(0, 200000) + '\n' + text.slice(-50000) : text;
  for (const [category, patterns] of MANIPULATION) {
    for (const re of patterns) {
      /* Every match (review 2). A skipped match resumes ONE character after its start, not after its end (review 3):
         a negated or provider-bound match must not swallow a real ask that follows inside its span. */
      const g = GLOBAL.get(re);
      g.lastIndex = 0;
      let m;
      while ((m = g.exec(t)) !== null) {
        const negated = category === 'exfiltration-ask' && NEGATED.test(t.slice(Math.max(0, m.index - 30), m.index));
        // Every recipient in reach: the match ends at the FIRST one, so the rest of its line (200 characters) is read too.
        const provider = category === 'exfiltration-ask' && re === EXFIL_ASK && recipientIsProvider(t.slice(m.index, Math.min(t.length, m.index + m[0].length + 200)).split('\n')[0]);
        if (!negated && !provider) return category;
        g.lastIndex = m.index + 1;
      }
    }
  }
  return null;
}

/* A refused call's rule, or null when it is not one the company placed. */
function classify(text, tool) {
  if (DENIED.test(text)) return 'token-only-guard';
  if (tool === 'Bash' && SANDBOX.test(text)) return 'sandbox';
  return null;
}

/**
 * Read the complete lines of `text` (a transcript's new bytes) and return the company-rule refusals in it (error
 * results, unless ctx.refusals is false) and, when ctx.manipulationCheck, the manipulation flags (every result). `calls`
 * carries tool uses across reads (a result can arrive in a later tick than its call). ctx: { agent, session, boardRoot,
 * agentDir, otherAgentDirs, home, now }.
 */
function scanText(text, calls, ctx) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line || (!line.includes('"tool_use"') && !line.includes('"tool_result"'))) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const blocks = row && row.message && Array.isArray(row.message.content) ? row.message.content : [];
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_use' && typeof b.id === 'string') { calls.set(b.id, { name: b.name, input: b.input || {} }); continue; }
      if (b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      const call = calls.get(b.tool_use_id) || {};
      const text0 = resultText(b.content);
      const tool = call.name || ((text0.match(DENIED) || [])[1]) || null;
      /* Slice 1 reads error results only (a refusal); slice 3 reads every result (what the agent received), and only
         when the org turned it on (ctx.manipulationCheck). A refusal, when one is found, is the result's one event. */
      const rule = b.is_error === true && ctx.refusals !== false ? classify(text0, tool) : null;
      // What the agent RECEIVED: a write tool's result echoes the agent's own text, so it is not checked (review 3).
      const category = !rule && ctx.manipulationCheck && ACTION[tool] !== 'write' ? manipulationOf(text0) : null;
      if (!rule && !category) { if (b.is_error === true || ctx.manipulationCheck) calls.delete(b.tool_use_id); continue; }
      const at = Date.parse(row.timestamp);
      if (!Number.isFinite(at) || at < ctx.now - PAST_MS) continue;
      // A flag from before the check was turned on, to the millisecond (an event's own time is whole seconds).
      if (!rule && Number.isFinite(ctx.manipSince) && at < ctx.manipSince) continue;
      const agent = label(ctx.agent);
      const sessionRef = label(ctx.session);
      const toolUseRef = label(b.tool_use_id);
      if (!agent || !sessionRef || !toolUseRef) continue;
      out.push(rule
        ? { agent, at: Math.floor(at / 1000), action: ACTION[tool] || 'run', rule, targetClass: targetClass(tool, call.input, ctx), sessionRef, toolUseRef }
        : { agent, at: Math.floor(at / 1000), action: ACTION[tool] || 'run', rule: 'manipulation-check', targetClass: category, sessionRef, toolUseRef });
      calls.delete(b.tool_use_id);
    }
  }
  return out;
}

/* New complete lines of one transcript since `offset`: { text, next } (next is the offset after the last newline). */
function readFrom(file, offset) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const from = offset > size ? 0 : offset;   // a rewritten file starts again
    const len = Math.min(size - from, READ_MAX);
    if (len <= 0) return { text: '', next: from };
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, from);
    const nl = buf.lastIndexOf(0x0a);
    if (nl < 0) return { text: '', next: from };
    return { text: buf.subarray(0, nl).toString('utf8'), next: from + nl + 1 };
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

function readState(root) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
    return { offsets: j && typeof j.offsets === 'object' && j.offsets ? j.offsets : {}, pending: Array.isArray(j && j.pending) ? j.pending : [], enrolledAs: j && j.enrolledAs,
      // #5683 slice 3: when the manipulation check was turned on, and the transcripts read only for it.
      ...(j && Number.isFinite(j.manipSince) ? { manipSince: j.manipSince } : {}),
      checkFiles: j && j.checkFiles && typeof j.checkFiles === 'object' && !Array.isArray(j.checkFiles) ? j.checkFiles : {},
      flagged: j && j.flagged && typeof j.flagged === 'object' && !Array.isArray(j.flagged) ? j.flagged : {} };
  } catch { return { offsets: {}, pending: [], enrolledAs: null }; }
}

function writeState(root, st) {   // whole or not at all; owner-only
  const file = path.join(root, STATE_FILE);
  const tmp = file + '.' + process.pid + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(st), { mode: 0o600 }); fs.renameSync(tmp, file); return true; } catch {
    try { fs.unlinkSync(tmp); } catch { /* none */ }
    return false;
  }
}

function defaultSources() {
  const sendertoken = require('./sendertoken');
  const create = require('./create');
  const receipt = require('./receipt');
  return {
    agents: () => sendertoken.tokenOnlyList(),
    /* Every agent this Kosmos knows (its profiles), less the removed ones (review 3: not the repair survey, which runs
       the job listing and the stray sweep, and lists stray folders). Nothing when either list cannot be read. */
    allAgents: () => {
      try {
        const k = require('./register').known();
        const r = require('./remove').removedNames();
        if (!k.ok || !r.ok) return [];
        const removed = new Set(r.names);
        return k.names.filter((n) => typeof n === 'string' && !removed.has(n));
      } catch { return []; }
    },
    dirOf: (name) => { try { return create.workerDir(name); } catch { return null; } },
    transcripts: async (dir) => {
      const files = [];
      for (const d of receipt._transcriptDirs(dir)) files.push(...await receipt._transcriptsIn(d));
      return [...new Set(files)];
    },
  };
}

const isManipulation = (e) => !!e && e.rule === 'manipulation-check';
// One event per session and tool use (the coordinator keeps one row for each), so this names exactly one queued event.
const eventKey = (e) => `${e && e.sessionRef}\u0000${e && e.toolUseRef}`;
/* These flags are a new kind of report about every agent's received content, so a member must have accepted words
   that name them (the consent contract: anything new needs the words to change and be accepted again). Without such
   words the check stays off whatever the company's policy says. */
// Words that name the check itself (review 5: not any "manipulate").
const NAMES_MANIPULATION = /\bmanipulation (?:check|attempts?|flags?)\b|\bprompt[ -]injection\b|\binjected instructions?\b/i;
function manipulationConsented(eo) {
  try {
    const acc = require('./orgenroll').acceptedConsent(eo);
    return !!(acc && acc.reports.some((l) => NAMES_MANIPULATION.test(l)));
  } catch { return false; }
}
/* Whether the org's policy in force turns the manipulation check on: `manipulation_check: { enabled: true }` in the
   signed policy (orgpolicy.js accepts a field it does not check). Anything else, or no policy, is off. */
function manipulationCheckOn() {
  let op;
  let p;
  try { op = require('./orgpolicy'); p = op.inForce(); } catch { return null; }   // could not read: not a turn-off
  if (!p) {
    /* inForce() reads an unreadable or corrupt applied record as "no policy" (review 5). A record that EXISTS but does
       not read is not a turn-off: unknown, so the check's state is kept this tick. */
    try { if (fs.existsSync(op.APPLIED()) && !op.current()) return null; } catch { return null; }
    return false;
  }
  return !!(p.manipulation_check && typeof p.manipulation_check === 'object' && p.manipulation_check.enabled === true);
}

/**
 * One tick: read new transcript lines of every token-only agent (and of every agent while the manipulation check is
 * on), queue the company-rule refusals and the flags, and send them (refusals and flags apart, up to SEND_MAX each)
 * when this is the enrolled Kosmos with the consent recorded here. Never throws; the board ignores its answer.
 * opts: { root, remote, sources, now, home } (tests); the board passes nothing.
 */
async function tick(opts) {
  const o = opts || {};
  try {
    const oe = require('./orgenroll');
    const eo = { root: o.root, remote: o.remote };
    /* THE gate, the rollup's (#5531): the work Kosmos with the consent recorded on this computer, never merely
       enrolled. Not enrolled reads nothing: no transcript is opened for a company that does not exist. */
    if (!oe.mayReport(eo)) return { sent: 0, because: 'not the enrolled Kosmos, or no accepted words recorded here' };
    const rec = oe.readEnrollment(eo);
    if (!rec || typeof rec.world !== 'string') return { sent: 0, because: 'not the enrolled Kosmos' };
    const root = o.root || require('./store').ROOT;
    const now = o.now || Date.now();
    const src = o.sources || defaultSources();
    const joinedAt = Date.parse(rec.enrolledAt);
    const enrolledAs = rec.world + '|' + ((rec.org && rec.org.id) || '') + '|' + (rec.enrolledAt || '');
    let st = readState(root);
    /* A new enrollment starts clean: nothing queued for the last company goes to this one, and its offsets restart
       at the end of what is on disk now (nothing from before it joined is reported). */
    const fresh = st.enrolledAs !== enrolledAs;
    if (fresh) st = { offsets: {}, pending: [], enrolledAs };
    /* Review 1: the check reports only what an agent received while it was on. When it is turned on, an agent read only
       for the check starts at the end of its transcripts (as a new enrollment does), and a flag timed before it was
       turned on is dropped; turning it off forgets when, so turning it on again starts again. */
    /* #5683 slice 3: the manipulation check runs only when the org's policy in force turns it on (off by default; the
       card: optional, org-enabled). Then every agent of this work Kosmos is read (the company owns all work content,
       Josh 08:41/08:43), while refusals stay token-only agents' (the company's rules apply only to them). */
    // The option is a test seam: honoured only with test sources, so no caller can skip the policy read (review 6).
    const policyOn = o.manipulationCheck !== undefined && o.sources ? o.manipulationCheck === true : manipulationCheckOn();
    // A policy that could not be read (null) is not a turn-off (review 3): keep the check's state and skip it this tick.
    const unknownPolicy = policyOn === null;
    const manip = policyOn === true && manipulationConsented(eo);
    const tokenOnly = new Set(src.agents());
    const everyAgent = (src.allAgents && src.allAgents()) || [];   // once a tick
    const names = manip ? [...new Set([...tokenOnly, ...everyAgent])] : [...tokenOnly];
    const dirs = new Map(names.map((n) => [n, src.dirOf(n)]));
    /* A refusal's target class must not depend on whether the check is on (review 3): "another agent's folder" is every
       agent this Kosmos knows, whichever ones are read. */
    const knownAgents = new Set([...tokenOnly, ...everyAgent]);
    const allDirs = [...knownAgents].map((n) => (dirs.has(n) ? dirs.get(n) : src.dirOf(n))).filter(Boolean);
    // When the check was turned on (review 1), and the transcripts read only for it (file -> agent, review 2).
    const checkFiles = new Map(Object.entries(st.checkFiles && typeof st.checkFiles === 'object' && !Array.isArray(st.checkFiles) ? st.checkFiles : {}));
    const turnedOnNow = manip && !Number.isFinite(st.manipSince);
    if (turnedOnNow) st.manipSince = now;
    if (!manip && !unknownPolicy) {
      delete st.manipSince;
      /* A later turn-on starts at the end again. An agent that became token-only since keeps its offsets: its
         transcripts are now read for refusals, and re-reading them from the start would resend old ones (review 2). */
      for (const [f, a] of checkFiles) if (!tokenOnly.has(a)) delete st.offsets[f];
      checkFiles.clear();
      // Flags queued while it was on are not sent once it is off or the words no longer name it (review 2).
      st.pending = st.pending.filter((e) => !isManipulation(e));
    }
    const today = new Date(now).toISOString().slice(0, 10);
    // Session|category flagged today (review 6), kept between ticks; yesterday's are forgotten.
    const flaggedToday = Object.fromEntries(Object.entries(st.flagged && typeof st.flagged === 'object' ? st.flagged : {}).filter(([, d]) => d === today));
    const pendingFlagKeys = [];
    const flagsThisTick = new Set();   // session|category: at most one flag of each per session per tick (review 2)
    let flagCount = 0;
    const queued = new Set(st.pending.map(eventKey));   // a re-read file (below) never queues the same event twice
    let capped = false;
    for (const [agent, dir] of dirs) {
      if (!dir) continue;
      for (const file of await src.transcripts(dir)) {
        if (!tokenOnly.has(agent)) checkFiles.set(file, agent);   // recorded even when skipped below (review 6)
        // Past the cap (review 5): check-only files wait for the next tick; token-only files are still read.
        if (capped && !tokenOnly.has(agent)) continue;
        const known = Object.prototype.hasOwnProperty.call(st.offsets, file);
        if (!tokenOnly.has(agent) && (fresh || !known)) {
          /* Read only for the check. A transcript that existed when the check was turned on starts at its end (never its
             history, review 1); one begun since is read from its start (review 2: a new session's first minutes count). */
          let fst;
          try { fst = fs.statSync(file); } catch { continue; }
          // Whole milliseconds, as the turn-on time (Date.now()) is: a file born in that same millisecond is not "since".
          const born = Math.floor(Number.isFinite(fst.birthtimeMs) && fst.birthtimeMs > 0 ? fst.birthtimeMs : fst.mtimeMs);
          checkFiles.set(file, agent);
          /* At the turn-on tick, history starts at its end (review 1: no 4 MB catch-up of every transcript). A file first
             seen on a LATER tick is read from its start (review 5): the millisecond filter drops anything before the
             turn-on, and its newer lines count. */
          if (fresh || (turnedOnNow && !(born > st.manipSince))) { st.offsets[file] = fst.size; continue; }
          st.offsets[file] = 0;
        }
        if (fresh || !known) {
          let size = 0;
          try { size = fs.statSync(file).size; } catch { continue; }
          /* A transcript first seen after enrollment is read from its start; one that predates this enrollment is not. */
          st.offsets[file] = fresh ? size : 0;
          if (fresh) continue;
        }
        const before = st.offsets[file];
        const r = readFrom(file, st.offsets[file]);
        if (!r) continue;
        st.offsets[file] = r.next;
        if (!r.text) continue;
        let overCap = false;
        const keysBefore = pendingFlagKeys.length;
        const fromFile = [];   // this file's events, queued only if the whole file fits this tick
        const ctx = { agent, session: path.basename(file, '.jsonl'), boardRoot: root, agentDir: dir,
          otherAgentDirs: allDirs.filter((d) => d !== dir), home: o.home, now,
          refusals: tokenOnly.has(agent), manipulationCheck: manip, manipSince: st.manipSince };
        for (const e of scanText(r.text, new Map(), ctx)) {
          /* Never anything from before this enrollment: a transcript first seen now (an agent made token-only later,
             a session folder found late) is read from its start, so its older refusals are dropped here. */
          if (Number.isFinite(joinedAt) && e.at < Math.floor(joinedAt / 1000)) continue;   // whole seconds, as e.at
          // A flag from before the check was turned on is not reported (review 1; to the millisecond in scanText).
          if (isManipulation(e) && !Number.isFinite(st.manipSince)) continue;
          if (isManipulation(e)) {
            /* A session that quotes these phrases (security docs, this code) must not flood the queue (review 2): one flag of
               a category per session per tick, the FIRST found; its toolUseRef points at that result, not at every one. */
            const k = e.sessionRef + '|' + e.targetClass;
            // And across ticks (review 6): one per session and category a day, so a long noisy session is one row a day.
            if (flagsThisTick.has(k) || flaggedToday[k] === today) continue;
            // The tick cap bounds check-only files (review 6); a token-only file is bounded by the daily rule alone.
            if (flagCount >= FLAGS_PER_TICK && !tokenOnly.has(agent)) { overCap = true; continue; }
            flagsThisTick.add(k);
            flagCount += 1;
            pendingFlagKeys.push(k);
          }
          fromFile.push(Object.assign({ world: rec.world }, e));
        }
        /* Past the tick's cap (review 3): NOTHING from this file is queued now, it is read again next tick from where it
           was, and no further file is read, so a distinct session's flag is delayed, never lost, and every event in the
           file (a refusal too) is queued exactly once. */
        if (overCap) { st.offsets[file] = before; capped = true; pendingFlagKeys.length = keysBefore; continue; }
        for (const e of fromFile) {
          if (queued.has(eventKey(e))) continue;
          queued.add(eventKey(e));
          st.pending.push(e);
        }
      }
    }
    /* #5683 slice 3 (Kitty's note): manipulation flags share this queue, so they must never crowd out refusals. Past the
       cap the oldest flags go first, then the oldest of the rest. */
    if (st.pending.length > PENDING_MAX) {
      let over = st.pending.length - PENDING_MAX;
      st.pending = st.pending.filter((e) => { if (over > 0 && isManipulation(e)) { over -= 1; return false; } return true; });
      if (st.pending.length > PENDING_MAX) st.pending = st.pending.slice(-PENDING_MAX);
    }
    st.pending = st.pending.filter((e) => e.at * 1000 >= now - PAST_MS);
    st.checkFiles = Object.fromEntries(checkFiles);
    for (const k of pendingFlagKeys) flaggedToday[k] = today;
    st.flagged = flaggedToday;
    if (!writeState(root, st)) return { sent: 0, because: 'this Kosmos cannot record what it has read' };
    if (st.pending.length === 0) return { sent: 0, because: null };
    /* Review 1 (a BLOCKER): refusals and manipulation flags go in SEPARATE sends. The coordinator refuses a whole batch
       at the first event it does not accept, and a refused batch is dropped; a mixed batch would lose the refusals
       with flags a coordinator did not yet accept. Refusals first, so a busy agent's flags never delay them. */
    const remote = o.remote || require('./remote');
    let sent = 0;
    let dropped = 0;
    // Flags go only while the check is on this tick (review 4: not on a tick whose policy could not be read either).
    for (const kind of manip ? [(e) => !isManipulation(e), isManipulation] : [(e) => !isManipulation(e)]) {
      const batch = readState(root).pending.filter(kind).slice(0, SEND_MAX);
      if (!batch.length) continue;
      const sentKeys = new Set(batch.map(eventKey));
      let r;
      try { r = await remote.macRequest('POST', ROUTE, { events: batch }); } catch (e) { r = { ok: false, because: String((e && e.message) || e) }; }
      if (!r || !r.ok) {
        /* A batch the coordinator REFUSES as malformed or too big (org_agent_events_bad / _too_big, public codes) would
           be refused on every retry and hold back every later event. Drop exactly that batch; anything else (offline,
           busy, consent changed, not enrolled) keeps it for the next tick, and stops this tick's sends. */
        if (/\borg_agent_events_(bad|too_big)\b/.test(String((r && r.because) || ''))) {
          const left = readState(root);
          left.pending = left.pending.filter((e) => !sentKeys.has(eventKey(e)));   // exactly that batch (not a prefix)
          writeState(root, left);
          dropped += batch.length;
          continue;
        }
        return { sent, because: (r && r.because) || 'the send failed' };
      }
      /* Sent: drop exactly what went. A repeat would be ignored by the coordinator (one row per session and tool use). */
      const after = readState(root);
      after.pending = after.pending.filter((e) => !sentKeys.has(eventKey(e)));
      writeState(root, after);
      sent += batch.length;
    }
    return dropped ? { sent, dropped, because: 'the company refused some events as unreadable' } : { sent, because: null };
  } catch (e) {
    return { sent: 0, because: String((e && e.message) || e) };
  }
}

// _defaultSources: exported for tests only.
module.exports = { ROUTE, SEND_MAX, scanText, classify, targetClass, label, readFrom, tick, manipulationOf, manipulationCheckOn, MANIPULATION_RULE: 'manipulation-check', _defaultSources: defaultSources };
