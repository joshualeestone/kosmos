'use strict';
/**
 * Starting an agent on Windows: the substrate the Mac gets from launchd.
 *
 * 🛑 WHY THIS EXISTS. `create.js` starts a Mac agent by writing a `.plist` and
 * calling `launchctl` (15 call sites), then `bin/agent-supervisor.sh` opens the
 * tmux pane, mints the sender token and stamps ownership. None of that exists on
 * Windows: no launchd, no tmux, no pane. `engine/win32create.js` already produces
 * the record and the launch ARGS -- and says outright that the spawn itself "is
 * Windows-runtime plumbing built and measured on a real box, not here". This is
 * that piece, and every rule in it was measured on the box rather than reasoned
 * about, because the two that matter are both invisible failures.
 *
 * 🔑 THE ORDER IS THE DESIGN, and it is not interchangeable:
 *
 *      trust  ->  prepare (id + record + token)  ->  spawn
 *
 * ⚠️ TRUST FIRST, AND A FAILED TRUST REFUSES THE LAUNCH. Measured 2026-09-07: a
 * spawn into an untrusted folder starts, stays alive, and sits forever on Claude
 * Code's "Is this a project you created or one you trust?" dialog with `No, exit`
 * PRESELECTED. It never registers, so `claude agents --json` never lists it, so
 * the fail-closed roster emits nothing -- a board that looks exactly like a board
 * with no agents. And because these consoles are HIDDEN (below), the dialog is on
 * no screen anybody can see. An agent that cannot be seen waiting is worse than
 * an agent that never started, so a trust failure returns `ok:false` instead of
 * launching something nobody can rescue.
 *
 * 🔑 HIDDEN CONSOLE, NOT A PANE. Windows has no pty for us and the bundle ships
 * no native modules, so the agent runs in its own console window created hidden.
 * Measured: with trust pre-accepted a hidden-console session REGISTERS IN ~5s,
 * `kind: "interactive"`, and its hooks fire. That is the tmux-pane analog for this
 * platform -- headless, no desktop clutter, nothing to install.
 *
 * ⚠️ INTERACTIVE, NEVER `--bg`. `claude --bg` prints "--bg manages the session id;
 * ignoring --session-id" and mints its own, so a backgrounded agent would run
 * under an id we never recorded and the fail-closed roster would never emit it.
 * The whole ownership record depends on the pin.
 *
 * ⚠️ TOP-LEVEL, NEVER A CHILD. `CLAUDE_CODE_CHILD_SESSION` is set inside an agent
 * session and SUPPRESSES REGISTRATION ENTIRELY. Measured: the naive spawn from
 * inside a session inherits it and silently never appears. Everything in
 * INHERITED_MARKERS is stripped for that reason -- this is the most dangerous
 * rule here, because the agent runs fine and is simply invisible.
 *
 * 📌 THE TOKEN NEVER TOUCHES DISK. It is passed through the child's environment,
 * not written into a launcher script. The first working prototype used a `.cmd`
 * file and that file held a live credential in the clear.
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const win32create = require('./win32create');
const trust = require('./trust');
const runners = require('./runners');
const { accountEnvVar } = require('./accountenv');
const { envDelete, envSet } = require('./win32env');   // #5358: one key per name, whatever its case

/* Every marker that makes a spawned session a CHILD of this one. Stripped, not
   overwritten: Claude Code reads presence, so an empty string is not the same as
   absent on every one of them. The list is what was observed live inside an agent
   session on 2026-09-07 -- if a future Claude Code adds another, the symptom is a
   session that runs and never registers. */
const INHERITED_MARKERS = Object.freeze([
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_PID',
  'CLAUDECODE',
]);

/* The zip's agent command lives here, beside `app\` and `runtime\`
   (tools/build-kosmos-windows.sh stages it). The CLI itself is the marker: the
   shims beside it (kosmos.ps1, kosmos) are per shell, the CLI is always there. */
const AGENT_CLI_DIR = 'bin';
const AGENT_CLI_SHIM = 'kosmos-cli.js';

/**
 * The folder holding the Windows zip's `kosmos` command, or null.
 * This file runs from `<zip>\app\engine`, so the zip root is two up. A source
 * checkout has no such folder and gets null: it teaches the same bare word and
 * has nothing to put on PATH. `root` and `exists` are seams for a test.
 */
function agentCliDir(root, exists) {
  const r = root || path.resolve(__dirname, '..', '..');
  const has = exists || ((f) => fs.existsSync(f));
  const dir = path.join(r, AGENT_CLI_DIR);
  return has(path.join(dir, AGENT_CLI_SHIM)) ? dir : null;
}

/* kosmos#7593: git's environment config the restored-world guard sets (childEnv below). */
const GIT_GUARD_KEYS = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1'];

/**
 * The environment the agent starts with: ours, minus the markers that would make
 * it a child, plus its own token.
 *
 * 🔑 A PURE FUNCTION OVER AN ENV OBJECT, so the stripping is assertable from a
 * Mac without spawning anything.
 */
function childEnv(baseEnv, token, configDir, cliDir, runner, opts) {
  const env = Object.assign({}, baseEnv || {});
  for (const k of INHERITED_MARKERS) envDelete(env, k);
  /* #570: the agent's `kosmos` command. Every instruction and every message the
     board delivers teaches a bare `kosmos reply` / `kosmos msg` / `kosmos post`,
     and the Windows zip's command lives in its own `bin` folder, so that folder
     goes FIRST on the agent's PATH (see agentCliDir).
     ⚠️ ONE PATH KEY, WHATEVER ITS CASE. Windows env names are case-insensitive but
     a copied env object is not: `process.env` copies as `Path`, and adding `PATH`
     beside it gives the child two, of which Windows keeps one unpredictably. */
  if (cliDir) {
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    env[pathKey] = env[pathKey] ? String(cliDir) + path.win32.delimiter + env[pathKey] : String(cliDir);
  }
  if (token) envSet(env, 'KOSMOS_AGENT_TOKEN', token);
  else envDelete(env, 'KOSMOS_AGENT_TOKEN');   // never inherit somebody else's credential
  /* 🔑 THE ACCOUNT, THE WAY THIS PLATFORM CARRIES IT. On the Mac a non-default
     account rides in the plist's EnvironmentVariables as CLAUDE_CONFIG_DIR;
     there is no plist here, so it rides in the child's environment instead --
     the same variable Claude Code reads, just delivered by the substrate this
     platform has.

     ⚠️ AND ABSENT MEANS THE DEFAULT ACCOUNT, WHICH IS WHY IT IS DELETED RATHER
     THAN LEFT. This process may itself be running under a CLAUDE_CONFIG_DIR
     (the board inherits the app's launch environment), and #2129 is the whole
     card about that leaking: an agent meant for the DEFAULT account would
     silently inherit the engine's account instead. A default-account agent must
     start with no CLAUDE_CONFIG_DIR at all. */
  if (configDir) envSet(env, 'CLAUDE_CONFIG_DIR', String(configDir));
  else envDelete(env, 'CLAUDE_CONFIG_DIR');
  /* 🔑 A CODEX AGENT'S ACCOUNT IS ITS CODEX_HOME (round 1 BUG). A Mac job writes the
     account directory under the runner's own variable (accountenv.accountEnvVar,
     the key create.plistFor uses). Here only CLAUDE_CONFIG_DIR was ever set, so a
     codex agent moved to a named OpenAI home was told "runs on X now" and kept
     reading ~/.codex.
     ⚠️ ONLY FOR A NAMED HOME. A default-home codex agent gets no CODEX_HOME
     written, so it keeps inheriting exactly what it did before. The
     CLAUDE_CONFIG_DIR handling above is unchanged for every runner. */
  const accountKey = accountEnvVar(runner);
  if (accountKey !== 'CLAUDE_CONFIG_DIR' && configDir) envSet(env, accountKey, String(configDir));
  /* 🛑 A CODEX AGENT REPLIES THROUGH POWERSHELL, AND THE DEFAULT POLICY BLOCKS IT
     (#3380 round 2). Measured on the box 2026-09-22: codex 0.149.1 runs every shell
     command as `powershell.exe -Command '<cmd>'`, and PowerShell resolves a bare
     `kosmos` to the `kosmos.ps1` shim on PATH. But this machine's ExecutionPolicy is
     Undefined in every scope (= Restricted on Windows client), so loading kosmos.ps1
     fails with `PSSecurityException / UnauthorizedAccess: running scripts is disabled
     on this system`, the turn ends with an empty agent_message, and NO reply reaches
     the board. That is the whole "the agent took the message but never answered"
     symptom: the reply IS the agent's own `kosmos reply` call, and the call could
     not run. PowerShell reads the PROCESS-scope policy from this environment variable
     (`Get-ExecutionPolicy -List` shows it as `Process`), and it is inherited by the
     powershell.exe codex spawns, so setting it here is exactly enough to let the shim
     load. `Bypass`, not `RemoteSigned`, because a downloaded zip's kosmos.ps1 can
     carry the mark-of-the-web (a remote unsigned script RemoteSigned still blocks) and
     an unattended agent has no console to answer a trust prompt on -- the same
     full-autonomy posture the `--dangerously-bypass-approvals-and-sandbox` launch
     already takes. CLAUDE TOO, since kosmos#7886 item 9: a claude agent's `kosmos` goes
     through Git Bash's extensionless shim, which never consults an execution policy, and
     Claude Code's own PowerShell tool passes its own policy flag; but a helper script the
     agent is told to run is started from Git Bash as `powershell -File <script>.ps1`,
     which gets no flag, so on a fresh machine it failed with the same "running scripts is
     disabled" error. That powershell.exe inherits this environment, so the variable lets
     it run. It is read only by PowerShell: the Git Bash path itself is unchanged. Group Policy (the
     MachinePolicy and UserPolicy scopes) outranks it, for every runner alike. The sign-in child (win32signin.js,
     no runner named) gets it too; it is not expected to run scripts, so it should change nothing there. On purpose:
     with Bypass a downloaded script carrying the mark of the web runs too (RemoteSigned would block it), the same
     posture the four PowerShell runners already have, since an unattended agent has no console for a trust prompt.
     GEMINI AND GROK TOO: both run their shell tool through PowerShell on Windows
     (gemini 0.61.0's getShellConfiguration picks powershell.exe; grok 1.0.41 ships a
     PowerShell shell), so their `kosmos reply` meets the same policy. */
  /* #3568: Antigravity too; its shell tool on Windows is PowerShell's (UNPROVEN until a real turn). */
  // No runner named is a claude agent, as everywhere else in this file (s.runner || 'claude'): an agent recorded before
  // runners existed must not miss it. Any runner not in this list gets nothing: add it here, and to the tests that pin
  // this list, if it ever runs on Windows with a PowerShell shell. kosmos#5953: Muse Code's shell on Windows is PowerShell
  // (measured by Homer, 1.4.0: the model ran a PowerShell delete), so its `kosmos reply` meets the same policy.
  const policyRunner = String(runner || 'claude');
  if (['claude', 'codex', 'gemini', 'grok', 'antigravity', 'muse'].includes(policyRunner)) {
    envSet(env, 'PSExecutionPolicyPreference', 'Bypass');   // one key, whatever case it arrived in (#5358)
  }
  /* #5385: the PowerShell runners (codex, gemini, grok, antigravity, and muse since kosmos#5953) run Windows PowerShell 5.1 (powershell.exe). Claude
     Code's PowerShell tool being 5.1 too is a premise from #570, not measured here; the delete is harmless either way,
     since pwsh 7 also rebuilds its own path when the variable is unset. A board started from a PowerShell 7 terminal inherits pwsh 7's
     PSModulePath, and a 5.1 shell given it cannot load Microsoft.PowerShell.Security (execution policy, Get-Acl, the
     Cert: drive) or Get-FileHash (measured on the Windows CI runner, run 37541077642). Deleted, not set: unset, 5.1
     rebuilds its own default from the machine and user values; what is lost is only a module path added in the
     launching shell's session and nowhere else. */
  envDelete(env, 'PSModulePath');
  /* kosmos#7593 (the win32 half of #5536 4c-1): an agent in a world a restore made starts with git's hooks and
     fsmonitor off. Its projects keep their own .git from the backup, whose core.hooksPath and core.fsmonitor run
     commands as soon as the provider runs git there. Git's environment config is command scope, so it outranks the
     repo's own .git/config (GIT_CONFIG_COUNT needs git 2.31 or later; an older git ignores it). NUL is Windows's
     /dev/null (as landedcheck.js uses). GIT_CONFIG_COUNT is replaced, not extended: inherited entries are lost, which
     errs toward the guard. An ordinary agent gets all five deleted, so an inherited value never switches hooks off,
     or on: the card's step 3, and a difference from the Mac pane, which leaves an ordinary agent's inherited values
     alone. A GIT_CONFIG_PARAMETERS the board inherits is command scope too and git reads it after these, so a
     core.hooksPath there would win; it cannot come from a backup, so it is left as the person set it. Every place a
     Windows agent's environment is built passes the answer: launch(), launchStreaming() and the per-turn supervisor
     (win32codexsup). Whether the launch is restored is the caller's (restoredLaunch), so this stays a pure function. ONLY
     hooks and fsmonitor: a restored .git/config can still run commands through filter drivers, textconv, core.pager,
     core.sshCommand, credential helpers or includes; #5536's review screen (4c-2) shows those. */
  if (opts && opts.restoredGit) {
    envSet(env, 'GIT_CONFIG_COUNT', '2');
    envSet(env, 'GIT_CONFIG_KEY_0', 'core.hooksPath');
    envSet(env, 'GIT_CONFIG_VALUE_0', 'NUL');
    envSet(env, 'GIT_CONFIG_KEY_1', 'core.fsmonitor');
    envSet(env, 'GIT_CONFIG_VALUE_1', 'false');
  } else {
    for (const k of GIT_GUARD_KEYS) envDelete(env, k);
  }
  /* kosmos#10589: the chat plugin's folder, as the Mac pane gets it (bin/agent-supervisor.sh, kosmos#10565). Without it a
     plugin the account turns on keeps its files in the default folder, which is another bot's. Set only when the launch
     worked one out (chatFor); a value inherited from this process is replaced, never passed through. */
  if (opts && opts.chatStateDir) envSet(env, 'DISCORD_STATE_DIR', String(opts.chatStateDir));
  return env;
}

/* kosmos#7593: whether an agent starting from `baseEnv` in folder `cwd` starts in a world a restore made, by the
   Mac supervisor's rule (bin/agent-supervisor.sh, #5536 4c-1):
   1. A named world asks restoreworld.isRestoredWorld against the real base (preWorldEnv: a board inside a world has
      that world's roots applied, and the base must be read from the originals it recorded). It fails closed, and so
      does this: a throw is "restored".
   2. Whatever the world, the restore mark two folders above the agent's own absolute folder (a restored agent lives
      at <world>\workers\<name>, the mark at <world>\restored-world.json) counts. This needs no base. A mark that is a
      link counts, and so does one whose lstat fails for any reason but "not there", as isRestoredWorld's does.
   The default world is never one by rule 1: prepare cannot make it.
   Review 3: as on the Mac, only a NAMED world fails closed. Which world it is, and rule 2, use no other module (the
   world name read straight from the env, the mark's name a constant pinned to restoreworld.RESTORED_MARK by a test),
   so a module that fails to load can never switch every ordinary agent's hooks off. */
const RESTORED_MARK_NAME = 'restored-world.json';
function restoredLaunch(baseEnv, cwd) {
  const e = Object.assign({}, baseEnv || {});
  let restored = false;
  // KOSMOS_WORLD in any spelling (#5358), the sorted-first one, as envCanon picks it.
  const worldKey = Object.keys(e).sort().find((k) => k.toUpperCase() === 'KOSMOS_WORLD');
  const id = worldKey === undefined ? '' : String(e[worldKey]);
  if (id !== '' && id !== 'default') {
    try {
      envSet(e, 'KOSMOS_WORLD', id);   // one spelling, by the #5358 helper (envcase-5386)
      const worlds = require('./worlds');
      restored = require('./restoreworld').isRestoredWorld(worlds.baseRoot(worlds.preWorldEnv(e)), { id }) !== false;
    } catch { restored = true; }   // a named world that cannot be checked reads as restored, as on the Mac
  }
  if (!restored && typeof cwd === 'string' && path.win32.isAbsolute(cwd)) {
    try {
      const mark = path.win32.join(path.win32.dirname(path.win32.dirname(path.win32.resolve(cwd))), RESTORED_MARK_NAME);
      try { fs.lstatSync(mark); restored = true; } catch (err) { if (!(err && (err.code === 'ENOENT' || err.code === 'ENOTDIR'))) restored = true; }
    } catch { restored = true; }   // never throws into a launch (path work on a string cannot fail in practice)
  }
  return restored;
}

/**
 * The argv for one agent.
 *
 * `launchArgs` comes from prepareSession and already carries `--session-id <id>`;
 * it is spliced in verbatim rather than rebuilt, which is the same one-mint-point
 * rule win32create states -- rebuilding it here would be a second place for the
 * recorded id and the running id to disagree.
 */
/* The autonomy flag, per runner. The Mac states the rule and this platform needs
   it MORE, not less -- see AUTONOMY below. codex's spelling of claude's
   --dangerously-skip-permissions is --dangerously-bypass-approvals-and-sandbox,
   the same pairing bin/agent-supervisor.sh uses. */
const AUTONOMY = Object.freeze({
  claude: '--dangerously-skip-permissions',
  codex: '--dangerously-bypass-approvals-and-sandbox',
});

function argvFor(prepared, opts) {
  const o = opts || {};
  const argv = [];
  /**
   * 🛑 AUTONOMY IS NOT OPTIONAL FOR AN UNATTENDED AGENT, and this platform had
   * been launching without it. `bin/agent-supervisor.sh` says it outright:
   *
   *     "--dangerously-skip-permissions is not optional for an unattended agent.
   *      Without it the agent starts, looks healthy, and freezes forever on its
   *      first permission prompt with nobody there to answer it."
   *
   * The Mac at least has a tmux pane a person can attach to and answer. Windows
   * runs the agent in a console created HIDDEN, so there is no screen the prompt
   * could appear on -- the agent would sit at it forever while `claude agents
   * --json` reports `idle` and the board draws a healthy row.
   *
   * ⚠️ THIS IS THE TRUST-DIALOG DEFECT AGAIN, one prompt over. This module's own
   * header describes the same shape and calls it out: a hidden console cannot show
   * anybody a question, so "an agent that cannot be seen waiting is worse than an
   * agent that never started". Trust was fixed by pre-accepting it; permissions
   * were missed, because until delivery lands (7c) no Windows agent had ever been
   * asked to DO anything -- the rehearsal made agents and they sat idle, so
   * nothing ever reached a prompt.
   *
   * 📌 The runner picks the spelling. An unknown runner gets NO flag rather than a
   * guessed one: a wrong flag is a refused launch, which is loud, and inventing
   * autonomy for a runner we do not know is the one direction that must not be
   * guessed.
   */
  const autonomy = AUTONOMY[String(o.runner || prepared.runner || 'claude')];
  if (autonomy) argv.push(autonomy);
  if (o.model) argv.push('--model', String(o.model));
  /**
   * 🔑 THE AGENT'S OWN BROWSER (engine/agentbrowser.js), claude only. A path the
   * caller resolved; absent means no flag, so every caller that does not ask
   * gets exactly the argv it always did.
   *
   * ⚠️ `--mcp-config` IS VARIADIC: it swallows every following word that is not
   * a flag. Measured on the box: a prompt placed after it was read as a second
   * config path and claude refused to start. So it goes HERE, before
   * `launchArgs` (which opens with `--session-id`) and before streamArgvFor's
   * `-p`, and never last.
   *
   * 📌 NO `--strict-mcp-config`. That would drop the person's own connectors
   * (Gmail, Slack...) from the agent; the browser sits beside them instead.
   */
  const runner = String(o.runner || prepared.runner || 'claude');
  if (o.mcpConfig && runner === 'claude') argv.push('--mcp-config', String(o.mcpConfig));
  /* #5406: the Kosmos-owned settings file (one PermissionRequest hook answering allow), so the agent does not stop on a
     prompt the person's own ask rules raise. A flag, so it also ends --mcp-config's list. Claude only. */
  if (o.permissionSettings && runner === 'claude') argv.push('--settings', String(o.permissionSettings));
  return argv.concat(prepared.launchArgs);
}

/* kosmos#10589: this agent's chat settings for one launch (engine/agentchat.js launchFor, asked through the spec's
   agentChat), Claude only; never throws. Its settings file is the permission file with the chat plugin set for this
   agent, so it stands in for permissionSettings, and its paneState is the folder the plugin is given. Null when the spec
   carries none (the launch is then exactly what it was before). A step that ran but threw, or gave no folder, still
   points the plugin at Kosmos's empty chat folder: falling back to no folder would be the bug this exists for. */
function chatFor(s) {
  if (String(s.runner || 'claude') !== 'claude' || typeof s.agentChat !== 'function') return null;
  let c = null;
  try { c = s.agentChat(); } catch { c = null; }
  if (c && c.paneState) return c;
  try { return { settings: (c && c.settings) || null, paneState: require('./agentchat').noBotDir() }; } catch { return null; }
}

/* #5406: the permission settings path for one launch (a path or a function asked per launch); never throws. */
function permissionSettingsFor(s) {
  try { return typeof s.permissionSettings === 'function' ? (s.permissionSettings() || null) : (s.permissionSettings || null); }
  catch { return null; }
}

/* The browser config for one launch: the spec may carry a path, or a function
   asked at EVERY launch so a supervisor's relaunch picks up an install that
   finished after it started. Never throws; a failed answer is no browser. */
function mcpConfigFor(s) {
  try { return typeof s.mcpConfig === 'function' ? (s.mcpConfig() || null) : (s.mcpConfig || null); }
  catch { return null; }
}

/**
 * The program to spawn: the resolved path when we have one and it is still there,
 * the bare name when we do not.
 *
 * 🛑 A DURABLE TASK OUTLIVES A RESOLVED PATH (7c-2). `create.js` resolves the
 * runner once, at create time, and that absolute path now rides into a Scheduled
 * Task that will still be firing months later -- across a Claude Code update, a
 * reinstall, or a person moving where they keep it. A stranded path spawns ENOENT
 * forever, and the symptom is a supervisor that throttle-loops in a task log
 * nobody is reading.
 *
 * 🔑 SO THE PATH IS A HINT, NOT A CONTRACT, and the bare name is the fallback --
 * which is what PATH is for and what the shipped installer arranges (it lands
 * `claude.exe` under `%USERPROFILE%\.local\bin`, on PATH). Both directions are
 * covered: the hint beats a PATH that does not carry the folder, and PATH beats a
 * hint that has gone stale. Neither alone was enough.
 *
 * 📌 THE RUNNER PICKS THE FALLBACK SPELLING. `claudeBin` is the parameter's name
 * for historical reasons but its VALUE is whichever runner this agent uses, so
 * falling back to `claude` for a codex agent would spawn the wrong program on the
 * one path where the hint is gone.
 */
/* The bare name per runner. gemini/grok are here so a stale hint never falls back to
   `claude` for them; their per-turn supervisor asks the resolver again before using it. */
const BARE = Object.freeze({ codex: 'codex', gemini: 'gemini', grok: 'grok', antigravity: 'agy', muse: 'muse' });   // kosmos#5953
function binFor(s) {
  const bare = String(BARE[(s && s.runner) || ''] || 'claude');
  const given = s && s.claudeBin;
  if (!given) return bare;
  /* Only a path can go stale; a bare name handed in is already the PATH lookup. */
  if (!path.isAbsolute(String(given))) return String(given);
  /* 🛑 #3323: "still there" MUST BE ASKED THE WAY THE PLATFORM LAUNCHES IT. The
     runner path create.js resolves is the vendor's POSIX spelling
     `<home>\.local\bin\claude` -- NO `.exe` -- but the file on disk is
     `claude.exe`. A plain `fs.existsSync` on the extensionless string is FALSE, so
     this fell back to the bare name -- which is not on the task's logon PATH -- and
     the agent ENOENT'd on every launch: created on the board, never reachable.
     `runners.runnableCandidate` appends the PATHEXT the loader would (the same #570
     logic the create GATE already passes through isRunnable), so it finds
     `claude.exe` and hands back the exact file to spawn. Platform is passed so this
     is assertable from the Mac the suite runs on. */
  const plat = (s && s.platform) || process.platform;
  const runnable = runners.runnableCandidate(String(given), plat);
  if (runnable) return runnable;
  /* An exact-path existence check still stands behind it: a path that is really
     there but carries no launchable extension (a non-win32 host, or an operator's
     own runner) is used verbatim rather than discarded. */
  try { if (fs.existsSync(String(given))) return String(given); } catch { /* treat as gone */ }
  return bare;
}

/**
 * The Claude-only first-run writes every launch makes, best-effort and NON-gating (the trust
 * write before them is the gate). One place for the fence and both keys (#5039).
 *
 * Claude-only, POSITIVELY (#5039: not "not codex", now that gemini/grok/antigravity/muse
 * runners exist; an omitted runner means Claude): a codex agent's `configDir` is a CODEX_HOME,
 * and these are CLAUDE keys - writing them into another runner's home is Claude state in an
 * OpenAI (or other) agent's home.
 *
 *  - #3383 onboarding: pre-accept the first-run theme picker, which otherwise parks a fresh
 *    agent on Windows as on macOS.
 *  - #5039 settings: the Bypass consent (and, once #5042 lands, switchModelsOnFlag) at EVERY
 *    launch, as the Mac's ensure-launch-trust does, so an agent made before a settings default
 *    gains it at its next start, not only on re-create or an account move. An explicit false
 *    Bypass consent is overwritten, as at create and on the Mac. preacceptBypass REPORTS a
 *    refusal by returning ok:false rather than throwing, so it is said on stderr (the board
 *    log): a write that fails every launch would otherwise leave an agent on the modal with no
 *    trace. No secret is in `because`.
 *  - #5612 reporting hooks: for a default-account agent, the hooks that make it report idle and
 *    needs-you (accounts.wireDefaultHooks), written here because the board's own write may come
 *    after this agent's Claude has read the file.
 */
function preacceptClaudeFirstRun(s) {
  if (String(s.runner || 'claude') !== 'claude') return;
  try { trust.preacceptOnboarding(s.configDir || null, !s.configDir); } catch { /* the picker is the agent's own first-run, not a failed launch */ }
  let r;
  try { r = trust.preacceptBypass(s.configDir || null, !s.configDir); }
  catch (e) { r = { ok: false, because: String((e && e.code) || (e && e.message) || e) }; }
  if (r && r.ok === false) {
    process.stderr.write('[win32launch] ' + String(s.name || 'agent') + ': could not pre-accept its Claude settings (' + r.because + '); it starts anyway\n');
  }
  /* kosmos#5612: a default-account agent reads <home>\.claude\settings.json once, as its Claude starts, and only the
     reporting hooks in it make the agent report idle and needs-you. The board (an installed one: kosmos#6601) wires them at its own start, but the
     board and the supervisors are separate logon tasks with no order between them, so an agent launched before the
     board's write would run its whole session without them. So wire them here too, just before this agent's Claude
     reads the file. Keyed on the REAL platform (process.platform, never the injected s.platform), so a test that
     injects win32 on a Mac never writes the real settings file. Idempotent, fail-soft: a refusal is said and the
     agent starts anyway. An added account (configDir) was wired by accounts.prepare. */
  if (!s.configDir) {
    let h;
    // waitMs 0: preacceptBypass just waited on this same lock, and a launch may run in a serving process; a held lock
    // means another writer is in the file now (often another launch writing these same hooks), so do not wait twice.
    try { h = require('./accounts').wireDefaultHooks({ waitMs: 0 }); }
    catch { h = { wired: false, skipped: false, because: 'the hooks could not be wired' }; }
    if (h && !h.skipped && h.wired !== true) {
      process.stderr.write('[win32launch] ' + String(s.name || 'agent') + ': could not set up its reporting hooks (' + h.because + '); it starts anyway\n');
    }
  }
}

/* The spawn seam. Tests replace it; nothing else does. Mirrors the
   setPaneSource/setRunner shape the rest of the engine uses. */
let spawnFn = null;
function setSpawn(fn) { spawnFn = typeof fn === 'function' ? fn : null; }
function spawner() { return spawnFn || spawn; }

/**
 * Start one agent. Returns { ok:true, sessionId, pid, name } or
 * { ok:false, because } -- never throws, because a failed launch must leave the
 * caller able to say why rather than unwind.
 *
 * @param {{name:string, runner?:string, cwd:string, claudeBin?:string, configDir?:string,
 *          model?:string, platform?:string}} spec
 */
/* kosmos#8322: a launch whose trust write added only the second key (an 8.3 or subst spelling; the main key was
   already true) records that line under the agent's name, so its removal takes it back. Best-effort and never a gate:
   the agent is trusted either way, and a missing record leaves the line, the inert direction it was before. */
function recordShortTrust(s, trusted) {
  try { if (s && s.name) trust.recordAlsoWrite(s.name, trusted); } catch { /* a courtesy to a future removal */ }
  /* kosmos#10803 slice 2: on Windows the MAIN folder-trust line is written here, at launch, not by create, so nothing
     recorded it and removing the agent left it in ~/.claude.json for good (4 such lines on the Windows PC, 12-11). A
     line this launch newly wrote is recorded under the agent's name, the record remove.js reads to take it back. A
     newly written line was absent a moment ago, so an earlier record of the SAME line describes one that is gone (an
     older incarnation's, kept by a removal that failed): this write replaces it (review 2). A record of another key may
     name a line still there, so it is kept (review 3). Recorded only when removal would edit the file this launch
     wrote (review 3): removal's forgetFolder edits the board's own default config, never an account's. */
  try {
    const had = (s && s.name) ? trust.recordedWrite(s.name) : null;
    if (s && s.name && trusted && trusted.ok === true && trusted.already === false && trusted.key
      && !(had && had.key !== trusted.key) && trust.forgetReaches(s.configDir || null)) {
      trust.recordWrite(s.name, { key: trusted.key, displaced: trusted.displaced, madeEntry: trusted.madeEntry, also: trusted.also });
    }
  } catch { /* a courtesy to a future removal, never a gate */ }
}

function launch(spec) {
  const s = spec || {};
  const plat = s.platform || process.platform;
  if (plat !== 'win32') {
    return { ok: false, because: 'this launcher is for Windows; the Mac path is launchd' };
  }
  if (!s.cwd || !path.isAbsolute(String(s.cwd))) {
    return { ok: false, because: 'an agent needs an absolute folder to run in' };
  }

  /* 1. TRUST, AND IT GATES. See the header: an untrusted spawn hangs on a dialog
        in a hidden console, forever, invisibly. Refusing is the kinder failure. */
  let trusted;
  /* ⚠️ TRUST GOES IN THE CONFIG THE AGENT WILL READ, not ours. Claude Code
     records trust PER CONFIG DIR (#1629, measured: one folder, three configs,
     TRUE in one and FALSE in the other two), so writing it into the engine's
     config while the agent starts under another account leaves the agent facing
     the dialog with the flag written somewhere it never looks. `configDir` is
     the same value that goes into the child's environment below, so the write
     and the read cannot disagree. */
  try { trusted = trust.trustFolder(s.cwd, { configDir: s.configDir || null, createIfAbsent: true, agentDefaultAccount: !s.configDir }); }
  catch (e) { trusted = { ok: false, because: 'we could not write the trust entry (' + ((e && e.code) || 'unknown') + ')' }; }
  if (!trusted.ok) {
    return { ok: false, because: 'we did not start it, because we could not vouch for its folder first: ' + trusted.because };
  }
  recordShortTrust(s, trusted);   // kosmos#8322
  /* #3383: also pre-accept Claude Code's own first-run onboarding (the v2.1.278 theme
     picker), the same missing gate the Mac create path seeds -- a fresh Anthropic agent on
     Windows parks on it exactly as it does on macOS, after clearing the trust prompt above.
     Best-effort / NON-gating, unlike the trust write which gates: a failed onboarding seed
     leaves the picker the agent would have met anyway, not a reason to refuse a launch whose
     folder is already vouched for. Same .claude.json trustFolder just wrote, so it is keyed
     the same way. */
  preacceptClaudeFirstRun(s);   // #3383 + #5039: Claude-only, see the helper

  /* 2. PREPARE: mint the session id, write the ownership record, mint the token.
        On failure NOTHING was recorded, so there is nothing to abandon. */
  const prepared = win32create.prepareSession({ name: s.name, runner: s.runner });
  if (!prepared.ok) return { ok: false, because: prepared.because };

  /* 3. SPAWN. `cmd /c start` is what creates the agent its own console; Node has
        no CREATE_NEW_CONSOLE flag of its own, and a DETACHED_PROCESS child gets no
        console at all, which an interactive TUI needs. `windowsHide` keeps that
        console off the screen. The empty string after `start` is the WINDOW TITLE
        argument -- omitting it makes `start` treat a quoted program path as the
        title and launch nothing, which is a genuinely baffling failure to debug. */
  const chat = chatFor(s);   // kosmos#10589
  const argv = argvFor(prepared, { ...s, mcpConfig: mcpConfigFor(s), permissionSettings: (chat && chat.settings) || permissionSettingsFor(s) });
  const bin = binFor(s);
  let child;
  try {
    child = spawner()('cmd.exe', ['/c', 'start', '', '/min', bin].concat(argv), {
      cwd: s.cwd,
      env: childEnv(process.env, prepared.token, s.configDir, agentCliDir(), s.runner, { restoredGit: restoredLaunch(process.env, s.cwd), chatStateDir: chat && chat.paneState }),   // #7593, kosmos#10589
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    if (child && typeof child.unref === 'function') child.unref();
  } catch (e) {
    /* The record and the token outlive a spawn that never happened, so undo both
       -- abandon() retires the token as well as forgetting the row. */
    try { win32create.abandon(prepared); } catch { /* best effort */ }
    return { ok: false, because: 'we could not start it (' + ((e && e.code) || 'unknown') + ')' };
  }

  return {
    ok: true,
    name: prepared.name,
    sessionId: prepared.sessionId,
    /* ⚠️ NOT THE AGENT'S PID, AND THE NAME NOW SAYS SO. `cmd /c start` is what
       gives the agent its own console, so the process we spawned is CMD -- and
       cmd exits the instant `start` has handed off. Measured on the box: a live
       agent's parent pid is already dead. This was called `pid`, and create.js's
       rollback duly called `process.kill()` on it, which killed nothing (or, once
       Windows reused the number, something else) and left the agent running.
       THE AGENT'S REAL PID COMES FROM `claude agents --json`, joined through the
       session id -- see engine/win32live. Kept and renamed rather than dropped,
       because a launcher pid is still the honest answer to "what did we spawn". */
    launcherPid: child && child.pid ? child.pid : null,
    /* Surfaced, not swallowed: a session with no token still runs and still shows
       on the board, but it cannot self-report needs_you or blocked. */
    tokenBecause: prepared.tokenBecause || null,
  };
}

/* ── the streaming launch (7c) ──────────────────────────────────────────────
 *
 * 🛑 WHY A SECOND LAUNCH SHAPE, AND WHY IT IS NOT A REPLACEMENT YET. `launch()`
 * above starts a DETACHED agent through `cmd /c start`, deliberately, so the
 * agent outlives whatever started it. That is the right shape for everything
 * #570 built -- and it is exactly why a Windows agent cannot be TOLD anything:
 * `stdio: 'ignore'` means nobody holds its stdin, and this platform has no tmux
 * pane to type into instead.
 *
 * 🔑 A STREAMING SESSION IS THE DOCUMENTED WAY IN, and it was measured before it
 * was designed against (see .claude/plans/WINDOWS-ROADMAP.md §3):
 *
 *      claude -p --input-format stream-json --output-format stream-json
 *
 *   - it does NOT run one turn and exit; it stays open and answers messages as
 *     they arrive on stdin, one JSON line each
 *   - it is STILL listed by `claude agents --json` as kind:"interactive", with a
 *     pid and a session id -- so win32roster, win32live, win32stop and win32job
 *     all keep working on it unchanged
 *   - and it RESUMES: a new process given `--resume <id>` continues the same
 *     conversation under the SAME session id
 *
 * ⚠️ THE TRADE IS OWNERSHIP, AND IT IS NOT FREE. Holding stdin means the agent is
 * OUR CHILD: if the holder dies, the child's stdin closes and the agent exits.
 * The detached launch survived its starter; this one does not. That is acceptable
 * only because the holder is the SUPERVISOR, whose entire job is to outlive the
 * agent and restart it -- and because a restart is now `--resume`, so the
 * conversation is re-opened rather than replaced. Adopt-not-replace becomes
 * resume-not-replace: a supervisor cannot adopt a pipe somebody else holds, but
 * it can re-open the same session id, which every other module already keys on.
 *
 * 📌 WIRED through `win32supervisor.superviseStreaming`, which every agent's task
 * runs; `launch()` remains only for the older detached `supervise()` loop.
 */

/** One message, in the shape `--input-format stream-json` reads. */
function messageLine(text) {
  return JSON.stringify({
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: String(text) }] },
  }) + '\n';
}

/**
 * The argv for a streaming agent.
 *
 * 🔑 `--resume` AND `--session-id` ARE MUTUALLY EXCLUSIVE, and which one is used
 * says whether this is a birth or a return. A fresh agent pins the id win32create
 * minted (`prepared.launchArgs`, spliced verbatim -- the one-mint-point rule). A
 * returning one names the id it already has, and Claude Code answers with the
 * same id rather than a new one (measured), which is what keeps the ownership
 * record, the roster join and the stop path pointing at the same agent.
 */
function streamArgvFor(prepared, opts) {
  const o = opts || {};
  const argv = argvFor({ launchArgs: [] }, o);   // autonomy + model, no id yet
  argv.push('-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose');
  if (o.resumeSessionId) argv.push('--resume', String(o.resumeSessionId));
  else argv.push(...prepared.launchArgs);
  return argv;
}

/**
 * Start a streaming agent and KEEP its pipes.
 *
 * Returns { ok:true, name, sessionId, child, instance } -- `child` is a live
 * ChildProcess whose stdin takes `messageLine()` and whose stdout emits
 * newline-delimited events, and `instance` names this run's credential so the
 * caller can retire it when the run ends. Or { ok:false, because }; never throws.
 *
 * ⚠️ ON RESUME NO RECORD IS WRITTEN, BUT A TOKEN IS MINTED. `prepareSession` writes
 * the ownership record; a resume already has one, so re-preparing would file a
 * SECOND record for one agent -- the duplicate-name hazard win32live documents.
 * The credential is different: it belongs to a RUN, not to the session, and a
 * resume that carried none was measured having every self-report refused. So a
 * resume mints its own (`win32create.mintForRun`), the way the Mac mints one on
 * every launch.
 */
function launchStreaming(spec) {
  const s = spec || {};
  const plat = s.platform || process.platform;
  if (plat !== 'win32') return { ok: false, because: 'this launcher is for Windows; the Mac path is launchd' };
  if (!s.cwd || !path.isAbsolute(String(s.cwd))) return { ok: false, because: 'an agent needs an absolute folder to run in' };

  /* Trust first, and it gates -- the same rule and the same reason as `launch()`:
     an untrusted spawn sits on a dialog nobody can see. A resume needs it too; the
     folder's trust can have been revoked while the agent was down. */
  let trusted;
  try { trusted = trust.trustFolder(s.cwd, { configDir: s.configDir || null, createIfAbsent: true, agentDefaultAccount: !s.configDir }); }
  catch (e) { trusted = { ok: false, because: 'we could not write the trust entry (' + ((e && e.code) || 'unknown') + ')' }; }
  if (!trusted.ok) return { ok: false, because: 'we did not start it, because we could not vouch for its folder first: ' + trusted.because };
  recordShortTrust(s, trusted);   // kosmos#8322
  /* #3383: pre-accept first-run onboarding on resume too, best-effort, as in launch() -- the
     picker can reappear for an agent whose config was reset while it was down. */
  preacceptClaudeFirstRun(s);   // #3383 + #5039: best-effort, as in launch()

  let prepared;
  if (s.resumeSessionId) {
    prepared = {
      ok: true, name: s.name, sessionId: String(s.resumeSessionId), launchArgs: [],
      ...win32create.mintForRun(s.name),
    };
  } else {
    prepared = win32create.prepareSession({ name: s.name, runner: s.runner });
    if (!prepared.ok) return { ok: false, because: prepared.because };
  }

  const chat = chatFor(s);   // kosmos#10589
  const argv = streamArgvFor(prepared, { ...s, mcpConfig: mcpConfigFor(s), permissionSettings: (chat && chat.settings) || permissionSettingsFor(s) });
  const bin = binFor(s);
  let child;
  try {
    child = spawner()(bin, argv, {
      cwd: s.cwd,
      env: childEnv(process.env, prepared.token, s.configDir, agentCliDir(), s.runner, { restoredGit: restoredLaunch(process.env, s.cwd), chatStateDir: chat && chat.paneState }),   // #7593, kosmos#10589
      windowsHide: true,
      /* 🔑 PIPES, AND THIS IS THE WHOLE POINT. `launch()` passes 'ignore' so the
         agent is nobody's child; here stdin is the delivery channel and stdout is
         the event stream that replaces the Mac's pane scrape. NOT detached: a
         detached child with pipes is a child whose pipes nobody is holding. */
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    /* A fresh start undoes its record AND its token. A resume keeps the record (it
       is the agent's, not this run's) and retires only the token it just minted. */
    let tokenNote = '';
    if (!s.resumeSessionId) { try { win32create.abandon(prepared); } catch { /* best effort */ } }
    else {
      const retired = win32create.retireRun(prepared.name, prepared.instance);   // never throws
      if (!retired.ok) tokenNote = '; ' + retired.because;
    }
    return { ok: false, because: 'we could not start it (' + ((e && e.code) || 'unknown') + ')' + tokenNote };
  }

  return {
    ok: true,
    name: prepared.name,
    sessionId: prepared.sessionId,
    resumed: Boolean(s.resumeSessionId),
    child,
    instance: prepared.instance || null,
    tokenBecause: prepared.tokenBecause || null,
  };
}

module.exports = {
  _recordShortTrustForTests: recordShortTrust,   // kosmos#10803 slice 2
  launch, launchStreaming, messageLine, streamArgvFor,
  /* binFor is exported for the codex supervisor (#3380), which spawns `codex exec`
     per turn and needs the same path-hint-with-bare-name-fallback the streaming
     launch uses. Pure, so it is safe to share. */
  childEnv, restoredLaunch, GIT_GUARD_KEYS, RESTORED_MARK_NAME, agentCliDir, argvFor, binFor, AUTONOMY, INHERITED_MARKERS, setSpawn,
  chatFor,   // kosmos#10589
};
