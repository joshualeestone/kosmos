# dmroll-9574: the rollover tests fill threads without fsync (kosmos#9574)

**Measured (alone on the mini).** server.dm-rollover-5841.test.js: 105.7 s for 21 tests (65 s on hosted). Nearly
every test fills a thread to the cap (chat.MAX_MESSAGES, 1000) with appendMessage. A CPU profile of 1000 appends:
9.9 s, of which fsync is 7.3 s (securewrite's flushOrThrow and syncDir, through store.saveFlushed). After: 8.8 s,
21/21.

**The change, test file only.** A `withoutFsync(fn)` helper swaps fs.fsyncSync for a no-op while a test FILLS a
thread, and puts the real one back in a finally. securewrite calls fs.fsyncSync through the shared module, so the
swap reaches it (the same seam engine/accounts.fsync-5434 and agyhooks.fsync-5434 use to watch flushes). The append
each test is about keeps the real flush, single appends included (review 1: two went through fill): the two loops that ran one past the cap (`i <= CAP`) are split so the
rollover append runs outside the helper.

**The guard.** The rollover test asserts fs.fsyncSync is still the function taken at load (REAL_FSYNC) and that the
rollover append flushes at least once. A mutant whose helper never restores fsync turns 7 tests red; my first guard
only counted calls and stayed green on that mutant (it counted calls to the leaked no-op), so it compares identity now.

**Why skipping the flush loses no check.** A flush is observable only across a crash between two writes, and no test
in this file crashes anything; what they check (the full file set aside, the chain, the counts, a failed write put
back, the link or rename fallback) is file content and names, which fsync does not change.

**Rejected.** A smaller MAX_MESSAGES for tests (a seam in the product and the carry of 200 assumes the real cap); a
switch in securewrite to skip fsync (a production path a variable could turn off).

**Weakest premise.** That no test here depends on fsync's timing (for example a race the slower writes hid). All 21
pass, and the rollover append itself still flushes.
