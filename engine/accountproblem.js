'use strict';

/**
 * #3723: is this agent stopped by its ACCOUNT, and what should the person be told?
 *
 * Josh, 2026-09-25, relaying a user who ran out of OpenAI credits and found out only from the
 * Advanced window: the person should be told where they look. This is the one reading of a board
 * card into "which account problem, in words", used by the agent's Direct Message line (the thread
 * route) and, next, by the note to the person's project manager. Pure: it reads a card, nothing else.
 *
 * Covered states (what the engine can see today):
 *   - rate_limited: out of usage or credits (Codex's messages, #3723), a Gemini API key's daily limit (#4004), or a
 *     Claude usage limit;
 *   - auth_failed: its sign-in stopped working.
 * The vendor's own sentence (the card's stateEvidence) is quoted when there is one, because it
 * carries the vendor's own remedy and link and stays true when their wording changes.
 */

const PROVIDER_NAME = Object.freeze({ codex: 'OpenAI', gemini: 'Gemini', grok: 'Grok', antigravity: 'Google', muse: 'Meta' });   // #3568: the name the person picked is Google's

function providerOf(card) {
  /* #5977: Qwen runs on the codex runner too, so a codex card is Qwen when its launch job's account is a Qwen home
     (create.jobProvider, the one every other Qwen decision reads; review 2: the profile is written best-effort and an
     older agent has none, so it is only the fallback). Any failure to read either keeps the runner's name. */
  if (card && card.runner === 'codex' && card.sessionName) {
    /* Review 3: a job that was read is the answer either way (a stale 'alibaba' profile after a switch to OpenAI must
       not win); the profile speaks only when there is no job to read. */
    // Review 6: through create's memo (this runs for every card on every notify sweep).
    let fromJob = null;
    try { fromJob = require('./create').codexJobProvider(card.sessionName); } catch { fromJob = null; }
    if (fromJob) return fromJob === 'alibaba' ? 'Qwen' : 'OpenAI';
    try { if (require('./store').readProfile(card.sessionName).provider === 'alibaba') return 'Qwen'; } catch { /* no profile */ }
  }
  /* #7206: a claude card is a vendor's (DeepSeek) when its launch job's account is a vendor folder (create.jobProvider,
     the one every vendor decision reads). Any failure to read it keeps the runner's name. */
  if (card && card.runner === 'claude' && card.sessionName) {
    let fromJob = null;
    try { fromJob = require('./create').claudeJobProvider(card.sessionName); } catch { fromJob = null; }
    const v = require('./anthropiccompat').vendorOf(fromJob);
    if (v) return v.name;
  }
  return PROVIDER_NAME[card && card.runner] || 'Claude';
}

function nameOf(card) {
  return (card && (card.name || card.sessionName)) || 'This agent'; // a board card's `name` is its display name
}

// A vendor sentence, trimmed and capped, ready to quote; null when there is none.
function quoted(card) {
  // The vendor's sentence without the screen's own bullet (Codex prints "• " before it).
  const e = card && typeof card.stateEvidence === 'string' ? card.stateEvidence.trim().replace(/^[•●⏺■·\-*\s]+/, '') : '';
  if (!e) return null;
  return e.length > 240 ? e.slice(0, 240) + '…' : e;
}

/**
 * The account problem on this card, or null.
 * { kind: 'usage' | 'signin', provider, notify, text, summary }: `text` is for the person (it may
 * quote the vendor's sentence from the agent's screen); `summary` is Kosmos's own words only, for
 * another agent; `notify` says whether the reading is firm enough to interrupt a manager with it.
 */
function accountProblemOf(card) {
  if (!card || typeof card.state !== 'string') return null;
  const who = nameOf(card);
  const provider = providerOf(card);
  const said = quoted(card);
  /* #4004 (Josh, 2026-09-26): a Gemini API-key agent on Google's daily limit, read from Gemini's own words
     (status.js geminiQuotaReading), so it is firm. Said the way Josh asked: what happened, when it resets, and the
     two ways out. Google's daily limits reset at midnight Pacific time. */
  if (card.state === 'rate_limited' && card.runner === 'gemini' && card.limitFrom === 'gemini') {
    /* While only Gemini's question is up, the limit may be the free daily one or another (a billed key's cap, a model
       with no free quota), so it is said neutrally. Gemini's own "exhausted your
       daily quota" line, shown after that, is a daily limit (free or billed), and gets the reset and the two ways out. */
    if (card.quotaDialog === true) {
      /* Says what is on screen, not what Kosmos will do about it: the sweep that answers Stop can be switched off
         (AGENT_WORKFORCE_GEMINI_QUOTA_OFF, or live execution off), and then "Kosmos is answering" would be false. */
      const text = `${who} has reached a Google usage limit for its API key, so it has stopped at Gemini's question about`
        + ' it. To raise the limit, add billing to the key in Google AI Studio, or use Google Gemini (Google subscription).';
      return { kind: 'usage', provider: 'Gemini', notify: true, text, summary: text };
    }
    /* "Daily", not "free daily" (review round 6): Gemini prints the same line for any daily quota, billed keys too,
       so the screen cannot say which, and "add billing" is advice only for a key that has none yet. */
    /* Google's own quota message after Stop (a model with no free quota, say) is a limit, not the daily one: said
       neutrally, with no reset time (review round 8). */
    if (card.quotaDaily !== true) {
      const text = `${who} has reached a Google usage limit for its API key, so it has stopped. To raise the limit, add`
        + ' billing to the key in Google AI Studio, or use Google Gemini (Google subscription).';
      return { kind: 'usage', provider: 'Gemini', notify: true, text, summary: text };
    }
    const head = `Google's daily limit for ${who}'s API key is used up, so it has stopped.`;
    const todo = ' It resets at midnight Pacific time. To raise it, add billing to the key in Google AI Studio, or use'
      + ' Google Gemini (Google subscription) instead. It picks up again on the next message after that.';
    return { kind: 'usage', provider: 'Gemini', notify: true, text: head + todo, summary: head + todo };
  }
  /* #4588: an Antigravity agent paused on its Google account's shared quota, read from Google's own error through agy's
     hook (status.js quotaPauseUntil), so it is firm. Every agent signed in to that account shares it. Said without "add
     credits": this is a subscription's allowance. */
  if (card.state === 'rate_limited' && card.runner === 'antigravity' && typeof card.quotaUntil === 'string' && Number.isFinite(Date.parse(card.quotaUntil))) {
    const resetAt = Date.parse(card.quotaUntil);
    const hhmm = require('./quotawords').quotaResetWords(resetAt);
    const text = `${who} has used up its Google account's Antigravity quota, which any other Antigravity agent signed in to`
      + ` the same Google account shares, so it has stopped. The quota resets at ${hhmm}.`;
    /* notify: false (review 2). The manager notice asks it to tell the person "so they can fix it", and this clears by
       itself at the reset; a manager on the same account is likely paused too, and would spend the fresh quota on it.
       The card and the Direct Message line already say it. */
    return { kind: 'usage', provider, notify: false, text, summary: text };
  }
  /* #4588 part 3: its own quota reset has passed, but its Google account's shared quota is still paused (status.js
     poolUntil). No "add credits" and no "send it a message": a message now would spend a turn against the empty quota.
     No promise that it carries on by itself either: the resume can be switched off or give up. notify: false, as above. */
  if (card.state === 'rate_limited' && card.runner === 'antigravity' && typeof card.poolUntil === 'string') {
    const resetAt = Date.parse(card.poolUntil);
    // The time only while it is still ahead: a stale card's past time is not said as "paused until".
    const until = resetAt > Date.now()
      ? ' It was reported paused until ' + require('./quotawords').quotaResetWords(resetAt) + '.'
      : '';
    const text = `${who} is waiting for its Google account's shared Antigravity quota, which every Antigravity agent signed`
      + ` in to that account shares.${until}`;
    return { kind: 'usage', provider, notify: false, text, summary: text };
  }
  // #7206 / #9760: the vendor row this provider name belongs to, if it is one (a key vendor, or AWS Bedrock).
  const compatRow = Object.values(require('./anthropiccompat').VENDORS).find((v) => v.name === provider);
  if (card.state === 'rate_limited') {
    /* Which reader saw it. A Codex pane's usage limit comes only from Codex's own sentence, anchored
       at the start of a row (engine/status.js CODEX_LIMIT_MARKERS), so it is a firm reading. Every
       other pane (Claude, and Gemini and Grok, which are read the Claude way) goes through Claude's
       "reached your ... limit" marker, which also matches prose like "reached your context limit": a
       known false match kept on the card. So those are said as "looks like", "context" is dropped,
       and they are not typed into a manager (`notify: false`). */
    const firm = card.runner === 'codex';
    if (!firm && said && /\bcontext\b/i.test(said)) return null;
    /* #9760 piece 1b: Bedrock bills the person's AWS account, which has no credits to add; AWS throttles instead. */
    if (compatRow && compatRow.kind === 'aws') {
      const atext = `It looks like ${who} has hit an AWS limit on ${provider}, so it has stopped. AWS is limiting it; send it a message once the limit resets.`;
      return { kind: 'usage', provider, notify: false, text: atext, summary: atext };
    }
    const head = firm
      ? `${who} has run out of ${provider} usage or credits, so it has stopped.`
      : `It looks like ${who} has hit a ${provider} usage limit, so it has stopped.`;
    // Kosmos's own advice, picked by which kind of message it was (no screen text is used for this).
    const todo = said && /workspace/i.test(said)
      ? ` Ask whoever owns the ${provider} workspace to add credits, and then send it a message.`
      : ` Add credits with ${provider}, or wait until the limit resets, and then send it a message.`;
    return {
      kind: 'usage',
      provider,
      notify: firm,
      // For the person: the vendor's own sentence and link when there is one.
      text: head + (said ? ` ${provider} says: "${said}"` : todo),
      // For another agent: Kosmos's own words only. Screen text is never passed to another agent.
      summary: head + todo,
    };
  }
  if (card.state === 'auth_failed') {
    // #5977: a Qwen account is an endpoint, with no sign-in to renew: what fails is reaching it.
    if (provider === 'Qwen') {
      const qtext = `${who} cannot get answers from its Qwen endpoint, so it cannot do anything. Check that the endpoint is running (for Qwen on this computer, that Ollama is open), then restart it.`;
      return { kind: 'signin', provider, notify: true, text: qtext, summary: qtext };
    }
    /* #9760 piece 1b: a Bedrock account is an AWS profile on this Mac, not a key, and the local check cannot say whether
       AWS accepts it; what usually fails is an expired AWS sign-in. */
    if (compatRow && compatRow.kind === 'aws') {
      const atext = `${who} cannot reach ${provider} with its AWS profile, so it cannot do anything. Sign in to AWS again on this computer (for a single sign-on profile, run aws sso login with that profile in Terminal), then restart it.`;
      return { kind: 'signin', provider, notify: true, text: atext, summary: atext };
    }
    // #7206: a vendor account is a key, with no sign-in to renew: what fails is the vendor refusing it.
    if (compatRow) {
      const vtext = `${who}'s ${provider} key is no longer accepted, so it cannot do anything. Check the ${provider} account in Settings, AI Models (Check now says what ${provider} answers), then restart it.`;
      return { kind: 'signin', provider, notify: true, text: vtext, summary: vtext };
    }
    const text = `${who}'s ${provider} sign-in has stopped working, so it cannot do anything. Open its page and choose Sign in again.`;
    return { kind: 'signin', provider, notify: true, text, summary: text };
  }
  return null;
}

module.exports = { accountProblemOf, providerOf };
