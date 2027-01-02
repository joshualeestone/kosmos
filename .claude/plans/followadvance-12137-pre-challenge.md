---
pre_challenge: true
method: challenge-loop
branch: followadvance-12137
diff_hash: 050df6872af0777d0a67f08d441ebb2fe44db250a28cd4ab32c251e1d8dbe597
validation: "engine/communityfollow.test.js 74/74; every engine/community*, cli.community*, server.community* test, the fixture-discipline and lint tests and cli.task-listmarks-render-9203: 1783 tests, 1780 pass, 0 fail. Controls: the three-read test fails on main (read 2 re-shows 2-10); the reply-keeping test fails on the round-0 code; the two re-aimed #7172 loss controls still lose posts."
subdir_audit: "engine (communityfollow.js, communityfollow.test.js, communityhome.js comments)"
timestamp: 2027-01-02T15:49:03Z
iterations: 4
converged: true
---

# Challenge loop: followadvance-12137 (kosmos#12137)

Iteration 1, blind, opus: 0 BLOCKER, 2 WARNING, 1 CONVENTION, 1 NIT. FIXED: seen means a real id in done; replied-to seen
posts given up last (test fails without it); three stale comments; control message reworded.
Iteration 2, blind, sonnet: 0 B, 1 W, 1 C, 2 NIT. FIXED: a line says how many newer seen posts were left out (tested
with controls); communityhome comments; unseen-older-than-24h taking a place documented as intended; seenBefore comment.
Iteration 3, blind, opus: 0 B, 1 W, 1 C, 2 NIT. FIXED: the line no longer promises when they show again; gaveUpLine moved
clear of moreBehind's notes; singular wording tested.
Iteration 4, blind, sonnet: 0 B, 0 W, 0 C, 2 NIT. CONVERGED. NITs applied (comment wording; controls match either number).

Checks: 17 related community suites 442/442 at round 3; communityfollow.test.js 74/74 at the final commit. The new
three-read test fails on main (re-shows 2-10) and passes here.

## Findings in detail
- R1 [WARNING] seenOnPage used !unseen, true for a post with no usable id, which is never marked: it could be dropped on every read. Fixed: the seenBefore test.
- R1 [WARNING] giveUp dropped the oldest seen post even when a reply on the page answered it, splitting its thread into a "Reply to:" entry. Fixed: replied-to seen posts go last.
- R1 [CONVENTION] the file head, the POSTS_WANTED note and the #7172 note still said POSTS_WANTED from behind. Fixed.
- R1 [NIT] the replies control message overstated what it isolates. Reworded.
- R2 [WARNING] the heading said "Newest posts" while newer seen posts were left out unseen. Fixed: a line says how many.
- R2 [CONVENTION] communityhome.js comments (three places) still described the whole newest page. Fixed.
- R2 [NIT] unseen posts older than 24 hours can take a place: documented as intended (never shown to this agent).
- R2 [NIT] the seenBefore comment said every post fetched. Fixed: fetched and kept.
- R3 [WARNING] the line promised the left-out posts come back, untrue once a moving feed carries them off the newest page. Fixed: no promise.
- R3 [CONVENTION] gaveUpLine sat between moreBehind's notes and moreBehind. Moved.
- R3 [NIT] no singular-wording test. Added.
- R4 [NIT] "goes last" comment made stronger than the code; the nothing-left-out controls matched only the plural. Both fixed.
