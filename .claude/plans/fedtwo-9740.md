# fedtwo-9740: an automated two-account federation proof (#9740 item 2)

## Problem
Sharing a project with someone on another Kosmos+ account (owner invite, outsider verify and join, posts
both ways, remove, withdraw) was last proven by hand on two Macs on 10-03 (#3311 stage 1, card rows B2 and
B3). Repeating it took two Macs and a person, so it was not repeated after changes.

## Change
A new harness, `tools/fed-two-e2e-9740.js`, made from `tools/fed-own-e2e.js` (one account, two computers).
It keeps that file's sandbox, coordinator, relay, board start-up, teardown and steps 1 to 3 controls, and
replaces the scenario:
- 4: two accounts by web sign-up; A signs in to the owner's, B to the outsider's.
- 5: A makes a project with its agent and invites a person; the code carries its sealing half; Members
  shows the invite pending.
- 6: B is refused a code one character off (control), verifies the real one, sees the project's name and
  joins; Members shows B joined on B's edge.
- 7: one relay room, two seats of two different accounts; posts both ways arrive as external rows, are
  never typed into the other pane, own posts are (control); the detector fails a never-posted string.
- 8: A removes B; Members shows removed; posts after it cross neither way (watched, rooms shown readable);
  the spent code is refused. #5404 (B not told) is a known gap and not asserted.
- 9: a second invite is withdrawn; Members shows withdrawn; its code is refused.

The helpers it shares with fed-own-e2e.js are registered in `tools.fedproof-helpers-in-sync-6287.test.js`,
as family and companybackup are. Only the local debug coordinator and relay are used; the live run is item 3
(#3311 stage 2) and waits for real test accounts (#9752). The harness is run by hand on one Mac, not in CI (it needs
the relay's debug binaries).

## Not changed
No product code. fed-own-e2e.js is untouched.

## Validation
The harness itself against the October debug binaries on this Mac (they carry the withdraw route: step 9's
withdraw answers withdrawn:true there, not unsupported), and the focused tests that read tools/
(helpers in sync, browser-checks quiet, pwsh cache, every test runs, engine reachable) with the name and
brand guards.
