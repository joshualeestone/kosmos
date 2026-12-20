'use strict';

/**
 * The daily product-feedback report, stored locally (kosmos#2037).
 *
 * Josh, 2026-09-03: "allow people to have one of their agents, probably a
 * project manager, write and assemble a daily report of product feedback ...
 * things that didn't work and suggestions about how to make it better." The
 * frame is deliberate: the user's agent AUTHORS and SENDS a report; we do not
 * COLLECT telemetry. This module owns the first, always-on half of that: the
 * report is written to the user's own disk whether or not it is ever sent.
 *
 * 🔑 STORE LOCALLY REGARDLESS OF THE SWITCH (Josh, explicit). The send
 * switch (default-on / opt-out, #2013) governs TRANSMISSION only, not whether
 * the work happens: a local report is useful to the user's own agent even when
 * nothing leaves the machine. So NOTHING in this file reads a send flag; writing is
 * unconditional. The send layer (scrubbing + the gated seam) is a separate
 * module built on top of these files; see kosmos#2037.
 *
 * ⚠️ NOT ANONYMISED HERE, ON PURPOSE. An agent's findings name home-dir
 * paths, project/repo names and agent names (every real hand-written instance
 * so far carried a home path). That is fine on the user's OWN disk; it is the
 * SEND path that must scrub or state plainly what leaves. Do not add the word
 * "anonymous" to anything this module writes.
 *
 * One markdown file per day under <dataRoot>/feedback/YYYY-MM-DD.md, so the
 * user (and their agent) can read the history the same way they read any note.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { mkdirPastPendingDelete } = require('./lockmkdir');

/** The report directory, under the same data root everything else uses.
 *  store exposes the root as the getter `store.ROOT` (= dataRootFor for the
 *  current env, #1443/#1856), never a `root()` function. */
function dir() { return path.join(store.ROOT, 'feedback'); }

/**
 * YYYY-MM-DD in LOCAL time. The report boundary is the user's day, not UTC:
 * a "daily" report split at midnight UTC would cut a US evening's work in two.
 */
function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** True iff x is a bare YYYY-MM-DD STRING naming a real calendar day. The one date gate, shared by the engine, both
 *  CLIs and the /api/feedback route so this path-safety check has a single source of truth and cannot drift across
 *  sites. Requires a string, so a non-string date (a JSON number/array/object) is rejected rather than ToString-coerced
 *  into a value that echoes back oddly. kosmos#8353: the shape alone let 2026-13-45 or 2026-02-30 read as a day with "no
 *  report yet"; it is now a bad date. The shape is checked first, which is what keeps a date out of the path. Years 0000
 *  to 0099 are refused (Date.UTC maps them to 19xx); nothing writes them. */
function isDateKey(x) {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const [y, m, d] = x.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Reject anything that is not a bare YYYY-MM-DD naming a real day, so a caller cannot walk out
 *  of the feedback dir via the date (the same untrusted-path care store.js
 *  takes with agent names). */
function assertDate(date) {
  if (!isDateKey(date)) {
    throw new Error('feedback: date must be YYYY-MM-DD, got ' + JSON.stringify(date));
  }
  return date;
}

function pathFor(date) { assertDate(date); return path.join(dir(), date + '.md'); }

/** today's date key, exported so a caller need not reach for `new Date()`. */
function today() { return dateKey(); }

/* kosmos#5317: one file per day, one SECTION per writer. Two agents on one install used to replace each other's
   report (only the last writer's reached the team). A section starts with this marker line, then a heading. */
const SECTION_RE = /^<!-- kosmos-feedback-from: ([^\n]*?) -->$/;
function sectionMarker(key) { return '<!-- kosmos-feedback-from: ' + key + ' -->'; }
function sectionHeading(key) { return key === '' ? '## From this computer' : '## From ' + key; }
/** The sections of a stored body, in order: [{ key, text }], `text` without its marker and heading. Text before any
 *  marker (a report from before #5317, or one written with no known writer) is the '' section: this computer. */
function sections(body) {
  const lines = String(body == null ? '' : body).split('\n');
  const pre = [];
  const out = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(SECTION_RE);
    if (m) { cur = { key: m[1], lines: [] }; out.push(cur); continue; }
    (cur ? cur.lines : pre).push(line);
  }
  // Exact, never trimmed at the front: write() stores `marker \n heading \n\n text \n` and text has no trailing space.
  const result = [];
  const preText = pre.join('\n').replace(/\s*$/, '');
  if (preText) result.push({ key: '', text: preText });
  for (const sct of out) {
    const raw = sct.lines.join('\n');
    const head = sectionHeading(sct.key) + '\n\n';
    result.push({ key: sct.key, text: (raw.startsWith(head) ? raw.slice(head.length) : raw).replace(/\s*$/, '') });
  }
  return result;
}
/* A body line that looks like a section marker would split the report on the next read: indent it by one space so it
   reads the same and is never taken for a marker. */
function neutral(text) {
  return String(text).split('\n').map((l) => (SECTION_RE.test(l) ? ' ' + l : l)).join('\n');
}
/* kosmos#9495: the line `show` prints above a report (showText). It is not part of the report, so write() drops it, with
   this writer's own heading under it, from a body made by editing what `show` printed. */
const MINE_LINE = (date) => 'Your product-feedback report for ' + date + ':';
const ALL_LINE = (date) => 'Every product-feedback report on this computer for ' + date + ':';
const SHOW_LINE_RE = new RegExp('^\\s*(?:' + MINE_LINE('\\d{4}-\\d{2}-\\d{2}') + '|' + ALL_LINE('\\d{4}-\\d{2}-\\d{2}') + ')\\r?\\n(?:[ \\t]*\\r?\\n)*');
function withoutShowLine(body, key) {
  if (!SHOW_LINE_RE.test(body)) return body;
  const rest = body.replace(SHOW_LINE_RE, '');
  const head = sectionHeading(key);
  return rest.startsWith(head + '\n') || rest.startsWith(head + '\r\n') ? rest.slice(head.length).replace(/^(?:[ \t]*\r?\n)+/, '') : rest;
}
function writerKey(from) {
  if (from == null) return '';
  return String(from).replace(/[\r\n]/g, ' ').replace(/-->/g, '').trim().slice(0, 64);
}
/** Who is writing, for the CLIs: the agent its launch token names, else (with NO token) the agent whose tmux window
 *  this is (the resolver a kept message uses, engine/outbox.js resolveKeepSender), else null. A token that is present
 *  and names nobody is null too, never the pane: the no-downgrade rule. null writes the unnamed section. */
function writer(env) {
  try {
    const r = require('./outbox').resolveKeepSender(env || process.env);
    return r && r.ok ? r.name : null;
  } catch { return null; }
}
/** kosmos#5317: the body as it leaves this computer. Each writer's section is headed "Report 1", "Report 2", ... and
 *  never by an agent's name: the send scrub removes the names it can find (profiles, worker folders), and a legacy
 *  agent with neither is still a name, so the headings carry none at all. The local file keeps the names. */
function forSend(body) {
  const secs = sections(body);
  if (secs.length === 0) return body;
  if (secs.length === 1) return secs[0].text + '\n';   // exactly what readBody gives a one-writer day
  return secs.map((x, i) => '## Report ' + (i + 1) + '\n\n' + x.text + '\n').join('\n');
}
/* Two writers at once must not lose each other's section: the read-modify-write runs under a lock directory. */
function withLock(dest, fn) {
  const lock = dest + '.lock';
  const until = Date.now() + 5000;
  for (;;) {
    try { mkdirPastPendingDelete(lock); break; } catch (err) {   // kosmos#9464: a release still pending on Windows is waited out
      if (!err || err.code !== 'EEXIST') throw err;
      if (Date.now() > until) throw new Error('feedback: another write of this report is still running');
      /* review 1: a stale lock (a writer that crashed) is taken over by renaming it first, so two waiters cannot both
         remove the SAME stale lock. Review 2: not fully exclusive: a slow waiter can rename the fresh lock the first
         one just made, and then both write (last writer wins, one section lost). It needs a crashed writer AND two
         writes in the same 50 ms, so it is accepted rather than built out. */
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 30000) {
          const gone = lock + '.stale-' + process.pid + '-' + Date.now();
          fs.renameSync(lock, gone); fs.rmdirSync(gone); continue;
        }
      } catch { /* another waiter took it, or it was just released: try again */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(lock); } catch { /* gone */ } }
}

/** kosmos#9924: this install's Kosmos version, as package.json says; 'unknown' if unreadable (createdbeacon's rule). */
function appVersion() {
  try { return String(require('../package.json').version || 'unknown'); } catch { return 'unknown'; }
}

/** kosmos#9924: one word for where this install runs. A Kosmos Cloud machine says cloud (it is Linux underneath). */
function platformWord(platform = process.platform, cloud) {
  let isCloud = cloud;
  if (isCloud === undefined) { try { isCloud = require('./cloudmachine').isCloudMachine({ platform }); } catch { isCloud = false; } }
  if (isCloud) return 'cloud';
  return platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : platform === 'linux' ? 'linux' : 'unknown';
}

/** kosmos#9924: the header's version and platform lines, stamped when the report is WRITTEN (and on every later
 *  write), so a report written on 0.8.46 and sent after an overnight update still says 0.8.46. */
function versionLines() { return ['version: ' + appVersion(), 'platform: ' + platformWord(), ...heldLines()]; }
/** kosmos#10781: how many agents started on Kosmos's held Claude Code and how many on the person's own, and why (Splinter
 *  12-11: falling back must not be silent). No line at all on a board that never held. Counts only, never a name. */
function heldLines() {
  let line = null;
  try { line = require('./heldclaude').summaryLine(); } catch { line = null; }
  return line ? [line] : [];
}
/** kosmos#9924: a kept header (`---\n...\n---\n`) with its version and platform lines replaced by this install's,
 *  in one step: before generated_at, which stays last, or before the closing `---` when a header has none. A header
 *  written before #9924 gains the lines; one that had them keeps exactly one of each. */
function restampVersion(head) {
  const lines = head.replace(/\n$/, '').split('\n').filter((l) => !/^(?:version|platform|claude_copies): /.test(l));
  const gen = lines.findIndex((l) => /^generated_at: /.test(l));
  const at = gen > 0 ? gen : lines.length - 1;   // the closing '---' is the last line
  lines.splice(at, 0, ...versionLines());
  return lines.join('\n') + '\n';
}

/**
 * Write a day's report for ONE writer. `body` is the agent-authored markdown; this wraps the day's file in a small
 * frontmatter header so the send layer and the reader can find the date and the install without parsing prose.
 * kosmos#5317: the day's file holds one section per writer (`opts.from`: an agent's name, or null for this computer).
 * Writing again REPLACES ONLY THAT WRITER'S SECTION, so a re-run regenerates rather than appending duplicates, and
 * another agent's report the same day is kept. A day with only an unknown writer is stored bare, exactly as before
 * #5317, and a report from before #5317 reads as that writer's section.
 *
 * Write-then-rename (the store.js pattern): an interrupted write cannot leave
 * a half-file that a later read treats as a real, truncated report.
 */
function write(body, opts) {
  const o = opts || {};
  const date = o.date ? assertDate(o.date) : today();
  const key = writerKey(o.from);
  // installId is this install's own random id (engine/ping.js). It lets a later
  // send de-duplicate one install's reports.
  let install = null;
  try { install = require('./ping').installId(); } catch { install = null; }
  const header = [
    '---',
    'date: ' + date,
    'install: ' + (install || 'unknown'),
    ...versionLines(),   // kosmos#9924
    'generated_at: ' + new Date().toISOString(),
    '---',
    '',
  ].join('\n');
  fs.mkdirSync(dir(), { recursive: true });
  const dest = pathFor(date);
  return withLock(dest, () => {
    let prior = [];
    try { prior = sections(stripFrontmatter(fs.readFileSync(dest, 'utf8'))); } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    const mine = { key, text: neutral(withoutShowLine(String(body == null ? '' : body), key).replace(/\s*$/, '')) };
    const at = prior.findIndex((x) => x.key.toLowerCase() === key.toLowerCase());   // review 1: Mara and mara are one agent
    // kosmos#8919: the notes the replaced section carried (kosmos feedback note) that the new text does not carry, so
    // the CLIs can say they went with it. Review 1: a rewrite made by editing what `show` printed keeps them.
    const notesReplaced = at >= 0 ? notesLost(prior[at].text, mine.text) : 0;
    if (at >= 0) prior[at] = mine; else prior.push(mine);
    const content = header + render(prior);
    require('./store').saveFlushed(dest, content);   // #5434 slice 21: flushed before the rename (a unique temp, removed on failure; the folder after on POSIX)
    return { ok: true, path: dest, date, from: key || null, writers: prior.length, notesReplaced };
  });
}
/* kosmos#8919: each note (kosmos feedback note, #8896) starts with its own "Added later (YYYY-MM-DD HH:MM UTC):" line,
   which note() writes and neutral() leaves as it is. */
const NOTE_LINE = /^Added later \(\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\):$/gm;
/* kosmos#8919 review 1: the notes in `was` whose whole block (its heading line and the text up to the next heading or
   the end) is not in `now`. A heading carries its minute, so a note kept in a rewrite is found, and one edited or
   dropped is counted as gone. */
function notesLost(was, now) {
  // Round 3: compared with CRLF as LF on both sides, so a report saved with Windows line endings is read the same.
  const w = String(was == null ? '' : was).replace(/\r\n/g, '\n');
  const n = String(now == null ? '' : now).replace(/\r\n/g, '\n');
  const starts = [];
  NOTE_LINE.lastIndex = 0;
  for (let m = NOTE_LINE.exec(w); m; m = NOTE_LINE.exec(w)) starts.push(m.index);
  let lost = 0;
  for (let k = 0; k < starts.length; k += 1) {
    const block = w.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : w.length).trim();
    if (!n.includes(block)) lost += 1;
  }
  return lost;
}
/* kosmos#8919: the sentence both CLIs add after `kosmos feedback write` saves, when the report it replaced carried notes
   and the new text dropped (the write replaces the whole section by design since #5317), or '' when none went. */
function replacedNotesLine(n) {
  if (!Number.isSafeInteger(n) || n < 1) return '';
  return 'This replaced your earlier report for that day, and with it ' + (n === 1 ? 'the note' : 'the ' + n + ' notes')
    + ' added to it later. If ' + (n === 1 ? 'it' : 'one') + ' still applies, add it again with kosmos feedback note.';
}
/* The stored body for a day's sections: a day with only the unnamed section is stored bare, as before #5317; otherwise
   each section is its marker, heading and text. write() and note() both store through this, so they cannot drift. */
function render(secs) {
  return secs.length === 1 && secs[0].key === ''
    ? secs[0].text + '\n'
    : secs.map((x) => sectionMarker(x.key) + '\n' + sectionHeading(x.key) + '\n\n' + x.text + '\n').join('\n');
}

/**
 * kosmos#8896: add a short note to a report already written, without rewriting it. The note goes at the end of THIS
 * writer's section of that day (the same key match write() uses), after a line saying it was added later and when, in
 * UTC so it reads the same on every install. The day's frontmatter is kept as it was (but generated_at, and since
 * kosmos#9924 the version and platform, which are restamped); another writer's section is
 * untouched. A later whole `write` still replaces the section, notes included, and since kosmos#8919 says so.
 * Returns { ok: true, path, date } or { ok: false, why }: 'none' (no report of this writer's that day), 'empty' (no
 * text), 'date' (not a real day, or after today). Nothing is saved on a refusal.
 */
function note(from, text, date, now) {
  const t = Number.isFinite(now) ? now : Date.now();
  const day = date == null ? dateKey(new Date(t)) : date;
  if (!isDateKey(day) || day > dateKey(new Date(t))) return { ok: false, why: 'date' };
  const words = String(text == null ? '' : text).replace(/\s*$/, '').replace(/^\s*\n/, '');
  if (!words.trim()) return { ok: false, why: 'empty' };
  const key = writerKey(from).toLowerCase();
  const dest = pathFor(day);
  let exists = true;
  try { fs.statSync(dest); } catch (err) { if (err && err.code === 'ENOENT') exists = false; else throw err; }
  if (!exists) return { ok: false, why: 'none' };
  return withLock(dest, () => {
    let raw;
    try { raw = fs.readFileSync(dest, 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return { ok: false, why: 'none' }; throw err; }
    const fm = raw.match(/^---\n[\s\S]*?\n---\n?/);
    const secs = sections(fm ? raw.slice(fm[0].length) : raw);
    const at = secs.findIndex((x) => x.key.toLowerCase() === key && x.text.trim());
    if (at < 0) return { ok: false, why: 'none' };
    const stamp = new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    secs[at] = { key: secs[at].key, text: secs[at].text + '\n\nAdded later (' + stamp + '):\n' + neutral(words) };
    /* Review 3: generated_at is refreshed (date and install kept). The send carries it, and the daily digest picks
       reports by it (feedback-triage freshSince), so a stale stamp would hide the corrected report from the digest. */
    let head = fm ? (fm[0].endsWith('\n') ? fm[0] : fm[0] + '\n') : '';
    if (head) head = head.replace(/^generated_at: .*$/m, 'generated_at: ' + new Date(t).toISOString());
    /* kosmos#9924: this write is the version that last touched the report, as write() stamps it; generated_at stays last. */
    if (head) head = restampVersion(head);
    const content = head + render(secs);
    require('./store').saveFlushed(dest, content);   // flushed before the rename, as write()
    return { ok: true, path: dest, date: day };
  });
}
/* kosmos#11560: the line that takes a withdrawn line's place, so a reader of either copy can see one was taken out. */
function withdrawnLine(stamp) { return '(a line was withdrawn by the agent, ' + stamp + ')'; }
const WITHDRAWN_RE = /^\(a line was withdrawn by the agent, [^)]*\)$/;
/* A line's words for matching: without its indent and a leading list mark ("- ", "* ", "1. "). */
function lineWords(l) { return String(l).replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?/, ''); }

/**
 * kosmos#11560: take one line out of a report already written, so its words are no longer in the copy on this computer
 * or in what is sent next. The line is named by the words it starts with (after its indent and any list mark), within
 * THIS writer's section of that day only; it must match exactly one line, or one line that is exactly those words, or
 * several copies of the same line (each is withdrawn; `count` says how many; `kept` counts longer lines that also
 * started with the words and were left as they are). The line is replaced by withdrawnLine (its
 * indent and list mark kept), and the day's frontmatter is restamped as note() does, so the changed report is sent
 * again and replaces the one the Kosmos team already has for that day.
 * Returns { ok: true, path, date } or { ok: false, why, lines? }: 'none' (no report of this writer's that day), 'empty'
 * (no words given), 'date' (not a real day, or after today), 'nomatch' (no line starts so), 'many' (several do; `lines`
 * lists them). Nothing is saved on a refusal.
 */
function withdraw(from, start, date, now) {
  const t = Number.isFinite(now) ? now : Date.now();
  const day = date == null ? dateKey(new Date(t)) : date;
  if (!isDateKey(day) || day > dateKey(new Date(t))) return { ok: false, why: 'date' };
  const want = lineWords(String(start == null ? '' : start).split('\n')[0]).trim();
  if (!want) return { ok: false, why: 'empty' };
  const key = writerKey(from).toLowerCase();
  const dest = pathFor(day);
  let exists = true;
  try { fs.statSync(dest); } catch (err) { if (err && err.code === 'ENOENT') exists = false; else throw err; }
  if (!exists) return { ok: false, why: 'none' };
  return withLock(dest, () => {
    let raw;
    try { raw = fs.readFileSync(dest, 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return { ok: false, why: 'none' }; throw err; }
    const fm = raw.match(/^---\n[\s\S]*?\n---\n?/);
    const secs = sections(fm ? raw.slice(fm[0].length) : raw);
    const at = secs.findIndex((x) => x.key.toLowerCase() === key && x.text.trim());
    if (at < 0) return { ok: false, why: 'none' };
    const lines = secs[at].text.split('\n');
    const hits = [];
    lines.forEach((l, i) => { const w = lineWords(l).trim(); if (w.startsWith(want) && !WITHDRAWN_RE.test(w)) hits.push(i); });
    if (!hits.length) return { ok: false, why: 'nomatch' };
    // Several: a line that is exactly the words given wins (so "foo" can be singled out beside "foo bar"), and when every
    // match is the same line, each copy goes (a detail pasted twice could otherwise never be withdrawn).
    let take = hits;
    if (hits.length > 1) {
      const exact = hits.filter((i) => lineWords(lines[i]).trim() === want);
      const same = new Set(hits.map((i) => lineWords(lines[i]).trim())).size === 1;
      if (exact.length) take = exact;   // copies of the exact line, all of them
      else if (!same) return { ok: false, why: 'many', lines: hits.map((i) => lineWords(lines[i]).trim().slice(0, 100)) };
    }
    const stamp = new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    for (const i of take) lines[i] = lines[i].slice(0, lines[i].length - lineWords(lines[i]).length) + withdrawnLine(stamp);
    secs[at] = { key: secs[at].key, text: lines.join('\n') };
    let head = fm ? (fm[0].endsWith('\n') ? fm[0] : fm[0] + '\n') : '';
    if (head) head = head.replace(/^generated_at: .*$/m, 'generated_at: ' + new Date(t).toISOString());   // as note(): the digest picks reports by it
    if (head) head = restampVersion(head);
    require('./store').saveFlushed(dest, head + render(secs));
    return { ok: true, path: dest, date: day, count: take.length, kept: hits.length - take.length };
  });
}
/** The raw file contents for a day, or null when there is no report. */
function read(date) {
  try { return fs.readFileSync(pathFor(date), 'utf8'); }
  catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Strip a leading `---\n...\n---\n` frontmatter header if present; otherwise
 *  return the input unchanged. The header regex consumes the header's own
 *  trailing newline, so the remainder is returned faithfully (no leading-blank-
 *  line stripping, which would silently drop a body the author meant to begin
 *  with blank lines). Exported so a second reader of these files (the #2246
 *  triage `--dir` path) strips the SAME way rather than re-implementing the
 *  regex and drifting from this one if the header format ever changes.
 *
 *  KNOWN EDGE: a body that OPENS with a `---` thematic break plus another `---`
 *  further down (e.g. `---\nHeading\n---\nbody`) is indistinguishable from
 *  frontmatter by this regex, so that opening block is stripped. Harmless for the
 *  store path (feedback.js always writes generated frontmatter first). For the
 *  triage `--dir` path over arbitrary tester notes it could clip a leading rule;
 *  low-risk and accepted rather than heuristically guessing YAML-vs-Markdown. */
function stripFrontmatter(raw) {
  const s = String(raw == null ? '' : raw);
  const m = s.match(/^---\n[\s\S]*?\n---\n?/);
  return m ? s.slice(m[0].length) : s;
}

/** The `date:` (YYYY-MM-DD) from a report's `---`...`---` frontmatter header, or
 *  null. #2296: a pulled report (engine/feedbackpull.js) has a `<date>__<install>.md`
 *  name, not a bare `YYYY-MM-DD.md`, so triage's --dir reads the day from HERE
 *  instead of the filename, keeping --since working on the collected corpus.
 *  Read only within the header block, and only a well-formed date, so a `date:`
 *  in the prose body cannot be mistaken for the report's day. */
function frontmatterDate(raw) {
  const s = String(raw == null ? '' : raw);
  const fm = s.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!fm) return null;
  const m = fm[1].match(/(?:^|\n)date:\s*(\d{4}-\d{2}-\d{2})\s*(?:\n|$)/);
  return m ? m[1] : null;
}

/** kosmos#9924: the app version and platform a pulled report's header carries (feedbackpull writes them from the
 *  send), or null each. Read only within the header, and only a well-formed value, so a body line cannot pass for
 *  one. A report from before #9924 has neither: triage says "version not recorded", never a guess. */
const PLATFORMS = ['mac', 'windows', 'linux', 'cloud'];   // the same list as chaoskosmos-site api/_feedbackcore.js; a new word needs both
function frontmatterVersion(raw) {
  const fm = String(raw == null ? '' : raw).match(/^---\n([\s\S]*?)\n---\n?/);
  if (!fm) return { version: null, platform: null };
  const v = fm[1].match(/(?:^|\n)version:[ \t]*([0-9][\w.+-]{0,39})[ \t]*(?:\n|$)/);
  const p = fm[1].match(/(?:^|\n)platform:[ \t]*([a-z]+)[ \t]*(?:\n|$)/);
  return { version: v ? v[1] : null, platform: p && PLATFORMS.includes(p[1]) ? p[1] : null };
}

/** kosmos#8260: what both CLIs say for a day with no report. */
function noReportWords(date) { return 'No product-feedback report for ' + date + ' yet.'; }
/* kosmos#8462: kosmos feedback list's answer when no day has a report (both CLIs, on stdout). */
function noReportsWords() { return 'No product-feedback reports on this computer yet.'; }

/** Just the body (frontmatter stripped), or null when there is no report. */
function readBody(date) {
  const raw = read(date);
  if (raw == null) return null;
  const body = stripFrontmatter(raw);
  // kosmos#5317: a day ONE writer wrote reads as exactly what it wrote (no heading, no name), as before sections; the
  // headings appear only once two writers share the day.
  const secs = sections(body);
  if (secs.length === 1) return secs[0].text + '\n';
  // review 1: the marker lines are storage, never shown: two writers read as their headings and text.
  return secs.map((x) => sectionHeading(x.key) + '\n\n' + x.text + '\n').join('\n');
}
/** kosmos#9495: what `feedback show` prints (both CLIs, on stdout). One agent's report must never read as another's, so
 *  the first line always says whose it is. With a known writer it is that writer's own report, or a sentence saying there
 *  is none of theirs, even when other agents wrote that day. `all`, or a caller nobody can name (a person in Terminal),
 *  gets every report of the day, each under its writer's heading. */
function showText(date, from, all) {
  const raw = read(date);
  const secs = raw == null ? [] : sections(stripFrontmatter(raw)).filter((x) => x.text.trim());
  const key = writerKey(from).toLowerCase();
  if (all || key === '') {
    if (!secs.length) return noReportWords(date) + '\n';
    return ALL_LINE(date) + '\n\n'
      + secs.map((x) => sectionHeading(x.key) + '\n\n' + x.text + '\n').join('\n');
  }
  const mine = secs.find((x) => x.key.toLowerCase() === key);
  if (mine) return MINE_LINE(date) + '\n\n' + mine.text + '\n';
  if (!secs.length) return noReportWords(date) + '\n';
  return 'No product-feedback report of yours for ' + date + ' yet. What was saved on this computer for that day does not count as yours. To read it: kosmos feedback show ' + date + ' --all\n';
}
/** kosmos#9495: `feedback show`'s arguments: [YYYY-MM-DD] and --all, in either order. Returns { date, all } or { error }. */
const SHOW_USAGE = 'Usage: kosmos feedback show [YYYY-MM-DD] [--all]';
function showArgs(args) {
  let date = null;
  let all = false;
  for (const a of args) {
    if (a === '') continue;   // an empty argument was always today
    if (a === '--all') { all = true; continue; }
    if (a.startsWith('--') || date != null) return { error: SHOW_USAGE };
    date = a;
  }
  if (date != null && !isDateKey(date)) return { error: 'that date must be a real day, as YYYY-MM-DD' };
  return { date: date || today(), all };
}
/** kosmos#5317: what leaves the computer for a day, built from the STORED sections (never from a rendered body, so a
 *  heading an agent pasted back into its own report is just its text). */
function sendBody(date) {
  const raw = read(date);
  if (raw == null) return null;
  return forSend(stripFrontmatter(raw)) + heldFooter(raw);
}
/* kosmos#10781: the send drops the header, so the held Claude Code count (counts only, never a name) rides as the sent
   body's last line, and reaches the team as Splinter asked. Nothing is added to a report whose header has no count. */
function heldFooter(raw) {
  const fm = typeof raw === 'string' ? raw.match(/^---\n([\s\S]*?)\n---\n/) : null;
  const m = fm ? fm[1].match(/(?:^|\n)(claude_copies: [^\n]+)/) : null;
  return m ? '\n' + m[1] + '\n' : '';
}

/** True when a report exists for the day. */
function has(date) { return read(date) != null; }

/** Available report dates, newest first. Empty when the dir does not exist. */
function list() {
  let names;
  try { names = fs.readdirSync(dir()); }
  catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw err;
  }
  return names
    // kosmos#8353 review 1: the same gate as the readers, so a file stored under an impossible date before #8353 (the
    // POST route then took 2026-02-30) is left out here rather than listed and then refused by read().
    .filter((n) => n.endsWith('.md') && isDateKey(n.slice(0, -3)))
    .map((n) => n.slice(0, -3))
    .sort()
    .reverse();
}

/* kosmos#6265: the folder `kosmos feedback pull` writes the collected reports into. Read lazily, so this module does
   not load the pull's code until a triage runs. */
function pulledDir() { return require('./feedbackpull').defaultDir(); }
/* Review 1: a regular .md file, not anything named like one (a subdirectory x.md is skipped by the reader). */
function hasReports(folder) {
  let names;
  try { names = fs.readdirSync(folder); } catch { return false; }
  /* stat follows a link, as the reader's readFileSync does (review 3), so the two agree on what counts. */
  return names.some((n) => { if (!/\.md$/.test(n)) return false; try { return fs.statSync(path.join(folder, n)).isFile(); } catch { return false; } });
}
/* This computer's own reports, through the store's reader (readBody drops the per-writer section markers, #5317). */
function readOwn(since, reports) {
  for (const date of list()) {
    if (since && date < since) continue;
    reports.push({ date, ...frontmatterVersion(read(date)), body: readBody(date) });   // kosmos#9924
  }
}
/* #6265: a path as a pasteable command argument for the shell that will read it: PowerShell on Windows (an inner '
   doubled; a backslash is a plain path character), a POSIX shell elsewhere (an inner ' closed and reopened). A path
   starting with - gets ./ so it cannot read as an option. Used by both suggested commands (review 9). */
function shellArg(p, platform = process.platform) {
  let s = String(p);
  if (s.startsWith('-')) s = './' + s;
  const plain = platform === 'win32' ? /^[\w./:\\@-]+$/ : /^[\w./:@-]+$/;
  if (plain.test(s)) return s;
  return platform === 'win32' ? "'" + s.replace(/'/g, "''") + "'" : "'" + s.replace(/'/g, "'\\''") + "'";
}
/* The OS's own spelling of each path (realpathSync.native), compared without case on Windows, so a --dir that names
   the store with other capitals or slashes is still the store. Also feedbackpull.nextLine's comparison. */
function samePath(a, b) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const fold = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));
  return fold(a) === fold(b);
}
const newest = (reports) => reports.map((r) => r.date).filter(Boolean).sort().pop() || null;
/* The reports in one folder of .md files, oldest first (a pulled folder, or a --dir). */
function readFolder(folder, since, reports, notes) {
  let names;
  try { names = fs.readdirSync(folder); } catch { return false; }
  for (const name of names.filter((n) => /\.md$/.test(n)).sort()) {
    let raw;
    try { raw = fs.readFileSync(path.join(folder, name), 'utf8'); } catch { notes.push('skipping unreadable report: ' + name); continue; }
    const date = /^\d{4}-\d{2}-\d{2}\.md$/.test(name) ? name.slice(0, -3) : frontmatterDate(raw);
    if (since && (date === null || date < since)) continue;
    reports.push({ date, ...frontmatterVersion(raw), body: stripFrontmatter(raw), file: name, sum: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) });   // kosmos#9924; file, sum: kosmos#10698
  }
  return true;
}
/* kosmos#10698: `feedback triage --new`. A triage of a FOLDER (the pulled reports, or a plain --dir) records each report
   file it read, by name and a hash of its text, in TRIAGED_FILE there; --new then leaves out a file whose name and
   bytes an earlier triage of that folder recorded. A `pull --all` refetch of the same bytes stays not new; a report its
   install sent again with new text (the same file name) is new. Only a --new triage records (the CLIs say so on
   stderr), so a plain triage stays a pure read and a look at everything never uses up what the next --new shows; the
   first --new of a folder therefore shows every report once. This computer's own store is not a folder of pulled
   files, so --new refuses it.
   Known limit: the record is read, merged and replaced without a lock, so two triages of one folder at the same moment
   can lose one's additions; the next --new then shows those reports again (the safe direction). The record keeps
   the names of files since removed from the folder; it is small (a name and 16 hex characters each). */
const TRIAGED_FILE = '.triaged.json';
function triagedSeen(folder) {
  let raw;
  try { raw = fs.readFileSync(path.join(folder, TRIAGED_FILE), 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return Object.create(null); throw e; }
  const v = JSON.parse(raw);
  if (!v || typeof v.seen !== 'object' || v.seen === null || Array.isArray(v.seen)) throw new Error('not a triage record');
  const out = Object.create(null);
  for (const [k, h] of Object.entries(v.seen)) if (typeof h === 'string') out[k] = h;
  return out;
}
/**
 * The reports `kosmos feedback triage` reads (#2246), optionally only those on or
 * after `since`: a directory (`--dir`); with none, the folder `kosmos feedback pull`
 * fills when it holds a report file, else this computer's own store (#6265).
 * ONE reader for both CLIs (install/kosmos and the Windows
 * tools/windows/kosmos-cli.js), so the two cannot disagree about which reports a
 * digest covers (win32-cli-verbs).
 *
 * Returns { ok, reports: [{date, body, file?, sum?}], notes, read, folder?, because } (file, sum and folder for a
 * folder read, kosmos#10698; reportsForTriage below adds --new's filter and `all`). `read` is the folder
 * read (a --dir naming this computer's own store reads it as the store). `notes` are the per-file skips (a subdirectory named x.md, a file that cannot
 * be read) and one line naming the folder read, which the caller prints on stderr and
 * carries on past; `ok:false` is a refusal (a bad --since,
 * an unreadable --dir), whose `because` the caller prints before exiting 2.
 *
 * A --dir file named `YYYY-MM-DD.md` takes its day from the name; any other name
 * (a pulled `<date>__<install>.md`) takes it from the frontmatter, and one with
 * neither has a null date, which a --since filter skips because it cannot confirm
 * the day.
 */
function readForTriage(opts) {
  const o = opts || {};
  const since = o.since || '';
  const notes = [];
  if (since && !isDateKey(since)) return { ok: false, because: '--since must be a real day, as YYYY-MM-DD', reports: [], notes };
  const reports = [];
  if (o.dir && samePath(o.dir, dir())) {
    /* Review 3: --dir naming this computer's own store reads it as the default did, not as a plain folder (newest
       first, as the store lists it). Review 5: a missing store is still refused, as any unreadable --dir is. */
    if (!fs.existsSync(dir())) return { ok: false, because: 'cannot read --dir: ' + o.dir, reports: [], notes };
    readOwn(since, reports);
    notes.push('triage read this computer\'s own reports in ' + dir());
    return { ok: true, reports, notes, read: dir() };
  }
  if (o.dir) {
    if (!readFolder(o.dir, since, reports, notes)) return { ok: false, because: 'cannot read --dir: ' + o.dir, reports: [], notes };
    notes.push('triage read the reports in ' + o.dir);
    return { ok: true, reports, notes, read: o.dir, folder: true };
  }
  /* kosmos#6265: with no --dir, the reports `kosmos feedback pull` collected are what a triage is for, so their folder
     is read when it holds any; only when it does not are this computer's own daily reports read. Either way the run
     says which folder it read (stderr in both commands), so a triage after a pull can never silently read old data. */
  const pulled = pulledDir();
  const pulledThere = hasReports(pulled);
  if (pulledThere && readFolder(pulled, since, reports, notes)) {
    const last = newest(reports);
    /* Review 5: --since can leave nothing of the pulled folder; the note says so, so an empty digest is not a mystery. */
    /* Review 7: report files that all failed to read are not "undated". */
    const what = !reports.length && since ? 'none on or after ' + since : !reports.length ? 'none could be read' : last ? 'newest dated ' + last : 'none dated';
    notes.push('triage read the pulled reports in ' + pulled + ' (kosmos feedback pull fills it; ' + what + '); --dir ' + shellArg(dir()) + ' reads this computer\'s own');
    return { ok: true, reports, notes, read: pulled, folder: true };
  }
  readOwn(since, reports);
  /* Review 2: a pulled folder that held reports but could not be read (gone between the two looks) says so. */
  notes.push('triage read this computer\'s own reports in ' + dir() + ': ' + (pulledThere ? 'the pulled reports in ' + pulled + ' could not be read' : 'there are no pulled reports in ' + pulled + ' (kosmos feedback pull fetches them)'));
  return { ok: true, reports, notes, read: dir() };
}
function reportsForTriage(opts) {
  const o = opts || {};
  const got = readForTriage(o);
  if (!got.ok || !o.onlyNew) return got;
  if (!got.folder) {
    return { ok: false, because: '--new reads a folder of pulled reports (kosmos feedback pull fills one); this computer\'s own reports are not one. Leave out --new, or use --since YYYY-MM-DD.', reports: [], notes: got.notes };
  }
  let seen;
  try { seen = triagedSeen(got.read); } catch {
    return { ok: false, because: 'Kosmos could not read the record of earlier triages (' + path.join(got.read, TRIAGED_FILE) + '), so it cannot tell which reports are new. Leave out --new, or remove that file to start the record again.', reports: [], notes: got.notes };
  }
  const fresh = got.reports.filter((r) => seen[r.file] !== r.sum);
  got.notes.push(Object.keys(seen).length === 0
    ? 'triage --new: no earlier triage of this folder is recorded, so all ' + fresh.length + ' reports are new'
    : 'triage --new: ' + fresh.length + ' new of ' + got.reports.length + ' (the rest an earlier triage of this folder read, unchanged since)');
  return { ...got, reports: fresh, all: got.reports };
}
/* kosmos#10698: after a --new triage printed its digest, record the folder's files it read. Never fails the triage:
   an unwritable record is a line on stderr ({ ok: false, note }). A plain triage (no `all`, which only --new sets) and an
   own-store read record nothing. A record that could not be read is replaced, and the note says so. */
function markTriaged(got) {
  if (!got || !got.ok || !got.folder || !got.all) return { ok: true };
  const read = (got.all || got.reports).filter((r) => typeof r.file === 'string' && typeof r.sum === 'string');
  const file = path.join(got.read, TRIAGED_FILE);
  try {
    let seen = Object.create(null);
    let replaced = false;
    try { seen = triagedSeen(got.read); } catch { seen = Object.create(null); replaced = true; }
    for (const r of read) seen[r.file] = r.sum;
    const sorted = {};
    for (const k of Object.keys(seen).sort()) sorted[k] = seen[k];
    /* #5434: flushed, then renamed into place. ownTempsOnly: --dir can name a folder of the person's, where only this
       file's own dead temps may be cleared, never the folder's. */
    let mode = null;
    try { mode = fs.statSync(file).mode & 0o777; } catch { mode = null; }
    require('./securewrite').writeSecret(file, JSON.stringify({ seen: sorted }, null, 1) + '\n', mode, { atomicOnly: true, umaskDefault: true, ownTempsOnly: true });
    return { ok: true, note: 'triage recorded ' + read.length + ' report(s) as read in ' + file + ' (--new leaves them out next time' + (replaced ? '; the earlier record could not be read and was replaced' : '') + ')' };
  } catch { return { ok: false, note: 'triage could not record which reports it read (' + file + '), so the next --new may show them again' }; }
}

/**
 * kosmos#7886 item 6: the body for `kosmos feedback write --unchanged`. On a stretch where nothing changed, the honest
 * report was yesterday's repeated. This points back to the writer's own latest earlier report instead, by its date,
 * with an optional line of its own.
 * - The writer's OWN section only (the same key match write() uses), so one agent's report is never claimed by another.
 * - An earlier BARE pointer is followed to the report it names, so a run of unchanged days all point at the real report.
 *   A pointer with a line added carries something new that day, so it is pointed at, not skipped.
 * - Refused ({ ok: false, why: 'today' }) when the writer already saved a different report today: write() would replace
 *   it. The same pointer again is allowed, so a send that failed can be retried with the same command.
 * - Refused ({ ok: false, why: 'none' }) with no earlier report to point back to. A named agent whose only earlier
 *   report predates #5317 (stored with no section marker, so it is the unnamed section) is refused too: the safe way.
 *   kosmos#8269: `newest` is then the newest earlier day holding ANOTHER writer's report (or null), so the CLIs can say
 *   why. The board's daily ask (feedbacknudge.js) passes to the next agent when one is busy, so a quiet stretch can ask
 *   an agent whose last report this computer holds none of; it is told the report it sees is another agent's.
 * `day` is the date it checked; the CLIs save under it, so a run across midnight cannot check one day and replace another.
 * Known limits: the team sees each day's writers as "Report 1", "Report 2" (forSend), so on a day with several writers
 * the pointer names the day, not which report of it; and it cannot know whether that earlier report was sent (sending
 * switched off, or a send that failed), so the team may get a pointer to a report it never received.
 */
const POINTER_RE = /^Nothing new since my report of (\d{4}-\d{2}-\d{2})\.$/;   // the whole text: bare, no line added
function unchanged(from, note, date) {
  const day = date ? assertDate(date) : today();
  const key = writerKey(from).toLowerCase();
  const mineOn = (d) => {
    const raw = read(d);
    if (raw == null) return null;
    const s = sections(stripFrontmatter(raw)).find((x) => x.key.toLowerCase() === key && x.text.trim());
    return s ? s.text : null;
  };
  const already = mineOn(day);
  for (const d of list()) {
    if (d >= day) continue;
    const text = mineOn(d);
    if (text == null) continue;
    const m = text.trim().match(POINTER_RE);
    const since = m && m[1] < d ? m[1] : d;
    const extra = String(note == null ? '' : note).trim();
    const body = 'Nothing new since my report of ' + since + (extra ? ', except: ' + extra : '.');
    /* Today's report is replaced only when it IS this same pointer: a send that failed or waited says to write the same
       report again, and that must work for --unchanged too (review round 5). Anything else saved today is refused. */
    if (already != null && already.trim() !== body) return { ok: false, why: 'today' };
    return { ok: true, since, day, body };
  }
  if (already != null) return { ok: false, why: 'today' };
  let newest = null;
  for (const d of list()) {
    if (d >= day) continue;
    const raw = read(d);
    /* Review 1: for a NAMED writer the unnamed section is not provably another agent's (a report from before #5317, or
       one written with no token and no window, may be this writer's own), so only a named section counts here. */
    if (raw != null && sections(stripFrontmatter(raw)).some((x) => x.text.trim() && (key === '' || x.key !== ''))) { newest = d; break; }
  }
  return { ok: false, why: 'none', newest };
}

/** kosmos#8340: the days whose report holds a section by `from` (writer()'s answer; null is the unnamed section), newest
 *  first. `unchanged` points back to the newest of these BEFORE the day it writes (never today's), so none at all is
 *  exactly the case it refuses. */
function daysOf(from) {
  const key = writerKey(from).toLowerCase();
  return list().filter((d) => {
    const raw = read(d);
    return raw != null && sections(stripFrontmatter(raw)).some((x) => x.key.toLowerCase() === key && x.text.trim());
  });
}
/* kosmos#8698: what follows "yours yet," in both the note and --mine's answer, kept in one place. */
const NONE_OF_YOURS_TAIL = 'so `kosmos feedback write --unchanged` has nothing to point back to: write a full report first.';
/** kosmos#8340: what `feedback list` prints after the dates (kosmos#8462: on stdout, after a blank line, so a reader
 *  taking the dates stops there): whose reports they are, and which hold the asking agent's own. null when there are none. */
function listNote(from, days = list()) {
  if (!days.length) return null;
  const mine = daysOf(from).filter((d) => days.includes(d));   // only days the printed list has (review 1)
  const whose = 'These are the days with a report on this computer, from every agent here.';
  if (!mine.length) return whose + ' None of them holds one of yours yet, ' + NONE_OF_YOURS_TAIL;
  // kosmos#8698: when other agents' days are in the list too, name the flag that lists only yours. No full stop after
  // the command, so it copies as typed.
  const only = mine.length < days.length ? ' To list only yours: kosmos feedback list --mine' : '';
  return whose + ' ' + (mine.length === 1 ? '1 of them holds yours: ' + mine[0] : mine.length + ' of them hold yours, the newest ' + mine[0]) + '.' + only;
}
function noneOfYoursWords() { return 'None of the days on this computer holds a report of yours yet, ' + NONE_OF_YOURS_TAIL; }
/* kosmos#8698: --mine's answer when the reports cannot be read (both CLIs, on stderr, exit 1). */
function unreadableWords() { return 'Kosmos could not read the product-feedback reports on this computer, so it cannot tell which days are yours.'; }
/** kosmos#8698: what `feedback list --mine` prints (both CLIs, on stdout): the days holding a section by `from`, newest
 *  first, one a line, by the same rule as listNote's count (daysOf); none is said in a sentence. */
function mineLines(from) {
  const mine = daysOf(from);
  return mine.length ? mine : [noneOfYoursWords()];
}
module.exports = {
  showText, showArgs, replacedNotesLine, noReportsWords, noneOfYoursWords, unreadableWords, mineLines, daysOf, listNote, dir, dateKey, isDateKey, today, pathFor, write, note, withdraw, writer, unchanged, sections, forSend, sendBody, read, readBody, noReportWords, stripFrontmatter, frontmatterDate, frontmatterVersion, appVersion, platformWord, restampVersion, has, list, reportsForTriage, markTriaged, TRIAGED_FILE, samePath, shellArg };
