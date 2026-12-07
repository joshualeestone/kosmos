'use strict';
/*
 * kosmos#9838 slice 2a: where the tunnel's state (computer key, TLS key, allowed devices, the hosted latch) lives.
 *
 * Everywhere but a Kosmos Cloud box it is what it always was: AGENT_WORKFORCE_TUNNEL_STATE if set, otherwise
 * <data root>/remote. On a Kosmos Cloud box, whose first boot (the coordinator's cloud-init, as root) makes
 * /var/lib/kosmos-tunnel for the kosmos user with mode 700, it is that folder, outside the home, so a later slice can
 * encrypt the home and the box can still be reached while it is locked.
 *
 * Decided from the disk on every call, not from an environment variable, because every process must agree: the
 * installer's join, the board, the nightly update, an update run from a shell, and an agent's CLI. A variable is lost
 * by whichever of those was not started from the right environment, and a board that looked in the home while its
 * identity sat outside would start a second identity (review 1 of this branch).
 *
 * The folder is used only when ALL hold:
 *   - Linux, AGENT_WORKFORCE_TUNNEL_STATE unset, and the default data root (AGENT_WORKFORCE_DATA unset), so a second
 *     Kosmos on the box (#8402) or a test sandbox never shares it;
 *   - it is a real folder (not a link) owned by this process's user, mode exactly 700;
 *   - it already holds something, OR the home's default folder holds nothing. So a box that took its identity in the
 *     home (an older release installed first) keeps it there, and a box whose identity is outside keeps finding it
 *     there. Once the folder holds the identity, it is the answer for good.
 */
const fs = require('node:fs');
const path = require('node:path');

const CLOUD_DIR = '/var/lib/kosmos-tunnel';

function nonEmpty(dir) {
  try { return fs.readdirSync(dir).length > 0; } catch { return false; }
}

/* Whether `dir` is a plain folder of `uid` with mode 700. */
function usable(dir, uid) {
  let st;
  try { st = fs.lstatSync(dir); } catch { return false; }
  if (!st.isDirectory()) return false;
  if (uid !== undefined && st.uid !== uid) return false;
  return (st.mode & 0o777) === 0o700;
}

/* The decision, with every input given: exported for tests. */
function pick({ envState, dataOverride, platform, homeDir, cloudDir, uid }) {
  if (envState) return envState;
  if (platform !== 'linux' || dataOverride) return homeDir;
  if (!usable(cloudDir, uid)) return homeDir;
  if (nonEmpty(cloudDir) || !nonEmpty(homeDir)) return cloudDir;
  return homeDir;
}

/* The state folder for the data root `base`. */
function stateDir(base) {
  return pick({
    envState: process.env.AGENT_WORKFORCE_TUNNEL_STATE,
    dataOverride: process.env.AGENT_WORKFORCE_DATA,
    platform: process.platform,
    homeDir: path.join(base, 'remote'),
    cloudDir: CLOUD_DIR,
    uid: typeof process.getuid === 'function' ? process.getuid() : undefined,
  });
}

module.exports = { CLOUD_DIR, stateDir, pick, usable };
