# fedownletin-9740: fed-own-e2e lets the other computer in before it posts

Card: kosmos#9740, item 1 of "What I would build first".

## Problem
`tools/fed-own-e2e.js` (#4693) predates the let-in step (#4658 slice 2): a computer that joins its
owner's project by own code holds its posts until the owner's computer allows it. The harness posted
from B straight away, so step 6 "B's post arrives on A" reported FAIL for designed behaviour (48/49 on
main ba874766d5). A real regression in B to A delivery could not be told from the missing step.

## Change
One new step, 6b, between A's post landing on B and B's post:
1. Control: B posts once while waiting; the very next room line says it is held on this computer.
2. B's own-compare shows a code and pending:true; A's own-waiting lists B (its mac_id) with the same code.
3. A posts own-allow; B posts own-confirm (retried on a transient error; in this unsealed room confirm succeeds once B shows a code).
4. B's own-compare then says pending:false, and the held post is not on A before the Allow, arrives on A after it, and is never typed into A's pane.
Step 6's existing B to A delivery check then runs unchanged.

## Not changed
No product code. The two-account proof (item 2) and the live run (item 3) are separate.

## Validation
The harness itself, against the October debug binaries on this Mac (main was 48/49 there), and the
focused tests that read this file (fedproof helpers in sync, browser-checks quiet) with the name, brand
and reachable guards. The run counts for the final commit are in the PR body.
