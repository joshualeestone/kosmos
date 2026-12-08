'use strict';
/**
 * kosmos#10454: say once, in plain words, when a permission rule refuses an agent's call to Kosmos's own command.
 *
 * WHERE A REFUSAL IS SEEN. No hook fires for a call a deny rule refuses (PermissionDenied is the auto-mode classifier's
 * only, PermissionRequest is an ask, PostToolUseFailure excludes permission denials). Claude Code writes the refusal
 * into the session transcript as an error tool result, "Permission to use Bash with command <cmd> has been denied."
 * (measured for kosmos#5683 on 2.1.295, and again on 2026-12-07 in a live session: six such rows, each is_error).
 * engine/agentevents.js reads the same rows for a company's rules; this reads them for the person's own.
 *
 * WHICH REFUSALS COUNT. A Bash call whose OWN command (its tool_use input, never the refusal text, which a command's
 * output could imitate) is one simple command whose program is `kosmos` (the bare word or a path ending in /kosmos),
 * refused with that deny-rule text. A chained command (`cd x && kosmos post`) is not counted: Claude Code refuses the
 * whole line when any one piece is denied (an `env` piece does it), and the refusal does not say which piece, so naming
 * kosmos there would be a guess. A recorded miss, not a wrong notice.
 *
 * WHOSE RULE (review 2): the refusal text is the same for the person's own rule and a company's guard rule (agentevents.js
 * reads the same rows for the latter), so the words never claim the rule is the person's: "a permission rule", and "if
 * the rule is yours". A subagent's transcript counts as its agent's (receipt.transcriptsIn lists both).
 *
 * NOT SEEN, stated: a chained call (above); Codex, Gemini and Grok agents (their transcript shapes are unmeasured, as
 * on kosmos#5683); Windows (no transcript is read there today). A person who answers no to an ask is not a rule and is
 * not counted (its text is different); a PreToolUse hook's block is not a permission rule and is not counted either.
 */
const { readFrom } = require('./agentevents');

const DENIED_HEAD = /^Permission to use Bash\b/;
const DENIED_TAIL = / has been denied\.?\s*$/;
/* Tested on the head and the tail only, as agentevents.denied (a single regex over a large result could backtrack). */
function deniedBash(text) {
  return typeof text === 'string' && DENIED_HEAD.test(text.slice(0, 200)) && DENIED_TAIL.test(text.slice(-64));
}

function resultText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  return '';
}

/* A heredoc's body is data, not more commands: when the first line opens one (<<TAG, <<'TAG', <<"TAG", <<-TAG) and the
   command's last line is the tag, only the first line is the command. Anything else is read whole. */
/* Where a heredoc opens on a line: the index of a << (not a <<< here-string) that is outside quotes, or -1 (#10464
   review 1: a quoted "<<E" opens nothing in bash, so the lines after it are commands, not a body). */
function heredocAt(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"') i++; continue; }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === '\\') { i++; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return -1;   // review 2: the rest is a comment; nothing opens
    if (ch === '<' && line[i + 1] === '<' && line[i + 2] !== '<' && line[i - 1] !== '<') return i;
  }
  return -1;
}
function commandPart(cmd) {
  const nl = cmd.indexOf('\n');
  if (nl < 0) return cmd;
  const first = cmd.slice(0, nl);
  const at = heredocAt(first);
  if (at < 0) return cmd;
  /* The tag may be followed by redirections (<<'E' >/dev/null, <<E 2>&1), measured on this Mac's own refusals, and
     (#10464) by a pipe onward (<<'E' | head): what follows the pipe is judged by kosmosCallOf's own filter rule. A
     redirection holds no quote (#10464 review 1: "<<E 2>x" with the quote closing inside it). */
  /* Review 5 (#10464): the only redirections read are to a file descriptor or to /dev/null; a file (a rule may protect
     its path) or an input redirection is not read. */
  const m = /^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1((?:\s+(?:[0-9]*>>?&[0-9]+|[0-9]*>>?\/dev\/null|&>>?\/dev\/null))*)\s*(\|(?!\|).*)?$/.exec(first.slice(at));
  if (!m) return cmd;
  /* The body ends at the FIRST line that is the tag, as bash ends it; that line must be the last (#10464 review 1:
     a later line after the closing tag is a command). */
  /* Review 4 (#10464): with an UNQUOTED tag the body is not data to bash: it expands $(..), `..` and ${..}, and a
     backslash-newline is joined before a line is compared with the tag, so the body can end early and what follows
     runs. Such a body is not read; a quoted tag (<<'E', the shape agents use) is unaffected. */
  if (!m[1] && /[$`\\]/.test(cmd.slice(nl + 1))) return cmd;
  const lines = cmd.slice(nl + 1).replace(/\n+$/, '').split('\n');
  const close = lines.findIndex((l) => l.replace(/^\t+/, '') === m[2]);
  /* The opener and its redirections are taken out, so any < or > left in the line is one the parser refuses. */
  return close === lines.length - 1 ? first.slice(0, at) + ' ' + (m[4] || '') : cmd;
}

/* The command with every heredoc body taken out (the line that opens one is kept; its body, up to the line that is
   only its tag, is dropped). An unclosed heredoc drops everything after its opening line. */
/* The key an episode is kept by: the subcommand, and for a command group its verb too ("task add", "task list"), so a
   rule on one verb is not cleared by another going through (review 8: a deny on `kosmos task add` was cleared by the
   next `kosmos task list`). '' for none, or for anything that is not a plain word. */
const GROUPS = new Set(['task', 'project', 'records', 'community', 'agent', 'heavy', 'feedback', 'connections']);
function subOf(rest) {
  const plain = rest.filter((w) => w && !w.startsWith('-'));
  const word = (w) => typeof w === 'string' && /^[a-z][a-z-]{0,30}$/i.test(w);
  if (!word(plain[0])) return '';
  const sub = plain[0].toLowerCase();
  return GROUPS.has(sub) && word(plain[1]) ? sub + ' ' + plain[1].toLowerCase() : sub;
}

function withoutHeredocBodies(cmd) {
  const lines = cmd.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = /(?<!<)<<-?(?!<)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(lines[i]);   // review 6: not a <<< here-string
    if (!m) continue;
    while (i + 1 < lines.length && lines[i + 1].replace(/^\t+/, '') !== m[2]) i++;
    i++;   // the tag line itself
  }
  return out.join('\n');
}

/* The subcommand of a Bash command that is one simple command whose program is kosmos (its first word after the
   program that is not an option, lowercased; '' for none or for anything that is not a plain word), or null when it
   is not such a command. Quoting is honoured (a quoted ; or && is part
   of a word); a separator outside quotes (; | & && || a newline, a subshell's parentheses) makes it chained, and a
   command substitution or backtick makes it more than one command. Leading NAME=value assignments are skipped. */
/* The filters a kosmos call may be piped into and still be read as one kosmos call (review 4). Review 6: Claude Code
   refuses the whole line, so a rule on the FILTER reads the same as a rule on kosmos; only filters nobody plausibly
   denies are kept, so a piped refusal is not pinned on kosmos falsely. `| jq ...` and `| grep ...` (which a company
   may deny, and whose quoted arguments hold | and $) are deliberately not read: a missed notice, never a false one. */
const FILTERS = new Set(['head', 'tail', 'wc']);
/* #10464: a redirection to a file descriptor or to /dev/null inside a filter stage (`| head -n 5 2>&1`, `| wc -l
   >/dev/null`) changes where output goes, not what runs, so it is taken out before the check. A redirection to a file
   is still not read. */
/* Review 6: bounded by space or tab only, never a newline, so taking a redirection out cannot join two lines. */
const FD_REDIRECT = /(^|[ \t])(?:[0-9]*>>?&[0-9]+|[0-9]*>>?\/dev\/null|&>>?\/dev\/null|[0-9]*<\/dev\/null)(?=[ \t]|$)/g;
function pipedToFilters(rest) {
  rest = rest.replace(FD_REDIRECT, ' ');
  /* Review 3 (#10464): a quote or backslash after the pipe can carry the line on past a newline, so bash reads lines
     this parser does not; never read. */
  if (/[;&`\n()<>$'"\\]/.test(rest)) return false;   // another command, a substitution, a redirection or quoting
  const stages = rest.split('|');
  /* Review 5 (#10464): a filter's arguments are options and counts only. A file argument (`head ~/.ssh/id_rsa`), a
     glob or a long option (`wc --files0-from=..`) reads a file a rule may protect, so it is not read. */
  return stages.every((st) => {
    const w = st.replace(/^[ \t]+|[ \t]+$/g, '').split(/[ \t]+/);   // review 8: bash splits on space and tab only
    if (!FILTERS.has(w[0])) return false;
    for (let j = 1; j < w.length; j++) {
      if (/^-[nc]$/.test(w[j]) && /^[+-]?[0-9]+$/.test(w[j + 1] || '')) { j++; continue; }
      if (!/^-(?:[0-9]+|[nc][+-]?[0-9]+|[lwcmLq]+)$/.test(w[j])) return false;
    }
    return true;
  });
}
/* Review 6 (#10464): an allowlist, not a list of the dangerous ones (which kept leaking: NODE_V8_COVERAGE writes files,
   NODE_EXTRA_CA_CERTS reads one). Only a few that change only how text looks are read. */
/* Review 7: no KOSMOS_* either: the launcher reads KOSMOS_HOME, KOSMOS_OPEN_BIN, KOSMOS_TMUX_* and others as the
   program or file to run. */
const SAFE_ASSIGN = /^(?:LANG|LC_[A-Z]+|TZ|NO_COLOR|FORCE_COLOR|COLUMNS|LINES)=/;
function kosmosCallOf(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim() || cmd.length > 100000) return null;
  /* Review 2 (#10464): with a carriage return a heredoc's tag is "E\r" to bash and "E" here, so the two would end the
     body on different lines. Not read: a missed notice, never a false one. */
  if (cmd.includes('\r')) return null;
  /* Review 3: $'..' and $".." quote by other rules (an escaped quote inside $'..'), so where a quote ends differs; not
     read. */
  if (/\$['"]/.test(cmd)) return null;
  /* Review 5 (#10464): a redirection to a file descriptor or /dev/null changes where output goes, not what runs; it
     is taken out. Any other < or > (a file a rule may protect) is refused below. */
  const part = commandPart(cmd.replace(/^[ \t\n]+|[ \t\n]+$/g, ''))   /* review 8: bash trims only these */.replace(FD_REDIRECT, ' ');
  const words = [];
  let cur = '';
  let any = false;
  const raws = [];   // review 6: each word as written, so a quoted "A=1" is not taken for an assignment
  let start = -1;
  let end = part.length;
  let q = null;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (start < 0 && (q || (ch !== ' ' && ch !== '\t'))) start = i;
    if (q) {
      if (ch === q) q = null;
      else if (ch === '\\' && q === '"' && i + 1 < part.length) cur += part[++i];
      /* Review 7: ${..} and $[..] can evaluate a subscript as arithmetic, which runs a substitution held in a variable. */
      else if (q === '"' && (ch === '`' || (ch === '$' && /[({[]/.test(part[i + 1] || '')))) return null;
      else cur += ch;
    } else if (ch === "'" || ch === '"') { q = ch; any = true; }
    else if (ch === '\\' && part[i + 1] === '\n') i++;
    else if (ch === '\\' && i + 1 < part.length) { cur += part[++i]; any = true; }
    else if (ch === '`' || (ch === '$' && /[({[]/.test(part[i + 1] || ''))) return null;
    else if (ch === '<' || ch === '>') return null;   // review 5: a redirection to or from a file
    else if (/[;|&()\n]/.test(ch)) {
      /* Review 7: the fd and /dev/null redirections were taken out before this loop and any other < or > refused, so a
         & left here is always a separator (the old skip for 2>&1 also skipped an ESCAPED \>&, hiding a background &). */
      /* Review 4: `kosmos task list p | head` is a common shape. When every later stage is a read-only filter that no
         permission rule here refuses, the refused piece can only be kosmos, so it counts; anything else is not read. */
      if (ch === '|' && part[i + 1] !== '|' && pipedToFilters(part.slice(i + 1))) { end = i; break; }
      return null;
    } else if (/\s/.test(ch)) {
      /* Review 3: bash splits words on space and tab only; another space-like character is part of a word to bash. */
      if (ch !== ' ' && ch !== '\t') return null;
      if (cur || any) { words.push(cur); raws.push(part.slice(start, i)); }
      cur = ''; any = false; start = -1;
    }
    else { cur += ch; any = true; }
  }
  if (q) return null;   // an unclosed quote: not a command we can read
  if (cur || any) { words.push(cur); raws.push(part.slice(start, end).replace(/[ \t]+$/, '')); }
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(raws[i])) {
    /* Review 5/6 (#10464): an assignment can make the shell or node run or open something first (BASH_ENV,
       NODE_OPTIONS, NODE_V8_COVERAGE, a PATH that picks another kosmos); only SAFE_ASSIGN names are read. */
    if (!SAFE_ASSIGN.test(raws[i])) return null;
    i++;
  }
  /* A word that only LOOKS like an assignment once its quotes are gone ("A=1", \A=1) is the command to bash; the
     program check below refuses it, as it is not kosmos. */
  const prog = words[i];
  if (typeof prog !== 'string' || !prog || !(prog === 'kosmos' || /\/kosmos$/.test(prog))) return null;
  return subOf(words.slice(i + 1));
}

/* The subcommands of every kosmos program word anywhere in a command, chained or not (review 2). Used ONLY to clear: a
   chained command that got a non-error result ran its kosmos piece without a refusal (Claude Code refuses a whole line
   or none of it), so it shows the rule no longer refuses that subcommand. Never used to raise, where the refused piece
   is unknown. Loose on purpose (quotes are not honoured): a wrong match can only clear a notice early, never raise one. */
function kosmosSubsAnywhere(cmd) {
  const out = new Set();
  if (typeof cmd !== 'string' || cmd.length > 100000) return out;
  cmd = withoutHeredocBodies(cmd);   // review 5: a card body quoting `kosmos post ...` is text, not a call
  /* Review 7: one pass, quote-aware. A separator (; | & ( ) a newline, a backtick, $( ) splits only OUTSIDE quotes, so a
     grep pattern or a commit message that only mentions `kosmos post` is text, and the cost is linear in the length
     (the regex this replaces went quadratic on long separator-dense inline code: 2 s at 100k characters). */
  const take = (seg) => {
    const words = seg.trim().split(/\s+/);
    let i = 0;
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
    const prog = words[i];
    if (!prog || !(prog === 'kosmos' || /\/kosmos$/.test(prog))) return;
    out.add(subOf(words.slice(i + 1)));
  };
  let seg = '';
  let q = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"') i++; else seg += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === '\\') { i++; continue; }
    if (/[;|&()\n`]/.test(ch) || (ch === '$' && cmd[i + 1] === '(')) { take(seg); seg = ''; continue; }
    seg += ch;
  }
  take(seg);
  return out;
}

/* What `text` (a transcript's new complete lines) says about this agent's kosmos calls: `refused`, one
   { at, toolUseId, sub } per refusal of a kosmos call, and `through`, one { at, sub } per kosmos call that got a
   non-error result (a rule that refuses never produces one). `sub` is the subcommand (kosmosCallOf). Not pure: `calls` keeps each Bash call's answer to isKosmosCall until its result
   arrives (a call and its result can fall in two reads). Nothing of the command or its output is kept. */
function scanText(text, calls) {
  const refused = [];
  const through = [];
  for (const line of String(text || '').split('\n')) {
    if (!line || (!line.includes('"tool_use"') && !line.includes('"tool_result"'))) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const blocks = row && row.message && Array.isArray(row.message.content) ? row.message.content : [];
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_use' && typeof b.id === 'string') {
        if (b.name === 'Bash') {
          const cmd = b.input && b.input.command;
          const one = kosmosCallOf(cmd);
          const anywhere = one === null ? kosmosSubsAnywhere(cmd) : null;
          calls.set(b.id, one !== null ? one : (anywhere.size ? { anywhere } : null));
        }
        if (calls.size > 5000) calls.delete(calls.keys().next().value);   // a call never answered is not kept forever
        continue;
      }
      if (b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      const kos = calls.get(b.tool_use_id);
      calls.delete(b.tool_use_id);
      if (kos === null || kos === undefined) continue;   // not a kosmos call, or its call was never seen ('' is a kosmos call with no subcommand: kosmos --version)
      const t = Date.parse(row.timestamp);
      const at = Number.isFinite(t) ? t : null;
      if (typeof kos !== 'string') {   // a chained command with kosmos in it: it can only clear
        if (b.is_error !== true && at !== null) for (const sub of kos.anywhere) through.push({ at, sub });
        continue;
      }
      if (b.is_error === true && deniedBash(resultText(b.content))) refused.push({ at, toolUseId: b.tool_use_id, sub: kos });
      else if (b.is_error !== true && at !== null) through.push({ at, sub: kos });
    }
  }
  return { refused, through };
}

const READ_BUDGET = 8 * 1024 * 1024;   // bytes read across every transcript in one sweep (the read is sync)
const RECENT_MS = 60 * 60 * 1000;      // a transcript not written in the last hour is not read this sweep
const COLD_RECHECK_MS = 10 * 60 * 1000;   // a transcript found cold is not looked at again for this long (review 1)
const FRESH_MS = 15 * 60 * 1000;       // a refusal older than this is not raised (a backlog read late is not news)
const FORGET_MS = 2 * 60 * 60 * 1000;  // a refused subcommand not refused again for this long is forgotten (ownbounds STALE_MS)
const KEEP_FILE_MS = 24 * 60 * 60 * 1000;
const LIST_EVERY_MS = 10 * 60 * 1000;   // an agent's transcript list is read again this often (review 2)
const LATE_TAIL = 1024 * 1024;          // a transcript first seen after boot is read from at most this far from its end
const PUSH_EVERY_MS = 24 * 60 * 60 * 1000;   // one phone push per agent per day for this (review 2: no push per flip)

/* The phone is told about a refused-kosmos episode at most once a day per agent (the card follows the episode, which can
   end and start again as a rule changes or one form of a subcommand flips). Review 3: the day is kept in a small file
   under the data root as well as in memory, so a board restart does not re-arm it; and it is recorded only for a push
   that went (pushTold before the send, pushUntold when the send did not go), so a failed send does not silence the
   phone for a day. A file that cannot be read, or an entry from the future, reads as not told. Never throws. */
const PUSH_FILE = 'kosrefused-pushes.json';
function readPushes(file) {
  const out = Object.create(null);
  try {
    const b = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    if (b && typeof b === 'object' && !Array.isArray(b)) for (const [k, t] of Object.entries(b)) if (Number.isFinite(t)) out[k] = t;
  } catch { /* not told */ }
  return out;
}
function writePushes(file, b) {
  try { require('./store').saveFlushed(file, JSON.stringify(b) + '\n'); } catch { /* the in-memory copy still holds it while the board runs */ }
}
function pushDue(key, now, file, book = BOOK) {
  try {
    if (typeof key !== 'string' || !key) return false;
    const fresh = (t) => Number.isFinite(t) && t <= now && now - t < PUSH_EVERY_MS;
    if (book.pushed && fresh(book.pushed.get(key))) return false;
    return !(typeof file === 'string' && file && fresh(readPushes(file)[key]));
  } catch { return false; }
}
function pushTold(key, now, file, book = BOOK) {
  try {
    if (typeof key !== 'string' || !key) return;
    if (!book.pushed) book.pushed = new Map();
    book.pushed.set(key, now);
    for (const [k, v] of book.pushed) if (now - v >= PUSH_EVERY_MS) book.pushed.delete(k);
    if (typeof file !== 'string' || !file) return;
    const b = readPushes(file);
    b[key] = now;
    for (const k of Object.keys(b)) if (now - b[k] >= PUSH_EVERY_MS) delete b[k];   // an entry from the future is kept (another writer's clock); reads ignore it
    writePushes(file, b);
  } catch { /* never throws */ }
}
function pushUntold(key, at, file, book = BOOK) {
  try {
    if (book.pushed && book.pushed.get(key) === at) book.pushed.delete(key);
    if (typeof file !== 'string' || !file) return;
    const b = readPushes(file);
    if (b[key] === at) { delete b[key]; writePushes(file, b); }
  } catch { /* never throws */ }
}   // a transcript no longer listed keeps its place this long (review 1)
const EVIDENCE = 'a permission rule refused its kosmos command';

/* In memory. Per transcript: where the next read starts, its open calls, when it was last listed and when it may next
   be looked at if cold. Every transcript is first read from at most LATE_TAIL before its end. On the board's FIRST sweep
   a refusal up to FORGET_MS old is raised again (a restart cleared every record, review 7; the push file holds the
   phone); on later sweeps only a fresh one is. Per agent: which kosmos subcommands were refused, and when last. */
const BOOK = { swept: false, files: new Map(), agents: new Map() };

/* One sweep over the roster's own Claude Code agents. Writes only through `deps.note` / `deps.recovered` (ownbounds);
   returns { refused: <agents noted>, cleared: <agents recovered> } for the log. Never throws.
   An episode is a set of refused SUBCOMMANDS (review 1: a rule that refuses only `kosmos post` lets `kosmos task list`
   through, and ending the episode on that would push again on the next post). A subcommand leaves the set only when a
   call to the SAME subcommand went through AFTER its last refusal (review 1: an older success read late cannot clear a
   newer refusal), or when it has not been refused for FORGET_MS. The episode ends when the set is empty. */
/* The roster's own named agents as the sweep needs them: { key, name, runner } (the board's glue, kept apart so the
   sweep's tests do not hand-build roster rows, which fixture-discipline.test.js forbids; same choice as ownbounds). */
function agentsOf(roster) {
  if (!Array.isArray(roster)) return null;
  return roster.filter((a) => a && a.isNamedOurs === true && a.sessionName).map((a) => ({ key: a.sessionName, name: a.name || a.sessionName, runner: a.runner || null }));   // review 6: the same name fallback as ownbounds.sweepRoster
}
async function sweep({ agents, now, deps = {} }) {
  const out = { refused: [], cleared: [] };
  if (!Array.isArray(agents) || (deps.platform || process.platform) === 'win32') return out;
  const at = Number.isFinite(now) ? now : Date.now();
  const stat = deps.stat || ((f) => require('node:fs').promises.stat(f));
  const dirsOf = deps.transcriptDirsOf || ((name) => require('./receipt').transcriptDirs(require('./create').workerDir(name)));
  const filesIn = deps.transcriptsIn || ((d) => require('./receipt').transcriptsIn(d));
  const book = deps.book || BOOK;
  if (!book.agents) book.agents = new Map();
  const first = !book.swept;
  let budget = READ_BUDGET;
  for (const a of agents) {
    if (!a || !a.key || !a.name || (a.runner && a.runner !== 'claude')) continue;
    /* The transcript list is cached per agent for LIST_EVERY_MS (review 2: a readdir of every session's subagents folder
       each minute grows with the agent's age). A session that starts meanwhile is found within that time, which is
       inside FRESH_MS, so its refusal is still raised. */
    if (!book.lists) book.lists = new Map();
    /* Review 5: the worker folder is found by the SESSION name, as everywhere else in server.js (a.name is the shown
       name, "Ice Cream Kitty", whose folder does not exist). */
    let listed = book.lists.get(a.key);
    if (!listed || at - listed.at >= LIST_EVERY_MS) {
      const files = [];
      try { for (const d of dirsOf(a.key)) files.push(...await filesIn(d)); } catch { continue; }
      listed = { at, files: [...new Set(files)] };
      book.lists.set(a.key, listed);
    }
    const files = listed.files;
    const refused = [];
    const through = [];
    for (const f of [...new Set(files)]) {
      let e = book.files.get(f);
      if (e) e.listed = at;
      if (e && e.coldUntil > at) continue;   // looked at recently and cold: no stat this sweep
      let st;
      try { st = await stat(f); } catch { continue; }
      /* First seen: from at most LATE_TAIL before its end (review 2: a long resumed session is never read whole in one
         tick), so a cut first line is skipped as unparseable and its call, if any, is simply not seen. */
      if (!e) { e = { offset: Math.max(0, st.size - LATE_TAIL), calls: new Map(), listed: at, coldUntil: 0 }; book.files.set(f, e); }
      if (at - st.mtimeMs > (first ? FORGET_MS : RECENT_MS)) { e.coldUntil = at + COLD_RECHECK_MS; continue; }   // review 8: the first sweep looks back as far as it raises
      if (st.size === e.offset || budget <= 0) continue;
      const r = readFrom(f, e.offset, budget);
      if (!r) continue;
      budget -= r.read;
      e.offset = r.next;
      const sc = scanText(r.text, e.calls);
      /* Review 7: a board restart clears every own-bounds record (ownbounds.clearAll), and an agent that was refused
         usually stops trying, so the first sweep raises a refusal up to FORGET_MS old again from the transcript's tail
         (its push is held by the push file, so the phone is not told twice). Later sweeps raise only fresh ones. */
      for (const h of sc.refused) if (h.at !== null && at - h.at < (first ? FORGET_MS : FRESH_MS)) refused.push(h);
      through.push(...sc.through);
    }
    let rec = book.agents.get(a.key);
    const had = !!(rec && rec.size);
    if (!rec) { rec = new Map(); book.agents.set(a.key, rec); }
    for (const h of refused) rec.set(h.sub, Math.max(rec.get(h.sub) || 0, h.at));
    for (const t of through) if (rec.has(t.sub) && t.at > rec.get(t.sub)) rec.delete(t.sub);
    for (const [sub, last] of [...rec]) if (at - last >= FORGET_MS) rec.delete(sub);
    try {
      if (refused.some((h) => rec.has(h.sub))) { deps.note(a.key, 'kosrefused', EVIDENCE); out.refused.push(a.name); }
      else if (had && rec.size === 0) { deps.recovered(a.key, 'kosrefused'); out.cleared.push(a.name); }
    } catch { /* best-effort */ }
    if (rec.size === 0) book.agents.delete(a.key);
  }
  for (const [f, e] of [...book.files]) if (at - e.listed > KEEP_FILE_MS) book.files.delete(f);
  if (agents.length) book.swept = true;   // review 8: an empty first roster is not the first sweep
  /* Review 5: an agent no longer on the roster leaves both maps (its record, if any, is ownbounds' to drop). */
  const here = new Set(agents.filter((a) => a && a.key).map((a) => a.key));
  for (const k of [...book.agents.keys()]) if (!here.has(k)) book.agents.delete(k);
  if (book.lists) for (const k of [...book.lists.keys()]) if (!here.has(k)) book.lists.delete(k);
  return out;
}

module.exports = { kosmosCallOf, kosmosSubsAnywhere, agentsOf, pushDue, pushTold, pushUntold, PUSH_FILE, PUSH_EVERY_MS, LIST_EVERY_MS, scanText, deniedBash, commandPart, sweep, EVIDENCE, FRESH_MS, RECENT_MS, FORGET_MS, COLD_RECHECK_MS, _book: BOOK };
