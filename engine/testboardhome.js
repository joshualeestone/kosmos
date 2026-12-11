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

/* How a tester still runs a Claude agent on a test board, in the refusal itself (Splinter 12-11 15:57). */
const HOW = 'To run a Claude agent on a test board, start the board with its own home folder too (AGENT_WORKFORCE_HOME), '
  + 'add a Claude account in that board\'s Settings, sign in there once with an account kept for testing, and create the '
  + 'agent on that account. Never copy this computer\'s own sign-in into it.';

function pre(env) { return require('./worlds').preWorldEnv(env || process.env); }
function isTestBoard(env) { return Boolean(pre(env).AGENT_WORKFORCE_DATA); }

/* For tests only: the folder that stands for the real home, and the temp folder, so the writers' backstops can be shown
   to refuse without a test ever pointing at this machine's own home. undefined restores the real answers. */
let homeForTests;
let tempForTests;
function setForTests(o) { homeForTests = o ? o.realHome : undefined; tempForTests = o ? o.temp : undefined; }

/* Is `p` the folder `root` or inside it? Case-blind, as Windows and the Mac's default disk are. */
function inside(p, root) {
  if (!p || !root) return false;
  const a = path.resolve(String(p)).toLowerCase(), b = path.resolve(String(root)).toLowerCase();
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
  if (OWN_ROOT_KEYS.some((k) => e[k] && inside(target, e[k]))) return false;
  /* The stand-in home a test names, with the temp folder it names. */
  const stand = opts.realHome !== undefined ? opts.realHome : homeForTests;
  if (stand === null) return true;   // a home that could not be read: fail closed
  if (stand !== undefined) {
    const temp = opts.temp !== undefined ? opts.temp : tempForTests !== undefined ? tempForTests : os.tmpdir();
    if (inside(target, stand) && !(temp && inside(target, temp))) return true;
  }
  /* This computer's own home is protected ALWAYS, even while a test names a stand-in (12-11: a test whose stand-in
     replaced it wrote one line into the real agy settings). Its temp exemption is always the real temp folder. */
  let own = null;
  try { own = os.userInfo().homedir || null; } catch { own = null; }
  if (!own) return true;
  return inside(target, own) && !inside(target, os.tmpdir());
}

/* The sentence for a refusal; `what` names the file or folder in plain words ("this computer's own Claude settings"). */
function refusal(what) {
  return 'this is a test board (it has its own data folder), and ' + what + ' belong to this computer\'s own setup, '
    + 'so it did not write them. ' + HOW;
}

module.exports = { isTestBoard, reachesRealHome, refusal, HOW, OWN_ROOT_KEYS, inside, setForTests };
