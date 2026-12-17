# importstamp-11366: decline-imports test sees every home-file rewrite (kosmos#11366)

Finished means: server.decline-imports-8039.test.js no longer fails on Linux CI when two same-size rewrites of the home instructions land in one file-system tick.

- Cause: engine/importsfrom.js keeps the home reading while size, mtime and ctime are unchanged; the test's two rewrites are 18 bytes each, so inside one tick they look unchanged and the old reading came back ("CONTROL: the yes is back before the two refusals", CI run 50027776368).
- Change (test only): a writeHome helper writes the file and moves its time a further second on each call; the three home rewrites in the test use it.
- Proof: a throwaway preload that rounds those file times to 100 ms (harsher than Linux's tick of a few ms; this Mac's file system has neither) makes main's test fail the same assertion 2 of 3 runs; the fixed test passes 3 of 3 with it and 3 of 3 without.
- Decided: fix the test, not the reader. Rejected: keying the reader on content (read every file on every call, losing the cache's point) for a same-size edit inside one tick by a person, which also lapses after KEEP_MS. What would change my mind: a real report of a stale imports answer after an edit.
- Weakest premise: that this is the only same-size pair; the only rewrites of the home file in this test are the three changed here.
- Review 2 (Opus): a second path fails the same assertion: a call slower than SLOW_MS (30 ms) has its answer held ten seconds without reading the disk. writeHome now also calls importsFromForTests.setBudget(), which restores the default budget and forgets held answers; engine.reachable.test.js's note on that seam names this test.
- Control for review 2: a throwaway copy forces the call before CONTROL out of time (budget -1, held answers kept). Without writeHome's reset it fails the same assertion; with it, 9 of 9.
