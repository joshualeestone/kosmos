#!/usr/bin/env node
'use strict';
/**
 * kosmos#9942: print every folder a board started with THIS environment would read and write, and where each comes
 * from, so a tester can see which of them a throwaway board shares with the real install BEFORE starting anything.
 *
 *   node tools/print-roots.js            (run it with exactly the environment the board will get)
 *   node tools/print-roots.js --json
 *   node tools/print-roots.js --read-keychain   (macOS, kosmos#10210: also makes the read Claude Code makes for its sign-in,
 *                                             /usr/bin/security find-generic-password, with the agents' HOME, and says
 *                                             whether it finds the item; the item is counted, never shown. When
 *                                             it finds nothing it makes the same read with the account's own
 *                                             HOME, as the control. If macOS asks to allow the read, answer Deny
 *                                             (never Always Allow: that changes the real item for good); each
 *                                             read is given up after 5 seconds and the row reads CANNOT TELL)
 *   node tools/print-roots.js --probe-tmux   (also runs the configured tmux, and the real one, with list-sessions to compare them;
 *                                             the only mode that runs anything, and it hands the configured program this environment)
 *
 * It is a FINDER of what a sandbox shares with the real install, never a proof that it shares nothing. Two outcomes:
 *   exit 1, "SHARED": it found something of the real install's (marked), or no sandbox setting is set at all ("NOT A
 *     SANDBOX": a tester who forgot to export them). A reason to stop.
 *   exit 2, "NO SHARED FOLDER FOUND in N checks": it found nothing (some rows may read CANNOT TELL), or the check
 *     itself failed. None of these is proof of isolation.
 * 🛑 Nothing may treat exit 2 as permission, and nothing may gate on it as a pass: a caller may only use exit 1 as a
 * reason to stop. (kosmos#10018: nine blind review rounds each found another way a search could miss something
 * shared, so the tool says only what it found.) There is no exit 0.
 * One row on each platform means a full sandbox under the person's own account always reads SHARED: on a Mac the
 * Keychain sign-in its default-account agents share, on Windows the account's Claude folder they use, and on Linux
 * what the account shares (below). Network endpoints (the relay, the community site) are out of scope: it lists
 * folders, files, the port, the sign-in and the tmux server.
 *
 * On Linux a sandbox under the same account reads SHARED too: the account's keyring (over D-Bus), /run/user/<uid>
 * and ~/.ssh (read through the passwd entry) are found from the uid, not the environment. Its other rows are what to
 * fix. What it does NOT cover: a sign-in kept in a variable or
 * file a tool reads by a name not listed below, and a copied or hard-linked sign-in file. It judges every name it knows (the engine's folder
 * settings, the sign-in places in SIGNIN_PLACES (common ones, not every tool's), and any variable named like a token, key, secret, PAT or password), and links
 * inside the sandbox's sign-in places.
 *
 * Read-only: it loads the engine's modules (create.js among them, which start nothing), calls the engine's own
 * resolvers where they can be called (store.dataRootFor, store.workersRootFor, win32anchor.anchorDir), and copies the
 * engine's rule where they cannot (the Windows task-file folder, engine/win32job.js; the Mac launch folder,
 * engine/create.js; the Linux unit folder, engine/linuxjob.js; each named where it is built). It writes nothing,
 * starts nothing and reads no task, so running it does not disturb a live board.
 *
 * It judges the ENVIRONMENT, not where the board's code runs from: run the board from a checkout or a copy of its own.
 * (One row does use its own location: with no AGENT_WORKFORCE_RUNNERS_DIR the runners folder follows the engine it
 * loads, as engine/runners.js does, so run this tool from the copy you will start.)
 * An installed app started directly (node ~/.local/share/kosmos/app/server.js) reads the secrets and runners beside
 * itself, which this tool never sees.
 *
 * Each folder is also resolved with every AGENT_WORKFORCE_* variable removed (the product's own folders). A folder that
 * comes out the same both ways while this environment sets any of them is the real install's, and is flagged: that is
 * the half-sandboxed state engine/sandbox.js refuses for the four directories it knows, extended here to the folders it
 * does not check (the Windows update anchor, the agents' task files, the Claude account folder).
 *
 * Two Windows facts it states rather than guesses, because both have produced wrong test results:
 *   - agents' scheduled tasks always live in the ONE real Task Scheduler; a sandbox board's agents get real
 *     tasks too, in a folder of their own (\KosmosSandbox\agent-<name>, kosmos#10188) beside the person's
 *     \Kosmos\agent-<name>. Only where the board READS each task's file moves with AGENT_WORKFORCE_LAUNCH, to a folder
 *     nothing writes, so anything keyed on that file reads "no job" there (kosmos#9891);
 *   - with no AGENT_WORKFORCE_DATA, the update anchor follows LOCALAPPDATA. A Kosmos.exe started with a redirected
 *     LOCALAPPDATA hands off to the INSTALLED copy, which re-registers the real board tasks against that anchor
 *     (kosmos#9985), so never launch Kosmos.exe with a changed LOCALAPPDATA to test.
 */
const fs = require('node:fs');   // read-only (realpath, a size)
const os = require('node:os');
const path = require('node:path');

const ENGINE = path.join(__dirname, '..', 'engine');
const store = require(path.join(ENGINE, 'store'));

/* settings that point the board at a folder or file of the person's (each read where named). */
const SETTING_FOLDERS = [
  // [names (every one set is judged: a program the board starts may read the other)], what it is, where it is read.
  [['AGENT_WORKFORCE_CLAUDE_CONFIG'], 'the Claude config file trust settings are written to', 'engine/trust.js'],
  [['AGENT_WORKFORCE_CLAUDE_SETTINGS'], 'the Claude settings file', 'engine/trust.js, engine/win32uninstall.js'],
  [['AGENT_WORKFORCE_CLAUDE_CONFIG_DIR'], 'the Claude folder a connection is made in', 'engine/connect.js'],
  // read directly, whatever AGENT_WORKFORCE_CONFIG_ROOT says (the board-claude row is only configRoots' pick).
  [['CLAUDE_CONFIG_DIR'], 'the Claude folder trust entries and settings are written to', 'engine/trust.js, engine/orgchartfile.js, engine/status.js'],
  [['GEMINI_CLI_TRUSTED_FOLDERS_PATH'], 'the Gemini trusted-folders file', 'engine/geminidirs.js'],
  [['AGENT_WORKFORCE_SKILLS_DIR'], 'the skills folder Remove deletes from', 'engine/skills.js'],
  [['AGENT_WORKFORCE_CODEX_HOME', 'CODEX_HOME'], 'the Codex folder', 'engine/codexupdate.js, engine/create.js'],
  [['AGENT_WORKFORCE_GEMINI_HOME', 'GEMINI_CLI_HOME'], 'the Gemini folder', 'engine/create.js, engine/geminisession.js'],
  [['AGENT_WORKFORCE_GROK_HOME', 'GROK_HOME'], 'the Grok folder', 'engine/create.js, engine/groksession.js'],
  [['AGENT_WORKFORCE_AGY_HOME'], 'the agy folder', 'engine/agytrust.js'],
  [['AGENT_WORKFORCE_GH_CONFIG_DIR', 'GH_CONFIG_DIR'], 'the GitHub sign-in folder', 'engine/signedin.js, engine/github.js'],
  // read by the programs the board starts, which inherit its environment
  [['GOOGLE_APPLICATION_CREDENTIALS'], 'a Google sign-in file (Claude Code on Vertex reads it)', 'the programs the board starts'],
  [['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM'], 'the git settings and credential helper an agent\'s git uses', 'the programs the board starts'],
  [['AWS_SHARED_CREDENTIALS_FILE', 'AWS_CONFIG_FILE'], 'the AWS sign-in files (Claude Code on Bedrock reads them)', 'the programs the board starts'],
  [['KUBECONFIG', 'DOCKER_CONFIG', 'NETRC', 'NPM_CONFIG_USERCONFIG', 'GNUPGHOME', 'CLOUDSDK_CONFIG'], 'a sign-in file or folder a tool an agent runs reads', 'the programs the board starts'],
  // kosmos#10018 review 2: the variables that move the sign-in places this file walks (SIGNIN_PLACES) somewhere else
  // kosmos#10018: TUNNEL_ORIGIN_CERT moves cloudflared's sign-in certificate (by default in ~/.cloudflared, a place this
  // file walks). TF_CLI_CONFIG_FILE moves Terraform's settings file, which can hold credentials blocks; its default,
  // ~/.terraformrc, is a file and is NOT one of the places walked (~/.terraform.d, where `terraform login` writes,
  // is, and this variable does not move that). So for Terraform only the variable is judged here. Not every such
  // variable of every tool: the file header's limit ("a file a tool reads by a name not listed") still stands.
  [['HF_HOME', 'HF_TOKEN_PATH', 'CARGO_HOME', 'GEM_HOME', 'AZURE_CONFIG_DIR', 'PASSWORD_STORE_DIR', 'PGPASSFILE', 'TUNNEL_ORIGIN_CERT', 'TF_CLI_CONFIG_FILE'], 'a folder or file that moves a sign-in place', 'the programs the board starts'],
  [['XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR'], 'a per-user folder the programs it starts write to', 'engine/childenv.js passes it on'],
  [['AGENT_WORKFORCE_VERCEL_CONFIG_DIR'], 'the Vercel sign-in folder', 'engine/signedin.js, engine/vercel.js'],
  [['AGENT_WORKFORCE_TRASH'], 'where the board moves deleted agent folders', 'engine/delete-leftover.js'],
  [['AGENT_WORKFORCE_RUNNERS_DIR'], 'where Kosmos installs the agent programs', 'engine/runners.js'],
  [['AGENT_WORKFORCE_SCAN_ROOTS'], 'a folder the import scan reads', 'engine/discover.js'],
  [['AGENT_WORKFORCE_TUNNEL_STATE'], 'the remote-access state', 'engine/remote.js'],
  [['KOSMOS_HOME'], 'the Kosmos install remote access runs from', 'engine/remote.js'],
  [['KOSMOS_INSTALLED_HOME'], 'the install the board updates', 'engine/update.js, server.js'],
  [['KOSMOS_INSTALL_GATE_LOG'], 'the install gate\'s log file', 'server.js'],
  [['KOSMOS_HOWHINT_ROOT'], 'the folder the how-to hints are marked in', 'engine/howhint.js'],
  [['SECRETS_DIR'], 'the secrets folder feedback is pulled with', 'engine/feedbackpull.js'],
  [['XDG_CONFIG_HOME'], 'the config home Muse reads', 'engine/musestatus.js'],
  [['XDG_DATA_HOME'], 'the data home Muse sessions are backed up from', 'engine/backupsessions.js'],
];
const SIGNIN_VARS = ['GH_TOKEN', 'GITHUB_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'XAI_API_KEY',
  'SSH_AUTH_SOCK', 'GIT_SSH_COMMAND', 'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_CONFIG_COUNT', 'AWS_PROFILE',
  'AWS_BEARER_TOKEN_BEDROCK', 'ANTHROPIC_CUSTOM_HEADERS'];
// (engine/anthropiccompat.js (its list of launch variables) and engine/win32keyed.js name the provider keys; SSH_AUTH_SOCK is the person's
// ssh agent, so a git push from an agent goes out with their keys; the Bedrock token and custom headers are Claude Code's.)
// Any other variable shaped like a key or token (CODEX_API_KEY, GOOGLE_API_KEY, VERCEL_TOKEN, the token-door names):
// a program the board starts may read it natively, so it is judged too, never printed.
const SIGNIN_SHAPE = /(^|_)(TOKEN|AUTHTOKEN|KEY|APIKEY|KEY_ID|SECRET|PAT|PASSWORD|PASSWD|AUTH_CONFIG)$/i;   // judged in any case (npm, github_token)
// Where the programs the board starts keep sign-ins and settings under a home, by default.
const SIGNIN_PLACES = ['.claude', '.claude.json', '.codex', '.gemini', '.grok', '.config', '.config/gh', '.local', '.local/share',
  '.ssh', '.gitconfig', '.git-credentials', '.netrc', '.aws', '.docker', '.kube', '.npmrc',
  '.gnupg', '.password-store', '.pgpass', '.pypirc', '.cargo', '.azure',   // kosmos#10018: more sign-in places walked for links
  /* kosmos#10018 item 4: the rest of the review's list. Not the whole of ~/.cache: a used sandbox's cache (browsers,
     pip, models) runs past LINK_WALK_MAX_FOLDERS and would read "cannot tell" for ever (item 1's failure again), so only
     the one place in it that keeps a sign-in (the Hugging Face token). ~/.local/state is reached through ~/.local.
     Two side effects, both on the safe side (review 1): .gem and .terraform.d hold installed gems and plugins, so a
     sandbox that installed some can still read "cannot tell" there, as .cargo already can (and so can a CARGO_HOME or
     GEM_HOME set inside the sandbox, review 3). Only ~/.cache/huggingface is an account tree, not the rest of ~/.cache
     (realAnchors takes each place itself, review 4), and a ~/.cache linked whole is judged above the walk. */
  '.gem', '.cloudflared', '.wrangler', '.vercel', '.terraform.d', '.cache/huggingface'];
const LINK_WALK_DEPTH = 8, LINK_WALK_MAX_FOLDERS = 20000;
/* kosmos#10018 items 1 and 2: a runner install under a walked folder setting (RUNNERS_DIR and the like) put node_modules
   past the depth limit and over the folder budget, so every used sandbox read cannot tell. A package folder is read at
   its top level and one level into @scope and .bin folders (a link put there is still judged), and the report says
   how many it cut short. */
const PACKAGE_TREES = ['node_modules'];
const SANDBOX_VARS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_LAUNCH', 'AGENT_WORKFORCE_HOME'];

/* The account's own profile folder, from the system's user record, not from HOME or USERPROFILE (which a sandbox may
   point elsewhere; win32job.accountHome reads it the same way, #9557). */
function accountProfile() {
  try { const h = os.userInfo().homedir; if (h) return h; } catch { /* below */ }
  return os.homedir();
}

/* The product's own environment for this account: no AGENT_WORKFORCE_* variable, and the folder variables a sandbox
   may move (HOME, USERPROFILE, LOCALAPPDATA, APPDATA, CLAUDE_CONFIG_DIR) back at the account's defaults. */
function withoutSandbox(env) {
  const e = { ...env };
  for (const k of Object.keys(e)) if (/^AGENT_WORKFORCE_/i.test(k)) delete e[k];
  delete e.CLAUDE_CONFIG_DIR;
  const profile = accountProfile();
  e.HOME = profile;
  e.USERPROFILE = profile;
  e.LOCALAPPDATA = path.win32.join(profile, 'AppData', 'Local');
  e.APPDATA = path.win32.join(profile, 'AppData', 'Roaming');
  return e;
}

/* The folders for one environment, from `env`, `platform`, `osHome` (the home the board's own os.homedir() would answer
   under this environment) and `profile` (the account's own). Read-only: the engine's resolvers, and existence checks. */
function rootsFor(env, platform = process.platform, osHome = os.homedir(), profile = accountProfile()) {
  /* each folder with the home the ENGINE uses for it, not one home for all. store and create (data, agents'
     folders, the Mac launch folder) take AGENT_WORKFORCE_HOME, else os.homedir(); projects.projectsRoot, the board's
     win32anchor.anchorDir calls and linuxjob's default unit folder take os.homedir() alone (USERPROFILE on Windows,
     HOME elsewhere). An AGENT_WORKFORCE_HOME-only sandbox therefore keeps the REAL projects and anchor
     (win32board.js says so too), and this must show it. */
  const kosmosHome = env.AGENT_WORKFORCE_HOME || osHome;
  const j = platform === 'win32' ? path.win32 : path.posix;
  const out = [];
  /* a TREE row is a folder the board writes anywhere under, so a folder inside or around the
     real one is the real one too (a named Kosmos's world store sits under the real data root's worlds folder). The two
     home rows are about that exact folder. */
  const EXACT = new Set(['board-home', 'claude']);
  const add = (key, label, value, source) => out.push({ key, label, value, source, tree: !EXACT.has(key) });
  add('data', 'data store', (() => { try { return store.dataRootFor(platform, kosmosHome, env); } catch (e) { return 'unresolved (' + (e && e.message) + ')'; } })(),
    env.AGENT_WORKFORCE_DATA ? 'AGENT_WORKFORCE_DATA' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME' : 'the default');
  add('workers', "agents' folders", store.workersRootFor(env, kosmosHome, platform),
    env.AGENT_WORKFORCE_WORKERS ? 'AGENT_WORKFORCE_WORKERS' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME' : 'the default');
  add('projects', 'projects', env.AGENT_WORKFORCE_PROJECTS || j.join(osHome, 'Kosmos', 'Projects'),
    env.AGENT_WORKFORCE_PROJECTS ? 'AGENT_WORKFORCE_PROJECTS' : 'the home (' + (platform === 'win32' ? 'USERPROFILE' : 'HOME') + '; AGENT_WORKFORCE_HOME does not move it)');
  if (platform === 'win32') {
    let anchor = null;
    try { anchor = require(path.join(ENGINE, 'win32anchor')).anchorDir('win32', osHome, env); } catch (e) { anchor = 'unresolved (' + (e && e.message) + ')'; }
    add('anchor', 'update anchor (node copy, engine pointer, boot shims)', anchor,
      env.AGENT_WORKFORCE_DATA ? 'AGENT_WORKFORCE_DATA' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME (with USERPROFILE)' : env.LOCALAPPDATA ? 'LOCALAPPDATA' : 'the default');
    const taskRoot = env.AGENT_WORKFORCE_LAUNCH
      ? j.join(env.AGENT_WORKFORCE_LAUNCH, 'win32-tasks')
      : j.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'Tasks');
    add('taskfiles', "where the board READS each agent's task file", taskRoot,
      env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH (a folder nothing writes: job-file reads say "no job", kosmos#9891)' : 'the default');
  } else if (platform === 'darwin') {
    add('launch', 'launch agents (each agent\'s plist)', env.AGENT_WORKFORCE_LAUNCH || j.join(kosmosHome, 'Library', 'LaunchAgents'),
      env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH' : 'the default');
  } else {
    // linuxjob.defaultSystemdDir: AGENT_WORKFORCE_SYSTEMD_DIR, else <LAUNCH>/systemd/user, else ~/.config/systemd/user.
    const unitDir = env.AGENT_WORKFORCE_SYSTEMD_DIR || (env.AGENT_WORKFORCE_LAUNCH ? j.join(env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user') : j.join(osHome, '.config', 'systemd', 'user'));
    add('launch', 'systemd user units', unitDir,
      env.AGENT_WORKFORCE_SYSTEMD_DIR ? 'AGENT_WORKFORCE_SYSTEMD_DIR' : env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH' : 'the default');
  }
  /* on Windows the agents run as scheduled tasks under the ACCOUNT, which start with the account's own
     profile, so the default Claude folder they use is the profile's whatever this environment's USERPROFILE says. */
  if (platform === 'win32') {
    add('claude', "the default Claude account's folder the agents use (they run as tasks under this account)", j.join(profile, '.claude'),
      "the account's own profile: a scheduled task does not inherit this environment's USERPROFILE");
  } else {
    /* a default-account agent's plist (create.js) or unit (linuxjob.js) sets HOME to the Kosmos home and passes no
       CLAUDE_CONFIG_DIR; the supervisor can still forward one from its own environment (bin/agent-supervisor.sh), which
       is why a set CLAUDE_CONFIG_DIR is judged on its own row. */
    add('claude', "the default Claude account's folder the agents use", j.join(kosmosHome, '.claude'),
      'the agents\' HOME (AGENT_WORKFORCE_HOME, else HOME); the board\'s CLAUDE_CONFIG_DIR is not passed to them');
  }
  /* the Claude folder the BOARD itself reads and scans for agents (engine/status.js
     configRoots: AGENT_WORKFORCE_CONFIG_ROOT outright, else CLAUDE_CONFIG_DIR beside the home scan), which is not what
     the agents get (above). Judged in report(): real unless it sits in the sandbox's own folders. */
  if (env.AGENT_WORKFORCE_CONFIG_ROOT || env.CLAUDE_CONFIG_DIR) {
    add('board-claude', "the Claude folder the board itself reads for agents", env.AGENT_WORKFORCE_CONFIG_ROOT || env.CLAUDE_CONFIG_DIR,
      env.AGENT_WORKFORCE_CONFIG_ROOT ? 'AGENT_WORKFORCE_CONFIG_ROOT' : 'CLAUDE_CONFIG_DIR (scanned when it holds a projects folder)');
  }
  /* every other folder or file setting the board honours. Each one set is judged like the board's Claude folder:
     real unless it sits in the sandbox's own folders. Unset, each follows a home the rows above already judge, except
     KOSMOS_HOME, judged unset below (the kosmos command's install). */
  for (const [names, label, where] of SETTING_FOLDERS) {
    // every name set, in any case (npm reads npm_config_userconfig, and npm sets it in every script it runs)
    for (const k of Object.keys(env).filter((n) => env[n] && names.includes(n.toUpperCase())).sort()) {
      const parts = ['AGENT_WORKFORCE_SCAN_ROOTS', 'KUBECONFIG'].includes(k.toUpperCase()) ? String(env[k]).split(platform === 'win32' ? ';' : ':').filter(Boolean) : [env[k]];
      parts.forEach((v, i) => add('set:' + k + (parts.length > 1 ? '#' + (i + 1) : ''), label, v, k + ' (' + where + ')'));
    }
  }
  /* where the board installs agent programs with no AGENT_WORKFORCE_RUNNERS_DIR (engine/runners.js managedRoot):
     the install folder when this engine is an installed copy, else under the home. Read-only: two existence checks. */
  if (!env.AGENT_WORKFORCE_RUNNERS_DIR) {
    const installHome = path.resolve(ENGINE, '..', '..');
    const installed = fs.existsSync(path.join(installHome, 'runtime', 'bin', 'node')) && fs.existsSync(path.join(installHome, 'app', 'server.js'));
    out.push({ key: 'runners', label: 'where the board installs agent programs', tree: false, installed,
      value: installed ? path.join(installHome, 'runners') : (platform === 'win32' ? path.win32 : path.posix).join(osHome, '.local', 'share', 'kosmos', 'runners'),
      source: installed ? 'no AGENT_WORKFORCE_RUNNERS_DIR, and this is an installed copy (engine/runners.js)' : 'no AGENT_WORKFORCE_RUNNERS_DIR (engine/runners.js: under the home)' });
  }
  /* the board's OWN home (os.homedir(): USERPROFILE on Windows, HOME elsewhere), which it reads whatever
     AGENT_WORKFORCE_HOME says: the import scan (discover.defaultScanRoots) walks it, and the agents' Claude-folder
     fallback (create.agentClaudeRoot) can read ~/.claude under it. A sandbox that moves AGENT_WORKFORCE_HOME but leaves
     this home real shares it. */
  add('board-home', "the board's own home (the import scan and the Claude-folder fallback read it)", osHome,
    platform === 'win32' ? 'USERPROFILE' : 'HOME');
  /* on Windows the agents run as scheduled tasks, which carry NO environment. They get the board's folders only
     through the sandbox roots file (win32anchor ROOTS_KEYS: DATA, PROJECTS, WORKERS, AGENT_WORKFORCE_HOME), written only
     when AGENT_WORKFORCE_DATA is set; everything else they resolve from the account's own profile. So the agents' data,
     agents' folders and projects are listed again as the AGENTS see them. */
  if (platform === 'win32') {
    const agentEnv = { USERPROFILE: profile, HOME: profile, APPDATA: j.join(profile, 'AppData', 'Roaming'), LOCALAPPDATA: j.join(profile, 'AppData', 'Local') };
    if (env.AGENT_WORKFORCE_DATA) for (const k of ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_HOME']) if (env[k]) agentEnv[k] = env[k];
    const via = env.AGENT_WORKFORCE_DATA ? 'the sandbox roots file the board writes for its agents' : 'nothing: no AGENT_WORKFORCE_DATA, so no roots file, and a task carries no environment';
    const agentHome = agentEnv.AGENT_WORKFORCE_HOME || profile;
    add('agent-data', 'the AGENTS\' data store (as their tasks resolve it)', (() => { try { return store.dataRootFor('win32', agentHome, agentEnv); } catch (e) { return 'unresolved (' + (e && e.message) + ')'; } })(), via);
    add('agent-workers', 'the AGENTS\' folders (as their tasks resolve them)', store.workersRootFor(agentEnv, agentHome, 'win32'), via);
    add('agent-projects', 'the AGENTS\' projects (as their tasks resolve them)', agentEnv.AGENT_WORKFORCE_PROJECTS || j.join(profile, 'Kosmos', 'Projects'), via);
  }
  return out;
}

/* a folder through its nearest existing parent's real path, as the engine resolves one
   (store.realish, create.js canonicalDir), so a folder not made yet under a link into the real tree is that real
   folder. Read-only. */
function realFromNearest(s) {
  let head = path.resolve(s); const rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(head), ...rest); } catch { /* not there yet: one level up */ }
    const up = path.dirname(head);
    if (up === head) return path.resolve(s);
    rest.unshift(path.basename(head)); head = up;
  }
}

/* kosmos#10128: on Windows one local folder has other spellings that name it exactly: the long-path prefix (\\?\C:\x),
   its UNC form (\\?\UNC\localhost\C$\x) and this computer's administrative share (\\localhost\C$\x, \\127.0.0.1\C$\x).
   Each is read as the drive path it names (C:\x), so a folder written that way is matched like the plain one. Run after
   the separators are backslashes. A share on another computer, or one that is not a drive's admin share, is left as is. */
/* the common loopback spellings as a share host (review 3: localhost., 127.1, ::1 as an ipv6-literal.net name). This
   computer's own name is not here: a report for Windows written on another computer cannot know it (the plan's limits). */
const WIN_LOOPBACK = '(?:localhost\\.?|127(?:\\.\\d{1,3}){1,3}|[0-]+1\\.ipv6-literal\\.net)';
function winLocalForm(s) {
  let v = String(s).replace(/^\\\?\?\\/, '\\\\?\\');   // \??\ is the NT spelling of \\?\ (review 4), as landing() reads it
  if (/^\\\\[?.]\\UNC\\/i.test(v)) v = '\\\\' + v.slice(8);   // \\?\UNC\ and the device form \\.\UNC\ (review 2)
  else if (/^\\\\[?.]\\[a-z]:(\\|$)/i.test(v)) v = v.slice(4);   // \\?\C: and the device form \\.\C: (review 1)
  // any loopback address reaches this computer's own shares (review 2: all of 127/8)
  const share = new RegExp('^\\\\\\\\' + WIN_LOOPBACK + '\\\\([a-z])\\$(\\\\.*)?$', 'i').exec(v);
  if (share) v = share[1] + ':' + (share[2] || '\\');
  if (/^[a-z]:$/i.test(v) && v !== String(s)) v += '\\';   // \\?\C: names the volume's root, not C: relative (review 2)
  return v;
}
/* kosmos#10128 review 2: a spelling winLocalForm leaves as written that still names this computer (another of its own
   shares such as ADMIN$, a volume or device path) cannot be judged against the real folders, so a sandbox folder
   written that way is never the sandbox's own. A share on another computer is not this: it is judged as written.
   kosmos#10018: except a share whose name ends in $ (a drive's admin share \\host\C$, ADMIN$ and the like), whatever
   the host. This computer's own name reaches its own drives that way (\\MYPC\C$\Temp is C:\Temp), and the name
   cannot be told from another computer's here, so such a folder is never taken as the sandbox's own either. The
   share's name is read the way Windows reads the path (review 1): a run of separators is one, and the dots and
   spaces that end a name are dropped. The cost is on the safe side: a sandbox kept on another computer's C$, or
   on any hidden share, reads as not its own.
   Review 2, all on the safe side too: three or more separators at the start are not judged at all (the prefix tests
   here and in winLocalForm need exactly two, so \\\?\C:\Users\me read as a share named C: on a host named ?); the
   host is read the same way before it is asked whether it is a loopback name (\\localhost.\share); a `.` or `..`
   name anywhere is not followed; and a share name with a stream suffix after the $ (C$::$DATA) counts as ending in $. */
function winUnmapped(s) {
  const raw = String(s).replace(/\//g, '\\');
  if (/^\\{3,}/.test(raw)) return true;
  const v = winLocalForm(raw);
  const loopback = new RegExp('^\\\\\\\\' + WIN_LOOPBACK + '(\\\\|$)', 'i');
  if (/^\\\\[?.]\\/.test(v) || loopback.test(v)) return true;
  if (!/^\\\\/.test(v)) return false;   // not a share at all: a drive path, or a relative one
  const names = v.replace(/^\\+/, '').split(/\\+/).map((c) => c.replace(/[. ]+$/, ''));   // [host, share, ...]
  if (names.length && names[names.length - 1] === '' && !/[. ]$/.test(v)) names.pop();   // a separator that ends the path
  if (names.some((c) => c === '')) return true;   // a name that was only dots and spaces: `.`, `..`
  if (loopback.test('\\\\' + names.join('\\'))) return true;
  return names.length > 1 && /\$(:.*)?$/.test(names[1]);
}

/* one folder however it is spelled: separators, a trailing separator, "." and "..", and on Windows the case. */
function samePath(a, b, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const norm = (x) => {
    let s = String(x);
    if (platform === 'win32') s = winLocalForm(s.replace(/\//g, '\\'));   // before links are read: no share access (review 2)
    /* a link to a real folder is the real folder. Only when this platform's paths are being compared and the
       folder exists (read-only; nothing is created). */
    if (platform === process.platform && path.isAbsolute(s)) s = realFromNearest(s);
    s = p.normalize(s);
    if (platform === 'win32') s = s.replace(/\//g, '\\');
    // Windows and the default Mac disk (APFS) both ignore case.
    if (platform === 'win32' || platform === 'darwin') s = s.toLowerCase();
    return s.length > 1 && s !== p.parse(s).root ? s.replace(/[\\/]+$/, '') : s;   // a root (C:\\, /) keeps its separator
  };
  return norm(a) === norm(b);
}

/* equality missed a sandbox folder NESTED in the real one (and the reverse). 'same',
   'inside' (a is under b), 'around' (b is under a), or null. Spelled as samePath reads them. */
function relation(a, b, platform = process.platform) {
  if (samePath(a, b, platform)) return 'same';
  const p = platform === 'win32' ? path.win32 : path.posix;
  const norm = (x) => {
    let v = String(x);
    if (platform === 'win32') v = winLocalForm(v.replace(/\//g, '\\'));   // before links are read (review 2)
    if (platform === process.platform && path.isAbsolute(v)) v = realFromNearest(v);
    v = p.normalize(v);
    if (platform === 'win32') v = v.replace(/\//g, '\\');
    if (platform === 'win32' || platform === 'darwin') v = v.toLowerCase();
    return v.length > 1 && v !== p.parse(v).root ? v.replace(/[\\/]+$/, '') : v;
  };
  const x = norm(a), y = norm(b), sep = p.sep;
  if (!p.isAbsolute(x) || !p.isAbsolute(y)) return null;
  if (x.startsWith(y.endsWith(sep) ? y : y + sep)) return 'inside';
  if (y.startsWith(x.endsWith(sep) ? x : x + sep)) return 'around';
  return null;
}

/* Whether a folder sits in one of the sandbox's own folders: as set, and as they were before a named Kosmos moved them
   (worlds.preWorldEnv), compared as relation() reads folders (links resolved, case folded on a Mac). */
function insideOwn(dir, env, before = env, platform = process.platform) {
  if (!dir) return false;
  const own = ownFolders(env, before, platform);
  const inOwn = (x) => own.some((d) => { const r = relation(x, d, platform); return r === 'same' || r === 'inside'; });
  if (!inOwn(dir)) return false;
  if (platform !== process.platform) return true;
  /* and where it lands: a link to a folder not made yet, anywhere on the path, is made through (kosmos#10018) */
  const lands = landing(dir);
  return lands !== TOO_MANY_LINKS && (lands === path.resolve(String(dir)) || inOwn(lands));
}
/* a sandbox folder counts as the sandbox's own only when it is away from the real install:
   not the account's profile or around it, and not the same as, around, or inside one of the product's own folders. A
   sandbox variable set at the real home (or at /) would otherwise make everything under it "own". The rest are
   reported as flagged rows by untrustedOwn(). */
const REAL_ANCHOR_KEYS = new Set(['data', 'workers', 'projects', 'launch', 'anchor', 'taskfiles', 'claude', 'agent-data', 'agent-workers', 'agent-projects']);
function realAnchors(env, platform) {
  const real = rootsFor(withoutSandbox(env), platform, accountProfile())
    .filter((r) => REAL_ANCHOR_KEYS.has(r.key) && typeof r.value === 'string' && !/^unresolved \(/.test(r.value)).map((r) => r.value);
  /* the account's own config and data trees, where every setting's default lives (the runners folder and
     XDG_DATA_HOME under ~/.local, gh and the secrets under ~/.config, the Mac's Library, Windows' AppData, and each
     agent program's dot folder). A sandbox folder at, around or inside one would make a real default look own. */
  const j = platform === 'win32' ? path.win32 : path.posix;
  const profile = accountProfile();
  /* every sign-in place itself (review 4 of kosmos#10018: not its top folder, which made the whole of ~/.cache an account
     tree for .cache/huggingface, so a correct sandbox kept under ~/.cache read NOT A SANDBOX; .config/gh and
     .local/share sit inside .config and .local, which are places themselves, so they change nothing) */
  const tops = [...new Set(['Library', 'AppData', ...SIGNIN_PLACES])];
  const trees = tops.map((t) => j.join(profile, t));
  /* kosmos#10018: Windows keeps the account's temp folder inside AppData (AppData\Local\Temp), where os.tmpdir() and
     every throwaway folder land, the CI runner's included. A folder INSIDE it is the sandbox's own; the temp folder
     itself, and everything else in AppData, stays an account tree. Mac and Linux keep temp outside these trees. */
  const temp = platform === 'win32' ? j.join(profile, 'AppData', 'Local', 'Temp') : null;
  /* every temp folder the real board writes in: Windows' account temp folder; os.tmpdir() and /tmp elsewhere. */
  /* Fixed ones always count. The caller's own (os.tmpdir() on a host of the same family, TEMP, TMP, TMPDIR) count
     too, since a board started from this environment writes there (a company C:\Temp, pam_tmpdir's /tmp/user/<uid>),
     except one strictly inside a sandbox variable: a tester who points TMPDIR into the sandbox does not make the sandbox
     a temp folder. A sandbox variable AT the caller's temp folder (pam_tmpdir's /tmp/user/<uid>) is refused: the real
     board's kosmos-* folders live there. The fixed ones still refuse /tmp, the account temp folders and their kosmos-* entries. */
  /* kosmos#10122: the known per-user and system temp folders join them. A caller temp folder strictly inside a sandbox
     folder is the sandbox's own (below), so a sandbox folder set AROUND a temp folder the shell already had made it
     read as not shared. Which of the two it is cannot be told from the environment, so the places such a folder
     lives are refused outright: pam_tmpdir's /tmp/user (its /tmp/user/<uid> is the person's TMPDIR), and on Windows a
     company C:\Temp and the system's own Temp folder. A sandbox folder at or around one of them is then not the
     sandbox's own, and the temp folder inside it stays real. Other places stay a stated limit (kosmos#10122), and so
     does a sandbox folder AT /tmp/user/<uid> with a TMPDIR strictly inside it. */
  /* review 1: C:\Windows\Temp always, and the Temp of SystemRoot or windir when it is a drive path (a rooted
     "\Windows" with no drive matched nothing, and one on another drive dropped C:'s). */
  const winRoots = [env.SystemRoot, env.SYSTEMROOT, env.windir, env.WINDIR].map((v) => winLocalForm(String(v || '').replace(/\//g, '\\'))).filter((v) => /^[A-Za-z]:[\\/]/.test(v));
  const fixed = platform === 'win32'
    ? [...new Set([temp, 'C:\\Temp', 'C:\\Windows\\Temp', ...winRoots.map((v) => j.join(v, 'Temp')),
      // review 2: a company Temp on the system drive when it is not C: (SystemDrive is "D:")
      ...[env.SystemDrive, env.SYSTEMDRIVE].map((v) => String(v || '')).filter((v) => /^[A-Za-z]:$/.test(v)).map((v) => v + '\\Temp')])]
    : ['/tmp', '/private/tmp', '/var/tmp', '/tmp/user'];
  const sameFamily = (process.platform === 'win32') === (platform === 'win32');
  const caller = [sameFamily ? os.tmpdir() : null, ...(platform === 'win32' ? [env.TEMP, env.TMP] : [env.TMPDIR])].filter((t) => t && j.isAbsolute(t))
    .filter((t) => !SANDBOX_VARS.some((k) => env[k] && relation(t, env[k], platform) === 'inside'));
  const temps = [...new Set([...fixed, ...caller])];
  return { profile, real, trees, temp, temps };
}
/* kosmos#10018 (Homer's rule): the real board and its agents keep live folders directly in the temp folder, every one
   named kosmos-<something> (kosmos-report-throttle, kosmos-agent-browser, kosmos-agy-throttle, kosmos-grok,
   kosmos-orgchart-read, the per-run kosmos-*- work folders and the board task files). A folder that is the temp
   folder, around it, or is or sits inside a kosmos-* entry directly under it is the product's, never the sandbox's
   own, on every platform. Matched by the prefix, so a name added later is refused too. */
function inProductTemp(d, anchors, platform) {
  const j = platform === 'win32' ? path.win32 : path.posix;
  const temps = [...(anchors.temps || (anchors.temp != null ? [anchors.temp] : []))];
  if (platform !== 'win32') {
    /* A Mac's real temp folder is the account's /var/folders/<a>/<b>/T, whatever TMPDIR the caller has (os.tmpdir()
       follows TMPDIR); the board started by launchd uses that one. Read it from the path itself, so no process runs.
       A folder at or around /var/folders/<a>/<b> is around one. */
    /* Every spelling of the path: as given, tidied (// and /./), and with its links followed on the host it judges;
       the disk ignores case, so the pattern does too. */
    const given = String(d);
    const forms = [given, path.posix.normalize(given), ...(platform === process.platform ? [realFromNearest(given), landing(given)] : [])]
      .map((f) => String(f).replace(/\/+$/, '') || '/');
    for (const s of forms) {
      if (/^(\/private)?\/var\/folders(\/[^/]+){0,2}$/i.test(s)) return true;
      const m = s.match(/^(\/private)?\/var\/folders\/[^/]+\/[^/]+\/T(?=\/|$)/i);
      if (m) {   // judged on this spelling itself: a link to a folder not made yet resolves only as far as the link
        const first = s.slice(m[0].length).split('/').filter(Boolean)[0];
        if (first === undefined || /^(kosmos-|tmux-)/i.test(first)) return true;
        temps.push(m[0]);
      }
    }
    temps.push('/tmp', '/private/tmp', '/var/tmp');
  }
  /* kosmos-* is the board's; tmux-* is the default tmux socket folder (tmux-<uid>), where the real server lives. */
  return temps.some((t) => {
    const r = relation(d, t, platform);
    if (r === 'same' || r === 'around') return true;
    // inside is decided below on every spelling, not by relation() alone: it cannot follow a link to nothing yet.
    /* The name is read where the folder lands: a link (or junction) named anything into /tmp/kosmos-x is kosmos-x.
       relation() resolved both sides, so the name check reads the resolved spellings too, on the host it judges. */
    const host = platform === process.platform;
    const ds = host ? [d, realFromNearest(d), landing(d)] : [d];
    const ts = host ? [t, realFromNearest(t)] : [t];
    return ds.some((dd) => ts.some((tt) => {
      const fold = (x) => (platform === 'darwin' ? String(x).toLowerCase() : platform === 'win32' ? winLocalForm(String(x).replace(/\//g, '\\')) : x);   // #10128 review 1: the name is read in the spelling relation() judged
      const rel = j.relative(fold(tt), fold(dd));
      if (!rel || rel.startsWith('..') || j.isAbsolute(rel)) return false;
      return /^(kosmos-|tmux-)/i.test(rel.split(/[\\/]/)[0]);
    }));
  });
}
/* Where a path lands when a link on it points at nothing yet (realFromNearest stops at such a link): the board makes
   the folder through it, so it lands at the link's target. Past 40 links (the most an OS follows) it answers
   TOO_MANY_LINKS, which trustedOwn refuses. Read-only (lstat, readlink). */
const TOO_MANY_LINKS = '\u0000too-many-links';   // landing() past 40 links: never a folder of the sandbox's own
function landing(p, hops = 40) {
  /* Resolved one piece at a time, as the OS does: each piece is looked up in the real folder reached so far, a link
     is replaced by its target (an absolute target restarts at its root, a relative one continues from the real
     folder holding the link), and '..' steps up from the real folder, never by text. Once a piece does not exist,
     the rest is what mkdir would make, so it is joined by text. */
  // Windows \\?\ and \??\ link targets, \\?\UNC and admin shares (#10128); an unmapped \\?\Volume{} stays absolute, so it
  // is never read as relative to the link's folder (review 2)
  const strip = (s) => winLocalForm(String(s).replace(/^\\\?\?\\/, '\\\\?\\'));
  const split = (s) => String(s).split(/[\\/]+/).filter((x) => x !== '');
  const given = strip(p);
  const start = path.isAbsolute(given) ? given : process.cwd() + path.sep + given;   // never path.join: it folds '..' by text
  let cur = path.parse(start).root || path.sep;
  const todo = split(start.slice(path.parse(start).root.length));
  while (todo.length) {
    const part = todo.shift();
    if (part === '.') continue;
    if (part === '..') { cur = path.dirname(cur); continue; }
    const next = path.join(cur, part);
    let st = null; try { st = fs.lstatSync(next); } catch { /* not made yet */ }
    if (!st) return path.join(next, ...todo);
    if (st.isSymbolicLink()) {
      if (--hops < 0) return TOO_MANY_LINKS;
      let to; try { to = strip(fs.readlinkSync(next)); } catch { return path.join(next, ...todo); }
      if (path.isAbsolute(to)) cur = path.parse(to).root || path.sep;
      todo.unshift(...split(path.isAbsolute(to) ? to.slice(path.parse(to).root.length) : to));
      continue;
    }
    cur = next;
  }
  return cur;
}

/* A folder is the sandbox's own only if it is, both as given and where it lands (a link to a folder not made yet is
   made through, so relation() alone, which stops at such a link, would judge the link's own spelling). */
function trustedOwn(d, anchors, platform) {
  if (platform !== process.platform) return trustedOwnAt(d, anchors, platform);
  // kosmos#10018 review 2: refused before landing() looks at it, so a share name is never looked up on the network
  if (platform === 'win32' && winUnmapped(d)) return false;
  const lands = landing(d);
  if (lands === TOO_MANY_LINKS) return false;
  return trustedOwnAt(d, anchors, platform) && (lands === path.resolve(String(d)) || trustedOwnAt(lands, anchors, platform));
}
function trustedOwnAt(d, anchors, platform) {
  if (platform === 'win32' && winUnmapped(d)) return false;   // kosmos#10128 review 2
  const p = relation(d, anchors.profile, platform);
  if (p === 'same' || p === 'around') return false;
  if (anchors.real.some((rv) => ['same', 'around', 'inside'].includes(relation(d, rv, platform)))) return false;
  if (inProductTemp(d, anchors, platform)) return false;
  const inTemp = anchors.temp != null && relation(d, anchors.temp, platform) === 'inside';
  return !(anchors.trees || []).some((t) => {
    const r = relation(d, t, platform);
    return r === 'same' || r === 'around' || (r === 'inside' && !inTemp);
  });
}
function ownFolders(env, before = env, platform = process.platform) {
  const anchors = realAnchors(env, platform);
  /* the board's own home is the sandbox's too when it is set away from the real install (a tester puts the
     runners and sign-in folders under it). The real home never passes trustedOwn. */
  const homes = platform === 'win32' ? [env.USERPROFILE, before.USERPROFILE] : [env.HOME, before.HOME];
  return [...new Set([...SANDBOX_VARS.flatMap((k) => [env[k], before[k]]), ...homes].filter(Boolean))].filter((d) => trustedOwn(d, anchors, platform));
}
function untrustedOwn(env, before = env, platform = process.platform) {
  const anchors = realAnchors(env, platform);
  /* the board's home, when moved: one inside the account's config or data trees is refused like a sandbox folder (the
     real home itself is the product's, judged by the rows). */
  const homeVar = platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const movedHome = env[homeVar] && relation(env[homeVar], anchors.profile, platform) !== 'same' && !trustedOwn(env[homeVar], anchors, platform)
    ? [[homeVar, env[homeVar]]] : [];
  /* A relative folder is not judged here: it is read against the folder the board starts in, which this tool does not
     know. Judged here, it was read against the folder the TOOL runs in, so the same environment answered differently
     from a checkout under the temp folder (the 0.8.49 release cut, whose tree is built there, read "shared" where
     every other run read "cannot tell"). relativeOwn below hands each one to the report as "cannot tell", so none is
     dropped: not every sandbox variable has a row that would say so (review 1). */
  return movedHome.concat(ownValues(env, before).filter(([, d]) => absoluteFor(platform)(d))
    .filter(([, d]) => !trustedOwn(d, anchors, platform)));
}
const absoluteFor = (platform) => (d) => (platform === 'win32' ? path.win32 : path.posix).isAbsolute(String(d));
function ownValues(env, before = env) {
  return SANDBOX_VARS.flatMap((k) => [[k, env[k]], [k, before[k]]]).filter(([, d], i, all) => d && all.findIndex(([k2, d2]) => d2 === d) === i);
}
/* every sandbox variable whose value is a relative folder: [name, value]. */
function relativeOwn(env, before = env, platform = process.platform) {
  return ownValues(env, before).filter(([, d]) => !absoluteFor(platform)(d));
}
/* A TMUX_TMPDIR is a socket folder of the sandbox's OWN only when it sits inside one of the sandbox's own folders; one
   inherited from the person's shell (create.js and linuxjob.js pass it to the agents) is the real server's. tmux's own
   default socket folder is /tmp (TMUX_TMPDIR unset): a TMUX_TMPDIR there is the person's real server even
   when /tmp is a sandbox folder. */
function ownSocketDir(env, before = env) {
  if (!env.TMUX_TMPDIR || samePath(env.TMUX_TMPDIR, '/tmp')) return false;
  return insideOwn(env.TMUX_TMPDIR, env, before);
}
/* the Mac/Linux launcher marks a tmux it picked itself (KOSMOS_TMUX_BIN_PICKED=1, and PICKED_AS names the
   value it picked): the engine/status.js rule, and install/kosmos re-picks the REAL tmux whenever the marker is set. */
function cliRepicks(env) { return env.KOSMOS_TMUX_BIN_PICKED === '1'; }
function launcherPick(env) {
  return cliRepicks(env) && !!env.AGENT_WORKFORCE_TMUX_BIN && env.KOSMOS_TMUX_BIN_PICKED_AS === env.AGENT_WORKFORCE_TMUX_BIN;
}

/* which tmux server the board's agents would be on: 'real', 'unknown', or 'no-real-found' (no sign of the real server was found, never proof).
   No file test can tell a stub from a small wrapper that runs the real tmux (an asdf shim), so this does not try: it says 'unknown' unless what it can read decides it, and with probe set it
   ASKS the chosen program for its session names and compares them with the real server's (probeTmux below). */
function tmuxVerdict(env, probe = null, before = env) {
  /* Whether the board's tmux is a stand-in (engine/sandbox.js audit's tmuxInert); a socket folder of its own decides
     before it (below). */
  let inert = Boolean(env.AGENT_WORKFORCE_TMUX_BIN);
  try { inert = require(path.join(ENGINE, 'sandbox')).audit(env).tmuxInert; } catch { /* the fallback above is the same rule */ }
  // a socket folder of its own decides first: every tmux the board runs (its own, a re-picked one, a bare tmux) talks to it.
  if (ownSocketDir(env, before)) return { verdict: 'no-real-found', why: 'TMUX_TMPDIR is a socket folder inside the sandbox\'s own folders' };
  if (!inert) return { verdict: 'real', why: 'no AGENT_WORKFORCE_TMUX_BIN and no socket folder of its own: the real tmux on the default socket (engine/sandbox.js refuses such a board unless told to start a half sandbox)' };
  if (cliRepicks(env)) return { verdict: 'real', why: 'KOSMOS_TMUX_BIN_PICKED=1: started through the kosmos command, the board takes the real tmux' };
  /* judged by the FILE the board would run: a bare name is found on PATH (bin/agent-supervisor.sh
     command -v), and a file whose real path is one of the places the engine looks for tmux is the real tmux. Read-only. */
  const bin = env.AGENT_WORKFORCE_TMUX_BIN;
  const binFile = /[\\/]/.test(bin) ? (isFile(bin) ? bin : null) : whichIn(env, bin);
  if (!binFile) return { verdict: 'real', why: 'AGENT_WORKFORCE_TMUX_BIN names no program found, so the tmux in the known places runs (bin/agent-supervisor.sh)' };
  if (isRealTmux(binFile)) return { verdict: 'real', why: 'AGENT_WORKFORCE_TMUX_BIN is the real tmux (' + binFile + ') on the default socket' };
  /* engine/runningas.js lists panes with a bare `tmux` from PATH, whatever AGENT_WORKFORCE_TMUX_BIN says: the real tmux there
     is the real server on the default socket; another program there cannot be judged, and the probe does not ask it. */
  /* Both ways of starting: as given (node server.js), and as install/kosmos leaves PATH, with the folder of an explicit
     AGENT_WORKFORCE_TMUX_BIN put first and its bundled tmux folder next (install/kosmos). Either one finding the real
     tmux decides. */
  const kosmosPath = /[\\/]/.test(bin) ? [path.dirname(bin), env.KOSMOS_HOME && path.join(env.KOSMOS_HOME, 'tmux', 'bin'), env.PATH].filter(Boolean).join(':') : null;
  const found = [whichIn(env, 'tmux'), kosmosPath && whichIn({ PATH: kosmosPath }, 'tmux')].filter(Boolean);
  const realOne = found.find((f) => realOf(f) !== realOf(binFile) && isRealTmux(f));
  const onPath = realOne || found.find((f) => realOf(f) !== realOf(binFile)) || null;
  const other = Boolean(onPath);
  if (other && isRealTmux(onPath)) return { verdict: 'real', why: 'engine/runningas.js lists panes with the tmux on PATH (' + onPath + '), the real tmux, on the default socket' };
  const pathNote = other ? { verdict: 'unknown', why: 'engine/runningas.js lists panes with the tmux on PATH (' + onPath + '), a program reading cannot judge (--probe-tmux asks AGENT_WORKFORCE_TMUX_BIN, not it)' } : null;
  if (!probe) return pathNote || { verdict: 'unknown', why: 'AGENT_WORKFORCE_TMUX_BIN is a program (' + binFile + '); reading it cannot say whether it is a stub or runs the real tmux (run again with --probe-tmux to ask it)' };
  const v = probe === probeTmux ? probeTmux(env, undefined, undefined, undefined, before) : probe(env);
  return v.verdict === 'no-real-found' && pathNote ? pathNote : v;
}
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const realOf = (f) => { try { return fs.realpathSync(f); } catch { return null; } };
function isRealTmux(f) { const r = realOf(f); return Boolean(r) && REAL_TMUX_PLACES.map(realOf).includes(r); }
/* The first file called `name` on this environment's PATH, as a bare `name` would find it; null when there is none. */
function whichIn(env, name) {
  for (const d of String(env.PATH || '').split(':').filter(Boolean)) {
    const f = path.join(d, name);
    if (isFile(f)) return f;
  }
  return null;
}

/* The real tmux to compare with: the first of the places the engine itself looks (engine/status.js and install/kosmos:
   Homebrew, then /usr/local, then the system's), by absolute path, never through this environment's PATH, which a
   sandbox may have pointed at its own stub. */
const REAL_TMUX_PLACES = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/home/linuxbrew/.linuxbrew/bin/tmux', '/usr/bin/tmux'];
/* --probe-tmux only: runs `<AGENT_WORKFORCE_TMUX_BIN> list-sessions` with the tested environment (TMUX and TMUX_PANE
   removed, as the board drops them) and the person's own `tmux list-sessions`, both reads. A session name in both means
   the real server; the real server listing sessions and none of them shared means its own; otherwise unknown. */
function probeTmux(env, run = require('node:child_process').spawnSync, places = REAL_TMUX_PLACES, exists = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }, before = env) {
  const names = (r) => (r && r.status === 0 && !r.error ? String(r.stdout || '').split('\n').map((x) => x.trim()).filter(Boolean) : null);
  const e = { ...env }; delete e.TMUX; delete e.TMUX_PANE;
  const fmt = ['list-sessions', '-F', '#{session_name}'];
  const realBin = places.find(exists);
  if (!realBin) return { verdict: 'unknown', why: 'no real tmux in ' + places.join(', ') + ' to compare with' };
  const same = (() => { try { return fs.realpathSync(realBin) === fs.realpathSync(env.AGENT_WORKFORCE_TMUX_BIN); } catch { return false; } })();
  if (same) return { verdict: 'real', why: 'AGENT_WORKFORCE_TMUX_BIN is the real tmux (' + realBin + ') on the default socket' };
  const mine = names(run(env.AGENT_WORKFORCE_TMUX_BIN, fmt, { env: e, encoding: 'utf8', timeout: 5000 }));
  // a probe that failed (an error, a timeout, a non-zero exit) looked at nothing, so it decides nothing.
  if (mine === null) return { verdict: 'unknown', why: 'AGENT_WORKFORCE_TMUX_BIN did not answer list-sessions, so it was not seen' };
  const realEnv = withoutSandbox(env); delete realEnv.TMUX; delete realEnv.TMUX_PANE; delete realEnv.TMUX_TMPDIR;
  /* A TMUX_TMPDIR that is not the sandbox's own is the person's own socket folder (ownSocketDir), so the real server is
     the one there, not the default socket. */
  if (env.TMUX_TMPDIR && !ownSocketDir(env, before)) realEnv.TMUX_TMPDIR = env.TMUX_TMPDIR;
  const real = names(run(realBin, fmt, { env: realEnv, encoding: 'utf8', timeout: 5000 }));
  if (!real || !real.length) return { verdict: 'unknown', why: 'the real tmux server lists no session to compare with' };
  const shared = mine.filter((n) => real.includes(n));
  if (shared.length) return { verdict: 'real', why: 'AGENT_WORKFORCE_TMUX_BIN lists the real server\'s sessions (' + shared.slice(0, 3).join(', ') + ')' };
  return { verdict: 'no-real-found', why: 'AGENT_WORKFORCE_TMUX_BIN lists none of the real server\'s ' + real.length + ' sessions' };
}

/* kosmos#10210: the Keychain read Claude Code itself makes for its sign-in, under `home`. Returns { bytes } (0 when
   the item is not found: security exits 44) or { error }. The item is counted from the buffer and the buffer wiped; it
   is never made a string, returned or printed, and stderr is not read. KOSMOS_PRINT_ROOTS_SECURITY_BIN names another
   program in place of /usr/bin/security, for tests: its answer comes back marked (standIn), and report() never takes
   a marked answer as a reading (review 1: a leftover export naming a script that exits 44 would otherwise read "none"). */
function readKeychainItem(home, item, env = process.env, run = require('node:child_process').spawnSync) {
  const standIn = env.KOSMOS_PRINT_ROOTS_SECURITY_BIN || '';
  const bin = standIn || '/usr/bin/security';
  const mark = (o) => (standIn ? { ...o, standIn } : o);
  let r;
  try { r = run(bin, ['find-generic-password', '-s', item, '-w'], { env: { ...env, HOME: home }, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); }
  catch (e) { return mark({ error: 'the read could not be started (' + ((e && e.code) || 'error') + ')' }); }
  if (!r) return mark({ error: 'no result' });
  let bytes = 0;
  const out = r.stdout;
  if (typeof out === 'string') bytes = Buffer.byteLength(out.replace(/\r?\n$/, ''));   // only if a caller's run() hands back text; the real read asks for none
  else if (out && out.length) {
    bytes = out.length;
    if (out[bytes - 1] === 10) { bytes -= 1; if (bytes && out[bytes - 1] === 13) bytes -= 1; }   // less the line end security adds
    if (typeof out.fill === 'function') out.fill(0);
  }
  if (r.error) return mark({ error: r.error.code === 'ENOENT' ? bin + ' is not on this computer' : r.error.code === 'ETIMEDOUT' ? 'no answer in 5 seconds' : 'the read failed (' + (r.error.code || 'error') + ')' });
  if (r.signal) return mark({ error: 'the read was ended by ' + r.signal });
  if (r.status === 0 && bytes > 0) return mark({ bytes });
  if (r.status === 44) return mark({ bytes: 0 });   // errSecItemNotFound: no such item in the keychains this HOME searches
  if (r.status === 0) return mark({ error: 'the item was found, and it is empty' });   // found is not "none" (review 1)
  return mark({ error: 'security ended with ' + r.status });
}

function report(env = process.env, platform = process.platform, opts = {}) {
  /* a pane in a named Kosmos inherits that world's roots (under the real data root) and a marker
     recording the roots before it. The engine's own worlds.preWorldEnv puts those back; whether this is a sandbox at all
     is decided on that, so a named Kosmos of the real install is the product, and a named Kosmos of a sandbox is the
     sandbox. */
  const worlds = require(path.join(ENGINE, 'worlds'));
  const li = require(path.join(ENGINE, 'launchidentity'));
  const marker = (() => { try { return env[worlds.PRE_WORLD_ROOTS_ENV_VAR] !== undefined; } catch { return false; } })();
  /* The marker describes this environment only while its three roots are still the ones that world sets
     (worlds.envOverridesFor). A board reads its roots straight from its environment (worldenv's baseRoot), so roots a
     tester set over an inherited marker are the roots it uses, and the marker is not put back. */
  let inherited = false;
  if (marker) {
    const pre = worlds.preWorldEnv(env);
    const w = env[li.WORLD_ENV_VAR];
    let own = null;
    // store.dataRootFor, as the rows use: worlds.baseRoot is the same rule but answers a test root inside a test (#5418).
    try { own = w ? worlds.envOverridesFor(store.dataRootFor(platform, pre.AGENT_WORKFORCE_HOME || (platform === 'win32' ? pre.USERPROFILE : pre.HOME) || os.homedir(), pre), { id: w }) : null; } catch { own = null; }
    inherited = Boolean(own) && worlds.WORLD_ROOT_ENV_VARS.every((k) => own[k] && env[k] && samePath(env[k], own[k], platform));
  }
  const base = inherited ? worlds.preWorldEnv(env) : env;
  /* What the board's os.homedir() answers under `env` (USERPROFILE on Windows, HOME elsewhere), and the account's own
     profile for the product's baseline. */
  const homeUnder = platform === 'win32' ? (env.USERPROFILE || os.homedir()) : (env.HOME || os.homedir());
  /* a relative folder is read against whatever folder the board is started in, so it is
     not decided here: it is unresolved, which is always marked (dataRootFor already refuses one). */
  const pj = platform === 'win32' ? path.win32 : path.posix;
  const absolute = (rows) => rows.map((r) => (typeof r.value === 'string' && !/^unresolved \(/.test(r.value) && !pj.isAbsolute(r.value)
    ? { ...r, value: 'unresolved (a relative path, read against the folder the board starts in: ' + r.value + ')' } : r));
  const mine = absolute(rootsFor(env, platform, homeUnder));
  const real = rootsFor(withoutSandbox(env), platform, accountProfile());
  const rows = mine.map((r) => {
    const productValue = (real.find((x) => x.key === r.key) || {}).value;
    /* The board's own home: the import scan walks it, so a home AROUND the real one reaches it too; one inside it does
       not. The Claude folder is that exact folder. */
    const rel = productValue === undefined ? null : r.tree ? relation(r.value, productValue, platform)
      : r.key === 'board-home' ? (() => { const x = relation(r.value, productValue, platform); return x === 'inside' ? null : x; })()
      : (samePath(r.value, productValue, platform) ? 'same' : null);
    if (r.key === 'board-claude' || r.key.startsWith('set:') || (r.key === 'runners' && !r.installed)) { const outside = !insideOwn(r.value, env, base, platform); return { ...r, realInstall: outside, relation: outside ? 'outside the sandbox\'s own folders (put it inside its data, workers, projects, launch or home folder)' : null }; }
    return { ...r, realInstall: Boolean(rel), relation: rel };
  });
  const baseRows = inherited ? rootsFor(base, platform, homeUnder) : null;
  /* sandboxed when one of the five folder variables is set or a folder already differs from the product's,
     read on the environment before any named Kosmos. A tmux program alone does not make a sandbox (the CLI
     exports a real one for the product, and a person may choose a small shim). */
  const sandboxed = SANDBOX_VARS.some((k) => base[k])
    || (baseRows || rows).some((r) => { const pv = (real.find((x) => x.key === r.key) || {}).value; return pv !== undefined && !samePath(r.value, pv, platform); });
  const notes = [];
  if (inherited) notes.push('This environment is a named Kosmos (' + (env.KOSMOS_WORLD || 'a world') + ') of ' + (sandboxed ? 'a sandbox' : 'this install') + ': its folders sit under that one\'s.');
  else if (marker) notes.push('A named Kosmos marker (' + worlds.PRE_WORLD_ROOTS_ENV_VAR + ') is inherited, but its folders were set over it, so the board uses the folders listed here.');
  if (platform === 'win32') {
    /* kosmos#10188: the folder is the engine's own answer (win32job.sandboxBootPath, which prefixFor reads): only a
       sandbox that names its own anchor uses KosmosSandbox\ and refuses a real agent's name; any other isolation still
       shares the person's \Kosmos\ folder. */
    let ownFolder = false;
    try { ownFolder = Boolean(require(path.join(ENGINE, 'win32job')).sandboxBootPath(env)); } catch { ownFolder = false; }
    if (ownFolder) notes.push('Scheduled tasks: always the one real Task Scheduler. This board\'s agents get real tasks in their own folder (\\KosmosSandbox\\..., kosmos#10188), and it refuses an agent whose name a real agent already has.');
    else notes.push('Scheduled tasks: always the one real Task Scheduler (\\Kosmos\\...). A sandbox board\'s agents get real tasks named after them, so in the default world a sandbox agent with a real agent\'s name REPLACES that agent\'s task: use names no real agent has. (A board with its own AGENT_WORKFORCE_DATA uses \\KosmosSandbox\\ instead, kosmos#10188.)');
    if (!env.AGENT_WORKFORCE_DATA && env.LOCALAPPDATA) notes.push('The update anchor follows LOCALAPPDATA here. Never launch Kosmos.exe with a changed LOCALAPPDATA to test: it hands off to the installed copy, which re-registers the real board tasks against that anchor (kosmos#9985).');
  }
  if (platform !== 'win32' && cliRepicks(env) && !launcherPick(env)) {
    notes.push('KOSMOS_TMUX_BIN_PICKED=1 is set but does not name this tmux (inherited from an agent\'s pane?): started through the kosmos command, the board re-picks the REAL tmux over AGENT_WORKFORCE_TMUX_BIN. Unset KOSMOS_TMUX_BIN_PICKED and KOSMOS_TMUX_BIN_PICKED_AS to keep a stub.');
  }
  let sandboxVerdict = null;
  let auditFailed = null;
  try { sandboxVerdict = require(path.join(ENGINE, 'sandbox')).audit(env); } catch (e) { sandboxVerdict = null; auditFailed = String(e && e.message || e); }
  // A folder that could not be resolved is marked cannot tell, never left quiet.
  const unresolved = (r) => /^unresolved \(/.test(String(r.value));
  const flagged = sandboxed ? rows.filter((r) => r.realInstall) : [];
  // a sandbox folder set at, around or inside the real install is itself a real-install folder.
  if (sandboxed) for (const [k, d] of untrustedOwn(env, base, platform)) {
    flagged.push({ key: 'own:' + k, label: 'a sandbox folder (' + k + ') that is, holds, or sits in the real install\'s folders', value: d, source: k });
  }
  const unknown = sandboxed ? rows.filter((r) => !r.realInstall && unresolved(r)) : [];
  if (sandboxed) for (const [k, d] of relativeOwn(env, base, platform)) {
    unknown.push({ key: 'own:' + k, label: 'a sandbox folder (' + k + ') given as a relative path', value: 'unresolved (a relative path, read against the folder the board starts in: ' + d + ')', source: k });
  }
  /* macOS: every board registers its agents in the account's one gui/<uid> domain, so only the label keeps a sandbox's
     agents apart from the real ones. engine/create.js launchScopeFor decides it, with the inputs a live board reads. */
  const launchRow = rows.find((r) => r.key === 'launch');
  if (sandboxed && platform === 'darwin' && launchRow && !launchRow.realInstall && !unresolved(launchRow)) {
    const label = { key: 'labels', label: 'the launchd labels its agents register under (one domain per account)' };
    try {
      const create = require(path.join(ENGINE, 'create'));
      const world = env[li.WORLD_ENV_VAR] || li.DEFAULT_WORLD_ID;
      const scope = create.launchScopeFor({ world, platform: 'darwin', live: true, folder: launchRow.value,
        account: create.accountLaunchAgentsDir(), hasScopedJob: create.folderHasScopedJob, hasBareJob: create.folderHasBareJob });
      if (li.isDefaultWorld(scope)) {
        flagged.push({ ...label, value: 'com.kosmos.agent.<name>, the real board\'s', source: 'this launch folder already holds a bare-labelled job, so the board keeps bare labels (engine/create.js folderHasBareJob)' });
      } else if (!scope.startsWith('launch-')) {
        let real = null;
        try { real = fs.existsSync(worlds.worldBaseDir(store.dataRootFor(platform, accountProfile(), withoutSandbox(env)), { id: scope })); } catch { real = null; }
        const row = { ...label, value: 'com.kosmos.agent.<name>+' + scope, source: 'KOSMOS_WORLD=' + scope + ' names the world the labels carry' + (real ? ', and the real install has that world' : real === false ? '' : '; whether the real install has it could not be read') };
        if (real) flagged.push(row); else if (real === null) unknown.push({ ...row, value: 'cannot tell' });
      }
    } catch (e) {
      unknown.push({ ...label, value: 'cannot tell', source: 'engine/create.js could not be read (' + (e && e.message) + ')' });
    }
  }
  /* systemctl --user names units in the person's REAL user manager; the board refuses to use
     it only while linuxjob's own rule says so (AGENT_WORKFORCE_LAUNCH set and no AGENT_WORKFORCE_SYSTEMD_DIR). */
  if (sandboxed && platform === 'linux' && !require(path.join(ENGINE, 'linuxjob')).sandboxedWithoutSystemdFor(env)) {
    flagged.push({ key: 'systemd', label: 'the user manager systemctl --user acts on, by unit name', value: 'the real one',
      source: env.AGENT_WORKFORCE_SYSTEMD_DIR ? 'AGENT_WORKFORCE_SYSTEMD_DIR is set, which turns real systemctl --user back on (engine/linuxjob.js)' : 'no AGENT_WORKFORCE_LAUNCH (engine/linuxjob.js)' });
  }
  /* macOS keeps a Claude sign-in in the Keychain under a name from CLAUDE_CONFIG_DIR alone, not HOME
     (engine/loginexpiry.js serviceNameFor), and a default-account agent's plist passes none (engine/create.js), so a
     sandbox's default-account agents ask for the item the person's own default account uses. */
  /* kosmos#10210: the NAME is shared, but whether an agent can READ the item is another matter, and the row said "the
     real one" from the name alone. Claude Code reads it by running /usr/bin/security find-generic-password -s <item> -w,
     and which keychains that searches follows HOME: under a sandbox HOME it finds nothing (measured 2026-12-06: exit 44,
     0 bytes; under the account's own HOME, the item), so those agents have NO Claude sign-in, the opposite of the row.
     The row now says only what it knows. Run plainly, this tool starts no process (round 9), so:
       the agents' HOME is the account's own  -> flagged as before: the read is the account's own read
       any other HOME                         -> CANNOT TELL, with how to find out
     and with --read-keychain (opts.readKeychain) the read is MADE, the way Claude Code makes it, under the HOME the
     agents get (readKeychainItem: bytes are counted and wiped, never kept or printed), and the row says what it found:
       found      -> flagged (a Mac whose keychain search does not follow HOME)
       not found  -> a note (no Keychain sign-in here; not shared, so not counted) ONLY when the control below finds
                     the item; otherwise cannot tell
       no answer  -> cannot tell (the tool could not run, or did not answer).
     A HOME that is not an absolute path is never read with: security would resolve it against this tool's folder and
     an agent against its own (review 3). */
  if (sandboxed && platform === 'darwin') {
    let item = 'Claude Code-credentials';
    try { item = require(path.join(ENGINE, 'loginexpiry')).serviceNameFor(null); } catch { /* the engine's name, as above */ }
    const label = 'the Claude sign-in its default-account agents use (the Keychain item ' + item + ')';
    const named = 'a default-account agent gets no CLAUDE_CONFIG_DIR, and the Keychain item is named by that alone; an agent on its own account has its own';
    const agentsHome = env.AGENT_WORKFORCE_HOME || homeUnder;   // the HOME a default-account agent's plist sets (rootsFor)
    const ownHome = samePath(agentsHome, accountProfile(), platform);
    // review 2: a reader that throws is no reading, never the end of the report
    const ask = (h) => { try { return (opts.keychainRead || readKeychainItem)(h, item, env); } catch (e) { return { error: 'the read threw (' + ((e && e.code) || 'error') + ')' }; } };
    const relHome = !path.isAbsolute(String(agentsHome)) && !(platform !== process.platform && /^([A-Za-z]:[\\/]|\/)/.test(String(agentsHome)));
    const got = opts.readKeychain && !relHome ? ask(agentsHome) : null;
    /* review 2: "nothing found" needs a CONTROL. From a session that cannot reach the login keychain at all (ssh, a
       locked keychain) security says "not found" for every HOME, and a sandbox would read "none" while its agents, in
       the person's own session, do use the item. So nothing found is believed only when the same read, with the
       account's own HOME, finds the item from here. With the account's own HOME as the agents', there is no such
       control, and nothing found is undecided. */
    const nothing = !!got && !got.standIn && got.bytes === 0;
    const control = nothing && !ownHome ? ask(accountProfile()) : null;
    const controlFound = !!control && !control.standIn && Number.isFinite(control.bytes) && control.bytes > 0;
    const how = 'read as Claude Code reads it (security find-generic-password) with the agents\' HOME, ' + agentsHome;
    if (relHome) {
      unknown.push({ key: 'login', label, value: 'cannot tell', source: named + '. The agents\' HOME here (' + agentsHome + ') is not a full path, so it means one folder to this tool and another to an agent started elsewhere: no read made with it says what an agent finds' });
    } else if (got && got.standIn) {
      // Never a reading: a program named by the environment answered, not /usr/bin/security.
      const said = Number.isFinite(got.bytes) ? (got.bytes > 0 ? 'the item is there (' + got.bytes + ' bytes, not shown)' : 'nothing found') : ((got.error) || 'no reading');
      unknown.push({ key: 'login', label, value: 'cannot tell', source: named + '. KOSMOS_PRINT_ROOTS_SECURITY_BIN is set, so ' + got.standIn + ' was asked in place of /usr/bin/security, with the agents\' HOME, ' + agentsHome + ', and answered: ' + said + '. That is not the Keychain\'s answer: unset it and run again' });
    } else if (!opts.readKeychain && ownHome) {
      flagged.push({ key: 'login', label, value: 'the real one', source: named + '. The agents\' HOME (' + agentsHome + ') is the account\'s own, so the read Claude Code makes finds the account\'s item (not read here; --read-keychain makes the read)' });
    } else if (!opts.readKeychain) {
      unknown.push({ key: 'login', label, value: 'cannot tell', source: named + '. But Claude Code reads it with security find-generic-password, which searches the keychains of HOME, and the agents\' HOME here is ' + agentsHome + ', not the account\'s. Not read in this run. (On the one Mac where it was measured, kosmos#10210, such a read found nothing, so those agents had no Claude sign-in at all.) Run again with --read-keychain to make the read here (it starts /usr/bin/security; the item is counted, never shown)' });
    } else if (got && Number.isFinite(got.bytes) && got.bytes > 0) {
      flagged.push({ key: 'login', label, value: 'the real one', source: named + '. ' + how + ': the item is there (' + got.bytes + ' bytes, not shown)' });
    } else if (nothing && controlFound) {
      notes.push('Claude sign-in: no Keychain sign-in for default-account agents. The Keychain item ' + item + ' is named the same for every board, but ' + how + ', finds nothing, while the same read with the account\'s own HOME finds the item from this session (the control). So a default-account agent started with that HOME does not get the real account\'s Keychain sign-in, and has none of its own there. This says nothing of a sign-in in the environment or in a file under that HOME, and an agent on its own account has its own.');
    } else if (nothing) {
      unknown.push({ key: 'login', label, value: 'cannot tell', source: named + '. ' + how + ', finds nothing, but ' + (ownHome ? 'that HOME is the account\'s own, so there is no second read to compare it with'
        : control && control.bytes === 0 && !control.standIn ? 'the same read with the account\'s own HOME finds nothing either'
          : 'the same read with the account\'s own HOME, the control, gave no answer (' + ((control && control.error) || 'no reading') + '), so there is nothing to compare it with') + ': either this account has no Keychain sign-in, or this session cannot reach the login keychain (over ssh, or while it is locked), and an agent started in the person\'s own session may still find it' });
    } else {
      unknown.push({ key: 'login', label, value: 'cannot tell', source: named + '. ' + how + ', gave no answer (' + ((got && got.error) || 'no reading') + ')' });
    }
  }
  /* Linux: what the account shares with any board it runs, which no environment moves: the keyring (the D-Bus Secret
     Service gh and other programs read, found at /run/user/<uid>/bus from the uid alone), the per-user runtime folder
     (install/kosmos and engine/linuxjob.js ensureRuntimeDir set /run/user/<uid> when it is unset), and ~/.ssh, which
     ssh reads through the passwd entry whatever HOME says. The Linux counterpart of the Mac Keychain row: a sandbox under
     the same account shares them, and says so: when this account has a real install (its product data folder exists).
     Under an account with no install of its own there is nothing of the person's to share. */
  /* kosmos#10018: the account shares more than a Kosmos install: its ~/.ssh, its Claude folder and its keyring are the
     person's whether or not they ever started Kosmos. So the account rows fire when any of them exists, not only the
     product's data folder. (opts.accountHasInstall still decides it outright, for tests.) */
  const accountHasInstall = typeof opts.accountHasInstall === 'boolean' ? opts.accountHasInstall : (() => {
    const real = rootsFor(withoutSandbox(env), platform, accountProfile()).find((x) => x.key === 'data');
    const j = platform === 'win32' ? path.win32 : path.posix;
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    const places = [real && real.value, j.join(accountProfile(), '.ssh'), j.join(accountProfile(), '.claude'),
      uid !== null && platform === 'linux' ? '/run/user/' + uid + '/bus' : null].filter(Boolean);
    return places.some((p) => { try { fs.statSync(p); return true; } catch { return false; } });
  })();
  /* kosmos#10018: the temp folder the sandbox's board and agents write in (os.tmpdir(): TEMP or TMP on Windows, TMPDIR
     elsewhere) holds the live folders every board on the account shares (kosmos-report-throttle, kosmos-agent-browser,
     kosmos-agy-throttle, kosmos-grok, kosmos-orgchart-read). Unless it is inside the sandbox's own folders, the sandbox
     shares them with the real board. With none set, the default is the account's own temp folder. */
  if (sandboxed) {
    /* Every variable a program reads for it: TEMP and TMP on Windows (Node reads TEMP first, GetTempPath and git
       read TMP first), TMPDIR elsewhere, and TMP or TEMP there too when set. Each must be inside the sandbox. */
    const must = platform === 'win32' ? ['TEMP', 'TMP'] : ['TMPDIR'];
    const ifSet = platform === 'win32' ? [] : ['TMP', 'TEMP'];
    for (const k of [...must, ...ifSet.filter((v) => env[v])]) {
      const tmp = env[k];
      if (tmp && insideOwn(tmp, env, base, platform)) continue;
      flagged.push({ key: 'tmpdir:' + k, label: 'the temp folder its board writes in (' + k + ')', value: tmp || 'unset: the account\'s default',
        source: 'it holds the live folders every board on the account shares (kosmos-report-throttle, kosmos-agent-browser and others); set it inside one of these sandbox folders: ' + SANDBOX_VARS.join(', ') + ' (set one if none is). A temp folder only inside a moved ' + (platform === 'win32' ? 'USERPROFILE' : 'HOME') + ' still counts as shared. Its agents, started by launchd, systemd or a Windows task, use the account\'s own temp folder whatever this says: the account rows above cover them' });
    }
    /* Windows: gh and other tools keep sign-ins under APPDATA (gh: %APPDATA%\GitHub CLI). One left at the account's
       is the person's, whatever USERPROFILE says. (LOCALAPPDATA is judged by the update anchor's row: never move it
       to test, see the notes.) */
    if (platform === 'win32' && !(env.APPDATA && insideOwn(env.APPDATA, env, base, platform))) {
      flagged.push({ key: 'appdata', label: 'the folder its tools keep sign-ins in (APPDATA)', value: env.APPDATA || 'unset: the account\'s default',
        source: 'gh keeps its sign-in in %APPDATA%\\GitHub CLI; set APPDATA inside the sandbox. Its agents run as tasks under the account and use its own APPDATA: the credman and claude rows cover them' });
    }
  }
  /* Windows: gh and Git Credential Manager keep sign-ins in the account's Credential Manager, which no folder moves. The
     counterpart of the Mac Keychain and Linux keyring rows: a sandbox under the same account uses the person's. */
  if (sandboxed && platform === 'win32' && accountHasInstall) {
    flagged.push({ key: 'credman', label: 'the sign-ins this account keeps in Windows Credential Manager (gh, Git Credential Manager)', value: 'the real ones',
      source: 'the same account: Credential Manager belongs to the account, not to a folder; run the sandbox as another account to separate them' });
  }
  /* Judging Windows from a Mac or Linux host cannot read the sandbox's folders, so its links are not walked. */
  if (sandboxed && platform === 'win32' && process.platform !== 'win32') {
    unknown.push({ key: 'link-host', label: 'links in the sandbox\'s sign-in places', value: 'not read', source: 'a Windows sandbox judged from another computer: its folders can only be read on Windows' });
  }
  /* kosmos#10018: the D-Bus session bus (the keyring gh and Secret Service clients read) is passed to every program the
     board starts (engine/childenv.js). Without systemd it is not at /run/user/<uid>/bus (unix:abstract=, /tmp/dbus-*),
     so the account row above cannot see it. Set, it is the person's unless it is a unix:path= inside the sandbox. */
  if (sandboxed && platform !== 'win32' && env.DBUS_SESSION_BUS_ADDRESS) {
    const m = String(env.DBUS_SESSION_BUS_ADDRESS).match(/^unix:path=([^,;]+)/);
    if (!(m && insideOwn(m[1], env, base, platform))) {
      flagged.push({ key: 'dbus', label: 'the session bus its programs reach the keyring through (DBUS_SESSION_BUS_ADDRESS)', value: env.DBUS_SESSION_BUS_ADDRESS,
        source: 'engine/childenv.js passes it on; a bus outside the sandbox is the person\'s keyring. Unset it, or start a bus of the sandbox\'s own' });
    }
  }
  if (sandboxed && platform === 'linux' && accountHasInstall) {
    flagged.push({ key: 'account', label: 'what this account shares with every board it runs (the keyring over D-Bus, /run/user/<uid>, ~/.ssh)', value: 'the real ones',
      source: 'the same account: found from the uid, not the environment; run the sandbox as another account to separate them' });
  }
  /* a real board's port. install/kosmos starts this account's board on 16180 for uid 501 and on
     16181 + (uid % 3999) for any other account, and 16180 is uid 501's board on any Mac. server.js listens on
     Number(PORT || 16180); its agents call Number(PORT) || 16180 (engine/create.js), so PORT=0 or a word listens on
     one port and points the agents at 16180. Either one on a real board's port is flagged. */
  if (sandboxed) {
    const uid = opts.uid !== undefined ? opts.uid : (typeof process.getuid === 'function' ? process.getuid() : null);
    const real = new Set([16180]);
    if (platform !== 'win32' && Number.isInteger(uid) && uid !== 501) real.add(16180 + 1 + (uid % 3999));
    const listens = Number(env.PORT || 16180), calls = Number(env.PORT) || 16180;
    /* KOSMOS_PORT is what the agents and the kosmos command use (install/kosmos: PORT=KOSMOS_PORT, else this
       account's port, so a board started through it listens there whatever PORT says). */
    const own = Number.isInteger(uid) && uid !== 501 && platform !== 'win32' ? 16180 + 1 + (uid % 3999) : 16180;
    /* which way the board is started cannot be read, so both are judged: `node server.js` listens on PORT, and
       the kosmos command on KOSMOS_PORT, else this account's port, whatever PORT says. */
    const ports = [listens, calls, Number(env.KOSMOS_PORT) || own];
    /* kosmos#10018: a board under ANOTHER account (the case a sandbox under another account is for) is on that account's port, anywhere
       install/kosmos can hand one out: 16180 to 16180 + 3999. Any of those is a real board's. */
    const hit = ports.find((n) => real.has(n) || (n >= 16180 && n <= 16180 + 3999));
    if (hit !== undefined) flagged.push({ key: 'port', label: 'the port the board listens on, or its agents call', value: hit + ', a real board\'s',
      source: (env.PORT ? 'PORT=' + env.PORT : 'no PORT') + (env.KOSMOS_PORT ? ', KOSMOS_PORT=' + env.KOSMOS_PORT : '') + ' (server.js listens on PORT, else 16180; agents call PORT, else 16180; install/kosmos: this account\'s board on ' + [...real].join(' or ') + ')' });
  }
  /* the kosmos command with no KOSMOS_HOME runs the install it lives in, the real one (install/kosmos: its
     own folder), and there removes the real board's stop marker, writes its pid file and runs its app. How the board
     will be started cannot be read, so an unset KOSMOS_HOME is flagged: set it inside the sandbox, or it is not one. */
  if (sandboxed && platform !== 'win32' && !env.KOSMOS_HOME) {
    flagged.push({ key: 'kosmos-home', label: 'the install the kosmos command starts the board from', value: 'the real one (the folder the kosmos command lives in)',
      source: 'no KOSMOS_HOME (install/kosmos: its own folder; there it removes board.stopped, writes board.pid and runs app/server.js)' });
  }
  /* sign-ins carried in the environment. bin/agent-supervisor.sh hands GH_TOKEN and
     CLOUDFLARE_API_TOKEN to every agent pane, gh reads GH_TOKEN or GITHUB_TOKEN before its folder, and Claude Code
     reads CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY. One inherited from the person's shell is their real sign-in,
     whatever folders the sandbox moved. The value is never printed. */
  if (sandboxed) for (const k of Object.keys(env).filter((n) => SIGNIN_VARS.includes(n.toUpperCase()) || SIGNIN_SHAPE.test(n)).sort()) {
    if (env[k]) flagged.push({ key: 'token:' + k, label: 'a sign-in in the environment (' + k + '): gh, Claude Code and the agent supervisor read it from the process that starts them', value: 'set (not shown)', source: k });
  }
  let tmux = null;
  if (sandboxed && platform !== 'win32') {
    tmux = tmuxVerdict(env, opts.probeTmux ? (opts.probe || probeTmux) : null, base);
    const row = { key: 'tmux', label: 'the agents\' terminal server (tmux)', value: tmux.verdict === 'real' ? 'the real one' : tmux.verdict === 'unknown' ? 'cannot tell' : 'no sign of the real one found', source: tmux.why };
    if (tmux.verdict === 'real') flagged.push(row);
    else if (tmux.verdict === 'unknown') unknown.push(row);
  }
  /* a board engine/sandbox.js refuses to start (a half sandbox) is never quiet, whatever the rows say: the
     tester's next step fails. Counted as cannot tell, with the reason. */
  if (sandboxed && sandboxVerdict && sandboxVerdict.partial) {
    unknown.push({ key: 'refused', label: 'whether the board starts at all', value: 'cannot tell', source: 'engine/sandbox.js counts this a half sandbox and refuses to start it' });
  }
  if (sandboxed && auditFailed) unknown.push({ key: 'audit', label: 'whether the board starts at all', value: 'cannot tell', source: 'engine/sandbox.js could not be read: ' + auditFailed });
  /* A link inside the sandbox's sign-in places to a real one (a tester sharing ~/.codex, or only
     ~/.claude/.credentials.json, with the agents) makes the agents use and refresh the person's real sign-ins. Every
     default sign-in place under the sandbox's homes, and every folder setting the sandbox points inside itself, is
     walked (a bounded depth and count), and every link in it is judged where it lands. A link to nothing yet is cannot
     tell: the first sign-in writes through it. Read-only: lstat, readdir and realpath. kosmos#10018: on Windows too
     (Node reads a junction as a link), with USERPROFILE as a home: a sandbox under the account temp folder is trusted
     there, so its sign-in places must be walked. Only on the host it judges; another host cannot read its folders. */
  if (sandboxed && (platform !== 'win32' || process.platform === 'win32')) {
    const own = ownFolders(env, base, platform).map(realFromNearest);
    const stays = (f) => own.some((d) => ['same', 'inside'].includes(relation(f, d, platform)));
    const homes = [...new Set([env.HOME, env.AGENT_WORKFORCE_HOME, platform === 'win32' ? env.USERPROFILE : null].filter(Boolean))].filter((h) => insideOwn(h, env, base, platform));
    /* Windows tools keep sign-ins under AppData too (gh in AppData\Roaming\GitHub CLI): walk the sandbox homes'
       AppData, and APPDATA / LOCALAPPDATA when they point inside the sandbox's own folders. */
    const winData = platform !== 'win32' ? [] : [...homes.flatMap((h) => [path.join(h, 'AppData', 'Roaming'), path.join(h, 'AppData', 'Local')]),
      ...[env.APPDATA, env.LOCALAPPDATA].filter((v) => v && insideOwn(v, env, base, platform))];
    const starts = [...homes.flatMap((h) => SIGNIN_PLACES.map((rel) => path.join(h, rel))), ...winData,
      ...rows.filter((r) => r.key.startsWith('set:') && !r.realInstall && path.isAbsolute(String(r.value))).map((r) => String(r.value)),
      ...(env.TMUX_TMPDIR && ownSocketDir(env, base) ? [env.TMUX_TMPDIR] : [])];   // a link to the real socket in its own socket folder
    /* A link that lands inside the sandbox is followed from where it lands (it may hold a link out). A folder is read
       once at the most depth it is reached with; a folder left unread at the depth limit, or past the folder budget,
       makes the answer cannot tell. Files are only lstat'ed, so a large sandbox home costs one call per entry. */
    const depthAt = new Map(); let folders = LINK_WALK_MAX_FOLDERS; let deep = null; let cut = false; const packages = new Map(); const cutShort = new Set();
    const isPackageName = (b) => PACKAGE_TREES.some((n) => platform === 'win32' ? b.toLowerCase() === n : b === n);
    const isPackageTree = (at) => isPackageName(path.basename(at));
    /* Judged only below the sandbox's own folder that holds it, so a sandbox that itself sits under a node_modules path
       (a repo's node_modules/.cache) still has its workspace links followed. */
    const inPackageTree = (p) => {
      const home = own.filter((d) => ['same', 'inside'].includes(relation(p, d, platform))).sort((a, b) => b.length - a.length)[0];
      return path.relative(home || path.parse(String(p)).root, String(p)).split(/[\\/]/).some(isPackageName);
    };
    const startReals = new Set(starts.map((s) => { try { return fs.realpathSync.native(s); } catch { return null; } }).filter(Boolean));
    /* kosmos#10018: a package folder (not a start place or a chosen folder) is read at its top level, and one level
       further inside an @scope or .bin folder, so a link put there is still judged. A link from there that lands in the sandbox
       outside every package folder (a workspace link) is followed in full; one that lands in a package folder (the pnpm
       store) is not. A folder below that is not read: its package folder is counted in the note. shallow is 'top' or
       'scope'; pkg is the package folder a shallow read belongs to. */
    const walk = (at, depth, start = false, shallow = false, pkg = null) => {
      let st; try { st = fs.lstatSync(at); } catch { return; }
      if (st.isSymbolicLink()) {
        let lands = null; try { lands = fs.realpathSync.native(at); } catch { /* a link to nothing */ }
        if (!lands) unknown.push({ key: 'link:' + at, label: 'a link in a sign-in place that leads nowhere yet', value: at, source: 'the first sign-in writes through it, to wherever it points' });
        else if (!stays(lands)) flagged.push({ key: 'link:' + at, label: 'a link in a sign-in place that leads out of the sandbox', value: at + ' -> ' + lands, source: 'a link out of the sandbox' });
        else if (!shallow || !inPackageTree(lands)) walk(lands, depth, start);
        else { let dir = false; try { dir = fs.statSync(lands).isDirectory(); } catch { /* gone */ } if (dir) cutShort.add(pkg); }
        return;
      }
      if (!st.isDirectory()) return;
      if (shallow) {
        if (shallow === 'top' && (path.basename(at).startsWith('@') || path.basename(at) === '.bin')) {
          let inner = []; try { inner = fs.readdirSync(at); } catch { cutShort.add(pkg); return; }
          folders -= inner.length; if (folders < 0) { cut = true; return; }
          for (const n of inner) walk(path.join(at, n), depth - 1, false, 'scope', pkg);
        } else cutShort.add(pkg);
        return;
      }
      if (!start && depth > 0 && isPackageTree(at) && !startReals.has(realFromNearest(at))) {   // at the depth limit it is cut like any folder
        const p = realFromNearest(at); if ((packages.get(p) ?? 0) >= depth) return; packages.set(p, depth);   // read again when reached with more depth, as depthAt does
        let top = []; try { top = fs.readdirSync(at); } catch { cutShort.add(p); return; }
        folders -= top.length; if (folders < 0) { cut = true; return; }   // every entry read is charged to the budget
        for (const n of top) walk(path.join(at, n), depth - 1, false, 'top', p);
        return;
      }
      const real = realFromNearest(at);
      // Not seen yet is -Infinity, not -1: a link followed from a package folder near the limit can arrive at -1, and must
      // still reach the depth cut below (cannot tell), never return here silently (review round 8 BLOCKER).
      if ((depthAt.get(real) ?? -Infinity) >= depth) return;
      depthAt.set(real, depth);
      if (depth <= 0) { deep = deep || at; return; }
      if (--folders < 0) { cut = true; return; }
      let names = []; try { names = fs.readdirSync(at); } catch { return; }
      for (const n of names) walk(path.join(at, n), depth - 1);
    };
    /* kosmos#10018 review 2 (measured): a nested place (.cache/huggingface) is walked from inside its parent, and lstat
       follows a link in a parent without a word, so a sandbox whose whole ~/.cache links to the real one passed. Each
       folder above a nested place that is not itself a walked place is judged as a link the way the walk judges one.
       (.config and .local are walked places, so their links are already seen.) */
    for (const h of homes) {
      for (const rel of SIGNIN_PLACES.filter((r) => r.includes('/'))) {
        const parts = rel.split('/');
        for (let i = 1; i < parts.length; i++) {
          const up = parts.slice(0, i).join('/');
          if (SIGNIN_PLACES.includes(up)) continue;
          const at = path.join(h, up);
          let st; try { st = fs.lstatSync(at); } catch { continue; }
          if (!st.isSymbolicLink() || flagged.concat(unknown).some((x) => x.key === 'link:' + at)) continue;
          let lands = null; try { lands = fs.realpathSync.native(at); } catch { /* a link to nothing */ }
          if (!lands) unknown.push({ key: 'link:' + at, label: 'a link in a sign-in place that leads nowhere yet', value: at, source: 'the first sign-in writes through it, to wherever it points' });
          else if (!stays(lands)) flagged.push({ key: 'link:' + at, label: 'a link in a sign-in place that leads out of the sandbox', value: at + ' -> ' + lands, source: 'a link out of the sandbox' });
        }
      }
    }
    for (const at of starts) walk(at, LINK_WALK_DEPTH, true);
    if (cut) unknown.push({ key: 'link-walk', label: 'links in the sandbox\'s sign-in places', value: 'not all read', source: 'more than ' + LINK_WALK_MAX_FOLDERS + ' folders; the rest were not walked' });
    if (deep) unknown.push({ key: 'link-depth', label: 'links in the sandbox\'s sign-in places', value: 'not all read', source: 'folders deeper than ' + LINK_WALK_DEPTH + ' levels (first: ' + deep + ') were not walked' });
    if (cutShort.size) {
      const one = cutShort.size === 1;
      notes.push('Links: ' + cutShort.size + ' ' + PACKAGE_TREES.join(' or ') + ' folder' + (one ? ' was' : 's were')
        + ' checked only at the top level and one level into @scope and .bin folders, and links from ' + (one ? 'it' : 'them') + ' into the sandbox outside every node_modules folder were followed; folders deeper inside ' + (one ? 'it' : 'them') + ' were not checked.');
    }
  }
  return { platform, sandboxed, rows, flagged, unknown, notes, tmux, world: marker, sandboxAudit: sandboxVerdict };
}

/* kosmos#10018 (Splinter's ruling, 2026-12-05): this is a finder of shared folders, never a proof of isolation. Two
   outcomes only, and never 0: 1 when it found something of the real install's (or no sandbox at all), a reason to
   stop; 2 when it found nothing, which is NOT permission. Nothing may gate on 2 as a pass. Nine review rounds each
   found a way a search could miss something shared, so the tool cannot know it found everything. */
function exitCodeOf(r) { return !r.sandboxed || r.flagged.length ? 1 : 2; }
const NOT_PROOF = 'This is not proof of isolation: a search cannot know it found everything, so nothing may treat this as permission to start.';

function print(r, write = (s) => process.stdout.write(s + '\n')) {
  write('Kosmos folders for this environment (' + r.platform + (r.sandboxed ? ', sandboxed' : ', the product\'s own') + '):');
  for (const row of r.rows) {
    const flag = r.sandboxed && row.realInstall ? '   <-- the REAL install\'s'
      : r.sandboxed && /^unresolved \(/.test(String(row.value)) ? '   <-- UNRESOLVED (cannot tell)' : '';
    write('  ' + row.label + ': ' + row.value + '  [' + row.source + ']' + flag);
  }
  for (const f of r.flagged) if (!r.rows.some((x) => x.key === f.key)) write('  ' + f.label + ': ' + f.value + '  [' + f.source + ']   <-- the REAL install\'s');
  for (const f of (r.unknown || [])) if (!r.rows.some((x) => x.key === f.key)) write('  ' + f.label + ': ' + f.value + '  [' + f.source + ']   <-- CANNOT TELL');
  for (const n of r.notes) write('  note: ' + n);
  if (r.sandboxed) {
    const n = r.flagged.length;
    const u = (r.unknown || []).length;
    const checks = r.rows.length + r.flagged.filter((f) => !r.rows.some((x) => x.key === f.key)).length
      + (r.unknown || []).filter((f) => !r.rows.some((x) => x.key === f.key)).length;
    write(n ? 'SHARED: ' + n + (n === 1 ? ' of these is' : ' of these are') + ' the real install\'s (marked above). Stop and fix them before starting a board with this environment.'
      : 'NO SHARED FOLDER FOUND in ' + checks + ' checks' + (u ? ' (' + u + ' could not be decided, marked above)' : '') + '. ' + NOT_PROOF);
  } else write('NOT A SANDBOX: no sandbox setting is set, so these are the real install\'s own folders. Stop: a board started with this environment runs on the real install.');
}

if (require.main === module) {
  try {
    const r = report(process.env, process.platform, { probeTmux: process.argv.includes('--probe-tmux'), readKeychain: process.argv.includes('--read-keychain') });
    /* kosmos#10018: the JSON carries the same two outcomes as the text, so a caller never works out its own verdict from an empty list. */
    if (process.argv.includes('--json')) process.stdout.write(JSON.stringify({ ...r, result: exitCodeOf(r) === 1 ? (r.sandboxed ? 'SHARED' : 'NOT A SANDBOX') : 'NO SHARED FOLDER FOUND', exit: exitCodeOf(r), notProof: NOT_PROOF }, null, 2) + '\n');
    else print(r);
    process.exitCode = exitCodeOf(r);
  } catch (e) {
    process.stderr.write('CANNOT TELL: the check itself failed: ' + (e && e.stack || e) + '\n' + NOT_PROOF + '\n');
    if (process.argv.includes('--json')) process.stdout.write(JSON.stringify({ result: 'NO SHARED FOLDER FOUND', exit: 2, notProof: NOT_PROOF, error: String(e && e.message || e) }, null, 2) + '\n');
    process.exitCode = 2;
  }
}

module.exports = { winUnmapped, winLocalForm, realAnchors, SIGNIN_VARS, SIGNIN_SHAPE, SETTING_FOLDERS, trustedOwn, rootsFor, report, print, withoutSandbox, samePath, relation, tmuxVerdict, probeTmux, readKeychainItem, exitCodeOf, accountProfile, SANDBOX_VARS, REAL_TMUX_PLACES };
