# tunnelstate-9838: #9838 slice 2a, the tunnel's state outside the home on Cloud boxes

Card: joshualeestone/kosmos#9838 (detail private; design on private relay #931).

## Goal
On a fresh Kosmos Cloud box whose cloud-init made /var/lib/kosmos-tunnel (owner kosmos, mode 700), the tunnel's
identity (computer key, TLS key, allowed devices) is written there, not in the home, so a later slice can encrypt the
home and the box can still be reached while it is locked.

## Change
1. install/setup.sh, inside the kosmos-cloud-join block: `_kosmos_cloud_tunnel_state <dir>` exports
   AGENT_WORKFORCE_TUNNEL_STATE before the join, only on Linux with KOSMOS_CLOUD=1, the variable unset, the folder a
   plain directory of this user with mode 700, and no files yet in the home's default state folder.
2. engine/linuxboard.js: carriedEnv carries the variable into the board unit and the nightly update unit, only for a
   plain absolute path to a real directory the installer owns with mode 700.

## Not in this change
- Creating the folder: root's cloud-init, relay coordinator (separate relay PR).
- Existing boxes: unchanged (design: new box plus a move).
- The locked unit and helper (later slices).

## Status
- [x] Built, 11 new tests, mutations red, 1503 related tests green.
- [ ] Review loop.
