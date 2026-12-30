'use strict';
/**
 * kosmos#7152 slice 2: which agents WOULD move off a Claude account that is running out, and where to. Nothing here
 * moves anything (moving is slice 3b, through engine/accountmove.js); this is the decision, so a person can read it first.
 *
 * PURE: no file, no network, no clock but `nowMs`. Two callers hand it rows: GET /api/accounts (the rows it already
 * builds, with live login checks) and slice 3's sweep (rowsFromReadings, cheap reads only), so both read one rule.
 *
 * THE RULE (the card, slice 2):
 * - AT RISK: weekly usage at or above AT_RISK_PCT that does not reset within RESET_SOON_MS, or a login that has stopped
 *   working (a real call was rejected, or it is signed out).
 * - TARGET: an account a whole set of agents may be moved to at all (bulkTargetable: shared memory, offerable, not an
 *   API key, not at a limit), positively SIGNED IN (signedIn), MEASURED (a current weekly reading), under
 *   TARGET_MAX_PCT, and not the same account.
 *   The lowest usage wins; ties go to the earlier reset, then the folder, so the answer is stable from one read to
 *   the next.
 * - MOVABLE: an agent on an at-risk account that is idle, with no commitment and no open task part, or (kosmos#8048)
 *   one already stopped at its limit, whatever it holds (stoppedAtLimit). The caller decides that with the Assigner's
 *   own tests and passes the answer in.
 * An account that is NOT MEASURED is never a target: a working login is not headroom (the card's 10-24 incident).
 */

/* kosmos#8846: 80, where it was 90. The gentle usage poll (every 30 min) puts up to about two hours between a reading
   and a move (a reading up to a sweep old, a sweep for the empty accounts to be read, and the mover's two sweeps), so
   the headroom has to cover that: 20 points over two hours is a burn of about 10% of a week an hour, where 90 left 5%.
   Not lower: targets must be under TARGET_MAX_PCT (70), and the two need a gap. An account that burns faster still
   runs out, and its agents are then moved off the limit (#8048's rescue). A judgement, from timings; no burn rate was
   measured (no usage history is kept). */
const AT_RISK_PCT = 80;
const TARGET_MAX_PCT = 70;
const RESET_SOON_MS = 6 * 60 * 60 * 1000;
/* Slice 3 (slice 2's review 11): a target this far into its five-hour window would stall the agents sent there for hours. */
const FIVE_HOUR_MAX_PCT = 90;

/* A weekly reading that is current: a number, with a reset still ahead. */
function weeklyNow(row, nowMs) {
  const w = row && row.weekly;
  return !!w && Number.isFinite(w.usedPct) && Number.isFinite(w.resetsAt) && w.resetsAt > nowMs ? w : null;
}

/* A five-hour reading that is current: a number, with its reset still ahead. */
function fiveHourNow(row, nowMs) {
  const f = row && row.fiveHour;
  if (!f || !Number.isFinite(f.usedPct)) return null;
  /* Slice 3 review 9: a reading with no reset time is current (the usage record keeps one only while it is fresh), so a
     99% window with no reset still keeps a target out, rather than failing open. */
  return f.resetsAt === null || (Number.isFinite(f.resetsAt) && f.resetsAt > nowMs) ? f : null;
}

/* The login has stopped working: the live check's own two confirmed states, or (#9031) a login past its last date with
   no known access left (the server's loginEnded, the page's "Login expired"), whatever its badge says. */
function loginStopped(row) {
  const c = row && row.connection;
  if (!c) return false;
  return c.badge === 'rejected' || c.badge === 'signed_out' || c.loginEnded === true;
}

/* The page's acctOfferableTarget, plus (#9031) a login past its last date: only the CONFIRMED-unusable are out (rejected,
   signed out); a row with no connection is offered; a badge-less row falls back to the older state. */
function offerable(row) {
  const c = row && row.connection;
  if (!c) return true;
  if (c.loginEnded === true) return false;   // #9031
  if (c.badge) return c.badge !== 'rejected' && c.badge !== 'signed_out';
  return c.state !== 'none';
}

/* Whether a whole set of agents may be moved onto this row at all, whoever asks (the page's bulk move or this
   decision): the row-only half of the page's old acctBulkTarget, moved here so the two cannot disagree. One test is
   added: a row that says it is not offerable (OpenAI rows carry the field; Claude rows do not today). The "not the
   account they are on" half needs the source and stays with the caller. */
function bulkTargetable(row, nowMs) {
  if (!row || row.provider !== 'anthropic' || !row.dir || !row.memoryShared || row.apiKey) return false;
  if (row.offerable === false || !offerable(row)) return false;
  /* The page's acctWeeklyNow: a reading counts unless its reset has passed (one with no reset time still counts). */
  const w = row.weekly && Number.isFinite(row.weekly.usedPct) && !(Number.isFinite(row.weekly.resetsAt) && row.weekly.resetsAt <= nowMs) ? row.weekly : null;
  if (w && Math.round(w.usedPct) >= 100) return false;   // a full account cannot run them (rounded as its row shows it)
  const f = row.fiveHour;
  if (f && Number.isFinite(f.usedPct) && Math.round(f.usedPct) >= 100 && !(Number.isFinite(f.resetsAt) && f.resetsAt <= nowMs)) return false;
  return true;
}

/* Why this account is at risk, in words for the page, or null when it is not. */
function riskOf(row, nowMs) {
  if (!row || row.provider !== 'anthropic' || row.apiKey) return null;
  if (loginStopped(row)) return 'its login has stopped working';
  const w = weeklyNow(row, nowMs);
  if (!w || w.usedPct < AT_RISK_PCT || w.resetsAt - nowMs <= RESET_SOON_MS) return null;
  /* Review 7: hours rounded UP, so a reset just past 6 h never reads as "6 h" beside a rule that says "within 6 hours";
     past two days, in days. */
  const hours = Math.ceil((w.resetsAt - nowMs) / 3600000);
  const when = hours > 48 ? `${Math.round(hours / 24)} days` : `${hours} h`;
  return `it is at ${Math.round(w.usedPct)}% of its weekly limit, which resets in ${when}`;
}

/* kosmos#8862: a model's own weekly limit. The endpoint names it by its family ("Fable"); a card names the agent's model
   with "Claude" and its version (status.js modelDisplayName: "Claude Fable 5.2"; measured on Agent1s 11-21, the one
   scoped limit seen there, 60 times, is "Fable"), and an id when it has no display name ("claude-fable-5-2", or an older
   "claude-3-5-sonnet-20241022"). So the family is the first word that has a letter in it, without case, once a leading
   "Claude" is dropped, split at spaces and dashes. A name with no such word is no model (review 1: never "3"). */
function modelKey(name) {
  if (typeof name !== 'string') return null;
  const words = name.trim().toLowerCase().replace(/^claude[-\s]+/, '').split(/[\s-]+/);
  return words.find((w) => /[a-z]/.test(w)) || null;
}
/* The row's live scoped limits, resets still ahead. */
function scopedNow(row, nowMs) {
  return (row && Array.isArray(row.scoped) ? row.scoped : [])
    .filter((s) => s && modelKey(s.model) && Number.isFinite(s.usedPct) && Number.isFinite(s.resetsAt) && s.resetsAt > nowMs);
}
/* Review 4: a model limit this full is FULL: what can have stopped an agent. 99.5, not 100, so a 100 that arrives a
   little under is caught (the page shows 99.5 and up as 100%); a whole 99 is not, which fails toward the old rule. */
const MODEL_FULL_PCT = 99.5;
const whenOf = (ms) => { const hours = Math.ceil(ms / 3600000); return hours > 48 ? `${Math.round(hours / 24)} days` : `${hours} h`; };
/* Why an agent on `model` is at risk on this row by its model's own limit alone, or null: that limit at AT_RISK_PCT or
   more, not resetting within RESET_SOON_MS, as the overall rule. An agent whose model is unknown is never at risk this
   way (nothing says which limit it draws on); see targetFor for the other half. */
function modelRiskOf(row, model, nowMs) {
  const k = modelKey(model);
  if (!k || !row || row.provider !== 'anthropic' || row.apiKey) return null;
  const s = scopedNow(row, nowMs).find((x) => modelKey(x.model) === k);
  if (!s || s.usedPct < AT_RISK_PCT || s.resetsAt - nowMs <= RESET_SOON_MS) return null;
  return `its ${s.model} limit is at ${Math.round(s.usedPct)}% of the week, which resets in ${whenOf(s.resetsAt - nowMs)}`;
}
/* Whether a row can take an agent on `model` by its model limits: that model's limit under TARGET_MAX_PCT. An agent
   whose model is unknown is kept off a row where ANY model's limit is at TARGET_MAX_PCT or more (it may be that model). */
function modelRoomOn(row, model, nowMs) {
  const k = modelKey(model);
  const list = scopedNow(row, nowMs);
  return k ? !list.some((s) => modelKey(s.model) === k && s.usedPct >= TARGET_MAX_PCT) : !list.some((s) => s.usedPct >= TARGET_MAX_PCT);
}

/* Two rows are the same account when both name the same login (email and organization): one account can be signed in
   from two folders, and moving between them gains nothing. The rows carry the organization's NAME, not its id, so two
   organizations of one name read as one account: that errs toward not moving, never toward a wrong move. */
function sameAccount(a, b) {
  if (a.dir === b.dir) return true;
  const ea = typeof a.email === 'string' ? a.email.toLowerCase() : null;
  const eb = typeof b.email === 'string' ? b.email.toLowerCase() : null;
  if (!ea || !eb || ea !== eb) return false;
  return !(a.organization && b.organization && a.organization !== b.organization);
}

/* Signed in, positively: the automatic move needs more than the page's include-and-label rule, which also offers an
   account whose check has not answered (review 1: slice 3 must not move agents onto a login that just timed out). */
function signedIn(row) {
  const badge = row && row.connection && row.connection.badge;
  return badge === 'working' || badge === 'signed_in_unverified';
}

/* The best target for agents leaving `from`, or null. */
function targetFor(from, rows, nowMs, skip, model) {
  /* kosmos#8048: skip(dir, fromDir) also gets the account the agents would leave, so a target that would lose them
     skills or hooks can be held (automove's skipTarget). */
  /* Review 1: skip last, after the cheap filters, so the loss check (a folder walk) runs only for a target that could
     really be chosen, and a hold is never said for a full or signed-out account. */
  const ok = rows.filter((r) => !sameAccount(r, from) && bulkTargetable(r, nowMs) && signedIn(r)
    && weeklyNow(r, nowMs) && weeklyNow(r, nowMs).usedPct < TARGET_MAX_PCT
    && !(fiveHourNow(r, nowMs) && fiveHourNow(r, nowMs).usedPct >= FIVE_HOUR_MAX_PCT)
    && modelRoomOn(r, model, nowMs)   // kosmos#8862: the agent's own model must have room there too
    && !(typeof skip === 'function' && skip(r.dir, from.dir)));
  ok.sort((x, y) => (weeklyNow(x, nowMs).usedPct - weeklyNow(y, nowMs).usedPct)
    || (weeklyNow(x, nowMs).resetsAt - weeklyNow(y, nowMs).resetsAt)
    || (x.dir < y.dir ? -1 : x.dir > y.dir ? 1 : 0));
  return ok[0] || null;
}

/* Eligible accounts: Claude subscription accounts (not API keys), working or not: one whose login has stopped is the
   one its agents most need to leave. The setting does nothing with fewer than two. */
function eligible(rows) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && r.provider === 'anthropic' && r.dir && !r.apiKey);
}

/**
 * The decision. `rows`: the Claude account rows (/api/accounts shape: dir, provider, email, organization,
 * memoryShared, offerable, apiKey, connection.badge, weekly, fiveHour, agentsHere.names and .complete).
 * `movable(session)`: whether that agent may move now. `skipTarget(dir)` (optional, slice 3b, kosmos#7548): targets the
 * mover holds; the sweep's record never passes it, so its decisions stay the rule Settings shows. Returns { moves: [{ agent, from, to, why }], held: [{ from,
 * why }], short: [dir], atRisk: [{ from, why, kind: 'usage' | 'login' }] }: `held` names an at-risk account with movable agents but no target,
 * so the page can say nothing could take them; `short` names an at-risk account whose list of agents may be incomplete
 * (review 1), so the page does not read "nothing to move" as the whole truth; `atRisk` names every account at risk,
 * so an at-risk account with no idle agent on it is said, not silent (review 3).
 */
/* kosmos#8862: `modelOf` for decide, from a roster read only when first asked (as movableOnDemand): the agent's model as
   its card names it (modelName, else model), or null when the card or the roster cannot say. Review 2: a fresh session
   that has not replied yet carries no model, only its previous session's (earlierModelName, status.js
   splitModelReading); for which limit it draws on that is the best evidence there is, so it is the last fallback. The
   function also answers `atLimit(session)`: whether the card says the agent is stopped at a usage limit (stoppedAtLimit),
   so decide can act on an agent whose model is unknown but which has plainly hit a limit. */
function modelOfFrom(getCards, nowMs = null) {
  let bySession = null;
  const card = (session) => {
    if (!bySession) {
      let cards = null;
      try { cards = typeof getCards === 'function' ? getCards() : getCards; } catch { cards = null; }
      bySession = new Map((Array.isArray(cards) ? cards : []).filter((c) => c && c.sessionName).map((c) => [c.sessionName, c]));
    }
    return bySession.get(session) || null;
  };
  const str = (v) => (typeof v === 'string' && v.trim() ? v : null);
  const of = (session) => { const c = card(session); return c ? (str(c.modelName) || str(c.model) || str(c.earlierModelName)) : null; };
  /* Review 3: whether that model came only from the previous session, so decide can trust it less (an agent can switch
     models between sessions, or the previous one was another runner's). */
  of.earlier = (session) => { const c = card(session); return !!c && !str(c.modelName) && !str(c.model) && !!str(c.earlierModelName); };
  of.atLimit = (session, limitFull = false) => { const c = card(session); try { return !!c && stoppedAtLimit(c, Number.isFinite(nowMs) ? nowMs : Date.now(), undefined, { limitFull }); } catch { return false; } };
  return of;
}

function decide({ rows, movable, nowMs, skipTarget, modelOf }) {
  const all = Array.isArray(rows) ? rows.filter((r) => r && r.provider === 'anthropic' && r.dir) : [];
  const moves = [];
  const held = [];
  const short = [];
  const atRisk = [];
  if (eligible(all).length < 2) return { moves, held, short, atRisk };
  /* kosmos#8862: `modelOf(session)` (optional) is the agent's model as its card names it, or null when unknown. */
  const model = (n) => { try { return typeof modelOf === 'function' ? modelOf(n) : null; } catch { return null; } };
  for (const from of all) {
    const names = from.agentsHere && Array.isArray(from.agentsHere.names) ? from.agentsHere.names : [];
    const acctWhy = riskOf(from, nowMs);
    /* kosmos#8862: an account whose overall limit is fine is still at risk for the agents whose own model's limit is
       full there. Each agent carries its own reason; the account's line names the first such model. */
    /* Review 2: an agent whose model cannot be told but which is stopped at a usage limit, on an account whose overall
       limit is fine, almost certainly hit a model's own limit there (the card's stated fallback), so it is at risk by
       the first model limit there that passes the rule. */
    /* kosmos#8877 review 1: whether the limit this agent draws on is FULL now (the account's weekly, or its own model's;
       for a model that is unknown or only a guess, any model's), so a usage-limit report counts only while it is true. */
    const fullNow = (n) => {
      const w = weeklyNow(from, nowMs);
      if (w && w.usedPct >= MODEL_FULL_PCT) return true;
      const k = modelKey(model(n));
      const list = scopedNow(from, nowMs).filter((s) => s.usedPct >= MODEL_FULL_PCT);
      return k && !(typeof modelOf === 'function' && typeof modelOf.earlier === 'function' && modelOf.earlier(n) === true)
        ? list.some((s) => modelKey(s.model) === k) : list.length > 0;
    };
    const atLimit = (n) => { try { return typeof modelOf === 'function' && typeof modelOf.atLimit === 'function' && modelOf.atLimit(n, fullNow(n)) === true; } catch { return false; } };
    /* Review 3: a model read only from the previous session is a guess: it counts for its own limit, but does not stop
       the at-limit inference, and its target is chosen by the stricter unknown-model rule. */
    const earlier = (n) => { try { return typeof modelOf === 'function' && typeof modelOf.earlier === 'function' && modelOf.earlier(n) === true; } catch { return false; } };
    const sure = (n) => (earlier(n) ? null : model(n));   // the model to choose a target by
    /* Review 3: only a model limit that is actually FULL there can be what stopped it (85% stopped nobody). */
    const unknownAtLimitWhy = (n) => ((!modelKey(model(n)) || earlier(n)) && atLimit(n)
      ? (scopedNow(from, nowMs).filter((s) => s.usedPct >= MODEL_FULL_PCT).map((s) => modelRiskOf(from, s.model, nowMs)).find(Boolean) || null) : null);
    const whyFor = (n) => acctWhy || modelRiskOf(from, model(n), nowMs) || unknownAtLimitWhy(n);
    /* Review 5: WHICH limit holds an agent, as a stable identity (null: the account's own; else the model's name, as
       the limit names it), for the record's key. The reason's words carry a countdown, so they change every hour. */
    const limitOf = (n) => {
      if (acctWhy) return null;
      const w = whyFor(n);
      const s = w ? scopedNow(from, nowMs).find((x) => modelRiskOf(from, x.model, nowMs) === w) : null;
      return s ? s.model : null;
    };
    const complete = !!from.agentsHere && from.agentsHere.complete === true;
    /* Review 1: a list that may be short can be missing the very agent on the full model, so with an incomplete list any
       model limit there that passes the rule makes the account at risk (and short), as an overall risk always did. */
    const anyModelWhy = () => scopedNow(from, nowMs).map((s) => modelRiskOf(from, s.model, nowMs)).find(Boolean) || null;
    /* Review 4: from the names in a fixed order, so the model an account is said at risk for does not follow the order
       the roster walk returns them in (it is not sorted), and the record does not flap between two models. */
    const modelWhy = acctWhy ? null : (names.slice().sort().map(whyFor).find(Boolean) || (!complete ? anyModelWhy() : null));
    const why = acctWhy || modelWhy;
    if (!why) continue;
    /* Review 1: `model` marks a risk that is one model's limit alone, so the page can say the agents on that model are
       the ones at risk, not the whole account. */
    const modelOnly = !acctWhy ? (scopedNow(from, nowMs).find((s) => modelRiskOf(from, s.model, nowMs) === modelWhy) || {}).model || null : null;
    atRisk.push({ from: from.dir, why, kind: acctWhy && loginStopped(from) ? 'login' : 'usage', ...(modelOnly ? { model: modelOnly } : {}) });   // review 9: the page words the two apart
    if (!complete) short.push(from.dir);
    /* Review 2: an agent already being moved is not named again. */
    const moving = new Set(from.agentsHere && Array.isArray(from.agentsHere.moving) ? from.agentsHere.moving : []);
    const going = names.filter((n) => !moving.has(n) && whyFor(n) && typeof movable === 'function' && movable(n, { limitFull: fullNow(n) }) === true);
    if (!going.length) continue;
    const stuck = [];
    for (const agent of going.slice().sort()) {
      /* kosmos#8862: each agent's target is judged for its own model, so two agents can go two ways, or one be held. */
      const to = targetFor(from, all, nowMs, skipTarget, sure(agent));
      if (!to) { stuck.push(agent); continue; }
      moves.push({ agent, from: from.dir, to: to.dir, why: whyFor(agent), ...(fullNow(agent) ? { limitFull: true } : {}) });   // kosmos#8877: for the mover's own at-limit checks
    }
    /* Review 1: the held line names who is held, since others on the same account may be moving. Review 2: one entry
       per reason, so an Opus agent is never given the Fable agent's reason. */
    const byLimit = new Map();   // review 5: grouped by which limit holds them, not by the words
    for (const a of stuck) { const k = limitOf(a) || ''; const g = byLimit.get(k) || { why: whyFor(a) || why, agents: [] }; g.agents.push(a); byLimit.set(k, g); }
    for (const [k, g] of byLimit) held.push({ from: from.dir, why: g.why, agents: g.agents, ...(k ? { model: k } : {}) });
  }
  return { moves, held, short, atRisk };
}

/* kosmos#7152 slice 2: put the engine's answer on every Claude row /api/accounts sends, so the page's bulk move reads
   the same rule (review 1: the route's loop is here so a test can reach it). A row the rule cannot read is not a
   target. */
function markTargets(rows, nowMs) {
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object') continue;
    try { r.bulkTargetable = bulkTargetable(r, nowMs); } catch { r.bulkTargetable = false; }
  }
  return rows;
}

/* The card's movable test, as the Assigner decides "free" (and, kosmos#8048, an agent stoppedAtLimit, below): the card reads idle (assigner.idleCard), its commitments
   leave it free (assigner.commitmentsFree), and it holds no open part of a task in ANY project (assigner.hasOpenWork,
   archived ones included). `cards`: the board roster; `records`: every project, or a function that reads them (review
   3: read only when an agent is first asked about); `readCommitment(session)`. An agent that is not on the roster, or
   whose record cannot be read, is not movable.
   Slice 3 (slice 2's review 11): the guide FAILS CLOSED here. The route's walk leaves it out too (skipGuide), but that
   test reads a check that throws as "not the guide", which is wrong for a move. `isGuide(session)` throws when it
   cannot tell; `guideName()` is the name the guide was seeded under, and throws (from movableFor itself, review 10)
   when its record cannot be read.
   kosmos#7548 rule 12: `strict` (the mover's re-check just before a move) THROWS where a check cannot be made (the agent
   gone from the roster, its box, guide check or commitment unreadable), so only "not free" reads as "no longer idle".
   Without it every such case is "not movable", as the decision needs. */
/* kosmos#8048: an agent stopped at its usage limit in the way the mover may act on. The Assigner's failover test
   (assigner.limitedCard: ours, rate_limited, a dated reset more than 10 minutes away), on a reading that is not a
   remembered one (#5949, as idleCard), and not a switched-off swarm (as idleCard, review 3). One function, so
   movableFor and the mover's message cannot disagree about which moves were off the limit. */
function stoppedAtLimit(c, nowMs = Date.now(), assigner = require('./assigner'), { limitFull = false } = {}) {
  /* kosmos#8877: or blocked by Claude Code's own usage-limit report (StopFailure, rate_limit), but ONLY while it is still
     true (review 1). Nothing clears that report within a run, so the card keeps saying it for hours after the reset, and
     the screen cannot tell (the measured Fable stop read idle while still limited). The endpoint can: `limitFull` is the
     caller saying the limit this agent draws on (its account's weekly, or its own model's) is full NOW, and an agent
     cannot have recovered while it is. Only decide() knows that, from the rows, and passes it down. That also keeps a
     five-hour stop on an account whose week is not full from moving anyone (review 1's warning 2). */
  /* kosmos#5036: blocked (the report over a screen that read idle) or rate_limited (the screen now reads the limit too). */
  const reportedLimit = limitFull === true && !!c && c.isNamedOurs === true && (c.state === 'blocked' || c.state === 'rate_limited')
    && c.limitReported === true;
  return (assigner.limitedCard(c, nowMs) || reportedLimit) && !require('./status').stateIsRemembered(c) && !(c.swarm && c.swarm.active === false);
}

function movableFor({ cards, records, readCommitment, assigner = require('./assigner'),
  isGuide = (s) => require('./setup-assistant').isGuideFolderStrict(s),
  guideName = () => require('./setup-assistant').guideNameStrict(), strict = false, nowMs = null }) {
  /* Review 3: a roster that could not be read is not an empty one: the caller says "could not work out". */
  if (!Array.isArray(cards)) throw new Error('the roster could not be read');
  const bySession = new Map(cards.filter((c) => c && c.sessionName).map((c) => [c.sessionName, c]));
  /* Review 10 (slice 3): read once, here, so a guide record that cannot be read makes the whole decision unreadable
     ("could not work out"), not every agent "not idle". */
  const g = guideName();
  const guide = typeof g === 'string' && g ? g.trim().toLowerCase() : null;
  /* kosmos#7621 reviews 2 and 4: a failure about this agent alone says so (perAgent: its card, its box, its commitments
     file); the guide check reads one record every agent shares, so it is everyone's, as a roster or the projects that
     could not be read at all (they throw elsewhere). */
  const cannot = (why, perAgent = true) => { if (strict) throw Object.assign(new Error(why), { perAgent }); return false; };
  return (session, ctx = {}) => {   // kosmos#8877: ctx.limitFull, decide()'s word that the agent's limit is full now
    const c = bySession.get(session);
    if (!c) return cannot('the agent is not on the roster');
    /* kosmos#8048: an agent already stopped at its limit is the one that most needs to move, and it never reads idle, so
       without this the mover only ever helped before the wall. The Assigner's failover test (assigner.limitedCard): our
       agent, reading rate_limited, with a dated reset more than 10 minutes away, so a Claude weekly limit moves and an
       undated five-hour one is waited out. Its open work and commitments do not hold it: its model can serve neither
       where it is. The cost (review 2): the move's restart ends anything it left running (a watcher, a test run), so
       automove tells the person what it had promised. The restart closes the limit's dialog without answering it, so
       never its paid option. A remembered
       reading is not one to act on, as idleCard says (#5949): a Windows capture can hold rate_limited while the agent is
       back mid-turn. Review 1: a person working the limit at the pane themselves is covered only as far as an idle
       agent's is (words in the box after 3 minutes, and the mover's two ticks).
       After the move the agent starts a fresh conversation on the new account holding its open parts. The Prompter's
       agent nudge (engine/agentnudge.js) can send it back to open task parts in live projects, once a stall episode
       opens; nothing re-surfaces its commitments or what was running, which is why the move's message names them.
       Not reached (review 3): a weekly limit under a day from its reset, which Claude Code prints with no date, reads
       as not limited, the same as a five-hour one. Reading undated lines would act on stale ones (#5031). */
    const atLimit = stoppedAtLimit(c, Number.isFinite(nowMs) ? nowMs : Date.now(), assigner, { limitFull: !!ctx && ctx.limitFull === true });   // kosmos#8056: the assigner this call was given
    if (!atLimit && !assigner.idleCard(c)) return false;
    /* Review 2 (slice 3): words sitting unsent in its box are a person's or a peer's, and a restart would drop them. A
       card that cannot say is not movable. Review 5: the card says so only once the same words have sat there for
       status.js's UNSENT_SHOW_MS (3 minutes), so words typed more recently are not seen; the two-tick rule narrows
       that and does not close it. */
    try { if (c.unsentInput) return false; } catch { return cannot('its box could not be read'); }
    /* kosmos#8846: #7548's weakest premise. An idle agent whose footer says a background shell job is running (a test
       run, a watcher) would lose it to the move's restart, so it is not movable while it shows one. An agent at its
       limit still is (#8048 review 2: its model can serve nothing where it is), and the move's message says the restart
       ended what was running. */
    if (!atLimit && (Number(c.backgroundShells) > 0 || Number(c.backgroundTasks) > 0)) return false;   // kosmos#11999: helper agents too
    /* Not from the card: a roster card carries no isGuide (only the status rows are marked); a test pins that. */
    try {
      if (isGuide(session) !== false) return false;
      if (guide && guide === String(session).trim().toLowerCase()) return false;
    } catch { return cannot('whether it is the guide could not be read', false); }
    if (atLimit) return true;
    let rec = null;
    try { rec = readCommitment(session); } catch { return cannot('its commitments could not be read'); }
    const all = typeof records === 'function' ? records() : records;
    /* Review 9: the Assigner's own filter (assigner.js step), so one bad entry in the projects file is skipped rather
       than failing the whole decision. */
    const valid = (Array.isArray(all) ? all : []).filter((p) => p && typeof p.id === 'string');
    return assigner.commitmentsFree(rec) && !assigner.hasOpenWork(session, valid);
  };
}

/* Slice 3: the Claude rows a timer may build, with no live check (listLive must never run on a timer). From
   accounts.list() (`list`) and slice 1's usage record (`readUsage(dir, nowMs)`, fresh only): a fresh record whose
   state is 'ok' is a real usage call that worked for this login, so it stands for signed in; a fresh 401 or 403 (on the
   usage or the profile call) stands for a login that stopped working. A blip after a fresh measurement keeps it signed
   in (review 12, 14: BLIP_STATES only); anything else says nothing (no badge: not a target, and not at risk by login).
   Review 2: that includes usagepoll's other refusals, a 429 above all (the usage
   endpoint's own rate limit, held for six hours since kosmos#8846), an answer it could not read, and a token that belongs to another
   login: none of them says the agents' login has stopped. `agentsOn(dir, isDefault)` gives { names, complete, moving }.
   The record's resets are seconds; rows carry ms, as /api/accounts does. */
const LOGIN_REFUSED = /^((profile-)?http-40[13]|login-ended)$/;   // #9031: login-ended, usagepoll's word for a login past its last date
const BLIP_STATES = /^(http-429|(profile-)?http-5\d\d|unreachable|profile-unreachable|token-expired)$/;
const NO_CREDENTIAL = /^(no-credential|no-token)$/;   // slice 1 cannot read the credential: says nothing about the account
function rowsFromReadings({ list, readUsage, agentsOn, nowMs, sameLogin }) {
  const ms = (w) => (w && Number.isFinite(w.usedPct) ? { usedPct: w.usedPct, resetsAt: Number.isFinite(w.resetsAt) ? w.resetsAt * 1000 : null } : null);
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || typeof a.dir !== 'string' || !a.dir || a.apiKey) continue;
    let rec = null;
    try { rec = readUsage(a.dir, nowMs); } catch { rec = null; }
    /* Review 9, 10: a record written for another login (the folder signed in again since) says nothing about this one.
       `sameLogin(rec, a)` is the board's own rule (usagepoll.sameLogin with the account's organization, as Settings'
       figures use); without it, the email alone. */
    if (rec && typeof rec.email === 'string') {
      let same = true;
      try { same = typeof sameLogin === 'function' ? sameLogin(rec, a) === true : (typeof a.email === 'string' && rec.email.toLowerCase() === a.email.toLowerCase()); }   // review 19: fails closed
      catch { same = false; }
      if (!same) rec = null;
    }
    /* Review 12, 14: signed in when the latest read worked, or when a fresh measurement stands and the latest read was a
       BLIP (BLIP_STATES: a rate limit, a server error, no answer, an expired access token), so one blip on a target does
       not flip the decision to held and back. Any other failed read (signed out, another login's credential, an answer
       that could not be read) is not signed in, whatever figures survive from before it. */
    const refused = !!rec && LOGIN_REFUSED.test(String(rec.state));
    const measured = !!rec && !!(rec.weekly || rec.fiveHour);
    const blip = !!rec && BLIP_STATES.test(String(rec.state));
    /* Review 18: "no credential" is NOT read as signed out (review 16 did, wrongly). Slice 1 says it for any Keychain
       failure too (a timeout, a locked keychain), so one hiccup would have marked every account a stopped login. It
       gives no badge, and the row is unmeasured, which the sweep treats as a gap. */
    const badge = refused ? 'rejected' : (rec && (rec.state === 'ok' || (measured && blip)) ? 'working' : null);
    let here = { names: [], complete: false };
    try { here = agentsOn(a.dir, a.isDefault === true) || here; } catch { here = { names: [], complete: false }; }
    out.push({ provider: 'anthropic', dir: a.dir, label: a.label || null, isDefault: a.isDefault === true,
      email: a.email || null, organization: a.organization || null, memoryShared: a.memoryShared === true, apiKey: false,
      /* Review 9: the figures whatever the latest state. readUsage has already aged them out (FRESH_MS, 90 minutes since kosmos#8846), and slice 1
         keeps the last good ones through a failed read on purpose, so one network blip does not empty the decision. The
         badge alone says whether the latest read worked, and only a 'working' one is ever a target. */
      connection: { badge }, weekly: rec ? ms(rec.weekly) : null, fiveHour: rec ? ms(rec.fiveHour) : null, agentsHere: here,
      /* kosmos#8862: each model's own weekly limit, resets in ms as the others. */
      scoped: rec && Array.isArray(rec.scoped) ? rec.scoped.map((s) => ({ model: s.model, ...ms(s) })).filter((s) => s.usedPct !== undefined) : [],
      /* Review 14, 16, 18, 20: whether this reading can say the account's state: a figure that is still fresh, or a login
         that was refused. Review 20: never after a read that could not get at the credential (no-credential, no-token),
         whatever figures slice 1 copied across from before it, so one Keychain hiccup on a named account is a gap. A fresh record whose figures have aged out (slice 1 rewrites its time on
         every poll, a failed one included) says nothing, so the sweep must not take it for the end of a risk. */
      measured: refused || (measured && !NO_CREDENTIAL.test(String(rec && rec.state))) });   // review 20
  }
  return out;
}

/* Review 8: the movable test, built only when it is first asked (only for an at-risk account with agents on it), so
   a roster that could not be read says "could not work out" only when that matters, not on every read with nothing at
   risk. `build()` returns a movable function, or throws. */
function movableOnDemand(build) {
  let fn = null;
  return (session, ctx) => (fn || (fn = build()))(session, ctx);   // kosmos#8877: ctx (limitFull) passed through
}

module.exports = { MODEL_FULL_PCT, modelKey, modelRiskOf, modelRoomOn, modelOfFrom, decide, movableFor, stoppedAtLimit, movableOnDemand, markTargets, bulkTargetable, eligible, rowsFromReadings, AT_RISK_PCT, TARGET_MAX_PCT, RESET_SOON_MS, FIVE_HOUR_MAX_PCT };
