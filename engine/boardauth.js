'use strict';

/**
 * Board authentication for the loopback bind (kosmos#1946).
 *
 * The board binds 127.0.0.1, which is machine-local, NOT account-local: every
 * macOS user on the machine shares that interface. The write surface behind it
 * (`POST /api/agents` installs a launchd job running Claude with
 * `--dangerously-skip-permissions`; `POST /api/project/:id/thread/:agent` types
 * into a live agent) is gated only by `isLoopbackPeer` in server.js, which reads
 * the socket peer address and cannot tell WHICH macOS user owns the connecting
 * process. So a second account on the same Mac connects from 127.0.0.1, passes
 * that gate with no credential, and gets code execution as the first user. The
 * product has already observed the read half: #910 documents account B's board
 * loading account A's real agents over the shared loopback.
 *
 * 🔑 THE BOUNDARY MACOS ACTUALLY ENFORCES PER ACCOUNT IS THE FILESYSTEM, NOT
 * LOOPBACK. So the board generates a random token at boot, writes it mode-600 in
 * a mode-700 dir, and requires it on every request. On POSIX another account
 * reaches the port but cannot read the owner-only token file. A per-account PORT
 * (#910) is not a boundary: the port is a deterministic function of uid, uid is
 * world-readable via `dscl`, and the window is scannable. #910 stopped
 * ACCIDENTAL bleed and was never a control against a deliberate one.
 *
 * 🛑 THIS FILESYSTEM BOUNDARY IS POSIX-ONLY (#2040). On Windows the mode-600 /
 * mode-700 calls are silent no-ops (NTFS ignores POSIX modes; Node's `chmodSync`
 * only toggles the read-only bit), so the token inherits its parent ACL and
 * another local account CAN read it. Windows needs an NTFS ACL restriction that
 * is not yet in place. `ownerOnlyModeIsEnforced()` is the honest per-platform
 * answer; do not reason about this boundary without it.
 *
 * 🔑 OFF OF WINDOWS, ENFORCED ONLY WHEN THE BOARD IS NOT FULLY SANDBOXED (on Windows always, unless the test
 * runners' sentence is set: relay#928, tokenEnforced() below). `engine/sandbox.js`'s
 * boot audit means a running board is EITHER fully-live (prod) OR fully-sandboxed
 * (a test / browser-check fixture), never partial. A fully-sandboxed board holds
 * no real user data and no attacker cares about it, so leaving it unauthenticated
 * is safe -- and it means the test + browser-check suite needs no token (on Windows, the runners set
 * the sentence). This is NOT a naive fail-open: the disable is gated on the board
 * having ALL of its real data / launch / workers / projects redirected and tmux
 * stubbed, which the real installer provably never does. The guard is decided at
 * the victim board's OWN boot, from the victim's OWN (non-sandboxed) env, so an
 * attacker cannot set the sandbox env on a board that is already protecting real
 * data.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const sandbox = require('./sandbox');
const store = require('./store');

const TOKEN_FILE = 'board.token';
// #2030: the marker whose ABSENCE tells install/setup.sh to open the browser once
// on an enforcing update (the #2023 board-auth repair). Written on a successful
// `?boot=` REDEMPTION (see seedReauthMarker / bootstrap), never at dispatch.
const REAUTH_SEEDED_FILE = '.reauth-seeded';
const COOKIE_NAME = 'kosmos_board';
const HEADER_NAME = 'x-kosmos-board-token';
/* relay#928: the Windows test runners' way to run sandboxed boards without the token (tokenEnforced). */
const TEST_TOKEN_OFF = 'AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS';

/**
 * A board is fully sandboxed exactly when `sandbox.audit` finds nothing live --
 * all four data dirs redirected AND tmux inert (the audit pushes a synthetic
 * `tmux` entry into `live` when TMUX_BIN is unset, so `live.length === 0` already
 * folds the tmux check in). A prod board sets none of these, so `live` carries
 * every surface and this is false. A half-sandbox override (HALF_SANDBOX_OK) that
 * leaves a surface live is NOT fully sandboxed, so it stays enforced -- the safe
 * direction.
 *
 * ⚠️ INHERITED LIMIT, STATED SO IT IS NOT SILENT: `sandbox.audit` keys on each var
 * being SET, not on it pointing at a genuine stub (tmuxInert is `Boolean(TMUX_BIN)`,
 * not a check that the binary is inert). This predicate began life only as a
 * refuse-to-boot check (#634); the token guard now also reads it as a security
 * boundary, so the "set, therefore safe" assumption is worth naming. The residual
 * is an operator who points ALL FOUR data/launch/workers/projects dirs AND
 * TMUX_BIN at REAL paths: that board runs fully live with the token OFF. It is not
 * attacker-reachable -- it needs the victim's own boot env, the real installer and
 * launcher set NONE of these, and it is the operator disarming their own board --
 * so it is inherited deliberately rather than re-validated here. The partial-
 * sandbox boot refusal is what leaves "all four set + tmux inert" as the only
 * non-enforcing shape a booting board can take.
 */
function fullySandboxed(env) {
  return sandbox.audit(env || {}).live.length === 0;
}

/** Whether this is a real board (not a fully-sandboxed fixture). The token check itself is tokenEnforced() below,
 * which on Windows also checks a fixture's token (relay#928). */
function enforced(env) {
  return !fullySandboxed(env);
}

/** relay#928: whether this board checks the token. On Windows always, whatever the sandbox variables say; a Windows
 * throwaway reads its own board.token from its data folder. Elsewhere it is `enforced(env)`. `enforced` itself is
 * unchanged: it still means "a real board", which server.js uses for the start-up steps that belong to a real board only. */
function tokenEnforced(env, platform) {
  if (platform !== 'win32') return enforced(env);
  /* The one way off on Windows is a sentence in the environment, like HALF_SANDBOX_OK: the Windows test runners set it
     (tools/windows-tests.js, tools/windows-rest.js, the Windows workflows, tools/run-tests.sh) and nothing a person sets up
     by hand does. It counts only on a fully sandboxed board, so a real board never reads it. */
  return !(fullySandboxed(env) && (env || {})[TEST_TOKEN_OFF] === '1');
}

/**
 * The token path. ONE source of truth: `store.ROOT` (the per-account data dir,
 * `~/Library/Application Support/Kosmos` in prod, an
 * `AGENT_WORKFORCE_DATA` sandbox otherwise). The CLI and native app read the same
 * path via the same `store.ROOT`, so there is no second copy of the formula.
 */
function tokenPath() {
  return path.join(store.ROOT, TOKEN_FILE);
}

/**
 * #2030: the reauth-seeded marker path, same `store.ROOT` source of truth as
 * tokenPath() (and the same path install/setup.sh reads to decide whether to open).
 */
function reauthMarkerPath() {
  return path.join(store.ROOT, REAUTH_SEEDED_FILE);
}

/**
 * #2030: ensure the reauth-seeded marker exists, called on a successful `?boot=`
 * nonce REDEMPTION rather than by setup.sh at dispatch. Dispatch is not redemption:
 * setup.sh cannot see whether the browser actually navigated and took the cookie,
 * so seeding there marked machines done whose board still 403s. Writing it only when
 * a nonce is truly redeemed makes the #2023 repair self-healing -- a machine whose
 * browser never navigated stays unseeded and retries the auto-open on the next
 * update until it works, while a machine that DID redeem is seeded exactly once (by
 * the redeemer) and never re-opens.
 *
 * Idempotent, BEST-EFFORT and NON-GATING: by the time this runs the browser has
 * already been handed its cookie, so a failed marker write must never fail
 * the redemption -- its only cost is one more harmless tab on a later update.
 * Returns true if the marker exists after the call, false if the write failed.
 */
function seedReauthMarker() {
  try {
    // store.ROOT exists on any enforcing board (it holds board.token), so the
    // mkdir is a no-op in prod; it is here only so the marker still lands if the
    // dir is somehow absent, rather than silently failing the one write that
    // decides whether a later update re-opens.
    fs.mkdirSync(store.ROOT, { recursive: true });
    fs.writeFileSync(reauthMarkerPath(), '');
    return true;
  } catch {
    return false;
  }
}

/** A fresh 256-bit token as hex. */
function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/* #2509: the board.token path on the LEGACY store leaf (AgentWorkforce), or null
   when there is no distinct legacy leaf. #2439 renamed the store leaf
   AgentWorkforce -> Kosmos and `fs.rename`d the whole dir, so a `kosmos` CLI whose
   bundle PRE-dates #2439 resolves the OLD leaf and reads board.token from a path
   the migration emptied -- it then presents no token and #1976's enforcing report
   route refuses it (self-report + liveness froze fleet-wide, kosmos#2509). Resolving
   the token across BOTH leaves lets a caller on either version find the same token.
   Computed the same way `store.root()` does (AGENT_WORKFORCE_HOME || homedir), but
   with the LEGACY leaf. */
function legacyTokenPath() {
  try {
    const home = process.env.AGENT_WORKFORCE_HOME || os.homedir();
    const legacyRoot = store.resolveDataRoot(process.platform, home, process.env, store.LEGACY_APP);   // #5418: never a real token under a test
    if (!legacyRoot || legacyRoot === store.ROOT) return null;   // no distinct legacy leaf
    return path.join(legacyRoot, TOKEN_FILE);
  } catch {
    return null;
  }
}

/* #2509/#2511: the legacy-leaf WRITE mirror (mirrorTokenToLegacy) was REMOVED here.
   It was a temporary compat shim that wrote the live board token back into the
   pre-#2439 leaf so an old CLI bundle reading that leaf still authenticated. #2511
   part 1 (the durable fix) shipped: installed bundles resolve the post-#2439 store
   natively, and the fleet is confirmed all post-#2439 (both online macs; a dormant
   box returning with a stale bundle re-updates on reconnect), so the shim is no
   longer needed. The READ-side fallback in readToken() below STAYS, so a token that
   only exists on the legacy leaf is still found and backfilled to the primary; only
   the WRITE-back is gone (it never resurrected a clean install; now it never writes
   a live credential into the deprecated leaf at all).
   #2511 residual: on a box that already ran the old mirror, a board.token may sit on the
   legacy leaf holding a still-valid token. It is deliberately left in place (the READ
   fallback below still needs it so a pre-#2439 bundle reading that leaf directly does not
   403), but the mirror's permission self-heal (chmod 0o700/0o600, #1968) is gone with it, so
   nothing re-tightens that file's mode if it ever loosens. Not re-tightened on purpose: doing
   so would put legacy-leaf writes back, which is exactly what this change removes. The file is
   read-only from here; the risk is bounded to an external mode-loosening event on a deprecated
   path, and is documented in the plan rather than maintained. */

/* #5434 slice 14: a token with a NUL byte in it is not a token. A crash after an unflushed write can leave
   board.token at full length but zero-filled (#5431), and `.trim()` keeps NULs, so that file read as a token, and
   the empty-file heal never fired because the file was not empty. Read as absent instead, so the heal replaces it.
   Applied on every path that reads the token (readToken, readTokenFrom, enforcedTokenPath), and matches() refuses
   a NUL-filled or empty expected token. */
const usableToken = (t) => (t && !t.includes('\0') ? t : '');

/** #3838: the path of the file readToken() actually reads the token from: the
 * primary leaf, or the legacy leaf when only it holds one (the backfill to the
 * primary is best-effort and can fail silently). Handed to the tunnel, so it
 * presents the token this board ENFORCES rather than a missing file. Falls back
 * to tokenPath() when neither holds one (a board that does not enforce). */
function enforcedTokenPath() {
  // #5434 slice 14: the same test readToken applies (usableToken), so this names the file readToken really reads.
  const nonEmpty = (p) => { try { return !!usableToken(fs.readFileSync(p, 'utf8').trim()); } catch { return false; } };
  const primary = tokenPath();
  if (nonEmpty(primary)) return primary;
  const lp = legacyTokenPath();
  if (lp && nonEmpty(lp)) return lp;
  return primary;
}

/* #5434 slice 14: write a token temp and flush it before anything publishes it (link or rename). */
function writeTokenTemp(tmp, data) {
  const { flushOrThrow } = require('./securewrite');
  const fd = fs.openSync(tmp, 'w', 0o600);
  let pending = null;
  try { fs.writeFileSync(fd, data); flushOrThrow(fd); } catch (e) { pending = e; throw e; }
  finally { try { fs.closeSync(fd); } catch (e) { if (!pending) throw e; } }
}

/** Read the token file, or null if it is absent, empty or NUL-filled. */
function readToken() {
  try {
    const t = usableToken(fs.readFileSync(tokenPath(), 'utf8').trim());
    if (t) return t;
  } catch {
    /* fall through to the legacy leaf */
  }
  // #2509: a board/CLI resolving the legacy leaf may hold the token there (the
  // migration window, or a pre-#2439 bundle). Read it rather than 403 a caller
  // whose only copy is on the old leaf.
  const lp = legacyTokenPath();
  if (lp) {
    try {
      const t = usableToken(fs.readFileSync(lp, 'utf8').trim());
      if (t) return t;
    } catch {
      /* no legacy copy either */
    }
  }
  return null;
}

/**
 * #3055: read the `board.token` at an EXPLICIT store root (a specific world's data
 * dir), or null if it is absent/empty/unreadable. `tokenPath()`/`readToken()`
 * answer for the ACTIVE world's `store.ROOT` only; the multi-world board-token gate
 * (server.boardTokenOk) needs to read any world's token by its own root, which it
 * gets from `worlds.worldStoreRoot`.
 *
 * NO legacy-leaf fallback (unlike readToken): that shim exists for the active
 * `store.ROOT` during the #2439 migration window, and a caller enumerating world
 * roots already lists every root that exists -- there is no second copy to chase.
 */
function readTokenFrom(root) {
  if (typeof root !== 'string' || !root) return null;
  try {
    const t = usableToken(fs.readFileSync(path.join(root, TOKEN_FILE), 'utf8').trim());
    return t || null;
  } catch {
    return null;
  }
}

/**
 * Whether an owner-only file mode (a 0o600 file inside a 0o700 dir) is actually
 * ENFORCED by the OS as an access boundary against another local account.
 *
 * TRUE on POSIX (macOS, Linux): `chmod` sets real permission bits, so a 0o600
 * token in a 0o700 dir is unreadable by any other uid. This is the boundary the
 * whole token scheme leans on (see the file docblock).
 *
 * 🛑 FALSE on Windows (#2040): NTFS ignores POSIX modes. Node's `fs.chmodSync`
 * on win32 can only toggle the read-only attribute -- it cannot express "owner
 * only" -- so `chmodSync(path, 0o600)` returns success while changing NO ACL,
 * and the token inherits its parent's ACL (measured on Windows 11: SYSTEM,
 * Administrators and the user each Full Control, fully inherited). So the
 * FILE-MODE boundary this function reports does not exist on win32.
 *
 * ⚖️ DECISION (#2040, ratified 2026-09-06): the token is NOT thereby exposed to
 * other local users, and an explicit owner-only ACL was considered and DECLINED.
 * The token lives under `%APPDATA%\Kosmos` (`store.dataRootFor('win32', ...)`,
 * pinned by `engine/store.dataroot-570.test.js`), a per-user PROFILE root whose
 * inherited ACL is exactly SYSTEM + Administrators + the owning user, with NO
 * `Users`/`Everyone` entry -- so another NON-admin local account already cannot read
 * it. That location IS the Windows analog of the macOS 0600 boundary (POSIX needs
 * the mode only because `$HOME` is group-traversable; win32 `%APPDATA%` is not). An
 * Administrator can still read it, but a Windows admin bypasses ANY file DACL
 * (take-ownership / SeBackupPrivilege), so an owner-only ACL removing Administrators
 * would be cosmetic against the one threat that matters, and removing SYSTEM would
 * risk the service -- it buys no real boundary the profile location does not already
 * give.
 * ⚠️ This holds only WHILE the data root stays profile-private: a move to a shared
 * root (e.g. `C:\ProgramData`, whose default ACL grants `Users` read) would expose
 * the token and make an explicit ACL necessary. `engine/store.dataroot-570.test.js`
 * pins that precondition, so such a move trips a test rather than silently exposing.
 *
 * Pure and platform-injected so both branches are testable without a Windows
 * host; defaults to the real platform.
 */
function ownerOnlyModeIsEnforced(platform = process.platform) {
  return platform !== 'win32';
}

/**
 * Return the board token, generating and persisting one if absent. The file is
 * written mode 0o600 inside a dir forced to 0o700. On POSIX
 * (`ownerOnlyModeIsEnforced()` true) that owner-only mode is a real boundary
 * against another local account -- necessary because on macOS `$HOME` is
 * group-traversable (every local account shares primary gid `staff`), so
 * nothing weaker suffices. 🛑 On Windows the FILE MODE is a silent no-op, so that
 * mode-based boundary does NOT hold (#2040; see `ownerOnlyModeIsEnforced`) -- but
 * the token is still not exposed to other non-admin local accounts, because it
 * lives under the profile-private `%APPDATA%` data root whose inherited ACL
 * excludes them (the #2040 decision: the boundary is provided by LOCATION, not by
 * the mode, and an explicit ACL was declined -- see `ownerOnlyModeIsEnforced`).
 * Idempotent: a second call returns the same token.
 *
 * 🔑 RACE-SAFE ON THE NORMAL PATH: it returns the token actually ON DISK, not
 * merely the one this call generated. Two boards on the same account (a same-port
 * pair is settled by the bind, but a DIFFERENT-port pair -- `PORT=x kosmos start`
 * twice -- both reach provisioning) could each generate a different token on a
 * fresh first boot; whichever writes last would otherwise leave the other serving
 * a token that no longer matches the file every client reads, and that board would
 * 403 everyone. The claim is made with `link()`, atomic and EEXIST if the target
 * exists: the winner returns its own token, and every loser ADOPTS the token
 * already on disk, so the returned value equals the file. Content is written to a
 * temp FIRST (full, mode 0o600), so a reader never sees a half-written token --
 * `link` publishes an already-complete file atomically.
 *
 * ⚠️ ONE PATH IS BEST-EFFORT, NOT RACE-SAFE: a target that EXISTS but is empty,
 * whitespace or NUL-filled (external truncation, or a crash before a pre-#5434
 * write reached disk, #5431).
 * `link` cannot adopt an unreadable token, so we replace it with `rename` and then
 * re-read to return whatever is on disk. Under TRUE concurrency (two boards
 * recovering the SAME corrupt file at once) a later rename can still land after our
 * re-read, so the two may briefly disagree until one restarts. It needs a corrupt
 * file (our own writes are flushed before they publish, #5434) AND a
 * concurrent different-port boot, and self-heals on the next single boot -- so it
 * is accepted as a bounded recovery rather than guarded with a lock.
 */
function ensureToken() {
  // #2511: the legacy-leaf WRITE-mirror call was removed here (see the removed
  // mirrorTokenToLegacy note above). ensureTokenPrimary() is now the whole story;
  // the legacy leaf is only READ from (readToken's fallback + the backfill in
  // ensureTokenPrimary), never written back to.
  return ensureTokenPrimary();
}

function ensureTokenPrimary() {
  const existing = readToken();
  if (existing) {
    /* #2509: `existing` may have come from the LEGACY-leaf fallback in readToken()
       when the current leaf has no token yet. Backfill the authoritative current
       leaf so the token does not live ONLY on the deprecated leaf -- otherwise it
       would vanish when that leaf is removed (the durable follow-up). Idempotent:
       skipped when the current leaf already holds this exact token. */
    let primaryHasIt = false;
    try { primaryHasIt = fs.readFileSync(tokenPath(), 'utf8').trim() === existing; } catch { primaryHasIt = false; }
    if (!primaryHasIt) {
      try {
        fs.mkdirSync(store.ROOT, { recursive: true, mode: 0o700 });
        const tmp = path.join(store.ROOT, `.${TOKEN_FILE}.${process.pid}.primary.tmp`);
        try {
          writeTokenTemp(tmp, existing);   // #5434 slice 14: flushed before it is published
          try { fs.chmodSync(tmp, 0o600); } catch { /* the open's mode already applied on most platforms */ }
          fs.renameSync(tmp, tokenPath());   // publish the backfill; it tracks the adopted token, so clobber is correct
          require('./securewrite').syncDir(store.ROOT);
        } finally {
          try { fs.unlinkSync(tmp); } catch { /* our temp; harmless if already renamed into place */ }
        }
      } catch { /* best-effort: reads still fall back to the legacy leaf if this fails */ }
    }
    // Self-heal: re-tighten the mode in case a prior process (or a restore, or a
    // umask slip) left the token file or its dir looser than owner-only. The
    // token is only a boundary while it stays unreadable by another account --
    // and only on POSIX: on Windows this chmod is a no-op (#2040), so the
    // re-tighten restores nothing there.
    try { fs.chmodSync(store.ROOT, 0o700); } catch { /* best-effort */ }
    try { fs.chmodSync(tokenPath(), 0o600); } catch { /* best-effort */ }
    return existing;
  }
  const dir = store.ROOT;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // mkdir honours the mode only on creation; force it in case the dir pre-existed
  // with a looser mode.
  try { fs.chmodSync(dir, 0o700); } catch { /* best-effort: on POSIX the file mode is the real guard (#2040: no-op on Windows) */ }
  const token = generateToken();
  // Write the full content to a temp path, chmod it 0o600 BEFORE it is published,
  // then claim the final name with link() -- atomic, and EEXIST if a racer got
  // there first, in which case we adopt whatever they wrote.
  const tmp = path.join(dir, `.${TOKEN_FILE}.${process.pid}.tmp`);
  try {
    writeTokenTemp(tmp, token);   // #5434 slice 14: flushed before link() publishes it
    try { fs.chmodSync(tmp, 0o600); } catch { /* the open's mode already applied on most platforms */ }
    fs.linkSync(tmp, tokenPath());   // atomic exclusive claim
    require('./securewrite').syncDir(dir);
    return token;                     // we won the race
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      const winner = readToken();     // a racer published first; adopt its token
      if (winner) return winner;
      // The target EXISTS but readToken() found it empty/whitespace/NUL-filled (external
      // truncation) -- link() would EEXIST here forever and the board would 403
      // every request with no self-recovery short of a human deleting the file.
      // Replace the useless file (rename clobbers) and RE-READ, so we return the
      // value that is actually on disk -- ours, or a concurrent recoverer's that
      // landed first -- rather than blindly the token we generated. Best-effort
      // under true concurrency (see the docblock); it heals the deadlock.
      fs.renameSync(tmp, tokenPath());
      require('./securewrite').syncDir(dir);
      return readToken() || token;
    }
    throw err;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* our temp; harmless if already gone (renamed into place) */ }
  }
}

/** #6358: a Set-Cookie that ends the board cookie now: for a browser still carrying the cookie it was given before
 * sessions, which held a token (the caller decides when; see server.js). */
function clearedCookieHeader() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
}

/** The board cookie's value out of a Cookie header, or null. Since #6358 that value is a session id (see
 * sessionToken), never a token. */
function cookieToken(req) {
  const raw = req && req.headers && req.headers.cookie;
  if (!raw) return null;
  for (const part of String(raw).split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === COOKIE_NAME) {
      const v = part.slice(eq + 1).trim();
      return v || null;
    }
  }
  return null;
}

/** What a request presents, cookie value first, then header, then `?token=` query. Since #6358 a cookie value
 * is a session id, not a token, so read this only as "was something presented"; the gate is tokenOk. */
function presentedToken(req, routingBase) {
  const c = cookieToken(req);
  if (c) return c;
  const h = req && req.headers && req.headers[HEADER_NAME];
  if (h) return String(h);
  const q = queryToken(req, routingBase);
  return q || null;
}

/** Just the `?token=` query value (or null). Separated so the dispatch can tell
 * a query-bootstrap request from a cookie/header one and set the cookie. */
function queryToken(req, routingBase) {
  try {
    return new URL(req.url, routingBase).searchParams.get('token') || null;
  } catch {
    return null;
  }
}

/**
 * Constant-time token comparison. Guards length first, because `timingSafeEqual`
 * throws on unequal-length buffers -- and a mismatched length is a mismatch, so
 * return false rather than leak the difference through an exception.
 */
function matches(presented, expected) {
  if (typeof presented !== 'string' || typeof expected !== 'string') return false;
  if (!usableToken(expected)) return false;   // #5434 slice 14: never accept against a NUL-filled expected token
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** `Set-Cookie` value for a browser session (#6358: `value` is a mintSession id, never the board token).
 * HttpOnly so page JS cannot read it; SameSite=Strict so another site cannot cause it to be sent (defence in
 * depth alongside crossSiteWrite); Path=/ so every route carries it. Not Secure: the board is plain http on
 * loopback. It carries a session rather than the token, so the cookie itself stops working at the next restart or
 * the cap. While it is live it has the page's whole authority (which includes starting agents that run as this
 * account and can read the token file), so it is not worth less than the token while it lives. Max-Age is
 * what the session has left (the whole cap for a new one), so a cookie never outlives the session it names. */
function cookieHeader(value, maxAgeMs = SESSION_MAX_MS) {
  return `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`;
}

/** The request path with one query param removed, other params kept. Used to
 * strip the bootstrap secret (`token` or `boot`) out of the URL after setting the
 * cookie, so it does not linger in history or a Referer. */
function pathWithoutParam(req, routingBase, param) {
  try {
    const u = new URL(req.url, routingBase);
    u.searchParams.delete(param);
    const q = u.searchParams.toString();
    // The address it answers is always a path on this board: exactly one leading slash, whatever the pathname
    // normalises to (several slashes or a backslash at its start, or none at all for an absolute URL of another scheme),
    // so a browser reads it as a path, never as a host. Node's request parser refuses most such requests first; this
    // does not rely on that.
    const pathname = '/' + u.pathname.replace(/^[\/\\]+/, '');
    return pathname + (q ? `?${q}` : '');
  } catch {
    return '/';
  }
}

/** Back-compat name for the `?token=` bootstrap strip. */
function pathWithoutToken(req, routingBase) { return pathWithoutParam(req, routingBase, 'token'); }

// --- Single-use browser-open nonces (#1979) ----------------------------------
// The `?token=` bootstrap works, but it puts the DURABLE board token on the
// browser-open argv: `kosmos open` runs `open "$URL/?token=<durable>"` and the
// install open-once plist runs `/bin/sh -c 'open "$0"...' "$URL/?token=<durable>"`,
// and macOS `ps -ww -o args` shows that argv to every account on the box. The
// token is the SAME durable secret as the mode-600 file, so the exposure is
// forever.
//
// The closure: the caller (which already holds the board token, presented OFF
// argv via `kosmos_curl`'s `-H @file`) mints a single-use, short-TTL NONCE and
// hands the BROWSER the nonce. The browser redeems it for the same httpOnly
// cookie on its first nav. A nonce is useless once redeemed (single-use) and
// after its TTL, so where it appears on argv the exposure is bounded to a few
// minutes and one use, not forever.
//
// 🛑 RESIDUAL, STATED HONESTLY (not "no cross-account risk"): the nonce STILL
// rides the `open`/`sh`/browser argv -- you cannot hand a browser a URL without
// putting a redeemable value on argv -- so the exact #1946 hostile-second-account
// (`ps -ww -o args` in a tight loop) can, WITHIN the TTL, `curl .../?boot=<nonce>`
// and redeem it before the victim's browser does. Since #6358 the 302 sets a
// session (mintSession), not the durable token, so the cookie a race-winner gets
// stops working at the next board restart, though while it is live it has the page's
// whole authority (see cookieHeader). What #1979 changes is the SIZE of that exposure,
// not its existence: instead of reading the durable token off argv at leisure,
// forever, an attacker must now WIN a bounded (~2 min), single-use race -- the
// window is ~2 min not forever, one use not unlimited, and, BECAUSE it is
// single-use, a lost race is DETECTABLE to the victim (their dashboard 403s /
// re-prompts instead of silently sharing a live secret). The TTL below is the knob that trades that window against redeem
// reliability (it must outlast `kosmos open`'s immediate redeem and setup.sh's
// RunAtLoad open). Fully removing the argv value would need a different handoff
// than `open <url>` and is out of scope here.
//
// In-memory and process-local: the board process both mints (via POST
// /api/board-nonce) and redeems (in `bootstrap`), so a Map in this module is the
// whole store -- modeled on engine/githubdevice.js's in-memory expiring state.
// The nonce is its OWN random value; it never encodes or carries the durable
// token. The clock is a seam (`_setNonceClock`) because the repo's suite advances
// time and a wall-clock TTL that cannot be driven is exactly what killed a prior
// TTL cache (#1618).
const NONCE_TTL_MS = 120000; // 2 min: covers `kosmos open`'s immediate redeem and the install open-once delay, and no more.
const _nonces = new Map(); // nonce -> expiresAt (epoch ms)
let _nonceNow = () => Date.now();
function _setNonceClock(fn) { _nonceNow = typeof fn === 'function' ? fn : (() => Date.now()); }
function _sweepNonces(now) { for (const [n, exp] of _nonces) { if (exp <= now) _nonces.delete(n); } }

/** Mint a single-use nonce, valid for NONCE_TTL_MS. Sweeps expired entries so a
 *  board that mints many opens does not grow the map without bound. */
function mintNonce() {
  const now = _nonceNow();
  _sweepNonces(now);
  const nonce = crypto.randomBytes(32).toString('hex');
  _nonces.set(nonce, now + NONCE_TTL_MS);
  return nonce;
}

/** Redeem a nonce. Returns true only for a known, unexpired nonce, and BURNS it
 *  either way (single-use: a second redeem, or a redeem after expiry, is false),
 *  so a nonce that leaked onto argv cannot be replayed. */
function redeemNonce(nonce) {
  if (typeof nonce !== 'string' || !nonce) return false;
  const exp = _nonces.get(nonce);
  if (exp === undefined) return false;
  _nonces.delete(nonce);              // single-use: gone whether valid or stale
  return exp > _nonceNow();
}

// --- Download keys (kosmos#8790) ---------------------------------------------
// A browser that sends no Sec-Fetch-Site (Safari before 16.4) gets no board token from a Kosmos+ computer's connector on
// a navigation, so a download, a folder zip or the diagnostics download is refused there. The page then asks for a key
// with its own marked fetch (which does carry the token), and opens the download with `?bdl=<key>`. A key opens ONE
// response: the exact path and query it was minted for (minus `bdl`), on a GET, once, within DL_KEY_TTL_MS. It is no
// session and sets nothing. The same in-memory store and clock seam as the nonces above; its own random value, never
// the token.
const DL_KEY_TTL_MS = 60000;
const DL_KEY_MAX = 200;   // a page asks for one per click; more than this live at once is not a person clicking
const _dlKeys = new Map(); // key -> { target, exp }
function _sweepDlKeys(now) { for (const [k, v] of _dlKeys) { if (v.exp <= now) _dlKeys.delete(k); } }

/** Mint a download key for `target` (a path and query, already checked by the caller to be a download route). */
function mintDownloadKey(target) {
  const now = _nonceNow();
  _sweepDlKeys(now);
  while (_dlKeys.size >= DL_KEY_MAX) _dlKeys.delete(_dlKeys.keys().next().value);   // the oldest goes first
  const key = crypto.randomBytes(32).toString('hex');
  _dlKeys.set(key, { target: String(target), exp: now + DL_KEY_TTL_MS });
  return key;
}

/** Redeem a download key for exactly `target`. True only for a known, unexpired key minted for that same target, and
 *  then the key is gone. A key presented for another target is NOT burned (it opens nothing there, and a wrong guess
 *  must not cost the person their download); an expired key is dropped. */
function redeemDownloadKey(key, target) {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return false;
  const v = _dlKeys.get(key);
  if (!v) return false;
  if (v.exp <= _nonceNow()) { _dlKeys.delete(key); return false; }
  if (String(target) !== v.target) return false;   // the target is no secret: a plain comparison
  _dlKeys.delete(key);
  return true;
}

/** The `?boot=<nonce>` query value, or null. */
function bootNonce(req, routingBase) {
  try { return new URL(req.url, routingBase).searchParams.get('boot') || null; } catch { return null; }
}

// --- Browser sessions (#6358) -------------------------------------------------
// The cookie carries a SESSION the board mints at bootstrap, never the board token itself. Sessions live in
// this process's memory only, so every board restart ends every one: the cookie stops working at the latest
// when the board next starts (or at the cap below). While live, a session has the page's whole authority, which
// can reach the token (an agent runs as this account); what it cannot do is MINT a nonce or an agent token in one
// request (server.js boardTokenOkWithoutCookie). The durable token stays in the mode-600 file
// and the CLI's header. Each session remembers the token it was minted from, so the multi-world gate keeps
// working and a rotated token ends its sessions. The same clock seam as the nonces (_setNonceClock) drives the
// cap in tests.
const SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days: the longest one session lasts on a board that stays up
const _sessions = new Map();   // session id -> { token, expiresAt }
function _sweepSessions(now) { for (const [id, s] of _sessions) { if (s.expiresAt <= now) _sessions.delete(id); } }
function _resetSessions() { _sessions.clear(); }

const SESSION_MAX_COUNT = 1000;   // a stated bound on memory: past it, the session minted longest ago ends first (by age, not by use)
/** A new session for `token`: its id is its own random value and never encodes the token. Every sign-in mints one
 * (each `?token=` / `?boot=` navigation without a live session), and only a holder of the token or of a nonce can
 * sign in. */
function mintSession(token) {
  const now = _nonceNow();
  _sweepSessions(now);
  while (_sessions.size >= SESSION_MAX_COUNT) _sessions.delete(_sessions.keys().next().value);   // a Map keeps insertion order
  const id = crypto.randomBytes(32).toString('hex');
  _sessions.set(id, { token, expiresAt: now + SESSION_MAX_MS });
  return id;
}

/** The token a live session was minted from, or null (unknown, expired, or not a string). */
function sessionToken(id) {
  if (typeof id !== 'string' || !id) return null;
  const s = _sessions.get(id);
  if (!s) return null;
  if (s.expiresAt <= _nonceNow()) { _sessions.delete(id); return null; }
  return s.token;
}

/** What a live session has left before its cap, in ms (0 for an unknown or ended one). */
function sessionLeftMs(id) {
  if (sessionToken(id) === null) return 0;
  return Math.max(0, _sessions.get(id).expiresAt - _nonceNow());
}

/** The ids of the live sessions (expired ones swept first). For the board's own proof route (engine/boardproof.js,
 * #6358), which is to answer for a session as it does for a token once that part lands; nothing calls this yet.
 * In this process only: sessions are never stored. The ids are credentials: use them only as HMAC
 * keys, never send one. */
function liveSessionIds() {
  _sweepSessions(_nonceNow());
  return [..._sessions.keys()];
}

/** #6358: whether a request presents anything the gate could accept: a live session (cookie), or a header or query
 * token. A cookie whose session ended is nothing, so the gate can refuse it without reading the worlds registry. */
function presentsCredential(req, routingBase) {
  return sessionToken(cookieToken(req)) !== null || !!nonCookieToken(req, routingBase);
}

/** The board-token header, then the `?token=` query: what a request presents besides its cookie. */
function nonCookieToken(req, routingBase) {
  const h = req && req.headers && req.headers[HEADER_NAME];
  if (h) return String(h);
  return queryToken(req, routingBase);
}

/**
 * The bootstrap decision. Not pure since #6358: a sign-in mints a session into this module's store. A valid
 * `?token=` (or `?boot=`) on a GET/HEAD navigation, live session or not, is a sign-in: return the
 * cookie to set and the clean URL to redirect to (token stripped), so every
 * subsequent same-origin request carries the cookie automatically. This runs on
 * EVERY route -- including the exempt static shell -- so the operator can land on
 * `/?token=...`, get the cookie, and have the app's later `/api/*` calls succeed.
 * Returns `{ location, setCookie }` or null.
 */
function bootstrap({ token, req, routingBase, method, accepts }) {
  const isNav = method === 'GET' || method === 'HEAD';
  if (!isNav) return null;
  /* #6358: `accepts(t)`, when the caller gives it, says whether the board's gate takes token t (another of this
     account's worlds, #3055). The Mac app signs in with the default world's token, and after a world switch
     restarts the board that is not the active one, so a `?token=` the gate accepts signs in too. */
  const ok = (t) => matches(t, token) || (typeof accepts === 'function' && accepts(t) === true);
  /* A valid `?boot=` / `?token=` is ALWAYS answered with a redirect to the clean address, a live session or not:
     then an address never keeps the token (the Mac app reads a kept `token=` as the board refusing it), and the
     clean address carries no sign-in parameter, so there is no redirect loop. A live session that is already the
     signing-in token's is kept rather than a new one minted; a cookie whose session ended is no sign-in at all. */
  const liveId = cookieToken(req);
  const live = sessionToken(liveId);
  // The cookie for the session that signs in: a kept one lasts only what its session has left (sessionLeftMs).
  // A kept session with under a minute left is replaced, so a sign-in never hands back a cookie about to expire.
  const cookieFor = (t) => ((live !== null && matches(live, t) && sessionLeftMs(liveId) >= 60000)
    ? cookieHeader(liveId, sessionLeftMs(liveId)) : cookieHeader(mintSession(t)));
  /* #1979: a `?boot=<nonce>` from `kosmos open` / the install open-once handoff
     redeems (single-use) for the SAME cookie the `?token=` path sets -- so the
     durable token stays off the browser-open argv. Tried before `?token=` so the
     nonce path is preferred; `redeemNonce` burns the nonce, so this must run at
     most once per request (the dispatch calls bootstrap once). */
  const boot = bootNonce(req, routingBase);
  if (boot && redeemNonce(boot)) {
    /* #2030: `viaBootNonce` flags a real `?boot=` nonce redemption vs a `?token=`
       bootstrap. #2073 NOTE: it is now VESTIGIAL for seeding -- the caller
       (server.js) seeds the #2023 reauth marker on BOTH paths (the app-only install
       authenticates via `?token=`, and both paths set the cookie in the
       same 302, so both are a redemption to mark). The flag is left in place (still
       set, still asserted by engine.boardauth-nonce-1979.test.js) in case a future
       caller needs to tell the two apart; nothing reads it to gate seeding any more.
       The caller writes the marker. */
    return { location: pathWithoutParam(req, routingBase, 'boot'), setCookie: cookieFor(token), viaBootNonce: true };
  }
  const q = queryToken(req, routingBase);
  if (!q || !ok(q)) return null;    // no/invalid query token -> not a bootstrap
  return { location: pathWithoutToken(req, routingBase), setCookie: cookieFor(q) };   // the session is q's
}

/**
 * Does the request present a live session (cookie) or a valid token (header or query)? Testable without a bind;
 * it reads the session store (#6358), which expires a session it finds past its cap. The caller decides WHICH routes
 * are sensitive; this only answers "is a good token here".
 */
function tokenOk({ token, req, routingBase }) {
  // #6358: a cookie is a session and is looked up, never compared to the token. A header or query token is the token.
  const s = sessionToken(cookieToken(req));
  if (s !== null && matches(s, token)) return true;
  const presented = nonCookieToken(req, routingBase);
  return !!presented && matches(presented, token);
}

/**
 * #3055: does the request present a token matching ANY token in `tokens`? PURE,
 * and the same length-guarded constant-time comparison as `tokenOk` (via
 * `matches`), applied to a list -- this is the multi-world board-token gate: a
 * board accepts any of THIS account's world board tokens as proof of same-account
 * ownership (#1946), not only the active world's, so a post-switch browser still
 * holding the world it LEFT can authenticate the switched-to board and switch back.
 *
 * The cookie's session is looked up once, then the header or query token is read once, and each is compared
 * against every candidate. A null /
 * empty / non-string candidate is skipped (`matches` returns false for a
 * non-string), so an absent world token in the list is simply not a match -- never
 * a throw and never a spurious accept. Returns false when nothing is presented (the
 * dangerous answer the caller then refuses) or when the list is not an array.
 *
 * Constant-time PER comparison is preserved; the short-circuit on first match is
 * not a cross-account timing leak, because every candidate is a same-account secret
 * (a foreign account can read NONE of the mode-600 token files, so it can never get
 * a valid candidate to time against).
 */
function tokenOkAny({ tokens, req, routingBase }) {
  if (!Array.isArray(tokens)) return false;
  const s = sessionToken(cookieToken(req));   // #6358: as in tokenOk
  if (s !== null && tokens.some((t) => matches(s, t))) return true;
  const presented = nonCookieToken(req, routingBase);
  if (!presented) return false;
  return tokens.some((t) => matches(presented, t));
}

module.exports = {
  fullySandboxed, enforced, tokenEnforced, TEST_TOKEN_OFF, TOKEN_FILE, tokenPath, enforcedTokenPath, generateToken, readToken, ensureToken,
  cookieToken, presentedToken, queryToken, matches, cookieHeader, pathWithoutToken,
  pathWithoutParam, bootstrap, tokenOk, COOKIE_NAME, HEADER_NAME,
  // #3055: the multi-world board-token gate -- read a specific world's token, and
  // accept a token matching ANY of the account's world tokens (not only the active
  // world's), so a post-switch browser is not locked out of switching back.
  readTokenFrom, tokenOkAny,
  // #2040: honest per-platform answer to "is the file-mode boundary real here".
  ownerOnlyModeIsEnforced,
  // #1979: single-use browser-open nonces.
  mintNonce, redeemNonce, bootNonce, _setNonceClock,
  mintDownloadKey, redeemDownloadKey, DL_KEY_TTL_MS,
  // #6358: browser sessions (the cookie's value).
  mintSession, sessionToken, sessionLeftMs, presentsCredential, liveSessionIds, SESSION_MAX_MS, SESSION_MAX_COUNT, _resetSessions, clearedCookieHeader,
  // #2030: reauth-seeded marker, written on `?boot=` redemption not at dispatch.
  reauthMarkerPath, seedReauthMarker, REAUTH_SEEDED_FILE,
};
