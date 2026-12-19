'use strict';
/* kosmos#10781 slice 1: agents can run Claude Code from Kosmos's OWN copy, held at a version our screen check passed,
   instead of the person's ~/.local/bin/claude. Off unless a person turns it on (setOn, slice 4b's
   switch on Settings > Computer); while off every agent runs exactly what it runs today.

   The held folder, inside this install's data root:
     claude-held/settings.json      {"on": true} turns the hold on for this board (absent or unreadable: off); written by setOn
     claude-held/current            the version to run, one line, digits and dots only
     claude-held/<version>/claude   that version's program
     claude-held/agents/<name>.json which copy each agent last started on, and why (written at every start)
     claude-held/no-update-settings.json, settings/<name>.json  the settings file a held start is given (noUpdateSettings)
     claude-held/refresh.json       the last fetch of a checked version, and .fetch-* while one downloads (engine/heldfetch.js)
     claude-held/newer.json         when a newer Claude Code than the held one was first seen (heldfetch.js, the 3-day limit)
     claude-held/required.json      the version Anthropic asked for when it refused a held copy (slice 3b, markRequired)
     claude-held/follow.json        the agents that use the person's own copy even with the hold on (slice 4a, setFollow)

   🛑 The updater is kept off in two layers. The supervisor sets DISABLE_AUTOUPDATER=1 on every pane whose program lives
   in a claude-held folder (tmux_new_session in bin/agent-supervisor.sh), keyed on the path; and every held start is given
   the --settings file below, because a settings file can turn that variable back off (run 48813995651). Measured on the
   card (12-11): with the updater on, a held copy updates the person's own install and repoints their launcher within 15
   seconds.

   Falling back is never silent (Splinter 12-11 09:04): an agent that runs the person's own copy while the hold is on
   has lost the protection, so each start records which copy and why, the agent list carries it, and the feedback
   report carries the count (summary). While the hold is off, a start removes the agent's record instead, so a board
   that never holds gains no files; the agent list then says "not recorded" for any agent started before the hold went
   on. A removed agent's record goes with it (engine/remove.js forget).

   🛑 The whole folder decides what the next start of every Claude agent runs, so a token-only agent's write guard
   denies it (launchPathDirs works it out, and the supervisor also names its own spelling in KOSMOS_GUARD_CONFIG_DIRS). Not offered on Windows in this slice: its agents
   start through engine/win32supervisor.js, which never picks a held copy. */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR = 'claude-held';
const VERSION = /^\d+(?:\.\d+){1,3}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;   // a named world's session is name+world

/* Why an agent runs the copy it runs. HELD is the only one with the protection. */
const WHY = {
  HELD: 'held',                       // the hold is on and the held copy was started
  OFF: 'hold-off',                    // the hold is not on for this board (today's state for everyone)
  NO_VERSION: 'no-version-chosen',    // the hold is on, but no version has been chosen (no or bad `current`)
  MISSING: 'held-copy-missing',       // the chosen version's program is not on disk
  NOT_RUNNABLE: 'held-copy-not-runnable',   // it is there, but not a runnable file
  FAILED: 'could-not-pick',           // the pick itself failed; the person's own copy started
  NO_SETTINGS: 'held-settings-not-written',  // the settings file that keeps the updater off could not be written
  ARGS_SHAPE: 'held-args-unexpected', // the agent's own arguments are in a shape the settings merge does not take
  BELOW_REQUIRED: 'held-below-required',   // Anthropic refused the held version ("is required to continue"; slice 3b)
  UNRECORDED: 'not-recorded',         // the board's reading: the hold is on and this agent's start left no record
  FOLLOW: 'follows-newest',           // the person chose, for this agent, their own Claude Code, which updates itself (slice 4a)
};

function root(env = process.env, platform = process.platform) {
  const home = env.AGENT_WORKFORCE_HOME || os.homedir();
  return path.join(require('./store').resolveDataRoot(platform, home, env), DIR);
}

function isOn(r, platform = process.platform) {
  if (platform === 'win32') return false;   // not offered on Windows in this slice: its agents never pick a held copy
  try {
    const j = JSON.parse(fs.readFileSync(path.join(r, 'settings.json'), 'utf8'));
    return Boolean(j && j.on === true);
  } catch { return false; }
}

// kosmos#10781 slice 4b: the switch is offered wherever isOn can be true.
const offered = (platform = process.platform) => platform !== 'win32';

/* The switch for the whole board (Settings > Computer). Writes settings.json and nothing else. */
function setOn(on, opts = {}) {
  if (typeof on !== 'boolean') return { ok: false, because: 'that has to be on or off' };
  if (!offered(opts.platform)) return { ok: false, because: 'Kosmos does not keep its own Claude Code on this computer yet' };
  try {
    const r = opts.root || root();
    fs.mkdirSync(r, { recursive: true, mode: 0o700 });
    save(path.join(r, 'settings.json'), JSON.stringify({ on }) + '\n', 0o600);
    return { ok: true, on };
  } catch { return { ok: false, because: 'we could not save that setting' }; }
}

function currentVersion(r) {
  let v;
  try { v = fs.readFileSync(path.join(r, 'current'), 'utf8').trim(); } catch { return null; }
  return VERSION.test(v) ? v : null;   // never a path: a pointer like ../x cannot leave the folder
}

const parts = (v) => v.split('.').map(Number);
function cmp(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

/* kosmos#10781 slice 3b. Claude Code reads a minimum version from Anthropic at every start and, when it is older,
   prints the lines below and exits with code 1 (measured on Claude Code 1.0.100's source; 2.1.353 carries the same
   words). A held copy would then be started again and refused again, for as long as the hold lasts. So, when the
   agent's pane-died hook kept its screen (bin/agent-supervisor.sh arm_death_record; a start whose hook never ran keeps
   none, and is not caught), the next start hands it to `required`, which records the version asked for; the pick
   then starts the person's own copy instead, and the next refresh fetches one at or above it (engine/heldfetch.js).
     It looks like your version of Claude Code (2.1.353) needs an update.
     A newer version (2.1.360 or higher) is required to continue.
   Only this wording: an organisation's own minimum or maximum (requiredMinimumVersion, "required by your organization")
   is a policy that moving up could break, so it is not read here. The refusal must be the last thing on the screen
   (its lines among the last TAIL non-blank ones), and when `held` is given the version it names must be that one, so
   the same words shown by the agent's own work (a diff, a test, this file) do not count. */
const REFUSED = /version of Claude Code \((\d+\.\d+\.\d+)\) needs an update\. A newer version \((\d+\.\d+\.\d+) or higher\) is required to continue/g;
const TAIL = 12;
function screenRequires(text, held) {
  const lines = String(text == null ? '' : text).split('\n').filter((l) => l.trim());
  const flat = lines.slice(-TAIL).join(' ').replace(/\s+/g, ' ');   // the refusal is several lines; tmux -J has joined wrapped ones
  const all = [...flat.matchAll(REFUSED)];
  if (!all.length) return null;
  const [, named, ask] = all[all.length - 1];   // the last refusal, its named and asked versions from the same message
  if (held !== undefined && named !== held) return null;
  return cmp(ask, held || '0') > 0 ? ask : null;
}
const THREE = /^\d{1,4}\.\d{1,4}\.\d{1,5}$/;   // heldfetch's VERSION: the only shape it can fetch
/* The version Anthropic last asked for, or null (none, unreadable, or not a three-part version). */
const REQUIRED_DAYS = 7;   // an ask older than this is not read: a real one is recorded again by the next refused start
function requiredVersion(r, now = Date.now()) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(r, 'required.json'), 'utf8'));
    const v = String(j.version);
    const at = Date.parse(j.at);
    if (!Number.isFinite(at) || now - at > REQUIRED_DAYS * 86400000) return null;
    return THREE.test(v) ? v : null;
  } catch { return null; }
}
/* Records it, keeping the higher of this and any earlier ask. Only while the hold is on: a board that never holds
   gains no files. -> true when written or already recorded. */
function markRequired(r, v, now = Date.now()) {
  if (!THREE.test(String(v)) || !isOn(r)) return false;
  const had = requiredVersion(r, now);
  if (had && cmp(had, v) >= 0) return true;
  try { save(path.join(r, 'required.json'), JSON.stringify({ version: v, at: new Date(now).toISOString() }) + '\n', 0o600); return true; }
  catch { return false; }
}

// #1616: the fleet's one answer to "can this path be started" (a folder or a file with no exec bit is not).
function runnable(p) {
  try { return require('./runners').isRunnable(p); } catch { return false; }
}
// Missing, as distinct from present but not runnable (a stat, not existsSync: #1616's lint).
function missing(p) {
  try { fs.lstatSync(p); return false; } catch { return true; }
}
// The one write: atomic, flushed, its temps reaped by securewrite (#5434, #8718's lint), never a raw writeFileSync.
function save(f, text, mode) { require('./securewrite').writeSecret(f, text, mode, { atomicOnly: true }); }

/* The program an agent starts with, and why. `own`: the path its job was made with (the person's own Claude Code).
   -> { bin, copy: 'held' | 'own', version, why }. Never throws: anything unreadable is the person's own copy. */
function pick(own, opts = {}) {
  const r = opts.root || root();
  if (!isOn(r)) return { bin: own, copy: 'own', version: null, why: WHY.OFF };
  // Before the held copy is looked at, so an agent that follows the newest never depends on it being usable.
  // A named world's session (name+world) follows its agent's choice: the choice is made on the agent, not per world.
  // An agent's own name never holds a '+' (create.NAME_RE), so the part before it is the agent.
  if (opts.name && follows(String(opts.name).split('+')[0], { root: r })) return { bin: own, copy: 'own', version: null, why: WHY.FOLLOW };
  const v = currentVersion(r);
  if (!v) return { bin: own, copy: 'own', version: null, why: WHY.NO_VERSION };
  const bin = path.join(r, v, 'claude');
  if (missing(bin)) return { bin: own, copy: 'own', version: v, why: WHY.MISSING };
  if (!runnable(bin)) return { bin: own, copy: 'own', version: v, why: WHY.NOT_RUNNABLE };
  const need = requiredVersion(r);
  if (need && cmp(v, need) < 0) return { bin: own, copy: 'own', version: v, why: WHY.BELOW_REQUIRED };
  return { bin, copy: 'held', version: v, why: WHY.HELD };
}

/* kosmos#10781 slice 4a: the agents the person chose to keep on their own Claude Code, in the held folder's
   follow.json: { "agents": [names] }. */
const FOLLOW_FILE = 'follow.json';
function followList(r) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(r, FOLLOW_FILE), 'utf8'));
    return Array.isArray(j.agents) ? j.agents.filter((n) => typeof n === 'string' && NAME.test(n)) : [];
  } catch { return []; }
}
// An unreadable follow.json reads as nobody (followList), so the next write starts it afresh.
// The one write, sorted. Read, change, write, with no lock.
function writeFollow(r, names) {
  if (!names.length) { fs.rmSync(path.join(r, FOLLOW_FILE), { force: true }); return; }
  save(path.join(r, FOLLOW_FILE), JSON.stringify({ agents: [...names].sort() }) + '\n', 0o600);
}
function follows(name, opts = {}) {
  return typeof name === 'string' && NAME.test(name) && followList(opts.root || root()).includes(name);
}
/* -> true when the file says what was asked (already so, or written); false for a bad name, the hold off, or a failed
   save. Removing the last name removes the file. */
function setFollow(name, on, opts = {}) {
  const r = opts.root || root();
  if (typeof name !== 'string' || !NAME.test(name) || !isOn(r)) return false;
  const had = followList(r);
  const next = on ? [...new Set([...had, name])] : had.filter((n) => n !== name);
  if (next.length === had.length && next.every((n, i) => n === had[i])) return true;
  try { writeFollow(r, next); return true; } catch { return false; }
}

function recordFile(name, r) { return NAME.test(String(name)) ? path.join(r || root(), 'agents', name + '.json') : null; }

/* kosmos#10781: the settings file every held start is given (--settings, after any other). Measured on hosted Linux
   (run 48813995651): the environment's DISABLE_AUTOUPDATER=1 alone loses to a settings file's env block, so the
   person's own ~/.claude/settings.json (or the agent's project settings) holding "DISABLE_AUTOUPDATER": "0" let the held
   copy update the person's install; this file, passed last on the command line, kept it off. Rewritten at every held
   start, inside the held folder that a token-only agent may not write. Returns its path, or null if it cannot be made. */
const NO_UPDATE = 'no-update-settings.json';
/* Splinter 09:43: a start already passes ONE --settings of its own (the permission hook and the chat plugin,
   engine/agentchat.js), and nothing says a second one is merged rather than replacing it. So when there is one, the
   held start gets ONE file instead: that file's settings with the updater turned off, written for this agent
   (settings/<agent>.json). Unreadable or not a JSON object: null, and the held copy is not started. */
function noUpdateSettings(r, name, other) {
  try {
    let body = { env: { DISABLE_AUTOUPDATER: '1' } };
    let f = path.join(r || root(), NO_UPDATE);
    if (other) {
      if (!NAME.test(String(name)) || !path.isAbsolute(other)) return null;
      const base = JSON.parse(fs.readFileSync(other, 'utf8'));
      if (!base || typeof base !== 'object' || Array.isArray(base)) return null;
      const env = base.env && typeof base.env === 'object' && !Array.isArray(base.env) ? base.env : {};
      body = { ...base, env: { ...env, DISABLE_AUTOUPDATER: '1' } };
      f = path.join(r || root(), 'settings', name + '.json');
    }
    // Review 5: as private as the file it is copied from (agentchat writes that 0600 in a 0700 folder).
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    save(f, JSON.stringify(body) + '\n', 0o600);
    return f;
  } catch { return null; }
}

/* An agent that is removed: its record and its merged settings file go with it (engine/remove.js). */
function forget(name, opts = {}) {
  const f = recordFile(name, opts.root);
  if (!f) return false;
  try { fs.unlinkSync(path.join(path.dirname(path.dirname(f)), 'settings', name + '.json')); } catch { /* none */ }
  try { fs.unlinkSync(f); return true; } catch { return false; }
}
/* The agent's follow-the-newest choice goes (whatever the hold's state). Called when what is left of a removed agent
   is deleted and when a new agent takes the name, never at removal itself, which Put back can undo. Best effort: false
   when the file could not be changed. Exact names only, so a world session's name never clears its agent's choice. */
function dropFollow(name, opts = {}) {
  if (typeof name !== 'string' || !NAME.test(name)) return false;
  try {
    const r = opts.root || root();
    const had = followList(r);
    if (had.includes(name)) writeFollow(r, had.filter((n) => n !== name));
    return true;
  } catch { return false; }
}
/* Written at each start. Best effort: a start never fails over it. */
function record(name, got, opts = {}) {
  const f = recordFile(name, opts.root);
  if (!f) return false;
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    save(f, JSON.stringify({ copy: got.copy, version: got.version, why: got.why, at: new Date(opts.now || Date.now()).toISOString() }) + '\n', 0o600);
    return true;
  } catch { return false; }
}

/* An agent's last start, or null when none was recorded or it cannot be read. */
function read(name, opts = {}) {
  const f = recordFile(name, opts.root);
  if (!f) return null;
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!j || (j.copy !== 'held' && j.copy !== 'own') || !Object.values(WHY).includes(j.why) || j.why === WHY.UNRECORDED) return null;
    return { copy: j.copy, version: VERSION.test(String(j.version)) ? j.version : null, why: j.why, at: typeof j.at === 'string' ? j.at : null };
  } catch { return null; }
}

/* For the feedback report: how many agents' last starts ran each copy, and why the others did not run the held one.
   `names`: limit to these agents (the ones on the board now); omitted, every record. null when the hold is off and
   no agent ran a held copy, so a board that never held says nothing at all. */
function summary(opts = {}) {
  const r = opts.root || root();
  let files;
  try { files = fs.readdirSync(path.join(r, 'agents')).filter((f) => f.endsWith('.json')); } catch { files = []; }
  const keep = Array.isArray(opts.names) ? new Set(opts.names) : null;
  const out = { held: 0, own: 0, why: {} };
  for (const f of files) {
    const name = f.slice(0, -5);
    if (keep && !keep.has(name)) continue;
    const got = read(name, { root: r });
    if (!got) continue;
    out[got.copy] += 1;
    if (got.copy === 'own') out.why[got.why] = (out.why[got.why] || 0) + 1;
  }
  if (!isOn(r) && out.held === 0) return null;
  return out;
}
/* One header line for the report: `claude_copies: held 3, own 1 (held-copy-missing 1)`, or null. */
function summaryLine(opts) {
  const s = summary(opts);
  if (!s) return null;
  const why = Object.keys(s.why).sort().map((k) => k + ' ' + s.why[k]).join(', ');
  return 'claude_copies: held ' + s.held + ', own ' + s.own + (why ? ' (' + why + ')' : '');
}

/* What the board says for one agent: its record, or, while the hold is on and it has none, that it is not recorded
   (it last started before the hold went on, or its start could not run the pick). null says nothing. */
function shown(name, opts = {}) {
  const r = opts.root || root();
  const got = read(name, { root: r });
  const on = isOn(r);
  if (got) return got.copy === 'held' || got.why !== WHY.OFF || on ? got : null;
  return on ? { copy: 'unknown', version: null, why: WHY.UNRECORDED, at: null } : null;
}

module.exports = { follows, followList, setFollow, dropFollow, WHY, DIR, NO_UPDATE, noUpdateSettings, root, isOn, offered, setOn, currentVersion, cmp, screenRequires, requiredVersion, markRequired, pick, record, read, forget, shown, summary, summaryLine, saveText: save };

/* The supervisor's call, once per start:  node heldclaude.js pick <agent> <own program> <held folder> [<its settings file>]
   The folder comes from the supervisor (the same root its runs file uses): a launchd or systemd job gives it no
   AGENT_WORKFORCE_DATA, so resolving it here could read another board's folder. Prints `BIN <path>` for the program
   (and, for a held copy, `SETTINGS <path>` on the next line: the settings file that keeps its updater off)
   to start, and records the choice (or, with the hold off, removes the record). Prints nothing if it cannot answer, and
   the supervisor then starts the person's own copy as before. */
if (require.main === module && process.argv[2] === 'pick') {
  const [, , , name, own, given, other, shape] = process.argv;
  if (!own) process.exit(0);
  const opts = given && path.isAbsolute(given) ? { root: given } : {};
  let got;
  opts.name = name;   // slice 4a: pick honours this agent's follow-the-newest choice
  // Review 3: the person's own program is still named, so the supervisor keeps this record rather than clearing it.
  try { got = pick(own, opts); } catch { record(name, { copy: 'own', version: null, why: WHY.FAILED }, opts); process.stdout.write('BIN ' + own + '\n'); process.exit(0); }
  // The agent's own arguments in a shape the merge does not take (the supervisor says odd): own copy, nothing written.
  if (got.copy === 'held' && shape === 'odd') got = { bin: own, copy: 'own', version: got.version, why: WHY.ARGS_SHAPE };
  // A held start without its settings file would let the person's own settings turn the updater on: own copy instead.
  const settings = got.copy === 'held' ? noUpdateSettings(opts.root, name, other || null) : null;
  if (got.copy === 'held' && !settings) got = { bin: own, copy: 'own', version: got.version, why: WHY.NO_SETTINGS };
  if (got.why === WHY.OFF) forget(name, opts); else record(name, got, opts);
  process.stdout.write('BIN ' + got.bin + '\n' + (settings ? 'SETTINGS ' + settings + '\n' : ''));
}

/* The supervisor's call when an agent's pane has died:  <dead pane's screen> | node heldclaude.js required <agent> <held folder>
   Records the version Anthropic asked for when the screen is its refusal of the held version this agent last started
   (its record says so); silent either way. */
if (require.main === module && process.argv[2] === 'required') {
  const [, , , name, given] = process.argv;
  if (given && path.isAbsolute(given)) {
    const last = read(name, { root: given });
    if (last && last.copy === 'held' && last.version) {
      let text = '';
      try { text = fs.readFileSync(0, 'utf8').slice(-20000); } catch { /* nothing to read */ }
      const v = screenRequires(text, last.version);
      if (v) markRequired(given, v);
    }
  }
}
