# prepr-9486: a small pre-PR run instead of the full suite (kosmos#9486)

**Ruled (Splinter, 2026-11-30 13:26, reversible):** builders run focused tests and one guard command before a PR; CI runs
the whole suite; the merge rule (green CI on the head) is unchanged.

**What.** `yarn test:pre-pr` = `tools/pre-pr.sh`: in one queue turn, the repository guards (tools/pre-pr-guards.txt), the
test files the branch changed, the tests of each changed module, the page tests when web/ changed, six shell guards and
the two browser-check gates. `tools/pre-pr-tests.js` chooses. claude-setup's validation helper runs `test:pre-pr` in
place of `test` when a repo declares it (its own PR).

**How the list was made.** A traced run of the node suite on hosted macOS (run 46495483695) recorded the repository files
each test reads: those reading 39 or more in under 12 s, plus the guards that went red today.

**Measured.** 65 node files in 89 s on this Mac at load 13. On April's cc6a77d754 (two reds in her full run), the guards
catch one and the web/ rule the other. My own #9502 CI red (cli.exit-code-mapping) is on the list.

**Rejected.** Running it outside the queue (that is what froze the board). A light turn: its side turns refuse
run-tests.sh. All 479 page tests: 284 s, 200 of it three org-chart files.

**Weakest premise.** That CI's queue has the room, and that timing reds (which only a loaded Mac shows) are noise.
