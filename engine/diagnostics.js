'use strict';

/* #5959 slice 4: the diagnostics file a person saves for the builders (GET /api/diagnostics, Settings > Advanced).

   build() shapes what the route gathered and redacts it (engine/diagredact) before it is returned, so no string
   leaves this module unredacted. build() reads nothing itself (readBoardLog, beside it, is the one reader): the route passes the cards, the report reader, the account
   reader and the log lines in, which keeps it testable without a board.

   What is NOT in it, on purpose: message text, instructions, a report's `on` text, and an account problem's own
   sentence (it quotes the vendor). A builder needs states and failures, not the conversation. */

const { MAX_LINE_CHARS, MAX_LINES } = require('./logring');
const cardlabel = require('./cardlabel');
const { maskByteRuns, maskByteRunLines } = require('./byteruns');
const { MASK } = require('./secretmask');

const FILE_VERSION = 1;
const AGENT_LOG_LINES = 50;
const LOG_TAIL_LINES = 300;

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* The same redactor, which also masks long runs of byte numbers (engine/byteruns) in every string. Those first: the rule
   for a labelled value (`secret: 1, 2, ...`) takes only the first number, and what it leaves may be too short a run. */
function withByteRuns(base) {
  const redactText = (text) => base.redactText(maskByteRuns(text, MASK));
  const redactDeep = (value) => {
    if (typeof value === 'string') return maskByteRuns(value, MASK);
    if (Array.isArray(value)) return value.map(redactDeep);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v)]));
    return value;
  };
  return { redactText, redactDeep: (value) => base.redactDeep(redactDeep(value)) };
}

/* A name matched whole (not inside a longer name), compiled once per agent. */
function namePattern(n) { return new RegExp('(?<![A-Za-z0-9_-])' + escapeRe(n) + '(?![A-Za-z0-9_-])'); }
/* Whether a log line names this agent: its session name or display name, as strings or as patterns from namePattern. */
function namesAgent(line, names) {
  return names.some((n) => (n instanceof RegExp ? n : namePattern(n)).test(line));
}

const AGENT_LINE_CHARS = 500;
const TAIL_LINE_CHARS = 2000;
const CUT_MARK = '[cut]';   // logring keeps 256 more, so the redactor sees past this cut
const MASKED_BLOCK = '[a private key, taken out]';
const BLOCK_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const BLOCK_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/;
const MAX_BLOCK_LINES = 100;   // an RSA-4096 body is about 50 lines of 64; a block never takes more than this
// A PEM body line (64 base64 characters, the last shorter): a digit, a capital, and a letter past f or a + or /. Not
// a hex digest alone (a git sha) and not a lowercase path.
// A board.log line starts with logstamp's time (engine/logstamp.js), so that is allowed in front.
const KEY_BODY_LINE = /^\s*(?:\d{4}-\d{2}-\d{2}T[0-9:.]+Z\s+)?(?=[A-Za-z0-9+\/]*[g-zG-Z+\/])(?=[A-Za-z+\/]*[0-9])(?=[a-z0-9+\/]*[A-Z])[A-Za-z0-9+\/]{40,}={0,2}\s*$/;

/* A long run of byte numbers printed over several lines (a list of more than a few items is) is masked line by line. */
const LINE_TIME = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z\s/;   // engine/logstamp puts it in front of every board.log line
function maskRunsAcrossLines(entries) {
  const lines = entries.map((e) => e.line);
  const masked = maskByteRunLines(lines, MASK, LINE_TIME);
  return entries.map((e, n) => (masked[n] === lines[n] ? e : { ...e, line: masked[n] }));
}

/* A private key logged across lines is taken out whole: the line that begins it, every line after, and the line that
   ends it. The redactor sees one line at a time and would mask only the BEGIN line. A block with no END takes at most
   MAX_BLOCK_LINES lines. */
function maskKeyBlocks(entries) {
  let inside = 0;   // lines a block may still take
  return entries.map((e) => {
    const begin = e.line.search(BLOCK_BEGIN);
    if (!inside && begin >= 0) {
      const rest = e.line.slice(begin).replace(BLOCK_BEGIN, '');
      /* A block starts only when the line ENDS at its BEGIN marker (the body follows on the next lines). A key on one line
         (escaped \n in a JSON dump, say) is this line only: secretmask's pattern takes it, and a cut that lost its END
         must not turn every later line into a key. */
      if (/^\s*$/.test(rest)) inside = MAX_BLOCK_LINES;
      return { ...e, line: MASKED_BLOCK };
    }
    if (inside) {
      inside -= 1;
      if (BLOCK_END.test(e.line)) inside = 0;
      return { ...e, line: MASKED_BLOCK };
    }
    /* A window that starts inside a block (the ring's oldest lines dropped, or board.log's tail cut) has no BEGIN to
       start from: a line that is only a key body's base64, or that ends a block, is taken out on its own. */
    if (KEY_BODY_LINE.test(e.line) || BLOCK_END.test(e.line)) return { ...e, line: MASKED_BLOCK };
    return e;
  });
}

// A label that cannot be worked out (any error inside labelOf) reads null for that agent, by design, and the file is still
// made. Only a cardlabel module that fails to load is loud (it is required at the top).
function labelOf(card) {
  try { return cardlabel.labelOf(card); } catch { return null; }
}

function reportOf(readReport, sessionName) {
  try {
    const rep = readReport(sessionName);
    if (!rep || rep.found !== true) return null;
    // askedAt (#5943): when a waiting question was first made, which report show ages a stale report from.
    return { state: rep.state || null, by: rep.by || null, at: rep.at || null, askedAt: rep.askedAt || null };
  } catch { return { unreadable: true }; }
}

function accountOf(accountProblemOf, card) {
  try {
    const p = accountProblemOf(card);
    return p ? { kind: p.kind || null, provider: p.provider || null } : null;
  } catch { return { unreadable: true }; }
}

/* kosmos#10083: the agent's last stall trace, as the reader wrote it, or null; { unreadable: true } when reading threw.
   Review 2 W5: one older than STALL_TRACE_DAYS is said in a line (when, which report, how many entries), not carried
   whole, so a fleet's file does not grow with every report ever made. */
const STALL_TRACE_DAYS = 7;
/* Review 7: room for several full traces (about 0.85 MB each, indented). Review 8: counted with each trace at the top
   level; inside the downloaded file each sits a few levels deeper, so the file's share can be up to about a third more. */
const STALL_TRACES_BYTES = 4 * 1024 * 1024;
const STALL_TRACE_MIN_BYTES = 64 * 1024;
function stallTraceOf(read, sessionName, now, budget) {
  if (typeof read !== 'function') return null;
  try {
    const t = read(sessionName) || null;
    if (!t) return null;
    if (t.tooLarge === true) return { tooLarge: true };   // review 6: a trace that existed, not an old one
    const made = Date.parse(t.made);
    const nowMs = now instanceof Date ? now.getTime() : Date.now();
    // Review 3 NIT 1: an age that cannot be read is taken as old (the publisher always writes `made`).
    const line = (why) => ({ made: t.made || null, since: t.since || null, count: t.count || null,
      entries: Array.isArray(t.entries) ? t.entries.length : 0, [why]: true });
    if (!Number.isFinite(made) || nowMs - made > STALL_TRACE_DAYS * 24 * 3600 * 1000) return line('old');
    /* Review 5 W1: the traces in one file share STALL_TRACES_BYTES; past it a trace is its line, so a fleet that all
       reported this week still gives a small file. */
    const bytes = (v) => Buffer.byteLength(JSON.stringify(v, null, 2));   // review 6: as written (indented); review 7: bytes
    if (STALL_TRACES_BYTES - budget.used < STALL_TRACE_MIN_BYTES) return line('overBudget');   // review 8 NIT: spent
    const size = bytes(t);
    if (budget.used + size <= STALL_TRACES_BYTES) { budget.used += size; return t; }
    /* Review 7: over the budget, the newest entries that fit are carried, marked cut: they are the window around the
       report, the part a builder reads. Too little left for a useful tail, and it is its line. */
    const left = STALL_TRACES_BYTES - budget.used;
    if (!Array.isArray(t.entries) || left < STALL_TRACE_MIN_BYTES) return line('overBudget');
    // An entry as it sits in the array (four spaces deeper than on its own), so the estimate is not short (review 8).
    const inArray = (e) => Buffer.byteLength(JSON.stringify(e, null, 2).replace(/\n/g, '\n    ')) + 6;
    let kept = [];
    let used = bytes({ ...t, entries: [], cut: true, trimmed: 9999 });
    for (let n = t.entries.length - 1; n >= 0; n -= 1) {
      const b = inArray(t.entries[n]);
      if (used + b > left) break;
      used += b; kept.unshift(t.entries[n]);
    }
    // Review 8: measured whole, as the budget measures a whole trace; the oldest go until it fits.
    let out = { ...t, entries: kept, cut: true, trimmed: t.entries.length - kept.length };
    while (kept.length && bytes(out) > left) {
      kept = kept.slice(Math.max(1, Math.ceil(kept.length / 50)));
      out = { ...t, entries: kept, cut: true, trimmed: t.entries.length - kept.length };
    }
    if (!kept.length) return line('overBudget');
    budget.used += bytes(out);
    return out;
  } catch { return { unreadable: true }; }
}

/* inputs:
     version, platform, now (Date)                the board
     cards                                         the roster's cards
     readReport(sessionName)                       engine/selfreport read
     readStallTrace(sessionName)                   engine/win32streamstate traceFor (kosmos#10083), or absent
     accountProblemOf(card)                        engine/accountproblem
     ringLines   [{at, stream, line}]              engine/logring, since this board started
     fileLines   [string] | null                   the tail of board.log (as many lines as the ring holds), when it is this board's
     fileSource  string | null                     where fileLines came from, for the reader
     fileWhy     string | null                     why there are no fileLines (readBoardLog's `why`)
     redactor    { redactText, redactDeep }        engine/diagredact; when not given, this computer's own, which masks
                                                   no held values (only a caller that passes `secrets` gets those) */
function build(inputs) {
  const i = inputs || {};
  const base = i.redactor && typeof i.redactor.redactDeep === 'function' ? i.redactor : require('./diagredact').makeRedactor();
  // Long runs of byte numbers go too. Here and not in diagredact, whose other users read a person's own files.
  const redactor = withByteRuns(base);
  // A roster that could not be read (safeRoster's null) is said so, never shown as a board with no agents.
  const cardsRead = Array.isArray(i.cards);
  const cards = cardsRead ? i.cards : [];
  const ring = Array.isArray(i.ringLines) ? i.ringLines : [];
  const fileLines = Array.isArray(i.fileLines) ? i.fileLines : null;
  /* One source, oldest first: board.log when the board could read it (it already holds every line the ring does, and
     the lines from before the last restart), otherwise the ring (output to a pipe or a terminal, or a Windows log that could not be opened or was moved), which
     starts at this board's start. */
  const all = maskRunsAcrossLines(maskKeyBlocks(fileLines
    ? fileLines.map((line) => ({ at: null, stream: null, line }))   // one shape either way; board.log lines carry their own stamp
    : ring.map((e) => ({ at: e.at || null, stream: e.stream || null, line: e.line }))));
  /* Lines are chosen from the text as written, then each chosen line is redacted WHOLE and only then cut, so a key or a
     name that straddles the cut is redacted, not cut into a piece the redactor cannot recognise. Each line is redacted
     once, however many lists it is in. */
  const redacted = new Map();
  const shown = (e, max) => {
    let text = redacted.get(e);
    if (text === undefined) {
      text = redactor.redactText(e.line);
      /* A line the ring or board.log cut when it was stored ends in a piece of whatever was there. Redaction can shorten
         a line (a home path becomes ~), so that piece can come inside the shown length, and a piece of a key matches
         no key. The trailing run of key characters is dropped and the cut said, whatever the shrinkage. */
      if (e.line.length >= MAX_LINE_CHARS) text = text.replace(/[A-Za-z0-9_+\/=.-]+$/, '') + CUT_MARK;
      redacted.set(e, text);
    }
    // Any line cut on its way out says so, at the end, within its length.
    if (text.length > max) text = text.slice(0, max - CUT_MARK.length) + CUT_MARK;
    return { at: e.at, stream: e.stream, line: text };
  };
  const agentLines = [];
  const traceBudget = { used: 0 };   // kosmos#10083 review 5 W1
  const agents = cards.filter((c) => c && c.sessionName).map((c) => {
    // At least 3 characters, as the redactor's names: a two-letter name would claim unrelated lines.
    const names = [...new Set([c.sessionName, c.name].filter((n) => typeof n === 'string' && n.length >= 3))].map(namePattern);
    // Cut shorter than the tail's lines, so a large fleet's file stays small (the full line is in the tail when recent).
    agentLines.push(all.filter((e) => namesAgent(e.line, names)).slice(-AGENT_LOG_LINES).map((e) => shown(e, AGENT_LINE_CHARS)));
    return {
      name: c.name || c.sessionName,
      sessionName: c.sessionName,
      runner: c.runner || null,
      // label: the card's word as the page shows it (engine/cardlabel, #5959 slice 1), so a builder reads what the person saw.
      // One label carries a value from the card ("Switching to <model name>"); it is redacted like every other string.
      card: { state: c.state || null, label: labelOf(c), stateReported: c.stateReported || null, stateReportedBy: c.stateReportedBy || null },
      // When it was last seen working (#5959 slice 2, status.js lastWorkedOf): { at, why }, or null when the card has none
      // (no pane, or a pane that is not ours). The two fields are named, so a field added there later is not carried here.
      lastWorked: c.lastWorked ? { at: c.lastWorked.at || null, why: c.lastWorked.why || null } : null,
      report: reportOf(i.readReport || (() => null), c.sessionName),
      crashLoop: c.crashLoop || null,
      stuckError: c.stuckError || null,   // a terminal error that keeps coming back (#5154), as the roster carries it
      account: accountOf(i.accountProblemOf || (() => null), c),
      /* kosmos#10083: what the stream reader saw and decided before its last "Messages stuck" report: event shapes, write
         times and its own flags, never text (win32streamstate traceShapeOf). Null when it never made one. */
      stallTrace: stallTraceOf(i.readStallTrace, c.sessionName, i.now, traceBudget),
    };
  });
  // Everything but the lines is redacted here; the lines were redacted above.
  const out = redactor.redactDeep({
    kosmosDiagnostics: FILE_VERSION,
    made: (i.now instanceof Date ? i.now : new Date()).toISOString(),
    board: { version: i.version || null, platform: i.platform || null },
    agentsRead: cardsRead,
    agents,
    log: {
      // Where the lines came from, so a reader knows whether lines from before the last restart could be here.
      source: fileLines ? (i.fileSource || 'board.log') : 'since this board started',
      // Why board.log was not used, when it was not: missing, not this board's output, or unreadable.
      boardLog: fileLines ? 'read' : (i.fileWhy || 'missing'),
    },
  });
  out.agents.forEach((a, n) => { a.logLines = agentLines[n]; });
  out.log.tail = all.slice(-LOG_TAIL_LINES).map((e) => shown(e, TAIL_LINE_CHARS));
  return out;
}

const READ_TAIL_BYTES = 256 * 1024;

/* The last `max` lines of board.log, only when it is this board's own output: the file `logPath` names must be the
   open file on `outFd` (one descriptor, or each of a list; same device and inode). A board.log left by another run (a board started from a terminal, say)
   is not this board's log and gives null, as does a missing or unreadable file; `why`, when given, says which.
   Reads at most READ_TAIL_BYTES. */
function readBoardLog(logPath, outFd, max, why) {
  const fs = require('node:fs');
  const said = (w) => { if (why && typeof why === 'object') why.why = w; return null; };
  let fd = null;
  try {
    try { fd = fs.openSync(logPath, 'r'); } catch (e) { return said(e && e.code === 'ENOENT' ? 'missing' : 'unreadable'); }
    // #7229: BigInt ids, so on Windows another file whose number id collides with board.log's is not taken for it.
    const file = fs.fstatSync(fd, { bigint: true });
    // Every stream named must go to this file (stdout and stderr both: a board whose stderr goes elsewhere would lose its
    // failures from a file read only from board.log).
    const outs = (Array.isArray(outFd) ? outFd : [outFd]).map((o) => fs.fstatSync(o, { bigint: true }));
    if (!file.isFile() || outs.some((o) => file.dev !== o.dev || file.ino !== o.ino)) return said('not this board\'s output');
    const size = Number(file.size);
    const start = Math.max(0, size - READ_TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    const got = fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.subarray(0, got).toString('utf8').split('\n');
    if (start > 0) lines.shift();   // the first line read is cut at the window's edge
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    // Cut as the ring cuts a line, so one huge line cannot fill the file or stall the redactor.
    return lines.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l)).map((l) => (l.length > MAX_LINE_CHARS ? l.slice(0, MAX_LINE_CHARS) : l))
      .slice(-(Number.isInteger(max) && max > 0 ? max : LOG_TAIL_LINES));
  } catch { return said('unreadable'); }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
}

module.exports = { build, namesAgent, readBoardLog, maskKeyBlocks, MASKED_BLOCK, AGENT_LINE_CHARS, TAIL_LINE_CHARS, MAX_BLOCK_LINES, FILE_VERSION, AGENT_LOG_LINES, LOG_TAIL_LINES, READ_TAIL_BYTES, SEARCH_LINES: MAX_LINES };
