# lockflake-9464: the eight-writers test no longer goes red on a slow Windows machine

**Finished looks like:** the test fails only when a report loses a section or a write fails for a new reason, never because one of
eight writers waited its five seconds.

**What happened:** "eight processes writing one report at once lose no section" failed on hosted Windows on 2026-12-14
(run 49342772204) and 2026-12-17 (run 50076271296, PR #11381). Both times a writer answered "another write of this report is still running".
Eight processes make 24 writes for one lock, polled every 50 ms, so on a slow machine one can be unlucky for the whole
five seconds. It says so and saves nothing; no section is lost.

**The call:** the test's writers ask again on that one message, ten times at most. Any other error still fails.

**Rejected:** a longer limit in `engine/feedback.js`. The limit is right for a person (an agent is told to try again,
rather than hanging), and a longer one only makes the test rarer to fail. Fewer writers: less of a test.

**Weakest premise:** that ten turns of five seconds are always enough. A machine too slow for that fails the test, as it should.

**Shown:**
- Limit cut to 60 ms: the old test fails with this message, the new one passes.
- Lock removed: the new test still fails, so it still checks that no section is lost.

Tests only. Nothing a person sees changes.
