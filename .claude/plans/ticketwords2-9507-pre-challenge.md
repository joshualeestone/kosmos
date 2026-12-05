---
pre_challenge: true
method: challenge-loop
branch: ticketwords2-9507
diff_hash: f492dee0efed43ad0fb2df5eea1ac73ba38f720a475c68950ccbf49f2331766a
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T00:37:24Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** ticketwords2-9507 (kosmos#9507 item 1: a window with no sign-in of its own, refused on a time-bounded route, is told what helps instead of being told to sign out).
**Iterations:** 3 on this branch, one blind reviewer at a time, each a fresh session reading the whole branch. Converged: round 3 found nothing above a nit and changed nothing.
**Final validation:** validation helper PASSED on c07bfcba24 at this hash (rc 0, 2026-12-04 18:37 CST, one queued turn, run after round 3); subdir audit rc 0.
**Measured:** server.stepuphere-8728.test.js 13 of 13, server.remotestepup-6595.test.js 31 of 31, server.stepupbutton-6616.test.js 9 of 9, the three tree guards 20, 4 and 4, each file alone, rc 0. In-memory removal of each condition of the new line: no time, no second step, no browser named, the connector's capability, a gate session id, not a cloud machine, and the whole line each fail 1 of 13; the unmutated control passes 13 of 13.
**Security, from all three rounds:** the new line can only be reached by a request that was already going to be refused, and it returns a refusal. No pass becomes a refusal and no refusal becomes a pass. It chooses a sentence.
**Not shown:** nothing was seen in a browser or on a phone, and neither way the sentence names was walked live (a real ticket window, a real fresh browser sign-in). The page and iPhone reads are from source. `recentOnly !== undefined` is a belt no test can reach, said in the comment.

#### Iteration 1
Blind reviewer, a fresh session. Read 28bb33af1c, the whole branch. BLOCKER 0, WARNING 0, NIT 4.
- [NIT] server.stepuphere-8728.test.js: one case compared the answer with itself and could not fail. FIXED in bde50b8994: each sign-in case is checked against its own named refusal.
- [NIT] two conditions of the ticket test had no control (a gate session id; a cloud machine). Left in round 1 as the file's existing gap. Round 2 raised it to a warning and it was fixed there.
- [NIT] "authenticator code" is too narrow for a person whose second step is a text. Left: five older sentences say the same, one wording change across all six belongs in its own card.
- [NIT] `recentOnly !== undefined` is redundant today. Kept as a belt.

#### Iteration 2
Blind reviewer, a second fresh session. Read bde50b8994, the whole branch. BLOCKER 0, WARNING 1, NIT 7.
- [WARNING] two conditions that keep the sentence true had no test: with `stepup.sessionOf` removed, or `!cloudMachine.isCloudMachine()` removed, all 13 tests still passed (the reviewer measured both in memory). FIXED in c07bfcba24: an assertion for a request with no gate session id and for a malformed one, and a cloud machine arm with a control beside it. Each removal now fails 1 of 13 (measured by me with the reviewer's harness, control 13 of 13).
- [NIT] the answer's `stepUpHere` was not pinned. FIXED: the answer's keys are pinned to code and error.
- [NIT] an assertion that could not fail once the line above passed. REMOVED.
- [NIT] the comment named two kinds of sign-in for a loop of three. FIXED.
- [NIT] the server comment said the advice works for an old sign-in read as a ticket. FIXED: it says the first way, at the computer, works.
- [NIT] `recentOnly !== undefined` cannot change an answer. SAID in the comment.
- [NIT] the plan carried the earlier branch's title and presented that branch's two rounds as this one's. FIXED: retitled, the carried rounds marked, this branch's rounds added.
- [NIT] the sentence's three soft spots (a texted code, an account with no second step, a browser already signed in). Left, none new to this branch; listed in the plan.

#### Iteration 3
Blind reviewer, a third fresh session. Read c07bfcba24, the whole branch, nothing marked as settled. BLOCKER 0, WARNING 0, NIT 5. Converged: no code change.
- [NIT] server.js, the comment on the new constant says a browser never let in "waits for an Allow at the computer"; since kosmos#9667 an Allow can also come from a device already let in. The sentence a person reads is still right. Left: a comment, and server.js is read as text by an iPhone logic suite, so I did not move it after the last round.
- [NIT] the sentence says "sign in to Kosmos+ there" and a browser already let in is probably signed in. That person meets one more refusal, which carries a working Sign in again button. Left for the six-sentence wording card.
- [NIT] one older assertion in the test passes under every mutation of the new line. Harmless, left.
- [NIT] `!second` reads a recorded "0" with no time as a ticket window. The gate sends the two headers together or not at all, so no real request has that shape. Left.
- [NIT] the plan's tallies for earlier rounds describe earlier heads and cannot be checked at this one. True, and what the plan says of this head was checked and holds.
