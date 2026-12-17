'use strict';
/* kosmos#11388: an agent running on another AI account than its launch file names.

   #11382: after a reboot, agents came back signed in on the wrong Claude account, because a supervisor that started
   the tmux server gave it its own CLAUDE_CONFIG_DIR. That cause is fixed there; this says so when it happens anyway (a
   server that picked up the wrong account keeps it until it ends, and any later cause), in a notice on the board.

   The two values compared, and why these two:
   - running: the CLAUDE_CONFIG_DIR in the pane's Claude process environment (`ps eww`, loginexpiry.ccdFromPsEnv), or
     null when unset. Judged only on a read that speaks for the agent's environment (`envSeen`, engine/status.js
     envSeenInPs), because "no variable in a text that shows no environment" is not "unset".
   - launched: the launch file's own CLAUDE_CONFIG_DIR entry (the plist on macOS, the systemd unit on Linux), or null
     when it has none. NOT job.configDir: create.js records null for a default-account agent even when its launcher
     exports CLAUDE_CONFIG_DIR=~/.claude, and on macOS set-to-~/.claude and unset read different Keychain entries (the
     #2129 class, engine/loginexpiry.js). So set against unset differs, even when the set value is ~/.claude.
   Windows has no pane environment to read, so nothing is judged there. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/* The CLAUDE_CONFIG_DIR a launch file's text sets: the value, or null when the file has no entry. The plist's XML escapes
   are decoded (&amp; last). Moved here from setup-assistant.agentJobConfigDirs, which reads job files the same way. */
function launchCcdFromText(text, linux) {
  const t = String(text == null ? '' : text);
  const m = linux ? /^Environment="?CLAUDE_CONFIG_DIR=([^"\n]*)"?$/m.exec(t) : /<key>CLAUDE_CONFIG_DIR<\/key>\s*<string>([\s\S]*?)<\/string>/.exec(t);
  if (!m) return null;
  return linux ? m[1] : m[1].split('&lt;').join('<').split('&gt;').join('>').split('&apos;').join("'").split('&quot;').join('"').split('&amp;').join('&');
}

/* An agent's launched account: { ccd, mtimeMs } (ccd null: the file sets none; mtimeMs: when the file last changed, null
   when unknown), or null when it cannot be told (no job, a job that is not a Claude one, Windows, a file that cannot
   be read). opts are test seams: platform, readJobVerdict(name), readText(file), mtimeOf(file). */
function launchCcd(name, opts = {}) {
  const platform = opts.platform || process.platform;
  if (platform === 'win32') return null;
  const linux = platform === 'linux';
  const create = require('./create');
  let v = null;
  try { v = (opts.readJobVerdict || ((n) => create.readJobVerdict(n, undefined, platform)))(name); } catch { v = null; }
  const job = v && v.job;
  if (!job || (job.runner || 'claude') !== 'claude') return null;
  const file = linux ? require('./linuxjob').unitPath(name) : create.plistPath(name);
  let text;
  try {
    // kosmos#10167: passes any file outside the real launch folder. Its throw is swallowed here like any failed read;
    // it also sets process.exitCode, which fails the test file that tried.
    if (!opts.readText) create.refuseRealLaunchReadUnderTest(file);
    text = (opts.readText || ((f) => fs.readFileSync(f, 'utf8')))(file);
  } catch { return null; }
  // When the file last changed (null when unknown): a process older than that was started from an earlier version.
  let mtimeMs = null;
  try { const m = (opts.mtimeOf || ((f) => fs.statSync(f).mtimeMs))(file); mtimeMs = Number.isFinite(m) ? m : null; } catch { mtimeMs = null; }
  return { ccd: launchCcdFromText(text, linux), mtimeMs };
}

/* A folder as Claude Code would open it: a leading ~ is the home folder; path.posix.resolve drops a trailing slash and .
   and .. segments. POSIX rules on every host: these folders come from a launchd or tmux environment, which only a Mac or
   Linux computer has (launchCcd answers null on Windows), and the host's rules would turn /Users/x into D:\Users\x. */
// A relative value resolves against the board's folder, not the agent's: Kosmos never writes one, so it is not modelled.
function folderOf(ccd, home = os.homedir()) {
  let s = String(ccd);
  if (s === '~' || s.startsWith('~/')) s = home + s.slice(1);
  return path.posix.resolve(s);
}

/* Same account: both unset (null), or both set to the same folder. Set against unset is different (#2129). Callers pass
   an empty value as null (driftOf does). */
function sameAccount(a, b, home) {
  if (a == null || b == null) return a == null && b == null;
  return folderOf(a, home) === folderOf(b, home);
}

/* The drift for one agent, or null: { running, launched } when the pane read saw an environment, the launch file was
   read, and the two differ. `read` is the pane read ({ ccd, envSeen }); `launched` is launchCcd's answer. */
function driftOf(read, launched, home) {
  if (!read || read.envSeen !== true || read.ccd === undefined) return null;
  if (!launched || launched.ccd === undefined) return null;
  // `ps eww` separates entries by spaces, so a value holding whitespace is never read whole from the pane (ccdFromPsEnv
  // stops at the first space): such an account cannot be compared, and is not.
  if (launched.ccd != null && /\s/.test(String(launched.ccd))) return null;
  // An empty value is unset, as Claude Code and loginexpiry read it.
  const running = read.ccd ? String(read.ccd) : null;
  const want = launched.ccd ? String(launched.ccd) : null;
  if (sameAccount(running, want, home)) return null;
  return { running, launched: want };
}

/* [[name, drift|null], ...] grouped by the pair, each group's agents sorted, groups in a stable order. */
function groupDrifts(readings) {
  const by = new Map();
  for (const [name, d] of Array.isArray(readings) ? readings : []) {
    if (!d) continue;
    const k = JSON.stringify([d.running, d.launched]);
    if (!by.has(k)) by.set(k, { running: d.running, launched: d.launched, agents: [] });
    by.get(k).agents.push(name);
  }
  const out = [...by.values()];
  for (const g of out) g.agents.sort();
  out.sort((x, y) => JSON.stringify([x.running, x.launched]).localeCompare(JSON.stringify([y.running, y.launched])));
  return out;
}

/* When each process started, as epoch ms: a promise of Map pid -> ms, holding only the pids ps answered for. One ps for
   all of them, run in the background so the board never waits on it.
   The locale and time zone are pinned (as restoresink does): lstart follows LC_TIME, and a German board's
   "Do. 17 Dez." does not parse. A missing pid makes ps exit 1 and still prints the others, so the output is read
   whatever the status. */
async function startsOf(pids, opts = {}) {
  const out = new Map();
  const want = (Array.isArray(pids) ? pids : []).map(String).filter((p) => /^[1-9]\d*$/.test(p));
  if (!want.length) return out;
  const run = opts.run || ((bin, args, o) => new Promise((resolve) => {
    require('node:child_process').execFile(bin, args, o, (err, stdout) => resolve({ stdout: stdout || (err && err.stdout) || '' }));
  }));
  const exists = opts.exists || fs.existsSync;
  for (const ps of ['/bin/ps', '/usr/bin/ps']) {
    if (!exists(ps)) continue;
    let r;
    try { r = await run(ps, ['-o', 'pid=,lstart=', '-p', want.join(',')], { encoding: 'utf8', timeout: 2000, env: { LC_ALL: 'C', LANG: 'C', TZ: 'UTC0', PATH: '/bin:/usr/bin' } }); } catch { return out; }
    for (const line of String((r && r.stdout) || '').split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\S.*)$/);
      const at = m ? Date.parse(m[2].replace(/\s+/g, ' ') + ' UTC') : NaN;
      if (m && want.includes(m[1]) && Number.isFinite(at)) out.set(m[1], at);
    }
    return out;
  }
  return out;
}

module.exports = { launchCcdFromText, launchCcd, folderOf, sameAccount, driftOf, groupDrifts, startsOf };
