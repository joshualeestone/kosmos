'use strict';
/**
 * kosmos#10803 slice 2: ONE rule for what a test board may write outside its own folders. A test board is one with its
 * own data folder (AGENT_WORKFORCE_DATA before any world, as the Windows task guard reads it). On 12-11 a built test
 * board on Windows with the person's real home wrote the real ~/.claude/settings.json hooks, a folder-trust entry per
 * agent into the real ~/.claude.json (never taken out), bypass keys into ~/.claude/settings.json, and would write the
 * same into another account's folder, Codex's config.toml and agy's trust file. Splinter's ruling: a test board writes
 * none of this outside its own folders, or refuses and says why.
 *
 * So a write is refused when ALL hold: this is a test board; the file is inside this account's real home folder
 * (os.userInfo, which no HOME or USERPROFILE override moves); it is not inside the temp folder (test fixtures keep
 * their homes there); and it is not inside one of the board's own folders (data, projects, workers, its own home).
 * Everything else, the product included, is untouched by this rule.
 */
const os = require('node:os');
const path = require('node:path');

const OWN_ROOT_KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_HOME'];

/* How a tester still runs an agent on a test board, in the refusal itself (Splinter 12-11 15:57). */
const HOW = {
  claude: 'To run a Claude agent on a test board, start the board with its own home folder too (AGENT_WORKFORCE_HOME), '
    + 'add a Claude account in that board\'s Settings, sign in there once with an account kept for testing, and create the '
    + 'agent on that account. Never copy this computer\'s own sign-in into it.',
  codex: 'To run a Codex agent on a test board, start the board with its own home folder too (AGENT_WORKFORCE_HOME), '
    + 'add a Codex account in that board\'s Settings, sign in there once with an account kept for testing, and create the '
    + 'agent on that account. Never copy this computer\'s own sign-in into it.',
  agy: 'To run an Antigravity agent on a test board, start the board with its own home folder too (AGENT_WORKFORCE_HOME) '
    + 'and sign agy in there once with an account kept for testing. Never copy this computer\'s own sign-in into it.',
};

function pre(env) {
  const w = require('./worlds');
  const src = env || process.env;
  const out = w.preWorldEnv(src);
  if (!out.AGENT_WORKFORCE_DATA || src.KOSMOS_PRE_WORLD_ROOTS !== undefined) return out;
  let derived = null;
  try {
    const bare = Object.assign({}, src);
    w.canonWorldNames(bare);   // review 2: another spelling of the same names (a Windows env copy)
    for (const k of w.WORLD_ROOT_ENV_VARS) delete bare[k];
    w.applyAgentWorldEnv(bare);
    if (bare.KOSMOS_PRE_WORLD_ROOTS !== undefined) derived = bare;
  } catch { derived = null; }
  const canon = Object.assign({}, src);
  try { w.canonWorldNames(canon); } catch { /* compared as spelled */ }
  if (derived && w.WORLD_ROOT_ENV_VARS.every((k) => samePath(derived[k], canon[k]))) {
    for (const k of w.WORLD_ROOT_ENV_VARS) delete out[k];
  }
  return out;
}
function samePath(a, b) {
  if (!a || !b) return !a && !b;
  return path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();
}
function isTestBoard(env) { return Boolean(pre(env).AGENT_WORKFORCE_DATA); }

/* For tests only: the folder that stands for the real home, and the temp folder, so the writers' backstops can be shown
   to refuse without a test ever pointing at this machine's own home. undefined restores the real answers. */
let homeForTests;
let tempForTests;
function setForTests(o) { homeForTests = o ? o.realHome : undefined; tempForTests = o ? o.temp : undefined; }

/* A path with its longest existing part resolved through links (and, on Windows, 8.3 short names), so a link inside a
   board's own folder to the real ~/.claude, or a short spelling of the home, compares as what it is. */
function real(p) {
  let cur = path.resolve(String(p));
  const rest = [];
  for (;;) {
    try { return path.join(require('node:fs').realpathSync.native(cur), ...rest); } catch { /* not there yet */ }
    const up = path.dirname(cur);
    if (up === cur) return path.join(cur, ...rest);
    rest.unshift(path.basename(cur));
    cur = up;
  }
}

/* kosmos#10803 (review of #10913): is `root` inside one of the setting folders directly under `home` that the writers this
   rule guards reach (.claude and .claude-<account>, .codex, .gemini)? Such a folder is never temp or the board's own: a
   tester who points TMPDIR or AGENT_WORKFORCE_HOME at ~/.claude would otherwise open the real settings to the board. Only
   these names, so a test board kept in another hidden folder (~/.kosmos-test) still writes its own; one kept in
   ~/.claude-<x>, ~/.codex-<x> or ~/.gemini-<x> is refused, as those names are the tools' own. Case-blind like inside. */
const SETTING_DIRS = /^\.(claude|codex|gemini)([-.]|$)/;   // review 1: [-.] takes ~/.claude.json itself too
function inSettingsOf(root, home) {
  if (!root || !home) return false;
  const rel = path.relative(real(home).toLowerCase(), real(root).toLowerCase());
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return SETTING_DIRS.test(rel.split(path.sep)[0]);
}

/* Is `p` the folder `root` or inside it? Case-blind, as Windows and the Mac's default disk are. */
function inside(p, root) {
  if (!p || !root) return false;
  const a = real(p).toLowerCase(), b = real(root).toLowerCase();
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
}

/**
 * Would writing `target` from this process reach the person's own home from a test board?
 * `o.env`, `o.realHome` and `o.temp` are for tests. A home that cannot be read counts as reaching it (fail closed),
 * but only on a test board.
 */
function reachesRealHome(target, o) {
  const opts = o || {};
  const e = pre(opts.env);
  if (!e.AGENT_WORKFORCE_DATA) return false;
  let own = null;
  try { own = os.userInfo().homedir || null; } catch { own = null; }
  if (!own) { try { own = os.homedir() || null; } catch { own = null; } }   // review 2: a service account's userInfo can throw
  const stand = opts.realHome !== undefined ? opts.realHome : homeForTests;
  const homes = [own, stand].filter(Boolean);
  /* A folder that holds a home (the home itself, or C:\Users), or sits in one of its setting folders (inSettingsOf), is
     never "the board's own" or "temp": a tester who sets AGENT_WORKFORCE_HOME, TEMP or TMPDIR to the real home, or to
     ~/.claude, must not switch the rule off (review 1; kosmos#10803). */
  const holdsAHome = (root) => homes.some((h) => inside(h, root) || inSettingsOf(root, h));
  const ownRoot = OWN_ROOT_KEYS.some((k) => e[k] && !holdsAHome(e[k]) && inside(target, e[k]));
  if (ownRoot) return false;
  if (!own || stand === null) return true;   // no home to compare with: fail closed, but only outside the board's own folders
  const exempt = (temp) => Boolean(temp) && !holdsAHome(temp) && inside(target, temp);
  if (stand !== undefined) {
    const temp = opts.temp !== undefined ? opts.temp : tempForTests !== undefined ? tempForTests : os.tmpdir();
    if (inside(target, stand) && !exempt(temp)) return true;
  }
  /* This computer's own home is protected ALWAYS, even while a test names a stand-in (12-11: a test whose stand-in
     replaced it wrote one line into the real agy settings). Its temp exemption is always the real temp folder, and
     whether that folder holds a home is asked of this computer's own home only: a test's stand-in made inside temp
     must not take temp's exemption away (kosmos#10913: on Windows temp is inside the real home, so every fixture file
     there was refused once a stand-in lived in it). */
  const realTemp = os.tmpdir();
  return inside(target, own) && !(Boolean(realTemp) && !inside(own, realTemp) && !inSettingsOf(realTemp, own) && inside(target, realTemp));
}

/* The sentence for a refusal: `what` names the files in plain words, `tool` picks the how-to (claude, codex or agy). */
function refusal(what, tool) {
  return 'this is a test board (it has its own data folder), and ' + what + ' are this computer\'s own, so it did not '
    + 'write them. ' + (HOW[tool] || HOW.claude);
}

module.exports = { isTestBoard, reachesRealHome, refusal, HOW, OWN_ROOT_KEYS, inside, setForTests };
