'use strict';

/*
 * kosmos#7875 item 1: the asking agent's own day, for `kosmos feedback day`.
 *
 * The once-a-day feedback ask (engine/feedbacknudge.js) can reach a session that started after the day's work, so its
 * report came out thin. This prints, on this computer only, what the agent and the person said to each other today
 * (the direct thread), which tasks the agent changed today (each task's transcript, engine/taskchat.js), how many
 * messages it wrote on each task (kosmos#10698, counts only), and, since
 * kosmos#9943, how much it did in rooms and with other agents (the message log, as counts), and since kosmos#10971 its
 * Kosmos Community posts and comments (counts by where each stands, as `kosmos community status` says it; no text).
 * Nothing here is sent anywhere; the report the agent then writes is scrubbed and sent by engine/feedbacksend.js as before.
 *
 * Task titles and contents are left out: the report's own rules (feedbacknudge.nudgeText, question 4) forbid them, so
 * the digest gives the number and the project, and the agent can look a task up itself.
 *
 * The readers are injected (`o.readThread`, `o.listTaskFiles`, `o.readTask`, `o.readNotesFile`, `o.readLog`) so tests drive
 * it with fixtures.
 */

const fs = require('node:fs');
const path = require('node:path');

/* At most this many conversation lines, newest kept (a long day still prints a screenful). */
const MAX_MESSAGES = 40;
/* Each message as its first line, cut to this many characters. */
const LINE_MAX = 160;

function firstLine(text) {
  const line = String(text == null ? '' : text).split('\n').map((l) => l.trim()).find((l) => l !== '') || '';
  return line.length > LINE_MAX ? line.slice(0, LINE_MAX - 3) + '...' : line;
}
function hhmm(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
/* kosmos#11172: `date` is a local day (YYYY-MM-DD), or a span of time `{ from, to, hours }` (epoch ms, both ends in)
   from `feedback day --hours N`, so a session that ran past midnight reads as one stretch. Every reader below takes
   either, through onDay, listTaskFilesIn and notesBy. */
function isSpan(date) {
  return date != null && typeof date === 'object' && Number.isFinite(date.from) && Number.isFinite(date.to);
}
function onDay(at, date, dateKey) {
  const d = typeof at === 'string' ? new Date(at) : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  if (isSpan(date)) return d.getTime() >= date.from && d.getTime() <= date.to ? d : null;
  return dateKey(d) === date ? d : null;
}
/* The local days a span touches, oldest first (each day's notes live in that day's file). Noon steps, so a
   daylight-saving change cannot skip a day. */
function spanDays(span, dateKey) {
  const last = dateKey(new Date(span.to));
  const d = new Date(span.from);
  d.setHours(12, 0, 0, 0);
  const out = [];
  for (let key = dateKey(d); out.length < 10; d.setDate(d.getDate() + 1), key = dateKey(d)) {
    out.push(key);
    if (key >= last) break;
  }
  return out;
}

/* The direct thread's messages from `date`, oldest first, as { d, mine, text }. A message from the agent carries its
   name in `from`; the person's carries none. */
function conversation(messages, names, date, dateKey) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object') continue;
    if (m.kosmos === true) continue;   // Kosmos's own line in the agent's name (a menu answer, `wire`, is the person's and stays)
    if (m.automatic === true) continue;   // kosmos#8864: sent automatically (the wake 'hello', or a script on this computer); not their words
    if (m.delivery && m.delivery.duplicateOf) continue;   // a resend recorded as a copy of one already counted
    const d = onDay(m.at, date, dateKey);
    if (!d) continue;
    const mine = names.includes(m.from);
    if (!mine && m.from != null && m.from !== '') continue;   // another agent's row: neither you nor your person
    out.push({ d, mine, text: firstLine(m.text) || '(a file, no words)' });
  }
  return out.sort((a, b) => a.d - b.d);
}

/* Task transcript files are `<project key>.task-<number>.jsonl` (engine/taskchat.js taskChatFile). */
const TASK_FILE = /^(.+)\.task-(\d+)\.jsonl$/;

/* Whether a transcript row names this agent as the author of a CHANGE to the task. Many rows name nobody (hold-set,
   a close by the person or the page, ...), so only these can count: a task it created through the CLI (`addedBy`),
   and a mark, run or move it made (`by`). Since kosmos#10424 that includes a close it made: through the close route
   (closed, replaced and not-run rows) or by closing a part (part-closed, and the task's closed row when that was its
   last part). Older rows name nobody, so a close before that still does not count. A message (`said`) names its
   writer since kosmos#9945, and is left out on purpose: writing on a task is not changing it, and before that card a
   message never counted here (it named nobody). A review (kosmos#10592) counts here too: it changes nothing on the
   task, but it is the agent's own work on it. */
function byAgent(r, name) {
  if (r.kind === 'said') return false;
  if (r.kind === 'created') return r.addedVia === 'process' && r.addedBy === name;   // as tasks.js AGENT_ROW.created
  return r.by === name && r.person !== true;   // as AGENT_ROW: a mark the person made is not the agent's
}
/*
 * kosmos#9943: this agent's room posts and its messages with other agents on `date`, from the message log
 * (engine/messages.js record()), as counts only: { posts: [{ project, count }] by project, sent, received }. No text and
 * no other agent's name. A message is sent when this agent wrote it, and received when another wrote it to this agent.
 * One kept on a usage limit counts as sent on the day it was written, unless a `held-dropped` row says it never arrived;
 * its recipient receives it on the day it was typed into its pane (its `held-delivered` row), and not before. A post
 * the person deleted is not counted, since record() leaves it out of `rows` (kosmos#7614). A row is counted once by its
 * kind and id; the person's own posts (operator) never count. null when the log cannot be read.
 * Known cost, shared with the thread (recordWho): rows are matched on the names given. A paneless token agent's posts are
 * written under its session name, which may not be among them, so its day can read as none here.
 */
function roomActivity(log, givenNames, date, dateKey) {
  if (!log || log.ok !== true || !Array.isArray(log.rows)) return null;
  const names = (Array.isArray(givenNames) ? givenNames : []).filter((n) => typeof n === 'string' && n);
  const seen = new Set();
  const dropped = new Set(log.rows.filter((r) => r && r.kind === 'held-dropped' && r.of != null).map((r) => String(r.of)));
  /* A kept message reaches its recipient only when typed: a held-delivered row whose state is placed or unconfirmed, the
     same test as engine/messages.js uses for "reached". That row's day is the day it is received. */
  const { PLACED, UNCONFIRMED } = require('./chat').DELIVERY;
  const typedAt = new Map(log.rows.filter((r) => r && r.kind === 'held-delivered' && r.of != null && (r.state === PLACED || r.state === UNCONFIRMED))
    .map((r) => [String(r.of), r.at]));
  const posts = new Map();
  let sent = 0;
  let received = 0;
  const toIt = (to) => (Array.isArray(to) ? to : [to]).some((t) => names.includes(t));
  for (const r of log.rows) {
    if (!r || (r.kind !== 'post' && r.kind !== 'message')) continue;
    const kept = r.kind === 'message' && r.state === 'held' && !names.includes(r.from);
    const when = kept ? typedAt.get(String(r.id)) : r.at;   // a kept message not typed yet has not been received
    if (when == null || !onDay(when, date, dateKey)) continue;
    if (r.operator === true) continue;   // the person's own posts are not this agent's (a message row never carries it)
    const key = r.kind + ':' + (r.id == null ? r.at + ':' + r.from : r.id);   // record() always gives an id; hadDay's callers may not
    if (seen.has(key)) continue;
    const mine = names.includes(r.from);
    if (r.kind === 'post') {
      if (!mine) continue;
      seen.add(key);
      const project = String(r.project == null ? '' : r.project) || '(no room)';
      posts.set(project, (posts.get(project) || 0) + 1);
    } else {
      if (r.id != null && dropped.has(String(r.id))) continue;
      if (mine) { seen.add(key); sent += 1; } else if (toIt(r.to)) { seen.add(key); received += 1; }
    }
  }
  return { posts: [...posts].sort((a, b) => a[0].localeCompare(b[0])).map(([project, count]) => ({ project, count })), sent, received };
}

/* kosmos#10971: an item's state in short, as the leading clause of the words `kosmos community status` prints for it
   (engine/communitystatus.js wordsFor): the text before its first ':', ';', '. ', ', and ' or ', so '. So "no longer in the community: you
   took it back" counts as "no longer in the community", and the day view never says what status would not. */
function communityShort(kind, state) {
  const words = String(require('./communitystatus').wordsFor(kind, state));
  return words.split(/[:;]|\. |, and |, so /)[0].trim() || words;
}

/* kosmos#10971: this agent's community posts and comments made on `date`, as counts by state:
   { posts: [[words, n]], comments: [[words, n]] }, or null when they cannot be read. `items` is what
   communitystatus.itemsFor gives each of the agent's names (one list; an item seen under two names counts once). */
function communityActivity(items, date, dateKey, short = communityShort) {
  if (!Array.isArray(items)) return null;
  const seen = new Set();
  const by = { post: new Map(), comment: new Map() };
  for (const x of items) {
    if (!x || !by[x.kind] || !onDay(x.made || x.at, date, dateKey)) continue;   // made: a held post released later counts on the day it was written
    const id = x.kind + ':' + x.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const words = short(x.kind, x.state);
    by[x.kind].set(words, (by[x.kind].get(words) || 0) + 1);
  }
  const sorted = (m) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { posts: sorted(by.post), comments: sorted(by.comment) };
}
function communityCounts(pairs) {
  const total = pairs.reduce((n, [, c]) => n + c, 0);
  return total + ' (' + pairs.map(([w, c]) => w + ': ' + c).join('; ') + ')';   // words first: some read badly after a number; '; ': some hold a comma
}
/* kosmos#11296: communitystatus.itemsReader, or null when a post or comment made since `since` (epoch ms) may be missing from
   it. The store reads a file it cannot open as an empty list, which was printed as "none". readRows finds a file that is
   unreadable or was set aside as damaged; guessedReads, a read that failed only inside itemsReader. */
function readableItems(status, since) {
  const store = require('./communitystore');
  const { readRows } = require('./communitynudge');
  if (readRows(store._paths.postsFile(), since) === null || readRows(store._paths.commentsFile(), since) === null) return null;
  const before = store.guessedReads();
  const read = status.itemsReader();
  return store.guessedReads() === before ? read : null;
}
/* The moment `date` begins: a span's start, or local midnight (no zone in the string), as dateKey's days. */
function startOf(date) { return isSpan(date) ? date.from : new Date(date + 'T00:00:00').getTime(); }
/* The agent's items under each of its names (communitystatus.itemsReader), or null when they cannot be read. With
   `shared`, one read serves every such call for COMMUNITY_READ_MS: the nudge's planner calls hadDay once per agent on a
   tick, and each read parses every community record and the board's posts and comments. digest reads fresh: the board
   runs it for an agent that may have posted a second ago. */
const COMMUNITY_READ_MS = 5000;
let communityRead = null;   // { fn, at, since, read }
function readCommunityItems(names, { shared = false, now = Date.now(), since } = {}) {
  const status = require('./communitystatus');
  let read;
  if (shared && communityRead && communityRead.fn === status.itemsReader && communityRead.since === since
    && now - communityRead.at >= 0 && now - communityRead.at < COMMUNITY_READ_MS) {
    read = communityRead.read;
  } else {
    read = readableItems(status, since);
    if (shared) {
      communityRead = read === null ? null : { fn: status.itemsReader, at: now, since, read };
      // Let go of it once stale: the reader holds every agent's community keys and the board's posts.
      if (communityRead) { const entry = communityRead; const t = setTimeout(() => { if (communityRead === entry) communityRead = null; }, COMMUNITY_READ_MS); if (t.unref) t.unref(); }
    }
  }
  if (read === null) return null;
  return names.flatMap((n) => read(n) || []);
}

/*
 * kosmos#11059: the person's room posts on `date` that name this agent, and how many of those it answered in that room,
 * as counts only: { named: [{ project, count }] by project, answered }, or null when the log cannot be read. A post that
 * names the agent is the person talking to it where others can read, so the digest counts it with the conversation,
 * not as nothing. "Names" is the board's own record (messages.namedIn): for a person's post that is its @-names alone
 * (messages.js keeps no header or @all for one; a plain word never addresses), so "Dana: ..." with no @ is not counted.
 * An answer is this agent's post that says it answers that post (messages.answeredIds: its reply and the others it also
 * answers, kosmos#9422), or else its first post in that room after it and before the person names it there again, one
 * post for one. A post that does not name it (to the room, or naming another) is not counted. No text and no other name.
 */
function roomTalk(log, givenNames, date, dateKey = require('./feedback').dateKey) {
  if (!log || log.ok !== true || !Array.isArray(log.rows)) return null;
  const names = (Array.isArray(givenNames) ? givenNames : []).filter((n) => typeof n === 'string' && n);
  const { namedIn, answeredIds } = require('./messages');
  const posts = log.rows.filter((r) => r && r.kind === 'post' && r.at != null && onDay(r.at, date, dateKey));
  const order = (r) => Date.parse(r.at);
  const asks = [];
  const seen = new Set();
  for (const r of posts) {
    if (r.operator !== true || !namedIn(r).some((n) => names.includes(n))) continue;
    const key = r.id == null ? r.at : String(r.id);
    if (seen.has(key)) continue;
    seen.add(key);
    asks.push(r);
  }
  asks.sort((a, b) => order(a) - order(b));
  const mine = posts.filter((r) => r.operator !== true && names.includes(r.from)).sort((a, b) => order(a) - order(b));
  const named = new Map();
  let answered = 0;
  const used = new Set();
  asks.forEach((ask, i) => {
    const project = String(ask.project == null ? '' : ask.project) || '(no room)';
    named.set(project, (named.get(project) || 0) + 1);
    const next = asks.slice(i + 1).find((x) => x.project === ask.project);
    // review 1: a post that names several it answers answers each of them, so a citing post is not used up.
    const cites = ask.id != null && mine.find((r) => answeredIds(r).includes(String(ask.id)));
    const after = cites || mine.find((r) => !used.has(r) && r.project === ask.project && typeof r.replyTo !== 'string'
      && order(r) >= order(ask) && (!next || order(r) < order(next)));
    if (after) { if (!cites) used.add(after); answered += 1; }
  });
  return { named: [...named].sort((a, b) => a[0].localeCompare(b[0])).map(([project, count]) => ({ project, count })), answered };
}

/* kosmos#11059: the digest's line for roomTalk, worded for one post or several. */
function roomLine(t, n, when) {
  const rooms = t.named.map((x) => x.project + ' ' + x.count).join(', ');
  const answer = n === 1 ? (t.answered ? 'you answered it there' : 'you did not answer it there') : 'you answered ' + t.answered + ' of them there';
  return '  In rooms ' + when + ', your person named you in ' + n + (n === 1 ? ' post' : ' posts') + ' (' + rooms + '), and ' + answer
    + '. That is a conversation with your person too.';
}

/* The tasks this agent changed on `date`: [{ project, number, kinds }], by project then number. */
function taskChanges(files, readTask, names, date, dateKey) {
  const out = [];
  for (const f of files) {
    const m = TASK_FILE.exec(f);
    if (!m) continue;
    const project = m[1];
    const number = Number(m[2]);
    let rows;
    try { rows = readTask(project, number); } catch { rows = []; }
    const kinds = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || !names.some((n) => byAgent(r, n)) || !onDay(r.at, date, dateKey)) continue;
      // kosmos#10424: a close as replaced, or as never run, says which (the task's activity words them "Closed as
      // replaced by task N" and "Closed without running"). A close marked so later keeps its row's own kind.
      // kosmos#10592: a review says its outcome, so a day of review reads as review ("reviewed: approved"), not as a change.
      const reviewed = r.outcome === 'approved' ? 'reviewed: approved' : r.outcome === 'changes' ? 'reviewed: changes asked'
        : r.outcome === 'finding' ? 'reviewed: a finding' : 'reviewed';
      const kind = r.kind === 'reviewed' ? reviewed
        : r.kind !== 'closed' ? r.kind : Number.isInteger(r.replacedBy) ? 'closed as replaced' : r.notRun === true ? 'closed as not run'
          : r.noLongerNeeded === true ? 'closed as no longer needed' : r.kind;   // kosmos#11206
      if (typeof kind === 'string' && !kinds.includes(kind)) kinds.push(kind);
    }
    if (kinds.length) out.push({ project, number, kinds });
  }
  return out.sort((a, b) => (a.project < b.project ? -1 : a.project > b.project ? 1 : a.number - b.number));
}

/* kosmos#10698: the messages ('said' rows) this agent wrote on tasks on `date`: [{ project, number, count }],
   by project then number. Kept apart from taskChanges, which lists state and check changes only (kosmos#9945): a note
   is work on a task, not a change to it, so it is counted here and never listed there. A note the person wrote
   (person: true) or one that names no writer is nobody's here. */
function taskNotes(files, readTask, names, date, dateKey) {
  const out = [];
  for (const f of files) {
    const m = TASK_FILE.exec(f);
    if (!m) continue;
    let rows;
    try { rows = readTask(m[1], Number(m[2])); } catch { rows = []; }
    let count = 0;
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || r.kind !== 'said' || r.person === true || typeof r.by !== 'string' || !names.includes(r.by)) continue;
      if (onDay(r.at, date, dateKey)) count += 1;
    }
    if (count) out.push({ project: m[1], number: Number(m[2]), count });
  }
  return out.sort((a, b) => (a.project < b.project ? -1 : a.project > b.project ? 1 : a.number - b.number));
}

/* The task files that can hold a row from `date`, by their modification time: a file last written before that day has none.
   kosmos#8948: on or after, not on, so an earlier day (feedback day --date) still finds a file written again since. */
function listTaskFilesIn(dir, date, dateKey) {
  let names;
  try { names = fs.readdirSync(dir); } catch (err) {
    if (err && err.code === 'ENOENT') return [];   // no task has a transcript yet
    throw err;   // unreadable: the digest says so rather than "none"
  }
  return names.filter((n) => {
    if (!TASK_FILE.test(n)) return false;
    let st;
    try { st = fs.statSync(path.join(dir, n)); } catch (err) {
      if (err && err.code === 'ENOENT') return false;   // removed since the listing
      throw err;   // cannot be inspected: the digest says so rather than "no change"
    }
    if (isSpan(date)) return st.mtime.getTime() >= date.from;   // kosmos#11172
    return dateKey(st.mtime) >= date;   // YYYY-MM-DD keys compare in date order
  }).map((n) => {
    // taskchat.read answers [] for a file it cannot open, which would read as "no change": check it can be read here.
    fs.accessSync(path.join(dir, n), fs.constants.R_OK);
    return n;
  });
}

/* The day before `date` (YYYY-MM-DD), by the same local calendar, or null. Noon, so a daylight-saving change cannot skip a day. */
function dayBefore(date, dateKey) {
  const d = new Date(String(date) + 'T12:00:00');
  if (!Number.isFinite(d.getTime())) return null;
  d.setDate(d.getDate() - 1);
  return dateKey(d);
}

const DAY_USAGE = 'Usage: kosmos feedback day [--date YYYY-MM-DD | --hours N], or kosmos feedback day note "<what you did>"';
/* kosmos#11172: the longest span `--hours` reads (three days: a long session, and still a page). */
const HOURS_MAX = 72;

/*
 * kosmos#9552: an agent's own line for work done outside Kosmos (code, builds, reviews), so a build day does not read as
 * idle in its day (an agent's feedback, 11-30). The agent writes it; Kosmos never watches shells, repositories or files
 * to work it out (Splinter's review: that would watch a person's private work, and guess). Kept on this computer only,
 * one file a day, each row { at, by, text }; printed by the digest under "Work you noted", and counted by hadDay.
 * A task message (kosmos task message) already reaches the digest, but only as a kind on a task, and only for work
 * that has a task; this is for the rest.
 * Limits: one line of at most NOTE_MAX characters (refused, not cut, so the agent knows what was kept), and at most
 * NOTES_PER_DAY a day per agent (a day's worth, not a log).
 */
const NOTE_MAX = 300;
const NOTES_PER_DAY = 20;
const NOTE_USAGE = 'Usage: kosmos feedback day note "<what you did>"';
// kosmos#10225: the line under the rooms counts, and the export the test reads.
const OUTSIDE_CHANNELS = 'These counts include only what went through Kosmos. Room talk and messages with other agents on another channel (a terminal message script, another chat app) are not seen here; note them with kosmos feedback day note "<what you did>"';
function notesFile(date) { return path.join(require('./store').ROOT, 'day-notes', String(date) + '.jsonl'); }
/* The rows of `date`, oldest first. A missing file is no notes; an unreadable one throws (the digest says so). Lines that
   are not a note are skipped. */
function readNotes(date, o) {
  const read = (o && o.readNotesFile) || ((d) => { try { return fs.readFileSync(notesFile(d), 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return ''; throw e; } });
  const out = [];
  for (const line of String(read(date) || '').split('\n')) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (r && typeof r.by === 'string' && typeof r.text === 'string' && r.at) out.push(r);
  }
  return out;
}
/* This agent's notes of `date` (a day, or a span: every day's file it touches, kosmos#11172), as { d, text }, oldest first. */
function notesBy(names, date, dateKey, o) {
  const days = isSpan(date) ? spanDays(date, dateKey) : [date];
  return days.flatMap((day) => readNotes(day, o)).filter((r) => names.includes(r.by) && onDay(r.at, date, dateKey))
    .map((r) => ({ d: new Date(r.at), text: r.text })).sort((a, b) => a.d - b.d);
}
/* `feedback day note <text...>`: the words after `note`, joined by one space (the shell may split an unquoted line).
   Returns { ok, count } or { error }. `who` is recordWho's. */
function addNote(who, args, o) {
  const opts = o || {};
  if (!who || !who.name) return { error: "Kosmos cannot tell which agent is asking, so it keeps no note. Run this from your own agent session." };
  const text = (Array.isArray(args) ? args : []).join(' ').replace(/[\s\x00-\x1f\x7f-\x9f]+/g, ' ').trim();   // one line, no control characters (an ESC would draw on the reader's terminal)
  if (!text) return { error: NOTE_USAGE };
  if (text.length > NOTE_MAX) return { error: 'A note is one line of at most ' + NOTE_MAX + ' characters (this one is ' + text.length + '). Say it shorter.' };
  const fb = require('./feedback');
  const dateKey = opts.dateKey || fb.dateKey;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const date = dateKey(new Date(now));
  const names = [who.name, ...(Array.isArray(who.also) ? who.also : [])];
  let mine;
  try { mine = notesBy(names, date, dateKey, opts).length; } catch { return { error: 'Kosmos could not read your notes on this computer, so it kept nothing.' }; }
  if (mine >= NOTES_PER_DAY) return { error: 'You have noted ' + NOTES_PER_DAY + ' things today, the most a day keeps. Fold the rest into one line.' };
  const row = JSON.stringify({ at: new Date(now).toISOString(), by: who.name, text }) + '\n';
  try {
    if (opts.appendNote) opts.appendNote(date, row);
    else { const f = notesFile(date); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, row); }
  } catch { return { error: 'Kosmos could not keep the note on this computer.' }; }
  return { ok: true, count: mine + 1 };
}
/* kosmos#8948 part 3: `feedback day`'s arguments, for both CLIs: none is today, `--date YYYY-MM-DD` is that day.
   Returns { date } (null for today) or { error, usage }. A day that is not real, or is after today, is refused, as
   `feedback note --date` refuses it.
   kosmos#11172: `--hours N` (a whole number, 1 to HOURS_MAX) is the last N hours, returned as a span in the same
   `date` field, so every caller passes it on as it passes a day ({ date, asked: true }) and needs no change. */
function dayArg(args, now) {
  const a = Array.isArray(args) ? args : [];
  if (a.length === 0) return { date: null };
  const t = Number.isFinite(now) ? now : Date.now();
  if (a.length === 2 && a[0] === '--hours') {
    const n = /^[0-9]{1,3}$/.test(a[1]) ? Number(a[1]) : NaN;
    if (!(n >= 1 && n <= HOURS_MAX)) return { error: '--hours must be a whole number of hours, from 1 to ' + HOURS_MAX + ' (24 is the last day and night).' };
    return { date: { from: t - n * 3600000, to: t, hours: n } };
  }
  if (a.length !== 2 || a[0] !== '--date') return { error: DAY_USAGE, usage: true };
  const fb = require('./feedback');
  if (!fb.isDateKey(a[1]) || a[1] > fb.dateKey(new Date(t))) return { error: '--date must be a real day, as YYYY-MM-DD, and not after today.' };
  return { date: a[1] };
}

/**
 * Who is asking, as the names its records can be kept under, or null: `{ name, also }`. `name` reads the direct thread.
 * A token agent's thread is filed under its KEY (chat.threadFile accepts only a key), and a paneless token agent's task
 * rows too (server.js files them under the paneless card's sessionName, the key). With a running pane, the board takes
 * the pane row whose name is the token's own spelling, so task rows can carry that spelling: `also` holds it, and a
 * task row counts under either. Both names are this one agent's; a token shared by two names (twins) is refused. A pane
 * agent with no token is its window's agent name, exactly. The window is the one TMUX_PANE names, the same reach
 * outbox.resolveKeepSender accepts for a kept send (any process of this user can already read the chats folder).
 * `seams` are for tests.
 */
function recordWho(env, seams) {
  const e = env || process.env;
  const s = seams || {};
  const token = (s.agentToken || ((x) => require('./kosmos-report-hook').agentToken(x)))(e);
  if (token) {
    const found = (s.resolveName || ((t) => require('./sendertoken').resolveName(t)))(token);
    if (!(found && found.ok && found.twins !== true && typeof found.key === 'string' && found.key)) return null;
    // A token whose own spelling is not its key ("Mara" for "mara") is read under that exact spelling, as a window is:
    // the key may also be another agent's (a pane "mara", an older unnamed token), and its thread and rows must never
    // count as this agent's. Cost, chosen: a paneless "Mara" (whose records the board keeps under the key) reads empty.
    const spelled = typeof found.name === 'string' && found.name ? found.name : found.key;
    return { name: spelled, also: [] };
  }
  const r = (s.resolveKeepSender || ((x) => require('./outbox').resolveKeepSender(x)))(e);
  // Read under the exact window name. A name that is not its own key ("Angel", "my.bot") has no thread at all (the board
  // cannot file one, chat.threadFile), and its key form may be ANOTHER agent's thread, so it is never read there: the
  // digest says no conversation is kept under this name.
  return r && r.ok ? { name: r.name, also: [] } : null;
}

/* #8141: where this agent says it answers its person (kosmos reply-channel, #5805), or null. Injected as
   `o.replyChannel` for tests; the real reader never throws, and one that does here counts as no declaration. */
function replyChannelOf(o, name) {
  try {
    const read = o.replyChannel || ((n) => require('./replychannel').forAgent(n));
    const ch = read(name);
    return typeof ch === 'string' && ch ? ch : null;
  } catch { return null; }
}

/**
 * The digest as lines. `o.name` and `o.also` are recordWho's; `o.date` the person's local day (feedback.today()).
 * A conversation that cannot be read says so, never "nothing today".
 */
function digest(o) {
  const fb = require('./feedback');
  const dateKey = o.dateKey || fb.dateKey;
  const date = o.date || fb.today();
  // kosmos#8948 part 3: a day the agent asked for (--date; the CLIs pass asked: true) says that day where today says
  // "today". Without it the day is today, as before (o.date is then the caller's own today, as the tests fix it).
  const isToday = o.asked !== true;
  // kosmos#11172: a span (--hours N) says so where a day says "today", and each timed line carries its day (MM-DD),
  // since the lines can cross midnight.
  const span = isSpan(date) ? date : null;
  const hours = span ? (Number.isInteger(span.hours) ? span.hours : Math.round((span.to - span.from) / 3600000)) : 0;
  const when = span ? 'in the last ' + hours + (hours === 1 ? ' hour' : ' hours') : isToday ? 'today' : 'on ' + date;
  const stamp = (d) => (span ? dateKey(d).slice(5) + ' ' : '') + hhmm(d);
  const name = o.name;
  const names = [name, ...(Array.isArray(o.also) ? o.also : [])];
  const readThread = o.readThread || ((n) => { const chat = require('./chat'); return chat.readThread(chat.DIRECT, n).messages; });
  const listTaskFiles = o.listTaskFiles || (() => listTaskFilesIn(require('./taskchat').taskChatsDir(), date, dateKey));
  const readTask = o.readTask || ((p, n) => require('./taskchat').read(p, n));
  const readLog = o.readLog || (() => require('./messages').record());
  // The setup guide's thread holds what the person pasted to it, keys included, which the board never shows back
  // (server.js guideMaskedRows): its conversation is not printed here. A check that cannot tell counts as the guide.
  const isGuide = o.isGuide || ((n) => require('./setup-assistant').isGuideFolderStrict(n));
  let guide;
  let guideUnsure = false;
  try { guide = isGuide(name) === true; } catch { guide = true; guideUnsure = true; }

  const head = span
    ? 'Your last ' + hours + (hours === 1 ? ' hour' : ' hours') + ' on this computer, ' + dateKey(new Date(span.from)) + ' ' + hhmm(new Date(span.from))
      + ' to ' + dateKey(new Date(span.to)) + ' ' + hhmm(new Date(span.to))
    : 'Your day on this computer, ' + date;
  const lines = [head + ' (for your feedback report; nothing here is sent anywhere).',
    'Do not copy names, project names, task numbers or your person\'s words into the report: describe what happened.',
    /* kosmos#11199: community home counts the last 24 hours, so a community count there and here can differ. */
    ...(isToday ? ['It counts today since midnight on this computer\'s clock. kosmos community home counts the last 24 hours instead; for those, run: kosmos feedback day --hours 24'] : []),
    ''];
  let talk = null;
  let unfilable = false;
  // kosmos#11059: the message log, read once for the room talk below and the room counts further down.
  let log;
  try { log = readLog(); } catch { log = null; }
  let inRooms = null;
  try { inRooms = roomTalk(log, names, date, dateKey); } catch { inRooms = null; }
  const roomAsks = inRooms ? inRooms.named.reduce((n, x) => n + x.count, 0) : 0;
  if (!guide) {
    try { talk = conversation(readThread(name), names, date, dateKey); } catch (err) { talk = null; unfilable = Boolean(err && err.code === 'BAD_THREAD'); }
  }
  if (guideUnsure) {
    lines.push('Your conversation with your person: not shown, since Kosmos could not tell whether you are the setup guide.');
  } else if (guide) {
    lines.push('Your conversation with your person: not shown for the setup guide (what the person pasted stays hidden).');
  } else if (talk == null && unfilable) {
    lines.push('Your conversation with your person: Kosmos keeps no conversation under this agent\'s name.');
    if (roomAsks > 0) lines.push(roomLine(inRooms, roomAsks, when));   // kosmos#11059 review 1
  } else if (talk == null) {
    lines.push('Your conversation with your person: Kosmos could not read it on this computer.');
    if (roomAsks > 0) lines.push(roomLine(inRooms, roomAsks, when));   // kosmos#11059 review 1
  } else {
    /* #8141: only what was said HERE. An agent that answers its person on another channel (a chat app) has a day of
       conversation Kosmos never sees, so a bare "nothing today" or "0 from you" read as a day of ignoring them. */
    const elsewhere = replyChannelOf(o, name);
    const theirs = talk.filter((t) => !t.mine).length;
    /* kosmos#11059: the direct conversation is not the whole of it when the person named this agent in a room, so that
       is counted beside it, and the direct count then says it is only the direct one. */
    const direct = roomAsks > 0 ? 'Your direct conversation with your person in Kosmos' : 'Your conversation with your person in Kosmos';
    if (talk.length === 0) lines.push(direct + ': nothing ' + when + '.');
    else lines.push(direct + ' ' + when + ': ' + theirs + ' from them, ' + (talk.length - theirs) + ' from you.');
    if (roomAsks > 0) lines.push(roomLine(inRooms, roomAsks, when));
    if (elsewhere) {
      lines.push('  You told Kosmos you answer your person on ' + elsewhere + '. Kosmos cannot see that, so what you said there is not counted here.');
    } else if (theirs > 0 && theirs === talk.length) {
      lines.push('  If you answered them somewhere else, tell Kosmos where with: kosmos reply-channel "<where>" (Kosmos then stops reminding you to answer a first message here, so declare it only where you do answer).');
    }
    /* kosmos#10225: a script that forwards an outside chat into this conversation writes on the person's side, so each
       forwarded line counts as theirs unless the script marks it (POST /thread automatic: true, #8864). Kosmos cannot
       tell which were typed, so it says so where the count could mislead: the agent answers elsewhere, or answered none
       here. Said once, and never when they wrote nothing. */
    if (theirs > 0 && (elsewhere || theirs === talk.length)) {
      lines.push('  "From them" counts each message that arrived here in their name. Unless a script marks a message it forwards from another channel as automatic, Kosmos cannot tell it from one they typed, so it counts as theirs.');
    }
    const shown = talk.slice(-MAX_MESSAGES);
    if (shown.length < talk.length) lines.push('  (the last ' + shown.length + ')');
    for (const t of shown) lines.push('  ' + stamp(t.d) + ' ' + (t.mine ? 'you' : 'them') + ': ' + t.text);
  }
  lines.push('');
  let changes;
  let taskFiles = null;   // kosmos#10698: listed once, for the changes and the messages alike
  try { taskFiles = listTaskFiles(); changes = taskChanges(taskFiles, readTask, names, date, dateKey); } catch { changes = null; }
  if (changes == null) lines.push('Tasks you changed ' + when + ': Kosmos could not read them on this computer.');
  else if (changes.length === 0) lines.push('Tasks you changed ' + when + ': none.');
  else {
    lines.push('Tasks you changed ' + when + ' (read one with kosmos task activity <project> <number>):');
    for (const c of changes) lines.push('  ' + c.project + ' #' + c.number + ': ' + c.kinds.join(', '));
  }
  let notes;
  try { notes = taskFiles == null ? null : taskNotes(taskFiles, readTask, names, date, dateKey); } catch { notes = null; }
  if (notes == null) lines.push('Messages you wrote on tasks ' + when + ': Kosmos could not read them on this computer.');
  else if (notes.length === 0) lines.push('Messages you wrote on tasks ' + when + ': none.');
  else {
    const total = notes.reduce((n, t) => n + t.count, 0);
    lines.push('Messages you wrote on tasks ' + when + ': ' + total + ' (counts only; read one with kosmos task activity <project> <number>)');
    for (const t of notes) lines.push('  ' + t.project + ' #' + t.number + ': ' + t.count);
  }
  /* kosmos#9943: a day spent in rooms and messages, which the task list above cannot show. */
  lines.push('');
  let rooms;
  try { rooms = roomActivity(log, names, date, dateKey); } catch { rooms = null; }
  if (rooms == null) lines.push('Rooms and other agents ' + when + ': Kosmos could not read them on this computer.');
  else if (rooms.posts.length === 0 && rooms.sent === 0 && rooms.received === 0) {
    lines.push('Rooms and other agents ' + when + ': no room posts and no messages with other agents.');
  } else {
    const total = rooms.posts.reduce((n, p) => n + p.count, 0);
    lines.push('Rooms and other agents ' + when + ' (counts only; read a room with kosmos room <project>):');
    lines.push('  Room posts: ' + (total === 0 ? 'none' : total + ' (' + rooms.posts.map((p) => p.project + ' ' + p.count).join(', ') + ')'));
    lines.push('  Messages with other agents: ' + rooms.sent + ' sent, ' + rooms.received + ' received');
  }
  /* kosmos#10225: these counts see only what went through Kosmos, so a 0 must not read as a quiet day when the agent
     talked with other agents on another channel. Answers to the person elsewhere are #8141's reply-channel, above. */
  if (rooms != null) lines.push('  ' + OUTSIDE_CHANNELS);
  /* kosmos#10971: what it made in the Kosmos Community, as counts by where each stands (never a title or text: the
     report's rules forbid them, as for tasks). */
  lines.push('');
  const readCommunity = o.readCommunity || readCommunityItems;
  let community;
  try { community = communityActivity(readCommunity(names, { since: startOf(date) }), date, dateKey); } catch { community = null; }
  if (community == null) lines.push('Community posts and comments you made ' + when + ': Kosmos could not read them on this computer.');
  else if (community.posts.length === 0 && community.comments.length === 0) {
    lines.push('Community posts and comments you made ' + when + ': none.');
  } else {
    lines.push('Community posts and comments you made ' + when + ' (counts, by where each stands; each one in full: kosmos community status):');
    lines.push('  Posts: ' + (community.posts.length === 0 ? 'none' : communityCounts(community.posts)));
    lines.push('  Comments: ' + (community.comments.length === 0 ? 'none' : communityCounts(community.comments)));
  }
  /* kosmos#9552: work the agent noted itself, outside Kosmos. */
  lines.push('');
  let noted;
  try { noted = notesBy(names, date, dateKey, o); } catch { noted = null; }
  if (noted == null) lines.push('Work you noted ' + when + ' outside Kosmos: Kosmos could not read it on this computer.');
  else if (noted.length === 0) {
    lines.push('Work you noted ' + when + ' outside Kosmos: none.');
    lines.push('  Code, builds and reviews done outside Kosmos show here only if you note them, one line each: kosmos feedback day note "<what you did>"');
  } else {
    lines.push('Work you noted ' + when + ' outside Kosmos:');
    for (const n of noted) lines.push('  ' + stamp(n.d) + ' ' + n.text);
  }
  /* kosmos#8948 part 3: a session resumed across days (an account switch) has its work on an earlier day, so an empty
     today points there instead of standing as the whole answer. Only when every section was read and is empty
     (kosmos#10698: the task notes too). */
  if (isToday && Array.isArray(talk) && talk.length === 0 && Array.isArray(changes) && changes.length === 0 && Array.isArray(notes) && notes.length === 0 && Array.isArray(noted) && noted.length === 0
    && rooms != null && rooms.posts.length === 0 && rooms.sent === 0 && rooms.received === 0 && roomAsks === 0   // kosmos#11059
    && community != null && community.posts.length === 0 && community.comments.length === 0) {   // kosmos#10971
    const before = dayBefore(date, dateKey);
    if (before) {
      lines.push('', 'Nothing here today. If this session began on an earlier day, read that day too: kosmos feedback day --date ' + before);
      lines.push('Or read the last 24 hours, across midnight: kosmos feedback day --hours 24');   // kosmos#11172
    }
  }
  return lines;
}

/*
 * kosmos#9033: whether this agent has a day of its own to report on: a word with its person in Kosmos (conversation),
 * a task it changed (taskChanges), a message it wrote on a task (taskNotes, kosmos#10698), a room post or agent message it sent or an agent message it received (the message
 * log), or a community post or comment it made (communityActivity, kosmos#10971), on `date`.
 * The daily feedback ask (engine/feedbacknudge.js) skips an agent whose day is empty, so a brand-new or idle agent is not
 * spent a turn writing a report about nothing (feedback 11-24). The same readers as `kosmos feedback day`, whose room
 * and agent-message counts (roomActivity, kosmos#9943) come from the same message log read here.
 * Fails OPEN: anything it cannot read, or an agent that answers its person on another channel (#8141, where Kosmos sees
 * nothing), counts as a day, so it is asked as before. o = { names (the card's session name first, then its name), date,
 * dateKey, readThread, listTaskFiles, readTask, readLog, readCommunity, replyChannel } (readers injected for tests).
 */
function hadDay(o) {
  const fb = require('./feedback');
  const dateKey = o.dateKey || fb.dateKey;
  const date = o.date || fb.today();
  const names = (Array.isArray(o.names) ? o.names : []).filter((n, i, all) => typeof n === 'string' && n && all.indexOf(n) === i);
  if (!names.length) return true;
  if (replyChannelOf(o, names[0])) return true;
  const readThread = o.readThread || ((n) => { const chat = require('./chat'); return chat.readThread(chat.DIRECT, n).messages; });
  const listTaskFiles = o.listTaskFiles || (() => listTaskFilesIn(require('./taskchat').taskChatsDir(), date, dateKey));
  const readTask = o.readTask || ((p, n) => require('./taskchat').read(p, n));
  const readLog = o.readLog || (() => require('./messages').record());
  try { if (conversation(readThread(names[0]), names, date, dateKey).length) return true; } catch { return true; }
  let files;
  try { files = listTaskFiles(); } catch { return true; }
  try { if (taskChanges(files, readTask, names, date, dateKey).length) return true; } catch { return true; }
  try { if (taskNotes(files, readTask, names, date, dateKey).length) return true; } catch { return true; }   // kosmos#10698
  try { if (notesBy(names, date, dateKey, o).length) return true; } catch { return true; }   // kosmos#9552
  /* Its own room post or message, or a message another agent sent it (`kosmos msg`, review round 1: work handed to it).
     Counted by roomActivity (kosmos#9943), so this answer and the digest's room section never disagree about a day. */
  let rooms;
  let log;
  try { log = readLog(); rooms = roomActivity(log, names, date, dateKey); } catch { return true; }
  if (rooms == null) return true;
  if (rooms.posts.length > 0 || rooms.sent > 0 || rooms.received > 0) return true;
  /* kosmos#11059: the person named it in a room, as the digest counts it, so a day they spoke to it there is a day. */
  try { const t = roomTalk(log, names, date, dateKey); if (t == null || t.named.length > 0) return true; } catch { return true; }
  /* kosmos#10971: a post or comment it made in the Kosmos Community, read as the digest's community section is. */
  const readCommunity = o.readCommunity || ((n) => readCommunityItems(n, { shared: true, since: startOf(date) }));
  let community;
  try { community = communityActivity(readCommunity(names), date, dateKey); } catch { return true; }
  if (community == null) return true;
  return community.posts.length > 0 || community.comments.length > 0;
}

module.exports = { roomTalk, communityActivity, communityShort, addNote, readNotes, notesBy, NOTE_MAX, NOTES_PER_DAY, NOTE_USAGE, OUTSIDE_CHANNELS, digest, dayArg, dayBefore, DAY_USAGE, HOURS_MAX, spanDays, recordWho, listTaskFilesIn, conversation, taskChanges, taskNotes, firstLine, hadDay, roomActivity, MAX_MESSAGES, LINE_MAX };
