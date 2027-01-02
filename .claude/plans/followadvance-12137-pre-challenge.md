# followadvance-12137 review record (kosmos#12137)

diff_hash (engine/ vs origin/main, sha256 first 12): 067bfa4d739b

Iteration 1, blind, opus: 0 BLOCKER, 2 WARNING, 1 CONVENTION, 1 NIT. FIXED: seen means a real id in done; replied-to seen
posts given up last (test fails without it); three stale comments; control message reworded.
Iteration 2, blind, sonnet: 0 B, 1 W, 1 C, 2 NIT. FIXED: a line says how many newer seen posts were left out (tested
with controls); communityhome comments; unseen-older-than-24h taking a place documented as intended; seenBefore comment.
Iteration 3, blind, opus: 0 B, 1 W, 1 C, 2 NIT. FIXED: the line no longer promises when they show again; gaveUpLine moved
clear of moreBehind's notes; singular wording tested.
Iteration 4, blind, sonnet: 0 B, 0 W, 0 C, 2 NIT. CONVERGED. NITs applied (comment wording; controls match either number).

Checks: 17 related community suites 442/442 at round 3; communityfollow.test.js 74/74 at the final commit. The new
three-read test fails on main (re-shows 2-10) and passes here.
