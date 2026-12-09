---
pre_challenge: true
method: challenge-loop
branch: roomfail-9863
diff_hash: 013e5880e87b3c328336b068b50324411459baccc6c34ecbe6122b8f6d3d641b
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T20:35:35Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** roomfail-9863, carrying the whole design-shots stack (kosmos#7348, kosmos#8058, kosmos#9863): pictures of three sample screens taken on CI's hosted Mac.
**Iterations:** 3, one blind reviewer at a time, each a fresh session; round 3 read the whole stack. Converged: round 3 found no blocker; its two majors were reasoned only and are fixed.
**Final validation:** the validation helper PASSED on 8139c109fc at this hash (rc 0, one queued turn); subdir audit rc 0. The room logic suite passed (1284 of 1284) before the last two commits, which touch no file it reads.
**Measured:** the test file type-checks against the simulator SDK; the export script on an existing result bundle (6 copied, 0 on the control prefix, exit 1 on no bundle); the guards that read ui-sample.sh, ios.yml and the iPhone tree pass.
**Not shown:** the app target was not compiled with the two Debug changes and no check ran on a simulator (none runs on the fleet Mac). CI's UIKit 2/2 job is the first run.
**Plans:** .claude/plans/cishots-7348.md, .claude/plans/roomfail-9863.md

#### Iteration 1
- [MAJOR] The dark shots would come out light: the simulator's appearance switch does nothing on CI. Fixed: the board's own theme at launch, and the picture's brightness is asserted.
- [MAJOR] The file check could not tell loading from ready. Fixed: the card's value must read Opening.
- [MINOR] The export ran in the half with no such class. Fixed: gated on the class list.
- [NIT] A dead predicate arm; temp folder left on a failed exit. Fixed.

#### Iteration 2
- [BLOCKER] The theme argument was never applied in a sample launch (no web board is made). Fixed: a Debug-only apply when the app's view appears.
- [MAJOR] The dark limit was marginal with a light keyboard. Fixed: the top half is read.
- [MINOR] A 1 by 1 draw is not a sure mean. Fixed: 16 by 16, averaged in code.
- [MINOR] The file card could be off screen. Fixed: one pull down if it is not found.

#### Iteration 3
- [MAJOR] (reasoned only) The room's line is a lazy row and could be below the screen. Fixed: one push up if it is not found.
- [MAJOR] (reasoned only) The window might not be listed at first appear. Fixed: applied again on the next main turn.
- [MINOR] The post matcher was not the proven form. Fixed.
- [NIT] Stale counts in a plan and a comment. Fixed.

Rebased 12-09 onto main (2312 commits; merge-tree clean, the same 9 files and 350 lines). The quick-sends reds on the
last run were kosmos#10294, fixed on main by #10333; AIPolicies was the hosted simulator (#10478).
