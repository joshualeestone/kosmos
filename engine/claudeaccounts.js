'use strict';
/**
 * kosmos#2420 -- connect a Claude account by a pasted ANTHROPIC_API_KEY.
 *
 * Why this exists, and why it is a NEW module rather than a branch in connect.js:
 * Claude Code's interactive login chooser has NO paste-a-raw-key option -- its two
 * choices are both OAuth account logins ("Claude account with subscription" and
 * "Anthropic Console account"). Per `claude --help`, the raw-key path is "strictly
 * ANTHROPIC_API_KEY or apiKeyHelper via --settings" -- a settings/env config, not a
 * chooser step. So a Claude API-key account is configured, not driven through the TUI,
 * and that is what this module does.
 *
 * 🔑 THE SAME DISCIPLINE AS engine/openaiaccounts.js, applied to Anthropic:
 *  - VALIDATE LIVE before an add stands (#1315): a fabricated/typo'd key must be
 *    refused at ENTRY, not accepted and shown not-connected later on the badge.
 *  - THE ASYMMETRY: only a POSITIVE rejection (Anthropic's own authentication_error
 *    on a 401) is NONE; unreachable / a non-confirming refusal is UNKNOWN, never a
 *    guessed NONE that blocks a good key. Mirrors openaiaccounts.checkLive exactly.
 *  - OWN FETCHER SEAM (setFetcher), per the per-module convention this codebase keeps
 *    for every external-I/O boundary (tokendoor.js, subscription.js, openaiaccounts.js).
 *  - NEVER RETURN THE KEY. addWithKeyLive returns a row; the raw key is written only
 *    to a mode-600 file the account's Claude Code reads via apiKeyHelper.
 *
 * 🛑 WHERE THE KEY LIVES, and why NOT the agent secrets map. OpenAI's user key lands
 * in codex's OWN per-account store (~/.codex/auth.json), never the ~/.config/secrets
 * agent-operating-credential map. This mirrors that: the raw key is a mode-600 file
 * inside the account's own config dir, and settings.json carries only the apiKeyHelper
 * COMMAND that reads it -- so the key is never in settings.json and never in git, but it
 * is also not conflated with the agent secrets map (which is agent-scoped, not
 * per-Kosmos-account). "Keep the raw key out of any committed/settings file" (Splinter)
 * is satisfied by the pointer-not-the-key split.
 */

const fs = require('node:fs');
const path = require('node:path');
const subscription = require('./subscription'); // the shared STATE enum the badge speaks
const securewrite = require('./securewrite');

const STATE = subscription.STATE; // CONNECTED | NONE | UNKNOWN -- one vocabulary, never a second

// The mode-600 file, inside the account's own config dir, that holds the raw key.
// A dotfile so it does not read as project content; 0600 so only the owner can read it.
const KEY_BASENAME = '.kosmos-claude-apikey';
function keyFile(dir) { return path.join(String(dir || ''), KEY_BASENAME); }

/**
 * A shape complaint about a pasted key, or null if it looks usable. Mirrors
 * openaiaccounts.keyProblem: empty / whitespace / too-short only. Deliberately
 * NOT a prefix check (no `sk-ant-` assertion) -- the LIVE check is the real gate,
 * and a shape check must never be the thing that blocks a valid key whose prefix
 * Anthropic later changes.
 */
function keyProblem(key) {
  const k = String(key == null ? '' : key).trim();
  if (!k) return 'paste the key first';
  if (/\s/.test(k)) return 'that does not look like a key: a key has no spaces or line breaks in it';
  if (k.length < 20) return 'that is too short to be a key';
  return null;
}

/* Own fetcher seam (tests), per the per-module convention. */
let fetcher = null;
function setFetcher(fn) { fetcher = typeof fn === 'function' ? fn : null; }

/**
 * Ask Anthropic whether this key works: GET /v1/models, the cheap verification call.
 * 200 = works; 401 authentication_error = positively rejected; anything else /
 * unreachable = we could not confirm. `anthropic-version` is REQUIRED by the API
 * (a call without it is a 400, which is NOT a key verdict), so it is always sent.
 * The URL is overridable for the browser-check harness (a real server process the
 * setFetcher seam cannot reach), exactly like openaiaccounts' models URL.
 */
async function askModels(key) {
  const f = fetcher || (async (url, init) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { ...init, signal: ctl.signal });
      let body = null;
      try { body = await res.json(); } catch { body = null; }
      return { status: res.status, body };
    } finally { clearTimeout(t); }
  });
  const url = process.env.AGENT_WORKFORCE_ANTHROPIC_MODELS_URL || 'https://api.anthropic.com/v1/models';
  try {
    return await f(url, {
      method: 'GET',
      headers: { 'x-api-key': String(key || ''), 'anthropic-version': '2023-06-01' },
    });
  } catch {
    // NO raw err.message: same rule as subscription.js/openaiaccounts -- a network
    // error can carry anything, and this module's job is sentences a person can read.
    return { status: 0, body: null, unreachable: true, because: 'we could not reach Anthropic to check whether this key still works' };
  }
}

/**
 * The live verdict for a raw key. Same asymmetry as openaiaccounts.checkLive:
 * only Anthropic's own authentication_error (a 401 the API positively attributes
 * to a bad key) is NONE; a 200 is CONNECTED; unreachable or any other refusal is
 * UNKNOWN -- we asked and could not confirm the key is bad, so we never guess NONE.
 */
async function validateLive(key) {
  const r = await askModels(key);
  if (r.unreachable) return { state: STATE.UNKNOWN, because: r.because };
  if (r.status === 200) return { state: STATE.CONNECTED, because: 'Anthropic confirmed this key works' };
  if (r.status === 401 || r.status === 403) {
    const type = r.body && r.body.error && typeof r.body.error.type === 'string' ? r.body.error.type : null;
    if (type === 'authentication_error') return { state: STATE.NONE, because: 'Anthropic did not accept this key' };
    return { state: STATE.UNKNOWN, because: 'Anthropic refused to check this key in a way that does not confirm the key itself is bad' };
  }
  return { state: STATE.UNKNOWN, because: 'we asked Anthropic whether this key still works and it answered ' + (r.status || 'nothing usable') };
}

/**
 * checkLive for a stored api-key Claude account: read the key file and verify it.
 * ABSENT vs UNREADABLE are two different facts, the same split openaiaccounts.checkLive
 * keeps: no key file is a positive NONE (nobody configured a key here); a file that
 * cannot be read is UNKNOWN (we genuinely cannot tell), never a guessed NONE.
 */
async function checkLive(dir) {
  let key;
  try { key = fs.readFileSync(keyFile(dir), 'utf8'); }
  catch (e) {
    if (e && e.code === 'ENOENT') return { state: STATE.NONE, checkedLive: true, because: 'no API key is stored for this account' };
    return { state: STATE.UNKNOWN, checkedLive: true, because: 'we could not read this account\'s stored key to check it' };
  }
  const trimmed = String(key).trim();
  if (!trimmed) return { state: STATE.UNKNOWN, checkedLive: true, because: 'this account\'s stored key is empty' };
  const live = await validateLive(trimmed);
  return { ...live, checkedLive: true };
}

/**
 * Write the raw key to the account's mode-600 file. Atomic (temp + rename, through
 * securewrite.writeSecret, which flushes before the rename and sets 0600 before the
 * bytes land) and WITHOUT a trailing newline, so `apiKeyHelper` (which prints it) hands
 * Claude Code exactly the key.
 */
function storeKey(dir, key) {
  const file = keyFile(dir);
  const tmp = file + '.tmp';
  // Unlink a stale <keyfile>.tmp left by a crash in an older version (which wrote through that fixed
  // name): it can hold a raw key. writeSecret writes through its own unique temp, created at 0600.
  try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
  // #5434: through the shared writer, so the key is flushed to disk before the rename makes it the file.
  securewrite.writeSecret(file, String(key || '').trim(), 0o600);
}

function forgetKey(dir) {
  // Remove the key file AND any leftover temp, or a plaintext key lingers: an older version's
  // <keyfile>.tmp, and (#5434) a writeSecret temp a process that died between create and rename
  // left. reapDeadTempsOf removes only one whose writer is provably gone, so a temp whose dead
  // writer's pid now belongs to a live process is still left (securewrite errs toward litter).
  let ok = false;
  try { fs.rmSync(keyFile(dir), { force: true }); ok = true; } catch { ok = false; }
  try { fs.rmSync(keyFile(dir) + '.tmp', { force: true }); } catch { /* best effort */ }
  securewrite.reapDeadTempsOf(keyFile(dir));
  return ok;
}

/* Single-quote a string for a POSIX shell: everything inside single quotes is
   literal except a single quote itself, which is closed / escaped / reopened as
   '\''. Robust against spaces AND $, backtick, ", \ -- so even a home directory
   carrying shell metacharacters cannot break out of the apiKeyHelper command
   (the label component is already sanitized to [a-z0-9-] by accounts.prepare,
   but homeDir() is interpolated too and is not). */
function shSingleQuote(s) {
  return "'" + String(s == null ? '' : s).replace(/'/g, "'\\''") + "'";
}

/* The POSIX form: cat the key file, single-quoted so no character in the path can be reinterpreted by the shell. */
function posixHelperCommand(dir) {
  return 'cat ' + shSingleQuote(keyFile(dir));
}

/**
 * The apiKeyHelper command string for an account's settings.json. It prints the
 * mode-600 key file, so settings.json carries this POINTER and never the key.
 *
 * kosmos#9277: on Windows, Claude Code (2.1.332, measured on windows-latest) runs
 * the helper through cmd.exe, with Git Bash installed or not. cmd has no `cat`
 * and reads single quotes as part of the name, so the POSIX form gave the account
 * no key unless some cat.exe happened to be on PATH. There the command is cmd's
 * own `type` with the path in double quotes, which Windows never allows in a
 * name. cmd still expands a `%NAME%` pair that names a set variable: the label is
 * sanitized, but the home folder's path is the person's, so that stays possible (rare).
 * `opts.platform` is the test seam.
 */
function apiKeyHelperCommand(dir, opts) {
  const plat = (opts && opts.platform) || process.platform;
  if (plat === 'win32') return 'type "' + keyFile(dir) + '"';
  return posixHelperCommand(dir);
}

/* kosmos#9277: the path a POSIX `cat '<path>'` helper reads, or null for any other helper. A path holding a quote is
   written as '\'' and is not matched here; the exact-string arm in rewireStaleHelper covers it. */
function helperCatPath(got) {
  const m = typeof got === 'string' ? /^cat '([^']*)'$/.exec(got) : null;
  return m ? m[1] : null;
}

/* kosmos#9277: whether `a` and `b` name the same file on Windows: the same path once case and separators are folded
   (the case arm is tested), or, failing that, the same real path when both exist (meant for a short 8.3 name; not
   measured on Windows). Any doubt answers false, which leaves the helper as it was. */
function sameKeyFile(a, b) {
  if (!a || !b) return false;
  const fold = (p) => path.win32.resolve(p).toLowerCase();
  if (fold(a) === fold(b)) return true;
  try { return fold(fs.realpathSync.native(a)) === fold(fs.realpathSync.native(b)); } catch { return false; }
}

/**
 * kosmos#9277: an account Kosmos set up on Windows before that fix carries the POSIX
 * `cat` helper, which gives it no key there. Rewrite exactly that string (the one
 * Kosmos wrote) to the Windows form; any other helper is the person's own and stays.
 * A `cat` of THIS account's key file under another spelling of its path (drive-letter
 * case, the other separator, a short 8.3 name) is Kosmos's too; a `cat` of any other
 * file, another account's key file included, is left. The read, compare and write hold the settings file's
 * lock, the one an agent launch takes to write its bypass consent there
 * (engine/trust.js), so neither write loses the other's. Off Windows nothing changes.
 * Returns { rewired, busy? }: busy when the lock was held.
 */
function rewireStaleHelper(settingsPath, dir, opts) {
  const plat = (opts && opts.platform) || process.platform;
  if (plat !== 'win32') return { rewired: false };
  if (!fs.existsSync(settingsPath)) return { rewired: false };
  const r = require('./filelock').withFileLock(settingsPath, () => {
    let obj;
    try { obj = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch { return { rewired: false }; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { rewired: false };
    const got = obj.apiKeyHelper;
    const ours = got === posixHelperCommand(dir) || sameKeyFile(helperCatPath(got), keyFile(dir));
    if (!ours) return { rewired: false };
    obj.apiKeyHelper = apiKeyHelperCommand(dir, { platform: plat });
    writeSettings(settingsPath, obj);
    return { rewired: true };
  }, { waitMs: (opts && Number.isFinite(opts.waitMs)) ? opts.waitMs : undefined });
  return r.ok ? r.value : { rewired: false, busy: true };
}

/**
 * kosmos#9277: rewireStaleHelper over the API-key accounts of an accounts.list()
 * answer (rows with apiKey true). Returns { rewired: [label], busy, failed }: the
 * labels rewritten, how many were left because the lock was held, and how many
 * threw (a save the disk refused). One account's failure leaves the rest.
 */
function rewireAllStale(rows, opts) {
  const out = { rewired: [], busy: 0, failed: 0 };
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.apiKey !== true || typeof row.dir !== 'string') continue;
    let r;
    try { r = rewireStaleHelper(path.join(row.dir, 'settings.json'), row.dir, opts); } catch { out.failed += 1; continue; }
    if (r.rewired) out.rewired.push(row.label || path.basename(row.dir));
    if (r.busy) out.busy += 1;
  }
  return out;
}

/**
 * kosmos#9277: rewireAllStale at board start, with a retry for accounts whose settings lock was held (an agent launch
 * writing its bypass consent). The first try waits 250 ms an account for the lock; a busy or refused account is tried
 * again by `schedule(fn, 60000)` with no wait, up to `tries` more times, and then `log` says how many were left.
 * `opts`: { list, schedule, log, tries = 5, platform }. Off Windows nothing runs.
 */
function rewireAtStart(opts) {
  const o = opts || {};
  const plat = o.platform || process.platform;
  if (plat !== 'win32') return;
  const log = typeof o.log === 'function' ? o.log : () => {};
  const attempt = (left, retry) => {
    let fixed;
    try { fixed = rewireAllStale(o.list(), { platform: plat, waitMs: retry ? 0 : 250 }); } catch { return; }
    if (fixed.rewired.length) log('key helper: rewrote ' + fixed.rewired.length + ' API-key account(s) for Windows');
    const left_ = fixed.busy + fixed.failed;
    if (!left_) return;
    if (left > 0 && typeof o.schedule === 'function') o.schedule(() => attempt(left - 1, true), 60 * 1000);
    else log('key helper: ' + left_ + ' API-key account(s) could not be rewritten (busy or refused); the next start tries again');
  };
  attempt(Number.isInteger(o.tries) ? o.tries : 5, false);
}

/* #5434: save settings.json through the shared writer, so it is flushed to disk before the rename
   makes it the file.
   Mode: writeSecret sets it exactly (no umask), so it is chosen here. An existing file keeps its mode,
   always readable and writable by its owner and never writable by others (the file holds
   apiKeyHelper, a command Claude Code runs). A new file is 0600. On main every save took the umask
   default, so a 0600 file became 0644.
   atomicOnly: when every atomic attempt fails the save throws and the file is left as it was, as on
   main, rather than being rewritten in place (a failed in-place rewrite could empty the user's other
   settings). Every caller (two in server.js, one in accounts.js) catches a throw. A symlinked
   settings.json is replaced by a regular file, as main's rename replaced it. */
function writeSettings(settingsPath, obj) {
  let mode = 0o600;
  try { mode = (fs.statSync(settingsPath).mode & 0o644) | 0o600; } catch { /* absent: a new file */ }
  securewrite.writeSecret(settingsPath, JSON.stringify(obj, null, 2) + '\n', mode, { atomicOnly: true });
}

/**
 * Merge `apiKeyHelper` into the account's settings.json, never clobbering the
 * other settings (read-merge-write, atomic, through writeSettings above).
 * ⚠️ engine/reporthook.js's ensureWired writes this same file and does NOT yet go
 * through writeSecret (a later slice of #5434): it does not flush, keeps a group- or
 * world-writable mode as it is, creates at the umask default and follows a symlink.
 * So until that slice, "flushed" and "never writable by others" hold for this
 * writer's saves, not for every save of the file. Returns {wired:true} on success.
 * A settings.json that is not a JSON object is replaced with a fresh one carrying
 * only apiKeyHelper -- the file was unusable to Claude Code anyway.
 */
function wireApiKeyHelper(settingsPath, dir, opts) {
  let obj = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
  } catch { /* absent or unusable: start from {} */ }
  obj.apiKeyHelper = apiKeyHelperCommand(dir, opts);
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  writeSettings(settingsPath, obj);
  return { wired: true };
}

/**
 * Remove the apiKeyHelper entry from settings.json (leaving every other setting).
 * The inverse half of wireApiKeyHelper, so forget() takes back exactly what add wrote.
 */
function unwireApiKeyHelper(settingsPath) {
  let obj;
  try { obj = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); }
  catch { return { unwired: false }; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !('apiKeyHelper' in obj)) return { unwired: false };
  delete obj.apiKeyHelper;
  writeSettings(settingsPath, obj);
  return { unwired: true };
}

module.exports = {
  STATE, KEY_BASENAME, keyFile, keyProblem, setFetcher, askModels, validateLive,
  checkLive, storeKey, forgetKey, apiKeyHelperCommand, wireApiKeyHelper, unwireApiKeyHelper, rewireStaleHelper, rewireAllStale, rewireAtStart,
};
