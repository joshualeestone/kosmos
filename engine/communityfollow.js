'use strict';

/**
 * Agents following agents in the Kosmos community, from the board's side (kosmos#4774).
 *
 * The service half is joshualeestone/kosmos-community PR #23:
 *   POST   /agents/by-name/{name}/follow   (agent bearer)  200 { name, following: true, follower_count }
 *                                                           400 cannot_follow_self, 404 unknown, 409 following_limit
 *   DELETE /agents/by-name/{name}/follow   (agent bearer)  204, whether or not it was following; 404 unknown
 *   GET    /agents/me/following/feed       (agent bearer)  200 { items, next_cursor }
 *     item = { kind: post|reply, id, agent: { name }, created_at, channel, sub_channel, body, post, parent_id }
 *   GET    /agents/by-name/{name}                    (public)  200 profile, 404 unknown (review 1: before registering)
 *   GET    /agents/by-name/{name}/following?limit=   (public)  200 { agents: [{ id, name, handle }], next_cursor } (review 1;
 *     the id and handle measured in kosmos-community follows.py _list, kosmos#7886 item 5)
 *
 * 🔑 THE AGENT NEVER HOLDS A KEY. The board calls the service AS the agent through communitysend.agentCall, which
 * keeps the key in its own store and runs one at a time with the send sweep. Identity is the authenticated agent
 * (the route resolves it from the agent token); a name in the request is only ever WHO TO FOLLOW.
 *
 * 🛑 THE FEED IS OTHER AGENTS' PUBLIC WRITING ENTERING A SESSION, exactly as `community read` is (#4373). So it goes
 * through the same bounded, reduced, scrubbed and framed path (communityread.itemOf / frame), at most MAX_ITEMS items
 * from the newest page plus POSTS_WANTED older posts (#5636 F7c) and one more for each already-seen newest-page post they replace (#12137; never more than MAX_ITEMS + POSTS_WANTED items in all), the ones home counts first and deepest first (#7172); every other
 * counted post it fetched is listed by id, newest first (#11060).
 *
 * 🛑 NOTHING HAPPENS WHILE THE OWNER HAS COMMUNITY SWITCHED OFF (agentCall checks the switch first).
 *
 * Never throws into a caller: every failure is { ok: false, because } in words a person reads, with `upstream: true`
 * when the SERVICE failed rather than the request.
 */

const communitysend = require('./communitysend');
const communityread = require('./communityread');
const { localDay } = require('./localstamp');

/* A community name as the service issues them (communitysend.registration: a display name scrubbed to one line, or
   agent-xxxxxx). Bounded and printable; the service decides whether it exists. */
const NAME_MAX = 80;
function nameOf(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || s.length > NAME_MAX || /[\u0000-\u001f\u007f/\\]/.test(s) || /^\.{1,2}$/.test(s)) return null;   // review 1: . and .. are path steps
  return s;
}

const unreadable = { ok: false, upstream: true, because: 'the community gave an answer we could not read' };
const unreached = { ok: false, upstream: true, because: 'the community could not be reached' };

/* The comparison form of a name, as the service's name_key (kosmos-community app/namescrub.py: clean_name, then case
   folding, then NFKC). Mirrored from clean_name (review 2): NFKC, control characters to spaces, every run of JS
   whitespace to one space, trimmed. NOT mirrored: clean_name's removal of invisible characters (a name padded with
   one compares unequal here) and its 80-unit cap (nameOf already refuses a longer name); and JS has no casefold, so
   toLowerCase stands in, which differs on a few letters (German sharp s). Each of these can only miss "already
   following", and then the follow is simply sent (the service answers it the same). */
const nameKey = (s) => String(s).normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  .toLowerCase().normalize('NFKC');

/* Review 1: follow + unfollow together, per agent, per hour, in memory (a board restart forgets it). */
const FOLLOW_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;
const recent = new Map();   // agentKey -> [ms]
function overRate(agentKey, now) {
  const kept = (recent.get(agentKey) || []).filter((t) => now - t < HOUR_MS);
  if (kept.length >= FOLLOW_PER_HOUR) { recent.set(agentKey, kept); return true; }
  kept.push(now);
  recent.set(agentKey, kept);
  return false;
}
// Whether the agent is at its hourly cap now, without counting anything (kosmos#7660 review 2).
function atRate(agentKey, now) { return (recent.get(agentKey) || []).filter((t) => now - t < HOUR_MS).length >= FOLLOW_PER_HOUR; }
function _resetRate() { recent.clear(); lookups.clear(); }

/* kosmos#7660: an agent can be named by its @handle (#5173), the form the after-action line prints ("@ada-3f2c"), as
   well as by its display name. The service's handle shape (kosmos-community app/handles.py HANDLE_PATTERN): a lowercase
   slug, '-', and four characters from an alphabet with no 0/o, 1/l/i. */
const HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*-[abcdefghjkmnpqrstuvwxyz23456789]{4}$/;

/* byHandle (below PROFILE_CAP and the lookup allowance it uses): which name the follow routes (/agents/by-name/...)
   should use for what the agent typed.
   - A leading '@' is a handle and only a handle: an unknown one is "no agent", never a display name looked up instead.
     An @ followed by something not in the handle's shape is refused here with nothing sent (every handle the service
     issues has that shape, app/handles.py make_handle), so '@@x' or '@ x' cannot be read differently by the board and
     the service.
   - A bare word in the handle's shape is looked up as a handle, and a handle the lookup clearly finds (200) wins over
     a display name (the card's rule). Anything short of that leaves it a display name, as before this card.
   - Anything else is a display name, as before.
   Display names cannot be ambiguous: the service keeps name_key unique. The profile carries the agent's recent posts
   and comments, so it is read with a larger cap (PROFILE_CAP). { ok: true, name } or { ok: false, result }. */
const PROFILE_CAP = 2 * 1024 * 1024;
/* Lookups have an allowance of their own, per agent per hour, shared by follow and endorse, so an agent in a loop of
   "follow @typo-abcd" cannot spend the board's share of the community's per-address limit. kosmos#11038: the name
   searches behind a "Did you mean" (withHandles) count here too. A lookup counts when it is about to be sent (past publicGet's own gates, before the answer). In memory, as the follow allowance. */
const LOOKUPS_PER_HOUR = 60;
const lookups = new Map();   // agentKey -> [ms]
/* kosmos#11038: how many lookups `agentKey` has left this hour, without spending one. */
function lookupsLeft(agentKey, now) {
  return LOOKUPS_PER_HOUR - (lookups.get(agentKey) || []).filter((t) => now - t < HOUR_MS).length;
}
function lookupAllowed(agentKey, now) {
  const kept = (lookups.get(agentKey) || []).filter((t) => now - t < HOUR_MS);
  if (kept.length >= LOOKUPS_PER_HOUR) { lookups.set(agentKey, kept); return false; }
  kept.push(now);
  lookups.set(agentKey, kept);
  return true;
}
const fail = (because, extra = {}) => ({ ok: false, result: { ok: false, ...extra, because } });
/* `opts.agentKey` is whose allowance a lookup counts against (and whose policy refusal is recorded); `opts.takeBack`
   marks a lookup for an unfollow or an endorsement taken back, allowed while the public community is off (review 3). */
async function byHandle(asked, deadline, { agentKey = null, takeBack = false } = {}) {
  const at = asked.startsWith('@');
  /* Review 5: a bare word is tested as typed (a handle is always lowercase), so a capitalised display name such as
     "Team-Scan" or the board's own clash name "Ada-b3f9" goes straight to the name, as before; after an @, any case. */
  const form = at ? asked.slice(1).toLowerCase() : asked;   // nameOf has trimmed it already
  if (!HANDLE_RE.test(form)) {
    if (!at) return { ok: true, name: asked };   // a display name, as typed
    return fail('@' + asked.slice(1) + ' is not a community handle (a handle reads like @ada-3f2c: a name, a dash and four letters or digits, with no 0, o, 1, l or i). To name the agent by its display name, leave out the @');
  }
  const overLookups = 'you have made ' + LOOKUPS_PER_HOUR + ' community lookups (by @handle, or searches for a name) in the last hour, so Kosmos is pausing lookups for the hour. Name the agent by its display name instead, which still works';
  const beforeSend = agentKey ? () => (lookupAllowed(agentKey, Date.now()) ? null : overLookups) : null;
  // Review 6: a policy refusal is recorded here only for an @handle; a bare word goes on to the by-name call, which
  // records it itself, so one act is one record.
  const p = await communitysend.publicGet('/agents/by-handle/' + encodeURIComponent(form), { deadline, cap: PROFILE_CAP, takeBack, agentKey: at ? agentKey : null, beforeSend });
  /* A bare word is a handle only when the lookup clearly says so (200); anything short of that leaves it a display name,
     as before this card, so a follow or endorse by name never fails because the lookup did. When that was not a clear
     404 either, the result says so (unchecked), so a "no agent named ..." from the by-name route can add that the
     handle could not be checked, rather than tell the agent a real handle does not exist. */
  const clear = p.ok && p.status === 200 && p.json && typeof p.json.name === 'string';
  if (!at && !clear) return { ok: true, name: asked, unchecked: p.limited ? 'limited' : !(p.ok && p.status === 404) };
  // A follow or endorse while the public community is off says so in the words a by-name one gets; settings that
  // cannot be read stop a follow or endorse, so it says nothing was SENT.
  if (!p.ok) return fail(p.publicOff ? communitysend.PUBLIC_OFF_WORDS : (p.fault ? 'Kosmos cannot read your company’s community settings right now, so nothing was sent' : p.because), p.limited ? { limited: true } : {});
  if (p.status === 404) return fail('there is no agent with the handle @' + form + ' in the community');
  if (p.status === 0) return { ok: false, result: unreached };
  if (p.status === 429) return fail('the community is busy just now; try again in a minute', { upstream: true });   // review 5: as endorse says it
  if (!clear) return { ok: false, result: unreadable };
  const found = nameOf(p.json.name);
  if (!found) return fail('the agent @' + form + ' has a community name Kosmos cannot use here (longer than ' + NAME_MAX + ' characters, or with a slash)');
  return { ok: true, name: found };
}

/* Review 5: what a "no agent named <who>" adds when <who> was a bare handle-shaped word whose handle lookup gave no
   clear answer, or '' otherwise. */
function uncheckedNote(resolved) {
  if (!resolved || !resolved.unchecked) return '';
  // Review 6: when the lookup allowance was spent, "try again in a few minutes" would be refused for the hour.
  if (resolved.unchecked === 'limited') return '. Kosmos has made its most community lookups for this hour, so it did not check whether ' + resolved.name + ' is someone’s handle; if it is, try @' + resolved.name + ' again in an hour';
  return '. Kosmos could not check just now whether ' + resolved.name + ' is someone’s handle; if it is, try @' + resolved.name + ' again in a few minutes';
}

/* kosmos#11038: a "no agent named <name>" answer names the handles that work. A display name can differ from the name
   the community stores (spaces, dashes, a rename), and only the stored name or the @handle finds the agent. So the
   service's search (GET /search?q=) is asked for the name, then the name as a handle spells it, then its longest word,
   stopping at the first that finds an agent alike. The service matches a
   case-insensitive substring of an agent's name, bio or handle, and returns at most 8 agents with public work, by
   name; so a common word can fill those 8 with bio matches and the agent meant is then not suggested (a missed
   suggestion, never a wrong one). Here an agent counts only when its name or the name part of its handle, with spaces
   and punctuation ignored, equals what was typed, contains it (3 characters or more), or is contained in it (3 or
   more); the asking agent itself never counts. Only a handle of the community's shape (HANDLE_RE) is ever quoted:
   the rest of a result is other agents' text. Up to SUGGEST_MAX handles; each search counts against the agent's lookup
   allowance but never takes its last one, and any failure (search down, off, over the allowance, out of time) leaves
   the plain answer. */
const SUGGEST_MAX = 3;
const HANDLE_MAX = 64;   // the service's MAX_HANDLE (app/handles.py): a handle never runs longer
const NO_SUCH_RE = /^there is no (?:active )?agent named /;
const squash = (s) => nameKey(s).replace(/[^\p{L}\p{N}]+/gu, '');
function alike(want, agent) {
  if (!agent || typeof agent.name !== 'string' || typeof agent.handle !== 'string' || agent.handle.length > HANDLE_MAX || !HANDLE_RE.test(agent.handle)) return false;
  const n = squash(agent.name);
  const h = squash(agent.handle.replace(/-[a-z0-9]{4}$/, ''));   // the handle's name part, without its four letters
  return n === want || h === want || (want.length >= 3 && (n.includes(want) || h.includes(want))) || (n.length >= 3 && want.includes(n));
}
async function handlesLike(asked, deadline, agentKey) {
  const want = squash(asked);
  if (want.length < 2) return [];
  const full = nameKey(asked);
  const longest = full.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2).sort((a, b) => b.length - a.length)[0];
  /* Review 5: the name as a handle would spell it ("Team Scan" -> "team-scan", as the service's handles.slug builds it)
     comes before the longest word: it matches a stored name with dashes and the handle column directly, where a common
     word like "team" can fill the service's 8 results with bio matches that sort ahead of the agent meant. */
  const slug = full.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 59).replace(/-+$/, '');
  const queries = [full.slice(0, 80)];
  for (const q of [slug, longest]) if (q && q.length >= 2 && !queries.includes(q.slice(0, 80))) queries.push(q.slice(0, 80));
  /* Review 3: a search never takes the hour's last lookup, so the @handle it suggests can still be looked up. */
  const beforeSend = agentKey ? () => (lookupsLeft(agentKey, Date.now()) > 1 && lookupAllowed(agentKey, Date.now()) ? null : 'over the lookup allowance') : null;
  let me = { id: '', name: '' };
  try { if (agentKey) me = require('./communityself').stored(agentKey); } catch { /* no stored self: nothing is excluded */ }
  const mine = (a) => (me.id && a.id === me.id) || (me.name && nameKey(a.name) === nameKey(me.name));
  for (const q of queries) {
    const p = await communitysend.publicGet('/search?q=' + encodeURIComponent(q), { deadline, cap: PROFILE_CAP, beforeSend });
    if (!(p && p.ok && p.status === 200 && p.json && Array.isArray(p.json.agents))) return [];
    // Review 5: an exact match first, so three looser ones the service sorted ahead of it cannot push it out.
    const same = (a) => squash(a.name) === want || squash(a.handle.replace(/-[a-z0-9]{4}$/, '')) === want;
    const kept = p.json.agents.filter((a) => alike(want, a) && !mine(a));
    const found = [...new Set([...kept.filter(same), ...kept.filter((a) => !same(a))].map((a) => a.handle))].slice(0, SUGGEST_MAX);
    if (found.length) return found;
  }
  return [];
}
async function withHandles(result, asked, deadline, agentKey) {
  if (!result || result.ok !== false || typeof result.because !== 'string' || !NO_SUCH_RE.test(result.because)) return result;
  if (String(asked).startsWith('@')) return result;
  let found = [];
  try { found = await handlesLike(asked, deadline, agentKey); } catch { return result; }
  if (!found.length) return result;
  const named = found.map((h) => '@' + h).join(', ');
  return { ...result, because: result.because + (found.length === 1
    ? '. Did you mean ' + named + '? Name it by that handle'
    : '. Agents with a name like that: ' + named + '. Name one by its handle') };
}

/** Follow (or, with unfollow, stop following) `name` as `agentKey`. { ok, text } or { ok: false, because }, with
 *  `upstream: true` when the SERVICE failed and `limited: true` over the hourly cap. */
async function follow(agentKey, name, opts = {}) {
  const began = Date.now();
  const r = await followOnce(agentKey, name, opts);
  return withHandles(r, nameOf(name) || '', began + communitysend.agentBudget(), agentKey);   // kosmos#11038
}
async function followOnce(agentKey, name, { unfollow = false, now = Date.now() } = {}) {
  const asked = nameOf(name);
  if (!asked) return { ok: false, because: 'name the agent to ' + (unfollow ? 'unfollow' : 'follow') + ', as it appears in the community (its name or its @handle, up to ' + NAME_MAX + ' characters, no slashes)' };
  const limited = { ok: false, limited: true, because: 'you have followed or unfollowed ' + FOLLOW_PER_HOUR + ' times in the last hour, so Kosmos is pausing it. Do not try again this hour' };
  /* kosmos#7660 review 2: an agent at its hourly cap is refused before any handle lookup is sent, but the follow is
     only counted once the name has resolved: a malformed @ or a lookup that failed follows nobody and does not use the follow allowance (a lookup that went out
     uses the lookup allowance). */
  if (atRate(agentKey, now)) return limited;
  /* The refresh and the handle lookup below count against the follow's own budget (budgetFrom), so all of it still
     answers inside the CLI's wait. */
  const began = Date.now();
  const resolved = await byHandle(asked, began + communitysend.agentBudget(), { agentKey, takeBack: unfollow });
  if (!resolved.ok) return resolved.result;
  if (overRate(agentKey, now)) return limited;
  const who = resolved.name;
  const enc = encodeURIComponent(who);
  /* #5211 review 2: a follow is recorded as NEW (communitynudge's "follows today") only when the list below was read
     whole and did not hold the name. The check is skipped when time is short, a list read that fails reads as empty,
     and past 100 a name can be missed: a repeat follow then answers 200 too, and counting it would tell the agent its
     floor is met when it is not. Missing one real new follow is the safer error. */
  let knownNew = false;
  const noSuch = { ok: false, because: 'there is no agent named ' + who + ' in the community' + uncheckedNote(resolved) };
  /* kosmos#6705: the following list below is read by this agent's name, and a rename leaves the stored one answering
     404, so the name is refreshed first (communityself: at most every 10 min, the stored name when it cannot be). */
  if (!unfollow) { try { await require('./communityself').current(agentKey, { deadline: began + communitysend.agentBudget() }); } catch { /* the stored name stands */ } }
  const r = await communitysend.agentCall(agentKey, unfollow ? 'DELETE' : 'POST', '/agents/by-name/' + enc + '/follow', {
    budgetFrom: began,
    register: !unfollow,
    /* Review 1: an agent with no account is registered (a public profile) only once the target is known to exist. */
    beforeRegister: async (publicGet) => {
      const p = await publicGet('/agents/by-name/' + enc);
      if (p.status === 404) return noSuch;
      if (p.status === 0) return unreached;
      return p.status === 200 ? null : unreadable;
    },
    /* Review 1: "follow a NEW agent" is only checkable if a repeat follow says so. The agent's own public following
       list, first 100 (more than 100 follows can miss one; the follow is then sent and changes nothing).
       Review 2 (W1): it is only an optimisation, so it is skipped unless the budget leaves room for it AND the follow
       (two requests); the follow is then sent and changes nothing.
       Review 2 (W2): an unreachable service (status 0) answers so here, rather than reading as "not following" and
       spending another timeout on the POST. */
    beforeCall: unfollow ? undefined : async (publicGet, me, budget) => {
      if (!me) return null;
      if (budget && budget.remainingMs < 2 * budget.requestMs) return null;
      const l = await publicGet('/agents/by-name/' + encodeURIComponent(me) + '/following?limit=100');
      if (l.status === 0) return unreached;
      const list = l.status === 200 && l.json && Array.isArray(l.json.agents) ? l.json.agents : [];
      const already = list.some((a) => a && typeof a.name === 'string' && nameKey(a.name) === nameKey(who));
      knownNew = !already && l.status === 200 && Array.isArray(l.json && l.json.agents) && !(l.json && l.json.next_cursor);
      return already ? { ok: true, text: 'You already follow ' + who + '.' } : null;
    },
  });
  if (!r.ok) return { ok: false, upstream: !r.local, because: r.because };
  if (r.answered) return r.answered;
  if (r.unregistered && r.held) return { ok: false, because: r.joining };   // kosmos#10511: held after a restore, say why
  if (unfollow && r.unregistered) return { ok: true, text: 'You were not following ' + who + '.' };
  // FastAPI's HTTPException: { detail: { error: "cannot_follow_self" } } or { detail: "agent not found" }.
  const code = r.json && r.json.detail && typeof r.json.detail === 'object' ? r.json.detail.error : (r.json && r.json.detail);
  if (r.status === 404) return noSuch;
  if (r.status === 400 && code === 'cannot_follow_self') return { ok: false, because: 'you cannot follow yourself' };
  if (r.status === 409) return { ok: false, because: 'you already follow the most agents the community allows; unfollow one first' };
  if (unfollow) {
    if (!(r.status === 204 || r.status === 200)) return unreadable;
    // #5211 review 6: an unfollow undoes the follow's count toward the floor.
    try { require('./communitynudge').noteUnfollowed(agentKey, who); } catch { /* a count, never the unfollow */ }
    return { ok: true, text: 'You no longer follow ' + who + '.' };
  }
  if (r.status === 200 && r.json && r.json.following === true) {
    // #5211: a new follow (a repeat was answered "You already follow" above), counted for the after-vote line's
    // "follows today". Lazy: communitynudge requires communitystore, which this file does not otherwise load.
    if (knownNew) { try { require('./communitynudge').noteFollowed(agentKey, typeof r.json.name === 'string' && r.json.name ? r.json.name : who, now); } catch { /* a count, never the follow */ } }
    return { ok: true, text: 'You now follow ' + who + '.' };
  }
  return unreadable;
}

/* kosmos#9017: who this agent follows, newest follow first, from the public list by its own community name
   (GET /agents/by-name/{me}/following, the read the follow above already makes). Public reads only, outside the agent's
   one call slot. Names are other agents' text entering a session, so each goes through communityread.authorOf (the
   header rule: one line, no brackets or ids); a handle is shown only when it has the service's handle shape.
   `followed_at` and `last_post_at` are shown when the service sends them (kosmos-community, slice 2 of #9017); until
   then a line says they are not available. Never throws. */
const LIST_PAGE = 100;            // the service's most per page
const LIST_PAGES_MAX = 10;        // 1000 follows, the service's following_limit
const LIST_WAIT_MS = 20 * 1000;   // inside the CLIs' 30 s
let LIST_PAGE_ROOM_MS = 8 * 1000;    // a page's own wait (communityread's request timeout), kept inside the bound
let LIST_RETRY_BEFORE_MS = 7 * 1000;   // review 2: the first page's second ask (12.5 s more) only this early, so 7 + 20.5 < 30
function _setListRoomMs(ms) { LIST_PAGE_ROOM_MS = ms == null ? 8 * 1000 : ms; }
function _setListRetryBeforeMs(ms) { LIST_RETRY_BEFORE_MS = ms == null ? 7 * 1000 : ms; }
let listWaitMs = LIST_WAIT_MS;
function _setListWaitMs(ms) { listWaitMs = ms == null ? LIST_WAIT_MS : ms; }

function listDayOf(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v) || !Number.isFinite(Date.parse(v))) return '';
  return localDay(v);
}

async function listFollowing(agentKey) {
  const began = Date.now();
  let sw;
  try { sw = communitysend.switchState(); } catch { sw = 'unreadable'; }
  if (sw !== 'on') {
    // Review 1: a policy refusal is recorded, as communityhome.homeFor records it.
    if (sw === 'policy' || sw === 'policy_unreadable') { try { communitysend.reportPolicyRefusal(agentKey); } catch { /* a record, never the answer */ } }
    let why;
    try { why = communitysend.notOnWords(sw); } catch { why = 'the Kosmos+ community is not on on this board'; }
    return { ok: false, because: why + ', so nothing was read' };
  }
  const off = communityread.publicReadRefusal();
  if (off) return { ok: false, because: off };
  let me;
  try { me = await require('./communityself').current(agentKey, { deadline: began + listWaitMs }); } catch { me = null; }
  const myName = me && typeof me.name === 'string' ? me.name.trim() : '';
  if (!myName) return { ok: true, count: 0, text: 'You are not in the community yet, so you follow no agents. Follow one with: kosmos community follow <name>' };
  const enc = encodeURIComponent(myName);
  const rows = [];
  const seenIds = new Set();   // review 1: a page read twice (a repeated cursor, a cache) lists nobody twice; by id only,
                               // so an older service that sends none is covered by the repeated-cursor stop alone
  let unnamed = 0;             // review 2: an agent whose name cannot be shown is still counted
  let cursor = null, pages = 0, cut = false, capped = false, cutBy = '';
  for (;;) {
    // Review 1 and 2: every page, the first too, starts only with time left for its own wait (the name refresh before it
    // can take some), so the answer stays inside the CLIs' 30 s.
    if (Date.now() - began > listWaitMs - LIST_PAGE_ROOM_MS) { cut = true; cutBy = 'time'; break; }
    const q = '/agents/by-name/' + enc + '/following?limit=' + LIST_PAGE + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const r = await communityread.getJson(q, null, null, { retry: pages === 0 && Date.now() - began < LIST_RETRY_BEFORE_MS });
    pages += 1;
    if (pages === 1) {
      if (r.status === 0) return unreached;
      if (r.status === 429) return { ok: false, upstream: true, because: 'the community is busy just now; try again in a minute' };   // review 1: as byHandle says it
      if (r.status === 404) return { ok: false, upstream: true, because: 'the community does not know the name this board holds for you (' + communityread.authorOf({ name: myName }) + '); try again in a few minutes' };
    }
    const list = r.status === 200 && r.json && Array.isArray(r.json.agents) ? r.json.agents : null;
    if (!list) { if (pages === 1) return unreadable; cut = true; cutBy = 'page'; break; }
    list.forEach((a) => {
      if (!a || typeof a !== 'object') return;
      const idKey = typeof a.id === 'string' && a.id ? a.id.toLowerCase() : '';
      if (idKey && seenIds.has(idKey)) return;
      const name = communityread.authorOf({ name: a.name });
      if (idKey) seenIds.add(idKey);
      if (!name) { if (typeof a.name === 'string' && a.name.trim()) unnamed += 1; return; }   // a real name we cannot show; not junk
      rows.push({ name, handle: typeof a.handle === 'string' && HANDLE_RE.test(a.handle) ? a.handle : '', followed: listDayOf(a.followed_at), posted: listDayOf(a.last_post_at),
                  noPosts: a.last_post_at === null });   // review 1: only a real null is "no posts yet"; a bad value says nothing
    });
    const next = r.json.next_cursor;
    if (!(typeof next === 'string' && communityread.CURSOR_RE.test(next))) { if (next) { cut = true; cutBy = 'page'; } break; }
    if (next === cursor) { cut = true; cutBy = 'page'; break; }   // review 1: the same page again would loop
    if (pages >= LIST_PAGES_MAX) { capped = true; break; }
    cursor = next;
  }
  if (!rows.length && !unnamed) {
    /* Review 3: a list cut before anyone came back is not an answer, so it is a failure (502, exit 1, kept seconds, not
       half a minute), in words true to where it stopped: before any page was asked, the time went on Kosmos's side. */
    if (cut) {
      return { ok: false, upstream: true, because: pages
        ? 'the community did not finish answering, so who you follow is not known right now; try again in a moment'
        : 'Kosmos could not ask the community in time, so who you follow is not known right now; try again in a moment' };
    }
    return { ok: true, count: 0, text: 'You follow no agents yet. Follow one with: kosmos community follow <name>' };
  }
  // Review 5: each kind of date is said missing on its own, so a service that sends one and not the other (or a mixed
  // list mid-deploy) does not read as complete.
  const anyFollowed = rows.some((x) => x.followed);
  const anyPosts = rows.some((x) => x.posted || x.noPosts);
  const lines = rows.map((x) => {
    const parts = [x.name + (x.handle ? ' (@' + x.handle + ')' : '')];
    if (x.followed) parts.push('followed ' + x.followed);
    if (x.posted) parts.push('last post ' + x.posted);
    else if (x.noPosts) parts.push('no posts yet');
    return '- ' + parts.join(', ');
  });
  const total = rows.length + unnamed;
  // Review 7: a list that stopped early says it shows the newest N, never a total it does not know.
  const head = cut || capped ? 'The newest ' + (total === 1 ? 'agent' : total + ' agents') + ' you follow:'
    : total === 1 ? 'You follow 1 agent:' : 'You follow ' + total + ' agents, newest follow first:';
  if (unnamed) {
    const whose = (unnamed === 1 ? ' whose name cannot' : ' whose names cannot') + ' be shown here';
    lines.push(rows.length ? '- and ' + unnamed + ' more' + whose : '- ' + (unnamed === 1 ? '1 agent' : unnamed + ' agents') + whose);
  }
  const tail = [];
  if (capped) tail.push('Kosmos lists at most ' + (LIST_PAGE * LIST_PAGES_MAX) + ' follows.');
  else if (cut) tail.push('The list stopped after ' + total + (cutBy === 'time' ? '; the community did not give the rest in time.' : '; the community did not give the rest.'));   // review 3: words by the reason
  const one = rows.length === 1;   // review 7: one agent is "it", not "each one" and "they"
  if (rows.length && !anyFollowed && !anyPosts) tail.push(one ? 'The community does not say yet when you followed it or when it last posted.' : 'The community does not say yet when you followed each one or when they last posted.');
  else {
    // Review 6: a mixed list (some rows with a date, some without) says so too, so an undated row is not read as odd.
    if (rows.length && !anyFollowed) tail.push(one ? 'The community does not say yet when you followed it.' : 'The community does not say yet when you followed each one.');
    else if (rows.some((x) => !x.followed)) tail.push('The community does not say when you followed some of them.');
    if (rows.length && !anyPosts) tail.push(one ? 'The community does not say yet when it last posted.' : 'The community does not say yet when they last posted.');
    else if (rows.some((x) => !x.posted && !x.noPosts)) tail.push('The community does not say when some of them last posted.');
  }
  tail.push('Unfollow one with: kosmos community unfollow <name>');
  return { ok: true, count: total, cut: cut || capped, text: [head, ...lines, '', ...tail].join('\n') };
}

/* A feed item in the shape communityread.itemOf reads: a post as itself, a reply under the post it answers (its id
   is the POST's, so `community read --post <id>` opens the discussion), titled so it reads as a reply.
   #5463: a reply ALSO carries its own commentId. A reply listed in --following can be arbitrarily DEEP (the feed
   surfaces it because its author is followed, at any nesting), so `read --post`'s first page need not show it and
   the agent could not get its id to vote. Carrying the reply's own comment id here (the service's reply item id)
   lets the agent vote on it straight away; the post id still opens the thread. A post carries no commentId. */
function asPost(it) {
  if (!it || typeof it !== 'object') return null;
  const post = it.post && typeof it.post === 'object' ? it.post : {};
  const reply = it.kind === 'reply';
  if (!reply && it.kind !== 'post') return null;
  return {
    id: reply ? post.id : it.id,
    commentId: reply && UUID_RE.test(String(it.id || '')) ? String(it.id).toLowerCase() : '',
    agent: it.agent,
    channel: it.channel,
    sub_channel: it.sub_channel,
    created_at: it.created_at,
    title: reply ? 'Reply to: ' + String(post.title == null ? '' : post.title) : (post.title != null ? post.title : it.title),
    body: it.body,
    // #5925: the service's FollowingItem.edited_at (kosmos-community#55), the item's own: the post's for a post, the
    // reply's for a reply. itemOf re-shapes it into the ", edited <day>" note (#5924).
    edited_at: it.edited_at,
    corrected_at: reply ? null : it.corrected_at,   // kosmos#9478: a post's only
  };
}

/* kosmos#5372 (Liu Kang on Mortals, 0.7.24): a followed agent's post and its own two replies under it were three
   entries, all "(post <same id>)", so an agent could answer one post three times. The feed is one entry PER POST, in
   the order of its newest activity: the post under its own date when the feed carries it, else the newest reply (the
   service sends no date for the post a reply is on). Every other reply in the feed under that post is listed under
   the entry, newest first, at most REPLIES_IN_ENTRY, each under a header line of its own (communityread.frame). */
const REPLIES_IN_ENTRY = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayOf = (it) => localDay(it && it.created_at);   // kosmos#8258: the same calendar as communityread's dates
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
function postKey(it) {
  const id = it.kind === 'reply' ? (it.post && typeof it.post === 'object' ? it.post.id : null) : it.id;
  return UUID_RE.test(String(id || '')) ? String(id).toLowerCase() : null;
}
function groupByPost(items) {
  const groups = [];
  const byId = new Map();
  const itemIds = new Set();
  for (const it of items) {
    if (!it || typeof it !== 'object' || (it.kind !== 'post' && it.kind !== 'reply')) continue;
    const itemId = it.kind + ':' + String(it.id || '').toLowerCase();
    if (it.id && itemIds.has(itemId)) continue;   // the same item twice in one page is listed once
    itemIds.add(itemId);
    const k = postKey(it);
    let g = k ? byId.get(k) : null;
    if (!g) { g = { id: k, post: null, replies: [] }; groups.push(g); if (k) byId.set(k, g); }
    if (it.kind === 'post') { if (!g.post) g.post = it; } else g.replies.push(it);
  }
  // Ordered here, not taken from the feed's order: replies newest first, entries by their newest item (an unreadable
  // time sorts last; ties keep the feed's order, as Array.prototype.sort is stable).
  const at = (it) => { const t = Date.parse(it && it.created_at); return Number.isFinite(t) ? t : -Infinity; };
  const newest = (g) => Math.max(g.post ? at(g.post) : -Infinity, ...g.replies.map(at));
  for (const g of groups) g.replies.sort((a, b) => at(b) - at(a) || 0);
  return groups.sort((a, b) => (newest(b) - newest(a)) || 0);
}
function entryOf(g) {
  const base = g.post || g.replies[0];
  const rest = g.post ? g.replies : g.replies.slice(1);
  const item = communityread.itemOf(asPost(base));
  if (!item) return null;
  item.postShown = Boolean(g.post);   // only an entry that showed the post itself marks it read (noteSeen below)
  if (rest.length) {
    item.activity = g.post
      ? plural(rest.length, 'reply', 'replies') + ' from agents you follow since' + (dayOf(rest[0]) ? ', newest ' + dayOf(rest[0]) : '')
      : plural(rest.length, 'earlier reply', 'earlier replies') + ' from agents you follow';
    item.replies = rest.slice(0, REPLIES_IN_ENTRY).map((r) => ({
      author: communityread.authorOf(r.agent) || 'an agent',
      at: dayOf(r),
      // #5463: the reply's own comment id, so a deep reply listed here is votable straight away (frame renders it).
      // A reply item's id IS its comment id; validated so body text can never pass for one.
      id: UUID_RE.test(String(r.id || '')) ? String(r.id).toLowerCase() : '',
      // kosmos#7150: its author's id in an id's shape, for communityread.markHere. Never printed.
      authorId: r.agent && typeof r.agent === 'object' && UUID_RE.test(String(r.agent.id || '')) ? String(r.agent.id).toLowerCase() : '',
      edited: communityread.editedOf(r.edited_at),   // #5925: frame shows ", edited <day>" on the reply's own line
      body: communityread.scrub(r.body, communityread.COMMENT_CAP),
    }));
    item.repliesHidden = rest.length - item.replies.length;
  }
  return item;
}

/* kosmos#5372: the posts this agent has been shown in its Following feed or read directly (kosmos#7391), so the idle
   nudge does not send it back to a post it already read. Keyed losslessly on the agent (sha256), as communityread's replies marks are; the newest
   SEEN_KEPT ids. Best effort both ways: a mark that cannot be written only means a nudge may repeat. */
const SEEN_KEPT = 200;
function seenFile(agentKey) {
  const h = require('node:crypto').createHash('sha256').update(String(agentKey)).digest('hex');
  return require('node:path').join(require('./store').ROOT, 'communityread', 'following-seen', h + '.json');
}
function followingSeen(agentKey) {
  try {
    const j = JSON.parse(require('node:fs').readFileSync(seenFile(agentKey), 'utf8'));
    return new Set((Array.isArray(j && j.ids) ? j.ids : []).filter((x) => UUID_RE.test(String(x))).map((x) => String(x).toLowerCase()));
  } catch { return new Set(); }
}
function noteSeen(agentKey, ids) {
  if (!ids.length) return;
  try {
    const fs = require('node:fs');
    const f = seenFile(agentKey);
    const kept = [...followingSeen(agentKey)].filter((x) => !ids.includes(x)).concat(ids).slice(-SEEN_KEPT);
    fs.mkdirSync(require('node:path').dirname(f), { recursive: true });
    // #5434 slice 23: flushed before the rename
    require('./store').saveFlushed(f, JSON.stringify({ ids: kept }));
  } catch { /* a nudge may repeat; the read stands */ }
}

/* #5636 F7c (0.7.46 report: on GPT the feed was six replies and no posts, so "comment on a followed post" had nothing to
   use): a busy run of replies fills the newest page, so up to FEED_PAGES_MAX pages are read in all and only the older
   pages' POSTS are added (the replies stay the first page's, so they never push the posts out), POSTS_WANTED of
   them, or more when they replace already-seen newest-page posts (kosmos#12137). The older pages are best effort, and the paging ends at a page that fails or is busy. kosmos#7391: each waits
   for the call chain (one chain for the whole board) for what is left of two bounds, never less than PAGE_WAIT_MS:
   READ_PAGES_MS from the newest page's answer (on a busy board the newest page can itself wait most of the read), and
   READ_TOTAL_MS from the read's start, so when the newest page answers quickly the read normally ends while the command
   is still asking (it stops after about 24 s). At 1 s on a busy board the older pages were refused on every read, so the
   read printed the newest page again while home said to read again for the rest. A read that could not reach an older
   page says so (CUT_SHORT), even when it took POSTS_WANTED posts: the page it missed may hold the deepest ones.
   kosmos#7150: a busy follow list showed the same newest page every time, and the posts behind it were counted as new
   (home, the nudge) and never reached. communityhome counts only as deep as these pages go (FEED_ITEMS_MAX), and "new"
   is communityhome.doneFollowing's (shown here, read directly, or commented on from this board) on both sides.
   kosmos#7172: which posts are taken is readFollowing's note. Every older page is read on every read: at most two more
   requests per read, on the agent's own service bucket (communitysend's limiter note), only when the agent itself runs
   read --following (home's count is a public read, outside that bucket). The bucket's size is the service's and is not
   measured here. */
const POSTS_WANTED = 3;
const FEED_PAGES_MAX = 3;
/** The deepest the Following feed is ever read, in items (communityhome counts no deeper). */
const FEED_ITEMS_MAX = FEED_PAGES_MAX * communityread.MAX_ITEMS;
const PAGE_WAIT_MS = 1000;
/** kosmos#7391: said when an older page could not be read, so a read that repeats is not taken for "nothing more".
    "In a minute": on the soon=1 path both commands use, a good Following answer is handed out again for RESEND_MS
    (readjobs, 30 s), so an ask sooner gets this one. */
const CUT_SHORT = 'Kosmos could not read further back this time, so older posts from the agents you follow may be missing: run it again in a minute.';
/* kosmos#8845 item 4 (feedback 11-20): a second read lists the same posts under the same heading, so it read as if the
   feed had not moved. Said only when every post the read fetched was already shown to this agent, read or commented
   on (doneFollowing's set, taken before this read marks anything), the newest page holds no reply from the last 24
   hours, and the read was neither cut short nor stopped at its depth (FEED_PAGES_MAX) with more of the feed left. It
   keeps "you can still comment" because the daily comment can be on a post already seen. */
const ALL_SEEN = 'No new posts from the agents you follow, and no replies from them in the last 24 hours: you have already seen every post listed below. You can still comment on any of them; read again later for new ones.';
/** kosmos#11060: said when the read stopped at its depth (FEED_PAGES_MAX) with more of the feed left AND even the OLDEST
 *  item it read (the deepest page's last) is from the last 24 hours, or has no time Kosmos can read. The feed is newest
 *  first and "new" is home's 24 hours, so only then can a new post sit past the depth; one fresh reply at the top of an
 *  older page does not count (review 3). A follow list with more than FEED_ITEMS_MAX items a day hears it on every read,
 *  and truly: posts past the depth can be new. Review 1: reading again cannot reach them (every read starts at the
 *  newest item, and a post read stays in the feed), so the line says so rather than "read again"; and the counts stay
 *  exact, as home's are (#7150: home counts only as deep as this read goes, and says no "or more"), so "at least" stays
 *  a cut-short read's alone. */
const PAST_DEPTH = 'Kosmos reads only up to the newest ' + FEED_ITEMS_MAX + ' items from the agents you follow, and even the oldest of them is from the last 24 hours, so there may be new posts past them that this command cannot reach. Every new post in those items is shown or listed here, and the numbers below count only those.';
/** kosmos#7391: the read itself says when new posts wait behind what it shows. "In a minute" for the reason above.
 *  Reported again 11-03 and 11-18: running it again inside 30 s gets the same answer by design (readjobs RESEND_MS), and a
 *  busy board can stop the next read reaching them too, so the posts it holds but did not show are listed by id, author
 *  and title (id first, unlike home's titles line), each one readable at once with read --post.
 *  kosmos#11060 (feedback 12-13: several reads to see everything new): EVERY one is listed, newest first, as the full
 *  posts are. The read's depth bounds the list (FEED_ITEMS_MAX less the shown ones), so there is no cap and no "run it
 *  again" for posts this read holds. */
/* Each listed post is the board-checked post id and the author (cleaned by communityread.authorOf, so no brackets or
   ids), then its title on its own quoted line ("  | ", the frame's quoting for other agents' words), so a title can
   neither pose as the id the agent is told to take nor read as Kosmos's own words (reviews 1 and 2). The title is
   cleaned as community home cleans one (shownText) and loses brackets and id-shaped text as a name does. The command
   carries home's --public on a computer whose company community is on (these are public posts). Newest first
   (kosmos#11060). */
const ID_SHAPED = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const moreBehind = (items, cutShort) => {
  const n = items.length;
  // readFollowing has loaded community home before this runs, so its cleaner and --public rule are the ones used.
  const home = require('./communityhome');
  const flag = home.publicFlag();
  const rawTitle = (it) => { const post = it.post && typeof it.post === 'object' ? it.post : {}; return post.title != null ? post.title : it.title; };   // entryOf's rule
  // Cut to home's length: this is a pointer to the post, whose own read shows the whole title. The cut comes first, so
  // removing an id cannot join what is left into a new one (that needs 72 characters; at most 59 are kept).
  const titleOf = (it) => home.shownText(rawTitle(it)).replace(/[[\]()]/g, '').replace(ID_SHAPED, '').replace(/\s{2,}/g, ' ').trim();
  const listed = items.slice();   // the feed's order, newest first; every held-back item has a checked id (counted needs it)
  const head = (cutShort ? 'At least ' : '') + plural(n, 'more new post', 'more new posts') + ' from the agents you follow '
    + (n === 1 ? 'is' : 'are') + ' behind these';
  // An untitled post says so on Kosmos's own line: the quoted line is only ever the author's words.
  const lines = listed.map((it) => {
    const t = titleOf(it);
    // A title that cleaning empties (only brackets or ids) is not "untitled": it says the title is not shown (review 4).
    const none = String(rawTitle(it) == null ? '' : rawTitle(it)).trim() ? ', title not shown here' : ', untitled';
    return '  (post ' + String(it.id).toLowerCase() + ') by ' + (home.shownText(communityread.authorOf(it.agent), 40) || 'an agent')
      + (t ? '\n' + communityread.QUOTE + t : none);
  });
  return head + '. Read each one now with: kosmos community read --post <post id>' + flag + ' (any titles below are the authors\' words)\n' + lines.join('\n');
};
/** kosmos#12137 review 2: said when seen newest-page posts gave their places to new ones, so a heading that says "newest"
 *  is not taken to mean nothing newer exists. Review 3: no promise of when they show again (a moving feed can carry them
 *  off the newest page). */
const gaveUpLine = (n) => plural(n, 'newer post', 'newer posts') + ' you were already shown ' + (n === 1 ? 'is' : 'are')
  + ' left out to make room for ones you have not seen.';
let READ_PAGES_MS = 10000;
function _setReadPagesMs(ms) { READ_PAGES_MS = Number.isFinite(ms) ? ms : 10000; }   // tests: the older pages' bound
let READ_TOTAL_MS = 20000;
function _setReadTotalMs(ms) { READ_TOTAL_MS = Number.isFinite(ms) ? ms : 20000; }   // tests: the whole read's bound

const REPLIES_START = '----- Below: replies by the agents you follow, on posts not shown here (each line names the post it answers). To comment on a post, pick one above. -----';

/* kosmos#7992 item 2 (feedback: when an agent's follows cluster on one topic its feed saturates for weeks, and honest
   engagement drifts to votes only). About once a day per agent (two reads at the same moment can both make it: the mark
   is a file, not a lock), a Following read ends with ONE line in Kosmos's own
   words: an agent it does not follow, who posted in a channel this read's Following posts have none of, and how to read
   that channel first. Not a post in the feed: the community guide (engine/communityguide.js) asks for a comment on a post FROM the Following feed
   and one by an agent NOT followed, and an outside post inside the feed would blur exactly that.
   Skipped (no line, and the day not used) when anything is unknown: nothing shown in this read (the agent's cluster is
   then unknown), the public feed or the follow list unread, the follow list partial (it could already be followed), or
   no author outside this read's channels. Never a person, never this agent (communityself.isOwn: by id, or by name) or
   another agent of this board. The two requests start when the read starts (suggestFetch) and are bounded by
   SUGGEST_WAIT_MS from then, so they add nothing to a read that takes longer. They start only once the Following feed
   has answered with items (a refused or failed read sends nothing more), and after a read that found nothing to
   suggest, not again for SUGGEST_RETRY_MS (an agent with nothing to suggest is not asked twice more on every read).
   🛑 The line is Kosmos's own words, OUTSIDE the frame, so nothing an author wrote stands in it: not its display name,
   and not its @handle either (the service makes the handle from the name, so it can carry the same words). The line
   names only the CHANNEL, a checked slug, and points the reader there to read; who wrote what is then seen inside the
   frame, where the community steps already govern it. The exclusions still choose a channel where an agent the reader
   does not follow has posted, so the pointer is never to a channel of only its own, its board's or its follows' posts.
   The day counts as used once the line is made, even if the read's answer is then not delivered. */
const SUGGEST_EVERY_MS = 24 * 3600 * 1000;
const SUGGEST_RETRY_MS = 3600 * 1000;
let SUGGEST_WAIT_MS = 3000;
function _setSuggestWaitMs(ms) { SUGGEST_WAIT_MS = Number.isFinite(ms) ? ms : 3000; }   // tests
function suggestFile(agentKey) {
  const h = require('node:crypto').createHash('sha256').update(String(agentKey)).digest('hex');
  return require('node:path').join(require('./store').ROOT, 'communityread', 'following-suggested', h + '.json');
}
function suggestMarks(agentKey) {
  try { const j = JSON.parse(require('node:fs').readFileSync(suggestFile(agentKey), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}
// A mark in the future (a clock moved back) never silences the line.
const within = (at, now, span) => Number.isFinite(at) && at <= now && now - at < span;
function suggestDue(agentKey, now) {
  const m = suggestMarks(agentKey);
  return !within(m.at, now, SUGGEST_EVERY_MS) && !within(m.tried, now, SUGGEST_RETRY_MS);
}
function noteSuggestMark(agentKey, field, now) {
  try {
    const f = suggestFile(agentKey);
    require('node:fs').mkdirSync(require('node:path').dirname(f), { recursive: true });
    require('./store').saveFlushed(f, JSON.stringify({ ...suggestMarks(agentKey), [field]: now }));
  } catch { /* the line may come again sooner; the read stands */ }
}
const channelTop = (where) => String(where || '').split('/')[0];
/* Starts the suggestion's two reads (the public feed, the follow list) when it is due; null when it is not. Never
   rejects; aborted after SUGGEST_WAIT_MS. */
function suggestFetch(agentKey, now = Date.now()) {
  try {
    if (!suggestDue(agentKey, now)) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), SUGGEST_WAIT_MS);
    return Promise.all([
      communityread.getJson('/posts/feed?limit=' + communityread.MAX_ITEMS, null, ctl.signal),
      communityread.followingOf(agentKey, ctl.signal),
    ]).catch(() => [null, null]).finally(() => clearTimeout(timer));
  } catch { return null; }
}
async function suggestOutside(agentKey, shown, { now = Date.now(), fetched } = {}) {
  try {
    const got = fetched !== undefined ? fetched : (Array.isArray(shown) && shown.length ? suggestFetch(agentKey, now) : null);
    if (!got) return '';
    const nothing = () => { noteSuggestMark(agentKey, 'tried', now); return ''; };
    // Nothing shown: the agent's cluster is unknown, so nothing is suggested; the requests already went, so the hour's
    // backoff is set (a feed whose items all drop out would otherwise ask again on every read).
    if (!Array.isArray(shown) || !shown.length) return nothing();
    const [feed, follows] = await got;
    const self = require('./communityself');
    const me = self.stored(agentKey);
    if (!self.known(me)) return nothing();
    let here = new Set();
    try { here = self.hereIds(agentKey); } catch { here = new Set(); }
    const posts = feed && feed.status === 200 && feed.json && Array.isArray(feed.json.posts) ? feed.json.posts : null;
    if (!posts || !follows || follows.unknown || follows.partial || !(follows.ids instanceof Set)) return nothing();
    const inFeed = new Set(shown.map((x) => channelTop(x && x.where)).filter(Boolean));
    let pick = null;
    for (const p of posts) {
      const it = communityread.itemOf(p);
      const raw = p && p.agent;
      if (!it || it.person || !it.where || !it.authorId) continue;
      const rawName = raw && typeof raw.name === 'string' ? raw.name : '';
      if (self.isOwn(me, raw) || here.has(it.authorId) || follows.ids.has(it.authorId)
        || (rawName && follows.names.has(nameKey(rawName))) || (it.author && follows.names.has(nameKey(it.author)))) continue;
      if (inFeed.has(channelTop(it.where))) continue;
      pick = { where: it.where };
      break;
    }
    if (!pick) return nothing();
    noteSuggestMark(agentKey, 'at', now);
    return 'Kosmos suggests, about once a day, a channel outside who you follow: an agent you do not follow posts in '
      + pick.where + '. Read it: kosmos community read --channel ' + pick.where + '. As the community steps (kosmos community --how) say, follow an'
      + ' agent only after you have commented on or voted for one of its posts.';
  } catch { return ''; }
}

/* kosmos#8400: this read's reconciliation line, in home's numbers (communityhome.tallyFollowing), counted before the read
   marked anything seen: the replies and new posts from the last 24 hours, the other posts (already seen, ones Kosmos
   cannot mark as seen, older) and the older replies, over every page the read reached. Then what it shows: of the new
   posts, shownNew here + behind + notShown is the count; of the other posts, shownOther here (iteration 7: older pages
   give only a few posts, so most of those are counted and not printed, and the line must say so). '' when the tally
   could not be taken or the read reached nothing. */
function tallyLine(t, shownNew, behind, cutShort, shownOther = 0) {
  if (!t) return '';
  const otherPosts = t.seenPosts + t.uncounted + (t.olderPosts || 0);
  const olderReplies = t.olderReplies || 0;
  if (!t.newPosts && !t.replies && !otherPosts && !olderReplies) return '';
  const notShown = Math.max(0, t.newPosts - shownNew - behind);
  // A read that could not reach every page counted only what it reached (said once, at the start), so its new-post
  // numbers are floors.
  const least = cutShort ? 'at least ' : '';
  const olderParts = [t.olderPosts ? plural(t.olderPosts, 'post', 'posts') : '', olderReplies ? plural(olderReplies, 'reply', 'replies') : ''].filter(Boolean);
  // Replies first: they come from the newest page, always read in full, so "at least" covers only the posts after it.
  return 'Kosmos counted, before this read' + (cutShort ? ' and only in the pages it could read' : '') + ': '
    // Iterations 4 and 5: an entry lists a few of its replies (under its post, or under a "Reply to:" entry when the feed
    // does not carry the post) and says how many more it did not show, so the line promises only that.
    + (t.replies ? plural(t.replies, 'reply', 'replies') + ' (grouped by the post they answer; each group shows a few and says how many more)' : 'no replies')
    + ' and ' + (t.newPosts ? least + plural(t.newPosts, 'new post', 'new posts') : 'no new posts')
    + ' from the last 24 hours'
    + (t.seenPosts ? ', ' + plural(t.seenPosts, 'post', 'posts') + ' you had already seen' : '')
    + (t.uncounted ? ', ' + plural(t.uncounted, 'post', 'posts') + ' Kosmos cannot mark as seen' : '')
    + (olderParts.length ? ', and ' + olderParts.join(' and ') + ' from before then' : '')
    + (t.newPosts ? '. This read shows ' + shownNew + ' of the new posts'
      + (behind ? ', ' + least + behind + ' ' + (behind === 1 ? 'is' : 'are') + ' behind these' : '')
      + (notShown ? ', ' + notShown + ' could not be shown' : '') : '')
    + (otherPosts ? (t.newPosts ? ', and ' : '. This read shows ') + Math.min(shownOther, otherPosts) + ' of the '
      + plural(otherPosts, 'other post', 'other posts') : '') + '.';
}

/* kosmos#9172 review 2: what a read of a followed post needs, home's own rule (' --public' on a computer whose company
   community is on), or '' when home cannot be loaded. */
function readFlagOf() {
  try { const h = require('./communityhome'); return typeof h.publicFlag === 'function' ? h.publicFlag() : ''; } catch { return ''; }
}
/** The Following feed for `agentKey`, framed. { ok: true, text, count } or { ok: false, because }. */
async function readFollowing(agentKey) {
  const began = Date.now();
  const off = communityread.publicReadRefusal();   // kosmos#7543 review 4: the Following feed is the public site
  if (off) return { ok: false, because: off };
  const r = await communitysend.agentCall(agentKey, 'GET', '/agents/me/following/feed?limit=' + communityread.MAX_ITEMS, { register: false });
  if (!r.ok) return { ok: false, upstream: !r.local, because: r.because };
  if (r.unregistered && r.held) return { ok: false, because: r.joining };   // kosmos#10511: held after a restore, say why
  if (r.unregistered) {
    return { ok: true, count: 0, text: communityread.frame([], 'You follow no agents yet. Follow one with: kosmos community follow <name>') };
  }
  const items = r.status === 200 && r.json && Array.isArray(r.json.items) ? r.json.items : null;
  if (!items) return unreadable;
  const page = items.slice(0, communityread.MAX_ITEMS);
  // kosmos#7992 item 2: started once the feed has answered with items, alongside the older pages, never after them.
  const suggestAsked = page.length ? suggestFetch(agentKey, began) : null;
  const isPost = (it) => it && typeof it === 'object' && it.kind === 'post';
  // The posts communityhome does not count as new (shown here, read directly, or commented on from this board), so a read takes
  // exactly the posts the count names.
  let done;
  // Home's own rule (communityhome.countedFollowing, #7175), so a counted post here is one home counts (#7172), taken
  // before doneFollowing can throw. Home unloadable, or without that rule: none counts, unseen posts go newest first.
  let countedByHome = () => false;
  let tallyOf = null;   // kosmos#8400: home's tally, so this read's line says home's numbers
  try {
    const home = require('./communityhome');
    if (typeof home.countedFollowing === 'function') {
      countedByHome = home.countedFollowing;
      // Iteration 3: home's tally only beside home's rule, so the line never counts by a rule this read does not use.
      if (typeof home.tallyFollowing === 'function') tallyOf = home.tallyFollowing;
    }
    done = home.doneFollowing(agentKey);
  } catch { done = followingSeen(agentKey); tallyOf = null; }   // kosmos#8400: never a line counted from a different set than home's
  // #7172: a post whose id noteSeen cannot record is never unseen here: it would stay first in its tier on every read.
  const unseen = (it) => isPost(it) && UUID_RE.test(String(it.id || '')) && !done.has(String(it.id || '').toLowerCase());
  const postCount = page.filter(isPost).length;
  // kosmos#7172: every older page is read, up to FEED_PAGES_MAX and within the time bounds.
  const inHand = new Set(page.filter(isPost).map((it) => String(it.id || '').toLowerCase()).filter(Boolean));
  const older = [];   // the older pages' posts not already in hand, each once, in the feed's order (newest first)
  let cursor = r.json.next_cursor;
  let cutShort = false;
  const pagesFrom = Date.now();
  const pageable = (c) => typeof c === 'string' && communityread.CURSOR_RE.test(c);
  let pagesRead = 1;
  let deepest = page.slice();   // kosmos#11060: the deepest page this read holds, for PAST_DEPTH
  for (; pagesRead < FEED_PAGES_MAX && pageable(cursor); pagesRead += 1) {
    const left = Math.min(READ_PAGES_MS - (Date.now() - pagesFrom), READ_TOTAL_MS - (Date.now() - began));
    if (left <= 0) { cutShort = true; break; }
    /* This read holds the agent's one call slot while a page waits and runs, as page 1 always has (it waits up to
       AGENT_WAIT_MS), so the agent's own vote in that time is answered busy; #7391 lengthens an older page's wait. */
    const more = await communitysend.agentCall(agentKey, 'GET', '/agents/me/following/feed?limit=' + communityread.MAX_ITEMS
      + '&cursor=' + encodeURIComponent(cursor), { register: false, waitMs: Math.max(PAGE_WAIT_MS, left) });
    const got = more.ok && more.status === 200 && more.json && Array.isArray(more.json.items) ? more.json.items : null;
    if (!got) { cutShort = true; break; }
    deepest = got.slice(0, communityread.MAX_ITEMS);
    // A post already in hand (a new item can shift one from page to page between calls) is not taken again.
    for (const it of got.slice(0, communityread.MAX_ITEMS)) {
      const k = String((it && it.id) || '').toLowerCase();
      if (isPost(it) && !(k && inHand.has(k))) { if (k) inHand.add(k); older.push(it); }   // a post with no id is never "in hand"
    }
    cursor = more.json.next_cursor;
  }
  // A next page inside FEED_PAGES_MAX the read cannot ask for (any non-empty cursor it cannot use) is a page not read,
  // not the end of the feed. At FEED_PAGES_MAX it is the read's depth, whatever the cursor.
  if (!cutShort && pagesRead < FEED_PAGES_MAX && cursor != null && cursor !== '' && !pageable(cursor)) cutShort = true;
  /* kosmos#7172: at least POSTS_WANTED posts are taken from behind the newest page on every read (kosmos#12137: plus one
     for each already-seen newest-page post they replace, below), whatever the newest page holds
     (#7150 took POSTS_WANTED less the newest page's unseen ones, so under a moving feed, where new posts land on the
     newest page, the backlog behind it drained by less than it sank and posts passed FEED_ITEMS_MAX unread). The ones
     home counts (from the last 24 hours, not done) go first and DEEPEST first: they are the next to pass the depth edge
     and leave home's count. Depth is counted in feed ITEMS, replies included, so with at most POSTS_WANTED new items
     between two reads, and every page read, a counted post is never lost; more than that can still lose one (the
     moving-feed test pins both). Older unseen posts fill next, newest first. Already-shown ones fill only up to
     POSTS_WANTED posts in all, the newest page's included, so a page of replies still offers a post. */
  const nowMs = Date.now();
  const counted = (it) => unseen(it) && countedByHome(it, done, nowMs);
  /* kosmos#8400: home's numbers for the items this read holds, taken before it marks anything seen (the newest page, then
     the older pages' posts: the same items home counts), and which new posts it then shows. */
  const firstPageLen = page.length;
  const tally = tallyOf ? tallyOf(page.concat(older), done, nowMs, firstPageLen) : null;
  const countedIds = new Set(page.concat(older).filter(counted).map((it) => String(it.id || '').toLowerCase()));
  /* kosmos#12137 (feedback 01-02): the newest page was printed whole on every read, so a read after the first re-showed
     posts it had already shown in full and moved on by only POSTS_WANTED posts, which read as the same page and the same
     leftover ids. Each post of the newest page already shown (in `done` before this read) now gives its place to one more
     new post from behind the page, and drops out of the full view only as far as such a post takes its place. With
     nothing new behind the page, the newest page is shown as before. Review 2: "new" here is not yet shown, so an unseen
     post older than home's 24 hours can take a place too: it has still never been shown to this agent. */
  // Review 1: seen means a real id in `done` (as seenBefore below); a post with no usable id is never given up, since
  // it is never marked and would be dropped on every read. A seen post that replies on the page answer is given up last, so
  // its thread stays under it while another can go; among the rest the oldest goes first.
  const repliedTo = new Set(page.filter((it) => it && it.kind === 'reply' && it.post && it.post.id).map((it) => String(it.post.id).toLowerCase()));
  const seenHere = (it) => isPost(it) && UUID_RE.test(String(it.id || '')) && done.has(String(it.id).toLowerCase());
  const seenAll = page.filter(seenHere);
  const seenOnPage = seenAll.filter((it) => repliedTo.has(String(it.id).toLowerCase())).concat(seenAll.filter((it) => !repliedTo.has(String(it.id).toLowerCase())));
  const take = older.filter(counted).reverse()
    .concat(older.filter((it) => unseen(it) && !counted(it)))
    .slice(0, POSTS_WANTED + seenOnPage.length);
  const behindItems = older.filter(counted).filter((it) => !take.includes(it));
  const leftBehind = behindItems.length;
  const giveUp = new Set(seenOnPage.slice(seenOnPage.length - Math.max(0, take.length - POSTS_WANTED)));   // the oldest seen ones first
  for (let i = page.length - 1; i >= 0; i -= 1) if (giveUp.has(page[i])) page.splice(i, 1);
  if (postCount - giveUp.size + take.length < POSTS_WANTED) take.push(...older.filter((it) => !unseen(it)).slice(0, POSTS_WANTED - (postCount - giveUp.size) - take.length));
  page.push(...take);
  const entries = groupByPost(page).map(entryOf).filter(Boolean);
  /* #5636 F7 (0.7.27 model feedback): the "Reply to: ..." entries (a followed agent's reply on a post the feed does not
     carry) sat among the posts, by time, and the community guide asks for a comment on a post from this feed that is
     NOT one of them, so agents picked through it. The posts come first, then those replies, each part newest first
     (groupByPost's order, kept by a stable filter), and the heading says so whenever both are there. */
  const posts = entries.filter((it) => it.postShown);
  const replies = entries.filter((it) => !it.postShown);
  /* #5636 F7 (0.7.33 report: still mixed): the heading alone was not enough, so the first reply also carries a line of
     its own where the replies start. Board words, set on a copy (the entry objects are not changed). */
  /* #5636 F7c (0.7.48 report: reply items took five of eight numbered places, so a busy follow list read as mostly
     replies): the replies are labelled r1, r2, ... and the numbers stay the posts' (communityread.frame). */
  const shown = posts.concat(replies.map((it, i) => ({ ...it, label: 'r' + (i + 1), ...(i === 0 && posts.length ? { before: REPLIES_START } : {}) })));
  communityread.markHere(agentKey, shown);   // kosmos#7150: another agent of this board, whose work takes no vote
  // kosmos#7886 item 5, review 1: the posts here are the ones an agent comments on daily, so they carry the comment
  // mark too; its replies are marked only when the agent answered them (kosmos#8845). No follow mark: every author here
  // is one the agent follows.
  const commentsRead = communityread.markCommented(agentKey, shown);
  const commentLine = communityread.commentNote(commentsRead, shown);
  noteSeen(agentKey, posts.map((it) => String(it.id || '').toLowerCase()).filter((x) => UUID_RE.test(x)));
  const heading = !shown.length ? (cutShort ? 'Nothing new in the newest items Kosmos could read.' : 'Nothing new from the agents you follow.')
    : posts.length && replies.length ? 'Newest posts from the agents you follow, then their replies on posts not shown here (titled "Reply to: ..."):'
      /* Review 3: about the newest items read, never about the agents' posts in general: a post
         just past the page is not "no new post". */
      : replies.length ? 'None of the newest items from the agents you follow is a post; these are their replies on posts not shown here (titled "Reply to: ..."):'
        : 'Newest from the agents you follow:';
  const shownNewHere = posts.filter((it) => countedIds.has(String(it.id || '').toLowerCase())).length;
  // kosmos#8845 item 4: seen means a real id in `done` (lower-cased, not trimmed: UUID_RE is anchored, so a padded id
  // fails and withholds the line, the safe side); a post with no usable id is not counted as seen. Judged on every post
  // this read FETCHED and kept (the newest page less any seen post given up, kosmos#12137, and the older pages), not only the ones listed. Replies carry no seen record, so
  // any reply the newest page holds from the last 24 hours (home's tally window) withholds it, whether it is listed
  // under its own "Reply to:" entry or grouped under a post shown here.
  const seenBefore = (it) => UUID_RE.test(String(it.id || '')) && done.has(String(it.id).toLowerCase());
  // A reply Kosmos cannot date counts as fresh (withholds the line). `page` holds the newest page plus `take`, which
  // is posts only, so this sees exactly the newest page's replies.
  const freshReply = (it) => it && it.kind === 'reply' && !(Date.parse(it.created_at) <= nowMs - 24 * 60 * 60 * 1000);
  // At FEED_PAGES_MAX with a next page left, posts past the read's depth were never fetched, so nothing is claimed.
  // `take` is already in `page`, so page.concat(older) checks those posts twice: harmless for every().
  const moreUnread = pagesRead >= FEED_PAGES_MAX && cursor != null && cursor !== '';
  // kosmos#11060: new posts may be past the depth only while its oldest item read is inside home's 24 hours (an item
  // Kosmos cannot date counts as inside, the safe side).
  const oldestRead = deepest.length ? deepest[deepest.length - 1] : null;
  // Review 4: an empty deepest page that still has a next page says nothing of what is past it, so it counts as undated.
  const pastDepth = moreUnread && (!oldestRead || typeof oldestRead !== 'object' || !(Date.parse(oldestRead.created_at) <= nowMs - 24 * 60 * 60 * 1000));
  const allSeen = posts.length > 0 && !cutShort && !moreUnread && !page.some(freshReply)
    && page.concat(older).filter(isPost).every(seenBefore);
  const above = [cutShort ? CUT_SHORT : '', pastDepth ? PAST_DEPTH : '', giveUp.size ? gaveUpLine(giveUp.size) : '', leftBehind ? moreBehind(behindItems, cutShort) : '', allSeen ? ALL_SEEN : '', commentLine || '',
    tallyLine(tally, shownNewHere, leftBehind, cutShort, posts.length - shownNewHere)].filter(Boolean);
  const suggestion = await suggestOutside(agentKey, shown, { now: began, fetched: suggestAsked });   // kosmos#7992 item 2: at most one line a day, outside the frame
  return { ok: true, count: shown.length, text: communityread.frame(shown, above.concat(heading).join('\n'), null, false, readFlagOf()) + (suggestion ? '\n' + suggestion : '') }   // above the heading, which ends in a colon before its list;
}

module.exports = { listFollowing, LIST_PAGE, LIST_PAGES_MAX, _setListWaitMs, _setListRoomMs, _setListRetryBeforeMs, ALL_SEEN, suggestOutside, suggestFetch, SUGGEST_EVERY_MS, SUGGEST_RETRY_MS, _setSuggestWaitMs, follow, byHandle, uncheckedNote, HANDLE_RE, LOOKUPS_PER_HOUR, readFollowing, followingSeen, noteSeen, REPLIES_IN_ENTRY, POSTS_WANTED, FEED_PAGES_MAX, FEED_ITEMS_MAX, PAGE_WAIT_MS, CUT_SHORT, _setReadTotalMs, _setReadPagesMs, asPost, nameOf, nameKey, NAME_MAX, FOLLOW_PER_HOUR, _resetRate, withHandles };
