# randomreds-10052: tests that need a closed port take one nobody else can be handed

Addresses #10730 and #10738. Second half; the first was PR #10740, which added `test-support/closed-port.js`.

**The fault.** A test listened on port 0, read the number, closed, and then relied on nothing answering there. The system may hand that number to the next server at once.

**The change.**
- Every test that did this in JavaScript now calls `closedPort()`: a port from 20200 to 31999, below each system's hand-out range.
- Six shell tests did it too. They now pick from the same range. Three use python3, as they did, and say so when they find no port; three use the shared helper, since they already need node.
- `test-support/closed-port.js` asks whether anything answers on the port before it tries to listen there. On a Mac the listen alone succeeds on a port a service holds on every address (measured in review).
- `engine/openaiaccounts.chatgpt-driver-2338.test.js` (#10738): one test left its stand-in sign-in running, and it wrote its account while a later test was counting accounts. That test now waits for its own sign-in to finish. So the red was the test, not the product.
- `tools/test-pkg-checksum-1670.sh`: when its control fails, it prints what the run said. It changes no result.

**Left alone, on purpose.** Browser checks, the `*-e2e` tools, `test-kosmos-addr-reclaim-3079.sh` and `test-tunnel-handshake-gate.sh`, which free a port and then LISTEN on it themselves. A clash there fails loudly at the listen, and they do not rely on nothing answering.

**Weakest premise.** That #10738's red was that leftover sign-in. The order of the writes fits and the failure is one extra account, but it was red once and was not reproduced. Would change my mind: the same red after this merges.

**Review, round 1 (Opus, 2026-12-11).** No blocker, three warnings, three nits, all fixed: two places in `engine/backupupload.test.js`, two more shell tests, and the port held on every address.

**Merge after 0.8.58 is out** (Splinter's line for the pool).
