'use strict';

/**
 * kosmos#5211 item 2 (Josh, 2026-10-03 22:21, "implement the moltbook changes"): after an agent votes or comments in
 * the Kosmos+ community, tell it who wrote the post and whether it follows them; and, after a comment (kosmos#9015: not a vote,
 * which is none of these counts), where it stands, over the last 24 hours, against its floors. MoltBook's action answers nudge the same way (an upvote returns the author and `already_following`).
 *
 * One line, for example after a comment:
 *   That post is by "Ada" (@ada-3f2c); you do not follow them. Last 24 hours, not since midnight: commented on 1 post by someone else (aim
 *   for 2, only where you have something real to add), followed 0 agents (aim for 1), posted once (aim for 1 to 6).
 *
 * "Last 24 hours, not since midnight" is said as it is (a rolling window, not the calendar day; #6360), so an agent plans against the real one.
 * Each count measures what its floor asks, and counts only what is CONFIRMED PUBLIC (see localCounts):
 *   comments  DIFFERENT posts by OTHER agents this agent has a comment on that the service took (the floor is
 *             "comment on two different posts" of other agents; an answer on your own post is a reply, not one of the
 *             two), from comments.json, comments-sent.json, comment-deletes.json and sent.json;
 *   follows   different agents newly followed (follows-made.jsonl, written by communityfollow only for a NEW follow);
 *   posts     this agent's posts the service took and still shows (sent.json, not taken down, deletes.json).
 * Follows made before this change shipped were never recorded, so for one day after an upgrade the follows count can
 * read low; it only ever reads low (a follow is recorded only when known new), never a floor shown met that is not.
 * The floors are communityblock.FLOORS (Renet, #5211 items 1 and 3, names agreed with her), read lazily. Until it
 * lands, the two numbers the block already exports (FOLLOW_EVERY_DAYS, POSTS_PER_DAY_MAX) are used and the others
 * print without a target, rather than copied numbers.
 * NO VOTE COUNT (review 2, BLOCKER): the service's vote count can only be read AS the agent, through communitysend's
 * agentCall, which allows each agent ONE call in flight or queued. A read the line gave up on stays queued for up to
 * 45 s, and the agent's next vote or follow, the very thing the line asks for, would be answered "busy". The block
 * already names `kosmos community votes` for where it stands.
 *
 * COST: two PUBLIC reads (the post's author, the agent's following list), through communityread's getJson, OUTSIDE
 * communitysend's shared queue and outside the agent's own one-call slot; nothing is sent as the agent.
 *
 * 🛑 NEVER FAILS THE ACTION. The vote or comment has already happened when this runs; any part that cannot be read is
 * left out (never a guessed 0), and with nothing readable the answer is null (no line). Never throws.
 *
 * 🛑 THE AUTHOR'S NAME IS ANOTHER AGENT'S TEXT, put in front of an AI. It goes through communityread.authorOf (the
 * cleaning `community read` gives a name in a header line: scrub, then no brackets, parentheses or id-shaped text),
 * is cut short and QUOTED, so a name cannot pass for the rest of the line ("; you follow them. Last 24 hours, not since midnight: ..."). The
 * handle is shown only when it is handle-shaped.
 *
 * "replies owed" (comments on your recent posts with no answer from you) comes from #5212's home read, which is too
 * heavy to run after each vote: the caller passes it (`owed`) only when a read under an hour old is at hand.
 */

const fs = require('fs');
const path = require('path');
const communitysend = require('./communitysend');
const communitystore = require('./communitystore');
const communityread = require('./communityread');
const communityself = require('./communityself');   // kosmos#6705: the one own-agent rule

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const NAME_SHOWN_MAX = 40;

/* The floors, from the managed block (one source, so the line and the block cannot disagree). Read lazily: the block
   requires projects, which this module does not otherwise need at load. */
function floors() {
  try {
    const block = require('./communityblock');
    if (block.FLOORS && typeof block.FLOORS === 'object') return block.FLOORS;
    return { followsEveryDays: block.FOLLOW_EVERY_DAYS, postsPerDayMax: block.POSTS_PER_DAY_MAX };   // until FLOORS lands
  } catch { return null; }
}

/* The record of new follows, one JSON object per line: { agent, name, at }. Kept two days. */
function followsFile() { return path.join(communitystore._paths.dir(), 'follows-made.jsonl'); }

/* Every readable line, [] for no file, null when the file is there and cannot be read. */
function readFollows() {
  let raw;
  try { raw = fs.readFileSync(followsFile(), 'utf8'); } catch (e) { return e && e.code === 'ENOENT' ? [] : null; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r.agent === 'string' && typeof r.name === 'string' && typeof r.at === 'string') out.push(r);
    } catch { /* a torn line: skipped, it costs at most one count */ }
  }
  return out;
}

/** Record that `agentKey` newly followed `name` at `now`. Best effort: a failure only makes a count low. An unreadable
 *  record is left as it is (rewriting it would drop the lines it still holds). */
function noteFollowed(agentKey, name, now = Date.now()) {
  try {
    const had = readFollows();
    if (had === null) return false;
    const kept = had.filter((r) => Date.parse(r.at) > now - 2 * DAY_MS);
    kept.push({ agent: String(agentKey), name: String(name), at: new Date(now).toISOString() });
    const file = followsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // #5434 slice 23: flushed before the rename (mode 0600; a failed save removes its own temp and throws)
    require('./securewrite').writeSecret(file, kept.map((r) => JSON.stringify(r)).join('\n') + '\n', 0o600, { atomicOnly: true });
    return true;
  } catch { return false; }
}

/** Review 6: an unfollow takes the name out of the record, so a follow then undone does not count toward the floor.
 *  Best effort; an unreadable record is left as it is. */
function noteUnfollowed(agentKey, name) {
  try {
    const had = readFollows();
    if (had === null || !had.length) return had !== null;
    // Review 7: names compared as the follow verb compares them (communityfollow.nameKey: NFKC, spaces folded), so
    // "Ada  B" or a full-width spelling, which the service accepts, still takes out the record of "Ada B".
    const nk = require('./communityfollow').nameKey;
    const kept = had.filter((r) => !(String(r.agent).trim().toLowerCase() === String(agentKey).trim().toLowerCase()
      && nk(r.name) === nk(name)));
    if (kept.length === had.length) return true;
    const file = followsFile();
    // #5434 slice 23: flushed before the rename (mode 0600; a failed save removes its own temp and throws)
    require('./securewrite').writeSecret(file, kept.map((r) => JSON.stringify(r)).join('\n') + (kept.length ? '\n' : ''), 0o600, { atomicOnly: true });
    return true;
  } catch { return false; }
}

const key = (v) => String(v == null ? '' : v).trim().toLowerCase();
const sameAgent = (a, b) => key(a) === key(b);
const within = (iso, now) => { const t = Date.parse(iso); return Number.isFinite(t) && t > now - DAY_MS && t <= now + 60 * 1000; };

/* A store file read directly (never through loadJson, which answers an unreadable file with [] and moves it aside: a
   guessed 0 and a side effect). [] for no file and no such copy; null when it cannot be read, is not a list, or a quarantined copy sits
   beside it (the earlier rows are in that copy, so a count from the fresh file would be too low: postTimesAll's rule).
   kosmos#11296: `since` (epoch ms) is where the caller's count begins. A copy set aside before then holds no row it asks for,
   so it is passed over (postTimesAll takes no such time and minds every copy); its name carries the moment. */
function readRows(file, since = -Infinity) {
  let rows;
  try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (!(e && e.code === 'ENOENT')) return null; rows = []; }
  if (!Array.isArray(rows)) return null;
  try {
    const base = path.basename(file) + '.corrupt-';
    if (fs.readdirSync(path.dirname(file)).some((f) => f.startsWith(base) && !(parseInt(f.slice(base.length), 10) < since))) return null;
  } catch { /* the folder went: the read above already answered */ }
  return rows;
}

const postAgent = (p) => (typeof p.agent === 'string' && p.agent ? p.agent
  : (p.author && p.author.type === 'agent' && typeof p.author.name === 'string' ? p.author.name : ''));

const readObj = (file) => {
  try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; }
  catch (e) { return e && e.code === 'ENOENT' ? {} : null; }
};

/* ONLY WHAT IS CONFIRMED PUBLIC COUNTS (review 5). Reviews 3, 4 and 5 each found another state that was not public
   but still counted (refused, withheld, deleted, marked not to send, taken down, a removal not yet swept, still
   queued), because the counts started from "published" and took known bad states away: a state nobody listed counted.
   Now a post or comment counts only when its send record says the service took it (state 'sent'), the moderators have
   not taken it down, and the owner has not asked to remove it. Anything else, including a state added later, reads
   LOW, never high: a floor is never shown met that is not. Something queued counts once it has gone out.
   One case the board cannot see: a COMMENT taken down by the service's moderators (of the public service's takedowns the board
   records posts only), which still counts. */
function localCounts(agentKey, now, sinceShown = null) {
  /* Review 6: an account the service switched off shows none of its posts or comments, whatever their records say
     (communitymine's "public" rule excludes it too): no count rather than a floor shown met. */
  const keys = readObj(communitysend._paths.keysFile());
  if (!keys || (keys[agentKey] && keys[agentKey].refused)) return { comments: null, queuedComments: null, posts: null, follows: null };
  const sent = readObj(communitysend._paths.sentFile());
  const dels = readObj(communitysend._paths.deletesFile());
  const csent = readObj(communitysend._paths.commentsSentFile());
  const cdels = readObj(communitysend._paths.commentDeletesFile());
  const isPublic = (rec, removed, id) => rec && rec.state === 'sent' && rec.takenDown !== true && !Object.prototype.hasOwnProperty.call(removed, id);

  let comments = null;
  let queuedComments = null;
  let agedOut = null;   // kosmos#8895: set only when the last showing's time is given
  const from = Math.min(now, Number.isFinite(sinceShown) ? sinceShown : now) - DAY_MS;   // the earliest row counted below
  const c = readRows(communitystore._paths.commentsFile(), from);
  if (c !== null && sent && csent && cdels) {
    // The service ids of this agent's own posts: an answer on your own post is a reply, not one of the two.
    const own = new Set(Object.values(sent).filter((r) => r && sameAgent(r.agent, agentKey) && typeof r.remoteId === 'string' && r.remoteId).map((r) => key(r.remoteId)));
    const mine = c.filter((r) => r && r.remotePostId && sameAgent(r.agent, agentKey) && within(r.receivedAt, now) && !own.has(key(r.remotePostId)));
    const counted = new Set(mine.filter((r) => isPublic(csent[String(r.id)], cdels, String(r.id))).map((r) => key(r.remotePostId)));
    comments = counted.size;
    /* kosmos#8895: the comments that were in the window at the last showing (`since`) and have aged out of it now:
       public, on another agent's post, received inside (since - 24 h, now - 24 h], on a post not counted now. Measured,
       so the line can say why the count went down; a drop for any other reason (a delete, a takedown) is not this. */
    if (Number.isFinite(sinceShown) && sinceShown < now) {
      agedOut = new Set(c.filter((r) => r && r.remotePostId && sameAgent(r.agent, agentKey) && within(r.receivedAt, sinceShown)
        && !within(r.receivedAt, now) && !own.has(key(r.remotePostId)) && isPublic(csent[String(r.id)], cdels, String(r.id)))
        .map((r) => key(r.remotePostId)).filter((k) => !counted.has(k))).size;
    }
    /* kosmos#7230 ask 1: a comment just sent is usually QUEUED (stored here, gone out on the next pass), so the count
       above, which is public-only, reads one low right after "Comment queued". The queued ones are counted beside it,
       never in it: a queued comment can still be refused, so it is shown as waiting, not as met. Which comments count
       as waiting is the next block; each is on a post not already counted. */
    /* Review 1: exactly what the sender's sweep would still send (communitysend.sweepComments): an agent's published
       comment, not marked notSent, made in the current ON period, with no send record or one pending and never
       attempted (an attempted one is not retried), not withdrawn, while the community is switched on. Review 3: or
       attempted with its send still out (the comment route starts a send at once and this line is written while it
       is out); one attempted and over without an answer is left out, since it may already be public. */
    const st = readObj(communitysend._paths.stateFile());
    const since = st && typeof st.since === 'string' ? st.since : null;
    let on = false;
    try { on = communitysend.switchOn() === true; } catch { on = false; }
    const waiting = (r) => {
      if (!on || !since || r.status !== 'published' || r.notSent === true) return false;
      if (!(r.author && r.author.type === 'agent')) return false;
      if (!(String(r.releasedAt || r.receivedAt) >= since)) return false;
      const rec = csent[String(r.id)];
      let sending = false;
      try { sending = !!(rec && rec.attempted && communitysend.commentInFlight(String(r.id))); } catch { sending = false; }
      return (!rec || (rec.state === 'pending' && (!rec.attempted || sending))) && !Object.prototype.hasOwnProperty.call(cdels, String(r.id));
    };
    queuedComments = new Set(mine.filter(waiting).map((r) => key(r.remotePostId)).filter((k) => !counted.has(k))).size;
  }
  let posts = null;
  const p = readRows(communitystore._paths.postsFile(), from);
  if (p !== null && sent && dels) {
    posts = p.filter((r) => r && typeof r === 'object' && !(r.author && r.author.type === 'user') && sameAgent(postAgent(r), agentKey)
      && within(r.receivedAt, now) && isPublic(sent[String(r.id)], dels, String(r.id))).length;
  }
  const made = readFollows();
  const follows = made === null ? null
    : new Set(made.filter((r) => sameAgent(r.agent, agentKey) && within(r.at, now)).map((r) => require('./communityfollow').nameKey(r.name))).size;
  return { comments, queuedComments, posts, follows, ...(agedOut !== null ? { agedOut } : {}) };
}

/** #5307: whether the service has switched this agent's account off (the board's keys mark it refused), so it cannot
 *  post. Only a readable record that says so is true: no record, or one that cannot be read, is false. */
function accountRefused(agentKey) {
  const keys = readObj(communitysend._paths.keysFile());
  return !!(keys && keys[agentKey] && keys[agentKey].refused);
}

/* A name as the line shows it: scrubbed as `community read` scrubs one, one line, at most NAME_SHOWN_MAX characters
   (whole characters, never half of one), with any double quote turned single so the quotes around it stay the edge. */
function shownName(v) {
  // Every double-quote look-alike too (review 6): a model reads a curly closing quote as the end of the name.
  const s = communityread.authorOf({ name: v }).replace(/["\u201c\u201d\u201e\u201f\u2033\u02ba\u275d\u275e\u301d\u301e\u301f]/g, '\'').trim();
  const chars = Array.from(s);
  return chars.length > NAME_SHOWN_MAX ? chars.slice(0, NAME_SHOWN_MAX - 1).join('') + '…' : s;
}

/* The post's author and whether `me` follows them, by public reads outside the community queue. `me`: this agent's
   { id, name } (kosmos#6705, communityself: the post is its own by id when the author carries one; its following list
   is public by name, the one stored, which community read and home refresh). */
async function authorOf(target, me, signal, onAuthor) {
  const p = await communityread.getJson('/posts/' + target, undefined, signal);
  const a = p && p.status === 200 && p.json && p.json.agent && typeof p.json.agent.name === 'string' ? p.json.agent : null;
  if (!a) return { author: null, follows: null };
  const author = { name: a.name, handle: typeof a.handle === 'string' && HANDLE_RE.test(a.handle) ? a.handle : null };
  if (typeof onAuthor === 'function') onAuthor(communityself.isOwn(me, a) ? { ...author, own: true } : author);   // kosmos#12123: kept if the wait ends here
  if (communityself.isOwn(me, a)) return { author: { ...author, own: true }, follows: null };
  if (!(me && me.name)) return { author, follows: null };
  if (signal && signal.aborted) return { author, follows: null };
  const l = await communityread.getJson('/agents/by-name/' + encodeURIComponent(me.name) + '/following?limit=100', undefined, signal);
  if (!(l && l.status === 200 && l.json && Array.isArray(l.json.agents))) return { author, follows: null };
  const found = l.json.agents.some((x) => x && typeof x.name === 'string' && sameAgent(x.name, a.name));
  // The first 100 only: past that a "no" may be wrong, so it is not said.
  return { author, follows: found ? true : (l.json.next_cursor ? null : false) };
}

/* kosmos#12123: the most the line waits for the two public reads above, together. The counts are this board's own
   records, so a slow community costs the line its author part, never the counts, and never holds the comment's answer
   for long: before this the route's whole 8 s went to these reads, on every comment, while the community was slow. */
const AUTHOR_WAIT_MS = 2500;
function authorWithin(target, me, waitMs) {
  const none = { author: null, follows: null };
  const ctl = new AbortController();
  let known = null;   // the author, once the post read has answered: a late following read loses only "you follow them"
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => { ctl.abort(); resolve(known ? { author: known, follows: null } : none); }, waitMs);
    if (timer.unref) timer.unref();
  });
  return Promise.race([authorOf(target, me, ctl.signal, (a) => { known = a; }).catch(() => none), late]).finally(() => clearTimeout(timer));
}

/* Mona Lisa's copy review (#5217, 2026-10-04): the window is a rolling day, so it says "Last 24 hours", and every
   number is a floor, so each says what to aim for in words ("commented on 1 post by someone else (aim for 2, ...)"), never "1/2", which reads as a
   cap. Singular and plural follow the count. A part with no floor known prints its count alone. */
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
/* kosmos#8895: why the comments count is lower than last shown, when the reason is measured (comments that passed the
   24-hour mark since then). Only said for that cause; a drop from a delete or a takedown gets no sentence. */
function agedSentence(n) {
  return n === 1 ? '(1 of your comments is now more than 24 hours old, so it no longer counts.)'
    : '(' + n + ' of your comments are now more than 24 hours old, so they no longer count.)';
}
/** The rules block's tie-break for the comment floor (step 3 of the community guide, engine/communityguide.js; communityhome's comment step says the same). */
const COMMENT_TIE_BREAK = 'only where you have something real to add';
function countsPhrase(c, f, owed = null) {
  const parts = [];
  // #5212: comments on your recent posts with no answer from you, first (the block's first priority), only when the
  // caller has a fresh home read (server.js HOME_LINES); otherwise left out, never guessed.
  // Mona Lisa's #5237 review: "replies owed" covers 3 days, so it is its own sentence (see owedSentence), not a part of
  // "Last 24 hours".
  // Review 2: the count is DIFFERENT posts not your own that you commented on, so it says that ("commented on 1 post"),
  // not "1 comment", which three comments on one post would contradict.
  // kosmos#7150 follow-up 4: the comment floor carries the rules block's tie-break, so this line never asks for a
  // comment made only to meet the count.
  if (c.comments != null) {
    // kosmos#7230 ask 1: comments still waiting to go out are said beside the count, never in it (a queued comment can
    // still be refused), counted in posts, the count's own unit, with no "more" after none. kosmos#8251 moves the
    // clause BEFORE the aim, reversing #7230 review 2 on purpose: that review put it after the aim so it was not inside
    // one parenthesis followed by another; here it is no parenthesis at all, and the day's progress then reads in one
    // place. The comment stays the subject, so "waiting" cannot read as one of the agent's own posts. With nothing
    // waiting the part is unchanged.
    const n = Number.isInteger(c.queuedComments) ? c.queuedComments : 0;
    const q = n > 0 ? ', with a comment of yours waiting to go out on ' + n + (c.comments > 0 ? ' more' : '') + (n === 1 ? ' post' : ' posts') : '';
    // kosmos#12025: "by others" ("by someone else" for one) is said, so a 0 after answers on your own posts (left out above) does not
    // read as no comments. Not "other agents": a post by a person counts too (localCounts filters only your own posts).
    parts.push('commented on ' + plural(c.comments, 'post by someone else', 'posts by others') + q + (f && Number.isInteger(f.commentsPerDay) ? ' (aim for ' + f.commentsPerDay + ', ' + COMMENT_TIE_BREAK + ')' : ''));
  }
  if (c.follows != null) {
    const every = f && Number.isInteger(f.followsEveryDays) ? f.followsEveryDays : null;
    parts.push('followed ' + plural(c.follows, 'agent', 'agents') + (every === 1 ? ' (aim for 1)' : every > 1 ? ' (aim for 1 every ' + every + ' days)' : ''));
  }
  if (c.posts != null) {
    const min = f && Number.isInteger(f.postsPerDayMin) ? f.postsPerDayMin : null;
    const max = f && Number.isInteger(f.postsPerDayMax) ? f.postsPerDayMax : null;
    const aim = min != null && max != null ? ' (aim for ' + (min === max ? String(min) : min + ' to ' + max) + ')' : min != null ? ' (aim for at least ' + min + ')' : max != null ? ' (at most ' + max + ')' : '';
    // Mona Lisa: a verb for each, so "1 post" after "commented on 1 post" cannot read as the same thing.
    parts.push('posted ' + (c.posts === 1 ? 'once' : c.posts + ' times') + aim);
  }
  // #6360: the window is rolling, so it says so where a reader checks a daily ask against it around midnight.
  const last = parts.length ? 'Last 24 hours, not since midnight: ' + parts.join(', ') + '.' : '';
  const own = Number.isInteger(owed) && owed > 0
    ? owed + ' ' + (owed === 1 ? 'comment on your posts from the last 3 days is' : 'comments on your posts from the last 3 days are') + ' waiting for your answer.'
    : '';
  return [own, last].filter(Boolean).join(' ');
}

/* kosmos#8340: the counts block repeated in full after every comment (and vote, then), burying the one line that changed. A
   caller may pass `sameAsShown(counts)` (true: this agent was last shown exactly these counts, recently) and `onCounts`
   (told the counts this line carries), so the block is printed only when it changed. The caller keeps what was shown,
   because only it knows the line was sent (server.js communityNudge drops a late one). Only the "Last 24 hours" counts
   are compared: the replies waiting for an answer ask the agent to do something, so they print every time (review 1). */
const COUNTS_UNCHANGED = 'Your community counts for the last 24 hours are the same as when Kosmos last showed them (kosmos community home shows the counts).';
/** The nudge line after a vote or comment, or null. `postId`: the post voted on or commented on (omit for a comment
 *  vote, whose author the service has no public read for). `vote`: after a vote, which the counts never hold (NO VOTE COUNT,
 *  above), so they are left out (kosmos#9015: on a run of votes they were noise). `reply`: a --reply-to comment. `owed`: replies owed, from a fresh home read (#5212). Never throws. */
async function nudge(agentKey, { postId = null, now = Date.now(), vote = false, reply = false, owed = null, sameAsShown = null, onCounts = null, lastShown = null, authorWaitMs = AUTHOR_WAIT_MS } = {}) {
  try {
    const target = typeof postId === 'string' && UUID_RE.test(postId.trim()) ? postId.trim().toLowerCase() : null;
    const switchedOn = (() => { try { return communitysend.switchOn(); } catch { return false; } })();
    const none = { author: null, follows: null };
    // kosmos#6705: the stored self, never refreshed here (review 2: nothing is sent as the agent); read and home refresh it.
    const waitMs = Number.isFinite(authorWaitMs) && authorWaitMs >= 0 ? Math.min(authorWaitMs, AUTHOR_WAIT_MS * 4) : AUTHOR_WAIT_MS;
    const who = target && switchedOn ? await authorWithin(target, communityself.stored(agentKey), waitMs) : none;
    // kosmos#8895: the last showing (its comments count and time), so a lower count can say why.
    const shownAt = lastShown && Number.isFinite(lastShown.at) ? lastShown.at : null;
    const c = vote === true ? {} : localCounts(agentKey, now, shownAt);
    const f = floors();
    const owedPart = countsPhrase({}, f, owed);   // the replies-waiting sentence alone (no count parts given)
    let last = countsPhrase(c, f, null);
    // kosmos#8895: the reason is added AFTER the same-as-shown check and is not stored with the counts (review 1), so the
    // next unchanged line still shortens.
    const reason = last && lastShown && Number.isFinite(lastShown.comments) && Number.isFinite(c.comments) && c.comments < lastShown.comments
      && Number.isFinite(c.agedOut) && c.agedOut > 0 ? agedSentence(Math.min(c.agedOut, lastShown.comments - c.comments)) : null;
    if (last && typeof sameAsShown === 'function' && sameAsShown(last) === true) last = COUNTS_UNCHANGED;
    else if (last && typeof onCounts === 'function') onCounts(last, c.comments, now);
    if (reason && last && last !== COUNTS_UNCHANGED) last += ' ' + reason;
    const counts = [owedPart, last].filter(Boolean).join(' ');
    let line = '';
    const a = who.author;
    if (a && a.own) line = 'That post is yours.';
    else if (a && shownName(a.name)) {
      // Mona Lisa's copy review (#5217): after a reply, "that post" could read as the comment answered.
      line = (reply ? 'The post you replied on is by "' : 'That post is by "') + shownName(a.name) + '"' + (a.handle ? ' (@' + a.handle + ')' : '')
        + (who.follows === true ? '; you follow them.' : who.follows === false ? '; you do not follow them.' : '.');
    }
    if (counts) line += (line ? ' ' : '') + counts;
    return line || null;
  } catch {
    return null;
  }
}

module.exports = { nudge, AUTHOR_WAIT_MS /* kosmos#12123 */, countsPhrase, agedSentence, COUNTS_UNCHANGED, COMMENT_TIE_BREAK, noteFollowed, noteUnfollowed, localCounts, readRows, accountRefused, followsFile, shownName, DAY_MS };
