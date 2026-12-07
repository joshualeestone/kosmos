# tunnelstate-9838: #9838 slice 2a, the tunnel's state outside the home on Cloud boxes

Card: joshualeestone/kosmos#9838 (detail private; design on private relay #931).

## Goal
On a fresh Kosmos Cloud box whose cloud-init made /var/lib/kosmos-tunnel (owner kosmos, mode 700), the tunnel's
identity (computer key, TLS key, allowed devices) is written there, not in the home, so a later slice can encrypt the
home and the box can still be reached while it is locked.

## Change (round 2 design; round 1 replaced)
1. engine/tunnelstate.js: one rule for the state folder, read from the disk. On Linux, with AGENT_WORKFORCE_TUNNEL_STATE
   and AGENT_WORKFORCE_DATA unset: the folder outside if it holds an identity file (sticky, kept for the process);
   else the home if it does; else the folder outside if it is a plain folder of this user with mode 700; else the home.
   Only identity files count (mac_key, mac_id, mac_identity, cloud_pending_key, hosted). Review 2.
2. engine/remote.js STATE_DIR and engine/orgpolicy.js stateDir ask that rule.
3. install/setup.sh uninstall: the retire (#793) asks remote.js (bounded, kosmos#8388), tagged, and takes only the
   Cloud folder (tunnelstate.js CLOUD_DIR, one copy).
4. install/setup.sh join: stops with the reason when the folder outside exists but would not be used (review 2).
5. remote.js clearStateDir and secureStateDir take the folder once.
6. Guards: the #1732 inventory row (linux-only-branch) and the reachable excuse for forgetForTests.

Backups: a restored copy of the home carries no tunnel identity on a Cloud box. Intended: the identity is not content.

## Why not an environment variable (round 1)
Round 1 exported AGENT_WORKFORCE_TUNNEL_STATE from setup.sh and carried it into the units. Review 1: any later
setup.sh run not started from the board unit (kosmos update from a shell, a curl rerun) loses it, the board starts a
second identity, and installBoard deletes the nightly units. A CLI or agent outside the board also reads the wrong
folder. A disk rule gives every process the same answer.

## Not in this change
- Creating the folder: root's cloud-init, relay coordinator (separate relay PR).
- Existing boxes: unchanged (design: new box plus a move).
- The locked unit and helper (later slices).

## Status
- [x] Round 2 fixes: 20 new tests, every mutation red, 2447 related tests (0 fail, 18 skipped).
- [ ] Review loop.
