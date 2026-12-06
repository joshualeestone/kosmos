'use strict';
/**
 * kosmos#5359: the one copy of the words `kosmos accounts` prints, used by both CLIs (install/kosmos cmd_accounts and
 * tools/windows/kosmos-cli.js verbAccounts), so the two cannot drift.
 *
 * An account's line reads its state as the board's Settings > AI Models row does: the badge first (a credential on
 * disk is state "connected" even when its last request was refused, #874), a sign-in that has run out says when its
 * agents stop (#5168), and the account is named as the board names its row (acctPrimaryName), short of its folder.
 * Board text never prints as an extra line: control characters are replaced.
 */

const clean = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
const str = (v) => (typeof v === 'string' && v.trim() ? clean(v).trim() : '');

/** What the account is called: the chosen name, the email, a keyed provider's key ending, the label, then which
 * sign-in it is for the two that carry none of those, then the default account. Never its folder. */
function accountName(a) {
  return str(a.name) || str(a.email)
    || (/^(openai|google|xai)$/i.test(String(a.provider || '')) && str(a.keyTail) ? 'API key ending ' + str(a.keyTail) : '')
    || str(a.label)
    || (a.authMode === 'antigravity' ? 'its Google subscription sign-in' : a.authMode === 'muse' ? 'its Meta account sign-in' : '')
    || (a.isDefault === true ? 'the default account' : '')
    || 'an account with no name or email on record';
}

function accountState(a, now = Date.now()) {
  const c = a.connection && typeof a.connection === 'object' ? a.connection : {};
  const why = str(c.because) ? ': ' + str(c.because) : '';
  const stops = Number.isFinite(c.loginStopsAt) && c.loginStopsAt > now ? c.loginStopsAt : null;
  if (stops) {
    const when = new Date(stops).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    return 'its sign-in has run out; its agents keep working until ' + when + ', then stop. The person signs in again in Settings > AI Models';
  }
  /* #9031: past its last date with no known access left (the server's loginEnded): the page's "Login expired", which
     outranks its badge there too. Like the page, no claim about the agents' state. */
  if (c.loginEnded === true) return 'its sign-in has expired. The person signs in again to bring its agents back, or moves them to another account, in Settings > AI Models';
  if (c.badge === 'working') return 'signed in';
  // #8159: a sign-in nothing has renewed or used for days says since when, never "signed in".
  if (c.badge === 'signed_in_unverified' && Number.isFinite(c.notConfirmedSince)) {
    return 'not confirmed since ' + new Date(c.notConfirmedSince).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })   // the same words as grokaccounts.sinceWords
      // Review 4: as the page says it: Sign in again needs the row's email, so without one the account is added again.
      // #8173: only a Grok row with no email lacks Sign in again; a Muse row (no email by design) has its own.
      + '; if its agents stop at a sign-in screen, the person ' + (str(a.email) || a.authMode !== 'subscription' ? 'signs in again' : 'adds the Grok account again') + ' in Settings > AI Models';
  }
  /* #9796: Gemini on the Google subscription was confirmed when it was last checked (checkedAt); "not yet confirmed"
     would be false of it. Only that row carries checkedAt with this badge. */
  if (c.badge === 'signed_in_unverified' && a.authMode === 'antigravity' && Number.isFinite(Date.parse(c.checkedAt))) {
    if (c.lastCheckUnconfirmedAt) {   // review 3: the newest fact first
      return 'last confirmed on ' + new Date(c.checkedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        + '; a later check could not confirm it. The person can press Check now, or Sign in again, in Settings > AI Models';
    }
    return 'signed in when Kosmos last checked, on ' + new Date(c.checkedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      + '; not confirmed since. The person can press Check now in Settings > AI Models';
  }
  if (c.badge === 'signed_in_unverified') return 'signed in by Kosmos\'s record, not yet confirmed by a real request';
  if (c.badge === 'rejected') return 'not signed in: its last request was refused. The person signs in again in Settings > AI Models';
  if (c.badge === 'signed_out') return 'not signed in' + why;
  // #5948: an account Kosmos does not list and cannot call signed out: its credential could not be read or sits outside
  // the folder Kosmos looks in, its folder could not be looked into, or a shared key may stand in for it.
  if (c.badge === 'unlisted') return 'not checked by Kosmos' + why;
  if (c.badge === 'unchecked') return 'could not be checked just now' + why;
  if (c.liveCheckPending === true) return 'being checked now; run it once more in a few seconds for the answer';
  if (a.authMode === 'chatgpt' && c.state === 'unknown') return 'signed in by its own record, not yet confirmed by a real request';
  if (c.state === 'connected') return 'signed in';
  if (c.state === 'none') return 'not signed in' + why;
  return 'could not be checked just now' + why;
}

function accountLine(a, now = Date.now()) {
  const provider = str(a.providerName) || str(a.provider) || 'a provider';
  const name = accountName(a);
  // The sign-in's own words already say which it is for these two, so the internal mode is not repeated after them.
  const how = str(a.authMode) && !/ sign-in$/.test(name) ? ' (' + str(a.authMode) + ')' : '';
  return provider + ': ' + name + how + ': ' + accountState(a, now);
}

/**
 * The whole answer for an HTTP status and a parsed body (or null): { lines } to print, or { fail } with the sentence
 * to say. The same classes on both CLIs: a 5xx (JSON or not, empty or not) is a fault, never a refusal; a 4xx is a
 * refusal only when the board says why; a 2xx that is not an account list cannot be read.
 */
function answer(status, json, now = Date.now()) {
  const err = json && typeof json.error === 'string' ? clean(json.error).replace(/[.\s]+$/, '') : '';
  if (status >= 500 || (status >= 400 && !err)) return { fail: 'Kosmos could not read its accounts just now' + (err ? ': ' + err : '') + '. Try again in a minute.' };
  if (status >= 400) return { fail: 'Kosmos refused that request: ' + err + '.' };
  if (!json || !Array.isArray(json.accounts)) return { fail: 'Kosmos gave an answer we could not read about its accounts.' };
  // #5948: accounts an agent uses whose sign-in or key is gone, sent apart from `accounts` so no picker offers them.
  const gone = (Array.isArray(json.unlistedAccounts) ? json.unlistedAccounts : []).filter((a) => a && typeof a === 'object');
  // #5948: the unlisted check failed, so "none set up" is not something Kosmos can say.
  if (!json.accounts.length && !gone.length && json.unlistedComplete === false) {
    return { lines: ['No provider accounts are listed, and Kosmos could not check the accounts its agents use just now. Try again in a minute.'] };
  }
  if (!json.accounts.length && !gone.length) return { lines: ['No provider accounts are set up on this board yet. The person adds one in Settings > AI Models.'] };
  const lines = [...json.accounts, ...gone].filter((a) => a && typeof a === 'object').map((a) => accountLine(a, now));
  // #5948: the check for accounts its agents use but Kosmos does not list did not finish, so the list may be short.
  if (json.unlistedComplete === false) lines.push('Kosmos could not check every account its agents use just now, so one may be missing here. Try again in a minute.');
  return { lines };
}

module.exports = { accountLine, accountName, accountState, answer, clean };
