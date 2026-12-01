# tokenverbs-9574: cli.agent-token-verbs-4491's tests run side by side (kosmos#9574)

**Measured (alone on the mini, while other agents' runs shared the machine).** 33 s for 76 tests, none over 1.2 s: the
time was 76 CLI launches one after another. With the tests wrapped in one `test.describe(..., { concurrency: 8 })`:
76/76 in 15.0, 22.8, 18.7 and 18.3 s over four runs (the spread is the machine's other load).

**Why they can run together.** Each test starts its own stub board on a port of its own (withStub, or the refusal
tests' own server), and its own throwaway home (makeHome, mkdtemp). Nothing in the file writes process.env or a shared
file; each CLI gets its own env object. The change adds two lines around the existing tests and changes none of them.

**Rejected.** Fewer CLI launches per test (each launch is what a test checks). A higher concurrency (8 already makes
the file small next to the suite's others; more would only crowd the runner).

**Weakest premise.** That nothing shared is hidden in the CLI itself, for example a lock or a cache file under a
fixed path that two CLIs at once could fight over. Four clean runs say no such fight happens here; a reviewer reads
install/kosmos for it.
