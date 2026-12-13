'use strict';

/**
 * The kosmos command as THIS machine can actually run it.
 *
 * ⚠️ Bare `kosmos` was a lie on every stock install: the installer links
 * the CLI into ~/.local/bin, which is not on a default macOS PATH, so the
 * taught command failed with "command not found" in every agent's shell --
 * silently, because the engine is never reached and no refusal row can
 * exist (2026-08-18, Josh's machine; the person hit the identical wall in
 * their own terminal minutes earlier).
 *
 * Layouts, probed rather than assumed, most specific first:
 *   installed   this file lives at $KOSMOS_HOME/app/engine; the CLI is
 *               $KOSMOS_HOME/bin/kosmos (stable across updates -- an
 *               update swaps app/, not bin/).
 *   source      this file lives at <repo>/engine; the CLI is
 *               <repo>/install/kosmos.
 * Neither provable: fall back to bare `kosmos` rather than inventing a
 * path we did not verify. `probeRoot` exists for tests.
 */

const fs = require('node:fs');
const path = require('node:path');

function kosmosCli(probeRoot) {
  // On a source checkout this resolves to the repo's PARENT, so the
  // installed probe can only false-positive if that parent coincidentally
  // holds BOTH bin/kosmos and app/server.js -- accepted: the conjunction
  // is the guard, and the source arm below wins on every real checkout
  // only because this arm correctly fails first.
  const installedHome = probeRoot || path.resolve(__dirname, '..', '..');
  if (fs.existsSync(path.join(installedHome, 'bin', 'kosmos'))
   && fs.existsSync(path.join(installedHome, 'app', 'server.js'))) {
    return path.join(installedHome, 'bin', 'kosmos');
  }
  const sourceRoot = probeRoot || path.resolve(__dirname, '..');
  const sourceCli = path.join(sourceRoot, 'install', 'kosmos');
  if (fs.existsSync(sourceCli)) return sourceCli;
  return 'kosmos';
}

/** The taught form: double-quoted only when the path carries whitespace,
    because the agent pastes this line into a shell. A path carrying a
    character that double quotes cannot neutralize (quote, dollar,
    backtick, backslash) falls back to the bare word: a command that may
    not resolve beats teaching a line that expands or executes inside the
    agent's shell. Modeled on the class the installer refuses for
    KOSMOS_HOME, widened for an interactive teaching surface (!, CR, the
    marker strings), and degraded instead of refused because a teaching
    surface has no one to refuse to. */
function kosmosCliShown(probeRoot) {
  /* kosmos#11005: a test may fix the taught path (seams.shown), so a brief built on any computer names the same command;
     otherwise Windows (a path with backslashes, taught as the bare word) and a Mac or Linux checkout differ in length. */
  if (probeRoot === undefined && typeof seams.shown === 'string') return seams.shown;
  const cli = kosmosCli(probeRoot);
  // Newlines are in the class too: a quoted path with a linebreak would
  // put a literal newline (and whatever follows it) inside the managed
  // block, which no other sanitizer ever sees. Marker strings likewise.
  if (/["$`\\\n\r!]/.test(cli) || cli.includes('<!--') || cli.includes('-->')) return 'kosmos';
  // Quote on ANYTHING outside a conservative allowlist, not just
  // whitespace: & ; | < > ( ) * ? [ # ~ are shell-significant bare but
  // neutralized by double quotes -- an unquoted R&D path taught a
  // backgrounded half-command, the exact class the comment above
  // promises never to teach.
  return /[^A-Za-z0-9._/-]/.test(cli) ? '"' + cli + '"' : cli;
}

/* kosmos#10451: the command for ONE agent. The bare `kosmos` where everything that agent can run under that name is
   this same file, so a person's permission rule for the bare word matches; the full path everywhere else, since a bare
   word that runs another program (or nothing) is the worse failure.

   What an agent's shell searches, and how each part is checked:
     its job file's PATH   launchd starts the agent's supervisor with the PATH in the agent's job file, and the pane
                           gets it (its absolute entries: bin/agent-supervisor.sh abs_path_only). Read from the file
                           and walked here, with no shell: a runner that runs `bash -c` sees only this.
     a tmux folder         the supervisor may put Homebrew's tmux folder first (its tmux repick), so those two folders
                           may not hold a different kosmos either.
     the person's profile  Claude Code reads the person's .zshrc (aliases and functions too), Codex a login shell. So an
                           interactive login shell is started with the job file's PATH, and says what `command -v kosmos`
                           finds and what its PATH became. An alias, a function, a different file, or an empty or
                           relative entry (the folder the agent is in, which may be a cloned repo) keeps the full path.
   Every kosmos found must be this same file, by real path, and at least one must be found in the job file's PATH.
   ASSUMED, not measured per pane: that the pane's PATH is the job file's (agent-supervisor.sh passes its absolute
   entries, may put a tmux folder first, which is checked, and adds ~/.bun/bin last, after any match). A pane whose
   tmux server was started by another client could differ; the shell check covers what the profile adds.

   The shell is asked in the background, in its own process group with its own timer (LOOKUP_MS), stdin closed, and its
   answer cached per PATH for REFRESH_MS: a teaching line never waits on it. Until the first answer the full path is
   taught. A lookup that fails or times out keeps the last answer instead of flipping it. Answers are kept in a small
   file (ANSWERS_FILE under the data root) so a board that starts again teaches what it last knew while it asks again,
   instead of the full path for a few seconds and then the bare word (each flip rewrites every agent's file). Only on a Mac, only for the
   installed CLI (a source checkout keeps its path), and never as a real shell under a test run.

   Known limit: the shell is asked from the home folder, with the board's environment and no terminal. A profile hook that
   changes PATH only inside a certain folder (direnv, mise, a chpwd hook) or only in a terminal is not seen, so a
   `kosmos` such a hook puts first in an agent's project folder would not be noticed. Asking costs a run of the person's
   profile, so it is asked rarely (REFRESH_MS), with KOSMOS_PROFILE_PROBE=1 set so a profile can skip slow or prompting
   steps (a profile that opens a keychain or a protected folder may still raise a macOS dialog); the job-file PATH and
   the folders the shell's PATH named are walked again on every call, since a kosmos can appear there later.
   Only zsh is asked: Claude Code reads .zshrc, which `zsh -i -l` reads too, while `bash -i -l` skips .bashrc (where an
   alias or a PATH line may live), so for any other shell the full path is kept. */
const LOOKUP_MS = 5000;
const REFRESH_MS = 6 * 60 * 60 * 1000;   // a profile seldom changes, and each ask runs it
// A lookup that failed is asked again sooner, backing off (each ask runs the person's profile, which may show a dialog).
const BACKOFF_MS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000];
// A safe answer survives failed asks this long after it was last confirmed: one missed refresh is a slow profile, two
// is a profile that no longer answers, and the bare word is withdrawn.
const KEEP_MS = 2 * REFRESH_MS;
const withdrawnListeners = [];
const lastShown = new Map();   // session name -> the spelling last returned for it
const EXIT_GRACE_MS = 200;                // after the shell exits, its output is read this long before it is used
const MARK = '@@kosmos-cli-10451@@';
const TMUX_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
function tmuxDirs() { return seams.tmuxDirs || TMUX_DIRS; }
const shellAnswers = new Map();   // job PATH -> { real, same, at }
const asking = new Set();
let seams = {};                   // tests: { platform, cli, plist(sessionName), lookup(jobPath, done), answersFile, shell, lookupMs, tmuxDirs, shown }
const ANSWERS_FILE = 'cli-bare-10451.json';
let answersLoaded = false;

/* Where the answers are kept, or null (a test run without a file of its own keeps none). */
function answersPath() {
  if (seams.answersFile !== undefined) return seams.answersFile;
  if (process.env.NODE_TEST_CONTEXT || process.env.KOSMOS_TEST_RUN) return null;
  try { return path.join(require('./store').ROOT, ANSWERS_FILE); } catch { return null; }
}

function loadAnswers() {
  if (answersLoaded) return;
  answersLoaded = true;
  const file = answersPath();
  if (!file) return;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [jobPath, a] of Object.entries(saved || {})) {
      // Kept as what was last known, with its times, so a fresh answer is not asked again at once.
      if (a && typeof a.real === 'string' && typeof a.same === 'boolean' && Array.isArray(a.entries) && a.entries.every((e) => typeof e === 'string')) {
        // Its time is kept, so a process that starts while the answer is fresh does not run the profile again.
        const at = Number.isFinite(a.at) && a.at <= Date.now() ? a.at : 0;
        const okAt = Number.isFinite(a.okAt) && a.okAt <= at ? a.okAt : at;
        const fails = Number.isInteger(a.fails) && a.fails > 0 ? a.fails : 0;
        const profile = typeof a.profile === 'string' ? a.profile : '';
        const okProfile = typeof a.okProfile === 'string' ? a.okProfile : '';
        shellAnswers.set(jobPath, { real: a.real, same: a.same, entries: a.entries, at, okAt, fails, profile, okProfile });
      }
    }
  } catch { /* none yet, or unreadable: start from nothing */ }
}

function saveAnswers() {
  const file = answersPath();
  if (!file) return;
  const out = {};
  for (const [jobPath, a] of shellAnswers) out[jobPath] = { real: a.real, same: a.same, entries: a.entries || [], at: a.at, okAt: a.okAt, fails: a.fails || 0, profile: a.profile || '', okProfile: a.okProfile || '' };
  // Flushed temp-then-rename (kosmos#8718): a crash never leaves the answers empty, only old.
  try { require('./securewrite').writeSecret(file, JSON.stringify(out), 0o600); } catch { /* kept in memory; asked again next start */ }
}

function loginShell() {
  if (seams.shell) return seams.shell;
  const fromEnv = process.env.SHELL;
  if (fromEnv && path.isAbsolute(fromEnv)) return fromEnv;
  try { const s = require('node:os').userInfo().shell; if (s && path.isAbsolute(s)) return s; } catch { /* none recorded */ }
  return '/bin/zsh';
}

/* The PATH in an agent's launchd job file, or null. */
function agentJobPath(sessionName) {
  let text = null;
  try {
    if (seams.plist) text = seams.plist(sessionName);
    else {
      const create = require('./create');
      const file = create.plistPath(sessionName);
      create.refuseRealLaunchReadUnderTest(file);   // kosmos#10167: a test never reads this Mac's real job files
      text = fs.readFileSync(file, 'utf8');
    }
  } catch { text = null; }
  if (typeof text !== 'string') return null;
  const m = /<key>PATH<\/key>\s*<string>([^<]*)<\/string>/.exec(text);
  if (!m) return null;
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/* Every executable `kosmos` in these folders, as real paths. */
function kosmosesIn(dirs) {
  const out = [];
  for (const d of dirs) {
    const f = path.join(d, 'kosmos');
    try {
      const st = fs.statSync(f);
      if (st.isFile() && (st.mode & 0o111)) out.push(fs.realpathSync(f));
    } catch { /* none here */ }
  }
  return out;
}

/* What the shell printed after the marker: the lookup's answer and its PATH, or null. A profile may print first. */
function shellAnswer(stdout) {
  const s = String(stdout || '');
  const at = s.lastIndexOf(MARK + '\n');
  if (at < 0) return null;
  const rest = s.slice(at + MARK.length + 1).split('\n');
  if (rest.length < 2) return null;
  return { found: rest[0], pathValue: rest[1] };
}

/* True when the shell found this same file and every kosmos on its PATH is this file, with no empty or relative entry. */
function shellSaysSame(answer, real) {
  if (!answer || !path.isAbsolute(answer.found)) return false;
  let found;
  try { found = fs.realpathSync(answer.found); } catch { return false; }
  if (found !== real) return false;
  const entries = String(answer.pathValue).split(path.delimiter);
  if (entries.some((e) => !path.isAbsolute(e))) return false;
  return kosmosesIn(entries).every((f) => f === real);
}

function shellEntries(answer) {
  return answer ? String(answer.pathValue).split(path.delimiter).filter((e) => path.isAbsolute(e)) : [];
}

function askShell(jobPath, done) {
  if (seams.lookup) return seams.lookup(jobPath, done);
  // A test run never starts the person's shell; a test that means to run a stand-in shell names it (seams.shell).
  if (!seams.shell && (process.env.NODE_TEST_CONTEXT || process.env.KOSMOS_TEST_RUN)) return done(new Error('test run'), '');
  const { spawn } = require('node:child_process');
  let out = '';
  let finished = false;
  let child = null;
  const killGroup = () => { try { if (child && child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
  let exited = false;
  const finish = (err) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (!exited) killGroup();   // once: after the exit it was killed already, and its id may since be another's
    try { done(err, out); } catch { /* a caller's throw must never reach a child-process event */ }
  };
  // Kept referenced (not unref'd) while the lookup runs, so a short-lived process waits for the bound and kills the
  // shell instead of leaving it running behind it.
  const timer = setTimeout(() => finish(new Error('timed out')), seams.lookupMs || LOOKUP_MS);
  try {
    child = spawn(loginShell(), ['-i', '-l', '-c', "printf '\\n%s\\n%s\\n%s\\n' '" + MARK + "' \"$(command -v kosmos)\" \"$PATH\""],
      // The board's own environment, as any shell the board starts gets; only PATH is the agent's.
      { env: { ...process.env, PATH: jobPath, KOSMOS_PROFILE_PROBE: '1' }, cwd: require('node:os').homedir(), stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  } catch (e) { return finish(e); }
  child.stdout.on('data', (b) => { if (out.length < 64 * 1024) out += b; });
  child.stdout.on('error', () => { /* the answer is read as whatever arrived */ });
  if (child.stdout.unref) child.stdout.unref();
  child.on('error', (e) => finish(e));
  // A daemon the profile started may hold the pipe open, even from its own session where the group kill cannot reach
  // it: so the answer is used a moment after the shell exits, whether or not 'close' has come.
  child.on('exit', (code) => {
    killGroup();
    exited = true;
    if (code !== 0) return finish(new Error('exit ' + code));
    const grace = setTimeout(() => finish(null), EXIT_GRACE_MS);
    if (grace.unref) grace.unref();
  });
  child.on('close', () => finish(null));
  child.unref();
}

/* When the next ask is due: REFRESH_MS after an answer, sooner (backing off) after a failure. */
function dueAfter(had) {
  return had.fails && had.fails <= BACKOFF_MS.length ? BACKOFF_MS[had.fails - 1] : REFRESH_MS;
}

/* The files zsh reads at an interactive login, by size and time: an answer holds only for the profile it was asked
   under, so an alias added to .zshrc is seen at the next line built, not hours later. A few stats per call. */
function profileStamp() {
  if (seams.profileStamp) return String(seams.profileStamp());
  const home = process.env.ZDOTDIR || require('node:os').homedir();
  // /etc/paths and /etc/paths.d feed path_helper in /etc/zprofile. Files a profile sources on its own are not seen
  // here; a change in one waits for the refresh (REFRESH_MS), and the folders the answer named are walked on every call.
  const files = ['.zshenv', '.zprofile', '.zshrc', '.zlogin'].map((n) => path.join(home, n))
    .concat(['/etc/zshenv', '/etc/zprofile', '/etc/zshrc', '/etc/zlogin', '/etc/paths', '/etc/paths.d']);
  return files.map((f) => { try { const st = fs.statSync(f); return st.size + '@' + st.mtimeMs; } catch { return '-'; } }).join('|');
}

function shellSays(jobPath, real) {
  loadAnswers();
  const now = Date.now();
  const had = shellAnswers.get(jobPath);
  const profile = profileStamp();
  if ((!had || now - had.at >= dueAfter(had) || had.real !== real || had.profile !== profile) && !asking.has(jobPath)) {
    asking.add(jobPath);
    try {
      askShell(jobPath, (err, stdout) => {
        asking.delete(jobPath);
        const answer = err ? null : shellAnswer(stdout);
        const prev = shellAnswers.get(jobPath);
        const at = Date.now();
        const kept = Boolean(prev && prev.real === real);
        let next;
        if (answer) {
          next = { real, same: shellSaysSame(answer, real), entries: shellEntries(answer), at, okAt: at, fails: 0, profile, okProfile: profile };
        } else {
          // No answer: keep what was known (a slow profile must not flip the spelling back and forth), but a safe answer
          // nobody has confirmed for KEEP_MS is not kept: a profile that stopped answering no longer vouches for it.
          const okAt = kept ? prev.okAt || prev.at : 0;
          const same = kept && prev.same && at - okAt < KEEP_MS;
          // profile: asked under this one (the backoff holds); okProfile: the one the kept answer was given under, so a
          // failed ask under a changed profile vouches for nothing.
          next = { real, same, entries: (kept && prev.entries) || [], at, okAt, fails: ((kept && prev.fails) || 0) + 1, profile, okProfile: (kept && prev.okProfile) || '' };
        }
        shellAnswers.set(jobPath, next);
        saveAnswers();
        // The bare word stopped being safe for whoever runs with this PATH: their files must be rewritten now, not at
        // the next unrelated sync (the board listens: onBareWithdrawn).
        if (prev && prev.same && !next.same) tellWithdrawn(jobPath);
      });
    } catch { asking.delete(jobPath); }
  }
  const got = shellAnswers.get(jobPath);
  if (!got || got.real !== real || !got.same) return false;
  // Read time too: a kept safe answer past KEEP_MS (a board that was off for days) is not used while it is asked again.
  if (!(Date.now() - (got.okAt || got.at || 0) < KEEP_MS)) return false;
  // And only under the profile it was answered for: an edited profile is asked again at once, and the kept answer
  // holds only while that ask runs (LOOKUP_MS at most), so an edit does not flip every agent and back; an ask that
  // fails under the new profile keeps the path.
  if (got.okProfile !== profile && !asking.has(jobPath)) return false;
  // The folders the shell's PATH named, walked again now: a kosmos put in one since the answer keeps the full path.
  return kosmosesIn(got.entries || []).every((f) => f === real);
}

/** The kosmos command as one agent should be taught it: `kosmos` where everything that agent can run under that name
    is this same file, otherwise kosmosCliShown(). */
function kosmosCliShownFor(sessionName) {
  const said = shownFor(sessionName);
  // Every way the bare word stops being safe ends here (a kosmos in a folder, a changed job file, an expired or
  // profile-changed answer), not only a finished lookup: the board is told the first time an agent's line goes back.
  if (sessionName) {
    const key = String(sessionName);
    if (lastShown.get(key) === 'kosmos' && said !== 'kosmos') tellWithdrawn(key);
    lastShown.set(key, said);
  }
  return said;
}

function shownFor(sessionName) {
  const shown = kosmosCliShown();
  if (!sessionName || (seams.platform || process.platform) !== 'darwin') return shown;
  const cli = seams.cli || (seams.installed !== undefined ? seams.installed : installedKosmosCli());
  if (!cli || (!seams.cli && cli !== kosmosCli())) return shown;
  let real;
  try { real = fs.realpathSync(cli); } catch { return shown; }
  // Only zsh is asked (see above); a stood-in lookup (seams.lookup) stands in for a zsh answer.
  if (!seams.lookup && path.basename(loginShell()) !== 'zsh') return shown;
  const jobPath = agentJobPath(String(sessionName));
  if (!jobPath) return shown;
  const inJob = kosmosesIn(jobPath.split(path.delimiter).filter((e) => path.isAbsolute(e)));
  if (!inJob.length || !inJob.concat(kosmosesIn(tmuxDirs())).every((f) => f === real)) return shown;
  return shellSays(jobPath, real) ? 'kosmos' : shown;
}

/* The argument says where it was seen (a job PATH from a lookup, or an agent's name from a line built): for logs only,
   since the board rewrites every agent that needs it whichever it is. */
function tellWithdrawn(where) {
  for (const fn of withdrawnListeners.slice()) {
    setImmediate(() => { try { fn(where); } catch { /* a listener's failure is its own */ } });
  }
}

/** kosmos#10451: call `fn` when the bare word stops being safe for some agent, so its instructions are rewritten at once.
    Returns a function that removes it. */
function onBareWithdrawn(fn) {
  if (typeof fn !== 'function') return () => {};
  withdrawnListeners.push(fn);
  return () => { const i = withdrawnListeners.indexOf(fn); if (i >= 0) withdrawnListeners.splice(i, 1); };
}

/** Tests only: stand in parts of the machine, and forget every answer. */
function _bareForTest(s) { seams = s || {}; lastShown.clear(); shellAnswers.clear(); asking.clear(); answersLoaded = false; }

/**
 * The INSTALLED kosmos CLI path, or null. Unlike kosmosCli() this NEVER falls
 * back to the source CLI or the bare word: it returns a path only when the
 * installed layout is positively present ($KOSMOS_HOME/bin/kosmos AND
 * $KOSMOS_HOME/app/server.js both exist -- the same conjunction kosmosCli's
 * installed arm uses). #2454: engine/boardrestart gates its `kosmos restart`
 * self-restart on this, so a from-source `node server.js` board (which a stop
 * would never bring back) is NEVER restarted -- it resolves to null here and
 * falls through to the manual-restart banner.
 *
 * 📌 #570: ON A WINDOWS BUNDLE THIS IS NOT null, and nothing there may read it as
 * "a restart is available". The zip now ships `bin\kosmos` (the AGENT's command,
 * tools/windows/kosmos.sh, beside kosmos.ps1 and kosmos-cli.js) next to
 * `app\server.js`, so the installed layout matches -- but that command has no
 * board verbs. `engine/boardrestart.js` never reaches this on win32 (it asks
 * engine/win32board.js whether the board's logon task started this board). And
 * the TAUGHT form stays the bare `kosmos` via `kosmosCliShown`, because the path
 * carries backslashes; the agent's supervisor puts `bin\` on its PATH instead
 * (engine/win32launch.js agentCliDir), see WINDOWS-ROADMAP.md BLOCKER 5.
 */
function installedKosmosCli(probeRoot) {
  const installedHome = probeRoot || path.resolve(__dirname, '..', '..');
  const cli = path.join(installedHome, 'bin', 'kosmos');
  if (fs.existsSync(cli) && fs.existsSync(path.join(installedHome, 'app', 'server.js'))) return cli;
  return null;
}

module.exports = { kosmosCli, kosmosCliShown, kosmosCliShownFor, onBareWithdrawn, installedKosmosCli, _bareForTest };
