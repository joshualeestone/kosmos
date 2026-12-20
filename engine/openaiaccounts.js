'use strict';
/**
 * OpenAI accounts (#540): the codex analog of accounts.js, kept as its own
 * module so the Claude flow is untouched.
 *
 * The model is the same shape as a Claude account, on purpose: an account is
 * a DIRECTORY, ~/.codex (the default) or ~/.codex-<label>, holding codex's
 * own auth.json and config.toml; its identity is read from what codex wrote;
 * and an agent runs on it through one launch variable, CODEX_HOME, exactly
 * where a Claude agent gets CLAUDE_CONFIG_DIR. Nothing here is invented:
 * `codex login --with-api-key` reads the key from stdin and writes auth.json
 * into CODEX_HOME (probed 2026-08-24, no network involved), and every codex
 * run honours CODEX_HOME.
 *
 * ⚠️ THE KEY IS NEVER RETURNED, LOGGED, OR PASSED AS AN ARGUMENT. It goes to
 * codex's login on stdin and lives where codex keeps it, on the person's own
 * Mac. Identity for an API-key account is the key's last four characters,
 * which is what codex's own `login status` shows.
 */
const fs = require('node:fs');
const { envSet } = require('./win32env');   // #5386: env copies keep names as spelled; on Windows any spelling counts
const os = require('node:os');
const path = require('node:path');
const codexupdate = require('./codexupdate');
const { spawnSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const subscription = require('./subscription');
const inflight = require('./inflight');
const runners = require('./runners');
/* kosmos#9269: a runner path ending in .js or .cjs starts through this node (tunnelcommand.js, #8449's seam), so a
   node stand-in can sign in on Windows, which cannot run a script by its shebang line. A real codex or grok resolves to
   an executable (codex.exe, grok.exe on Windows), and any other path starts exactly as before. */
const { tunnelCommand } = require('./tunnelcommand');
// #2790: the codex-doctor-backed sign-in liveness. Top-level (no cycle: codexsigninlive
// requires only ./runners, never this module).
const codexsigninlive = require('./codexsigninlive');

/* 🛑 A FUNCTION, NOT A CONST (#1337, found by Angel reviewing this branch).
   Frozen at require time, this made `list()` DISAGREE WITH ITSELF: the default
   entry is `add(defaultDir(), true)` which resolves lazily, while the `.codex-*`
   SCAN below used the frozen value. So a caller that set
   `AGENT_WORKFORCE_HOME` after requiring this module got a list whose DEFAULT
   was sandboxed and whose SCAN read the operator's REAL home - sandboxed and
   not, in one call, with the sandboxed half being the reassuring one.
   ⇒ That is #1412's shape exactly, which is why this is not cosmetic. */
function homeDir() { return process.env.AGENT_WORKFORCE_HOME || os.homedir(); }
const PROVIDER = 'openai';
/* "OpenAI", not "OpenAI / Codex" (Mona Lisa, #540): Codex is the runner's name and
   a person never needs it to pick an account. */
const PROVIDER_NAME = 'OpenAI';

/** The default codex home. 🛑 ONE derivation, in codexupdate, CALLED rather
    than restated (#1337). This copy did not honour `CODEX_HOME`, so it could
    name a different home than the launch path wrote to. It also froze HOME at
    module load; calling makes it lazy, which is strictly more permissive and
    matches every other caller. */
function defaultDir() {
  return codexupdate.defaultHome();
}

/* ⚠️ NO beside-the-directory case here, on purpose (Angel, #540 review). The
   Claude DEFAULT account's record lives BESIDE its directory (~/.claude.json
   next to ~/.claude), an asymmetry accounts.js warns about at length. codex
   keeps auth.json INSIDE ~/.codex like every other home, so the analog does
   not exist and must not be imported to be faithful: the default and a
   labelled home are read the same way. */
function authFile(dir) {
  return path.join(path.resolve(String(dir || '')), 'auth.json');
}
/* kosmos#11500: whether the folder holds an auth.json. True or false when that could be told, null when it could not. */
function authPresent(dir) {
  try { fs.lstatSync(authFile(dir)); return true; } catch (e) { return e && e.code === 'ENOENT' ? false : null; }
}

/**
 * #2095: the human-chosen display NAME, kept in a small sidecar file INSIDE the
 * account dir (beside auth.json). It is deliberately SEPARATE from the dir label:
 * the label is `cleanLabel`-slugged to a safe path (`[a-z0-9-]`, lowercased), so
 * "My Work Account" becomes the path fragment "my-work-account" -- fine for a
 * directory, wrong for a screen. This preserves EXACTLY what the person typed,
 * and unlike the label it also exists for a default `~/.codex` account (which has
 * no `.codex-<label>` to read a name out of).
 *
 * Best-effort and fail-open EVERYWHERE, on purpose: a missing/unreadable file is
 * a real "no name" (null), never an error, so an account with no name still lists
 * and still works; and a failed WRITE never fails the add -- the account is fully
 * usable unnamed. Being inside the dir, it rides the forget-rename with everything
 * else, and `list()` never sees it (that scan is of homeDir for `.codex-*` DIRS).
 */
function nameFile(dir) {
  return path.join(path.resolve(String(dir || '')), '.kosmos-name');
}
function readName(dir) {
  try {
    // Re-apply the same code-point clamp on READ, not only on write, so the
    // bound holds however the bytes got into the file (a hand-edited or legacy
    // sidecar), not merely for names this module itself wrote.
    const n = [...fs.readFileSync(nameFile(dir), 'utf8').trim()].slice(0, NAME_MAX).join('').trimEnd();
    return n || null;
  } catch { return null; }
}
/* #2095: clamp so a RAW API call to the connect route (the form input maxlengths
   at 40, but the HTTP endpoint does not) cannot store an unbounded name that then
   bloats every /api/accounts response. 120 matches the agent-name clamp
   (create.js), generous for a display label and bounded. */
const NAME_MAX = 120;
function writeName(dir, name) {
  // Clamp by CODE POINT ([...s] iterates code points), not UTF-16 unit, so the
  // 120-char boundary can never split an astral char (an emoji surrogate pair)
  // into a lone half that serialises as U+FFFD. trimEnd after clamping so a cut
  // that lands on a space does not store a trailing blank.
  const n = [...String(name == null ? '' : name).trim()].slice(0, NAME_MAX).join('').trimEnd();
  if (!n) return false;
  try { fs.writeFileSync(nameFile(dir), n); return true; }
  catch { return false; }
}

/**
 * The one read of auth.json, shared by identityOf() and checkLive() so
 * "the file is absent" and "the file is present but corrupted/unreadable"
 * stay two DIFFERENT facts everywhere in this module, not just where it
 * happened to matter first -- the same distinction subscription.js's own
 * readConfig() draws (absent -> a real NONE; unreadable -> UNKNOWN, never
 * silently folded into the same negative). Caught in challenge-loop
 * iteration 1: checkLive()'s first version treated both the same way,
 * which is exactly the asymmetry this module's own header rules against.
 */
function readAuthFile(dir) {
  let raw;
  try { raw = fs.readFileSync(authFile(dir), 'utf8'); } catch { return { kind: 'absent' }; }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { kind: 'unreadable' }; }
  if (!parsed || typeof parsed !== 'object') return { kind: 'unreadable' };
  return { kind: 'ok', data: parsed };
}
/* #4560: the stored API key of a KEY account (auth.json's OPENAI_API_KEY), for a direct API call (the org
   chart reader), or null for a ChatGPT sign-in or anything unreadable. Never logged or returned elsewhere. */
function readApiKey(dir) {
  const got = readAuthFile(dir);
  if (got.kind !== 'ok') return null;
  // The same rule the account list uses (identityFromData), so a file listed as a ChatGPT sign-in never hands out a
  // key, even one that also carries an OPENAI_API_KEY field.
  const who = identityFromData(got.data);
  if (!who || who.authMode !== 'apikey') return null;
  return got.data.OPENAI_API_KEY.trim() || null;
}

/** Pure: turns an already-parsed auth.json object into an identity, or null
    if its shape is not one this module recognises. No I/O -- callers that
    already have `readAuthFile()`'s parsed data (checkLive()) use this
    directly instead of re-reading the file identityOf() would otherwise
    read a second time. */
function identityFromData(parsed) {
  const mode = typeof parsed.auth_mode === 'string' ? parsed.auth_mode : null;
  const key = typeof parsed.OPENAI_API_KEY === 'string' ? parsed.OPENAI_API_KEY : '';
  if (mode === 'apikey' || (!mode && key)) {
    if (!key) return null;
    return { authMode: 'apikey', email: null, keyTail: key.slice(-4) };
  }
  if (mode === 'chatgpt') {
    /* codex keeps an id_token for a ChatGPT sign-in; its payload names the
       email. Decoded, never verified: this is a label, not an authentication. */
    const payload = decodeIdTokenPayload(parsed.tokens && parsed.tokens.id_token);
    const email = payload && typeof payload.email === 'string' ? payload.email : null;
    return { authMode: 'chatgpt', email, keyTail: null };
  }
  return null;
}

/** Pure, offline: the base64url-decoded JSON payload (middle segment) of a codex id_token JWT,
    or null on any doubt (missing/empty token, wrong segment count, non-JSON, non-object).
    Decoded, NEVER verified -- the signature is not checked; callers read labels, not an
    authenticated claim. Shared by identityFromData (email) and chatgptSubscriptionWindow (the
    sub window) so the two reads of the same token cannot drift. */
function decodeIdTokenPayload(tok) {
  try {
    if (typeof tok !== 'string' || tok === '') return null;
    const seg = tok.split('.')[1];
    if (!seg) return null;
    const payload = JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));
    return payload && typeof payload === 'object' ? payload : null;
  } catch { return null; }
}

/** Pure, offline: the ChatGPT-subscription window from a parsed auth.json as
    `{ activeUntil, exp }` in epoch ms (each null when absent/unparseable), or `null` when this
    is not a decodable chatgpt sign-in. `activeUntil` is OpenAI's own subscription validity-end
    (`chatgpt_subscription_active_until`, an ISO string -- confirmed the real claim's type); `exp`
    is the JWT token expiry (standard, in SECONDS, converted to ms here). If OpenAI ever emitted
    `activeUntil` as a NUMBER instead, this returns null for it and the red goes silently inert
    (grey-forever, the pre-change behaviour) -- a coverage loss, never a false red; the release
    gate's real-lapsed-sub check is the backstop for that.
    🛑 THE CALLER MUST RED ONLY A PAST `activeUntil` ON A STILL-VALID TOKEN (`exp` in the future).
    A stale/unrefreshed token cannot be trusted to report a working sub's window: a working but
    IDLE sub whose short token has simply expired would otherwise carry a past `activeUntil` and
    be false-reddened -- the inverted #874 harm. Gating on a fresh `exp` removes that: a working
    sub's freshly-refreshed token carries a FUTURE `activeUntil` (written from the same refresh),
    so a valid token showing a PAST window is a genuinely lapsed sub. NOT `exp` alone as the red
    signal (it is short and refreshed, and would red a live sign-in between refreshes). */
function chatgptSubscriptionWindow(parsed) {
  if (!parsed || parsed.auth_mode !== 'chatgpt') return null;
  const payload = decodeIdTokenPayload(parsed.tokens && parsed.tokens.id_token);
  if (!payload) return null;
  const auth = payload['https://api.openai.com/auth'];
  const untilRaw = auth && typeof auth === 'object' ? auth.chatgpt_subscription_active_until : null;
  const untilMs = typeof untilRaw === 'string' && untilRaw !== '' ? Date.parse(untilRaw) : NaN;
  const expMs = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp * 1000 : NaN;
  return {
    activeUntil: Number.isFinite(untilMs) ? untilMs : null,
    exp: Number.isFinite(expMs) ? expMs : null,
  };
}

/** What codex wrote about who this is; null when nobody is signed in here,
    or when auth.json exists but is unreadable/unrecognized. */
function identityOf(dir) {
  const got = readAuthFile(dir);
  if (got.kind !== 'ok') return null;
  return identityFromData(got.data);
}

function rowFor(dir, isDefault) {
  const who = identityOf(dir);
  if (!who) return null;
  return {
    provider: PROVIDER,
    providerName: PROVIDER_NAME,
    dir,
    label: isDefault ? null : path.basename(dir).replace(/^\.codex-/, ''),
    // #2095: the exact human-chosen name, null if it was never set. Kept apart
    // from `label` so a screen can show what the person typed, not the path slug.
    name: readName(dir),
    isDefault: isDefault === true,
    email: who.email,
    authMode: who.authMode,
    keyTail: who.keyTail,
  };
}

/** Every OpenAI account on this computer, the default first. READ, never asserted. */
function list() {
  const out = [];
  const seen = new Set();
  const add = (dir, isDefault) => {
    const clean = path.resolve(dir);
    if (seen.has(clean)) return;
    seen.add(clean);
    const row = rowFor(clean, isDefault);
    if (row) out.push(row);
  };
  add(defaultDir(), true);
  let entries = [];
  try { entries = fs.readdirSync(homeDir()); } catch { entries = []; }
  for (const name of entries.sort()) {
    if (!name.startsWith('.codex-')) continue;
    add(path.join(homeDir(), name), false);
  }
  return out;
}

/**
 * The prefix a forgotten account is moved to (#1372).
 *
 * 🛑 IT REPLACES `.codex-`, IT DOES NOT EXTEND IT, AND THAT IS THE WHOLE
 * TRICK. `list()` finds accounts by `name.startsWith('.codex-')`, so the
 * obvious `~/.codex-work1.removed` would still be listed and the account
 * would appear to survive its own removal. Moving the prefix is what makes
 * the directory invisible to the only definition of "an account".
 */
const FORGOTTEN_PREFIX = '.removed-codex-';

/**
 * Forget an OpenAI account WITHOUT deleting the credential (#1372).
 *
 * 🛑 A PERSON COULD ADD UP TO 500 AND REMOVE NONE. The only way back out was
 * deleting a dot-directory in Terminal, which is exactly the "total dead stop
 * in the water" Josh described. This is the way back.
 *
 * ⭐ FORGET RATHER THAN DELETE, and the reason is reversibility: a rename can
 * be undone by renaming back, and the credential stays on the person's own
 * computer. Deleting somebody's credential is not an act a "remove this
 * account" button should perform without being asked twice, and there is no
 * second ask here.
 *
 * 🔑 AN ACCOUNT IS A DIRECTORY. There is no registry, so there is nowhere to
 * record a forget INTO; the move IS the record. That is why this is a rename
 * and not a flag.
 *
 * ⚠️ `usedBy` IS SUPPLIED BY THE CALLER, deliberately. This module cannot ask
 * which agents are running without requiring `create.js`, which requires this
 * one. The route knows both and passes the answer in.
 *
 * @param {string} dir     the account directory, as `list()` reports it
 * @param {string[]} usedBy names of agents currently running on it
 */
function forgetAccount(dir, usedBy) {
  const home = path.resolve(homeDir());
  const clean = path.resolve(String(dir == null ? '' : dir));
  const base = path.basename(clean);

  /* Only ever a codex home directly inside this computer's home. A path from
     anywhere else is not ours to move, and saying so beats moving it. */
  if (path.dirname(clean) !== home || !(base === '.codex' || base.startsWith('.codex-'))) {
    return { ok: false, forgotten: false, because: 'that is not an OpenAI account on this computer' };
  }

  /* #2584: refuse while another sign-in holds this dir (activeChatgptDirs). Since #5994 the
     account's OWN unfinished Sign in again is not such a hold: it is cancelled once the
     move succeeds (see below), and cancelling settles it, so it can no longer promote into
     the moved dir.

     🛑 IT SITS BEFORE THE AGENTS GUARD, AND THAT ORDER IS LOAD-BEARING (#2570). This
     refusal has nothing to do with which agents are on the account, and #2570's
     disconnect-and-stop route relies on being able to learn every such refusal by
     calling this function with a NON-EMPTY `usedBy`: with agents present the call
     stops at the agents guard, so anything after it is invisible to that pre-flight.
     While this check sat below, a stopAgents request against an account with a reauth
     in flight really stopped every agent on it and THEN refused. Its own comment
     already said it mirrors the agents refusal; mirroring means beside, not after.
     `server.disconnect-stop-2570.test.js` pins this ordering. */
  /* #5994: the account's OWN unfinished "Sign in again" no longer refuses. A person who abandoned it had no cancel
     they could reach and was refused for up to the watchdog's limit; wanting the account gone overrides finishing a
     sign-in into it. It is cancelled below, after the move succeeds, so a refused call (the #2570 pre-flight) or a
     failed move cancels nothing. Any other hold still refuses here. */
  const ownReauth = isHeldByOwnReauth(clean);
  if (activeChatgptDirs.has(clean) && !ownReauth) {
    return { ok: false, forgotten: false, because: 'a sign-in is in progress for this account; finish or cancel it first.' };
  }

  /* 🛑 REFUSED WHILE AN AGENT IS ON IT, AND THE AGENTS ARE NAMED. A rename
     moves a path that a running agent's plist points at by absolute path, so
     this refusal is not politeness, it is what makes the rename safe. And a
     refusal that cannot be acted on is the class this card came from: the
     person needs to know WHICH agents, not that there are some. */
  const agents = (Array.isArray(usedBy) ? usedBy : []).filter((n) => typeof n === 'string' && n);
  if (agents.length) {
    return {
      ok: false,
      forgotten: false,
      usedBy: agents,
      because: agents.length === 1
        ? `${agents[0]} is set up to run on this account. Move it to another account or remove it first.`
        : `${agents.length} agents are set up to run on this account: ${agents.join(', ')}. `
          + 'Move them to another account or remove them first.',
    };
  }

  if (!fs.existsSync(clean)) {
    if (ownReauth) releaseOwnReauth(clean);   // #5994: the account is gone, so its sign-in has nothing to finish
    return { ok: true, forgotten: false, because: 'that account is already gone from this computer' };
  }

  /* 🛑 THE NAME IS NOT THE ACCOUNT, and every guard above keys on the NAME. A
     directory called `.codex-anything` inside home passes all of them, so this
     route would rename a real folder that codex never wrote and report
     `forgotten: true`.
     ⚠️ MEASURED BEFORE BEING ADDED, not argued: a planted `~/.codex-notanaccount`
     holding one user file was renamed to `.removed-codex-notanaccount` with the
     file carried along, and the answer said it had been forgotten.
     📌 The Claude sibling has carried this guard since #1659, added after the same
     measurement found `.claude-workers` (a real non-account tree on this machine)
     inside its blast radius. This is the same exposure on the provider that has
     had a live Disconnect since #1372, and it is here rather than on its own card
     because deferring a SAFETY guard is a worse version of an argument I already
     rejected for a copy string.
     ⚠️ AFTER the existence check on purpose, so a directory that is simply gone is
     reported as gone rather than as "not an account".
     🛑 I CLAIMED A COST HERE THAT DOES NOT EXIST, and the correction matters more
     than the original claim. I wrote that an account with a CORRUPTED `auth.json`
     answers null here too, so it could no longer be disconnected from Settings,
     "exactly when somebody would want to".
     ⇒ MEASURED, and it is false: `list()` gates on `identityOf` as well, so such an
     account is never rendered and has no Disconnect control to begin with. Nothing
     changed for that person. The Claude sibling's `list()` gates the same way.
     ⚠️ AND THE SAME REASONING BOUNDS THE BENEFIT, so this is not a rescue of my own
     guard: the page only ever sends a `dir` that `list()` emitted, so a
     `.codex-notanaccount` cannot arrive from the button either.
     ✅ WHAT THIS GUARD ACTUALLY IS: defence in depth on an unauthenticated local
     HTTP endpoint that renames directories. Worth keeping for that reason and
     stated as that reason, rather than as a user-facing trade nobody can reach.
     📌 Kept because the alternative is worse: without this, a name-shaped folder
     the person made gets renamed with its contents and the answer says it was
     forgotten. Refusing to move something we cannot identify is the safer error.
     Measured, so the cost is a known size rather than a guess: `{label}` -> null,
     `{auth_mode, OPENAI_API_KEY}` -> an identity, unparseable -> null. */
  if (!identityOf(clean)) {
    return { ok: false, forgotten: false, because: 'that is not an OpenAI account on this computer' };
  }

  const label = base === '.codex' ? 'default' : base.slice('.codex-'.length);
  let target = path.join(home, FORGOTTEN_PREFIX + label);
  /* A second removal of the same label must not clobber the first one's
     credential, which would delete the thing this function exists not to
     delete. */
  for (let n = 2; fs.existsSync(target) && n < 500; n += 1) {
    target = path.join(home, `${FORGOTTEN_PREFIX}${label}-${n}`);
  }
  if (fs.existsSync(target)) {
    return { ok: false, forgotten: false, because: 'we could not find a free name to move that account to' };
  }
  try { fs.renameSync(clean, target); }
  catch { return { ok: false, forgotten: false, because: 'we could not move that account out of the way' }; }
  if (ownReauth) releaseOwnReauth(clean);   // #5994: the move happened

  return {
    ok: true,
    forgotten: true,
    movedTo: target,
    /* 🛑 THE DEFAULT IS WHERE `defaultHome()` POINTS, NOT WHATEVER IS CALLED
       `.codex`. `AGENT_WORKFORCE_CODEX_HOME` and `CODEX_HOME` both move it
       (`codexupdate.js:46`), and the supervisor puts `CODEX_HOME` in a codex
       agent's environment, so this is reachable outside a test.
       ⇒ A basename check is wrong in BOTH directions, measured, both arms:
         CODEX_HOME=<home>/.codex-work  the row `list()` marks isDefault:true is
           disconnected with `wasDefault:false`, so the caller OMITS the history
           sentence while the transcripts really are gone (rollouts 1 -> 0).
         no override (control)  `.codex` reports true, so the flag can return
           the other answer and this measurement means something.
       The mirror is worse: with the home moved elsewhere, a leftover `.codex`
       reports true and the caller states a history loss that did not happen.
       ⚠️ SCOPE, SO THIS IS NOT READ AS COVERING THE WHOLE `CODEX_HOME` RANGE: it
       fixes the flag for a named home INSIDE the person's home folder. Point
       `CODEX_HOME` OUTSIDE it and `list()` still emits the row as `isDefault:true`
       with a live Disconnect, while the first guard below refuses every press
       because the parent is not home. Measured, both arms: an outside-home row
       returns `that is not an OpenAI account on this computer`, while the control
       inside home returns `ok:true`. That is a live control that can never act,
       which is the shape this file refuses elsewhere. It PREDATES this change and
       is not fixed here; it is carded rather than widened silently.
       ⚠️ #2941: the "caller OMITS / states the history sentence" framing above is
       PRE-#2941 and describes the OLD OpenAI removal copy. The OpenAI caller no
       longer gates its codex-history sentence on this flag (it discloses
       unconditionally now, because status.readCodexSession reads every account's
       own home since #2906). So this flag must still be COMPUTED correctly, but
       its live consumer is the Claude default-recovery path, not the OpenAI
       history sentence -- the wrong-in-both-directions argument is about the flag,
       which is unchanged; only its OpenAI consequence is historical. */
    wasDefault: clean === path.resolve(defaultDir()),
    because: null,
  };
}

/**
 * #2264: DELETE AND REMOVE an OpenAI account -- the destructive sibling of
 * forgetAccount. forgetAccount RENAMES the directory aside (reversible, the
 * credential survives); this DELETES it, so the sign-in is gone from this
 * computer. Josh, 2026-09-05: a connection he no longer wants to see at all,
 * credential and all -- "not just disconnect it".
 *
 * 🛑 EVERY GUARD forgetAccount HAS (same-home + name shape, the running-agents
 * gate, the identity guard -- NEVER rm a name-shaped folder that is not an
 * account), and #2684 makes the DEFAULT `.codex` DELETABLE too: unlike Claude (whose primary
 * identity is a key in a shared external file and whose dir may hold symlinked
 * history), an OpenAI account's identity + config live inside its own `.codex` dir
 * with no cross-account sharing, and disconnect already renames the whole default
 * dir aside -- so delete is the same whole-dir rmSync for the default as for a
 * secondary, gated by the same running-agents / another-sign-in-holds-it / arbitrary-path
 * guards (the account's own Sign in again is cancelled once the account is gone, #5994). Only the final step differs from
 * forget: rmSync instead of renameSync. Irreversible on purpose; the UI asks
 * with a destructive confirm.
 */
function removeAccount(dir, usedBy) {
  const home = path.resolve(homeDir());
  const clean = path.resolve(String(dir == null ? '' : dir));
  const base = path.basename(clean);

  if (path.dirname(clean) !== home || !(base === '.codex' || base.startsWith('.codex-'))) {
    return { ok: false, removed: false, because: 'that is not an OpenAI account on this computer' };
  }
  /* 🛑 ENV-AWARE, NOT A BASENAME CHECK (#2264 review). The default is where
     `defaultDir()` points, and CODEX_HOME / AGENT_WORKFORCE_CODEX_HOME move it,
     so `base === '.codex'` is wrong in BOTH directions: it would DELETE the real
     default when it is a moved `.codex-<label>` (irreversible loss of the home
     other codex agents resolve to), and over-refuse a stale `.codex` that is no
     longer the default. forgetAccount's `wasDefault` uses exactly this
     comparison. This is defence in depth on an unauthenticated local endpoint
     that DELETES a directory, so it must hold regardless of the UI's own
     (env-aware) hiding of the button on the default row. */
  /* #2684: the default IS deletable now. Unlike Claude -- whose primary identity
     is a key in the SHARED <HOME>/.claude.json and whose dir may hold other
     accounts' symlinked history -- an OpenAI account's identity (auth.json) and
     config live INSIDE its own `.codex` dir, there is no cross-account symlink
     sharing, and disconnect (forgetAccount) already moves the whole default dir
     aside. So deleting the default is the same act as deleting a secondary: the
     rmSync below takes the whole dir. Every real guard still stands -- the
     arbitrary-path defence above, the refusal while another sign-in holds the dir, and the
     running-agents refusal below -- so a default the user has moved every agent
     off (Josh's #2684 use case) is deletable, while one still in use is refused.
     The env-aware `defaultDir()` comparison survives only to set `wasDefault` on
     the success return, for the caller's history messaging. */
  /* #2584: refuse while another sign-in holds this dir. The account's own Sign in again is
     cancelled after the delete instead (#5994), which settles it before it could promote.

     🛑 BEFORE THE AGENTS GUARD, same reason as in forgetAccount (#2570): a refusal that
     does not depend on the agents must be reachable by a pre-flight call made with a
     NON-EMPTY `usedBy`, or the disconnect-and-stop route stops every agent on the
     account and only then learns it was never going to be deleted. */
  const ownReauth = isHeldByOwnReauth(clean);   // #5994: as in forgetAccount
  if (activeChatgptDirs.has(clean) && !ownReauth) {
    return { ok: false, removed: false, because: 'a sign-in is in progress for this account; finish or cancel it first.' };
  }
  const agents = (Array.isArray(usedBy) ? usedBy : []).filter((n) => typeof n === 'string' && n);
  if (agents.length) {
    return {
      ok: false,
      removed: false,
      usedBy: agents,
      because: agents.length === 1
        ? `${agents[0]} is set up to run on this account. Move it to another account or remove it first.`
        : `${agents.length} agents are set up to run on this account: ${agents.join(', ')}. `
          + 'Move them to another account or remove them first.',
    };
  }

  if (!fs.existsSync(clean)) {
    if (ownReauth) releaseOwnReauth(clean);   // #5994: the account is gone, so its sign-in has nothing to finish
    return { ok: true, removed: false, because: 'that account is already gone from this computer' };
  }
  if (!identityOf(clean)) {
    return { ok: false, removed: false, because: 'that is not an OpenAI account on this computer' };
  }
  try { fs.rmSync(clean, { recursive: true, force: true }); }
  catch {
    /* #5994: a delete that failed part way may already have taken auth.json. Then the folder is no longer an account,
       and its own sign-in must not finish into it: cancel it. While the account is still whole, cancel nothing. */
    if (ownReauth && !fs.existsSync(authFile(clean))) releaseOwnReauth(clean);
    return { ok: false, removed: false, because: 'we could not delete that account from this computer' };
  }
  if (ownReauth) releaseOwnReauth(clean);   // #5994: the delete happened
  /* #2684: wasDefault so the caller's history messaging matches forgetAccount's.
     Env-aware, matching the `defaultDir()` comparison the refusal used to make. */
  return { ok: true, removed: true, wasDefault: clean === path.resolve(defaultDir()), because: null };
}

function cleanLabel(label) {
  return String(label == null ? '' : label).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

/** The first free spot, the way accounts.nextWorkDir hands one out.
    #2338: an optional `exclude` Set of dirs already owned by a live sign-in, so
    two concurrent unlabelled starts are never handed the SAME work slot (the
    on-disk auth.json does not exist yet for either, so without this both would
    pick the same one). Existing callers pass nothing and are unaffected.
    kosmos#11414: `inUse(dir)`, when given, is asked about an existing folder with no sign-in before it is handed out
    (see geminiaccounts.nextWorkDir): `codex logout` leaves exactly that, with agents still naming it. */
function nextWorkDir(exclude, inUse) {
  for (let n = 1; n <= 500; n += 1) {
    const label = `work${n}`;
    const dir = path.join(homeDir(), `.codex-${label}`);
    if (exclude && exclude.has(dir)) continue;
    if (!fs.existsSync(dir)) return { label, dir };
    // A directory with no sign-in in it is free too: a cancelled add leaves
    // exactly this shape, and it must not eat a spot forever.
    if (!fs.existsSync(authFile(dir))) {
      if (typeof inUse === 'function' && inUse(dir)) continue;
      return { label, dir };
    }
  }
  return null;
}

function keyProblem(key) {
  const k = String(key == null ? '' : key);
  if (!k.trim()) return 'paste the key first';
  if (/\s/.test(k.trim())) return 'that does not look like a key: a key has no spaces or line breaks in it';
  if (k.trim().length < 20) return 'that is too short to be a key';
  return null;
}

/* ONE copy of the missing-runner sentence (#979): the server's add route
   pre-checks with the shared resolver and answers this refusal itself
   (with the structured needsRunner shape around it), and addWithKey keeps
   its own last-line check for direct callers. Exported so both say the
   same words forever; the UI displays this sentence verbatim, so one
   source keeps the on-screen wording identical whichever path refused. */
const MISSING_RUNNER_SENTENCE = 'we could not find the OpenAI runner on this computer, so there is nothing to sign in to';

/* Why a key cannot be added, as far as this computer can tell: the key's shape, the runner, the name. Null when it can.
   Asked before OpenAI is, and again when the account is made (a name can be taken while OpenAI answers). */
function keyAddRefusal({ key, label, codexBin }) {
  const problem = keyProblem(key);
  if (problem) return problem;
  const bin = String(codexBin || '');
  /* #1616: runnable, not merely present. existsSync says yes to a folder at the codex
     path, and the spawn below then fails with a worse message than this one. Same
     definition as the first-run screen and every gate in create.js. */
  if (!bin || !runners.isRunnable(bin)) return MISSING_RUNNER_SENTENCE;
  if (label != null && String(label).trim()) {
    const clean = cleanLabel(label);
    if (!clean) return 'that is not a name we can use for an account';
    const dir = path.join(homeDir(), `.codex-${clean}`);
    if (fs.existsSync(authFile(dir))) return 'there is already an OpenAI account by that name on this computer';
    // #2338: a live ChatGPT-subscription sign-in already owns this auth-less dir
    // (its auth.json is not written yet). Refuse rather than write an api-key
    // account into it -- the sign-in's anti-litter would later delete this account.
    if (activeChatgptDirs.has(dir)) return 'a sign-in for that name is already in progress';
  }
  return null;
}

/**
 * Add an OpenAI account from an API key, through codex's own login so the
 * file it writes is the file it reads. Returns the new row, never the key.
 * `inUse`: see nextWorkDir.
 */
function addWithKey({ key, label, codexBin, inUse }) {
  const refusal = keyAddRefusal({ key, label, codexBin });
  if (refusal) return { ok: false, because: refusal };
  const bin = String(codexBin || '');
  let spot;
  if (label != null && String(label).trim()) {
    const clean = cleanLabel(label);
    spot = { label: clean, dir: path.join(homeDir(), `.codex-${clean}`) };
  } else {
    // #2338: skip a slot a live ChatGPT sign-in is holding (auth.json not written
    // yet, so nextWorkDir would otherwise judge it free and both flows would land
    // on it), for the same reason.
    spot = nextWorkDir(activeChatgptDirs, inUse);
    if (!spot) return { ok: false, because: 'we could not find a free spot for another account' };
  }
  const madeDir = !fs.existsSync(spot.dir);
  try { fs.mkdirSync(spot.dir, { recursive: true }); }
  catch { return { ok: false, because: 'we could not make a place for that account on this computer' }; }
  const keyCmd = tunnelCommand(bin, ['login', '--with-api-key']);
  const run = spawnSync(keyCmd.file, keyCmd.args, {
    input: String(key).trim(),
    env: envSet({ ...process.env }, 'CODEX_HOME', spot.dir),
    encoding: 'utf8',
    timeout: 20000,
    // stdout and stderr are DROPPED: codex's own messages could echo the key.
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  // #2095: persist the EXACT name the person typed (the RAW `label`, before
  // cleanLabel slugged it into the path) BEFORE rowFor reads it, so the returned
  // account carries the name. Best-effort: a failed write leaves a fully working
  // account that simply has no display name. Only on a successful login (a failed
  // login is torn down below, so a name file there would be litter).
  if (run.status === 0 && label != null && String(label).trim()) writeName(spot.dir, label);
  const row = run.status === 0 ? rowFor(spot.dir, false) : null;
  if (!row) {
    // Anti-litter: a failed add leaves no half-made account behind.
    if (madeDir) { try { fs.rmSync(spot.dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    return { ok: false, because: 'the OpenAI runner did not accept that key' };
  }
  return { ok: true, account: row };
}

/**
 * Ask OpenAI about the key, then add it (#1315). `codex login --with-api-key` is LOCAL ONLY and takes a key that never
 * existed, so without this a typo'd key is accepted and the account only reads not connected later.
 *
 * Only OpenAI's own `invalid_api_key` refuses the add. A restricted project key that may not list models, or an OpenAI we
 * cannot reach, is UNKNOWN and is accepted: that answer does not say the key is bad (see keyVerdict).
 *
 * kosmos#11421: asked BEFORE anything is made. The account used to be made first and its folder deleted on a refusal,
 * and while OpenAI answered it was already listed, so an agent could be moved onto a folder about to go.
 * @returns {Promise<{ok:true, account} | {ok:false, because:string}>}
 */
async function addWithKeyLive({ key, label, codexBin, inUse }) {
  const refusal = keyAddRefusal({ key, label, codexBin });
  if (refusal) return { ok: false, because: refusal };
  const live = await keyVerdict(String(key).trim());
  if (live.state === subscription.STATE.NONE) return { ok: false, because: live.because };
  return addWithKey({ key, label, codexBin, inUse });
}

/**
 * #2338: validate a completed ChatGPT (subscription) sign-in in an isolated
 * CODEX_HOME and produce its account row -- the "connected" GATE for the
 * subscription connect flow, and the codex analog of addWithKey's finish half.
 *
 * The gate is the guide's rule: an account is a real subscription sign-in iff
 * its auth.json parses to `auth_mode: 'chatgpt'` with a decodable identity
 * (identityFromData already does exactly this). A launched browser, a shown
 * device code, or a process exit status are NOT this gate -- only what codex
 * actually WROTE counts. `codex login status` is never consulted here: it is
 * local-only and lies (it reports "Logged in" for a fabricated key -- see the
 * live-check note below), so it can no more confirm a subscription than a key.
 *
 * DELIBERATELY does NOT create or delete directories: the caller (the connect
 * driver) owns the isolated CODEX_HOME's lifecycle and anti-litter, exactly as
 * addWithKey/addWithKeyLive keep directory creation separate from the live
 * check. This keeps the gate a pure read + (best-effort) name write, so it is
 * unit-testable against a fixture CODEX_HOME with no spawn and no network.
 *
 * @param {{dir:string, label?:string}} args
 * @returns {{ok:true, account:object} | {ok:false, because:string}}
 */
function finishChatgptLogin({ dir, label }) {
  const who = identityOf(dir);
  if (!who) return { ok: false, because: 'the ChatGPT sign-in did not complete' };
  if (who.authMode !== 'chatgpt') {
    // A completed sign-in, but an API key -- that is the SEPARATE connection
    // type (addWithKey), never silently accepted as a subscription.
    return { ok: false, because: 'that sign-in is an API key, not a ChatGPT subscription' };
  }
  // Persist the exact typed name before rowFor reads it (mirrors addWithKey #2095);
  // best-effort, so a failed write leaves a working, unnamed subscription account.
  if (label != null && String(label).trim()) writeName(dir, label);
  const row = rowFor(dir, false);
  if (!row) return { ok: false, because: 'the ChatGPT sign-in could not be read back' };
  return { ok: true, account: row };
}

/* ── ChatGPT (subscription) sign-in driver (#2338) ────────────────────────────
 *
 * The analog of addWithKeyLive for the SUBSCRIPTION connection type. Unlike the
 * api-key path (a fast, synchronous `codex login --with-api-key` with the key on
 * stdin), a subscription sign-in is a LONG interactive flow -- codex opens a
 * browser (localhost callback) or, with --device-auth, prints a URL + user code
 * and polls -- so the user must act OUTSIDE Kosmos and we cannot block the server.
 * The driver spawns `codex login` ASYNC into a FRESH isolated CODEX_HOME, keeps a
 * session, and the route polls it. On a clean exit it hands off to
 * finishChatgptLogin (the connected gate). Never overwrites the user's ~/.codex:
 * every session gets its own labelled/nextWorkDir slot.
 *
 * Session lifetime is the server process: a mid-login server restart drops the
 * session (a deliberate MVP tradeoff vs connect.js's tmux, acceptable for a
 * ~1-minute flow; the isolated dir is cleaned by cancel or by a later add reusing
 * an auth-less slot). Sessions are held here, keyed by an opaque id. */
const chatgptSessions = new Map();

/* #2338 iter-1 (resource bounds): without these, an abandoned `codex login`
   child (the user closes the connect tab and never cancels) runs forever, and
   the session Map grows without limit because nothing ever deletes an entry.
   Two bounds close both:
     - loginTimeoutMs: a watchdog kills a still-pending child after this and
       marks the session errored, so a browser-mode login waiting on a localhost
       callback cannot hold a process (and a socket) open indefinitely.
     - sessionTtlMs: a TERMINAL session (connected/error/cancelled) is dropped
       from the Map this long after it settled -- long enough for the client's
       final poll to read the outcome, short enough that entries do not
       accumulate. All timers are unref'd so they never keep the process alive.
   Both are overridable for tests (a 5-minute real timeout is not test-able). */
let loginTimeoutMs = 5 * 60 * 1000;
/* #3436: a Windows device-code sign-in waits longer. The person has to switch to the
   browser, sign in to OpenAI and type the code, and codex's code lives 15 minutes
   (measured, codex 0.149.1), so 14 keeps the watchdog just inside it. */
let deviceLoginTimeoutMs = 14 * 60 * 1000;
let sessionTtlMs = 2 * 60 * 1000;
// After a SIGTERM (cancel/watchdog), escalate to an uncatchable SIGKILL if the
// child has not exited within this grace, so a child that ignores SIGTERM cannot
// leak its work slot / temp dir forever (the exit handler, which frees them, would
// otherwise never fire). See cancel/watchdog.
let forceKillMs = 3000;
// #3436: the watchdog for one sign-in. Only the win32 device-code path gets the longer
// wait; a browser sign-in (every Mac one) keeps loginTimeoutMs.
function chatgptLoginTimeoutMs(mode, platform = process.platform) {
  return platform === 'win32' && mode === 'device' ? deviceLoginTimeoutMs : loginTimeoutMs;
}
function setChatgptTimers({ timeout, deviceTimeout, ttl, forceKill } = {}) {
  if (Number.isFinite(timeout)) loginTimeoutMs = timeout;
  if (Number.isFinite(deviceTimeout)) deviceLoginTimeoutMs = deviceTimeout;
  if (Number.isFinite(ttl)) sessionTtlMs = ttl;
  if (Number.isFinite(forceKill)) forceKillMs = forceKill;
}
// Dirs owned by a live (non-terminal) sign-in. See resolveFreshChatgptDir.
const activeChatgptDirs = new Set();
const CHATGPT_TERMINAL = new Set(['connected', 'error', 'cancelled']);
function chatgptIsTerminal(session) { return CHATGPT_TERMINAL.has(session.state); }
function stopChatgptWatch(session) {
  if (session.timer) { clearTimeout(session.timer); session.timer = null; }
}
// Schedule a settled session's Map entry to be dropped after the read-grace TTL,
// and stop its watchdog. ONCE. This does NOT free the work slot / temp dir: that
// is done only when the child is CONFIRMED gone (its `exit`, or a spawn that never
// produced a child), because freeing a slot while a killed child is still dying
// lets a concurrent start reuse a dir the dying child could still write into.
function reapChatgptSession(session) {
  if (session.reaped) return;
  session.reaped = true;
  stopChatgptWatch(session);
  const t = setTimeout(() => { chatgptSessions.delete(session.id); }, sessionTtlMs);
  if (t && typeof t.unref === 'function') t.unref();
}
// After a SIGTERM, guarantee the child eventually dies (so its exit handler frees
// the slot/dir): if it has not exited within forceKillMs, send an uncatchable
// SIGKILL. Guarded by session.exited so it never signals a reused pid. Unref'd.
function armForceKill(session) {
  const t = setTimeout(() => {
    if (session.exited) return;
    try { session.child.kill('SIGKILL'); } catch { /* best effort */ }
  }, forceKillMs);
  if (t && typeof t.unref === 'function') t.unref();
  session.forceKillTimer = t;
}

// Resolve a FRESH isolated CODEX_HOME for a subscription login. Always creates the
// dir (madeDir true) so anti-litter is unambiguous: a labelled slot already holding
// an account is refused; otherwise an auth-less nextWorkDir slot is used (matching
// addWithKey). Returns { dir, label, madeDir } or { error }.
// `own` (a reauth's staging dir, kosmos#11417): only a dir made here. An existing auth-less slot can be a signed-out
// account's folder, conversations and all, and a staging dir is deleted whole when the sign-in ends.
function resolveFreshChatgptDir(label, { own = false, inUse } = {}) {
  let spot;
  if (label != null && String(label).trim()) {
    const clean = cleanLabel(label);
    if (!clean) return { error: 'that is not a name we can use for an account' };
    const dir = path.join(homeDir(), `.codex-${clean}`);
    if (fs.existsSync(authFile(dir))) return { error: 'there is already an OpenAI account by that name on this computer' };
    // A live sign-in already owns this labelled dir (auth.json not written yet):
    // refuse rather than let two sign-ins share one CODEX_HOME.
    if (activeChatgptDirs.has(dir)) return { error: 'a sign-in for that name is already in progress' };
    spot = { label: clean, dir };
  } else {
    // Skip dirs a live sign-in already holds, so concurrent unlabelled starts
    // never collide on the same work slot.
    const skip = new Set(activeChatgptDirs);
    for (;;) {
      spot = nextWorkDir(skip, inUse);
      if (!spot) return { error: 'we could not find a free spot for another account' };
      if (!own) break;
      try { fs.mkdirSync(spot.dir); return { dir: spot.dir, label: spot.label, madeDir: true }; }
      catch (e) {
        if (!e || e.code !== 'EEXIST') return { error: 'we could not make a place for that account on this computer' };
        skip.add(spot.dir);
      }
    }
  }
  // ATOMIC madeDir: a non-recursive mkdir tells us whether WE created the dir.
  // EEXIST means it was already there (an auth-less slot we are reusing, or a
  // race), and madeDir=false keeps our cleanup from deleting a dir we did not
  // make -- closing the existsSync-then-mkdir TOCTOU. homeDir() already exists,
  // so a non-recursive mkdir of the single `.codex-*` leaf is sufficient.
  let madeDir;
  try { fs.mkdirSync(spot.dir); madeDir = true; }
  catch (e) {
    if (e && e.code === 'EEXIST') madeDir = false;
    else return { error: 'we could not make a place for that account on this computer' };
  }
  return { dir: spot.dir, label: spot.label, madeDir };
}

/* codex-login output parser (#2338). Extracts the auth URL and, in device mode, the
   user code, from codex login's stdout/stderr. DEVICE-AUTH output was MEASURED
   2026-09-09 against real codex 0.149.1 (URL https://auth.openai.com/codex/device
   plus a hyphenated uppercase code, e.g. 3PI3-2LM3M, a 4-5 form); BROWSER-mode
   output MEASURED 2026-09-21 against real codex 0.149.1 on win32 (a loopback
   callback-server line, then the real auth.openai.com URL). Kept isolated so the gate
   touches only this function: it recognises the general shapes (an https URL; a
   short hyphenated device code of variable group length) rather than a fixed line
   format. */
/* #3436: codex colours its device-auth output even into a pipe. MEASURED 2026-09-25
   against real codex 0.149.1 on win32 (stdout piped, stdin ignored, exactly how
   startChatgptLogin spawns it): the URL line is `\x1b[94mhttps://auth.openai.com/codex/device\x1b[0m`
   and the code line `\x1b[94mABCD-EFGHI\x1b[0m`. Unstripped, the URL grab swallows the
   trailing `\x1b[0m` (ESC is not \s), and the code's `\b` never matches because the `m`
   that ends the colour sequence is a word character touching the code. Strip CSI and
   OSC sequences before any matching. */
function stripAnsi(text) {
  return String(text)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-_]/g, '');
}
function parseChatgptLoginOutput(text) {
  const out = {};
  const s = stripAnsi(text);
  // BROWSER mode prints TWO URLs, in order: codex's OWN local callback server
  // first ("Starting local login server on http://localhost:1455.") and the REAL
  // sign-in URL second ("...navigate to this URL to authenticate:\n\n
  // https://auth.openai.com/oauth/authorize?..."). MEASURED 2026-09-21 against
  // real codex 0.149.1 on win32. The old "first https URL" grab locked onto the
  // loopback server, so the client's open-page link (index.html sets openA.href =
  // authUrl) pointed at a dead local address and browser sign-in stalled at
  // awaiting-browser. Pick the first NON-loopback URL, and set authUrl ONLY then:
  // codex streams, so an early chunk can hold just the loopback line -- leaving
  // authUrl unset lets startChatgptLogin's `!session.authUrl` guard keep waiting
  // for the real URL rather than locking the loopback. Device-auth mode is
  // unaffected: its one URL (auth.openai.com/codex/device) is non-loopback.
  const isLoopback = (u) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(u);
  const url = (s.match(/https?:\/\/[^\s'"<>]+/g) || [])
    // Trim trailing sentence punctuation the greedy class swallows ("...activate."
    // or a parenthesised URL), so the client never opens a URL with a stray `.`/`)`.
    .map((u) => u.replace(/[.,;:!?)\]}'"]+$/, ''))
    .find((u) => !isLoopback(u));
  if (url) out.authUrl = url;
  // Search for the device code in text with URLs REMOVED: a verification URL often
  // contains an alnum token (a path segment or ?code=...), which would otherwise be
  // extracted as the user code in preference to the real one. The code is an uppercase
  // hyphenated token with VARIABLE group lengths -- measured 2026-09-09 against real
  // codex 0.149.1: `3PI3-2LM3M` (a 4-5 form the old fixed {4}-{4} regex missed,
  // returning code:null and leaving the device-auth UI with no code). Match ONLY that
  // hyphenated shape. An earlier unhyphenated `{6,12}` fallback guarded a no-hyphen
  // codex build we have never observed, and it broadened the match to ANY 6-12 char
  // all-caps run, so a stray uppercase word in codex output could be misread as the
  // code -- removed. If a codex build is ever MEASURED printing an unhyphenated code,
  // add that shape then, with a fixture that feeds it.
  const withoutUrls = s.replace(/https?:\/\/[^\s'"<>]+/g, ' ');
  const code = withoutUrls.match(/\b[A-Z0-9]{3,8}-[A-Z0-9]{3,8}\b/);
  if (code) out.userCode = code[0];
  return out;
}

/* #3436: the fallback when a device-auth code cannot be parsed. Rather than leave the
   person with a link and no code, the screen shows what codex itself told them to do:
   its output with colour codes and other control characters removed, blank runs
   collapsed, and bounded so a chatty codex cannot flood the status response. */
const CHATGPT_INSTRUCTIONS_MAX = 1200;
function chatgptLoginInstructions(text) {
  const clean = stripAnsi(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clean.length > CHATGPT_INSTRUCTIONS_MAX ? clean.slice(0, CHATGPT_INSTRUCTIONS_MAX).trimEnd() + '…' : clean;
}

/* #3436: which sign-in a subscription connect runs. On Windows it is ALWAYS device
   code: in browser mode codex opens the sign-in page from its own background process,
   and Windows' foreground-lock rules keep a background process from bringing a window
   forward, so the page opened BEHIND Kosmos and people missed it. Device code has
   codex print a link and a one-time code instead; the board shows both and opens the
   link itself from the page the person is looking at, so it comes to the front the
   way Claude's does. Every other platform keeps what the caller asked for. */
function chatgptLoginMode(requested, platform = process.platform) {
  if (platform === 'win32') return 'device';
  return requested === 'device' ? 'device' : 'browser';
}

/* Reported by Josh on Windows 0.6.96 (#3436 follow-up): the device-code screen showed a
   link and a code, but nothing opened the page, so the person had to go and find a
   browser. Once codex has printed BOTH the page and the code, the engine opens the page
   itself, the same way the Claude sign-in opens its link on win32 (win32signin's
   openInDefaultBrowser, reused, not copied). Only a win32 device sign-in, only once per
   sign-in, and only a link that is exactly OpenAI's https sign-in host with nothing on it
   that could change how rundll32 reads its command line. The page's own "Open the
   sign-in page again" link stays as the fallback. A Mac never reaches this. */
const CHATGPT_DEVICE_PAGE_HOST = 'auth.openai.com';
function chatgptDeviceLinkToOpen(link) {
  let u;
  try { u = new URL(String(link || '')); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== CHATGPT_DEVICE_PAGE_HOST) return null;
  if (u.username || u.password || u.port) return null;
  const s = u.toString();
  return require('./win32signin').UNSAFE_ON_COMMAND_LINE.test(s) ? null : s;
}
/* Seam: tests record what would open instead of opening a real browser. With no seam
   set, only a real win32 host opens anything, so a test that injects platform 'win32'
   on a Mac never spawns rundll32. */
let chatgptOpenerFn = null;
function setChatgptBrowserOpener(fn) { chatgptOpenerFn = typeof fn === 'function' ? fn : null; }
function chatgptBrowserOpener() {
  if (chatgptOpenerFn) return chatgptOpenerFn;
  return process.platform === 'win32' ? require('./win32signin').openInDefaultBrowser : null;
}
function maybeOpenChatgptDevicePage(session, platform) {
  if (session.pageOpened || platform !== 'win32' || session.mode !== 'device') return;
  if (!session.authUrl || !session.userCode || chatgptIsTerminal(session)) return;
  session.pageOpened = true;   // once per sign-in, even if the link is refused below
  const link = chatgptDeviceLinkToOpen(session.authUrl);
  const open = link && chatgptBrowserOpener();
  if (!open) return;
  try { open(link); } catch { /* the page's own link is the fallback */ }
}

/* #2584: validate a dir handed to startChatgptLogin as a REAUTH target -- the
 * existing chatgpt-subscription account to sign in again AS. It must be a codex
 * home directly inside this computer's home (the same NAME guard forgetAccount
 * uses, so an arbitrary path is refused as "not an account"), and it must
 * currently hold a chatgpt account (auth_mode:chatgpt with a decodable identity).
 * Returns the resolved dir, whether it is the default home, and the CURRENT email
 * so the reauth can refuse a sign-in that lands a DIFFERENT account (a swap, not
 * a refresh). An api-key account is refused: it is not reauthable via this flow,
 * the same line the UI draws (api-key rows switch by remove-and-re-add). */
function reauthTarget(dir, { signedOut = false } = {}) {
  const home = path.resolve(homeDir());
  const clean = path.resolve(String(dir == null ? '' : dir));
  const base = path.basename(clean);
  if (path.dirname(clean) !== home || !(base === '.codex' || base.startsWith('.codex-'))) {
    return { error: 'that is not an OpenAI account on this computer' };
  }
  /* kosmos#11500: a folder its agents still name after `codex logout` took its auth.json. There is no identity left to
     match, so the new sign-in is taken as it comes, into that folder (the caller has checked the folder is signed out
     and used by an agent). The main folder is not one: it has its own rules. */
  if (signedOut) {
    if (base === '.codex') return { error: 'that is not an OpenAI account on this computer' };
    if (authPresent(clean) !== false) return { error: 'that account is not signed out, so it was left unchanged' };
    return { dir: clean, isDefault: false, expectEmail: null, signedOut: true };
  }
  const who = identityOf(clean);
  if (!who) return { error: 'that account has no readable sign-in to refresh' };
  if (who.authMode !== 'chatgpt') {
    return { error: 'that account is an API key, not a ChatGPT subscription' };
  }
  if (!who.email) {
    // Reauth-in-place works by MATCHING identity, so an account whose identity we
    // cannot read cannot be safely refreshed in place: we could not tell a refresh
    // from a swap. Refuse here (the product answer there is remove-and-re-add), and
    // fail closed again at the promote guard for the new sign-in's identity.
    return { error: 'we could not read this account\'s identity, so it cannot be refreshed in place' };
  }
  return { dir: clean, isDefault: clean === path.resolve(defaultDir()), expectEmail: who.email };
}

/* kosmos#11500: one folder, however it is spelled (a link to it, or the home spelled another way). */
function samePath(a, b) {
  const real = (d) => { try { return fs.realpathSync.native(d); } catch { return path.resolve(d); } };
  return real(a) === real(b);
}

/* #2584: promote a completed reauth's auth.json from the throwaway STAGING dir
 * into the LIVE account dir, atomically. A single renameSync MOVES the staging
 * auth.json onto the live one -- the staging file itself is the source, there is no
 * temp copy -- so the live account is never left half-written (rename is atomic
 * within the one filesystem, both dirs being under this computer's home) AND the
 * staging copy is gone in the same syscall (no #1492 duplicate window). The live dir
 * is touched ONLY here, and ONLY after the sign-in verified AND the identity matched,
 * so no failure of the sign-in itself can reach it.
 * kosmos#11500: `exclusive` is the signed-out folder's arm: there is no identity to match, it may make the folder,
 * and it never replaces an auth.json already there. */
function promoteReauth(stagingDir, liveDir, { exclusive = false, link = fs.linkSync } = {}) {
  const src = authFile(stagingDir);
  const dst = authFile(liveDir);
  if (exclusive) {
    // kosmos#11500: into a signed-out folder, never over a sign-in that landed there meanwhile: link refuses an existing
    // auth.json (EEXIST), where rename would replace it. A disk without hard links takes an exclusive copy instead.
    const meanwhile = { ok: false, because: 'this account was signed in another way meanwhile, so it was left unchanged' };
    const failed = { ok: false, because: 'we signed in but could not update this account on the computer' };
    // A signed-out folder may have been deleted since; its agents still name that path, so it is made again. If the
    // sign-in then cannot go in, the folder made here goes again (rmdir: only while empty).
    let made = false;
    if (!fs.existsSync(liveDir)) { try { fs.mkdirSync(liveDir, { recursive: true, mode: 0o700 }); made = true; } catch { return failed; } }
    const undo = (r) => { if (made) { try { fs.rmdirSync(liveDir); } catch { /* something is in it: left as it is */ } } return r; };
    try { link(src, dst); } catch (e) {
      if (e && e.code === 'EEXIST') return undo(meanwhile);
      if (!(e && ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(e.code))) return undo(failed);
      try { fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL); } catch (c) { return undo(c && c.code === 'EEXIST' ? meanwhile : failed); }
    }
    try { fs.unlinkSync(src); } catch { /* the caller's dropDirIfOurs removes the staging dir whole */ }
    return { ok: true };
  }
  try {
    // Atomic MOVE within the one filesystem (both dirs are under this computer's home).
    // rename BOTH replaces the live auth.json whole (it is never left half-written) AND
    // removes the staging copy in the SAME syscall -- so there is no window in which
    // both dirs hold a valid auth.json for list() to surface as a duplicate account
    // (#1492), which a copy-then-remove would leave open between the two steps.
    fs.renameSync(src, dst);
    return { ok: true };
  } catch {
    // The live account is untouched on failure (rename is all-or-nothing), and the
    // staging dir is cleaned by the caller's dropDirIfOurs.
    return { ok: false, because: 'we signed in but could not update this account on the computer' };
  }
}

/**
 * Start a ChatGPT subscription sign-in: spawn `codex login` (browser) or
 * `codex login --device-auth` (device) into a fresh isolated CODEX_HOME and watch
 * it. Non-blocking; the caller polls chatgptLoginStatus.
 *
 * #2584: pass `reauthDir` to sign in again AS an existing chatgpt account. The
 * sign-in still runs in a fresh throwaway staging dir; on success + an identity
 * match its auth.json is promoted atomically into `reauthDir`. A failed or
 * cancelled reauth leaves the live account untouched (no duplicate, no loss).
 * #3436: on win32 the mode is always device (chatgptLoginMode); `platform` is
 * injectable for tests and defaults to this computer's.
 * @param {{label?:string, mode?:string, codexBin:string, reauthDir?:string, platform?:string, inUse?:(dir:string)=>boolean}} args  inUse: see nextWorkDir
 * @returns {{ok:true, sessionId:string, mode:string} | {ok:false, because:string}}
 */
function startChatgptLogin({ label, mode, codexBin, reauthDir, reauthSignedOut = false, platform, inUse } = {}) {
  const bin = String(codexBin || '');
  if (!bin || !runners.isRunnable(bin)) return { ok: false, because: MISSING_RUNNER_SENTENCE };
  const m = chatgptLoginMode(mode, platform || process.platform);
  // #2584: a REAUTH signs in again AS an existing chatgpt account. Validate the
  // target first, then run the sign-in into a FRESH throwaway STAGING dir exactly
  // like a new sign-in, and promote its auth.json into the live dir ONLY on
  // success + an identity match. The live account is never in the failure/cleanup
  // path, so a failed/cancelled/timed-out reauth can neither destroy nor
  // duplicate it (#1492). Reuses the fresh-dir + anti-litter machinery unchanged.
  let reauth = null;
  if (reauthDir != null && String(reauthDir) !== '') {
    reauth = reauthTarget(reauthDir, { signedOut: reauthSignedOut === true });
    if (reauth.error) return { ok: false, because: reauth.error };
    // Refuse a second concurrent reauth of the SAME account (the guard pattern
    // resolveFreshChatgptDir already uses for a labelled dir). Allowing it is not
    // destructive -- last promote wins and both are the same account -- but one
    // in-flight reauth per account keeps the model simple and matches this file.
    if (activeChatgptDirs.has(reauth.dir)) return { ok: false, because: 'a sign-in for that account is already in progress' };
  }
  // A reauth stages in a fresh unlabelled slot and ignores `label` (the account
  // keeps its own name); a new sign-in resolves by label as before.
  const spot = resolveFreshChatgptDir(reauth ? null : label, { own: Boolean(reauth), inUse: reauth ? undefined : inUse });
  if (spot.error) return { ok: false, because: spot.error };
  // Reserve the work slot for the life of this sign-in, so a concurrent start is
  // handed a different one (see resolveFreshChatgptDir / nextWorkDir). For a reauth,
  // reserve the live account dir too, so a second concurrent reauth of it is refused.
  activeChatgptDirs.add(spot.dir);
  if (reauth) activeChatgptDirs.add(reauth.dir);
  const args = m === 'device' ? ['login', '--device-auth'] : ['login'];
  let child;
  try {
    const cmd = tunnelCommand(bin, args);
    child = spawn(cmd.file, cmd.args, { env: envSet({ ...process.env }, 'CODEX_HOME', spot.dir), stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    activeChatgptDirs.delete(spot.dir);
    if (reauth) activeChatgptDirs.delete(reauth.dir);
    if (spot.madeDir) { try { fs.rmSync(spot.dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    return { ok: false, because: 'we could not start the OpenAI sign-in' };
  }
  const sessionId = crypto.randomBytes(16).toString('hex');
  const session = { id: sessionId, child, dir: spot.dir, label: reauth ? null : label, madeDir: spot.madeDir, mode: m, state: 'starting', buf: '', account: null, error: null, timer: null, forceKillTimer: null, exited: false, reaped: false, reauthDir: reauth ? reauth.dir : null, reauthReleased: false, holdFreed: false, reauthIsDefault: reauth ? reauth.isDefault : false, expectEmail: reauth ? reauth.expectEmail : null, signedOutDir: !!(reauth && reauth.signedOut) };
  chatgptSessions.set(sessionId, session);
  // Anti-litter a sign-in that did NOT land a subscription account:
  //   - a dir WE created -> remove it whole;
  //   - a REUSED auth-less slot (madeDir=false, EEXIST) -> remove ONLY the auth.json
  //     codex may have written, so a refused (e.g. api-key) or failed sign-in never
  //     leaves a spurious account in an existing slot (it would surface in list()).
  // A real subscription account (session.account set) is always kept.
  const dropDirIfOurs = () => {
    // #2584: for a REAUTH the real account lives in session.reauthDir; session.dir
    // is a throwaway STAGING slot this sign-in made (#11417), so it is removed here -- on success its
    // auth.json has already been promoted, on failure nothing was promoted. The
    // live account dir is NEVER touched by cleanup, which is exactly what makes a
    // failed reauth unable to destroy or duplicate it.
    if (session.account && !session.reauthDir) return;
    if (session.madeDir) { try { fs.rmSync(session.dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    else { try { fs.rmSync(authFile(session.dir), { force: true }); } catch { /* best effort */ } }
  };
  // Free the work slot and drop a temp dir. Call ONLY when the child is confirmed
  // gone (its `exit`, or a spawn that produced no child), never right after a
  // still-async kill(). Idempotent: Set.delete and rmSync(force) both no-op twice.
  const freeSlotAndDir = () => { session.holdFreed = true; activeChatgptDirs.delete(session.dir); if (session.reauthDir && !session.reauthReleased) activeChatgptDirs.delete(session.reauthDir); dropDirIfOurs(); };
  const onData = (d) => {
    session.buf += String(d);
    const parsed = parseChatgptLoginOutput(session.buf);
    if (parsed.authUrl && !session.authUrl) session.authUrl = parsed.authUrl;
    if (parsed.userCode && !session.userCode) session.userCode = parsed.userCode;
    if (session.state === 'starting') session.state = m === 'device' ? 'awaiting-code' : 'awaiting-browser';
    maybeOpenChatgptDevicePage(session, platform || process.platform);
  };
  // codex may print the URL/code to either stream; watch both.
  if (child.stdout) child.stdout.on('data', onData);
  if (child.stderr) child.stderr.on('data', onData);
  child.on('error', () => {
    // Guard EVERY terminal state, not just cancelled: an `error` arriving after a
    // code-0 `connected` exit must not overwrite state to error while keeping the
    // account, and a doubled error/exit must not clean up twice.
    if (chatgptIsTerminal(session)) return;
    session.state = 'error';
    session.error = 'the OpenAI sign-in process failed to run';
    // A spawn-level `error` (e.g. ENOENT) means no child is running, and `exit`
    // may never fire, so free here. If `exit` does follow, freeSlotAndDir is
    // idempotent.
    freeSlotAndDir();
    reapChatgptSession(session);
  });
  child.on('exit', (code) => {
    // Runs for EVERY exit, INCLUDING a kill() from cancel/watchdog. Only here is
    // the child guaranteed dead, so this is where the slot/dir are freed.
    session.exited = true;
    if (session.forceKillTimer) { clearTimeout(session.forceKillTimer); session.forceKillTimer = null; }
    if (chatgptIsTerminal(session)) {
      // cancel/watchdog/error already set the terminal state and scheduled the
      // Map drop; the child we killed has now truly exited, so it is finally safe
      // to release its slot and remove a temp dir.
      freeSlotAndDir();
      return;
    }
    if (code === 0) {
      const fin = finishChatgptLogin({ dir: session.dir, label: session.label });
      if (fin.ok) {
        if (session.reauthDir) {
          // #2584: verified in staging. Refuse a DIFFERENT account (this signs in
          // again AS the existing one, it never swaps it), then promote atomically
          // into the live dir. A refusal or a failed promote leaves the live
          // account untouched and falls through to the shared error cleanup below,
          // which removes only the staging dir.
          const got = identityOf(session.dir);
          const newEmail = got && got.email ? got.email : null;
          // FAIL CLOSED (a signed-out folder, kosmos#11500, has no old identity: the signedOutDir checks below decide
          // it). Otherwise: promote ONLY when both identities are readable AND equal. If
          // either the live account's identity (session.expectEmail) or the new
          // sign-in's (newEmail) cannot be decoded, we cannot confirm this refreshes
          // the SAME account, so we refuse rather than promote an unverified auth.json
          // over the live one. An `&&` chain that promotes on the else would fail OPEN
          // exactly when identity is unreadable -- the worst case. (reauthTarget already
          // refuses an emailless live account, so a null here is the new sign-in.)
          if (session.signedOutDir && !(newEmail && got.authMode === 'chatgpt')) {
            session.error = 'we could not read that sign-in, so this account was left unchanged';
          } else if (session.signedOutDir && authPresent(session.reauthDir) !== false) {
            session.error = 'this account was signed in another way meanwhile, so it was left unchanged';
          } else if (session.signedOutDir && list().some((a) => a && a.email === newEmail
            && !samePath(a.dir, session.dir) && !samePath(a.dir, session.reauthDir))) {
            // kosmos#11500: the same account in two folders is listed twice (#1492); its own folder already has it.
            session.error = 'that account is already on this computer, so this account was left unchanged. Sign in with another account, or move its agents from their own pages';
          } else if (!session.signedOutDir && !(session.expectEmail && newEmail && newEmail === session.expectEmail)) {
            session.error = (session.expectEmail && newEmail)
              ? 'that sign-in was for a different account, so this account was left unchanged'
              : 'we could not confirm that sign-in is the same account, so this account was left unchanged';
          } else {
            const promoted = promoteReauth(session.dir, session.reauthDir, { exclusive: !!session.signedOutDir });
            if (!promoted.ok) {
              session.error = promoted.because;
            } else {
              const row = rowFor(session.reauthDir, session.reauthIsDefault);
              if (row) {
                session.state = 'connected';
                session.account = row;
                freeSlotAndDir(); reapChatgptSession(session); return;
              }
              // Defensive parity with finishChatgptLogin's `if (!row)` guard: never
              // report connected with a null account. Unreachable in practice (identityOf
              // just read these bytes and rename does not alter content), but a
              // vanished/again-unreadable auth.json settles as error, not a false connect.
              session.error = 'the sign-in could not be read back after updating this account';
            }
          }
        } else {
          session.state = 'connected'; session.account = fin.account; freeSlotAndDir(); reapChatgptSession(session); return;
        }
      } else {
        session.error = fin.because;
      }
    } else {
      session.error = 'the OpenAI sign-in did not complete';
    }
    session.state = 'error';
    freeSlotAndDir();
    reapChatgptSession(session);
  });
  // Watchdog: bound an abandoned sign-in. Unref'd so it never keeps the process up.
  // It kills the child and schedules the Map drop; the slot/dir are freed by the
  // `exit` handler when the killed child actually dies.
  session.timer = setTimeout(() => {
    if (chatgptIsTerminal(session)) return;
    try { session.child.kill(); } catch { /* best effort */ }
    armForceKill(session); // SIGKILL if it ignores SIGTERM, so exit (and the slot free) happens
    session.state = 'error';
    session.error = 'the OpenAI sign-in timed out';
    reapChatgptSession(session);
  }, chatgptLoginTimeoutMs(m, platform || process.platform));
  if (session.timer && typeof session.timer.unref === 'function') session.timer.unref();
  // authUrl/userCode are NOT returned here: they are printed by codex AFTER this
  // synchronous return (via onData), so they are always absent at this point. The
  // client reads them from chatgptLoginStatus, which is where they actually land.
  return { ok: true, sessionId, mode: m };
}

/** Poll a subscription sign-in. @returns {{ok:true, state, authUrl?, userCode?, account?, error?} | {ok:false, because}} */
function chatgptLoginStatus(sessionId) {
  const s = chatgptSessions.get(sessionId);
  if (!s) return { ok: false, because: 'no such sign-in in progress' };
  const out = { ok: true, state: s.state, authUrl: s.authUrl, userCode: s.userCode, account: s.account, error: s.error };
  // #3436: a device sign-in whose code we could not read still hands the person
  // codex's own words, so the screen never shows a link with nothing to type.
  // Browser mode never carries it, so its answer is unchanged.
  if (s.mode === 'device' && !s.userCode && s.buf) {
    const said = chatgptLoginInstructions(s.buf);
    if (said) out.instructions = said;
  }
  return out;
}

/* #5994: the sign-ins whose "Sign in again" still holds this live account dir, settled or not (a watchdog or a cancel
   that just fired leaves the hold until the child exits; it can no longer promote, so it is still only the account's
   own hold). Only sessions still in chatgptSessions are seen: one reaped after sessionTtlMs whose child still lives is
   not, and its hold then refuses as any other would. That needs forceKillMs >= sessionTtlMs or a child that survives
   SIGKILL; the defaults are 3 s and 2 min. */
function ownReauthsOf(dir) {
  const out = [];
  for (const [id, s] of chatgptSessions) if (s.reauthDir === dir && !s.reauthReleased && !s.holdFreed) out.push(id);
  return out;
}
/* #5994: true when `dir` is held by its own reauth. No other sign-in can be staging into the same path: a live account
   dir holds an auth.json, so resolveFreshChatgptDir refuses it as a label and nextWorkDir skips it, and a dir another
   sign-in already holds is refused for a reauth by startChatgptLogin (activeChatgptDirs.has(reauth.dir)). */
function isHeldByOwnReauth(dir) {
  return activeChatgptDirs.has(dir) && ownReauthsOf(dir).length > 0;
}
/* #5994: cancel the account's own reauths and drop their hold on the live dir now. Cancelling settles the session,
   so its exit can no longer promote into the dir; the staging slot stays reserved, and is cleaned, when the child
   exits, as on any cancel. reauthReleased stops that late exit from releasing a hold someone takes on this path
   afterwards. */
function releaseOwnReauth(dir) {
  for (const id of ownReauthsOf(dir)) {
    cancelChatgptLogin(id);
    chatgptSessions.get(id).reauthReleased = true;   // still in the Map: the reap is a timer
  }
  // Drop the hold unless another live sign-in is staging into this same path. Defence only: isHeldByOwnReauth's premise
  // says that cannot happen, and no test can reach this branch.
  for (const s of chatgptSessions.values()) if (s.dir === dir && !s.holdFreed) return;
  activeChatgptDirs.delete(dir);
}

/** Cancel a PENDING subscription sign-in: kill the child; the exit handler then
    frees the slot and anti-litters the dir once the child is truly gone. */
function cancelChatgptLogin(sessionId) {
  const s = chatgptSessions.get(sessionId);
  if (!s) return { ok: false, because: 'no such sign-in in progress' };
  // Do NOT regress an already-settled session: a connected one keeps its real
  // account (cancelling it would report `cancelled` over a live account), and an
  // errored/cancelled one is already done. There is nothing pending to cancel.
  if (chatgptIsTerminal(s)) return { ok: true, cancelled: false };
  s.state = 'cancelled';
  try { s.child.kill(); } catch { /* best effort */ }
  armForceKill(s); // SIGKILL if it ignores SIGTERM, so exit (and the slot free) happens
  reapChatgptSession(s); // schedule the Map drop; the exit handler frees slot + dir
  return { ok: true, cancelled: true };
}

/* ── live check (#960) ───────────────────────────────────────────────────
   `codex login status` is LOCAL ONLY -- verified by pointing CODEX_HOME at a
   directory holding a fabricated, never-valid key and getting "Logged in
   using an API key" back anyway. It cannot be this module's live check.
   A raw apikey-mode key can be verified directly against OpenAI's own API
   (GET /v1/models, the standard cheap verification call: 200 for a working
   key, 401 for a rejected one), so this module gets its own real live check
   rather than trusting the shape of a local file -- the exact #881/#959
   discipline, applied to the other provider. Own fetcher seam, matching
   tokendoor.js's and subscription.js's per-module convention: each external
   I/O boundary in this codebase is independently controllable in tests. */
let fetcher = null;
function setFetcher(fn) { fetcher = typeof fn === 'function' ? fn : null; }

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
  /* The harness seam: docs/browser-checks runs a real server process, where
     setFetcher() cannot reach, so the models URL itself is overridable, the
     way AGENT_WORKFORCE_RELEASE_BASE points the updater at a fixture. Read
     per call, so a test can set it after require. A shipped install never
     sets it, and an unset value is OpenAI's real endpoint. Without this the
     page gate sent a fake key to api.openai.com on every cut and, since
     #962 made the badge honest, read "did not accept this key" (0.5.59a). */
  const url = process.env.AGENT_WORKFORCE_OPENAI_MODELS_URL || 'https://api.openai.com/v1/models';
  try {
    return await f(url, { method: 'GET', headers: { authorization: 'Bearer ' + key } });
  } catch (err) {
    /* ⚠️ NO RAW err.message HERE -- the same rule subscription.js's checkLive()
       is built on: a raw network/fetch error can carry anything (a DNS
       failure string, a stack fragment, a proxy's own error page), and this
       module's whole reason for existing is sentences a non-technical
       person can read. Caught by this file's own test before it ever
       shipped, not by review. */
    return { status: 0, body: null, unreachable: true, because: 'we could not reach OpenAI to check whether this key still works' };
  }
}

/** What OpenAI says about a key, asked live: NONE only for its own `invalid_api_key`. Reads and writes no file. */
async function keyVerdict(key) {
  const STATE = subscription.STATE;
  const r = await askModels(key);
  if (r.unreachable) {
    return { state: STATE.UNKNOWN, plan: null, checkedLive: true, because: r.because };
  }
  if (r.status === 200) {
    return { state: STATE.CONNECTED, plan: null, checkedLive: true, because: 'OpenAI confirmed this key still works' };
  }
  if (r.status === 401 || r.status === 403) {
    /* ⚠️ A 401/403 IS NOT ALWAYS "THE KEY IS BAD". Caught in challenge-loop
       iteration 2: an OpenAI project key can be scoped/restricted in the
       dashboard and legitimately lack permission to LIST models while still
       being fully valid for everything an agent actually does with it --
       that also answers 401/403 here, for a permissions reason, not a
       revoked-key reason. Only OpenAI's own `invalid_api_key` error code is
       a POSITIVE confirmation the key itself is rejected; anything else
       shaped like a 401/403 is an honest "we asked and got refused, but
       cannot confirm the key is bad" -- UNKNOWN, not a guessed NONE. This
       is the same asymmetry rule as everywhere else in this module, applied
       to a response body's error code instead of a missing/corrupt file. */
    const code = r.body && r.body.error && typeof r.body.error.code === 'string' ? r.body.error.code : null;
    if (code === 'invalid_api_key') {
      return { state: STATE.NONE, plan: null, checkedLive: true, because: 'OpenAI did not accept this key' };
    }
    return {
      state: STATE.UNKNOWN, plan: null, checkedLive: true,
      because: 'OpenAI refused to check this key in a way that does not confirm the key itself is bad',
    };
  }
  return {
    state: STATE.UNKNOWN, plan: null, checkedLive: true,
    because: 'we asked OpenAI whether this key still works and it answered ' + (r.status || 'nothing usable'),
  };
}

/**
 * `identityOf()`'s file-read answer, but confirmed live with OpenAI.
 *
 * @param {string} dir  the codex/openai home to check.
 * @param {{cached?: boolean}} [opts]  #1921: `cached:true` makes the chatgpt live check a
 *   NON-BLOCKING cache read (codexsigninlive.livenessCached, grey on a cold miss) for the HTTP
 *   render path; omitted/false awaits a fresh handshake (codexauthprobe + create.accountConnectable).
 * @returns {Promise<{state: string, plan: null, because: string, checkedLive: true, reauthRequired?: boolean}>}
 */
async function checkLive(dir, opts) {
  opts = opts || {};
  const STATE = subscription.STATE;
  const got = readAuthFile(dir);
  /* ⚠️ ABSENT AND UNREADABLE ARE TWO DIFFERENT FACTS. No file at all is a
     real, positively confirmed NONE -- nobody has ever signed in here. A
     file that exists but does not parse (corrupted, half-written, a future
     codex version writing a shape this file cannot read) is UNKNOWN: we
     genuinely cannot tell, and asserting NONE for it would be exactly the
     false negative this whole feature exists to prevent. */
  if (got.kind === 'absent') {
    // #2790 outcome (c): never signed in. NONE + reauthRequired:false is what ICK's driver
    // reads to offer a FRESH "sign in" rather than the "sign in again" a dead sign-in (b) gets.
    return { state: STATE.NONE, plan: null, checkedLive: true, reauthRequired: false, because: 'nobody has signed in to this account yet' };
  }
  if (got.kind === 'unreadable') {
    return { state: STATE.UNKNOWN, plan: null, checkedLive: true, because: 'we could not read this account\'s settings' };
  }
  // identityFromData(), not identityOf(dir): identityOf() would re-read and
  // re-parse the SAME file readAuthFile() already read above into `got` --
  // caught in challenge-loop iteration 2, both as needless I/O and as a
  // narrow TOCTOU (the file could change between the two reads, so a
  // decision already made from `got` could silently disagree with a second,
  // independent read of it).
  const who = identityFromData(got.data);
  if (!who) {
    // The file parses, but not into a shape this module recognises (an
    // auth_mode neither apikey nor chatgpt, or an apikey entry with no
    // usable key) -- unrecognised, not absent, so this is UNKNOWN too.
    return { state: STATE.UNKNOWN, plan: null, checkedLive: true, because: 'we could not find a usable sign-in in this account\'s settings' };
  }
  if (who.authMode !== 'apikey') {
    /* A ChatGPT sign-in has TWO independent liveness signals for THIS branch, and we use the
       CHEAP, unambiguous one FIRST, then fall through to the live handshake for the rest.

       (1) #2790 Phase 2 -- the OFFLINE, provable-lapse signal (merged to main from the
       subscription-expiry lane). codex's ChatGPT-mode auth hands us an id_token (an identity
       claim), not a bearer credential testable against /v1/models. But the id_token carries
       `chatgpt_subscription_active_until`, the subscription's own validity end OpenAI writes and
       refreshes; a value in the PAST is a lapsed subscription with no ambiguity, so we red the
       badge on it WITHOUT any network call -- but ONLY when the token is itself still VALID
       (`exp` in the future), so an idle-but-working sub whose short token merely expired is not
       false-reddened (see chatgptSubscriptionWindow). It runs first because when it fires it is
       both free and certain, sparing the ~20s handshake below. */
    const win = chatgptSubscriptionWindow(got.data);
    const nowMs = Date.now();
    if (win && win.activeUntil !== null && win.exp !== null
        && win.exp > nowMs && win.activeUntil < nowMs) {
      return {
        state: STATE.NONE, plan: null, checkedLive: true,
        because: 'this ChatGPT subscription has lapsed (its active-until date has passed)',
      };
    }

    /* (2) #2790 -- the LIVE signal, for everything the offline check leaves open (an absent or
       still-open window, or a lapsed-but-expired-token sub the offline check conservatively
       skips). Not a raw GET /v1/models (the id_token is not a bearer key), but codex's OWN
       `codex doctor --json`, which runs a live WS handshake to chatgpt.com/backend-api with the
       sign-in's credentials -- closing the silent-failure this card is about: a dead sign-in that
       left agents Idle with no red. engine/codexsigninlive maps the doctor's
       websocket_reachability check to live/dead/unknown (cached per codex-home, off-tick), and it
       NEVER reports dead on a network fault (the #1930 never-false-red rule): 'dead' needs the
       endpoint reachable, so a refused handshake can only be the credential.
       🔑 THREE DISTINGUISHABLE OUTCOMES (kosmos#2338, Ice Cream Kitty's driver + green-badge +
       tier consumers read these verbatim). subscription.STATE has no reauth value, so the
       signed-in-but-dead (b) vs never-signed-in (c) split rides on `reauthRequired`:
         live    -> CONNECTED                     (green badge; codexauthprobe -> HEALTHY)
         dead    -> NONE + reauthRequired:true     ("sign in again"; codexauthprobe -> EXPIRED, reddens)
         unknown -> UNKNOWN                        (network/uncheckable; no driver action, no red)
       The never-signed-in (c) case is the `got.kind === 'absent'` return above (NONE,
       reauthRequired:false); it does not reach here because there is no auth file to parse.
       📌 `reauthRequired` is CHATGPT-SCOPED: it is meaningful only for a sign-in (this branch
       and the absent case). An apikey account has no "sign in again", so its returns leave the
       field unset (falsy), and ICK's driver keys on `authMode === 'chatgpt'` before reading it.
       ⏱ LATENCY, STATED HONESTLY (the #1885/#1921 off-tick rule). `liveness` runs `codex doctor`,
       a live handshake, so on a COLD cache checkLive here blocks up to codexsigninlive.TIMEOUT_MS
       (~20s) where it used to return UNKNOWN instantly. Bounded: a HEALTHY sign-in handshakes in
       under a second (only a DEAD/slow one waits out the timeout, and there the caller is about to
       learn it is broken), it is cached per home for one TTL, and codexauthprobe already warms the
       cache off the request path for any account with a running agent. One aligned
       consequence to know: create.accountConnectable (#1903) now gets a REAL verdict for a sign-in
       instead of a fail-open UNKNOWN, so creating an agent on a confirmed-dead sign-in can now be
       refused rather than silently bound -- which is exactly the silent-binding this card is about.
       🔑 #1921 RENDER SPLIT: the HTTP/badge render path (listLive) passes { cached:true } and reads
       the NON-BLOCKING cached verdict (codexsigninlive.livenessCached -- grey on a cold miss),
       so an /api/accounts render NEVER waits on codex doctor. The awaited fresh handshake is kept
       only for the callers that must have a real verdict now: codexauthprobe (which WARMS the cache
       off the request path) and create.accountConnectable. So the board's 5s tick and every HTTP
       render stay off the handshake; only the warmer and the connectable pre-flight reach it.
       (#3997: the /api/accounts route itself also STARTS a cold home's check without awaiting it, and
       its Check now route awaits a fresh one on a press.) */
    const cachedLive = opts.cached ? codexsigninlive.livenessCached(dir) : null;
    const live = cachedLive ? cachedLive.verdict : await codexsigninlive.liveness(dir);
    if (live === 'live') {
      return { state: STATE.CONNECTED, plan: null, checkedLive: true, reauthRequired: false, because: 'the OpenAI sign-in reached ChatGPT, so it is working' };
    }
    if (live === 'dead') {
      // Says what was OBSERVED (codex could not reach OpenAI with this sign-in), not a claim we
      // cannot prove offline (the credential is revoked) -- a persistent WSS block reads dead too.
      return { state: STATE.NONE, plan: null, checkedLive: true, reauthRequired: true, because: 'signed in, but Codex could not reach OpenAI with this sign-in; try signing in again' };
    }
    /* ⚠️ UNKNOWN, NOT NONE, AND NOT A GUESSED CONNECTED EITHER, for everything else: liveness
       could not reach ChatGPT (network/uncheckable) and the offline window did not fire. A badge
       this codebase cannot actually verify must never claim it did -- a false red (telling a
       working sub it is broken) is the inverted #874 harm. Fail-open to grey on all doubt. */
    /* #4538: no answer in the cache yet is not "could not reach": the list starts that check as it reads (server.js),
       and it usually answers within a second or two. "Could not reach" is kept for a check that ran and got none.
       ⚠️ "checking" is true only because the /api/accounts route starts a cold home's check before it calls this with
       { cached:true } (its only such caller today). A new cached caller must start that check too, or say otherwise. */
    if (cachedLive && cachedLive.cause === codexsigninlive.NOT_CHECKED) {
      return { state: STATE.UNKNOWN, plan: null, checkedLive: true, reauthRequired: false,
        because: 'checking this sign-in with ChatGPT now' };
    }
    return {
      state: STATE.UNKNOWN, plan: null, checkedLive: true, reauthRequired: false,
      because: 'we could not reach ChatGPT to check this sign-in, so we cannot say whether it works',
    };
  }
  // The key, from the SAME parsed read readAuthFile() already did above --
  // no second file read anywhere in this function any more.
  const key = got.data.OPENAI_API_KEY;
  if (typeof key !== 'string' || !key) {
    return { state: STATE.UNKNOWN, plan: null, checkedLive: true, because: 'we could not read this account\'s key to check it' };
  }
  return keyVerdict(key);
}

/* #1026: the OpenAI side of the model picker, sourced from the /v1/models the
   key check already fetches and used to discard, never from a hardcoded name.
   A wrong model name is not cosmetic -- it is an agent that fails to start --
   so the `arg` a runner is launched with is always a real id the account just
   told us it has. This module only decides WHICH of those to show and how to
   describe them.

   ⚠️ FILTERING IS THE WORK, not an afterthought. /v1/models returns everything
   the key can reach: embeddings, tts, whisper, image, moderation, realtime and
   transcribe models codex cannot drive as a chat agent, mixed in with the chat
   models. Two filters, and the safety ORDER is deliberate:
     - an ALLOWLIST of chat families by id prefix (gpt-5, gpt-4.1, gpt-4o,
       chatgpt, o1, o3, o4, plus the bare gpt-4 catch-all and codex; see the
       OPENAI_CHAT_FAMILIES constant). A brand-new chat family with an unknown prefix is
       missed until this list learns it -- an UNDER-offer, which is invisible
       and safe. The opposite error, offering a non-chat model, is the
       fail-to-start this card exists to prevent, so we take the safe side on
       purpose and name it as the weakest premise.
     - a DENYLIST of non-chat variants WITHIN those families (gpt-4o-audio-*,
       -realtime-*, -transcribe, -search-*, -tts and the like), because those
       ARE gpt-4o-* by prefix yet are not chat-completion models a runner drives.
   Between the two, only plausibly-drivable chat models survive.

   The `why` lines are copy keyed by family (no runner can produce them); the
   `arg`/id always comes from the account. */
/* rank low = more capable / preferred as default. prefix matched lowercased.
   ⚠️ ORDER MATTERS: openaiModelClass takes the FIRST prefix an id startsWith, and
   some prefixes nest ('gpt-4o' and 'gpt-4.1' both startWith 'gpt-4'), so the
   specific families are listed BEFORE the bare 'gpt-4' catch-all. A row's why/
   rank comes from the first match, so mis-ordering would mis-describe a model,
   never mis-classify it as non-chat. */
const OPENAI_CHAT_FAMILIES = [
  /* kosmos#8593: gpt-6 is recognised (gpt-6-astra, a user's request). Before this it classed 'unknown': offered, sorted
     first by version, but marked "compatibility not verified" and never the default. The bundled Codex runs it from
     0.169.0 (engine/runners.js). Its ORDER still comes from openaiHighTierRank (version then tier), so it sorts above
     every gpt-5.x; the rank here only matters if that parse ever misses. */
  { rank: 0, prefix: 'gpt-6', why: 'OpenAI\'s newest and most capable. For work where being right matters more than being quick.' },
  { rank: 0, prefix: 'gpt-5', why: 'A very capable OpenAI model. For work where being right matters more than being quick.' },
  { rank: 1, prefix: 'o3', why: 'Reasoning-focused. Slower, and it works through harder problems step by step.' },
  { rank: 1, prefix: 'o4', why: 'Reasoning-focused. Slower, and it works through harder problems step by step.' },
  { rank: 2, prefix: 'gpt-4.1', why: 'A strong all-rounder, with room for long jobs.' },
  { rank: 3, prefix: 'gpt-4o', why: 'The everyday choice. Quick, and good at most work.' },
  { rank: 4, prefix: 'chatgpt', why: 'The model behind ChatGPT\'s default experience.' },
  { rank: 5, prefix: 'o1', why: 'An earlier reasoning model. Slower, for step-by-step problems.' },
  // The bare gpt-4 family (gpt-4, gpt-4-turbo, gpt-4-*-preview): older but real
  // chat models. AFTER gpt-4.1/gpt-4o so those match first.
  { rank: 6, prefix: 'gpt-4', why: 'An earlier generation, still capable for most everyday work.' },
  // codex's own small model. The runner here IS codex, so codex-mini-latest is a
  // model this runner can actually drive -- excluding it would drop the one model
  // named for the runner itself (#1026 iteration 1).
  { rank: 7, prefix: 'codex', why: 'A smaller, faster model tuned for code tasks.' },
];
// Non-chat variants that share a chat family's prefix but codex cannot drive as
// an agent. Substring match, lowercased. 'search' also drops the web-search
// preview models (gpt-4o-search-preview, gpt-4o-mini-search-preview) and the
// deep-research models (o3-deep-research etc.) on purpose -- they are
// specialised/constrained, not standard chat-completion models a runner drives.
// 'instruct' catches the legacy completions models (gpt-3.5-turbo-instruct),
// which are not chat either. This is the deliberate under-offer side (see the
// plan's weakest premise): missing one of these is invisible; offering a model
// that fails to start is the failure this card exists to prevent.
const OPENAI_NON_CHAT = ['audio', 'realtime', 'transcribe', 'tts', 'search', 'image', 'embedding', 'moderation', 'whisper', 'dall-e', 'instruct'];

/* #2140 (Josh, 0.6.35 feedback item 9): sort the OpenAI picker most-powerful-first.
   Josh's order runs by GPT VERSION descending (5.6 > 5.5 > 5.4 > ...), then by
   TIER within a version (Terra > Soul > Luna, Pro > plain > Mini > Nano).
   ⚠️ Mini > Nano, corrected in #2263 (openaiTierScore below): nano is OpenAI's
   SMALLEST tier, so most-powerful-first puts mini above it. This comment said
   "Nano > Mini" until #2284 -- the original #2140 order, which #2263 fixed in
   code but not here; a 0.6.36 re-request of the sort echoed this stale line.

   THE ACTUAL BUG (measured, not assumed): a newer tier the account returns, e.g.
   `gpt-5.6-terra`, ALREADY matched the fixed `gpt-5` prefix, so it was a
   recognised chat model at gpt-5's rank (0) -- NOT dropped, NOT marked, NOT last.
   The defect was ORDER: gpt-5.6-terra, gpt-5.5-pro, gpt-5.4-* all tied at rank 0
   and fell to the `id.localeCompare` tiebreak, so `gpt-5.4-*` could sort ABOVE
   `gpt-5.6-*` alphabetically. (Only a MAJOR bump like gpt-6 was truly 'unknown'
   and ranked last.) So this fix is an ORDER-ONLY override, applied in
   chatModelsFromList: a gpt id NEWER than the top fixed family gets a rank that
   sorts it above every fixed family, by version then tier. It does NOT change
   the model's CLASS -- a recognised gpt-5.<x> stays recognised (no marker), and
   an unrecognised higher major (gpt-7; gpt-6 is recognised since kosmos#8593) stays 'unknown' (keeps its
   "compatibility not verified" marker and can never be the pre-selected default),
   it just sorts first. Forward-compatible: a new major sorts above gpt-5.6 with no code
   change; gpt-5 and below fall through to their fixed ranks (no regression).

   ⚠️ ID-FORMAT ASSUMPTION, the one thing that could make this a no-op: the parse
   reads `gpt-<major>[.<minor>]`, OpenAI's shape (gpt-4o, gpt-4.1, gpt-5). The raw
   /v1/models ids for the 5.6/5.5/5.4 tiers are a live per-account fetch and are
   NOT in this repo, so this is built and tested against that shape; a non-gpt id
   would miss the parse and fall back to its class's rank (safe, not a wrong
   order) until the regex learns the shape. */
/* The version above which openaiHighTierRank orders ids by version and tier. It stays 5 after gpt-6 joined the fixed
   families (kosmos#8593): it is the sort threshold, not the newest family, and moving it to 6 would tie every gpt-5.x
   at the fixed rank 0 with gpt-6 and lose the 5.6 > 5.5 order. */
const OPENAI_TOP_KNOWN_VERSION = 5;
function openaiTierScore(low) {
  // Josh's within-version order, higher score = more capable = sorts earlier.
  if (low.includes('terra')) return 9;
  if (low.includes('soul')) return 8;
  if (low.includes('luna')) return 7;
  if (low.includes('pro')) return 6;
  // mini is more capable than nano: OpenAI's nano is the smallest tier and mini
  // sits above it (gpt-4.1 > gpt-4.1-mini > gpt-4.1-nano). #2263: these were
  // reversed, so the picker ranked nano above mini.
  if (low.includes('mini')) return 4;
  if (low.includes('nano')) return 3;
  return 5; // a plain version with no tier word sits between pro and mini
}
/* The rank for a gpt id NEWER than the top known family, or null if it is not
   such an id. Negative so it sorts ABOVE every fixed family (min fixed rank 0);
   higher version and higher tier => more negative => earlier. `major*1000 +
   minor*10` leaves room for a two-digit minor (gpt-5.10 > gpt-5.6) and the tier
   score. Pure. */
function openaiHighTierRank(low) {
  const m = low.match(/gpt-?(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  const major = parseInt(m[1], 10);
  const minor = m[2] ? parseInt(m[2], 10) : 0;
  // Only NEWER than the top fixed family (gpt-5): a higher major, or gpt-5.<minor>
  // for minor > 0. gpt-5 itself and everything below fall through unchanged.
  if (!(major > OPENAI_TOP_KNOWN_VERSION || (major === OPENAI_TOP_KNOWN_VERSION && minor > 0))) return null;
  return -((major * 1000 + minor * 10) + openaiTierScore(low));
}

/* #2140 (Astra): the /v1/models filter has THREE outcomes, not two, and the
   third is the point of this slice. An id is one of:
     - 'chat'    a recognised chat family -> offer it normally.
     - 'nonchat' a denylisted non-chat variant (audio/tts/embedding/realtime/
                 transcribe/search/image/moderation/whisper/dall-e/instruct): it
                 DEFINITELY cannot drive a chat agent, so it stays dropped (#1026).
     - 'unknown' neither -- a model we do not recognise yet (a future gpt-6/o5).
                 It MIGHT be a new chat family, so Astra's rule is mark, do not
                 erase: offer it ranked LAST with a "compatibility not verified"
                 note, never as the default. Folding unknown in with nonchat (the
                 old null) silently dropped a drivable future model.
   The denylist is checked FIRST so a non-chat variant inside a known family
   (gpt-4o-audio-*) classifies as nonchat, never unknown. Pure. */
function openaiModelClass(id) {
  const low = String(id).toLowerCase();
  if (OPENAI_NON_CHAT.some((bad) => low.includes(bad))) return { kind: 'nonchat' };
  /* kosmos#8593 review 1: a prefix ending in a digit does not take another digit after it, so 'gpt-6' is not gpt-60
     and 'o1' is not o10 (gpt-4o, gpt-4.1 and gpt-6-astra still match). */
  const fam = OPENAI_CHAT_FAMILIES.find((f) => low.startsWith(f.prefix) && !(/\d$/.test(f.prefix) && /\d/.test(low.charAt(f.prefix.length))));
  return fam ? { kind: 'chat', fam } : { kind: 'unknown' };
}

/* #2140 (Astra): an offered-but-unrecognised model. Ranked after every known
   family so it never sorts to the top or becomes the default; marked in the
   LABEL so the marker shows in the dropdown itself (the why-note only elaborates
   the SELECTED row); and given an honest why. No em dash (house style). */
const OPENAI_UNKNOWN_RANK = 999;
const OPENAI_UNVERIFIED_MARK = ' (compatibility not verified)';
const OPENAI_UNVERIFIED_WHY = 'We do not recognise this model, so we cannot confirm it works as a chat agent. It may not start. Pick it only if you know it is a chat model OpenAI can run.';

/** 'gpt-4o' -> 'GPT-4o'; 'o3'/'chatgpt-*' left as OpenAI writes them. Cosmetic. */
function prettyOpenaiLabel(id) {
  const s = String(id);
  return /^gpt/i.test(s) ? s.replace(/^gpt/i, 'GPT') : s;
}

/* #2191: the snapshot-base of an OpenAI id -- the id with a trailing ISO-date
   snapshot suffix (`-YYYY-MM-DD`) removed, and nothing else.

   ⚠️ ONLY the trailing ISO date is stripped, on purpose. `-mini` / `-nano` /
   `-preview` and `-latest` are NOT snapshots -- gpt-4o-mini is a DIFFERENT model
   from gpt-4o, and chatgpt-4o-latest is an alias, not a dated cut -- so they are
   part of the base and must never collapse together. And the date must be
   TRAILING: `gpt-4-1106-preview` carries its date mid-id, so it is left intact
   (a small, old residual, documented on #2191) rather than risk mangling it.
   The dominant modern bloat is the trailing-ISO form (gpt-4o-2024-08-06,
   o3-2025-04-16, gpt-4o-mini-2024-07-18, ...), which this collapses. */
function openaiSnapshotBase(id) {
  return String(id).replace(/-\d{4}-\d{2}-\d{2}$/, '');
}

/* Pure: the /v1/models `data` array -> the chat-model menu rows, most-capable
   first, ONE row per model (dated snapshots collapsed, #2191), exactly one
   marked default. No I/O, so a test drives it directly with a fixture list. The
   default is the most capable row that is not a -mini / -nano / -preview variant
   (else the first) -- chosen among what the account actually has, never invented. */
function chatModelsFromList(data) {
  const rows = (Array.isArray(data) ? data : [])
    .map((m) => (m && typeof m.id === 'string' ? m.id : null))
    .filter(Boolean)
    .map((id) => {
      const c = openaiModelClass(id);
      if (c.kind === 'nonchat') return null; // dropped (#1026), never offered
      /* #2140 item 9: a gpt id NEWER than the top fixed family (gpt-5) sorts to
         the TOP by version then tier. This is an ORDER override only -- it does
         NOT change the class: a recognised gpt-5.<x> (already chat via the gpt-5
         prefix) keeps its recognised status and family why; an unrecognised
         higher major (gpt-7; gpt-6 is recognised since kosmos#8593) stays 'unknown', keeping its unverified marker and
         never-default status, it just sorts first. */
      const hi = openaiHighTierRank(String(id).toLowerCase());
      if (c.kind === 'chat') return { id, rank: hi != null ? hi : c.fam.rank, why: c.fam.why, unverified: false };
      // unknown: still OFFERED and still marked unverified; ranked at top only if
      // it parses as a newer version, else last (the #2217 behaviour).
      return { id, rank: hi != null ? hi : OPENAI_UNKNOWN_RANK, why: OPENAI_UNVERIFIED_WHY, unverified: true };
    })
    .filter(Boolean);
  /* #2191: collapse dated snapshots to one representative per base, so the
     picker shows "gpt-4o", not gpt-4o plus every gpt-4o-YYYY-MM-DD OpenAI
     returns. Prefer the base ALIAS id when the account lists it (the alias
     always points at the current snapshot, which is what a non-technical user
     wants); otherwise the newest dated snapshot. The chosen `arg` is ALWAYS a
     real id the account returned -- an alias is used only when present, never
     synthesized, preserving the #1026 invariant that a runner launches with a
     real model id. */
  const byBase = new Map();
  for (const r of rows) {
    const base = openaiSnapshotBase(r.id);
    const prev = byBase.get(base);
    if (!prev) { byBase.set(base, r); continue; }
    const prevIsAlias = prev.id === base;
    const curIsAlias = r.id === base;
    // The exact alias beats any dated snapshot. Between two of the same kind
    // (two snapshots, or a duplicate alias), the greater id wins -- ISO dates
    // sort by recency, so that is the newest snapshot.
    if (curIsAlias && !prevIsAlias) { byBase.set(base, r); continue; }
    // Plain `>` (not localeCompare): the two ids share an identical base prefix
    // and differ only in a fixed-width trailing YYYY-MM-DD of ASCII digits, so
    // lexical order is chronological order, locale-independently -- the newest wins.
    if (curIsAlias === prevIsAlias && r.id > prev.id) byBase.set(base, r);
  }
  const collapsed = [...byBase.values()];
  collapsed.sort((a, b) => (a.rank - b.rank) || a.id.localeCompare(b.id));
  const out = collapsed.map((r) => ({
    key: r.id, provider: 'openai',
    label: prettyOpenaiLabel(r.id) + (r.unverified ? OPENAI_UNVERIFIED_MARK : ''),
    arg: r.id, why: r.why,
    ...(r.unverified ? { unverified: true } : {}),
  }));
  if (out.length) {
    const isLite = (id) => /-(mini|nano|preview)(-|$)/i.test(id);
    /* #2140: the default is chosen only among VERIFIED (recognised) rows -- an
       unverified model is offered but NEVER pre-selected (Astra). If the account
       lists ONLY unverified models, there is no default: the create/detail
       pickers each prepend their own "Let OpenAI choose" as the selected option,
       so a no-default menu is never a menu with nothing selected. */
    const verified = out.filter((m) => !m.unverified);
    const flagship = verified.find((m) => !isLite(m.arg)) || verified[0];
    if (flagship) flagship.default = true;
  }
  return out;
}

/* #2191: the FULL set of runnable chat-model ids the account returned, deduped
   and UN-collapsed. This is the validation allowlist for a chosen model, kept
   separate from chatModelsFromList's collapsed DISPLAY menu: a snapshot id the
   account genuinely has (e.g. a stored gpt-4o-2024-08-06) must still validate,
   even though the picker now shows only its collapsed representative. Mirrors
   the menu's offerable set (chat AND #2140 unknown ids), so it never admits a
   denylisted non-chat id but does validate an offered-unverified one. Pure. */
function chatRunnableIds(data) {
  const seen = new Set();
  for (const m of (Array.isArray(data) ? data : [])) {
    const id = m && typeof m.id === 'string' ? m.id : null;
    // #2140: offerable => runnable. Chat AND unknown ids validate (an unknown id
    // is offered, so a stored/chosen one must not be refused); only denylisted
    // non-chat ids stay out (they are never offered, so never chosen).
    if (id && openaiModelClass(id).kind !== 'nonchat') seen.add(id);
  }
  return [...seen];
}

/* #2191: the validation allowlist for a chosen model, derived from an
   accountModels() result. Returns the array of ids a choice may be checked
   against, or NULL when validation must NOT refuse -- i.e. the account could not
   be checked (not ok), so the choice fails OPEN (#1916, never block on a
   validator that could not answer). Prefers the full un-collapsed runnableKeys
   (so a real snapshot id validates even though the menu collapses it); falls
   back to the collapsed menu keys only if an older result shape omits
   runnableKeys. Shared by both the create and change-model routes so their
   validation cannot drift. Pure. */
function runnableAllowlist(got) {
  if (!got || !got.ok) return null;
  if (Array.isArray(got.runnableKeys)) return got.runnableKeys;
  if (Array.isArray(got.models)) return got.models.map((m) => m && m.key).filter(Boolean);
  return null;
}

/**
 * The chat models a specific OpenAI account can run, as picker rows -- sourced
 * from that account's own /v1/models (the call the key check already makes),
 * filtered to chat families, with a `why` line and a default. Same key-reading
 * and honest-answer discipline as checkLive(): absent / unreadable /
 * unrecognised / non-apikey each answer with a plain sentence, and a network
 * failure or a non-200 is reported as such -- never as an empty menu that would
 * read like "this account has no models".
 *
 * @returns {Promise<{ok: boolean, models: Array, because?: string}>}
 */
async function accountModels(dir) {
  const got = readAuthFile(dir);
  if (got.kind === 'absent') return { ok: false, models: [], because: 'nobody has signed in to this account yet' };
  if (got.kind === 'unreadable') return { ok: false, models: [], because: 'we could not read this account\'s settings' };
  const who = identityFromData(got.data);
  if (!who) return { ok: false, models: [], because: 'we could not find a usable sign-in in this account\'s settings' };
  if (who.authMode !== 'apikey') {
    // A ChatGPT-mode sign-in hands codex an id_token, not a bearer key usable
    // against /v1/models -- the same limit checkLive() states, said here too.
    return { ok: false, models: [], because: 'this sign-in cannot list models yet; it is not an API key' };
  }
  const key = got.data.OPENAI_API_KEY;
  if (typeof key !== 'string' || !key) return { ok: false, models: [], because: 'we could not read this account\'s key' };
  const r = await askModels(key);
  if (r.unreachable) return { ok: false, models: [], because: r.because };
  // #2140 error matrix (Astra's spec): a non-200 is NOT one undifferentiated
  // "no models" state. Map the status to an honest, distinct `because` so the
  // note the user sees names what actually happened -- a rejected key is not an
  // unreachable OpenAI, and a permission denial is not "no models".
  if (r.status === 401) {
    /* #2140 refinement: split the 401 the SAME way checkLive() (#1315) and
       addWithKeyLive() already do -- only OpenAI's own `invalid_api_key` code is
       a positive rejection of the key itself. Any other 401 (or a bodyless one)
       is a permissions/scope answer: a project key restricted from listing
       models 401s HERE while running inference fine, so telling that account to
       "reconnect" overstates a working key as broken. The scope case joins the
       403 shape -- the account WORKS, it just cannot enumerate models, so it
       uses OpenAI's default rather than being told the key is bad. */
    const code = r.body && r.body.error && typeof r.body.error.code === 'string' ? r.body.error.code : null;
    if (code === 'invalid_api_key') {
      return { ok: false, models: [], because: 'this account\'s API key was rejected by OpenAI (401)' };
    }
    return { ok: false, models: [], because: 'this account\'s key cannot list models, though the key itself works (401)' };
  }
  if (r.status === 403) {
    // Name the denied OPERATION, never "no models": /v1/models needs api.model.read
    // on the key AND the project role, and a read-only or wrong-project key 403s.
    return { ok: false, models: [], because: 'this account\'s key is not allowed to list models (403)' };
  }
  if (r.status === 429) {
    // OpenAI answers 429 for BOTH request-rate and spend/quota; the structured
    // error code separates them (insufficient_quota / billing vs rate_limit_*).
    const code = (r.body && r.body.error && (r.body.error.code || r.body.error.type)) || '';
    // NB: not "limit" -- `rate_limit_exceeded` contains it and is a rate case, not billing.
    if (/quota|billing|insufficient|spend/i.test(String(code))) {
      return { ok: false, models: [], because: 'this account has hit its OpenAI usage or billing limit (429)' };
    }
    // Ambiguous 429 (no/parseless body, so no code) falls to the RATE wording on
    // purpose: it is the softer, retryable read. Defaulting the unknown case to
    // billing would false-alarm a genuine rate-limit (the common 429) as a spend
    // problem; a billing 429 in practice carries `insufficient_quota`, so it takes
    // the arm above rather than this default.
    return { ok: false, models: [], because: 'OpenAI is rate-limiting this account right now (429)' };
  }
  if (typeof r.status === 'number' && r.status >= 500) {
    return { ok: false, models: [], because: 'OpenAI is having trouble right now (' + r.status + ')' };
  }
  if (r.status !== 200) {
    return { ok: false, models: [], because: 'OpenAI did not return this account\'s models (it answered ' + (r.status || 'nothing usable') + ')' };
  }
  const data = r.body && Array.isArray(r.body.data) ? r.body.data : [];
  const models = chatModelsFromList(data);
  if (!models.length) {
    // The key works and OpenAI answered, but none of what it can reach is a
    // chat model we recognise -- a real, distinct answer, not a failure.
    return { ok: false, models: [], because: 'this account has no chat models we recognise yet' };
  }
  /* #2191: `models` is the COLLAPSED display menu (one row per model, dated
     snapshots folded away). `runnableKeys` is the FULL un-collapsed set of chat
     ids the account returned. They differ on purpose: the picker should be
     short, but a chosen model must be validated against everything the account
     can actually run -- a stored/submitted snapshot id like gpt-4o-2024-08-06 is
     still runnable even though the menu now shows only "gpt-4o". The change-model
     and create routes validate against runnableKeys so curation narrows the
     DISPLAY, not the runnable set. */
  return { ok: true, models, runnableKeys: chatRunnableIds(data) };
}

/** Every OpenAI account, live-checked. One bad row's own failure cannot sink
    the others -- caught individually, falling back to UNKNOWN, never a
    false NONE. Mirrors accounts.listLive()'s exact contract. */
async function listLiveNow() {
  const rows = list();
  return Promise.all(rows.map(async (row) => {
    try {
      // Through module.exports, not the bare local name: this is what lets
      // a test monkey-patch checkLive() to exercise listLive()'s OWN catch
      // below specifically, rather than checkLive()'s internal one (which
      // never rejects by contract) -- the same self-reference #881's
      // accounts.js/subscription.js pair relies on, applied within one file
      // since this module has no separate consumer to require it through.
      // #1921: the render sweep reads the NON-BLOCKING cached liveness (grey on a cold miss);
      // codexauthprobe warms the cache off the request path. An HTTP render never awaits a handshake.
      return { ...row, connection: await module.exports.checkLive(row.dir, { cached: true }) };
    } catch {
      return {
        ...row,
        connection: {
          state: subscription.STATE.UNKNOWN, plan: null, checkedLive: true,
          because: 'we could not check this account just now',
        },
      };
    }
  }));
}

/* #1618: concurrent callers share ONE sweep, matching accounts.js. Not a cache:
   the slot holds the promise only while it is unsettled, so no answer outlives
   the moment it was true, and a failed sweep is cleared like a successful one.
   The route asks both engines together, so collapsing each is what makes two
   concurrent requests cost one sweep rather than two. */
const listLive = inflight.collapse(listLiveNow);

/* kosmos#8478 round 1: as accounts.js. A removed or disconnected Codex home frees its name for the next sign-in
   (nextWorkDir), so the Windows records that name it forget it (create.afterAccountGone). Lazy: create requires this. */
function forgetAccountFreeing(dir, usedBy) { const out = forgetAccount(dir, usedBy); try { require('./create').afterAccountGone(dir, out); } catch { /* the account is gone either way */ } return out; }
function removeAccountFreeing(dir, usedBy) { const out = removeAccount(dir, usedBy); try { require('./create').afterAccountGone(dir, out); } catch { /* the account is gone either way */ } return out; }

module.exports = {
  readApiKey,
  list, identityOf, identityFromData, addWithKey, addWithKeyLive, finishChatgptLogin, startChatgptLogin, chatgptLoginStatus, cancelChatgptLogin, nextWorkDir, defaultDir, forgetAccount: forgetAccountFreeing, removeAccount: removeAccountFreeing, FORGOTTEN_PREFIX, PROVIDER, PROVIDER_NAME, /* lazy, so it cannot re-freeze what homeDir() unfroze */
  get HOME_FOR_TEST() { return homeDir(); },
  checkLive, listLive, setFetcher, setChatgptTimers, MISSING_RUNNER_SENTENCE,
  chatgptSubscriptionWindow, decodeIdTokenPayload,   // #2790 Phase 2: pure offline sub-window read, exported for unit tests
  parseChatgptLoginOutput,   // pure codex-login output parser, exported for unit tests (browser/device URL + device code)
  chatgptLoginMode, chatgptLoginInstructions, chatgptLoginTimeoutMs,   // #3436: win32 runs device code (with a longer wait); the unparsed-code fallback text
  chatgptDeviceLinkToOpen, setChatgptBrowserOpener,   // 0.6.96: win32 opens the device page itself; the link guard and the test seam
  accountModels, chatModelsFromList, openaiSnapshotBase, chatRunnableIds, runnableAllowlist, openaiModelClass,
  readName, writeName,   // #2095: the human-chosen display name (sidecar file)
  promoteReauth,   // kosmos#11500: its exclusive arm is tested directly
  authFile,   // #5948: the credential file, so signedoutaccounts can be pinned to it
};
