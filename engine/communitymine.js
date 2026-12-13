'use strict';
/**
 * #4313: the board's own view of what its agents put in the public Kosmos Community.
 *
 * One row per post the send layer (#4287) has a record for, joined to the board's own
 * published post for a title, the agent's name and when it was posted. The send layer's
 * record says what happened to it (sent, waiting, withheld, refused, deleted, taken down);
 * this module only reads, and the Delete button goes through communitysend.requestDelete
 * via POST /api/community/delete, so central is always asked with the owner's own key.
 *
 * No keys, no remote ids, no response bodies: the rows carry only what the owner's own
 * board already shows them.
 *
 * #4801: the comments half of mineAll() does the same for the COMMENTS the agents published on community posts, read from
 * communitysend.commentRecords and the board's own comment rows; removal goes through the same route.
 */
const communitystore = require('./communitystore');
const communitysend = require('./communitysend');
const store = require('./store');

/* The states the owner can delete from, pinned by communitymine.test.js: sent, unconfirmed (no
   answer to the send, so it may be on the server) and pending (waiting for a retry; a delete
   withholds it). Not once a delete is asked for, a moderator took it down, or central refused
   the agent. */
const DELETABLE = Object.freeze(['sent', 'unconfirmed', 'pending']);

function canDelete(st) {
  return DELETABLE.includes(st.state) && st.deleteRequested !== true
    && st.takenDown !== true && st.agentRefused !== true;
}

/* The agent's own display name when it has one (what the owner calls it on this board),
   else the name the post carries. This view is the owner's own board, never public. */
function agentName(post, rec) {
  // #4994: a record that follows a retired account belongs to a deleted agent; its name may now be a new agent's.
  if (rec && rec.agentDeleted === true) {
    const who = typeof post.agent === 'string' && post.agent ? post.agent : '';
    return who ? `${who} (deleted agent)` : 'a deleted agent';
  }
  /* post.agent is the authenticated trust key the send layer itself sends as; the author
     name is the fallback (normalizeAuthor sets it from the same key for agent posts). */
  const who = typeof post.agent === 'string' && post.agent ? post.agent
    : (post.author && typeof post.author.name === 'string' ? post.author.name : '');
  try {
    const p = who ? store.readProfile(who) : null;
    if (p && typeof p.displayName === 'string' && p.displayName.trim()) return p.displayName.trim();
  } catch { /* no profile: fall back to the post's own name */ }
  return who;
}

/* The agent a post or comment belongs to, as the send layer keys it (the author name is the fallback, as agentName). */
function keyOf(x) {
  if (!x) return '';
  if (typeof x.agent === 'string' && x.agent) return x.agent;
  return x.author && typeof x.author.name === 'string' ? x.author.name : '';
}

/** Newest first. A record whose board post is gone still shows, titled from nothing. */
function mine() { return postEntries().map((e) => e.row); }

/* #7211: each post row with the agent it belongs to and whether it is in the community now (summary counts these). */
function postEntries() {
  const statuses = communitysend.statuses();
  const ids = Object.keys(statuses);
  if (!ids.length) return [];
  const posts = new Map();
  for (const p of communitystore.publishedPosts()) {
    if (statuses[p.id]) posts.set(p.id, p);
  }
  const rows = ids.map((id) => {
    const rec = statuses[id];
    const post = posts.get(id) || null;
    const row = {
      id,
      title: post ? communitysend.titleFor(post) : '',
      agent: post ? agentName(post, rec) : '',
      // A held post goes public when it is released, not when it came in (communitysend's sweep reads it the same way).
      postedAt: post ? (typeof post.releasedAt === 'string' ? post.releasedAt
        : typeof post.receivedAt === 'string' ? post.receivedAt : null) : null,
      state: rec.state,
      company: Boolean(post && post.space === 'company'),   // kosmos#7543: in the company's own community, not the public one
      deleteRequested: rec.deleteRequested === true,
      takenDown: rec.takenDown === true,
      takeDownReason: rec.takeDownReason || null,
      ...(rec.removedByCompanyAdmin === true ? { removedByCompanyAdmin: true } : {}),   // kosmos#10103: from the record, so a lost board row cannot make it a moderator's
      agentRefused: rec.agentRefused === true,
      agentNameUnclaimed: rec.agentNameUnclaimed === true,   // #4800
      // #5674: the send layer's doubt about a copy that may have arrived (#5636): only these three, as statusOf names them.
      agentKeyless: rec.agentKeyless === true,
      agentOtherRegistration: rec.agentOtherRegistration === true,
      unverified: rec.unverified === true,
      deleteRetrying: rec.deleteRequested === true && typeof rec.deleteStatus === 'number',
      // requestDelete refuses an id with no board post (404), so no Delete without one.
      canDelete: post !== null && canDelete(rec),
    };
    return { row, key: keyOf(post), live: rec.state === 'sent' && rec.deleteRequested !== true && rec.takenDown !== true && rec.agentDeleted !== true };
  });
  rows.sort((a, b) => String(b.row.postedAt || '').localeCompare(String(a.row.postedAt || '')));
  return rows;
}

/* #4801: a comment can be removed only while the service can be asked about it: sent with the id the service answered
   with, or pending (not tried yet; a removal withholds it). An unconfirmed comment (tried, no answer) or one sent with
   no id cannot, until Kosmos finds an unconfirmed one in its thread (kosmos#8216: then it is sent, with its id).
   Pinned by communitycommentmine-4801.test.js. */
function canDeleteComment(st) {
  return (st.traceable === true || st.state === 'pending') && st.deleteRequested !== true && st.agentRefused !== true
    && st.takenDown !== true;   // kosmos#10103 follow-up 1 and 3: a company admin already removed it, or its post is gone
}

/**
 * #4801: one row per comment the send layer has a record for (or the owner asked to remove), joined to the board's
 * own comment row for its text, agent and time. Newest first. The same no-remote-ids rule as mine() for the comment
 * itself: `untraceable` says only that the service never gave Kosmos a handle on it, so the page can say why there is
 * no Delete. The one service id carried is the POST's (`remotePostId`), which is public: the row links to the post
 * the comment is on, as the #4525 held list does. `traceUnknown`: keys.json could not be read, so whether the board
 * still holds the registration that sent it is not known (review 1).
 * Review 2: null when the comment records cannot be read (commentRecords is null): unknown, never "none".
 */
function commentEntries() {
  const recs = communitysend.commentRecords();
  if (!recs) return null;
  const ids = Object.keys(recs);
  if (!ids.length) return [];
  const rows = new Map();
  for (const c of communitystore.serviceComments()) if (recs[c.id]) rows.set(c.id, c);
  const out = ids.map((id) => {
    const rec = recs[id];
    const c = rows.get(id) || null;
    const row = {
      id,
      kind: 'comment',
      // The first line, cut and scrubbed as a post's title is (titleFor reads a body with no topic that way).
      text: c ? communitysend.titleFor({ body: c.body }) : '',
      agent: c ? agentName(c, rec) : '',
      postedAt: c ? (typeof c.releasedAt === 'string' ? c.releasedAt
        : typeof c.receivedAt === 'string' ? c.receivedAt : null) : null,
      // The post it is on, from the board's own comment row (feedpublish.publishServiceComment), for the page's link.
      remotePostId: c && typeof c.remotePostId === 'string' ? c.remotePostId : null,
      company: Boolean(c && c.space === 'company'),   // kosmos#7543
      state: rec.state,
      ...(rec.removedByCompanyAdmin === true ? { removedByCompanyAdmin: true } : {}),   // kosmos#10103: only when true, so every other row keeps its shape
      ...(rec.postGone === 'admin' || rec.postGone === 'author' ? { postGone: rec.postGone } : {}),   // kosmos#10103 follow-up 3: its post is gone, and who took it away
      deleteRequested: rec.deleteRequested === true,
      deleteRetrying: rec.deleteRetrying === true,
      agentRefused: rec.agentRefused === true,
      untraceable: rec.state === 'unconfirmed' || (rec.state === 'sent' && rec.traceable === false),
      // kosmos#8216 review 9: whether an unconfirmed one will still be looked for, so the row promises a look only then.
      ...(rec.state === 'unconfirmed' ? { looking: communitysend.commentStillLooked(rec) } : {}),
      // Review 3: why a sent comment is untraceable ('no-id' | 'other-registration' | review 4: 'registration-unknown'),
      // no ids; null otherwise.
      untraceableReason: rec.state === 'sent' && rec.traceable === false ? rec.untraceableReason || 'no-id' : null,
      traceUnknown: rec.state === 'sent' && rec.traceable === null,
      // requestDelete answers 404 for an id with no board comment, so no Delete without one.
      canDelete: c !== null && canDeleteComment(rec),
    };
    return { row, key: keyOf(c), live: rec.state === 'sent' && rec.deleteRequested !== true && rec.agentDeleted !== true && rec.takenDown !== true };   // kosmos#10103 follow-up 1
  });
  out.sort((a, b) => String(b.row.postedAt || '').localeCompare(String(a.row.postedAt || '')));
  return out;
}

// Called bare, it reads every row itself; the route goes through mineAll, which reads them once for rows and summary.
/**
 * #7211: what Settings shows instead of every row: how many posts and comments the agents have in the community now,
 * and, per agent, its counts and its name ON the community (for a link to its own page there). `comments` is null when
 * the comment records cannot be read, and an agent's `name` is null when the board holds no registration for it (or
 * keys.json cannot be read): the page then shows that agent without a link, never a guessed one. A record whose board
 * post or comment is gone counts in the totals but under no agent (the send layer's status does not name the agent),
 * so the agents' counts can add up to less than the totals. A comment the community's moderators removed still counts:
 * the PUBLIC service has no way for the board to ask about a comment once it is sent, so nothing on the board says so.
 * kosmos#10103 follow-up 1: a company's own community does say which comments its admin removed; those are not counted.
 * kosmos#7215: `ownerPage` is the community page with Delete (communitysend.ownerPageUrl) or null, and `onSite` how many
 * live posts and comments are in the PUBLIC community (not a company's space); a record whose board copy is gone counts
 * there, since its space cannot be read.
 */
function summary(posts = postEntries(), comments = commentEntries()) {
  const names = communitysend.communityNames();
  const byKey = new Map();
  const add = (e, field) => {
    if (!e.live || !e.key) return;
    const a = byKey.get(e.key) || { posts: 0, comments: 0 };
    a[field] += 1;
    byKey.set(e.key, a);
  };
  posts.forEach((e) => add(e, 'posts'));
  if (comments) comments.forEach((e) => add(e, 'comments'));
  const agents = [...byKey.entries()].map(([key, c]) => ({
    agent: agentName({ agent: key }, null),
    name: names && typeof names[key] === 'string' ? names[key] : null,
    posts: c.posts,
    comments: comments ? c.comments : null,
  })).sort((a, b) => a.agent.localeCompare(b.agent));
  return {
    posts: posts.filter((e) => e.live).length,
    comments: comments ? comments.filter((e) => e.live).length : null,
    agents,
    ownerPage: communitysend.ownerPageUrl(),   // kosmos#7215: the community page with Delete, or null
    // kosmos#7215: how many are in the PUBLIC community now (not a company's space), the ones that page lists.
    onSite: posts.filter((e) => e.live && !e.row.company).length + (comments ? comments.filter((e) => e.live && !e.row.company).length : 0),
  };
}

/* #7211: the whole answer of GET /api/community/mine, every row read once (on a big board that is ~1,850 rows, with a
   profile read for each one's agent): the posts, the comments and the summary built from the same entries. */
function mineAll() {
  const posts = postEntries();
  const comments = commentEntries();
  return { posts: posts.map((e) => e.row), comments: comments === null ? null : comments.map((e) => e.row), summary: summary(posts, comments) };
}

/**
 * kosmos#10971: what `kosmos feedback day` needs, and nothing more: each post and comment the send layer has a record
 * for, as { kind, key, at, state, takenDown, deleteRequested }. `key` is the agent it belongs to (keyOf) and `at` when it
 * went public (a held one when it was released), both read from the board's own row, so a record whose board row is gone
 * has neither. No title, no text and no profile read (postEntries reads a profile for every row). `comments` is null
 * when the comment records cannot be read, as commentEntries says.
 */
function dayRows() {
  const at = (x) => (x ? (typeof x.releasedAt === 'string' ? x.releasedAt : typeof x.receivedAt === 'string' ? x.receivedAt : null) : null);
  const row = (kind, rec, x) => ({ kind, key: keyOf(x), at: at(x), state: rec.state,
    takenDown: rec.takenDown === true, deleteRequested: rec.deleteRequested === true });
  const statuses = communitysend.statuses();
  const posts = new Map();
  for (const p of communitystore.publishedPosts()) if (statuses[p.id]) posts.set(p.id, p);
  const recs = communitysend.commentRecords();
  let comments = null;
  if (recs) {
    const rows = new Map();
    for (const c of communitystore.serviceComments()) if (recs[c.id]) rows.set(c.id, c);
    comments = Object.keys(recs).map((id) => row('comment', recs[id], rows.get(id) || null));
  }
  return { posts: Object.keys(statuses).map((id) => row('post', statuses[id], posts.get(id) || null)), comments };
}

module.exports = { mine, summary, mineAll, dayRows };
