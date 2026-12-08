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
function commandPart(cmd) {
  const nl = cmd.indexOf('\n');
  if (nl < 0) return cmd;
  const first = cmd.slice(0, nl);
  const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1\s*$/.exec(first);
  if (!m) return cmd;
  const lines = cmd.slice(nl + 1).replace(/\n+$/, '').split('\n');
  const last = lines[lines.length - 1].replace(/^\t+/, '');
  return last === m[2] ? first : cmd;
}

/* Whether a Bash command is one simple command whose program is kosmos. Quoting is honoured (a quoted ; or && is part
   of a word); a separator outside quotes (; | & && || a newline, a subshell's parentheses) makes it chained, and a
   command substitution or backtick makes it more than one command. Leading NAME=value assignments are skipped. */
function isKosmosCall(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim() || cmd.length > 100000) return false;
  const part = commandPart(cmd.replace(/^\s+|\s+$/g, ''));
  const words = [];
  let cur = '';
  let any = false;
  let q = null;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (q) {
      if (ch === q) q = null;
      else if (ch === '\\' && q === '"' && i + 1 < part.length) cur += part[++i];
      else if (q === '"' && (ch === '`' || (ch === '$' && part[i + 1] === '('))) return false;
      else cur += ch;
    } else if (ch === "'" || ch === '"') { q = ch; any = true; }
    else if (ch === '\\' && part[i + 1] === '\n') i++;
    else if (ch === '\\' && i + 1 < part.length) { cur += part[++i]; any = true; }
    else if (ch === '`' || (ch === '$' && part[i + 1] === '(')) return false;
    else if (/[;|&()\n]/.test(ch)) {
      /* 2>&1 and >&2 are redirections, not a separator. */
      if (ch === '&' && /[<>]$/.test(part.slice(0, i))) continue;
      return false;
    } else if (/\s/.test(ch)) { if (cur || any) words.push(cur); cur = ''; any = false; }
    else { cur += ch; any = true; }
  }
  if (q) return false;   // an unclosed quote: not a command we can read
  if (cur || any) words.push(cur);
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  const prog = words[i];
  if (typeof prog !== 'string' || !prog) return false;
  return prog === 'kosmos' || /\/kosmos$/.test(prog);
}

/* What `text` (a transcript's new complete lines) says about this agent's kosmos calls: `refused`, one { at, toolUseId }
   per refusal of a kosmos call, and `wentThrough`, the time of the last kosmos call that got a non-error result (a rule
   that refuses never produces one). Not pure: `calls` keeps each Bash call's answer to isKosmosCall until its result
   arrives (a call and its result can fall in two reads). Nothing of the command or its output is kept. */
function scanText(text, calls) {
  const refused = [];
  let wentThrough = null;
  for (const line of String(text || '').split('\n')) {
    if (!line || (!line.includes('"tool_use"') && !line.includes('"tool_result"'))) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const blocks = row && row.message && Array.isArray(row.message.content) ? row.message.content : [];
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_use' && typeof b.id === 'string') {
        if (b.name === 'Bash') calls.set(b.id, isKosmosCall(b.input && b.input.command));
        if (calls.size > 5000) calls.delete(calls.keys().next().value);   // a call never answered is not kept forever
        continue;
      }
      if (b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      const kos = calls.get(b.tool_use_id);
      calls.delete(b.tool_use_id);
      if (kos !== true) continue;
      const t = Date.parse(row.timestamp);
      const at = Number.isFinite(t) ? t : null;
      if (b.is_error === true && deniedBash(resultText(b.content))) refused.push({ at, toolUseId: b.tool_use_id });
      else if (b.is_error !== true) wentThrough = at === null ? wentThrough : Math.max(wentThrough || 0, at);
    }
  }
  return { refused, wentThrough };
}

const READ_BUDGET = 8 * 1024 * 1024;   // bytes read across every transcript in one sweep (the read is sync)
const RECENT_MS = 60 * 60 * 1000;      // a transcript not written in the last hour is not read this sweep
const FRESH_MS = 15 * 60 * 1000;       // a refusal older than this is not raised (a backlog read late is not news)
const EVIDENCE = 'a permission rule refused its kosmos command';

/* Per transcript: where the next read starts, and its open calls. In memory: a board restart starts every transcript
   it sees on its FIRST sweep at its end (no backlog, so a restart never re-tells an old refusal), and a transcript first
   seen on a later sweep from its start (a session that began since). */
const BOOK = { swept: false, files: new Map() };

/* One sweep over the roster's own Claude Code agents. Writes only through `deps.note` / `deps.recovered` (ownbounds);
   returns { refused: <agents noted>, cleared: <agents recovered> } for the log. Never throws. */
async function sweep({ roster, now, deps = {} }) {
  const out = { refused: [], cleared: [] };
  if (!Array.isArray(roster) || (deps.platform || process.platform) === 'win32') return out;
  const at = Number.isFinite(now) ? now : Date.now();
  const fs = deps.fs || require('node:fs');
  const dirsOf = deps.transcriptDirsOf || ((name) => require('./receipt').transcriptDirs(require('./create').workerDir(name)));
  const filesIn = deps.transcriptsIn || ((d) => require('./receipt').transcriptsIn(d));
  const book = deps.book || BOOK;
  const first = !book.swept;
  let budget = READ_BUDGET;
  const seen = new Set();
  for (const a of roster) {
    if (!a || !a.isNamedOurs || !a.sessionName || !a.name || (a.runner && a.runner !== 'claude')) continue;
    let files = [];
    try { for (const d of dirsOf(a.name)) files.push(...await filesIn(d)); } catch { continue; }
    let lastRefused = null;
    let lastThrough = null;
    for (const f of [...new Set(files)]) {
      seen.add(f);
      let st;
      try { st = fs.statSync(f); } catch { continue; }
      let e = book.files.get(f);
      if (!e) { e = { offset: first ? st.size : 0, calls: new Map() }; book.files.set(f, e); }
      if (at - st.mtimeMs > RECENT_MS || st.size === e.offset || budget <= 0) continue;
      const r = readFrom(f, e.offset, budget);
      if (!r) continue;
      budget -= r.read;
      e.offset = r.next;
      const s = scanText(r.text, e.calls);
      for (const h of s.refused) if (h.at !== null && at - h.at < FRESH_MS) lastRefused = Math.max(lastRefused || 0, h.at);
      if (s.wentThrough !== null) lastThrough = Math.max(lastThrough || 0, s.wentThrough);
    }
    /* The later of the two decides: a refusal after the last call that went through is standing; a call that went
       through after the last refusal means the rule was changed (or the call reached Kosmos another way). */
    try {
      if (lastRefused !== null && (lastThrough === null || lastRefused > lastThrough)) { deps.note(a.sessionName, 'kosrefused', EVIDENCE); out.refused.push(a.name); }
      else if (lastThrough !== null) { deps.recovered(a.sessionName, 'kosrefused'); out.cleared.push(a.name); }
    } catch { /* best-effort */ }
  }
  for (const f of [...book.files.keys()]) if (!seen.has(f)) book.files.delete(f);
  book.swept = true;
  return out;
}

module.exports = { isKosmosCall, scanText, deniedBash, commandPart, sweep, EVIDENCE, FRESH_MS, RECENT_MS, _book: BOOK };
