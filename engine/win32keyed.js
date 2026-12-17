'use strict';
/**
 * Driving ONE Gemini or Grok turn on Windows, headless -- the codex analog for the two
 * API-key runners (#3296 Gemini, #3391 Grok).
 *
 * 🛑 WHY PER TURN, LIKE CODEX, AND NOT AN INTERACTIVE PANE LIKE THE MAC. On the Mac both
 * run as an interactive TUI in a tmux pane (bin/agent-supervisor.sh) and are typed at.
 * Windows has no pane and no pty: a Windows agent is a child the supervisor holds pipes
 * to. Neither CLI speaks claude's stream-json on stdin, but both have a documented
 * single-turn headless mode with a pinned, resumable session id, which is exactly the
 * shape `win32codex` drives codex in. MEASURED on a Windows 11 box, 2026-09-25, with
 * the pinned builds (gemini 0.61.0 on Kosmos's node, grok 1.0.41 win32-x64):
 *
 *   gemini --prompt=<msg> -o json --approval-mode yolo --skip-trust -m <model>
 *          (--session-id <uuid> | --resume <uuid>)
 *      prints ONE (pretty-printed) JSON object: { session_id, response?, error? }.
 *      With no key it answers the auth error; with a bad key it reaches Google's API
 *      and prints Google's refusal. A --resume of a session with no answered turn
 *      exits 42 with "No previous sessions found" on stderr.
 *   grok --single=<msg> --output-format json --permission-mode bypassPermissions
 *        --always-approve --trust -m <model> (--session-id <uuid> | --resume <uuid>)
 *      prints ONE pretty-printed object `{ text, stopReason, sessionId, usage, .. }` on
 *      success (measured with a real key) and a `{"type":"error","message":..}` line on
 *      failure. With a bad XAI_API_KEY it probes xAI and answers "Not signed in".
 *
 * Both were then run end to end with real keys on the box: a turn answered, a second
 * turn resumed the same conversation and recalled a word from the first, and the
 * agent's own `kosmos reply` landed on a throwaway board.
 *
 * The autonomy flags are the Mac's own (agent-supervisor.sh): gemini `--approval-mode
 * yolo --skip-trust`, grok `--permission-mode bypassPermissions --always-approve
 * --trust`, and the same default models (gemini-2.5-flash, grok-4.6). The message goes
 * in the `--flag=value` form so a message that starts with a dash is never read as a
 * flag (measured: both CLIs take it). No shell is involved anywhere: the message is one
 * argv element, and Gemini's .cmd launcher is bypassed for node on its bundle
 * (runners.spawnTarget).
 *
 * 🔑 THE CONVERSATION ID IS OURS. Both CLIs take a caller-chosen UUID for a NEW session,
 * so the first turn mints one and later turns resume it. The id is kept only once a turn
 * has succeeded: a failed first turn (no key yet, say) may leave a half-made session, and
 * resuming that fails (gemini exits 42), so the next turn starts clean with a new id.
 *
 * 🔑 THE ACCOUNT, THE WAY THE MAC SUPERVISOR CARRIES IT (turnEnv): the key from the
 * account's own mode-600 file, then the machine-wide secrets/env door; a Grok
 * SUBSCRIPTION account gets NO XAI_API_KEY at all (grok would use it instead of the
 * sign-in; an empty value still counts). The key rides in the child's environment and
 * is never logged or put on a command line.
 */
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const runners = require('./runners');
const { envDelete, envSet, envCanon } = require('./win32env');   // #5358: one key per name, whatever its case
const { GROK_COMPAT_OFF_REST, GROK_AGENT_OFF } = require('./grokcompat');   // kosmos#10222: the Mac launch's lists
const CANON_READS = Object.freeze(['GEMINI_API_KEY', 'GEMINI_CLI_HOME', 'XAI_API_KEY', 'GROK_HOME']);

const KEYED_RUNNERS = Object.freeze(['gemini', 'grok']);
const DEFAULT_MODEL = Object.freeze({ gemini: 'gemini-2.5-flash', grok: 'grok-4.6' });
/* The env var each CLI reads its API key from (the Mac supervisor's names). */
const KEY_VAR = Object.freeze({ gemini: 'GEMINI_API_KEY', grok: 'XAI_API_KEY' });
/* #4426: grok's claude-compat reads the person's own Claude Code setup unless each cell is off
   (Grok's docs, [compat.claude]: env > config.toml > default on). Off, it no longer loads the
   person's ~/.claude CLAUDE.md, skills, rules, ~/.claude.json MCP servers or ~/.claude hooks.
   Grok still reads a plain CLAUDE.md in the agent's own working folder (its docs: those "stay
   recognized"), and whatever the grok home itself configures. The Mac supervisor's grok launch
   sets this list plus engine/grokcompat.js's GROK_COMPAT_OFF_REST (the other eight cells) and GROK_AGENT_OFF
   (GROK_SUBAGENTS=0), and so does turnEnv below (kosmos#10222), from those same objects, never a copy:
   create.test.js pins the Mac launcher to the three, win32keyed.grokrest-10222.test.js pins turnEnv to them.
   #4446 (Angel): the same for [compat.cursor], on by default too: without its five cells a grok agent
   loads the person's ~/.cursor rules, skills, agents, mcp.json and hooks (measured in a sandboxed HOME,
   grok 1.0.41: 2 live [cursor] entries to 0). The cursor cells also cover a PROJECT's own
   <cwd>/.cursor rules, skills, mcp.json and hooks.json (its docs, [compat.cursor]), the same trade #4426 made for <dir>/.claude: an agent's context is
   its brief. [compat.codex]: grok 1.0.41's documents gave its cells no environment name, but the 1.0.100 binary
   names them (GROK_CODEX_*_ENABLED), so they are set off in grokcompat.js's GROK_COMPAT_OFF_REST, with the two
   SESSIONS cells; measured inert on 1.0.100, and off already for the day a grok update makes them live.
   GROK_CLAUDE_HOOKS_ENABLED is '0' because #3391 shipped it that way and measured that it takes effect (its
   report hook still fires, the ~/.claude hooks do not); the cells added since use 'false', the spelling the
   docs give. That '0' works is measured for this one cell, not documented. */
const GROK_COMPAT_OFF = Object.freeze({
  GROK_CLAUDE_HOOKS_ENABLED: '0',
  GROK_CLAUDE_AGENTS_ENABLED: 'false',
  GROK_CLAUDE_RULES_ENABLED: 'false',
  GROK_CLAUDE_SKILLS_ENABLED: 'false',
  GROK_CLAUDE_MCPS_ENABLED: 'false',
  GROK_CURSOR_HOOKS_ENABLED: 'false',
  GROK_CURSOR_AGENTS_ENABLED: 'false',
  GROK_CURSOR_RULES_ENABLED: 'false',
  GROK_CURSOR_SKILLS_ENABLED: 'false',
  GROK_CURSOR_MCPS_ENABLED: 'false',
});

/* kosmos#10222: every Grok setting a Windows turn sets, the Mac launch's three lists in one place (the ten above, then
   grokcompat.js's eight cells and GROK_SUBAGENTS=0; the lists share no key). */
const GROK_TURN_SETTINGS = Object.freeze({ ...GROK_COMPAT_OFF, ...GROK_COMPAT_OFF_REST, ...GROK_AGENT_OFF });

function isKeyedRunner(runner) { return KEYED_RUNNERS.includes(String(runner || '')); }

/**
 * The argv for one turn (after runners.spawnTarget's prefix). Pure.
 * @param {'gemini'|'grok'} runner
 * @param {{ message: string, model?: string, sessionId?: string, newSessionId?: string, includeDirs?: string[] }} opts
 *   `sessionId` resumes; otherwise `newSessionId` names the new session.
 */
function turnArgs(runner, opts) {
  const o = opts || {};
  const model = o.model ? String(o.model) : DEFAULT_MODEL[runner];
  const session = o.sessionId ? ['--resume', String(o.sessionId)] : ['--session-id', String(o.newSessionId)];
  if (runner === 'gemini') {
    /* #5812: the agent's project folders join its workspace (engine/geminidirs.js), one flag each. */
    return ['--prompt=' + String(o.message), '-o', 'json', '--approval-mode', 'yolo', '--skip-trust', '-m', model, ...session,
      ...require('./geminidirs').includeArgs(o.includeDirs)];
  }
  if (runner === 'grok') {
    return ['--single=' + String(o.message), '--output-format', 'json',
      '--permission-mode', 'bypassPermissions', '--always-approve', '--trust', '-m', model, ...session];
  }
  throw new Error('not a keyed runner: ' + runner);
}

/* Every JSON object in `text`: each line that parses on its own (grok), and each block from a
   line that is just `{` to the next line that is just `}` (gemini pretty-prints one object over
   many lines, and on an API failure prints it to STDERR among a stack trace, measured). */
function jsonObjects(text) {
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t || t[0] !== '{') continue;
    try { const v = JSON.parse(t); if (v && typeof v === 'object') out.push(v); } catch { /* not one line */ }
  }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimEnd() !== '{') continue;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trimEnd() !== '}') continue;
      try { const v = JSON.parse(lines.slice(i, j + 1).join('\n')); if (v && typeof v === 'object') out.push(v); } catch { /* not a whole object */ }
      i = j;
      break;
    }
  }
  return out;
}

/* 🔑 #5948: A SIGN-IN FAILURE OR A USAGE LIMIT IS NOT ANY OTHER FAILURE. A turn that failed on either is
   kept and retried (win32codexsup), every other failed turn is not, so these must match those two and
   nothing else. They are told apart because the board says different things (signed out, out of usage).
   MEASURED on this box, 2026-10-12, in throwaway homes with no account touched:
     grok 1.0.41, no key and no sign-in: exit 1, stdout ONE line
       {"type":"error","message":"Not signed in. To authenticate without a browser, run:\n  grok login --device-code\n\n..."}
     gemini 0.61.0, no key: exit 41, on stderr { session_id, error: { type, code: 41, message: "Please set an Auth method in
       your <home>\.gemini\settings.json or specify one of the following environment variables before running: GEMINI_API_KEY, ..." } }
     gemini 0.61.0, a key Google refuses: on stderr { error: { code: 400, message: <Google's JSON as a string, carrying
       "API key not valid. Please pass a valid API key." and reason API_KEY_INVALID> } }
   NOT MEASURED, read from gemini's own sources: "Manual authorization is required" (the NO_BROWSER exit, a Google login
   with no key) and a 401 UNAUTHENTICATED.
   USAGE LIMITS, checked FIRST so a limit is never read as signed out (the account is fine, it is out of usage):
     gemini: Google's 429 (the error's own code, or RESOURCE_EXHAUSTED in Google's nested JSON) and gemini's
       daily-quota wording. Reported on a Windows box (#5948, 2026-10-12, 0.7.38): "You have exhausted your daily
       quota on this model", 429, for hours. Not induced here: it needs a real account at its limit.
     grok: NOT MEASURED. xAI's shape for an exhausted team or credits is unknown, so only plain limit words count.
   Only the CLI's own error is read (its error object, or the last lines of its stderr), never the agent's answer, so an agent that writes "not signed in" or "quota" in
   a reply cannot trip this. */
const GROK_SIGNED_OUT = /not signed in/i;
const GEMINI_SIGNED_OUT = /API_KEY_INVALID|API key not valid|API key expired|Please set an Auth method|Manual authorization is required/i;
/* Google's gRPC status token, matched as written (upper case): a tool's own "unauthenticated" error passed
   through as the turn's error is not this account signed out. */
const GEMINI_UNAUTHENTICATED = /\bUNAUTHENTICATED\b/;
const GEMINI_QUOTA = /RESOURCE_EXHAUSTED|exhausted your (daily )?quota|exceeded your current quota|Quota exceeded for (quota )?metric|"code":\s*429\b/i;
/* Narrow on purpose: a quota hold lasts until a turn gets through, so a stray "quota" in some other error (a disk
   quota, say) must not hold the agent. Each arm is a limit phrase, not a bare word. */
const GROK_QUOTA = /\b429\b[^\n]{0,40}(too many requests|rate)|rate.?limit(ed| exceeded| reached)|(exceeded|exhausted|reached) (your |the )?(usage |team |monthly |daily )?(quota|credits|spending limit)|out of credits|insufficient credits/i;
/* gemini's own notice that it is retrying after a passing 429; it is not the turn's error. */
const GEMINI_RETRY_NOTICE = /retrying/i;

/* The vendor's own sentence, readable: gemini nests Google's JSON inside its message as a string, so dig to the
   innermost message; whitespace runs collapse to one space. Capped: it is evidence on a card, not a log. */
function heldSentence(message) {
  let m = String(message == null ? '' : message);
  for (let i = 0; i < 4; i++) {
    const t = m.trim();
    if (t[0] !== '{') break;
    let v;
    try { v = JSON.parse(t); } catch { break; }
    const inner = v && v.error && typeof v.error === 'object' ? v.error.message : (v && v.message);
    if (typeof inner !== 'string' || !inner) break;
    m = inner;
  }
  /* gemini's no-key sentence names the settings file by its full path, the person's user folder with it: the card
     only needs to say which file. */
  m = m.replace(/in your [^\n]*?[\\/]\.gemini[\\/]settings\.json/i, 'in your Gemini settings.json');
  /* The sentence goes onto a card: should a vendor ever echo a key in it, it does not travel. */
  m = m.replace(/AIza[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z_-]{20,}|\b(key|api_key|token)=[^\s&"']+/gi, '[redacted]');
  return m.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/* A gemini usage limit said only as plain text on stderr, with no JSON error object (gemini prints a quota
   error that way when it gives up after its own retries). Only the CLI's stderr is read, and only for a turn
   that already failed. Returns { quota, because } or {}. */
function plainQuota(runner, stderr) {
  if (runner !== 'gemini') return {};
  /* The turn's own last words only: gemini prints retry notices for a passing 429 earlier on stderr, and a turn that
     then failed for another reason is not out of usage. */
  const tail = String(stderr == null ? '' : stderr).split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s+at /.test(l) && !GEMINI_RETRY_NOTICE.test(l)).slice(-3);
  const line = tail.find((l) => GEMINI_QUOTA.test(l));
  return line ? { quota: true, because: heldSentence(line) } : {};
}

/* Which held outcome a CLI error is, or null: 'quota' (checked first), then 'signedOut'. */
function heldKindOf(runner, message, code) {
  const m = String(message == null ? '' : message);
  if (runner === 'gemini') {
    /* Any 429 gemini's own retries could not get past holds the agent, a passing per-minute limit
       included: a 10-minute hold beats dropping the batch (a decision, see the #5948 plan). */
    if (Number(code) === 429 || GEMINI_QUOTA.test(m)) return 'quota';
    if (GEMINI_SIGNED_OUT.test(m) || GEMINI_UNAUTHENTICATED.test(m)) return 'signedOut';
  } else if (runner === 'grok') {
    if (GROK_QUOTA.test(m)) return 'quota';
    if (GROK_SIGNED_OUT.test(m)) return 'signedOut';
  }
  return null;
}

/**
 * Read a turn's stdout. Pure.
 * @returns {{ response: string, sessionId: string|null, error: string|null, signedOut?: true, quota?: true, because?: string }}
 *   #5948: `signedOut` when the CLI's own error says this account is not signed in (or has no usable key),
 *   `quota` when it says the account is out of usage; never both. `because` is that error in the vendor's words.
 */
function parseTurn(runner, stdout) {
  let response = '';
  let sessionId = null;
  let error = null;
  let held = null;
  let because = null;
  for (const ev of jsonObjects(stdout)) {
    if (runner === 'gemini') {
      if (typeof ev.session_id === 'string' && ev.session_id) sessionId = ev.session_id;
      if (typeof ev.response === 'string') response = ev.response;
      if (ev.error) {
        error = typeof ev.error.message === 'string' ? ev.error.message : 'the Gemini turn reported an error';
        /* The held reason always describes the LAST error, the one the turn reports. */
        const kind = typeof ev.error.message === 'string' ? heldKindOf('gemini', ev.error.message, ev.error.code) : null;
        held = kind;
        because = kind ? heldSentence(ev.error.message) : null;
      }
    } else if (runner === 'grok') {
      /* MEASURED with a real key (grok 1.0.41, Windows, 2026-09-25): a turn prints ONE
         pretty-printed object `{ text, stopReason, sessionId, usage, ... }`. The claude-shaped
         `{type:'result', result, session_id}` line found in the binary is read too, in case a
         build prints that instead. */
      if (typeof ev.sessionId === 'string' && ev.sessionId) sessionId = ev.sessionId;
      if (typeof ev.text === 'string' && ev.type === undefined) response = ev.text;
      if (typeof ev.session_id === 'string' && ev.session_id) sessionId = ev.session_id;
      if (ev.type === 'result') {
        /* An error result's text is the error, not an answer (else "an answered turn is never held" would undo a hold). */
        if (typeof ev.result === 'string' && ev.is_error !== true) response = ev.result;
        if (ev.is_error === true) {
          error = typeof ev.result === 'string' && ev.result ? ev.result : 'the Grok turn reported an error';
          /* NOT a hold. In this (unmeasured) shape `result` can be the model's own final text, so "gh is
             not signed in" or "rate limited" written by the model would hold the agent and re-run real model turns on the
             timer. Only the CLI's own `{type:'error'}` (measured: grok exits 1 with it, signed out) holds, below; a hold an
             error line already set in this output is left as it is (a closing result line does not undo it). */
        }
      }
      if (ev.type === 'error') {
        error = typeof ev.message === 'string' ? ev.message : 'the Grok turn reported an error';
        const kind = typeof ev.message === 'string' ? heldKindOf('grok', ev.message) : null;
        held = kind;
        because = kind ? heldSentence(ev.message) : null;
      }
    }
  }
  const out = { response: response.trim(), sessionId, error };
  /* A turn that produced an answer is never held: a hold replays the whole batch as new model turns, and a sign-in
     failure carries no "may have acted" note. A measured sign-in or limit failure answers nothing, so this costs none. */
  if (held && out.response) return out;
  return held ? Object.assign(out, { [held]: true, because }) : out;
}

/* A resume the CLI says it cannot find. The id is dropped so the next turn starts a new
   conversation rather than failing the same way forever. */
const LOST_SESSION = /no previous sessions found|invalid session identifier|session[^\n]{0,40}not found|no session/i;

/* #5812: the left-out project folders already written to stderr by this process. */
const SAID_LEFT_OUT = new Set();
/* kosmos#9933: the Claude-plugin lines already written to stderr by this process, per work folder (a Map from the work
   folder to its Set of lines), so two agents served by one process never hide each other's lines. */
const SAID_PLUGINS = new Map();
/* kosmos#11389: the Grok hook-file lines already written to stderr by this process, as "<home>\n<reason>". turnEnv now
   runs before every turn, and a home whose hook can never be written would otherwise repeat the same line each time.
   Keyed by home, not by agent like SAID_PLUGINS, because only a supervisor calls turnEnv and each Windows agent has its
   own supervisor process (supervisor-boot.js <name>, win32supervisor.js), so two agents sharing ~/.grok never share this
   set and each one's log still gets the line. If one process ever serves several agents, key this by agent too. */
const SAID_HOOKS = new Set();
/* engine/grokplugins.js's NOT_NAMED and UNREAD, for the lines grokPluginsStep and claudeHomesOf say before that
   module is loaded (it is loaded lazily, so one that will not load is said in the log and never stops a turn).
   win32keyed.grokplugins-shared-9933.test.js pins both copies equal to grokplugins.js's, so they cannot drift apart. */
const NOT_NAMED = 'kosmos#9897: the Claude plugins were not named as off for Grok: ';
const UNREAD = 'kosmos#9897: a Claude settings file could not be read, so plugins named only there are NOT off for Grok: ';

/**
 * kosmos#9933, the Windows half of #9897: a Grok agent never gets the person's Claude Code plugins (Splinter,
 * 2026-12-04). GROK_COMPAT_OFF does not cover plugins and Grok has no switch that refuses them all, only a
 * `[plugins] disabled` list of names, so the names Claude Code knows NOW are written into the agent's own work folder,
 * `<workdir>\.grok\config.toml`, by the Mac's own module (engine/grokplugins.js says what a list of names cannot do).
 * Called before EVERY Grok turn, because every Windows turn is a new grok process: the Mac writes before every launch
 * for the same reason, and a once-per-supervisor list would let a plugin enabled mid-run reach every later turn.
 * The work folder, never the Grok home (a default-account agent's home is the person's own ~\.grok).
 * Only the person's own Claude folder is read, never CLAUDE_CONFIG_DIR: turnEnv deletes it, and for a named Grok
 * account it names the Grok home, not a Claude folder. Which home the grok child calls `~` is not yet measured on
 * Windows (the card's live check 1), so BOTH are read: os.homedir() (USERPROFILE) and the turn env's own HOME when it
 * differs (a Git Bash parent may set one). Naming a plugin Grok would not have loaded costs nothing.
 * The step itself is engine/grokplugins.js's namePluginsOff, the one the Mac CLI runs, so the steps and the wording
 * cannot drift apart (the kosmos#9933 follow-up). grokplugins.namePluginsOff states the work-folder check again,
 * synchronously, on purpose: grokPluginsStep asks the folder asynchronously FIRST (folderAnswers), so on a dead drive
 * that check is never reached; do not drop the asynchronous one.
 * Returns { lines: what to say (unread settings files, names left out, or why nothing was written), read: whether the
 * Claude settings were read }; writes nothing to stderr itself. Never throws.
 *
 * @param {string} workdir
 * @param {object} [o]  { claudeHomes (the .claude folders to read; grokPluginsStep gives the ones that answered, see
 *                      claudeHomesOf); seam: managed (Claude Code's managed-settings files) }
 */
function namePluginsOff(workdir, o = {}) {
  try {
    const r = require('./grokplugins').namePluginsOff(workdir, o.claudeHomes, o.managed);
    return { lines: r.lines, read: r.read };
  } catch (e) {   // grokplugins.js would not load: its cause in the line, as grokplugins.js says its own (review 4)
    return { lines: [NOT_NAMED + 'the list could not be made (' + String((e && (e.code || e.message)) || e) + ')'], read: false };
  }
}

/* How long the work folder may take to answer before this turn goes ahead without the list. */
const WORKDIR_ANSWER_MS = 3000;
/* The folders whose stat is still out. A stat that never answers keeps a libuv thread (four by default) until it does,
   so while one is out for a folder no second one is started: that turn reads the folder as slow at once. */
const STAT_OUT = new Set();

/* Whether `dir` answers a stat as a folder within `ms`, without blocking the event loop: a work folder on a dead
   network drive (a stale SMB or WebDAV path) can hang a stat for a long time, and on the Mac this step runs in its own
   node process, so a hang there costs one launch. Here it would stall the whole supervisor (stop handling, idle
   reports), so the synchronous reads in namePluginsOff only start once the folder has answered. */
function folderAnswers(dir, ms) {
  if (STAT_OUT.has(dir)) return Promise.resolve('slow');
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; resolve('slow'); } }, ms);
    /* The timer never keeps a stopping process alive. The fs.stat itself still does while it is out (a libuv request on
       a dead share), so do not rely on this for how the supervisor exits. */
    if (typeof timer.unref === 'function') timer.unref();
    STAT_OUT.add(dir);
    try {
      fs.stat(dir, (e, st) => {
        STAT_OUT.delete(dir);
        if (done) return;
        done = true; clearTimeout(timer);
        resolve(e ? 'no' : st.isDirectory() ? 'yes' : 'file');
      });
    } catch { STAT_OUT.delete(dir); if (!done) { done = true; clearTimeout(timer); resolve('no'); } }
  });
}

/* The .claude folders to read for one turn, each asked first like the work folder: os.homedir() (USERPROFILE) and the
   turn env's own HOME when it differs. Which home the grok child calls `~` on Windows is the card's live check 1, not
   yet run, and naming a plugin Grok would not have loaded costs nothing, so both. HOME can be a mapped network share
   (Git Bash sets it, Windows can derive it from HOMEDRIVE/HOMEPATH), so a .claude that does not answer in time is left
   out and said, never read synchronously. One that is not there is kept: claudePlugins reads its absence quickly.
   Returns { homes, lines }. */
async function claudeHomesOf(w) {
  const env = envOf(w);
  const k = Object.keys(env).find((n) => n.toUpperCase() === 'HOME');   // any spelling (#5358)
  const bases = [w.homeDir || os.homedir(), k && env[k] ? winPath(String(env[k])) : null].filter(Boolean);
  const candidates = [...new Set(bases.map((h) => path.join(path.resolve(h), '.claude')))];
  /* All at once, so the wait stays one bound, not one per folder. */
  const answers = await Promise.all(candidates.map((dir) => folderAnswers(dir, w.workdirAnswerMs || WORKDIR_ANSWER_MS)));
  const homes = []; const lines = [];
  candidates.forEach((dir, i) => {
    if (answers[i] === 'slow') lines.push(UNREAD + dir + ' (it did not answer in time)');
    else homes.push(dir);
  });
  return { homes, lines };
}

function envOf(w) { return w && w.env && typeof w.env === 'object' ? w.env : {}; }

/* Whether `dotGrok` (a work folder's .grok) IS a Grok home: the turn's GROK_HOME (turnEnv sets it for every Grok turn:
   the account's home, or for the default account the person's own ~\.grok) or the person's own ~\.grok. The list goes
   in the work folder and never a Grok home, because a list there would turn off the person's Claude plugins in their
   own Grok; a work folder that is the person's home folder would otherwise do exactly that. */
function isAGrokHome(dotGrok, w) {
  const env = envOf(w);
  const k = Object.keys(env).find((n) => n.toUpperCase() === 'GROK_HOME');
  const homes = [k && env[k] ? winPath(String(env[k])) : null, path.join(w.homeDir || os.homedir(), '.grok')].filter(Boolean);
  return homes.some((h) => samePath(dotGrok, h));
}

/* A Git Bash parent can hand Windows a HOME in MSYS form (/c/Users/x). On Windows that is C:\Users\x; resolved as it is
   it would become C:\c\Users\x and be dropped without a word. Other platforms keep the path as given. */
function winPath(p, platform = process.platform) {
  if (platform !== 'win32') return p;
  const m = /^\/([a-zA-Z])(\/.*)?$/.exec(p);
  return m ? m[1].toUpperCase() + ':' + (m[2] || '/').replace(/\//g, '\\') : p;
}

/* Whether `a` and `b` name the same folder (case-insensitively on Windows, where the file system is). */
function samePath(a, b, platform = process.platform) {
  const x = path.resolve(a); const y = path.resolve(b);
  return platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * kosmos#9933: the step the Windows supervisor runs before EVERY Grok turn (engine/win32codexsup.js, in its pre-turn
 * chain, so its `!running` check also covers a stop that lands while this runs): say why the list was not made, or
 * make it. Each line is said once per work folder; a line is forgotten once its cause is gone, so a cause that comes
 * back is said again and a long-lived supervisor's log never reads as protected while it is not. Never rejects.
 *
 * Refuses, and says so, when the work folder's .grok is a Grok home (isAGrokHome). Waits about 6 s at most: one bounded
 * stat for the work folder, then one for all the .claude folders together.
 *
 * @param {object} o  { cwd (the agent's work folder), env (the turn's env); seams: homeDir, managed, workdirAnswerMs }
 */
async function grokPluginsStep(o) {
  const w = o || {};
  let lines;
  let read = false;   // whether the Claude settings were read this turn (namePluginsOff says)
  if (!w.cwd) lines = [NOT_NAMED + 'no work folder given'];
  else {
    const answer = await folderAnswers(String(w.cwd), w.workdirAnswerMs || WORKDIR_ANSWER_MS);
    if (answer === 'slow') lines = [NOT_NAMED + 'the work folder did not answer in time'];
    else if (answer === 'no') lines = [NOT_NAMED + 'the work folder is not there'];
    else if (answer === 'file') lines = [NOT_NAMED + 'the work folder is not a folder'];
    else if (isAGrokHome(path.join(String(w.cwd), '.grok'), w)) {
      lines = [NOT_NAMED + "the work folder's .grok is a Grok home, which this never changes"];
    } else {
      const h = await claudeHomesOf(w);
      const r = namePluginsOff(String(w.cwd), { claudeHomes: h.homes, managed: w.managed });
      lines = h.lines.concat(r.lines); read = r.read;
    }
  }
  const key = String(w.cwd || '');
  if (!SAID_PLUGINS.has(key)) SAID_PLUGINS.set(key, new Set());
  const said = SAID_PLUGINS.get(key);
  /* Forget a line whose cause is gone. Only a turn that read the Claude settings can tell: then every earlier line not
     said now is gone (unread files, names left out, a reason the list was not written). A turn that did not read them
     has always said why (no folder, slow, not there), so it forgets nothing. */
  if (read) for (const l of [...said]) if (!lines.includes(l)) said.delete(l);
  for (const line of lines) {
    if (!said.has(line)) { said.add(line); process.stderr.write(line + '\n'); }
  }
}

/* The spawn seam. Tests replace it; nothing else does. Mirrors win32codex.setSpawn. */
let spawnFn = null;
function setSpawn(fn) { spawnFn = typeof fn === 'function' ? fn : null; }
function spawner() { return spawnFn || spawn; }

/**
 * Run one turn and resolve with its result. Never rejects. The surface is
 * win32codex.runCodexTurn's, so the per-turn supervisor drives all three the same way.
 *
 * @param {object} opts
 * @param {'gemini'|'grok'} opts.runner
 * @param {string}   opts.bin         the runner (grok.exe, or Gemini's gemini.cmd launcher)
 * @param {string}   opts.message
 * @param {string}  [opts.sessionId]  the conversation to resume
 * @param {string}  [opts.model]
 * @param {string}  [opts.cwd]
 * @param {object}  [opts.env]        the full child environment (turnEnv)
 * @param {string}  [opts.platform]   seam for runners.spawnTarget
 * @param {string}  [opts.name]       the agent, for its project folders (gemini, #5812)
 * @param {string[]} [opts.includeDirs] seam: those folders, instead of reading projects.json
 * @returns {Promise<{ ok: boolean, response?: string, sessionId: string|null,
 *                     resetSession?: boolean, error?: string, signedOut?: true, quota?: true, because?: string }>}
 *   `signedOut` / `quota` (#5948): this turn failed because the account is not signed in, or is out of
 *   usage (see parseTurn); the supervisor keeps the batch rather than dropping it. `because` is the
 *   vendor's own sentence.
 *   `sessionId` is the conversation the NEXT turn should resume, or null to start fresh.
 */
function runKeyedTurn(opts) {
  return new Promise((resolve) => {
    const o = opts || {};
    const runner = String(o.runner || '');
    const resuming = Boolean(o.sessionId);
    const newSessionId = resuming ? null : (o.newSessionId || crypto.randomUUID());
    let args;
    /* #5812: read at EVERY turn, so a project joined since the last one is already in its workspace.
       A headless turn adds them without a trust question, so no trust file is written; the person's
       DO_NOT_TRUST marks are honoured as on the Mac (geminidirs.turnFolders). */
    let includeDirs = Array.isArray(o.includeDirs) ? o.includeDirs : [];
    if (runner === 'gemini' && !Array.isArray(o.includeDirs) && o.name) {
      try {
        const gd = require('./geminidirs');
        const r = gd.turnFolders(o.name, o.cwd, (o.env && o.env.GEMINI_CLI_HOME) || '', { env: o.env || process.env });
        includeDirs = r.folders;
        /* Each left-out folder is said once per supervisor, as the Mac launch says it, not at every turn. */
        for (const l of r.leftOut) {
          const line = gd.leftOutLine(l);
          if (!SAID_LEFT_OUT.has(line)) { SAID_LEFT_OUT.add(line); process.stderr.write(line + '\n'); }
        }
      }
      catch (e) {
        includeDirs = [];
        const line = '#5812: no project folders for this gemini turn (' + ((e && e.message) || e) + ')';
        if (!SAID_LEFT_OUT.has(line)) { SAID_LEFT_OUT.add(line); process.stderr.write(line + '\n'); }
      }
    }
    try { args = turnArgs(runner, { message: o.message, model: o.model, sessionId: o.sessionId, newSessionId, includeDirs }); }
    catch (e) { return resolve({ ok: false, error: String((e && e.message) || e), sessionId: o.sessionId || null }); }
    const target = runners.spawnTarget(o.bin, o.platform || process.platform);
    let child;
    try {
      child = spawner()(target.file, target.args.concat(args), {
        cwd: o.cwd || process.cwd(),
        env: o.env || process.env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) { return resolve({ ok: false, error: 'spawn: ' + ((e && e.message) || 'unknown'), sessionId: o.sessionId || null }); }
    if (typeof o.onSpawn === 'function') { try { o.onSpawn(child); } catch { /* the caller's problem */ } }
    let out = '';
    let err = '';
    if (child.stdout && typeof child.stdout.on === 'function') child.stdout.on('data', (d) => { out += String(d); });
    if (child.stderr && typeof child.stderr.on === 'function') child.stderr.on('data', (d) => { err += String(d); });
    let settled = false;
    const finish = (r) => { if (!settled) { settled = true; resolve(r); } };
    child.on('error', (e) => finish({ ok: false, error: 'spawn: ' + ((e && e.message) || 'unknown'), sessionId: o.sessionId || null }));
    child.on('close', (code) => {
      /* stdout first, then stderr: gemini prints its error object on stderr when the API refuses. */
      const parsed = parseTurn(runner, out + '\n' + err);
      if (code === 0 && !parsed.error) {
        /* Resume this conversation next time: the id the CLI printed, else the one we named. */
        return finish({ ok: true, response: parsed.response, sessionId: parsed.sessionId || o.sessionId || newSessionId });
      }
      const why = parsed.error || err.trim().split(/\r?\n/).filter((l) => !/^\s+at /.test(l)).slice(-3).join('; ');
      const lost = resuming && LOST_SESSION.test(why + '\n' + err);
      finish({
        ok: false,
        /* A failed FIRST turn keeps no id (its session may be half-made); a failed resume keeps
           its id unless the CLI said that conversation is gone. */
        sessionId: resuming && !lost ? o.sessionId : null,
        resetSession: !resuming || lost,
        response: parsed.response,
        error: `exit ${code}${why ? '; ' + String(why).slice(0, 300) : ''}`,
        ...(parsed.signedOut ? { signedOut: true, because: parsed.because } : {}),
        ...(parsed.quota ? { quota: true, because: parsed.because } : {}),
        /* The plain-text fallback is for a limit printed with NO JSON: never for a turn that answered (it would be replayed)
           or one whose JSON error object parseTurn already read and judged (its fragments are not a sentence). */
        ...(!parsed.signedOut && !parsed.quota && !parsed.response && !parsed.error ? plainQuota(runner, err) : {}),
      });
    });
  });
}

/* The first line of a file, trimmed, or null. Never throws. */
function firstLine(file) {
  try { return String(fs.readFileSync(file, 'utf8')).split(/\r?\n/)[0].trim() || null; } catch { return null; }
}

/* The auth type that means "use GEMINI_API_KEY" (geminisettings.AUTH_TYPE, the Mac's value). */
const KEY_AUTH = 'gemini-api-key';

/* The auth type a gemini settings file chooses, or null (absent, unreadable, or unset). */
function selectedAuth(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    const t = s && s.security && s.security.auth && s.security.auth.selectedType;
    return typeof t === 'string' && t ? t : null;
  } catch { return null; }
}

/* The Kosmos-owned gemini home for an account whose own settings choose a Google login: under
   the board's data, one per account. Null if the data root cannot be named (the turn then runs
   in the account's home and, with NO_BROWSER, fails loudly instead). */
function defaultKeyHome(configDir) {
  try {
    const label = configDir ? path.basename(String(configDir)).replace(/[^A-Za-z0-9._-]/g, '_') : 'default';
    return path.join(require('./store').ROOT, 'gemini-key-home', label);
  } catch { return null; }
}

/* The report bridge a gemini agent's hooks run: create.js's own path (the STABLE supportDir
   copy installSupervisor keeps current), so the key home and the birth write name one file.
   Null if it cannot be named; the turn then runs without hooks, as it did before #4012. */
function defaultBridge() {
  try { return require('./create').geminiBridgePath(); } catch { return null; }
}

/* The report bridge a grok agent's hooks run: create.js's own path, the one its birth write names (grokBridgePath, the
   STABLE supportDir copy). Null inside a test run, and when it cannot be named: the turn then runs on whatever hook file
   is already there. `inTestRun` (a function) is a seam, so a test can reach the production default. */
function defaultGrokBridge(inTestRun) {
  try {
    if ((typeof inTestRun === 'function' ? inTestRun : require('./live-execution').inTestRun)()) return null;
    return require('./create').grokBridgePath();
  } catch { return null; }
}

/* Make <home>/.gemini/settings.json choose the key. Only ever a home Kosmos owns. True when it
   is in place. Never throws.
   🛑 #4012: AND WIRE THE REPORT HOOKS THERE. create.js writes the five report hooks into the
   account's own home at birth, but a turn sent here reads THIS file instead, so without them the
   agent never reported a thing. The home is Kosmos-owned, so the merge is safe; it runs on every
   turn (not only when the pin is first written) so a home pinned before this fix heals, and
   geminisettings.ensurePrepared is idempotent, so an unchanged file is not rewritten. Best
   effort: a hook that cannot be written costs a report, never the turn. */
function pinKeyAuth(home, bridge) {
  const file = path.join(home, '.gemini', 'settings.json');
  if (selectedAuth(file) !== KEY_AUTH) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ security: { auth: { selectedType: KEY_AUTH } } }, null, 2) + '\n');
    } catch { return false; }
  }
  if (bridge) {
    try { require('./geminisettings').ensurePrepared(file, bridge); } catch { /* a missed hook costs a report */ }
  }
  return true;
}

/**
 * The environment for a Gemini or Grok turn, from the one win32launch.childEnv built
 * (token, `kosmos` on PATH, child markers stripped, the account dir in the runner's own
 * variable). Returns a NEW object; never throws; never logs the key. Side effects: a Gemini key
 * account's home may be pinned (pinKeyAuth), and a Grok home gets Kosmos's hook file (kosmos#8348).
 *
 * @param {'gemini'|'grok'} runner
 * @param {object} base        the childEnv result
 * @param {string|null} configDir  the account dir (null: the default account)
 * @param {object} [deps]      seams: { geminiAccounts, grokAccounts, doorDir, homeDir, keyHome,
 *                             bridge (the gemini report bridge path; null: no hooks),
 *                             grokBridge (the grok report bridge path; null: the hook file is left as it is),
 *                             onPinFailed (kosmos#11389: called when a Gemini key home was needed and could not be made) }
 */
function turnEnv(runner, base, configDir, deps) {
  const d = deps || {};
  const env = Object.assign({}, base || {});
  // #5358: names this function reads back by their usual spelling, moved to it from any inherited spelling first.
  // A name read back below by a fixed spelling belongs in this list (engine/win32keyed.test.js scans this file for them).
  for (const n of CANON_READS) envCanon(env, n);
  /* childEnv writes CLAUDE_CONFIG_DIR for any named account, a Claude variable a Gemini or
     Grok agent has no use for (and Grok's claude-compat layer reads), in any spelling (#5358). */
  envDelete(env, 'CLAUDE_CONFIG_DIR');
  /* #4012: every turn here is a whole headless session, so the report bridges must not read its
     SessionStart/SessionEnd as the agent starting and stopping (bin/gemini-report-bridge.js and
     bin/grok-report-bridge.js, reportFor). Only this per-turn path sets it; the Mac pane never does. */
  envSet(env, 'KOSMOS_PER_TURN', '1');
  const doorDir = d.doorDir !== undefined ? d.doorDir : (() => {
    try { return require('./tokendoor').DIR; } catch { return null; }
  })();
  const door = doorDir ? firstLine(path.join(doorDir, KEY_VAR[runner])) : null;
  if (runner === 'gemini') {
    const mod = d.geminiAccounts || require('./geminiaccounts');
    const dir = configDir || mod.defaultDir();
    const key = firstLine(mod.keyFile(dir));
    if (key) envSet(env, 'GEMINI_API_KEY', key);
    else if (door) envSet(env, 'GEMINI_API_KEY', door);
    /* 🛑 AN AGENT GIVEN A KEY USES THE KEY, AND NEVER SITS WAITING ON A GOOGLE LOGIN. gemini
       takes its auth type from settings.json BEFORE it looks at GEMINI_API_KEY, and the
       default account's settings are the person's own ~/.gemini: anyone who once chose
       "Login with Google" in the gemini CLI has selectedType oauth-personal there. MEASURED
       (gemini 0.61.0, this box, 2026-09-26): with that setting and a key in the env, a
       headless turn ignores the key and stops at "Opening authentication page in your
       browser. Do you want to continue? [Y/n]" on a stdin we never write to, with no
       timeout, so the agent looks alive and never answers. For an agent WITH a key:
         - a settings file that chose something else sends this agent to a home of Kosmos's
           own that pins the key. The person's file is never edited (geminisettings.js's
           never-clobber rule). A system or workspace settings file cannot do this: gemini
           ignores a system file a user can write, and takes no auth from a workspace (both
           measured).
         - NO_BROWSER, so a path we did not foresee exits at once (41, "Manual authorization
           is required ...") instead of waiting on that prompt.
       An agent with NO key is left exactly as it was: the person's own Google login in the
       gemini CLI stays theirs to use. */
    if (env.GEMINI_API_KEY) {
      envSet(env, 'NO_BROWSER', 'true');
      const home = env.GEMINI_CLI_HOME || d.homeDir || os.homedir();
      const chosen = selectedAuth(path.join(home, '.gemini', 'settings.json'));
      if (chosen && chosen !== KEY_AUTH) {
        const keyHome = d.keyHome !== undefined ? d.keyHome : defaultKeyHome(configDir);
        const bridge = d.bridge !== undefined ? d.bridge : defaultBridge();
        if (keyHome && pinKeyAuth(keyHome, bridge)) envSet(env, 'GEMINI_CLI_HOME', keyHome);
        /* kosmos#11389: said to the caller, so a supervisor rebuilding this every turn can tell a key home that could not
           be made this time from a home that moved for a reason (a key that came or went, the person's own settings). */
        else if (typeof d.onPinFailed === 'function') { try { d.onPinFailed(); } catch { /* a report is never worth the turn */ } }
      }
    }
    return env;
  }
  if (runner === 'grok') {
    const mod = d.grokAccounts || require('./grokaccounts');
    const dir = configDir || mod.defaultDir();
    /* The Mac exports the default account's dir as GROK_HOME too, so the dir judged here is
       the dir grok reads. */
    envSet(env, 'GROK_HOME', String(dir));
    /* kosmos#8348: put Kosmos's own hook file back in that home. win32codexsup calls turnEnv when a Windows agent's
       supervisor starts and again before every turn (kosmos#11389, so a key put back is read), the Windows half of
       what the Mac supervisor does before every launch (#7976). create.js writes it once, at birth, so a grok agent
       born before the edit hook existed on Windows never got it, and a wiped home lost every report. ensurePrepared
       owns that one file and is idempotent by content, so an unchanged file is not rewritten. Best effort: a hook
       that cannot be written costs a report, never the turn, and its reason goes to stderr (the agent's log) once
       per home and reason in this process, not once per turn (kosmos#11389). Inside a test run the default writes
       nothing (the bridge seam is null). For the default account the home is grokaccounts.defaultDir(), the
       person's own ~/.grok, as for the birth write. */
    const grokBridge = d.grokBridge !== undefined ? d.grokBridge : defaultGrokBridge();
    if (grokBridge) {
      let r = null;
      try { r = require('./groksettings').ensurePrepared(path.join(String(dir), 'hooks', 'kosmos-report-bridge.json'), grokBridge); } catch { r = { prepared: false, because: 'the hook file could not be written' }; }
      if (r && r.prepared === false && r.because) {
        const said = String(dir) + '\n' + r.because;
        if (!SAID_HOOKS.has(said)) {
          SAID_HOOKS.add(said);
          process.stderr.write('kosmos#8348: the Grok report and edit hooks were not set up: ' + r.because + '\n');
        }
      } else if (r && r.prepared !== false) {
        // Set up now, so a failure that comes back later is said again.
        for (const s of SAID_HOOKS) if (s.startsWith(String(dir) + '\n')) SAID_HOOKS.delete(s);
      }
    }
    /* Run only its own hooks and AGENTS.md, not the person's Claude Code or Cursor setup (#4426,
       #4446, agent-supervisor.sh). kosmos#10222: and every other cell grok's binary names, plus no subagents (a file in
       the person's ~/.claude/agents is otherwise sent with every request), exactly as the Mac launch: the same objects
       from engine/grokcompat.js, so these SETTINGS cannot drift between the platforms. (Claude plugins are not a
       setting: the Windows step for them is kosmos#9933, pull request #10359.) */
    for (const [k, v] of Object.entries(GROK_TURN_SETTINGS)) envSet(env, k, v);
    let kind = null;
    try { const who = mod.identityOf(dir); kind = who ? who.authMode : null; } catch { kind = null; }
    if (kind === 'subscription') { envDelete(env, 'XAI_API_KEY'); return env; }
    const key = firstLine(mod.keyFile(dir));
    if (key) envSet(env, 'XAI_API_KEY', key);
    else if (door) envSet(env, 'XAI_API_KEY', door);
    return env;
  }
  return env;
}

module.exports = {
  CANON_READS,
  KEYED_RUNNERS, DEFAULT_MODEL, KEY_VAR, GROK_COMPAT_OFF, isKeyedRunner,
  turnArgs, parseTurn, runKeyedTurn, turnEnv, setSpawn, defaultGrokBridge, grokPluginsStep,
  GROK_SIGNED_OUT, GEMINI_SIGNED_OUT, GROK_QUOTA, GEMINI_QUOTA, heldSentence, heldKindOf,
};
