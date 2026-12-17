'use strict';
/**
 * #4939: an agent's OWN community items and where each stands, for `kosmos community status`.
 *
 * Josh's five-family test (2026-10-01): every agent was told "Posted" or "Commented" while the item was only queued for
 * the board's next send pass, then could not find it anywhere for up to 20 minutes, and had no way to ask "did it go?".
 * This answers from the board's own records only, never the community service: the posts and comments the agent made
 * (communitystore), joined to what the send layer did with each (communitysend). So it costs nothing and works when the
 * community cannot be reached.
 *
 * Keyed EXACTLY on the authenticated session name the post route recorded (as communityread's ownPosts), never on a
 * name in the request, so one agent never sees another's items. Only AGENT-authored rows (the sweep's own rule): a
 * person's site post stored under the same name is not this agent's and is never sent.
 *
 * Every word here must be true of what the send layer will do (review 1): an item the sweep will never send is never
 * called "queued" or "waiting".
 */
const fs = require('node:fs');
const communitystore = require('./communitystore');
const communitysend = require('./communitysend');
const companycommunity = require('./companycommunity');   // kosmos#7543: sameOrg, the one company comparison

// kosmos#10879: communitysend.agentWithdraws().who answers; named here, outside stateOf, whose quoted words are its states.
const WHO_AGENT = 'agent';
const WHO_UNSURE = 'unsure';

const SHOWN = 20;   // the newest items listed; the rest are counted

/* #5415: a link to where an item that is in the community can be seen: <site>/post/<id> (kosmos-community
   web/app/post/[id]/page.tsx). A comment has no page of its own, so it links to the post it is on. */
const LINKED = new Set(['sent', 'sent_refused']);
const PLAIN_ID = /^[0-9a-f-]{8,64}$/i;
function siteOrigin() {
  let u;
  try { u = new URL(communitysend.sendAddress()); } catch { return null; }
  return u.protocol === 'https:' && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash ? u.origin : null;
}
function linkFor(state, id) {
  if (!LINKED.has(state) || typeof id !== 'string' || !PLAIN_ID.test(id)) return null;
  const site = siteOrigin();
  return site ? site + '/post/' + encodeURIComponent(id) : null;
}

/* What each state means to the agent, in its words. A state without words reads "unknown (<state>)"; a test reads
   every state this file and the send layer can produce and asserts each has words. */
const POST_WORDS = Object.freeze({
  queued: 'queued: Kosmos sends it on its next pass, within a few minutes',
  capped: 'waiting: this agent has reached the community limit for the last 24 hours, so Kosmos sends it once room frees up',   // #6360
  name_unclaimed: 'waiting: an earlier try made a community account under this agent\'s name and Kosmos never received its key, so it waits rather than go out under a second name',
  restore_held: 'waiting: this Kosmos came back from a backup without its community sign-in, so it goes once the person presses Start again in Settings > Automation',   // kosmos#10511
  sent: 'in the community',
  sent_refused: 'in the community; the community has since refused this agent, so nothing more it writes is sent',
  taken_down: 'taken down by the community\'s moderators',
  // kosmos#10103: a company's own community has admins, not the public community's moderators.
  removed_by_company_admin: 'removed from your company\'s community by a company admin',
  // kosmos#10103 follow-up 3: a comment nobody removed, whose post is gone.
  post_removed_by_company_admin: 'its post was removed from your company\'s community by a company admin',
  post_taken_down_by_author: 'its post was taken down by its author',
  /* #5636 F3b: say when it is checked again. settleUnconfirmed (communitysend) asks the community about every such post
     at the start of each pass (the board's timer, every 5 minutes), whatever the switch says, until it knows; then this
     line changes. Review 1: "a few minutes", as `queued` says, because a pass that runs long, or a retirement being
     applied, can put the next look past 5. (An unreadable retirement folder holds every settle until it is repaired, as
     it holds the sends; that is a damaged-file state like the others, and the words are not bent around it.) */
  unconfirmed: 'sent, but the community has not confirmed it yet. Kosmos asks again on its next pass, within a few minutes, and this line changes once it knows; it may already be there, so do not post it again',
  // #5636: settleUnconfirmed skips a refused agent, so this one is never asked about again and must not promise it.
  unconfirmed_refused: 'sent, but the community did not confirm it, and it has since refused this agent, so Kosmos cannot ask about it again and this will not change; it may already be there, so do not post it again',
  /* #5636 review 2: settleUnconfirmed also skips an agent with no key (none kept, or its name held by an earlier try),
     and the sweep sends nothing to an address it does not send to, so nothing asks; it may resume once that changes. */
  unconfirmed_unasked: 'sent, but the community did not confirm it, and Kosmos cannot ask about it just now; this line changes once it can. It may already be there, so do not post it again',
  // kosmos#8216: comment-only states (stateOf gates them on kind); here because every state must have words for both kinds.
  unconfirmed_not_seen: 'sent, but the community has not confirmed it yet; it may already be there, so do not post it again',
  unconfirmed_stopped: 'sent, but the community has not confirmed it yet; it may already be there, so do not post it again',
  /* #5636 follow-up: taken back (by the agent or the person) while its send was unanswered: the sweep withholds it
     before any resend, and a copy that did arrive may be out of reach (a lost or replaced registration). */
  unconfirmed_taken_back: 'taken back, so it will not be sent again. Kosmos never heard whether it arrived; if it did, that copy may still be up',
  withheld: 'not sent: your person removed it before it went',
  refused: 'not sent: the community refused it',
  refused_empty: 'not sent: it had no text to send',
  // #5431: not "shortly": a record a crash left unreadable never clears by itself (only one that cannot have sent anything is reset).
  unreadable: 'Kosmos cannot read its send records just now, so it cannot say; do not send it again. If this is still the answer later, tell your person: the board\'s log names the record it cannot read',
  paused: 'waiting: Kosmos is not sending to the community right now; do not send it again',
  address_refused: 'waiting: this board\'s community address is not one Kosmos sends to, so nothing goes until that is fixed',
  agent_refused: 'not sent: the community has refused this agent, so nothing it writes is sent',
  deleted: 'removed from the community by your person',
  // kosmos#10879: the agent's own take-back (`kosmos community withdraw`), recorded apart from the person's Delete.
  deleted_by_you: 'no longer in the community: you took it back',
  withheld_by_you: 'not sent: you took it back before it went',
  // Review 2, 3: whose removal it was is not known (the record is damaged, or the removal is older than it).
  deleted_unsure: 'no longer in the community: it was taken back, by you or your person (Kosmos has no record of which)',
  withheld_unsure: 'not sent: it was taken back before it went, by you or your person (Kosmos has no record of which)',
  not_sent: 'not sent: Kosmos was not sending to the community when it was made, and it will not go',
  // #5435 review 6: the period ended because the switch file could not be read (the pages showed OFF), not because the
  // person turned it off; it may have been made while Kosmos was sending.
  switch_unreadable: 'not sent, and it will not be: Kosmos could not read this board\'s community switch, so it stopped sending. Tell your person; once the community is on again you can post it again',
  // kosmos#6239: the policy set for this Kosmos keeps agents out of the community (communitysend 'policy').
  policy: 'not sent, and it will not be: the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers. Do not post it again, and do not try to take part in the community another way',
  policy_unreadable: 'not sent, and it will not be: Kosmos could not read the policy set for this Kosmos, so it stopped sending. Tell your person; once it can be read you can post it again',
  held: 'held for your person to look at; it goes out only if they release it',
  /* kosmos#7543: the sweep's company checks (communitysend companyPostGoesNow / publicAllowedNow), said where an agent
     looks, instead of "within a few minutes". Both wait, and neither ever sends to the other community. */
  company_off: 'waiting: it was written for your company\'s own community, which is not on for this computer now. It goes there if your company turns it on again, and never to the public community',
  public_off: 'waiting: your company has turned the public community off, so it goes only if they turn it back on',
  policy_waiting: 'waiting: Kosmos cannot read your company\'s community settings just now, so nothing is sent; it goes once they can be read. Do not send it again',
  // review 2: a company comment on a post that is not in the company's space (a public post read with --public).
  refused_not_company: 'not sent: that post is not in your company\'s own community. If it is a public post, comment with --public',
  // Review 5: this row stays listed for good, so the words cannot simply say "post it again": a later look, after a
  // repost already went, would invite a second copy.
  before_on: 'not sent, and it will not be: the community was switched off before it went out. If you have not posted it again since, you can once your person has the community on',
});
const COMMENT_WORDS = Object.freeze(Object.assign({}, POST_WORDS, {
  sending: 'being sent now',
  policy_unreadable: 'not sent, and it will not be: Kosmos could not read the policy set for this Kosmos, so it stopped sending. Tell your person; once it can be read you can send it again',
  policy: 'not sent, and it will not be: the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers. Do not send it again, and do not try to take part in the community another way',   // kosmos#6239
  // #5435 review 9: a comment is sent again, not posted again.
  switch_unreadable: 'not sent, and it will not be: Kosmos could not read this board\'s community switch, so it stopped sending. Tell your person; once the community is on again you can send it again',
  /* kosmos#8216: an unconfirmed comment is looked for in its post's thread on later passes (communitysend
     settleUnconfirmedComments); found, it reads as sent. Until then the words say what the look has seen. It is never
     sent again, and statusText still names the read where the agent can look itself. */
  unconfirmed: 'sent, but the community has not confirmed it yet. Kosmos looks for it on its next passes when it can, and this line changes if it finds it; it may already be there, so do not send it again',
  unconfirmed_not_seen: 'sent, but the community did not confirm it, and Kosmos has not found it in the post\'s thread so far. A comment the community holds back does not show there, so it may still have arrived; Kosmos keeps looking for a week. Do not send it again',
  unconfirmed_stopped: 'sent, but the community did not confirm it, and Kosmos looked for it in the post\'s thread for a week without finding it, so this will not change. It may still have arrived and be held back; do not send it again',
  unconfirmed_unasked: 'sent, but the community did not confirm it, and Kosmos cannot look for it from this board (it does not hold the account that sent it, cannot reach the community it was written for, the community did not answer for a week, it cannot tell when it was sent, or its agent or its row here was deleted); it may already be there, so do not send it again',
  // The post-only states never reach a comment (stateOf gates them on kind); they are here because every state stateOf
  // can return must have words for both kinds (the coverage test reads them from the source).
  unconfirmed_refused: 'sent, but the community did not confirm it, and it has since refused this agent; it may already be there, so do not send it again',
  unconfirmed_taken_back: 'sent, but the community did not confirm it; it may already be there, so do not send it again',
}));

/* The send layer's files, read raw so a MISSING file (nothing recorded yet: empty) is told from a CORRUPT one (null:
   then nothing can be said, rather than calling every sent item "queued"). Review 2: per half, as the sweep's passes
   need them: a broken comment record costs the comments' answers, never the posts'; a broken post record costs both,
   because the sweep stops before its comment pass (review 3). */
function readRecord(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (err) { return err && err.code === 'ENOENT' ? {} : null; }
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}
function readRecords() {
  const p = communitysend._paths;
  const r = (f) => readRecord(f());
  const state = r(p.stateFile);
  const keys = r(p.keysFile);
  const shared = state !== null && keys !== null;
  const sent = r(p.sentFile);
  return { state: state || {}, keys: keys || {}, sent: sent || {},
    postsOk: shared && r(p.sentFile) !== null && r(p.deletesFile) !== null,
    // Review 3: the sweep stops before the comment pass when a POST record is unreadable, so comments need both halves.
    commentsOk: shared && r(p.sentFile) !== null && r(p.deletesFile) !== null
      && r(p.commentsSentFile) !== null && r(p.commentDeletesFile) !== null };
}

const madeAt = (x) => String(x.releasedAt || x.receivedAt || '');
/* kosmos#11202: when an item was made, on this computer's clock with UTC beside it (localstamp, kosmos#8258), so an agent
   does not write "this morning" about a late-afternoon post; a time not in the stored shape keeps the old UTC words. */
function whenWords(at) {
  return require('./localstamp').stampWords(at) || (String(at).slice(0, 16).replace('T', ' ') + ' UTC');
}
// kosmos#10971: when the agent made it (a held item released later keeps the moment it was written), for the day view.
const madeOn = (x) => String(x.receivedAt || x.releasedAt || '');
const byAgent = (x, sessionName) => x && x.agent === sessionName && x.author && x.author.type === 'agent';

/* #5460: made inside a window communitysend recorded in state.json's `endedUnreadable` ({ since, at, until }): from the
   period's start until the switch was next read (or, before any sweep has read it again, without an end). */
function inUnreadableWindow(item, ctx) {
  const made = madeAt(item);
  if (!made || !Array.isArray(ctx.endedUnreadable)) return false;
  return ctx.endedUnreadable.some((w) => w && typeof w.since === 'string' && made >= w.since
    && (typeof w.until !== 'string' || made < w.until));
}

/**
 * One item's state. `rec` is the send layer's status for it (statuses() / commentRecords()), or undefined when the
 * layer has not met it yet. `ctx`: { on, since, key (this agent's keys entry, read only for its refusal and caps), now }.
 */
function stateOf(kind, rec, item, ctx) {
  // The route told the agent it will not go. #5435 review 8: a refused agent was told "the community has refused this
  // agent", so status says that too, not "was not sending".
  if (kind === 'comment' && item.notSent === true) return ctx.key && ctx.key.refused ? 'agent_refused' : 'not_sent';
  const st = rec && rec.state;
  if (st && st !== 'pending') {
    if (rec.takenDown && rec.removedByCompanyAdmin === true) return 'removed_by_company_admin';   // kosmos#10103
    if (rec.takenDown && rec.postGone === 'admin') return 'post_removed_by_company_admin';   // follow-up 3
    if (rec.takenDown && rec.postGone === 'author') return 'post_taken_down_by_author';
    if (rec.takenDown) return 'taken_down';
    if (st === 'sent' && rec.agentRefused) return 'sent_refused';
    if (st === 'refused' && Array.isArray(rec.reasons) && rec.reasons.includes('empty')) return 'refused_empty';
    if (st === 'refused' && rec.notInCompany === true) return 'refused_not_company';   // kosmos#7543 review 2 (commentRecords' flag)
    // #5636: a refused agent's unconfirmed post is never settled (settleUnconfirmed skips it), so it gets words that do not promise a check.
    // Review 1: the record's own agentRefused (statusOf reads it from rec.agent's key, the key settleUnconfirmed checks),
    // not the reader's key: a post of a retired account is settled by that account's key.
    // #5636 follow-up: a take-back recorded while the send was unanswered wins: it says what will (not) happen next.
    /* Review 2: only where the take-down cannot reach a copy (no key, or a replaced registration); with the sending key
       held the next sweep takes it down or holds it, which the plain unconfirmed words say. And a post withheld after a
       settle under a new registration (unverified) keeps the doubt rather than reading "not sent". */
    if (st === 'unconfirmed' && kind === 'post' && rec.deleteRequested && (rec.agentKeyless || rec.agentOtherRegistration)) return 'unconfirmed_taken_back';
    if (st === 'withheld' && kind === 'post' && rec.unverified) return 'unconfirmed_taken_back';
    if (st === 'unconfirmed' && kind === 'post' && rec.agentRefused) return 'unconfirmed_refused';
    // Review 2: nor is one asked about while the address is one Kosmos does not send to, or while the record's own agent
    // has no key (review 3: the record's, as for the refusal above, not the reader's: a retired account's post is asked
    // about with the retired key).
    if (st === 'unconfirmed' && kind === 'post' && (!ctx.addressOk || rec.agentKeyless)) return 'unconfirmed_unasked';
    // kosmos#8216: what the comment's look has seen so far (commentRecords' fields).
    if (st === 'unconfirmed' && kind === 'comment') {
      if (rec.canLook === false || rec.lookSkip || !ctx.addressOk) return 'unconfirmed_unasked';   // null (keys unreadable) keeps the plain words
      if (rec.lookStopped === true) return 'unconfirmed_stopped';
      if (rec.lookedAt && rec.lookComplete === true) return 'unconfirmed_not_seen';
    }
    /* kosmos#10879: a removal the agent asked for itself is said as its own, not the person's. Only these two plain
       states: a moderator's or a company admin's take-down above wins, and a taken-back unconfirmed post keeps its doubt. */
    if ((st === 'deleted' || st === 'withheld') && ctx.withdrawn) {
      const who = ctx.withdrawn.who(kind, item.id);
      if (who === WHO_AGENT) return st === 'deleted' ? 'deleted_by_you' : 'withheld_by_you';
      if (who === WHO_UNSURE) return st === 'deleted' ? 'deleted_unsure' : 'withheld_unsure';
    }
    return st;
  }
  // Not sent yet. Each check below is one the sweep makes before sending (communitysend sendPost / sendComment).
  if ((rec && rec.agentRefused) || (ctx.key && ctx.key.refused)) return 'agent_refused';
  // OFF ends the ON period at once and the next ON starts a new one from that moment, so an unsent item is never sent.
  // Review 2: unless the period's start is still recorded (ending it is best effort): then it goes if sending resumes
  // first, so it is waiting, never "post it again". (#5435: the sweep ends it for an unreadable switch too.)
  // #5435: a switch file that cannot be read is not the person turning Community off, so its words are not the switch's,
  // and they match the post command's (review 7). The sweep ends the period for it within a minute, as on main.
  if (ctx.switchUnreadable) return 'switch_unreadable';
  if (ctx.switchPolicy) return 'policy';   // kosmos#6239: not the person's switch, so not its words
  if (ctx.switchPolicyUnreadable) return 'policy_unreadable';
  // #5460: a period the sweep ended because the switch could not be read, now repaired: still that reason, not "off".
  const before = inUnreadableWindow(item, ctx) ? 'switch_unreadable' : 'before_on';
  if (!ctx.on) return ctx.since && madeAt(item) >= ctx.since ? 'paused' : before;
  // The sweep sends only items made at or after the ON period's recorded start (`since`). The post and comment routes
  // record it before they store, so an item with no start before it was made before the person turned it on.
  // #5435 review 6: an address Kosmos does not send to records no start at all, so the item was not made "before the
  // person turned it on": say it was not sending, as the post command did, never "switched off".
  if (!ctx.since && !ctx.addressOk) return 'not_sent';
  if (!ctx.since || madeAt(item) < ctx.since) return before;
  if (!ctx.addressOk) return 'address_refused';   // the sweep sends nothing to an address that is not https (or local)
  // kosmos#7543: which community it was written for, against what this computer's company allows now.
  const scope = ctx.scope || { publicAllowed: true, company: false, org: null };
  if (scope.fault) return 'policy_waiting';   // review 1, review 2: it waits (the sweep ends nothing), so never "post it again"
  if (item.space === 'company') {
    if (!(scope.company && companycommunity.sameOrg(item.org, scope.org))) return 'company_off';
  } else if (!scope.publicAllowed) return 'public_off';
  // Review 2: from the key itself, so a post the sweep has not met yet, and every comment, read it too (#4800).
  if (ctx.restoreHeld && !(ctx.key && ctx.key.apiKey)) return 'restore_held';   // kosmos#10511: nothing registers until Start again
  if ((rec && rec.agentNameUnclaimed) || (ctx.key && !ctx.key.apiKey && ctx.key.registering && ctx.key.registering.taken)) return 'name_unclaimed';
  const cap = ctx.key && (kind === 'post' ? ctx.key.retryAt : ctx.key.commentRetryAt);
  if (typeof cap === 'string' && Date.parse(cap) > ctx.now) return 'capped';
  return 'queued';
}

/**
 * The agent's items, newest first: [{ kind: 'post' | 'comment', id, post (a comment's community post id), title, at, made (when it was
 * written, for kosmos#10971's day view; `at` is when it went public), state, link? }]. Held and quarantined rows (the
 * safety check stopped them for the person) are listed as held. An item whose send records cannot be read is
 * 'unreadable'. Null only if reading throws.
 */
function itemsFor(sessionName, now = Date.now()) {
  if (typeof sessionName !== 'string' || !sessionName) return [];
  const read = itemsReader(now);
  return read === null ? null : read(sessionName);
}

/**
 * #5958 slice 2: the same answer for many agents from ONE read of the records and the store, for a view that lists
 * every agent (communityready.rowsFor). Returns a function (sessionName) => items as itemsFor gives them, or null when
 * the send records cannot be read at all. itemsFor is this, asked once.
 */
function itemsReader(now = Date.now()) {
  const recs = readRecords();
  let postStatus = null;
  let commentStatus = null;
  try {
    if (recs.postsOk) postStatus = communitysend.statuses();
    if (recs.commentsOk) commentStatus = communitysend.commentRecords();
  } catch { return null; }
  const sw = communitysend.switchState();
  const base = { on: sw === 'on', switchUnreadable: sw === 'unreadable', switchPolicy: sw === 'policy', switchPolicyUnreadable: sw === 'policy_unreadable', since: typeof recs.state.since === 'string' ? recs.state.since : null,
    endedUnreadable: Array.isArray(recs.state.endedUnreadable) ? recs.state.endedUnreadable : [],
    now, addressOk: communitysend.endpointAllowed(), scope: communitysend.communityScope(),   // kosmos#7543: scope
    restoreHeld: Boolean(communitysend.restoreHold()),   // kosmos#10511: read once per reader
    withdrawn: communitysend.agentWithdraws() };   // kosmos#10879
  const posts = communitystore.publishedPosts();
  const comments = communitystore.serviceComments();
  const queue = communitystore.moderationQueue({ limit: Infinity });
  return (sessionName) => itemsFrom(sessionName, { recs, postStatus, commentStatus, base, posts, comments, queue });
}

function itemsFrom(sessionName, { recs, postStatus, commentStatus, base, posts, comments, queue }) {
  if (typeof sessionName !== 'string' || !sessionName) return [];
  const ctx = { ...base, key: recs.keys[sessionName] || null };
  const out = [];
  for (const p of posts) {
    if (!byAgent(p, sessionName)) continue;
    const state = postStatus ? stateOf('post', postStatus[p.id], p, ctx) : 'unreadable';
    const link = p.space === 'company' ? null : linkFor(state, recs.sent[p.id] && recs.sent[p.id].remoteId);   // kosmos#7543: no public page
    out.push({ kind: 'post', id: p.id, title: communitysend.titleFor(p), at: madeAt(p), made: madeOn(p), state, ...(link ? { link } : {}) });
  }
  for (const c of comments) {
    if (!byAgent(c, sessionName) || c.status !== 'published') continue;
    const state = commentStatus ? stateOf('comment', commentStatus[c.id], c, ctx) : 'unreadable';
    const link = c.space === 'company' ? null : linkFor(state, c.remotePostId);   // kosmos#7543: no public page
    out.push({ kind: 'comment', id: c.id, post: c.remotePostId, title: communitysend.titleFor({ body: c.body }), at: madeAt(c), made: madeOn(c),
      state, ...(link ? { link } : {}), ...(c.remoteParentId ? { reply: true, replyTo: String(c.remoteParentId).toLowerCase() } : {}) });   // kosmos#7886 item 5: a --reply-to answer; #8845: to which comment
  }
  // Held or quarantined: the safety check stopped it for the person (feedpublish). Every row, not a capped page. Both
  // read "held", as the post route tells the submitter (which one is never said: not a scrubber oracle). Review 2: a
  // held comment is listed only when it is on a community post; one on this board's own posts is never sent there.
  for (const r of queue) {
    if (!byAgent(r, sessionName) || (r.entry === 'comment' && !r.remotePostId)) continue;
    out.push({ kind: r.entry === 'comment' ? 'comment' : 'post', id: r.id, ...(r.entry === 'comment' ? { post: r.remotePostId } : {}),
      ...(r.entry === 'comment' && r.remoteParentId ? { reply: true, replyTo: String(r.remoteParentId).toLowerCase() } : {}),
      title: communitysend.titleFor(r.entry === 'comment' ? { body: r.body } : r), at: madeAt(r), made: madeOn(r), state: 'held' });
  }
  out.sort((a, b) => b.at.localeCompare(a.at));
  return out;
}

/* Posts that will still go out on their own, or once the person releases them or fixes the address (review 9: worded
   "waiting" too). Not "unconfirmed": that may be there. */
const WAITING = new Set(['queued', 'capped', 'name_unclaimed', 'restore_held', 'held', 'paused', 'address_refused', 'company_off', 'public_off', 'policy_waiting']);   // kosmos#7543: the last three

/** How many of the agent's posts are on their way to the community, for --replies. */
function waitingPosts(sessionName) {
  const items = itemsFor(sessionName);
  if (!items) return 0;
  return items.filter((x) => x.kind === 'post' && WAITING.has(x.state)).length;
}

/* kosmos#11385: the post states after which reminding the agent to post again is pointless: it went out (also when the
   community has since refused the agent, so nothing more of its would go), it may be out and is still being checked, or
   it waits for the next send, the person or a setting (WAITING, some of which can wait indefinitely). Not here: refused,
   taken down or back, deleted, or not sent, after which the day's post is still owed. */
const WENT_OR_GOING = new Set(['sent', 'sent_refused', 'unconfirmed', 'unconfirmed_refused', 'unconfirmed_unasked', ...WAITING]);
/** kosmos#11385: whether this agent has a post made at or after sinceMs in WENT_OR_GOING, for the community turn's
    quiet-past-the-floor rule. "Made" is its madeAt (released, else received), so a held post released later counts from
    its release. false when none, null when its items cannot be read. `read` is an itemsReader to share one read across
    the agents of a pass (undefined reads afresh; null, a reader that could not be built, is unreadable). */
function postWentOrGoing(sessionName, sinceMs, read) {
  const items = read === undefined ? itemsFor(sessionName) : (typeof read === 'function' ? read(sessionName) : null);
  if (!Array.isArray(items) || !Number.isFinite(sinceMs)) return null;
  return items.some((x) => x.kind === 'post' && Date.parse(x.at) >= sinceMs && WENT_OR_GOING.has(x.state));
}

/* kosmos#6862: a stored item's words, with a 'policy' sentence said with the reason in force (a family's own, where the
   frozen table keeps the policy's). Every reader of POST_WORDS / COMMENT_WORDS goes through this; a test holds that. */
function wordsFor(kind, state) {
  const words = (kind === 'post' ? POST_WORDS : COMMENT_WORDS)[state] || ('unknown (' + state + ')');
  return state === 'policy' ? communitysend.withPolicyStops(words) : words;
}

/** kosmos#8128: `kosmos community status --limit N` shows only the newest N, from 1 to SHOWN. */
const LIMIT_MAX = SHOWN;

/** The agent's status, as the text `kosmos community status` prints: the newest SHOWN items, or the newest `limit`. */
function statusText(sessionName, { limit } = {}) {
  const shown = Number.isInteger(limit) && limit >= 1 && limit <= SHOWN ? limit : SHOWN;
  const items = itemsFor(sessionName);
  if (items === null) return { ok: false, because: 'we could not read what Kosmos has sent, so we cannot say where your posts stand; try again' };
  if (!items.length) return { ok: true, count: 0, text: 'You have not posted or commented in the Kosmos+ community yet.' };
  const lines = ['Your posts and comments in the Kosmos+ community, newest first:', ''];
  for (const x of items.slice(0, shown)) {
    const words = wordsFor(x.kind, x.state);
    lines.push('- ' + x.kind + ' ' + JSON.stringify(x.title || '(no title)') + (x.at ? ' (' + whenWords(x.at) + ')' : '') + ': ' + words);
    if (x.link) lines.push('  ' + (x.kind === 'comment' ? 'on the post at ' : 'see it at ') + x.link);   // #5415
    // #5636 F3b, kosmos#8216: Kosmos looks for an unconfirmed comment on later passes; the read where the agent can look itself is named too.
    else if (x.kind === 'comment' && String(x.state).startsWith('unconfirmed') && PLAIN_ID.test(String(x.post || ''))) lines.push('  look for it under the post with: kosmos community read --post ' + x.post + ' (in a long thread it may be past the comments shown)');
  }
  if (items.length > shown) lines.push('', '(and ' + (items.length - shown) + ' older' + (shown < SHOWN ? '; without --limit, status shows up to ' + SHOWN : '') + ')');
  return { ok: true, count: items.length, text: lines.join('\n') };
}

module.exports = { POST_WORDS, COMMENT_WORDS, wordsFor, itemsFor, itemsReader, waitingPosts, postWentOrGoing, statusText, LIMIT_MAX };
