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
 * WHICH TOOLS. Only the ones that do not keep their OWN sign-in in the keychain: Codex and Grok (files in their
 * home folders). A tool that needs the keychain to sign in (Antigravity, the Gemini CLI) would lose its sign-in
 * behind this wall; those need a keychain of their own first, which is slice 2. Listing such an agent does nothing.
 * Not measured: whether Codex keeps a connector's (MCP) sign-in in the keychain; if it does, a listed Codex agent
 * loses that sign-in.
 *
 * WHAT IT COSTS A LISTED AGENT, measured. (1) git over https to a private repo stops working where the password
 * comes from the keychain, and so does anything else that asks the keychain. (2) No program that runs with another
 * account's rights (setuid) can be started inside ANY macOS sandbox: `ps` and `top` are refused ("Operation not
 * permitted"), and by the same rule `sudo`, `su`, `crontab` and `at`. An agent that lists processes cannot. (3) A
 * sandbox cannot be started inside a sandbox, so a tool that sandboxes its own commands may refuse to run them
 * here. Reading and writing files, git on a local repo, https requests and a Playwright browser all worked. These
 * costs are why the setting is off by default.
 *
 * WHAT IT DOES NOT DO. It refuses the read to the tool and to every command the tool starts. It does not stop a
 * process that asks a helper OUTSIDE the wall to do the read for it (measured: `tmux run-shell` from inside the
 * wall still read the entry, because the tmux server is outside). So this is a wall against a tool's own habits
 * and an agent's ordinary commands, not against an agent that sets out to go round it. Do not describe it as more.
 *
 * WHERE THE SETTING LIVES. `<store root>/agent-keychain-wall.json`, `{ "agents": ["<roster name>", ...] }`, matched
 * exactly (the name as the roster has it: the session's name without a `-discord` ending or a world's suffix; a
 * different case or a display name does not match, and nothing says so), in the store root the agent's own world
 * uses, beside the token-only list it is modelled on (sendertoken.tokenOnlyFor). No file, an unreadable file or
 * a wrong shape all read as nobody listed: the setting only ever narrows an agent, so failing toward off is
 * failing toward what every agent does today. The supervisor asks at every launch, so a change takes effect at the
 * agent's next start and needs no plist rewrite.
 */
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const path = require('path');
const store = require('./store');

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
/* Everything allowed except the one folder. The folder is a parameter, never spliced into the text, as
   engine/pdfpages.js does: a path with a quote or a parenthesis in it cannot change the profile. */
const PROFILE = '(version 1)(allow default)(deny file-read* file-write* (subpath (param "KEYCHAINS")))';
const RUNNERS = ['codex', 'grok'];

function wallFile() { return path.join(store.ROOT, 'agent-keychain-wall.json'); }
function wallList() {
  let j;
  try { j = JSON.parse(fs.readFileSync(wallFile(), 'utf8')); } catch { return []; }
  if (!j || !Array.isArray(j.agents)) return [];
  return j.agents.filter((a) => typeof a === 'string' && a);
}
function wallFor(name) {
  if (typeof name !== 'string' || !name) return false;
  return wallList().some((a) => a === name);
}

/* The account's real home, not $HOME: a test board's HOME is a scratch folder, and the keychain that matters is
   the one that belongs to the account the process runs as. */
function realHome() {
  try { return os.userInfo().homedir || os.homedir(); } catch { return os.homedir(); }
}

/* The words to put in front of a tool so that it runs behind the wall around THIS folder. Exported so a test can
   aim the same profile at a folder of its own. */
function wordsFor(keychainsDir) {
  return [SANDBOX_EXEC, '-p', PROFILE, '-D', 'KEYCHAINS=' + keychainsDir];
}

/* Does a harmless program start behind these words? A sandbox cannot be applied from inside another one (rc 71),
   and then the tool would never start: so the wall is tried on /usr/bin/true before it is put before the tool. */
function wallStarts(words) {
  try {
    const r = spawnSync(words[0], words.slice(1).concat('/usr/bin/true'), { stdio: 'ignore', timeout: 5000 });
    return r.status === 0;
  } catch { return false; }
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
function launchPrefix(name, runner, { platform = process.platform, exists = fs.existsSync, realpath = fs.realpathSync, starts = wallStarts } = {}) {
  if (!wallFor(name)) return { words: [], why: '' };
  if (!RUNNERS.includes(runner)) {
    return { words: [], why: 'the keychain wall covers Codex and Grok only; this agent runs ' + runner + ', so it starts without it' };
  }
  if (platform !== 'darwin') return { words: [], why: 'the keychain wall is built for the Mac only; this agent starts without it' };
  if (!exists(SANDBOX_EXEC)) return { words: [], why: 'the keychain wall needs ' + SANDBOX_EXEC + ', which is not on this computer; this agent starts without it' };
  let dir;
  try { dir = realpath(path.join(realHome(), 'Library', 'Keychains')); } catch {
    return { words: [], why: 'the keychain wall could not find this account\'s Keychains folder; this agent starts without it' };
  }
  const words = wordsFor(dir);
  /* The supervisor reads one word per line, so a line break inside a word would cut the folder's path short and
     the wall would stand around the wrong folder. */
  if (typeof dir !== 'string' || words.some((w) => /[\r\n]/.test(w))) {
    return { words: [], why: 'the keychain wall cannot be used with a line break in the Keychains folder\'s path; this agent starts without it' };
  }
  if (!starts(words)) {
    return { words: [], why: 'the keychain wall could not be started here (a sandbox cannot be started from inside another one); this agent starts without it' };
  }
  return { words, why: 'the keychain wall is on: this agent\'s tool cannot read ' + dir };
}

module.exports = { wallFile, wallList, wallFor, wordsFor, launchPrefix, PROFILE, SANDBOX_EXEC, RUNNERS };
