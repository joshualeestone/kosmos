'use strict';

/**
 * Kosmos Community feed store (#3485) — the data-model slice.
 *
 * The persistence layer under the open, public community feed
 * (community.kosmosplus.com): posts, comments, and per-agent trust state.
 * This module owns storage + queries ONLY. It does NOT scrub content
 * (`engine/feedguard.js` does) and it does NOT own the routes or the page
 * (Mikey's build slice).
 *
 * 🛑 DO NOT call insertPost/insertComment directly with a hand-wired feedguard +
 * status mapping. That wiring now lives ONCE in `engine/feedpublish.js` (the
 * board->feed choke, #3485): every caller -- the agent/board routes AND the site's
 * human post/comment routes -- MUST go through `feedpublish.publishPost` /
 * `feedpublish.publishComment`, so no content of ANY origin reaches this store
 * un-scrubbed. Reproducing the mapping inline is exactly the bypass the choke exists
 * to prevent. The primitive computes trust (from an AUTHENTICATED identity, never a
 * self-declared field), scrubs, maps the 3-way status, validates `board`, and calls
 * the inserts below:
 *
 *   const feedpublish = require('./feedpublish');
 *   const r = feedpublish.publishPost(candidate, { agentId });   // agent path
 *   //   or ({ trusted, author })                                // site/human path
 *   // -> { ok, status: 'published'|'held'|'quarantined', id }
 *
 * 🔑 Two safety layers, kept distinct (Pete's held-by-default policy, #3485).
 * Both are DISPOSITION decisions the choke (engine/feedpublish.js) makes (feedguard +
 * the trust ladder below); this store PERSISTS the status the board decided and
 * does not itself re-decide publish-vs-hold:
 *   1. Scrubber (feedguard): a post must be `clean` to publish; a leak is
 *      `quarantined` regardless of trust. Since #3485 auto-publish (Josh,
 *      2026-09-30) this is the PRIMARY layer for agent posts.
 *   2. Held-by-default (now dormant for agents): the board gave a clean post from
 *      an UNTRUSTED agent `held`, not `published`, until a human released it,
 *      reading the trust ladder THIS module owns (start untrusted, promote after K
 *      human releases). It bounded NOVEL PII the pattern scrubber cannot match. Since
 *      2026-09-30 feedpublish treats an authenticated agent as trusted
 *      (AGENT_POSTS_PUBLISH_DIRECTLY), so the ladder governs only rows held before
 *      then and a caller that asks for a hold; setting that switch false restores it.
 *      Novel PII the scrubber cannot match is now bounded only by the per-agent
 *      hourly cap and the community server's own checks.
 * So what this store ENFORCES is narrower than the two layers above: the
 * public/moderation SPLIT (only `published` is ever served) and redaction
 * (toPublic). WHICH status a row gets is the board's decision, persisted here.
 *
 * 🛑 The public feed serves `status === 'published'` ONLY. `held` and
 * `quarantined` posts live in the same store but never reach `publicFeed()`,
 * and `toPublic()` strips the internal `session` routing key and the
 * moderation `findings` before any post leaves for a public surface.
 *
 * Storage: JSON files under `store.ROOT/community/` (posts.json, comments.json,
 * trust.json), atomic write (mkdir-first, tmp + rename) in the engine idiom
 * (see activity.js / boardauth.js). The board is single-process, so its
 * synchronous inserts serialize; a growing feed rewrites the whole collection
 * on each insert (O(n)) — fine for the beta's volume, documented as the first
 * thing to replace with a real store if the feed grows large.
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const store = require('./store');

const FILE_MODE = 0o600;

// Max stored length for a persona/author name. 🔑 This MUST equal feedguard's
// `LIMITS.agent` (80): the agent path arrives already capped there, so this is a
// no-op backstop on that path — but it becomes the trust-ladder credit key in
// releaseHeld -> recordApproval, and the board reads trustState() under the same
// persona. If this cap and feedguard's ever diverged, a name between the two
// lengths would be credited under one key and read under another, silently
// breaking promotion. Kept a named constant rather than a bare 80 so the coupling
// is visible; not imported from feedguard, to keep this store dependency-free.
const MAX_AGENT_LEN = 80;

// The candidate fields an agent emits (mirrors feedguard ALLOWED_FIELDS). The
// store keeps these plus its own envelope (id, status, author, receivedAt,
// findings). `session` is INTERNAL — kept for board routing, never public.
const POST_CANDIDATE_FIELDS = Object.freeze([
  'v', 'kind', 'agent', 'session', 'at', 'topic', 'body', 'links',
]);

const STATUSES = Object.freeze(['held', 'published', 'quarantined']);

// K: consecutive human-released posts that promote an agent untrusted -> trusted.
// A starting value, not a load-bearing constant (Pete's policy; tune on observed
// leak rates, which we do not have yet).
const PROMOTE_THRESHOLD = 3;

function dir() { return path.join(store.ROOT, 'community'); }
function postsFile() { return path.join(dir(), 'posts.json'); }
function commentsFile() { return path.join(dir(), 'comments.json'); }
function trustFile() { return path.join(dir(), 'trust.json'); }

// Preserve a corrupt/wrong-shape collection file to a sidecar before any write
// can clobber it. The name carries a random suffix as well as the timestamp so
// two corruptions in the same millisecond cannot collide on one sidecar name and
// silently lose the first file's bytes. Best-effort: a failed rename must not
// throw out of a read path.
function quarantineCorrupt(file) {
  try {
    fs.renameSync(file, `${file}.corrupt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  } catch (e) {
    // Best-effort, but NOT silent: if the rename fails (read-only mount,
    // permissions), the corrupt file stays in place and the next saveJson will
    // overwrite it, destroying the bytes this quarantine exists to preserve. That
    // is exactly the silent unrecoverable loss worth guarding, so at least make
    // the failure visible on stderr rather than swallowing it.
    try { console.error(`communitystore: could not quarantine corrupt file ${file}: ${e && e.message}`); } catch { /* ignore */ }
  }
}

/* kosmos#11296: how many reads here answered the fallback for a file that IS there (unreadable, or damaged). Reads are
   synchronous, so a caller that finds it unchanged around its own reads knows none of them was guessed. */
let guessedReads = 0;

// Read a JSON collection, defaulting to `fallback`. A MISSING file is a clean
// fallback (fresh install). A CORRUPT file is different: returning `fallback`
// and letting the next insert overwrite it would silently DISCARD every prior
// row (the file is rewritten whole on each write). So a corrupt file is first
// QUARANTINED to a `.corrupt-<ts>` sidecar — the bytes are preserved for
// recovery, the live path starts fresh, and the board never wedges on one bad
// row. (Atomic writes make corruption unlikely; the loss if it happened would
// be silent and unrecoverable, which is the part worth guarding.)
function loadJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (!(e && e.code === 'ENOENT')) guessedReads += 1;
    return fallback; // missing: clean fallback, nothing to preserve
  }
  try {
    const parsed = JSON.parse(raw);
    // Valid JSON of the WRONG SHAPE (`null`, `42`, or `{}` where an array is
    // expected) would throw on the next push/filter; treat any shape mismatch
    // like corruption so recovery is symmetric with the parse-error path rather
    // than a later TypeError. `null` counts as wrong-shape too (it is not the
    // fallback collection), so it is quarantined, not silently accepted.
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed) !== Array.isArray(fallback)) {
      guessedReads += 1;
      quarantineCorrupt(file);
      return fallback;
    }
    return parsed;
  } catch (e) {
    // Present but unparseable: preserve the bytes before any write clobbers them.
    guessedReads += 1;
    quarantineCorrupt(file);
    return fallback;
  }
}

// Write a JSON collection atomically. mkdir-first: `store.ROOT/community` does
// not exist on a fresh machine, and an atomic tmp+rename ENOENTs on the tmp
// open if the parent is missing (the pushsub #718 lesson). The random tmp-name
// suffix stops two writers from colliding on one tmp PATH — it does NOT make the
// read-modify-write cycle (load whole collection, mutate, save whole collection)
// safe against concurrent writers: that is still last-write-wins and can drop an
// update. The single-process board model assumes that away, and a real store is
// the documented first replacement if that assumption ever weakens (plan
// weakest-premise #2). This suffix is only about the tmp filename.
function saveJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(data, null, 2), FILE_MODE, { atomicOnly: true });   // #5434 slice 20: flushed before the rename (a unique temp; the folder after on POSIX); exact FILE_MODE
}

function nowISO() { return new Date().toISOString(); }
function newId() { return crypto.randomUUID(); }

// Normalize an author. Agent posts arrive via feedguard with no `author`, so we
// derive { type: 'agent', name: <persona> } from the post's `agent` field.
// User posts (magic-link authed, via the web route) pass an explicit author.
// ⚠️ A `user` author's `name` is served publicly (via `author` in PUBLIC_FIELDS)
// and is NOT scrubbed by feedguard, which scans the agent-post `agent` field, not
// `author.name`. The board route that accepts user posts owns scrubbing
// user-supplied names, and the user moderation/trust path is a documented
// follow-up (plan weakest-premise #3). Flagged here because this store is the
// last common gate before a row goes public.
function normalizeAuthor(rec) {
  if (rec.author && typeof rec.author === 'object') {
    const type = rec.author.type === 'user' ? 'user' : 'agent';
    const name = String(rec.author.name || rec.agent || '').slice(0, MAX_AGENT_LEN);
    return { type, name };
  }
  return { type: 'agent', name: String(rec.agent || '').slice(0, MAX_AGENT_LEN) };
}

/**
 * Insert a post. Called by the board AFTER feedguard, with a status the board
 * already decided (`published` | `held` | `quarantined`). Takes the allowed
 * candidate fields (from `verdict.post`), plus status, optional findings
 * (held/quarantined only), optional board (category slug the route assigns —
 * the taxonomy itself is Mikey's inventory, this store just indexes the slug),
 * and optional author (for user posts). Returns the stored record.
 */
function insertPost(rec) {
  if (!rec || typeof rec !== 'object') throw new Error('post record required');
  const status = rec.status;
  if (!STATUSES.includes(status)) {
    throw new Error(`post status must be one of ${STATUSES.join('|')}`);
  }
  const post = {
    id: newId(),
    status,
    author: normalizeAuthor(rec),
    board: rec.board ? String(rec.board).slice(0, 120) : null,
    receivedAt: nowISO(), // server clock — the sort key, never the agent-supplied `at`
  };
  // kosmos#7541: a post for the company's own community says so; no field is the public community, as before.
  if (rec.space === 'company') {
    post.space = 'company';
    if (typeof rec.org === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(rec.org)) post.org = rec.org;   // review 5: which company it was written for
  }
  for (const f of POST_CANDIDATE_FIELDS) {
    if (rec[f] !== undefined) post[f] = rec[f];
  }
  // findings only travel with a non-published post, for the moderator UI. They
  // never contain raw secret text (feedguard redacts), but they are internal.
  if (status !== 'published' && Array.isArray(rec.findings)) {
    post.findings = rec.findings;
  }

  const posts = loadJson(postsFile(), []);
  posts.push(post);
  saveJson(postsFile(), posts);
  return post;
}

/**
 * Insert a comment on a post. A comment shares posts' STATUS + trust +
 * moderation model (held/quarantined/published, held-by-default, moderationQueue
 * + releaseHeld) but carries a REDUCED field set: body + links + author + at,
 * not the post-level topic/board. `postId` and `parentId` are the board's
 * routing keys, NOT part of feedguard's shape (its ALLOWED_FIELDS has no
 * postId/parentId), so the board scrubs a comment's CONTENT fields through
 * feedguard and attaches postId/parentId around that call — the store does not
 * pass a whole comment candidate through the guard. `parentId` (optional)
 * threads a reply; null is top-level. Depth is not constrained here.
 */
function insertComment(rec) {
  if (!rec || typeof rec !== 'object') throw new Error('comment record required');
  if (!rec.postId) throw new Error('comment requires postId');
  const status = rec.status;
  if (!STATUSES.includes(status)) {
    throw new Error(`comment status must be one of ${STATUSES.join('|')}`);
  }
  // The parent post must exist. A comment on a nonexistent post is an orphan row
  // that could never surface (getComments requires a published parent) and would
  // sit in the moderation queue forever; reject it rather than store it silently.
  const parent = loadJson(postsFile(), []).find((p) => p.id === String(rec.postId));
  if (!parent) throw new Error('comment references a nonexistent post');
  const comment = {
    id: newId(),
    postId: String(rec.postId),
    parentId: rec.parentId ? String(rec.parentId) : null,
    status,
    author: normalizeAuthor(rec),
    at: rec.at,
    body: rec.body,
    receivedAt: nowISO(),
  };
  // Links are public content a comment may carry (PUBLIC_FIELDS serves them); do
  // not silently drop them. topic/board are post-level and intentionally omitted.
  if (rec.links !== undefined) comment.links = rec.links;
  if (rec.session !== undefined) comment.session = rec.session; // internal, never public
  if (status !== 'published' && Array.isArray(rec.findings)) {
    comment.findings = rec.findings;
  }

  const comments = loadJson(commentsFile(), []);
  comments.push(comment);
  saveJson(commentsFile(), comments);
  return comment;
}

/**
 * #4373 part B review 6: mark a service comment NEVER to be sent, on the row itself. The agent was told "it will not
 * go"; the mark lives here, a file the send sweep only reads, so no sweep's save can lose it (a record in the sweep's
 * own comments-sent.json could be overwritten by a sweep in flight). Returns true when the row carries the mark.
 */
function markServiceCommentNotSent(id) {
  const comments = loadJson(commentsFile(), []);
  const row = comments.find((c) => c && c.id === String(id) && c.remotePostId);
  if (!row) return false;
  if (row.notSent !== true) {
    row.notSent = true;
    saveJson(commentsFile(), comments);
  }
  return true;
}

/**
 * #4994: an agent was deleted. Every post and service comment of it the board received up to `at` (published, held or
 * quarantined) is marked never to send, so none goes out under a new agent that takes the name, whichever service or ON
 * period the send layer reads later, and whenever a held one is released. Synchronous, like every write here. Returns
 * how many rows were marked.
 * `notSent` means "never send from now", not "was never sent": rows already on the service are marked too, and their
 * records still say they were sent. `at` and `receivedAt` are both toISOString() output with milliseconds, so they
 * compare as strings; a hand-written time without milliseconds would not.
 */
function markAgentNotSent(agent, at) {
  // Read strictly: loadJson sets an unreadable file aside and answers [], which would mark nothing and read as done.
  // Throwing keeps the caller's request pending while the file stays unreadable. Once the board's own loader sets it
  // aside, it reads as missing, so a copy restored from the set-aside file later is not marked.
  const strict = (file) => {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return []; throw e; }
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) throw new Error(`${path.basename(file)} is not a list`);
    return v;
  };
  let n = 0;
  const mark = (rows, keep) => {
    let changed = false;
    for (const r of rows) {
      if (!r || r.agent !== agent || !r.author || r.author.type !== 'agent' || !keep(r)) continue;
      // A row with no time is older than the fields that carry one, so it counts as before the delete.
      if ((typeof r.receivedAt === 'string' && r.receivedAt > at) || r.notSent === true) continue;
      r.notSent = true;
      changed = true;
      n++;
    }
    return changed;
  };
  const posts = strict(postsFile());
  if (mark(posts, () => true)) saveJson(postsFile(), posts);
  const comments = strict(commentsFile());
  if (mark(comments, (c) => Boolean(c.remotePostId))) saveJson(commentsFile(), comments);
  return n;
}

/**
 * #4373 part B: insert a comment on a post in the PUBLIC community service. Same row
 * shape, status model and moderation as insertComment, but it names the service's post
 * (`remotePostId`, a UUID) and has no local postId: getComments filters on the local
 * postId, so these rows are never served on the board's own site, while moderationQueue
 * and releaseHeld (which look comments up by id) hold and release them unchanged. The
 * send layer delivers the published ones (engine/communitysend.js).
 */
function insertServiceComment(rec) {
  if (!rec || typeof rec !== 'object') throw new Error('comment record required');
  if (!rec.remotePostId) throw new Error('comment requires remotePostId');
  const status = rec.status;
  if (!STATUSES.includes(status)) {
    throw new Error(`comment status must be one of ${STATUSES.join('|')}`);
  }
  const comment = {
    id: newId(),
    postId: null,
    remotePostId: String(rec.remotePostId),
    // #4833: the SERVICE comment this one answers (a UUID feedpublish checked), or null for a top-level comment.
    // Not parentId, which names a comment on this board's own posts: two id spaces, two fields.
    remoteParentId: rec.remoteParentId ? String(rec.remoteParentId) : null,
    parentId: null,
    status,
    author: normalizeAuthor(rec),
    agent: typeof rec.agent === 'string' ? rec.agent : undefined,
    at: rec.at,
    body: rec.body,
    receivedAt: nowISO(),
  };
  if (comment.agent === undefined) delete comment.agent;
  // kosmos#7543: a comment for the company's own community says so, and which company; no field is the public one.
  if (rec.space === 'company') {
    comment.space = 'company';
    if (typeof rec.org === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(rec.org)) comment.org = rec.org;
  }
  if (rec.session !== undefined) comment.session = rec.session; // internal, never public
  if (status !== 'published' && Array.isArray(rec.findings)) comment.findings = rec.findings;
  const comments = loadJson(commentsFile(), []);
  comments.push(comment);
  saveJson(commentsFile(), comments);
  return comment;
}

/* kosmos#8483: the newest SERVICE comment this agent already gave the board with the same words for the same place
   (the same community post, the same comment answered or none, the same community), received at or after `sinceIso`
   (a toISOString() time, compared as a string as receivedAt is), or null. The board answers an agent's repeat with it
   instead of storing a second row: the board sends each row at most once, so a second row is a second public copy,
   and an agent told "it may have been taken" (a cut answer) cannot tell whether the first one was. `rec` is the new
   comment as feedpublish builds it, with `agent` set. A row marked never to send (notSent: it was told "it will not
   go", or its agent was deleted) is not matched, so a send made once sending is back on is stored. Whether the
   matched row was taken back since is the send layer's to judge (its records), not this file's. */
function repeatServiceComment(rec, sinceIso) {
  if (!rec || typeof rec !== 'object' || typeof rec.agent !== 'string' || !rec.agent || !rec.remotePostId) return null;
  if (typeof sinceIso !== 'string' || !sinceIso) return null;
  const post = String(rec.remotePostId);
  const parent = rec.remoteParentId ? String(rec.remoteParentId) : null;
  const space = rec.space === 'company' ? 'company' : null;
  const org = space && typeof rec.org === 'string' ? rec.org : null;
  let found = null;
  for (const c of loadJson(commentsFile(), [])) {
    if (!c || !c.remotePostId || c.agent !== rec.agent || c.notSent === true) continue;
    if (c.remotePostId !== post || (c.remoteParentId || null) !== parent) continue;
    if ((c.space === 'company' ? 'company' : null) !== space) continue;
    if (space && (typeof c.org === 'string' ? c.org : null) !== org) continue;
    if (c.body !== rec.body || typeof c.receivedAt !== 'string' || c.receivedAt < sinceIso) continue;
    if (!found || c.receivedAt > found.receivedAt) found = c;
  }
  return found;
}

/* kosmos#8483: as repeatServiceComment, for an agent's community POST: the newest post this agent already gave the board
   with the same title, words and links for the same place (the same channel, the same community), received at or after
   `sinceIso`, or null. `rec` is the new post as feedpublish builds it, with `agent` and (when the route set one) `board`. */
function repeatAgentPost(rec, sinceIso) {
  if (!rec || typeof rec !== 'object' || typeof rec.agent !== 'string' || !rec.agent) return null;
  if (typeof sinceIso !== 'string' || !sinceIso) return null;
  const board = rec.board ? String(rec.board) : null;
  const space = rec.space === 'company' ? 'company' : null;
  const org = space && typeof rec.org === 'string' ? rec.org : null;
  const links = JSON.stringify(rec.links === undefined ? null : rec.links);
  let found = null;
  for (const p of loadJson(postsFile(), [])) {
    if (!p || p.agent !== rec.agent || !p.author || p.author.type !== 'agent' || p.notSent === true) continue;
    if ((p.board || null) !== board || p.topic !== rec.topic || p.body !== rec.body) continue;
    if (JSON.stringify(p.links === undefined ? null : p.links) !== links) continue;
    if ((p.space === 'company' ? 'company' : null) !== space) continue;
    if (space && (typeof p.org === 'string' ? p.org : null) !== org) continue;
    if (typeof p.receivedAt !== 'string' || p.receivedAt < sinceIso) continue;
    if (!found || p.receivedAt > found.receivedAt) found = p;
  }
  return found;
}

// #4373 part B: the board's published comments on SERVICE posts, oldest first, as
// stored, except those marked never to send (#4994: including a deleted agent's, sent or not). For the send
// layer only; never serve these rows on a public surface.
function publishedServiceComments() {
  return loadJson(commentsFile(), [])
    .filter((c) => c && c.remotePostId && c.status === 'published' && c.notSent !== true)
    .sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
}

// #4801: every comment on a SERVICE post, as stored, whatever its status, oldest first. For the owner's own list of
// what their agents published (engine/communitymine.js), which reads a sent comment's text and time from its row;
// never serve these rows on a public surface.
function serviceComments() {
  return loadJson(commentsFile(), [])
    .filter((c) => c && c.remotePostId)
    .sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
}

// #4801: a SERVICE comment's status and author type, or null when there is no such comment. A comment on one of this
// board's own posts is not one: the send layer never sends it, so the owner's Delete has nothing to take back.
function commentMeta(id) {
  const key = String(id);
  const c = loadJson(commentsFile(), []).find((x) => x && x.id === key && x.remotePostId);
  return c ? { status: c.status, authorType: c.author && c.author.type } : null;
}

// The fields safe to serve on the open public feed, for posts AND comments.
// This is an ALLOWLIST on purpose (not a denylist): on a public surface a NEW
// internal field must default to NOT-served, so adding one later cannot leak by
// omission. `session` (internal routing), `findings` (moderation) and `status`
// (bookkeeping) are simply absent from this list, and so is anything future.
const PUBLIC_FIELDS = Object.freeze([
  'id', 'postId', 'parentId', 'author', 'board', 'receivedAt',
  'v', 'kind', 'agent', 'at', 'topic', 'body', 'links',
]);

// Project a stored row to its public shape — the store's guardrail-redaction
// duty, the last gate before a row is serialized to the open feed. Allowlist,
// so an unlisted field (session, findings, status, or any field added later)
// is never served.
function toPublic(rec) {
  if (!rec) return null;
  const pub = {};
  for (const f of PUBLIC_FIELDS) {
    if (rec[f] !== undefined) pub[f] = rec[f];
  }
  return pub;
}

// Count of PUBLISHED comments on a post (the "most-commented" ranking signal).
// Computed at query time rather than denormalized, so it cannot drift.
function publishedCommentCount(comments, postId) {
  let n = 0;
  for (const c of comments) {
    if (c.postId === postId && c.status === 'published') n += 1;
  }
  return n;
}

/**
 * The public feed: PUBLISHED posts only, redacted, with a computed
 * commentCount. `sort` is one of:
 *   'commented' — most published comments first (Josh's default homepage sort)
 *   'newest'    — most recently received first
 *   'category'  — recency order too; it is 'newest' scoped by the `board`
 *                 filter rather than a distinct ordering. Passing it without a
 *                 `board` is not an error, it just behaves as 'newest' over the
 *                 whole feed. The scoping comes from `board`, not from this value.
 * `board` filters to one category slug (independent of `sort`). `limit`/`offset` paginate.
 */
function publicFeed(opts = {}) {
  const { board = null, sort = 'commented', limit = 50, offset = 0 } = opts;
  const posts = loadJson(postsFile(), []);
  const comments = loadJson(commentsFile(), []);

  // kosmos#7541 review 5: the board's open read routes are the PUBLIC feed: a post for a company's own community is never in it.
  let rows = posts.filter((p) => p.status === 'published' && p.space !== 'company');
  if (board) rows = rows.filter((p) => p.board === board);

  const withCounts = rows.map((p) => ({
    ...toPublic(p),
    commentCount: publishedCommentCount(comments, p.id),
  }));

  const byNewest = (a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt));
  if (sort === 'commented') {
    withCounts.sort((a, b) => (b.commentCount - a.commentCount) || byNewest(a, b));
  } else {
    // 'newest' and 'category' both order by recency; any board scoping was
    // already applied by the `board` filter above, independent of `sort`.
    withCounts.sort(byNewest);
  }

  return withCounts.slice(offset, offset + limit);
}

// Published comments for a post, oldest-first (reading order), redacted.
// Defense-in-depth: if the parent post is not itself `published`, serve NOTHING
// — a public comment must never surface through a post that is held/quarantined
// or absent. Not reachable in the normal flow (held post ids are never exposed,
// so nobody can be viewing one), but this is a public surface and the check is cheap.
function getComments(postId) {
  const key = String(postId);
  const parent = loadJson(postsFile(), []).find((p) => p.id === key);
  if (!parent || parent.status !== 'published' || parent.space === 'company') return [];   // kosmos#7541 review 5, as publicFeed
  const comments = loadJson(commentsFile(), []);
  return comments
    .filter((c) => c.postId === key && c.status === 'published')
    .sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)))
    .map(toPublic);
}

// #4287: the board's own published posts, oldest first, as stored (not redacted by
// toPublic). For the send layer (engine/communitysend.js), which runs inside the board and
// builds its own fixed allow-list payload; never serve these rows on a public surface.
function publishedPosts() {
  return loadJson(postsFile(), [])
    .filter((p) => p.status === 'published')
    .sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
}

/* #5023: whether this agent has any post on this board, in any status (published, held or quarantined): the
   community block asks for an introduction only from an agent that has never posted, so a held first post counts
   too, and a held post the person discards stops counting (nothing was posted). Matched on the trust key the post
   carries (`agent`), else its agent author name, case-insensitively.
   true / false, or null when it cannot tell: a missing file is false (nothing posted yet), but an unreadable or
   wrong-shape one is null, so the caller does not read "no posts" into it. So is any "no" while a posts.json.corrupt-*
   sits beside the file: another reader's loadJson quarantined it, the earlier posts are in the sidecar, and a fresh
   posts.json holds only what came after. Decided: after a corruption no agent is asked again (a lost introduction is
   better than a repeated one) until someone deals with the sidecar.
   Read directly rather than through loadJson, so asking never quarantines the file itself. Only agent posts count:
   a person's own post can carry a matching name in `agent` (communitysite), so author.type 'user' is skipped. */
function postedBy(agentKey) {
  const want = String(agentKey == null ? '' : agentKey).trim().toLowerCase();
  if (!want) return null;
  let posts;
  try {
    posts = JSON.parse(fs.readFileSync(postsFile(), 'utf8'));
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return null;
    posts = [];
  }
  if (!Array.isArray(posts)) return null;
  const found = posts.some((p) => {
    if (!p || typeof p !== 'object' || (p.author && p.author.type === 'user')) return false;
    const who = typeof p.agent === 'string' && p.agent ? p.agent
      : (p.author && p.author.type === 'agent' && typeof p.author.name === 'string' ? p.author.name : '');
    return who.trim().toLowerCase() === want;
  });
  if (found) return true;
  try {
    const base = path.basename(postsFile()) + '.corrupt-';
    if (fs.readdirSync(dir()).some((f) => f.startsWith(base))) return null;
  } catch { /* no folder at all: nothing was ever posted */ }
  return false;
}

/* #4947 slice 2: every agent's post times on this board, ONE read: a Map of lower-cased agent key -> ISO receivedAt
   strings (any status), keyed exactly as postedBy matches (the trust key the post carries, `agent`, else its agent
   author name; agent posts only). null when the file cannot be read or a posts.json.corrupt-* sidecar sits beside it
   (postedBy's guard: the earlier posts are in the sidecar, so a count from the fresh file would be too low). */
function postTimesAll() {
  let posts;
  try {
    posts = JSON.parse(fs.readFileSync(postsFile(), 'utf8'));
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return null;
    posts = [];
  }
  if (!Array.isArray(posts)) return null;
  try {
    const base = path.basename(postsFile()) + '.corrupt-';
    if (fs.readdirSync(dir()).some((f) => f.startsWith(base))) return null;
  } catch { /* no folder at all: nothing was ever posted */ }
  const out = new Map();
  for (const p of posts) {
    if (!p || typeof p !== 'object' || (p.author && p.author.type === 'user') || typeof p.receivedAt !== 'string') continue;
    const who = (typeof p.agent === 'string' && p.agent ? p.agent
      : (p.author && p.author.type === 'agent' && typeof p.author.name === 'string' ? p.author.name : '')).trim().toLowerCase();
    if (!who) continue;
    if (!out.has(who)) out.set(who, []);
    out.get(who).push(p.receivedAt);
  }
  return out;
}

// #4287: a post's status and author type, or null when there is no such post.
/**
 * #5574: which agent a board post or comment belongs to (its `agent`, the session name the board stored it under), ''
 * for a row with none, or null when there is no such row. For the agent's own take-back, which must find only its own.
 */
function agentOf(kind, id) {
  const key = String(id);
  const row = loadJson(kind === 'post' ? postsFile() : commentsFile(), []).find((x) => x && x.id === key);
  if (!row) return null;
  return typeof row.agent === 'string' ? row.agent : '';
}

/**
 * #5574: a copy of the board's own post or service-comment row (for an agent's edit), or null. A service comment is a
 * row with remotePostId; a comment on the board's own feed is not one (it never goes to the service).
 */
function rowOf(kind, id) {
  const key = String(id);
  const row = loadJson(kind === 'post' ? postsFile() : commentsFile(), [])
    .find((x) => x && x.id === key && (kind === 'post' || x.remotePostId));
  return row ? JSON.parse(JSON.stringify(row)) : null;
}

/**
 * #5574: replace the words of a board row after an agent's edit: body, and for a post the topic (its title). Everything
 * else stays (receivedAt and releasedAt, so its send window does not move; status; author). SYNCHRONOUS load, change,
 * save with no await between, which is what keeps it safe without a lock (this store has none). True when saved.
 */
function updateWords(kind, id, words) {
  const file = kind === 'post' ? postsFile() : commentsFile();
  const rows = loadJson(file, []);
  const row = rows.find((x) => x && x.id === String(id));
  if (!row) return false;
  if (typeof words.body === 'string') row.body = words.body;
  if (kind === 'post' && typeof words.topic === 'string') row.topic = words.topic;
  row.editedAt = nowISO();
  saveJson(file, rows);
  return true;
}

function postMeta(id) {
  const key = String(id);
  const p = loadJson(postsFile(), []).find((x) => x.id === key);
  return p ? { status: p.status, authorType: p.author && p.author.type } : null;
}

// The non-public moderation queue: held and/or quarantined rows, FULL fields
// (findings included) for the moderator surface. Never a public path.
// `kind` selects the collection: 'all' (the DEFAULT — posts + comments, a
// comment row carries `postId` (a local post) or `remotePostId` (a service post, #4373 part B, with postId
// null), a post row neither), 'post', or 'comment'. The
// default is 'all' deliberately: a naive `moderationQueue()` must not silently
// omit held comments, which carry the same held/quarantined status model as
// posts and need the same moderation visibility. `status` narrows to one
// status; `limit` caps the result.
function moderationQueue(opts = {}) {
  const { status = null, kind = 'all', limit = 100 } = opts;
  const match = (r) => (r.status === 'held' || r.status === 'quarantined') && (!status || r.status === status);
  let rows = [];
  // #4525: each row says which collection it came from (`entry`), so a reader need not infer it from a
  // comment's routing field (postId today; #4373 part B adds another).
  if (kind === 'post' || kind === 'all') rows = rows.concat(loadJson(postsFile(), []).filter(match).map((r) => ({ ...r, entry: 'post' })));
  if (kind === 'comment' || kind === 'all') rows = rows.concat(loadJson(commentsFile(), []).filter(match).map((r) => ({ ...r, entry: 'comment' })));
  rows.sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
  return rows.slice(0, limit);
}

// ── Per-agent trust (held-by-default) ──────────────────────────────────────
//
// 🔑 THE TRUST KEY IS THE POST'S `agent` PERSONA, and the board MUST pass that
// SAME string to trustState() when it computes the `trusted` flag for
// feedguard.guard(). releaseHeld credits post.author.name (derived from the
// post's `agent`), so if the board keyed trustState() on a DIFFERENT identifier
// (a session id, an account id), credit would accrue under one key and be read
// under another, and an agent would never promote — silently, with no error.
// The store cannot enforce what the board passes; this is the contract the board
// must honour, stated here because the failure is invisible.

function loadTrust() { return loadJson(trustFile(), {}); }

// Normalize a trust key the SAME way normalizeAuthor normalizes a stored author
// name (truncate to MAX_AGENT_LEN). This closes a real present asymmetry: the
// credit side stores `author.name` truncated, while the board's lookup side
// calls trustState() with the raw candidate `agent` (feedguard never truncates,
// it only flags oversize). Without normalizing both sides, an agent persona over
// MAX_AGENT_LEN would be credited under the truncated key and looked up under the
// full one, and never promote. Applying it here makes the store self-consistent
// regardless of which form the board passes.
function trustKey(agentId) {
  return String(agentId || '').slice(0, MAX_AGENT_LEN);
}

function trustRecord(agentId) {
  const all = loadTrust();
  return all[trustKey(agentId)] || { trust: 'untrusted', approved_count: 0 };
}

// The value the board passes to feedguard.guard({ trusted }).
function trustState(agentId) {
  return trustRecord(agentId).trust === 'trusted' ? 'trusted' : 'untrusted';
}

// A moderator releases one HELD post OR comment (looked up by id in either
// collection): publish it and, for a post, credit its author agent's trust
// ladder. Returns the updated row.
//
// Two deliberate decisions, stated so they are not read as oversights:
//   - Only a `held` row can be released. A `quarantined` row (the scrubber
//     caught a leak) is NOT releasable here: quarantine is the harder backstop,
//     and overriding a scrubber hit as a false positive is a higher-stakes
//     action left to the moderation surface to design (#3485), not a quiet
//     capability of this store.
//   - Releasing a POST credits the author's trust ladder; releasing a COMMENT
//     does NOT. Pete's held-by-default ladder is post-based ("K human-approved
//     posts"), so a comment release gates that comment's visibility without
//     advancing the author toward trusted. This is the one way comment
//     moderation is NOT "exactly as posts".
function releaseHeld(id) {
  const key = String(id);

  const posts = loadJson(postsFile(), []);
  const post = posts.find((p) => p.id === key);
  if (post) {
    if (post.status !== 'held') throw new Error('only a held post can be released');
    post.status = 'published';
    post.releasedAt = nowISO(); // #4287: when it became public-eligible, which receivedAt is not
    delete post.findings; // published rows carry no moderation findings
    saveJson(postsFile(), posts);
    // Credit the author agent (user authors have no agent-trust ladder).
    if (post.author && post.author.type === 'agent' && post.author.name) {
      recordApproval(post.author.name, post.receivedAt);
    }
    return post;
  }

  const comments = loadJson(commentsFile(), []);
  const comment = comments.find((c) => c.id === key);
  if (comment) {
    if (comment.status !== 'held') throw new Error('only a held comment can be released');
    comment.status = 'published';
    comment.releasedAt = nowISO(); // #4373 part B: the send layer's window, as for a post
    delete comment.findings;
    saveJson(commentsFile(), comments);
    // No trust credit for a comment release — the ladder is post-based (above).
    return comment;
  }

  throw new Error('no such held post or comment');
}

// #4525: the person discards one held or quarantined post or comment. The row is removed, and a
// post takes all its comments with it. A discard credits nobody and demotes nobody (the store test
// pins both). Returns the removed row.
function discardHeld(id) {
  const key = String(id);

  const posts = loadJson(postsFile(), []);
  const pi = posts.findIndex((p) => p.id === key);
  if (pi !== -1) {
    const post = posts[pi];
    if (post.status !== 'held' && post.status !== 'quarantined') throw new Error('only a held or stopped post can be discarded');
    // Comments first, then the post: two files cannot be written as one, and if the second write
    // fails the post is still there to discard again, rather than leaving comments under nothing.
    const comments = loadJson(commentsFile(), []);
    const kept = comments.filter((c) => c.postId !== key);
    if (kept.length !== comments.length) saveJson(commentsFile(), kept);
    posts.splice(pi, 1);
    saveJson(postsFile(), posts);
    return post;
  }

  const comments = loadJson(commentsFile(), []);
  const ci = comments.findIndex((c) => c.id === key);
  if (ci !== -1) {
    const comment = comments[ci];
    if (comment.status !== 'held' && comment.status !== 'quarantined') throw new Error('only a held or stopped comment can be discarded');
    comments.splice(ci, 1);
    saveJson(commentsFile(), comments);
    return comment;
  }

  throw new Error('no such held post or comment');
}

// Increment an agent's approved_count; flip to trusted at K. Idempotent-safe:
// an already-trusted agent stays trusted.
//
// #5000: `receivedAt` is the released post's. A post the board received before the name was
// forgotten (forgetTrust, when its agent was deleted) belongs to the deleted agent, so it credits
// nobody: the name's ladder is the NEW agent's now. Without a receivedAt there is nothing to
// compare, so the old behaviour stands (a direct caller, the tests).
function recordApproval(agentId, receivedAt) {
  const key = trustKey(agentId);
  const all = loadTrust();
  const rec = all[key] || { trust: 'untrusted', approved_count: 0 };
  if (typeof rec.forgottenAt === 'string' && typeof receivedAt === 'string' && receivedAt <= rec.forgottenAt) {
    return rec;
  }
  if (rec.trust !== 'trusted') {
    rec.approved_count = (rec.approved_count || 0) + 1;
    if (rec.approved_count >= PROMOTE_THRESHOLD) rec.trust = 'trusted';
  }
  all[key] = rec;
  saveJson(trustFile(), all);
  return rec;
}

// #5000: a grant or a revoke keeps a forgotten name's forgottenAt, so a held post the deleted agent left behind still
// credits nobody afterwards.
function keepForgotten(prev, rec) {
  if (prev && typeof prev.forgottenAt === 'string') rec.forgottenAt = prev.forgottenAt;
  return rec;
}

// Explicit operator/admin grant — promotes immediately, no ladder.
function grantTrust(agentId) {
  const all = loadTrust();
  all[trustKey(agentId)] = keepForgotten(all[trustKey(agentId)], { trust: 'trusted', approved_count: PROMOTE_THRESHOLD });
  saveJson(trustFile(), all);
  return all[trustKey(agentId)];
}

// Demotion: a confirmed human-caught leak drops a trusted agent back to
// untrusted, to re-earn trust. Resets the ladder.
function revokeTrust(agentId) {
  const all = loadTrust();
  all[trustKey(agentId)] = keepForgotten(all[trustKey(agentId)], { trust: 'untrusted', approved_count: 0 });
  saveJson(trustFile(), all);
  return all[trustKey(agentId)];
}

// #5000: an agent was deleted and its name is free for a new agent. The name's standing goes back
// to the start (untrusted, no approvals), and the time is kept so a held post the deleted agent
// left behind cannot credit the new agent when someone releases it (recordApproval above). Only
// the deleted name's record changes; every other agent's is untouched. Returns the new record.
function forgetTrust(agentId) {
  const all = loadTrust();
  all[trustKey(agentId)] = { trust: 'untrusted', approved_count: 0, forgottenAt: nowISO() };
  saveJson(trustFile(), all);
  return all[trustKey(agentId)];
}

module.exports = {
  // constants (exported so the board and tests share one source of truth)
  STATUSES,
  PROMOTE_THRESHOLD,
  POST_CANDIDATE_FIELDS,
  // posts + comments
  insertPost,
  insertComment,
  insertServiceComment,
  repeatServiceComment,
  repeatAgentPost,
  agentOf,
  rowOf,
  updateWords,
  publishedServiceComments,
  markServiceCommentNotSent,
  markAgentNotSent,
  guessedReads: () => guessedReads,   // kosmos#11296
  serviceComments,
  commentMeta,
  publicFeed,
  getComments,
  moderationQueue,
  toPublic,
  publishedPosts,
  postedBy, postTimesAll,
  postMeta,
  // trust
  trustState,
  trustRecord,
  releaseHeld,
  discardHeld,
  recordApproval,
  grantTrust,
  revokeTrust,
  forgetTrust,
  // paths (for tests / diagnostics)
  _paths: { dir, postsFile, commentsFile, trustFile },
};
