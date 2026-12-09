'use strict';
/**
 * kosmos#10228: the keychain wall, slice 1. A per-agent setting, OFF for everyone until the person lists an agent.
 *
 * WHY. A provider tool that Kosmos starts runs as the person, so it can run `/usr/bin/security` and read every
 * login keychain entry that was saved through that tool: on the Mac this was measured on, 324 of 404 entries, each
 * Claude sign-in among them, with no dialog (the card has the table). A listed agent's tool is started inside a
 * macOS sandbox that refuses the person's Keychains folder (`~/Library/Keychains`, where the login keychain is),
 * so that read returns nothing. Only that folder: the computer's own System keychain and a keychain file a person
 * keeps somewhere else are outside it.
 *
 * WHICH TOOLS. Codex and Grok (their sign-ins are files in their home folders), the Gemini CLI (slice 2a), and
 * Antigravity with a home of its own (slice 2c, below).
 * Kosmos hands a Gemini agent an API key in its environment when the person gave Kosmos one, but the tool's own settings
 * are kept as the person left them (engine/geminisettings.js never overwrites a chosen sign-in type), so a Gemini
 * agent can still be signed in some other way, with a key or sign-in the tool keeps in the keychain; behind the wall
 * that cannot be read, and the agent's log says so when the wall is on. Measured 2026-12-06 on Gemini CLI 0.72.0
 * with a made-up key, one headless turn under the real home folder: outside the wall and behind it the tool started,
 * read its settings and got the same "API key not valid" from the API. Not measured: a real answer with a real key
 * behind the wall, and a pane started by the supervisor. With the Gemini CLI's own sandbox-exec sandbox on, the tool
 * does not start behind the wall at all (measured, exit code 71); its docker sandbox is unmeasured either way. With
 * either on, the wall is not used (geminiSandboxOn). A tool that
 * needs the keychain to sign in (Antigravity) would lose its sign-in behind this wall alone, so a listed Antigravity
 * agent first gets a home and keychain of its own (ownHomeFor, slice 2), and then (slice 2c) is put behind the wall
 * with that one home given back: measured 2026-12-09 with stand-ins, behind it the own keychain is the default, reads
 * unlocked, and a secret saved to it is found again, while the person's Keychains folder and every other agent's home
 * are refused. Every walled agent is refused the agents' own homes under the store its own world uses (the
 * AGENT_HOMES rule); another world's agent-homes (a test board's own store) is not refused to it. NOT measured: a signed-in
 * Antigravity turn behind the wall (no real sign-in is used, Ruling 3 on the card), nor whether it keeps that sign-in
 * in the file keychain this redirects rather than one the system keeps for the account.
 * Read from the Gemini CLI 0.72.0 bundle, not measured: the key it saves itself and its Google sign-in are kept in
 * the keychain (services "gemini-cli-api-key" and "gemini-cli-oauth"), and a GEMINI_API_KEY in its environment is
 * used before the saved key. Connector (MCP) sign-ins are a file in its home unless
 * GEMINI_FORCE_ENCRYPTED_FILE_STORAGE=true, and then they go to the keychain too. Not measured: whether Codex keeps
 * connector sign-ins in the keychain; if it does, a listed Codex agent loses them.
 *
 * WHAT IT COSTS A LISTED AGENT, measured. (1) git over https to a private repo stops working where the password
 * comes from the keychain, and so does anything else that asks the keychain. (2) No program that runs with another
 * account's rights (setuid) starts inside this wall: `ps` and `top` are refused ("Operation not permitted";
 * measured, and the same with a profile that denies nothing), and by the same rule `sudo`, `su`, `crontab` and
 * `at`. An agent that lists processes cannot. (3) A
 * sandbox cannot be started inside a sandbox, so a tool that sandboxes its own commands may refuse to run them
 * here. Reading and writing files, git on a local repo, https requests and a Playwright browser all worked. These
 * costs are why the setting is off by default.
 *
 * OTHER PROCESSES' ENVIRONMENTS (found by Mona Lisa's review of her own launcher, 2026-12-06; this slice shipped
 * its first reviews without it). With only the folder rule, a walled program could still read the arguments and the
 * ENVIRONMENT of any other process of the person with one system call (sysctl kern.procargs2: the raw call, not
 * `ps`), and other processes' environments hold tokens. The profile refuses that. What each rule does, measured on
 * macOS 27.0.1 (2026-12-07, a reader in the SAME process group as its target and one in its own group, each with one
 * rule taken out): the `kern.procargs2` sysctl rule is the one that refuses the read (without it the read succeeds
 * in both groups); the untargeted `(deny process-info*)` is what makes the refusal hold in the same group too
 * (without it, a reader in its target's group reads the environment); `(deny process-info* (target others))`
 * changes nothing measured WHILE the untargeted rule is there, and is kept as defence: in the old two-rule profile it
 * was the rule that closed the cross-group read, so if the untargeted rule is ever dropped it holds that again. (An earlier note said the rules refused only across process
 * groups and only together; that was measured on a profile without the untargeted rule, and is no longer true.)
 * STILL READABLE from inside the wall: the tool's own processes (they run in the same sandbox, which the last rule
 * allows); the NAMES and ids of all processes (`pgrep` lists them); and the environment of an Apple system program
 * was never returned to anyone. A walled process can still signal the person's other processes.
 *
 * LAUNCHD'S JOB LIST (Mona Lisa again, the same day). launchd answered any process with the arguments of every job
 * it manages (637 jobs on the Mac this was measured on, 428 with arguments; no environments on that call). Behind
 * the four process-information rules it refuses. Measured by hand with her probe, and pinned by a test (the same
 * question asked from the system Python, so no compiler). Behind the four rules Node, Python, git, Codex, Grok and the
 * Gemini CLI START, and a walled process lists its own open files. NOT measured behind the four rules: a whole Codex
 * or Grok turn, and a Playwright browser (the Playwright run above was behind the folder rule alone). A walled
 * process reads its own child's environment (measured 2026-12-07: a walled perl read its node child's marker through
 * kern.procargs2, as with no wall). Not probed: the newer
 * launchd interface that `launchctl print` uses, which can show a job's environment.
 *
 * WHAT IT DOES NOT DO. It refuses the read to the tool and to every command the tool starts. It does not stop a
 * process that asks a helper OUTSIDE the wall to do the read for it (measured: `tmux run-shell` from inside the
 * wall still read the entry, because the tmux server is outside). The same holds for a file: a walled tool cannot
 * hard-link another agent's keychain into a folder it may read (measured: refused), but a process outside the wall
 * can, and the walled tool then reads it (measured). So this is a wall against a tool's own habits
 * and an agent's ordinary commands, not against an agent that sets out to go round it. Do not describe it as more.
 * Besides the Keychains folder it refuses the FILES of the system's log store and power log (kosmos#10260). The
 * live log stream is a system service the profile does not refuse: `log stream` and `log show` stop behind any
 * sandbox by their own check, and a program that asks that service directly was not measured.
 * It is a wall against READING. It does not stop a walled tool from interfering with the person's background jobs,
 * the programs the computer keeps running for them (an unwalled tool can do the same). Never promise that a walled
 * tool cannot disturb other programs.
 *
 * WHERE THE SETTING LIVES. `<store root>/agent-keychain-wall.json`, `{ "agents": ["<roster name>", ...] }`, matched
 * exactly (the name as the roster has it: the session's name without a `-discord` ending or a world's suffix; a
 * different case or a display name does not match, and nothing says so), in the store root the agent's own world
 * uses, beside the token-only list it is modelled on (sendertoken.tokenOnlyFor). For the wall, no file, an
 * unreadable file or a wrong shape all read as nobody listed: the wall only ever narrows an agent, so failing toward
 * off is failing toward what every agent does today. A file that is THERE and cannot be read as a list of names (a
 * stray comma, an entry that is not a name) is said in the log of every Codex, Grok, Gemini and Antigravity agent at
 * its start, because the person who wrote it meant somebody. For an Antigravity agent's home of its own (ownHomeFor)
 * it is the other way round: a damaged file that mentions the agent's name stops it, since off would be your home.
 * The supervisor asks at every launch, so a change takes effect at the agent's next start and needs no plist
 * rewrite.
 */
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const path = require('path');
const store = require('./store');

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
/* The system's log folders the profile refuses (kosmos#10260; see the rule below). The rule is built from this list,
   so the profile and the test that pins it read one copy. */
const LOG_FOLDERS = ['/private/var/db/diagnostics', '/private/var/db/powerlog'];
/* Everything allowed except what the rules below refuse: the Keychains folder, other processes' environments and
   job lists, and the log folders above. The Keychains folder is a parameter, never spliced into the text, as
   engine/pdfpages.js does: a path with a quote or a parenthesis in it cannot change the profile. */
const PROFILE = '(version 1)(allow default)(deny file-read* file-write* (subpath (param "KEYCHAINS")))'
  /* kosmos#10228 slice 2c: the agents' own homes (ownHomeDir), each with an empty-password keychain an agy agent's
     sign-in is kept in. Refused to every walled agent, so a walled tool cannot open another agent's keychain by its
     path. An agy agent's own wall gives its own home back after this rule (OWN_HOME_RULE): a later rule wins. */
  + '(deny file-read* file-write* (subpath (param "AGENT_HOMES")))'
  /* Other processes' environments: this sysctl rule, in the PREFIX form with its trailing dot (the plain name does
     nothing; Mona Lisa's closed launcher, review round 7). On the shipped profile (measured 2026-12-07) it is the rule
     that refuses the read; the untargeted process-information rule below holds the refusal in the reader's own
     process group; the rule aimed at others is redundant while that untargeted rule is there (see the module). */
  + '(deny sysctl-read (sysctl-name-prefix "kern.procargs2."))'
  /* Four process-information rules, in Mona Lisa's order (her review round 8). The first, with no target, is what
     makes launchd refuse the walled tool the ARGUMENTS of every job it manages (an old call over the port every
     process is born with; no other rule reaches it). The next three give back what a tool needs of itself: the list
     of process ids, and everything about processes inside the same wall. */
  + '(deny process-info*)'
  + '(allow process-info-listpids)'
  + '(deny process-info* (target others))'
  + '(allow process-info* (target same-sandbox))'
  /* kosmos#10260: the system's own log store and the power log, plain files outside the Keychains folder. The log
     store (diagnostics, root:admin 0750) holds what every process on the computer logged (names, paths, whatever a
     program chose to print), and an admin user's programs can open it. The power log (powerlog, world-readable)
     holds power and app-usage records, and EVERY user's programs can open it, so for a user who is not an admin this
     rule is the only thing that closes it. This refuses the stored files only (reads and listing
     tested; writes refused too but not testable, since the folders' own permissions already refuse them). The
     live stream comes from a system service this profile allows; `log stream` and `log show` refuse to run
     behind a sandbox by their own check (exit 64), which is the program's choice, not this wall's.
     Literal paths from LOG_FOLDERS, not parameters: they are the system's, the same on every Mac, and hold no
     character a profile could misread. Measured cost (2026-12-06): Codex and the Gemini CLI start and run a turn as far as the API's
     answer the same with these refused; Grok and agy start the same. NOT measured: a signed-in Grok turn, and
     which of these files any tool opens (this system's log records no sandbox refusal, so that cannot be watched
     without root). */
  + `(deny file-read* file-write* ${LOG_FOLDERS.map((f) => `(subpath "${f}")`).join(' ')})`;
/* Last, so it wins over the AGENT_HOMES rule above for this one folder (measured 2026-12-09: the own home reads and
   writes, another agent's home and the Keychains folder are still refused). Only in an agy agent's wall. The first rule
   lets the agent-homes folder itself be looked at, not listed: without it `cd` into the own home and any resolving of
   its path (realpath, pwd -P) failed with "Operation not permitted" (measured 2026-12-09); with it, those work and
   listing agent-homes and looking at another agent's home are still refused. */
const OWN_HOME_RULE = '(allow file-read-metadata (literal (param "AGENT_HOMES")))(allow file-read* file-write* (subpath (param "OWN_HOME")))';
const RUNNERS = ['codex', 'grok', 'gemini', 'antigravity'];

function wallFile() { return path.join(store.ROOT, 'agent-keychain-wall.json'); }
/* `{ agents, damaged }`: `damaged` is true when something is at the list's path and it is not a list of names this
   can read: not JSON, the wrong shape, or an entry that is not a name (the person who wrote `{"name": "a"}` meant
   somebody). No file, and no folder for it to be in, is simply nobody listed. */
function readWall() {
  let text;
  try { text = fs.readFileSync(wallFile(), 'utf8'); } catch (e) {
    return { agents: [], damaged: !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) };
  }
  let j;
  try { j = JSON.parse(text); } catch { return { agents: [], damaged: true }; }
  if (!j || !Array.isArray(j.agents)) return { agents: [], damaged: true };
  const agents = j.agents.filter((a) => typeof a === 'string' && a);
  return { agents, damaged: agents.length !== j.agents.length };
}
function wallList() { return readWall().agents; }
function listed(agents, name) {
  if (typeof name !== 'string' || !name) return false;
  return agents.some((a) => a === name);
}
function wallFor(name) { return listed(wallList(), name); }

/* The account's real home, not $HOME: a test board's HOME is a scratch folder, and the keychain that matters is
   the one that belongs to the account the process runs as. */
function realHome() {
  try { return os.userInfo().homedir || os.homedir(); } catch { return os.homedir(); }
}

/* The words to put in front of a tool so that it runs behind the wall around THIS Keychains folder and THIS
   agent-homes folder, and, for an agy agent, with THIS home of its own given back. KEYCHAINS is always the last word.
   Exported so a test can aim the same profile at folders of its own. */
function wordsFor(keychainsDir, agentHomesDir, ownHome) {
  // Without it the profile would refuse a folder named "undefined" and leave the agents' homes open.
  if (typeof agentHomesDir !== 'string' || !agentHomesDir) throw new TypeError('wordsFor needs the agents\' homes folder');
  if (ownHome) {
    return [SANDBOX_EXEC, '-p', PROFILE + OWN_HOME_RULE, '-D', 'OWN_HOME=' + ownHome, '-D', 'AGENT_HOMES=' + agentHomesDir, '-D', 'KEYCHAINS=' + keychainsDir];
  }
  return [SANDBOX_EXEC, '-p', PROFILE, '-D', 'AGENT_HOMES=' + agentHomesDir, '-D', 'KEYCHAINS=' + keychainsDir];
}

/* Is the Gemini CLI's own sandbox on for the agent about to start? Then the tool would apply a sandbox of its own,
   and a sandbox cannot be applied from inside another one: measured on Gemini CLI 0.72.0 (Renet Tilley, kosmos#10228),
   GEMINI_SANDBOX=sandbox-exec behind the wall ends the tool at once, exit code 71, "sandbox_apply: Operation not
   permitted". Returns where it is switched on, or '' when it is off. The rule is the tool's own (0.72.0,
   getSandboxCommand and loadSandboxConfig): SANDBOX set means the tool is already inside a sandbox and starts none;
   then GEMINI_SANDBOX decides when it is set ("0", "false" or blank is off, anything else is on); otherwise
   tools.sandbox in its settings. The tool merges its settings files before reading it, lowest first: the system
   defaults file (beside the system file), the home the tool will use (GEMINI_CLI_HOME, else $HOME, with
   .gemini/settings.json below it), then the system file (GEMINI_CLI_SYSTEM_SETTINGS_PATH, else
   /Library/Application Support/GeminiCli/settings.json). Two objects merge key by key, any other value replaces.
   In the merged value false, "0" and "false" are off, an object is on when its `enabled` is, anything else is on.
   NOT mirrored: a project's own .gemini/settings.json in the agent's folder,
   the .env files the tool loads, $VAR references inside settings values, the tool's refusal of a system file it
   finds unsafe, and a GEMINI_SANDBOX set only in the tmux server's environment (the pane has it, this process does
   not). */
function geminiSandboxOn(env = process.env, read = (f) => fs.readFileSync(f, 'utf8')) {
  if (env.SANDBOX) return '';
  const fromEnv = String(env.GEMINI_SANDBOX || '').toLowerCase().trim();
  if (fromEnv) return fromEnv === '0' || fromEnv === 'false' ? '' : 'GEMINI_SANDBOX=' + fromEnv;
  const system = env.GEMINI_CLI_SYSTEM_SETTINGS_PATH || '/Library/Application Support/GeminiCli/settings.json';
  const files = [
    env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH || path.join(path.dirname(system), 'system-defaults.json'),
    path.join(env.GEMINI_CLI_HOME || env.HOME || os.homedir(), '.gemini', 'settings.json'),
    system,
  ];
  const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  let v;
  const from = [];
  for (const file of files) {
    let j;
    try { j = JSON.parse(stripJsonComments(read(file))); } catch { continue; }
    const here = plain(j) && plain(j.tools) ? j.tools.sandbox : undefined;
    if (here === undefined || here === null) continue;
    if (plain(here) && plain(v)) { v = { ...v, ...here }; from.unshift(file); } else { v = here; from.length = 0; from.push(file); }
  }
  if (v === undefined) return '';
  const on = plain(v) ? Boolean(v.enabled) : !(v === false || v === '' || v === 0 || v === '0' || v === 'false');
  return on ? 'tools.sandbox in ' + from.join(' and ') : '';
}
/* The tool's settings files may carry // and /* *\/ comments. Strings are kept whole, so a "//" inside a value stays. */
function stripJsonComments(text) {
  return String(text).replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str || '');
}

/* Does a harmless program start behind these words? A sandbox cannot be applied from inside another one (rc 71),
   and then the tool would never start: so the wall is tried on /usr/bin/true before it is put before the tool.
   Returns '' when it started, else how it failed. It is tried HERE, in the supervisor's process; the tool is
   started by the tmux server. The two agree unless the tmux server itself was started inside a sandbox, which this
   cannot see: then the pane's command fails and the agent does not start. */
function wallStarts(words) {
  try {
    const r = spawnSync(words[0], words.slice(1).concat('/usr/bin/true'), { stdio: 'ignore', timeout: 5000 });
    if (r.status === 0) return '';
    if (r.error) return r.error.code === 'ETIMEDOUT' ? 'no answer in 5 seconds' : String(r.error.code || r.error.message);
    return r.signal ? 'ended by ' + r.signal : 'exit code ' + r.status;
  } catch (e) { return String(e && e.message || e); }
}

/**
 * What the supervisor puts in front of the tool for this agent: `{ words: [...], why }`. `words` is empty for every
 * agent that is not listed, for every runner the wall does not cover, and off the Mac, and then the launch command
 * is exactly today's. When the agent IS listed and the wall cannot be built, or a harmless program does not start
 * behind it, `words` is empty and `why` says so: the launch goes on without it (a wall that cannot be built must
 * not stop an agent from starting), and the supervisor writes `why` in the agent's log so the person is not left
 * believing in a wall that is not there. The supervisor cannot say that when it has no node or no engine to ask:
 * then nobody is known to be listed, the wall is off, and the log is silent.
 */
function launchPrefix(name, runner, seams) {
  const r = decide(name, runner, seams);
  /* The supervisor reads this answer line by line, so the reason is kept to one line: a line break in it (the
     list's own path is quoted in one reason) would otherwise be read as a second line, even as a launch word. */
  return { words: r.words, why: String(r.why).replace(/[\r\n]+/g, ' ') };
}
/* realpath is the native one: it gives a folder's name as the disk spells it, so on a Mac's case-insensitive disk an agent
   named FOO does not pass as the owner of foo's home (the own-home check below compares names). */
function decide(name, runner, { platform = process.platform, exists = fs.existsSync, realpath = fs.realpathSync.native, starts = wallStarts, geminiSandbox = geminiSandboxOn } = {}) {
  const wall = readWall();
  if (wall.damaged) {
    return { words: [], why: 'the keychain wall\'s list (' + wallFile() + ') could not be read as a list of names, so nobody is behind the wall; this agent starts without it' };
  }
  if (!listed(wall.agents, name)) return { words: [], why: '' };
  if (!RUNNERS.includes(runner)) {
    return { words: [], why: 'the keychain wall covers Codex, Grok, the Gemini CLI and Antigravity only; this agent runs ' + runner + ', so it starts without it' };
  }
  if (platform !== 'darwin') return { words: [], why: 'the keychain wall is built for the Mac only; this agent starts without it' };
  if (runner === 'gemini') {
    const on = geminiSandbox();
    if (on) return { words: [], why: 'the keychain wall is not used for this agent because the Gemini CLI\'s own sandbox is on (' + on + '), and a sandbox cannot start inside another one; this agent starts without the wall' };
  }
  if (!exists(SANDBOX_EXEC)) return { words: [], why: 'the keychain wall needs ' + SANDBOX_EXEC + ', which is not on this computer; this agent starts without it' };
  let dir;
  try { dir = realpath(path.join(realHome(), 'Library', 'Keychains')); } catch {
    return { words: [], why: 'the keychain wall could not find this account\'s Keychains folder; this agent starts without it' };
  }
  /* The store root resolved, then agent-homes under it: the sandbox matches resolved paths, and agent-homes is made
     only when the first agy agent is, so it may not be there yet. The list was just read from this root. When it is
     there it is named as the disk resolves it, so a folder spelled in another letter case (or a link) is the one refused. */
  let homes;
  try { homes = path.join(realpath(store.ROOT), 'agent-homes'); } catch {
    return { words: [], why: 'the keychain wall could not find Kosmos\'s own folder (' + store.ROOT + '); this agent starts without it' };
  }
  if (exists(homes)) {
    try { homes = path.normalize(realpath(homes)); } catch { /* there a moment ago; the typed name stands */ }
  }
  /* agy: the wall stands only around an agent that has a home of its own (slice 2 made it before this is asked), and
     that home is given back inside the wall. It must be the one under agent-homes, and must neither sit inside nor
     contain a folder the wall refuses (the Keychains folder, the log folders), which giving it back would reopen. */
  let own = '';
  if (runner === 'antigravity') {
    if (!HOME_NAME_RE.test(name)) return { words: [], why: 'the keychain wall could not be used: this agent\'s name cannot be a folder; it starts without the wall' };
    try { own = path.normalize(realpath(ownHomeDir(name))); } catch {
      return { words: [], why: 'the keychain wall stands only around an Antigravity agent with a home of its own, and this one has none yet; it starts without it' };
    }
    if (own !== path.join(homes, name)) {
      return { words: [], why: 'the keychain wall could not be used: this agent\'s own home (' + own + ') is not where Kosmos keeps it; it starts without the wall' };
    }
    const overlaps = (a, b) => a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
    const refused = [dir, ...LOG_FOLDERS].find((f) => overlaps(own, path.normalize(f)));
    if (refused) {
      return { words: [], why: 'the keychain wall could not be used: this agent\'s own home (' + own + ') sits inside, or holds, a folder the wall refuses (' + refused + '); it starts without the wall' };
    }
  }
  const words = wordsFor(dir, homes, own);
  /* The supervisor reads one word per line, so a line break inside a word would cut a folder's path short and
     the wall would stand around the wrong folder. */
  if (typeof dir !== 'string' || words.some((w) => /[\r\n]/.test(w))) {
    return { words: [], why: 'the keychain wall cannot be used with a line break in the path of a folder it names (the Keychains folder, Kosmos\'s own folder or the agent\'s own home); this agent starts without it' };
  }
  const failed = starts(words);
  if (failed) {
    return { words: [], why: 'the keychain wall did not start here (' + failed + '; exit code 71 is what a sandbox inside another sandbox gives); this agent starts without it' };
  }
  const also = runner === 'gemini' ? '; a key or sign-in the Gemini CLI keeps in the keychain cannot be read behind it either' : '';
  if (own) return { words, why: 'the keychain wall is on: this agent\'s tool cannot read ' + dir + ' or another agent\'s home under ' + homes + '; its own home (' + own + ') and its keychain stay its own' };
  return { words, why: 'the keychain wall is on: this agent\'s tool cannot read ' + dir + ' or the agents\' own homes under ' + homes + also };
}

/* kosmos#10228 slice 2: a home of its own, with a keychain of its own, for a listed agent that runs Antigravity (agy),
   which keeps its sign-in in the keychain. Measured 12-08 with stand-ins (no signed-in run, Ruling 3 on the card):
   under HOME=<a home>, the keychain the system uses follows HOME. A Library/Keychains/login.keychain-db there is the
   default and the only keychain searched; a secret saved with no keychain named lands in it; the person's own
   entries are not in its search list; the person's own search list and default do not change.
   WHAT IT DOES NOT STOP. The agent still runs as the person. Since slice 2c it is also behind the wall above
   (launchPrefix with runner 'antigravity'), so its tool cannot open the person's Keychains folder or another agent's
   home by path; where the wall cannot be built it starts with its own home and no wall, and its log says so, and then
   it can open them. Either way it can open any other file in the person's home by its full path. The own keychain has
   an empty password and sits under the store: every WALLED agent is refused it, but any program running as the person
   outside a wall (an unlisted agent included) can open it by its path. Anything else the pane found under the person's home is not there either: git's own
   settings (~/.gitconfig, so its name and email), ssh keys and the GitHub CLI's stored sign-in (a GH_TOKEN the supervisor hands every pane still reaches it). On a
   person's Mac its own home's path has a space in it (under Application Support), which a tool that expands $HOME
   without quotes does not survive (unmeasured). Kosmos's own paths are pinned back to the person's (ownHomePins), so the kosmos CLI in the pane still finds the board. That keychain does not lock
   when told to and cannot be unlocked with a password, so it is made with an empty one and read as unlocked at the moment
   of each start. A locked keychain does not refuse a write: macOS asks a person in a dialog. So a locked one, or one this
   cannot check, stops the agent from starting (its log says why). On a Mac it never falls back to the person's home.
   Off for everyone not listed: then `home` is '' and the launch is exactly today's. One exception, toward not
   starting: on a Mac, a list that is there but cannot be read at all (a folder, no permission) stops every agy agent,
   since nothing says it does not name them; the supervisor's fallbacks read it the same way. */
const OWN_HOME_RUNNERS = ['antigravity'];
const SECURITY = '/usr/bin/security';
/* A roster name, as one folder: no separator, no dot-dot, nothing a path or the supervisor's line protocol would
   read as more than one word. */
const HOME_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/* The pane's own Kosmos paths, as THIS process resolves them (with the person's own HOME). A pane started with a home
   of its own would otherwise derive the board's store, the workers folder and the projects folder from that home, so
   the kosmos CLI in it would find no board token and could not post. The supervisor pins all three to these values. */
function ownHomePins() {
  const home = process.env.AGENT_WORKFORCE_HOME || os.homedir();
  return {
    AGENT_WORKFORCE_DATA: path.dirname(store.currentDataRoot()),
    AGENT_WORKFORCE_WORKERS: store.workersRootFor(process.env, home),
    AGENT_WORKFORCE_PROJECTS: require('./projects').projectsRoot(),
  };
}
function ownHomeDir(name) { return path.join(store.ROOT, 'agent-homes', name); }
/* The no-dialog lock check (native-kc/main.swift), shipped in the app's own bin beside this engine's folder. */
function kcHelper() { return path.join(__dirname, '..', 'bin', 'kosmos-kc'); }
/* The bundle's own binary or nothing: a link or a folder is refused (the rule enrolsign.helperPath uses). */
function helperRunnable(p) {
  try { return fs.lstatSync(p).isFile() && require('./runners').isRunnable(p); } catch { return false; }
}
function runTool(cmd, args, env) {
  const r = spawnSync(cmd, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 });
  if (r.error) return { status: -1, out: '', err: r.error.code === 'ETIMEDOUT' ? 'no answer in 10 seconds' : String(r.error.code || r.error.message) };
  return { status: r.status, out: String(r.stdout || ''), err: String(r.stderr || '').trim().split('\n')[0] };
}
function ownHomeFor(name, runner, seams) {
  const r = decideHome(name, runner, seams);
  return { home: r.home, stop: Boolean(r.stop), why: String(r.why).replace(/[\r\n]+/g, ' ') };
}
function decideHome(name, runner, { platform = process.platform, run = runTool, exists = fs.existsSync, mkdir = (d) => fs.mkdirSync(d, { recursive: true, mode: 0o700 }), tighten = (d) => fs.chmodSync(d, 0o700), helper = kcHelper(), helperOk = helperRunnable, dirFor = ownHomeDir, plainDir = (d) => { try { return fs.lstatSync(d).isDirectory(); } catch { return false; } }, present = (d) => { try { fs.lstatSync(d); return true; } catch { return false; } }, spelled = (d) => { try { return path.basename(fs.realpathSync.native(d)); } catch { return path.basename(d); } }, real = (p) => { try { return fs.realpathSync(p); } catch { return p; } } } = {}) {
  if (!OWN_HOME_RUNNERS.includes(runner)) return { home: '', why: '' };
  const wall = readWall();
  if (wall.damaged) {
    /* A damaged list that still names this agent stops it, as the supervisor's two fallbacks (an engine that cannot
       load, a node that ends without a word) do with the same file: one file, one answer. */
    /* On the Mac only, as everywhere else here: off the Mac a listed agent starts with your home either way. A list that
       is there but cannot be read at all (no permission, a folder) counts as mentioning it: nothing says it does not. */
    let mentioned = false;
    try { mentioned = fs.readFileSync(wallFile(), 'utf8').includes(JSON.stringify(name)); } catch (e) { mentioned = !(e && e.code === 'ENOENT'); }
    if (mentioned && platform === 'darwin') {
      return { home: '', stop: true, why: 'the keychain wall\'s list (' + wallFile() + ') could not be read as a list of names, and it mentions this agent; it does not start, so that it never runs with your own keychain' };
    }
    return { home: '', why: 'the keychain wall\'s list (' + wallFile() + ') could not be read as a list of names, so nobody has a home of their own; this agent starts with your home' };
  }
  if (!listed(wall.agents, name)) return { home: '', why: '' };
  const stop = (why) => ({ home: '', stop: true, why: 'this agent is listed for a home and keychain of its own, and ' + why + '; it does not start, so that it never runs with your own keychain' });
  if (platform !== 'darwin') return { home: '', why: 'a home and keychain of its own are built for the Mac only; this agent starts with your home' };
  if (!HOME_NAME_RE.test(name)) return stop('its name cannot be used as a folder');
  const home = dirFor(name);
  if (/[\r\n]/.test(home)) return stop('its home\'s path has a line break');
  const kcDir = path.join(home, 'Library', 'Keychains');
  const kc = path.join(kcDir, 'login.keychain-db');
  const env = { HOME: home, PATH: '/usr/bin:/bin' };
  /* Before anything is made: with no lock check, a keychain made now would sit on macOS's default settings (lock after
     5 minutes and on sleep), and a login-named keychain cannot be unlocked with its password (measured, rc 51). */
  if (!helperOk(helper)) return stop('the check that its keychain is unlocked is not in this Kosmos build yet');
  /* Every folder from agent-homes down must be a folder, not a link: a link would make the mkdir and chmod below,
     and the keychain trusted after them, land wherever the link points, outside the store. Checked before the mkdir
     for the folders already there (so nothing is made through a link), and after it for all of them. */
  const chain = [path.dirname(home), home, path.join(home, 'Library'), kcDir];
  const notPlain = (d) => !plainDir(d);
  // lstat, not exists: a link whose target is missing is still a link.
  const linkedBefore = chain.find((d) => present(d) && notPlain(d));
  if (linkedBefore) return stop('the folder ' + linkedBefore + ' is not a plain folder (a link, or something else)');
  try { mkdir(kcDir); } catch (e) { return stop('its home could not be made (' + String(e && e.code || e) + ')'); }
  const linked = chain.find(notPlain);
  if (linked) return stop('the folder ' + linked + ' is not a plain folder (a link, or something else)');
  /* On a Mac's case-insensitive disk an agent named FOO would be handed foo's folder, and so foo's keychain. The disk's
     own spelling of the folder must be this agent's name. If the disk cannot be asked, `spelled` answers the name
     itself, so this one check passes: the folder was just made and checked above. The agent would then start with
     that home and no wall (decide's own native-realpath check withholds the wall), not be stopped. */
  if (spelled(home) !== path.basename(home)) return stop('its home\'s folder is spelled ' + spelled(home) + ' on disk, another agent\'s name that differs only in letter case');
  if (spelled(path.dirname(home)) !== path.basename(path.dirname(home))) return stop('the agents\' homes folder is spelled ' + spelled(path.dirname(home)) + ' on disk, not as Kosmos names it');
  try { tighten(path.dirname(home)); tighten(home); tighten(path.join(home, 'Library')); tighten(kcDir); } catch (e) { return stop('its home could not be made (' + String(e && e.code || e) + ')'); }
  if (!exists(kc)) {
    const made = run(SECURITY, ['create-keychain', '-p', '', path.join(kcDir, 'login.keychain')], env);
    // A failed create with the file now there is a second start that made it first; the checks below still decide.
    if (!exists(kc)) return stop('its keychain could not be made (' + (made.err || 'exit code ' + made.status) + ')');
  }
  /* A keychain already at that path (an earlier start's, or one somebody put there) is used as it is: nothing checks
     that Kosmos made it or that it is empty. It is the default under this home and it reads unlocked, and that is all
     this asks of it. */
  const def = run(SECURITY, ['default-keychain'], env);
  if (def.status !== 0 || real(def.out.trim().replace(/^"|"$/g, '')) !== real(kc)) return stop('its own keychain is not the one the system would use under its home');
  const st = run(helper, ['status', kc], env);
  if (st.status !== 0) return stop('whether its keychain is unlocked could not be checked (' + (st.err || 'exit code ' + st.status) + ')');
  if (st.out.trim() !== 'unlocked') return stop('its keychain is locked, and a locked keychain would ask you for a password in a dialog (to start it afresh, with no sign-in, remove the folder ' + home + ')');
  /* Only now, on a keychain just read as unlocked: changing a locked keychain's settings could itself ask for its
     password. Every start, not only the first, so a start that made the keychain and then failed here does not leave
     it with macOS's default (lock after 5 minutes and on sleep) for good. */
  const set = run(SECURITY, ['set-keychain-settings', kc], env);
  if (set.status !== 0) return stop('its keychain could not be set to stay unlocked (' + (set.err || 'exit code ' + set.status) + ')');
  return { home, why: 'starts with a home and keychain of its own (' + home + '), so its sign-in is kept there and not in your keychain (it still runs as you; the next line says whether the keychain wall stands around it)' };
}

module.exports = { wallFile, wallFor, wordsFor, launchPrefix, geminiSandboxOn, ownHomeFor, ownHomeDir, ownHomePins, PROFILE, OWN_HOME_RULE, LOG_FOLDERS };
