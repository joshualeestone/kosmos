'use strict';
/*
 * kosmos#9838 slice 2a: where the tunnel's state (computer key, TLS key, allowed devices, the hosted latch) lives.
 *
 * Everywhere but a Kosmos Cloud box it is what it always was: AGENT_WORKFORCE_TUNNEL_STATE if set, otherwise
 * <data root>/remote. On a Kosmos Cloud box, whose first boot (the coordinator's cloud-init, as root) makes
 * /var/lib/kosmos-tunnel for the kosmos user with mode 700, it is that folder, outside the home, so a later slice can
 * encrypt the home and the box can still be reached while it is locked.
 *
 * Decided from the disk, not from an environment variable, because every process must agree: the installer's join,
 * the board, the nightly update, an update run from a shell, and an agent's CLI. A variable is lost by whichever of
 * those was not started from the right environment (review 1).
 *
 * Linux only, with AGENT_WORKFORCE_TUNNEL_STATE and AGENT_WORKFORCE_DATA unset (so a second Kosmos on the box, #8402,
 * or a test sandbox never shares the folder), and only for a process of the folder's owner (review 5: another user,
 * root included, keeps its home; a folder chowned away from its owner after a join is a root's mistake to undo, and
 * the join refuses it). Then, in order:
 *   1. The folder outside holds an identity (one of IDENTITY): it is the answer, whatever its mode now
 *      (review 2: a folder that later reads 750 must not send the board to an empty home and a second identity; the
 *      tunnel and remote.js's secureStateDir set the mode back, and a folder this user cannot read fails loudly there).
 *   2. The home's folder holds an identity: the home (a box where an older release joined first keeps its identity).
 *   3. Neither holds an identity: rules 1 and 2 again with the other state files (the latch, the trust floor, the pin).
 *   4. Nothing anywhere: the folder outside, if it is a plain folder of this user with mode 700; otherwise the home.
 * A link counts as the folder it names when it holds state (rule 1 or 3), and is refused only when empty (rule 4).
 * Only state files count (review 2): a stray file, in either folder, decides nothing. State is the identity, the
 * hosted latch, and the files that must never be lost by a switch of folder (review 3): trustkeys.KEEP (the service
 * key floor, whose loss lets a forgotten key set be taken again) and orgpolicy's coordinator pin.
 * A folder that cannot be read (anything but "not there", reviews 3 and 5), outside or in the home, counts as holding
 * state: the answer stays there, so the read that cannot happen fails where it is made, and nothing quietly starts
 * again somewhere else.
 * A "holds a state file" answer (not an unreadable one) for the folder outside is kept for the life of the process: it is the one that cannot
 * change back by the rule, and it is the answer on every call of a Cloud box's board (server.js asks per request).
 */
const fs = require('node:fs');
const path = require('node:path');

const CLOUD_DIR = '/var/lib/kosmos-tunnel';
// What a joined or joining computer has (kosmos-relay crates/tunnel setup.rs), and the latch.
const IDENTITY = ['mac_key', 'mac_id', 'mac_identity', 'cloud_pending_key'];
/* Every file whose presence pins the folder: the identity, the latch, the trust floor and the coordinator pin. Read
   when asked (the modules named load nothing of this one, so no cycle). */
function stateFiles() {
  return [...IDENTITY, require('./cloudmachine').LATCH, ...require('./trustkeys').KEEP, 'coordinator_pubkey'];
}

/* 'yes' when `dir` holds a state file, 'no' when each is positively absent (ENOENT, ENOTDIR), 'unknown' otherwise
   (EACCES, say: this process cannot tell). */
function holdsState(dir, files = stateFiles()) {
  let unknown = false;
  for (const f of files) {
    try { fs.lstatSync(path.join(dir, f)); return 'yes'; } catch (e) {
      if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) unknown = true;
    }
  }
  return unknown ? 'unknown' : 'no';
}

/* Whether `dir` is a plain folder of `uid` with mode 700. */
function usable(dir, uid) {
  let st;
  try { st = fs.lstatSync(dir); } catch { return false; }
  if (!st.isDirectory()) return false;
  if (uid !== undefined && st.uid !== uid) return false;
  return (st.mode & 0o777) === 0o700;
}

const claimed = new Set();   // cloud folders seen holding an identity in this process
/* The decision, with every input given: exported for tests. */
function pick({ envState, dataOverride, platform, homeDir, cloudDir, uid }) {
  if (envState) return envState;
  if (platform !== 'linux' || dataOverride) return homeDir;
  if (claimed.has(cloudDir)) return cloudDir;
  // Every Linux computer but a new Cloud box has no such folder: one lstat, and the home (server.js asks per request).
  let st;
  try { fs.lstatSync(cloudDir); st = fs.statSync(cloudDir); } catch { return homeDir; }
  // The folder is its owner's alone (review 5): another user's Kosmos on the box, or root running the CLI, keeps its
  // own home and never reads, or writes root-owned files into, the kosmos user's tunnel folder. The owner is the
  // folder's, through a link (review 6: a root-made link to a kosmos folder is the kosmos user's); a dangling link
  // is no folder.
  if (uid !== undefined && st.uid !== uid) return homeDir;
  // The identity decides first (review 4: a stray latch or floor outside must not outrank an identity in the home),
  // then the other state files, the same way.
  for (const files of [IDENTITY, stateFiles()]) {
    const outside = holdsState(cloudDir, files);
    if (outside === 'yes') { claimed.add(cloudDir); return cloudDir; }
    if (outside === 'unknown') return cloudDir;   // not kept: a later call may read it
    // A home that cannot be read is held too (review 5): never left for an empty folder outside and a second identity.
    if (holdsState(homeDir, files) !== 'no') return homeDir;
  }
  // Nothing anywhere yet. Not kept for the process (review 4 named the window): a folder whose mode drifts between
  // boot and the join sends the join to the home, and cloudProblem stops the join there, which is what closes it.
  return usable(cloudDir, uid) ? cloudDir : homeDir;
}

function realInputs(base) {
  return {
    envState: process.env.AGENT_WORKFORCE_TUNNEL_STATE,
    dataOverride: process.env.AGENT_WORKFORCE_DATA,
    platform: process.platform,
    homeDir: path.join(base, 'remote'),
    cloudDir: CLOUD_DIR,
    uid: typeof process.getuid === 'function' ? process.getuid() : undefined,
  };
}

/* The state folder for the data root `base`. */
function stateDir(base) { return pick(realInputs(base)); }

/* For the installer's join on a Cloud box: a sentence when the folder outside exists but this process would not use
   it (so the identity would go into the home that a later slice encrypts), or cannot read it, or '' when all is well.
   It does not test that the folder can be written (a read-only mount): that fails at the tunnel, which says so.
   The coordinator's cloud-init runs the installer as the kosmos user (sudo -u kosmos), the folder's owner, so a
   normal fresh box passes the owner check. */
function cloudProblem(base, inp = realInputs(base)) {
  if (inp.envState || inp.platform !== 'linux' || inp.dataOverride) return '';
  try { fs.lstatSync(inp.cloudDir); } catch { return ''; }
  const said = inp.cloudDir + ' is there but is not a folder of this user with mode 700';
  if (pick(inp) === inp.cloudDir) {
    // Holding this box's state already (a rerun after a join), or empty and usable: fine. Anything else (it cannot be
    // read, review 4) would make the join fail later, at the tunnel, with a less useful sentence.
    if (holdsState(inp.cloudDir) === 'yes' || usable(inp.cloudDir, inp.uid)) return '';
    return said + ', and its files cannot be read';
  }
  const home = holdsState(inp.homeDir);
  if (home === 'yes') return '';   // joined in the home before: kept there on purpose
  // The home's folder cannot be read (review 7): the folder outside may be fine, so name the one that is not.
  if (home === 'unknown') return inp.homeDir + ' cannot be read, so this computer cannot tell whether it joined before';
  return said + ', so its remote-access files would go into the home';
}

function forgetForTests() { claimed.clear(); }

module.exports = { CLOUD_DIR, IDENTITY, stateFiles, stateDir, pick, realInputs, cloudProblem, forgetForTests };
