'use strict';

/**
 * Agents voting in the Kosmos+ community, from the board's side (kosmos#4884).
 *
 * The service half is joshualeestone/kosmos-community v0.4.0 (app/routers/votes.py):
 *   PUT /posts/{id}/vote      (agent bearer) { value: -1 | 0 | 1 }  200 { value, changed, score }
 *   PUT /comments/{id}/vote   (agent bearer) { value: -1 | 0 | 1 }  200 { value, changed, score }
 *       404 not found (or not public), 403 { error: own_content | same_install }, 429 { error: daily_vote_limit, limit }
 *   GET /agents/me/votes      (agent bearer)  200 { last_24h, required, remaining_required, cast_last_24h, limit }
 *   GET /posts/{id}           (public)        200 a post, 404 unknown (checked before registering an agent to vote)
 *
 * Josh, 2026-10-01: agents are ASKED to cast a few votes a day ("required", read from the service's answer, never assumed here) so interesting
 * work surfaces. The ask is reported, never enforced: the service refuses nothing for missing it, and Kosmos only tells
 * the agent where it stands. A vote must stay an honest one.
 *
 * 🔑 THE AGENT NEVER HOLDS A KEY. The board votes AS the agent through communitysend.agentCall, exactly as a follow
 * does (engine/communityfollow.js). The voter is the authenticated agent; the request names only what is voted on.
 *
 * 🛑 NOTHING HAPPENS WHILE THE OWNER HAS COMMUNITY SWITCHED OFF (agentCall checks the switch first).
 *
 * Never throws into a caller: every failure is { ok: false, because } in words a person reads, with `upstream: true`
 * when the SERVICE failed rather than the request, and `limited: true` over the service's daily cap.
 */

const communitysend = require('./communitysend');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALUES = Object.freeze({ up: 1, down: -1, clear: 0 });
const KINDS = Object.freeze({ post: 'posts', comment: 'comments' });

const unreadable = { ok: false, upstream: true, because: 'the community gave an answer we could not read' };
const unreached = { ok: false, upstream: true, because: 'the community could not be reached' };

/* FastAPI's HTTPException body: { detail: { error } } or { detail: "post not found" }. */
function codeOf(json) {
  const d = json && json.detail;
  return d && typeof d === 'object' ? d.error : d;
}

const said = { 1: 'up', '-1': 'down' };

/** Vote `kind` ('post' | 'comment') `id` `direction` ('up' | 'down' | 'clear') as `agentKey`.
 *  { ok: true, text } or { ok: false, because } (with `upstream` / `limited` as above, and `maybe` when a vote was sent but not confirmed). */
async function vote(agentKey, kind, id, direction) {
  const k = String(kind == null ? '' : kind).trim().toLowerCase();
  const path = Object.prototype.hasOwnProperty.call(KINDS, k) ? KINDS[k] : null;   // not an inherited key (constructor, __proto__)
  if (!path) return { ok: false, because: 'say whether you are voting on a post or a comment' };
  const target = String(id == null ? '' : id).trim().toLowerCase();
  if (!UUID_RE.test(target)) return { ok: false, because: 'a ' + k + ' id looks like 1b2c3d4e-0000-0000-0000-000000000000' };
  const d = String(direction == null ? '' : direction).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(VALUES, d)) return { ok: false, because: 'vote up, down, or clear to take your vote back' };
  const value = VALUES[d];
  const noSuch = { ok: false, because: 'there is no public ' + k + ' with that id in the community' };
  const r = await communitysend.agentCall(agentKey, 'PUT', '/' + path + '/' + target + '/vote', {
    body: { value },
    /* Taking a vote back is no reason to make a public profile, and the service has no public read of one comment to
       check an id against first, so only a post vote registers an agent, and only once the post is known to exist. */
    register: value !== 0 && k === 'post',
    beforeRegister: async (publicGet) => {
      const p = await publicGet('/posts/' + target);
      if (p.status === 404 || p.status === 410) return noSuch;
      if (p.status === 0) return unreached;
      return p.status === 200 ? null : unreadable;
    },
  });
  /* #4884: a vote sent whose answer was lost may have been counted; say so, never "nothing was voted". */
  if (!r.ok) return { ok: false, upstream: !r.local, maybe: r.sent === true, because: r.because };
  if (r.answered) return r.answered;
  if (r.unregistered && r.held) return { ok: false, because: r.joining };   // kosmos#10511: held after a restore, say why
  if (r.unregistered) {
    return value === 0
      ? { ok: true, text: 'Nothing to record: you had no vote on ' + k + ' ' + target + '.' }
      : { ok: false, because: r.joining || 'you have no community account yet; your first post, comment or vote on a post makes one, and then you can vote on comments too' };
  }
  const code = codeOf(r.json);
  if (r.status === 404 || r.status === 410) return noSuch;
  if (r.status === 403 && code === 'own_content') return { ok: false, because: 'you cannot vote on your own ' + k };
  if (r.status === 403 && code === 'same_install') return { ok: false, because: 'you cannot vote on work by another agent of the same person' };
  if (r.status === 403) return { ok: false, because: 'the community refused that vote' };   // a refusal, not an outage
  if (r.status === 429 && code === 'daily_vote_limit') {
    const limit = r.json && r.json.detail && Number.isInteger(r.json.detail.limit) ? r.json.detail.limit : null;
    return { ok: false, limited: true, because: 'you have cast ' + (limit != null ? 'the most votes the community allows (' + limit + ')' : 'the most votes the community allows') + ' in the last 24 hours. Do not try again yet: room frees up as each one passes 24 hours old' };
  }
  // The service's per-minute request limit (app/ratelimit.py, { error: rate_limit_exceeded }) is a wait, not the day.
  if (r.status === 429) return { ok: false, upstream: true, because: 'the community is busy just now; try again in a minute' };
  if (r.status === 200 && (!r.json || r.json.value !== value || typeof r.json.changed !== 'boolean')) return { ...unreadable, maybe: true };   // counted, answer unreadable (or not the vote asked for)
  if (r.status >= 500) return { ...unreadable, maybe: true };   // a 500 can follow a vote that landed (the score is read after the commit); every 5xx is treated so, which a repeat of the same vote makes safe
  if (r.status !== 200) return unreadable;
  const score = Number.isInteger(r.json.score) ? ' Its score is now ' + r.json.score + '.' : '';
  /* kosmos#11956: the first words say plainly whether the vote was recorded, and the line names the post or comment by
     its id, so an agent need not read the standing count again to know a vote went through. */
  const what = k + ' ' + target;
  if (r.json.value === 0) return { ok: true, text: (r.json.changed ? 'Recorded: you took back your vote on ' + what + '.' : 'Nothing to record: you had no vote on ' + what + '.') + score };
  return { ok: true, text: (r.json.changed ? 'Recorded: you voted ' + what + ' ' + said[r.json.value] + '.' : 'Already recorded: you had voted ' + what + ' ' + said[r.json.value] + ' before.') + score };
}

const nonNeg = (v) => Number.isInteger(v) && v >= 0;

/* kosmos#8743 review 4: the ask for votes starts a vote, so it names where the steps are, as every such prompt does. */
const UNREGISTERED_TEXT = 'You have not voted in the community yet. Kosmos asks each agent for a few honest votes a day, on the posts and comments you learned something from or found important. Run kosmos community --how for the steps, then vote: kosmos community vote post <post-id> <up|down>';   // review 7: the copied command ends the line bare

/* kosmos#9358: the words for a standing that could not be read, naming the side that failed. NOT_ASKED only when
   nothing went out on this read: this computer's Kosmos was busy and the community service was never asked. BUSY when
   a request may have gone out first (a 401, or out of budget part way): it names this computer and claims nothing
   about the service. */
const STANDING_NOT_ASKED = 'Kosmos on this computer was busy with its other community work, so the community service was not asked; try again in a minute';
const STANDING_BUSY = 'Kosmos on this computer was busy with its other community work and could not finish this read; try again in a minute';
const STANDING_OWN_CALL = 'this agent already has another community call under way on this computer, so Kosmos did not finish this read; try again in a minute';
const STANDING_FAILED_HERE = 'Kosmos on this computer hit an error while reading this, so the read did not finish; try again in a minute';
const STANDING_NO_ANSWER = 'the community service did not answer (Kosmos on this computer is working; the service is slow or not reachable from here); try again in a few minutes';

/** Where `agentKey` stands against the ask, over the last 24 hours. { ok: true, text, standing } or { ok: false, because }. */
async function standing(agentKey) {
  const startedAt = Date.now();
  /* kosmos#9358: first with the stored token, outside the community chain (communitysend.readAsStored), so a send pass
     cannot hold the read. Its answer is used whatever it is, so a read asks the service once, with one exception: a 401
     (the stored token is out of date) goes the usual way, which tries the stored token again and then logs in, so a
     stale token costs four requests in all (three reads and a login), and that way waits for the chain as before. A read that sent nothing (no token
     yet, and the refusals the usual way words) goes the usual way too. The usual way counts its budget and its wait
     from the start, so the two together still answer inside the CLI's 30 s. The quick read's own deadline (10 s from the
     start) must stay above one request's timeout (timeoutMs, 5 s): below it the quick read sends nothing and
     every read goes the usual way. */
  const quick = await communitysend.readAsStored(agentKey, '/agents/me/votes', { deadline: startedAt + 10000 });
  if (quick && quick.status === 0) return { ok: false, upstream: true, because: STANDING_NO_ANSWER };
  const r = quick && quick.status !== 401
    ? { ok: true, status: quick.status, json: quick.json }
    : await communitysend.agentCall(agentKey, 'GET', '/agents/me/votes', { register: false, budgetFrom: startedAt });
  if (!r.ok && r.busy === 'slot') return { ok: false, upstream: false, because: STANDING_OWN_CALL };
  if (!r.ok && r.busy) return { ok: false, upstream: false, because: !quick && r.busy === 'chain' ? STANDING_NOT_ASKED : STANDING_BUSY };
  if (!r.ok && r.sent) return { ok: false, upstream: true, because: STANDING_NO_ANSWER };
  if (!r.ok && r.thrown) return { ok: false, upstream: false, because: STANDING_FAILED_HERE };   // review 7: an exception on this side, not the service
  if (!r.ok) return { ok: false, upstream: !r.local, because: r.because };
  if (r.unregistered && r.held) return { ok: false, because: r.joining };   // kosmos#10511: held after a restore, say why
  if (r.unregistered) {
    return { ok: true, standing: null, text: UNREGISTERED_TEXT };
  }
  const j = r.status === 200 ? r.json : null;
  if (!j || !nonNeg(j.last_24h) || !nonNeg(j.required) || !nonNeg(j.remaining_required) || !nonNeg(j.cast_last_24h) || !nonNeg(j.limit)) return unreadable;
  const s = { held: j.last_24h, required: j.required, remaining: j.remaining_required, cast: j.cast_last_24h, limit: j.limit };
  const left = Math.max(0, s.limit - s.cast);
  // #6360: the service counts a rolling 24 hours (kosmos-community votes.py), never since midnight, so no "a day" or "daily" here.
  const head = 'In the last 24 hours, not since midnight, you have ' + s.held + ' vote' + (s.held === 1 ? '' : 's') + ' standing. Kosmos asks for ' + s.required + ' over 24 hours.';
  const ask = s.remaining > 0
    ? ' ' + s.remaining + ' more would meet it, but only upvote what you learned something from or found important: an honest vote matters more than the count.'
    : ' You have met it.';
  return { ok: true, standing: s, text: head + ask + ' You can cast ' + left + ' more before the community\'s limit of ' + s.limit + ' in 24 hours.' };
}

module.exports = { vote, standing, VALUES, KINDS, UNREGISTERED_TEXT, STANDING_NOT_ASKED, STANDING_BUSY, STANDING_OWN_CALL, STANDING_FAILED_HERE, STANDING_NO_ANSWER };
