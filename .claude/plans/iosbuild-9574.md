# iosbuild-9574: the iOS logic-test runners reuse an unchanged build (kosmos#9574)

**Measured (alone on the mini):** every ios/LogicTests/run*.sh rebuilt its suite with swiftc on every run, 7 to 22 s
each. The node suite's ios.board-parity-7084 spends about 40 s of its time on those builds: 129.9 s cold, about 46 s
warm with this change, 24/24 pass both ways.

**The change.** Each runner sources tools/ios-logic-build-cache.sh, which defines `xcrun` as a shell function. An
`xcrun swiftc ... -o OUT` is keyed on everything the binary is made from: the compiler's --version, the SDK path, every
argument in order except the -o path, and for each file argument its logical absolute path and its sha256. A hit copies
the kept binary to OUT; a miss builds as before and keeps the result (written aside, renamed into place, so two runs on
one key never leave half a binary). Entries unused for 14 days are removed. Any other xcrun call goes straight through.
The runners' build lines are unchanged, so ios/tools/check-logic-onone.sh reads the same 32 commands.
KOSMOS_SWIFT_CACHE=off builds every time; KOSMOS_SWIFT_CACHE=<dir> moves the cache.

**Why the path is in the key (review 1 BLOCKER).** Several suites compile their own path in (#filePath) and read web/
and fixtures from it when they run, so a binary built in worktree A reads A's files. Reused in worktree B it would test
A's page. The logical path (as the runner names it and as swiftc embeds it) is in the key, so the same sources in
another checkout build their own. ios.logic-build-cache-9574.test.js asserts that, with a control that a second run in
that same folder reuses its build.

**Rejected.** Caching by source contents alone (the BLOCKER above). Changing the runners' build lines to call a wrapper
(check-logic-onone.sh pins those lines; a function keeps them byte-identical). Keeping the cache inside ios/LogicTests
or ios/tools (check-logic-onone.sh reads every script there). Caching in CI across runs (a separate question; this is
per machine).

**Weakest premise.** That the key names every input. An input the build reads that is not an argument (an environment
variable swiftc honours, an included module found by search path rather than named) would not change the key. The
runners pass every source explicitly and use no search paths today; a runner that starts to would need its inputs named
as arguments. KOSMOS_SWIFT_CACHE=off is the escape hatch.

**What would change my mind.** A reuse that tests stale code in practice, or a runner whose build reads an unnamed input.
