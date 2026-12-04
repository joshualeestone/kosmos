'use strict';
/**
 * kosmos#5953 (Homer's 10-12 build, rebuilt on main by Renet Tilley, 12-01): a Meta Muse agent on Windows, one turn per message, through the Windows per-turn supervisor
 * (engine/win32codexsup.js) that already runs Codex, Gemini, Grok and Antigravity agents.
 *
 * On a Mac a Muse agent's tmux pane runs engine/musefront.js, which reads what the board types and runs one
 * `muse exec` turn per message through engine/muserun.runTurn. Windows has no pane: the supervisor holds the agent
 * and hands each message (a backlog as one) to a turn function. This module is that function for Muse. The turn
 * itself is muserun.runTurn (the same argv, the same refusal words, the same signed-in / signed-out marks), so the
 * two platforms cannot drift; what is Windows-only lives here:
 *
 *  - museEnv: the environment every Muse child on Windows gets (the sign-in too, engine/win32musesignin.js):
 *      - XDG_CONFIG_HOME = musestatus.configHome(). Muse on Windows keeps its sign-in at
 *        <XDG_CONFIG_HOME, else HOME, else USERPROFILE>\.config\muse\auth.json (measured, 1.4.0), and a board's HOME
 *        is whatever started it. Naming the folder makes it the one Kosmos reads (one Meta sign-in per Windows user,
 *        the #3939 v1 call).
 *      - TBH_CREDENTIAL_BACKEND=file. Measured in September (1.4.0): a real `muse login` could not SAVE through the
 *        default Windows store ("keychain write failed (internal error -2147483648)") and saved with this. It is
 *        undocumented; if a Muse release drops it, the sign-in says "saving failed" and Kosmos names that.
 *      - MUSE_NO_AUTO_UPDATE / MUSE_NO_MODIFY_PATH, as on the Mac; and for a turn MUSE_LOGIN=0, so a turn never
 *        starts a sign-in (measured: a signed-out turn exits 1 at once with "missing meta credentials").
 *  - the session id lives in the agent's own folder (musefront.loadSession, the Mac front's file), so a supervisor
 *    restart continues the same Muse conversation, as a Mac pane restart does. Muse pins a session to its workspace,
 *    and the workspace is always the agent's folder.
 *  - the model a turn names is kept beside it (musefront.keepModel), so `kosmos whoami` and the board can name it.
 *  - LocalLow: every `muse` run, even with --disable-sandbox, leaves one EMPTY folder
 *    %USERPROFILE%\AppData\LocalLow\muse-shell-sandbox-<uuid> and never removes it (measured, 1.4.0, 1.4.6 and 1.4.25;
 *    Muse finds LocalLow through Windows itself, so no environment variable moves it). Kosmos LEAVES them (decided
 *    on kosmos#5953, 12-01): nothing can tell a leftover from a folder another Muse run, the person's own or a second
 *    turn, is about to use, and an empty folder costs a directory entry while removing a live one could break a run.
 *
 * The #4569 lesson holds here: muserun passes --disable-sandbox. On Windows Muse's sandbox is not even usable without
 * an elevated one-time setup (`muse sandbox windows check`: setup_required, measured), so with it on every shell
 * command fails, including the agent's `kosmos reply`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { envSet, envDelete } = require('./win32env');   // #5358: one key per name, whatever its case

const RUNNER = 'muse';
const SIGNED_OUT_WORDS = 'Muse Code is not signed in on this computer. Sign in to Meta in Kosmos (Settings, AI Models), then send the message again';

/**
 * The environment for any Muse child on Windows: a NEW object from `base`. `forLogin` lets the child sign in.
 */
function museEnv(base, opts) {
  const o = opts || {};
  const env = Object.assign({}, base || process.env);
  envSet(env, 'XDG_CONFIG_HOME', require('./musestatus').configHome());
  envSet(env, 'TBH_CREDENTIAL_BACKEND', 'file');
  envSet(env, 'MUSE_NO_AUTO_UPDATE', '1');
  envSet(env, 'MUSE_NO_MODIFY_PATH', '1');
  envSet(env, 'MUSE_LOGIN', o.forLogin ? '1' : '0');
  return env;
}

/**
 * The turn environment, from the one win32launch.childEnv built (token, `kosmos` on PATH, the PowerShell policy the
 * agent's `kosmos reply` needs, child markers stripped). Muse's own variables on top. KOSMOS_PER_TURN as for the
 * other per-turn runners (#4012). A Claude account variable a Muse agent has no use for goes.
 */
function turnEnv(base) {
  const env = museEnv(base);
  envDelete(env, 'CLAUDE_CONFIG_DIR');
  envSet(env, 'KOSMOS_PER_TURN', '1');
  return env;
}

/**
 * Run one turn for the per-turn supervisor. The surface is win32keyed.runKeyedTurn's:
 *   opts { bin, message, sessionId?, cwd, env, onSpawn? } -> Promise of
 *   { ok, response?, sessionId, error?, signedOut? }. Never rejects.
 * `bin` is not used: muserun resolves Muse Code itself (musestatus.installed), the one resolution both platforms read.
 * Seam: { runTurn (muserun.runTurn's shape) }.
 */
function runMuseTurn(opts) {
  const o = opts || {};
  const front = require('./musefront');
  const runTurn = o.runTurn || require('./muserun').runTurn;
  const cwd = o.cwd;
  /* The conversation: the one the supervisor kept from the last turn, else the one kept in the agent's folder (made
     there on its first turn). Muse takes a caller-chosen id for a new session and continues it on every later turn. */
  let sessionId = o.sessionId || null;
  if (!sessionId && typeof cwd === 'string' && path.isAbsolute(cwd)) {
    try { sessionId = front.loadSession(cwd).id; } catch { sessionId = null; }
  }
  return Promise.resolve().then(() => runTurn({
    workspace: cwd,
    sessionId,
    prompt: o.message,
    approvalMode: 'never',   // an unattended agent: as the Mac front runs it
    env: o.env,
    onStop: (stopTurn) => {
      /* The supervisor stops an in-flight turn by calling kill() on what onSpawn handed it. */
      if (typeof o.onSpawn === 'function') { try { o.onSpawn({ kill: () => { stopTurn(); return true; } }); } catch { /* the caller's trouble */ } }
    },
    onModel: (m) => { if (typeof cwd === 'string') front.keepModel(cwd, m); },
  })).then((r) => {
    const muserun = require('./muserun');
    const signedOut = !!(r && !r.ok && r.because === muserun.NOT_SIGNED_IN);
    if (r && r.model && typeof cwd === 'string') front.keepModel(cwd, r.model);
    if (r && r.ok) return { ok: true, response: String(r.text || '').trim(), sessionId };
    return {
      ok: false,
      sessionId,
      response: r && typeof r.text === 'string' ? r.text.trim() : '',
      signedOut: signedOut || undefined,
      error: signedOut ? SIGNED_OUT_WORDS : String((r && r.because) || 'Muse Code did not finish the turn'),
      /* kosmos#9820: what the supervisor counts a failing run by, as the Mac front does (#9817): Meta's refusal of the
         conversation for good ('sealed') or a usage limit ('quota'), and a turn the supervisor stopped (no failure). */
      refused: r && (r.refused === 'sealed' || r.refused === 'quota') ? r.refused : undefined,
      personStopped: r && r.because === muserun.STOPPED ? true : undefined,
    };
  }, () => ({ ok: false, sessionId, error: 'Kosmos could not run Muse Code just now' }));
}

module.exports = { RUNNER, museEnv, turnEnv, runMuseTurn, SIGNED_OUT_WORDS };
