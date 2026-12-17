'use strict';
/**
 * kosmos#11389 slice 2: the one copy of what `kosmos accounts key <gemini|grok> "<account>" --stdin` decides and says,
 * used by both CLIs (install/kosmos cmd_accounts_key and tools/windows/kosmos-cli.js verbAccountsKey), so the two cannot
 * drift. Pure: it never reads a file or the network, and it never sees the key except to put it in the request body.
 *
 *   target(status, json, provider, name) -> { dir, route } | { fail }   which account the name means, from GET /api/accounts
 *   body(dir, key)                       -> the JSON for POST /api/accounts/<route>/key
 *   answer(status, json)                 -> { lines } | { fail }      what the POST's answer says
 *
 * The account is named as `kosmos accounts` prints it (accountline.accountName): the listed accounts AND the ones an
 * agent uses whose key is gone (unlistedAccounts), which are exactly the ones this verb exists for.
 */
const { accountName, clean: lineClean } = require('./accountline');

/* The word a person types, the provider the board's rows carry, the route, and the provider's own name. */
const PROVIDERS = Object.freeze({
  gemini: { provider: 'google', route: 'gemini', label: 'Gemini' },
  grok: { provider: 'xai', route: 'grok', label: 'Grok' },
});

const USAGE = 'Usage: kosmos accounts key <gemini|grok> "<account>" --stdin   (puts a new key on a key account that exists, '
  + 'named as kosmos accounts shows it; the key is read from standard input only, so it never appears on a command line)';

const clean = (v) => lineClean(v).trim();   // accountline.clean: control and line-separator characters out

function target(status, json, providerWord, name) {
  const p = PROVIDERS[String(providerWord || '').toLowerCase()];
  if (!p) return { fail: 'kosmos accounts key works for gemini or grok, the providers whose accounts hold a key.' };
  const want = clean(name).toLowerCase();
  if (!want) return { fail: USAGE };
  if (status !== 200 || !json || typeof json !== 'object') {
    return { fail: 'Kosmos could not read which accounts are set up' + (json && json.error ? ': ' + clean(json.error).replace(/[.\s]+$/, '') : '') + ', so no key was changed.' };
  }
  const rows = [].concat(Array.isArray(json.accounts) ? json.accounts : [], Array.isArray(json.unlistedAccounts) ? json.unlistedAccounts : [])
    .filter((a) => a && typeof a === 'object' && String(a.provider || '').toLowerCase() === p.provider && typeof a.dir === 'string' && a.dir);
  const byDir = new Map();
  /* One folder however its rows spell it: Windows folders do not tell case apart. */
  const folderKey = (d) => (/^[a-z]:[\\/]/i.test(d) ? d.split('/').join('\\').toLowerCase() : d);
  for (const a of rows) if (clean(accountName(a)).toLowerCase() === want && !byDir.has(folderKey(a.dir))) byDir.set(folderKey(a.dir), a);
  const hits = [...byDir.values()];
  if (!hits.length) {
    /* As accountline: a board that could not finish its walk of the agents' accounts may have left out exactly the
       lapsed account this verb is for, so "there is none" would be a guess. */
    if (json.unlistedComplete === false) {
      return { fail: 'Kosmos could not finish checking every agent\'s account just now, so a ' + p.label + ' account called "' + clean(name) + '" may be missing from its list; no key was changed. Try again in a minute.' };
    }
    return { fail: 'There is no ' + p.label + ' account called "' + clean(name) + '" on this board, so no key was changed. kosmos accounts lists them by name.' };
  }
  if (hits.length > 1) {
    return { fail: hits.length + ' ' + p.label + ' accounts are called "' + clean(name) + '", so Kosmos cannot tell which one you mean; no key was changed. Give one a name of its own in Settings > AI Models first.' };
  }
  const a = hits[0];
  if (a.isDefault === true) {
    return { fail: 'That is the default ' + p.label + ' account, your computer\'s own ' + p.label + ' home; Kosmos does not put a key there. Add a ' + p.label + ' account with the key in Settings > AI Models instead.' };
  }
  if (a.authMode && a.authMode !== 'apikey') {
    return { fail: 'That ' + p.label + ' account signs in rather than using a key, so there is no key to replace; sign it in again in Settings > AI Models.' };
  }
  return { dir: a.dir, route: p.route };
}

function body(dir, key) {
  return JSON.stringify({ dir: String(dir), key: String(key == null ? '' : key).trim() });
}

/* The command as the person ran it, for the sentences that tell them how to run it again. The name is shown as typed
   (control characters out), never interpreted. */
function command(providerWord, name) {
  return 'kosmos accounts key ' + clean(providerWord) + ' "' + clean(name) + '" --stdin';
}

/* The refusals both CLIs say before anything is sent, so the two cannot drift. The example reads the key from a file
   the person saved it in (not a shell variable, which child processes can see), in Git Bash or a Mac or Linux terminal
   (in PowerShell, text piped into kosmos never reaches it, and `<` is refused). */
const SAY = Object.freeze({
  agent: (p, n) => 'A key is your person\'s to put on an account, not an agent\'s. Tell the person who runs this computer: ' + command(p, n),
  pipe: (p, n) => 'Give it from a file, in Git Bash or a Mac or Linux terminal: ' + command(p, n) + ' < key.txt',
  empty: (p, n) => 'No key came on standard input, so no key was changed. ' + SAY.pipe(p, n),
  tooLong: 'No key was changed: what came on standard input is too long to be a key.',
  cutShort: 'No key was changed: the key on standard input stopped arriving without ending, so it may be cut short.',
  powershell: (p, n) => 'No key was changed: a key piped into kosmos in PowerShell does not reach it. A key is never put on a command line, so there is no PowerShell form. ' + SAY.pipe(p, n),
});

/* What the POST's answer says. A key the provider could not be asked about (it could not be reached) is saved, as the
   add route saves it; the person is told it was not checked, so a mistyped key is not taken for a fixed account. */
function answer(status, json) {
  if (status === 200) {
    const lines = [clean((json && json.because) || 'The new key is saved.')];
    const state = json && json.account && json.account.connection ? json.account.connection.state : null;
    if (typeof state === 'string' && state && state !== 'connected') lines.push('Kosmos could not check it with the provider just now, so it is not yet known to work; kosmos accounts says once it has been used.');
    return { lines };
  }
  const why = json && (json.error || json.because) ? clean(json.error || json.because).replace(/[.\s]+$/, '') : 'the board gave no reason';
  return { fail: 'The key was not changed: ' + why + '.' };
}

module.exports = { USAGE, SAY, command, target, body, answer };
