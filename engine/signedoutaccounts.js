'use strict';
/**
 * #5948 step 2: an account an agent is set up to use stays listed when its sign-in or key is gone.
 *
 * The keyed account lists (openaiaccounts, geminiaccounts, grokaccounts) list a folder only when it holds a credential
 * (a key file, or a sign-in file), so an account whose sign-in lapsed and took its file with it was not shown as signed
 * out: it vanished, from Settings > AI Models and from `kosmos accounts`. This adds one row per such folder, built from
 * the agents' own jobs: a NAMED account folder (job.configDir) that an agent of that provider uses and that no listed
 * row of that provider names. The provider's DEFAULT folder is not looked at, whether a job names it or names none: a
 * default account can run on this computer's own key from the environment, so a missing file there proves nothing.
 *
 * kosmos#11422: Claude accounts too. Their list (accounts.js) goes by the account named inside .claude.json instead.
 *
 * The readers are injectable; the defaults read the disk.
 */

const fs = require('node:fs');
const path = require('node:path');

/* `files`: the credential files each provider's list reads in an account folder. One of them still there means the
   list left the folder out because it could not read or recognise it, not because the credential is gone. */
const PROVIDER_OF_RUNNER = Object.freeze({
  // `sharedKey`: the variable a launch falls back to when the folder's own key is missing (the secrets/env door).
  // codex: none. The supervisor hands a pane only the door names on its allowlist (the token doors, GEMINI_API_KEY and
  // XAI_API_KEY), and OPENAI_API_KEY is not one of them.
  codex: { provider: 'openai', providerName: 'OpenAI', prefix: '.codex-', files: ['auth.json'], sharedKey: null, listedIn: codexListedIn },
  gemini: { provider: 'google', providerName: 'Gemini', prefix: '.gemini-', files: ['.kosmos-gemini-apikey'], sharedKey: 'GEMINI_API_KEY' },
  grok: { provider: 'xai', providerName: 'Grok', prefix: '.grok-', files: ['.kosmos-grok-apikey', 'auth.json'], sharedKey: 'XAI_API_KEY' },
  /* kosmos#11422. `files` is the pasted key only: a Claude sign-in is an entry INSIDE .claude.json, a file signing out
     leaves behind, so `signedIn` looks for that entry. No shared key: the supervisor hands a Claude pane none. */
  claude: { provider: 'anthropic', providerName: 'Claude', prefix: '.claude-', files: ['.kosmos-claude-apikey'], sharedKey: null, signedIn: claudeSignedIn, listedIn: claudeListedIn },
});
const SHOWN_AGENTS = 3;   // a folder many agents share names the first few, then a count

/* Whether a credential file with something in it is there (empty or whitespace-only holds no credential). ENOENT and
   ENOTDIR are "not there"; any other fault (EACCES on a locked folder) throws, so the row reads "not checked", never
   "gone". fs.existsSync would answer false for both. */
function fileThere(file) {
  // Content, not size: a key file holding only whitespace is no key (the launch reads its first line; readKey trims).
  try { return fs.readFileSync(file, 'utf8').trim() !== ''; } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return false;
    throw e;
  }
}

/* kosmos#11389 slice 2b: whether an account's folder itself is still there. true / false, or null when the look failed
   (unsure: never reported as gone). A folder that is gone cannot take a new key (the key route refuses it), so Settings
   offers no button for it. */
function folderThere(dir) {
  try {
    const st = fs.lstatSync(dir);
    return st.isSymbolicLink() ? null : st.isDirectory();
  } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return false;
    return null;
  }
}
/* Whether .claude.json in this folder still names an account. Not there, or there without one: no. A file that cannot be
   read or parsed throws, so the row reads "not checked", never "gone". */
function claudeSignedIn(dir) {
  let raw;
  try { raw = fs.readFileSync(path.join(dir, '.claude.json'), 'utf8'); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return false;
    throw e;
  }
  const who = JSON.parse(raw).oauthAccount;
  return !!who && typeof who === 'object';
}
/* Whether accounts.list() looks in this folder: a `.claude-*` folder right under the home. Signing in again to any other
   would never bring its account back to the list. */
function claudeListedIn(dir) {
  return path.basename(dir).startsWith('.claude-') && samePlace(path.dirname(dir)) === samePlace(require('./accounts').homeDir());
}

/* kosmos#11500: whether openaiaccounts.list() looks in this folder, and so whether signing in again there brings the
   account back: a `.codex-*` folder right under the home, as reauthTarget requires. */
function codexListedIn(dir) {
  return path.basename(dir).startsWith('.codex-') && samePlace(path.dirname(dir)) === samePlace(require('./accounts').homeDir());
}
/* One folder, however it is spelled: a symlinked or differently-cased home names the same folder (best effort). */
function samePlace(d) {
  try { return fs.realpathSync.native(d); } catch { return path.resolve(d); }
}

/**
 * @param {Array} cards the board's cards ({ sessionName, name, runner })
 * @param {{ openai: Array, google: Array, xai: Array, anthropic: Array }} listed the rows each provider's list already gives
 * @param {(sessionName: string) => ({ configDir?: string|null } | null)} readJob
 * @param {(provider: string, dir: string) => (string|null)} readName the folder's chosen name, or null
 * @param {(file: string) => boolean} [exists] whether a file is there; throws when that cannot be told
 * @param {(provider: string) => (string|null)} [defaultDirOf] the provider's default folder, which is skipped
 * @param {(envVar: string) => boolean} [hasSharedKey] whether this computer's shared key door holds that variable
 * @returns {Array} rows, one per missing folder: badge 'signed_out' when no credential file is there and no shared key
 *   can stand in, else badge 'unlisted' (a file it could not read, or a shared key it may be running on)
 */
function signedOutRows(cards, listed, readJob, readName, exists = fileThere, defaultDirOf = () => null, hasSharedKey = () => false, folderIsThere = folderThere) {
  const byDir = new Map();
  const listedPlaces = new Map();
  const defaultPlaces = new Map();
  for (const c of Array.isArray(cards) ? cards : []) {
    if (!c || !c.sessionName) continue;
    let job = null;
    try { job = readJob(c.sessionName); } catch { job = null; }
    // The job's runner first: a stopped agent's card has none (status.panelessCard).
    const runner = job ? job.runner : c.runner;   // a job, when there is one, is the authority
    const p = typeof runner === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_OF_RUNNER, runner) ? PROVIDER_OF_RUNNER[runner] : null;
    if (!p) continue;
    const dir = job && typeof job.configDir === 'string' && job.configDir ? path.resolve(job.configDir) : null;
    if (!dir) continue;
    // #5977: a codex agent on a Qwen account has no OpenAI sign-in (no auth.json) and is not a signed-out OpenAI account.
    if (runner === 'codex' && require('./qwenaccounts').isQwenHome(dir)) continue;
    // #7206: a vendor account run through Claude Code keeps its key its own way, and is not a Claude account.
    if (runner === 'claude' && require('./anthropiccompat').isCompatHome(dir)) continue;
    if (!defaultPlaces.has(p.provider)) {   // once per provider, like listedPlaces
      let d = null;
      let unsure = false;   // the default could not be asked: a pinned default folder must not read "gone"
      try { d = defaultDirOf(p.provider); } catch { d = null; unsure = true; }
      defaultPlaces.set(p.provider, d ? { dir: path.resolve(d), place: samePlace(d) } : unsure ? { unsure: true } : null);
    }
    const dfltRec = defaultPlaces.get(p.provider);
    if (dfltRec && !dfltRec.unsure && dfltRec.place === samePlace(dir)) continue;
    if (!listedPlaces.has(p.provider)) {   // each provider's listed folders resolved once, not once per card
      const rows = (listed && Array.isArray(listed[p.provider])) ? listed[p.provider] : [];
      listedPlaces.set(p.provider, new Set(rows.filter((r) => r && typeof r.dir === 'string').map((r) => samePlace(r.dir))));
    }
    const here = samePlace(dir);
    if (listedPlaces.get(p.provider).has(here)) continue;
    const key = p.provider + '\u0000' + here;   // one row per folder, however its jobs spell it
    if (!byDir.has(key)) {
      let name = null;
      try { name = readName(p.provider, dir); } catch { name = null; }
      const base = path.basename(dir);
      let unreadable = false;
      // A look that fails counts as "there but unreadable": "could not be checked", never a confident "gone".
      let folderUnsure = false;   // the look itself failed: nobody saw a file, so the words must not say one is there
      // Every file is looked at: one seen there settles it; only when none is seen and a look failed is it unsure.
      let faulted = false;
      for (const f of p.files) {
        try { if (exists(path.join(dir, f))) { unreadable = true; break; } } catch { faulted = true; }
      }
      if (!unreadable && p.signedIn) { try { unreadable = p.signedIn(dir) === true; } catch { faulted = true; } }
      if (!unreadable && faulted) { unreadable = true; folderUnsure = true; }
      byDir.set(key, {
        provider: p.provider, providerName: p.providerName, dir,
        label: base.startsWith(p.prefix) ? base.slice(p.prefix.length) : base,
        name: name || null, isDefault: false, email: null, authMode: null, keyTail: null,
        signedOut: false, unreadable, folderUnsure, sharedKey: false, sharedKeyUnsure: false,
        defaultUnsure: !!(dfltRec && dfltRec.unsure), outside: !!p.listedIn && !p.listedIn(dir), usedBy: [], sessions: [],
      });
      const row = byDir.get(key);
      if (!unreadable && p.sharedKey) {
        // A door that cannot be read is unsure: never "gone", and never said to hold a key nobody saw.
        try { row.sharedKey = hasSharedKey(p.sharedKey) === true; } catch { row.sharedKey = true; row.sharedKeyUnsure = true; }
      }
      row.signedOut = !row.unreadable && !row.sharedKey && !row.defaultUnsure && !row.outside;
      // Every row Kosmos could look in is asked (a shared key may stand in for a folder that is gone): a folder with a
      // file seen in it, or one that could not be looked in, is there.
      let there = null;
      if (!row.unreadable) { try { there = folderIsThere(dir); } catch { there = null; } }
      row.folderGone = there === false;
    }
    byDir.get(key).usedBy.push(c.name || c.sessionName);
    byDir.get(key).sessions.push(c.sessionName);
  }
  return [...byDir.values()].map((r) => {
    const shown = r.usedBy.slice(0, SHOWN_AGENTS).join(', ')
      + (r.usedBy.length > SHOWN_AGENTS ? ' and ' + (r.usedBy.length - SHOWN_AGENTS) + ' more' : '');
    const who = shown + (r.usedBy.length === 1 ? ' uses' : ' use') + ' it';
    // kosmos#11414: a new account never takes a folder agents still use, so for those the way out is the move.
    const one = r.usedBy.length === 1;   // one agent is named; several are "them", each moved from its own page
    const fix = r.provider === 'anthropic' || (r.provider === 'openai' && r.signedOut)   // #11422 and #11500: its row is there
      ? ' To fix it, sign in again to this account in Settings > AI Models.'
      : ' To fix it, move ' + (one ? shown : 'them') + ' to another account, in AI Settings on '
        + (one ? 'its' : 'each agent\u2019s') + ' page. You can add one in Settings > AI Models.';
    return {
      ...r,
      connection: connectionOf(r, who, fix),
    };
  });
}

/* What a row says, in order of what Kosmos could not tell. The ORDER matters: an unsure look is never reported as
   something seen, and only a row with nothing uncertain left reads signed out. */
/* kosmos#11389 slice 2b: `reason` is the bare clause, without who uses it or where to fix it, so Settings (which names
   the agents itself and IS where it is fixed) draws it as given instead of taking `because` apart. */
function connectionOf(r, who, fix) {
  const unlisted = (because, plain) => ({ state: 'unknown', badge: 'unlisted', reason: plain || because, because: because + ', and ' + who + '.' });
  if (r.defaultUnsure && !r.unreadable && !r.sharedKey) {
    return unlisted('its sign-in or key is not in its folder, Kosmos could not tell whether that folder is the default account\'s (which can run on this computer\'s own key)',
      'its sign-in or key is not in its folder. It may be this computer\'s main account, which can use the computer\'s own key, but Kosmos could not tell');
  }
  if (r.folderUnsure) return unlisted('Kosmos could not look in its folder');
  if (r.unreadable) return unlisted('a sign-in or key file is in its folder, but Kosmos could not read it or does not look in that folder');
  if (r.outside) return unlisted('its sign-in or key is gone from its folder, which is not one Kosmos looks in');
  if (r.sharedKeyUnsure) {
    return unlisted('its own sign-in or key is gone from its folder, Kosmos could not read this computer\'s shared ' + r.providerName + ' key to tell whether one stands in');
  }
  if (r.sharedKey) {
    const shared = 'its own sign-in or key is gone from its folder, but this computer\'s shared ' + r.providerName + ' key can stand in for it';
    return unlisted(shared, r.folderGone ? 'its folder is gone. A shared key keeps it working for now' : shared);
  }
  const gone = 'its sign-in or key is no longer on this computer';
  /* `reason` says the most specific true thing (a Gemini folder only ever holds a key; a folder that is gone is gone);
     `because`, which kosmos accounts prints, is unchanged. */
  // kosmos#11500: a Claude or OpenAI row's Sign in again makes its folder again (#11422), so it is not "adding again".
  const reason = r.folderGone ? (r.provider === 'anthropic' || r.provider === 'openai'
    ? 'its folder is no longer on this computer. Signing in again sets it up again'
    : 'its folder is no longer on this computer, so it needs adding again')
    : r.provider === 'google' ? 'its key is no longer on this computer' : gone;
  return { state: 'none', badge: 'signed_out', reason, because: gone + ', and ' + who + '.' + fix };
}

module.exports = { signedOutRows, PROVIDER_OF_RUNNER, fileThere, samePlace };
