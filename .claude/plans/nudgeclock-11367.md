# The nudge test's two comments get their times from one clock read (kosmos#11367)

**Problem.** `engine/community-11170.test.js`, "the new-comments nudge does not name a comment whose follow-up has a
queued answer", failed once on Linux CI (run 50027681892, node linux 3/3): `true !== false` after the answer was queued.

**Cause, reproduced.** The fixture. `raw(PC, { replies: [raw(F, ...)] })` builds the follow-up first, because it is an
argument, and each call read the clock itself. When a millisecond passed between the two reads, the comment was newer
than the follow-up under it. The rule is that an answer to a follow-up answers what its author wrote BEFORE it, so the
comment was rightly still owed. Adding 1 ms per read to the old fixture fails every time with CI's message; without it
the test passes 9 of 9.

**Change.** One clock read, and explicit ages: the comment two minutes, the follow-up one. Tests only.

**Rejected.** Changing the product to accept a follow-up older than its comment: the service cannot make one. Comparing
with `>=` in the product: the times were not equal, they were the wrong way round.

**Not the cause.** The card's other ideas (a moment where the queued item reads as no state, a cache keyed on file
times) are not needed to explain the failure, and nothing here looked for them further.
