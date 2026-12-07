# tunnelstate-9838: #9838 slice 2a, the tunnel's state outside the home on Cloud boxes

Card: joshualeestone/kosmos#9838 (detail private; design on private relay #931).

## Goal
On a fresh Kosmos Cloud box whose cloud-init made /var/lib/kosmos-tunnel (owner kosmos, mode 700), the tunnel's
identity (computer key, TLS key, allowed devices) is written there, not in the home, so a later slice can encrypt the
home and the box can still be reached while it is locked.

## Change (as of review 5; round 1 replaced)
1. engine/tunnelstate.js: one rule for the state folder, read from the disk; its header comment is the full statement.
   On Linux, with AGENT_WORKFORCE_TUNNEL_STATE and AGENT_WORKFORCE_DATA unset, and only for a process of the folder's
   owner (review 5: another user, root included, keeps its home):
   a. identity files (mac_key, mac_id, mac_identity, cloud_pending_key): the folder outside if it holds one (kept for
      the process), else the home if it does;
   b. the same again with the other state files: the hosted latch (cloudmachine.LATCH), trustkeys.KEEP (the service
      key floor) and coordinator_pubkey (reviews 3 and 4: identity decides first);
   c. nothing anywhere: the folder outside if it is a plain folder of this user with mode 700, else the home (not kept).
   A folder that cannot be read, outside or home, counts as holding state (reviews 3 and 5).
2. engine/remote.js STATE_DIR and engine/orgpolicy.js stateDir ask that rule.
3. install/setup.sh uninstall: the retire (#793) asks remote.js (bounded, kosmos#8388), tagged (a "none" tag too), and
   takes only the Cloud folder. On Linux, when it could not ask and the usual folder holds no key, it says so. An
   engine with no tunnelstate.js answers "none" (review 5).
4. install/setup.sh join: fails closed with the reason when the folder outside exists but would not be used or
   cannot be read, or when the check throws or says nothing (reviews 2 to 4).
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
- [x] Review rounds 1 to 5: no BLOCKER or MAJOR open after round 2; every fix has a test whose mutation goes red.
- [ ] Round 6, then the proof, the pre-PR validation and the PR (after Pete's ENDED for the push).
