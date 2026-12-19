# threadfollow-0867: render-thread vs the claude-follow switch read (0.8.67 cut red)

## What failed
The 0.8.67 staging cut (pin 4d64979c68, launched 07:02 12-19) stopped at step 3+3b on one page check,
render-thread, red twice: "no console errors or page exceptions on any driven state" saw three
"Failed to load resource ... 404". Run alone on Mortals with the URL printed: all three are
GET /api/agent/<name>/claude-follow (mara twice, rook once).

## Why
#11513 (kosmos#10781 slice 4a) added the agent panel's "Use your own Claude Code" switch. The page asks that
route on every agent it shows; the route answers 404 for a name with no agent job on this computer
(create.readJob). render-thread's board draws its agents without job files, so every agent page there
gets the 404. The page treats a non-ok answer as "no switch" and keeps the row hidden, which is correct.
render-thread is not gated and not in the PR CI allowlist, so the cut was its first run since #11513.

## Decision
Fix the check, not the product: a URL- and status-pinned exemption (exempt404Follow), same shape as the
file's avatar and Files exemptions, plus five CONTROL checks (covers the 404; not a 500 there; not a
deeper route; not a sibling route's 404; not a path with an extra segment before it). Because the
exemption covers any name, mara's page also asserts the 404 is the route's own ("this computer has no
agent by that name"), so a route that no longer exists (the server's generic 404) still fails.

Rejected: making the route answer 200 {offered:false} for an unknown name. It changes a route contract
during a release, and the page is already right.

Weakest premise: on a real computer a borrowed-name agent's page also logs this 404 in the console.
That is noise, not wrong behaviour; noted on kosmos#10781 for its owner.

## Proof
Mortals, one check (KOSMOS_BC_CI_ALLOWLIST=render-thread), detached worktree at the bump 9f871e7366:
- without the change: FAIL, the three 404s (the cut's own red, reproduced with the URLs printed);
- the branch at fd598c62f5 applied: PASS render-thread, rc 0, all controls and the 404-sentence assertion green;
- the same with the expected sentence mutated: FAIL on that assertion alone, so it can fail.
