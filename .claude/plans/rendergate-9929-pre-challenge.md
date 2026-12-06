---
pre_challenge: true
method: challenge-loop
branch: rendergate-9929
diff_hash: f9c10759af05b1a949a485dee23710cdb0aa86a6c8d7e1ebdb2805ed45c04afc
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T15:53:50Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

#9929: the promote runs board-render-auto.sh once when the board-renders gate has no record, then asks again.
validation: tools/test-staging-channel-2036.sh 123/123; test-promote-linux-7281, test-promote-named-7005 and
test-setup-staging-5032 pass. Controls: main's promote-channel.sh fails exactly the three arms that need the run;
without the INT trap only the interrupt arm fails.

#### Iteration 1: 1 SHOULD, fixed in 20181f72f0
- [SHOULD] board-render-auto.sh exits 2 on INT, so a Ctrl-C read as "recorded nothing" and the promote went on.
- [NIT, taken] the run uses the tarball the promote already holds and sha-checked, so it makes no network fetch.
#### Iteration 2: no bug
NITs: plan behind the code (fixed); a comment on the interrupt arm (added); leftovers listed in the plan.

#### What the rounds checked (both read promote-channel.sh, board-render-auto.sh and board-render-verified.sh)
- The run happens only on a first answer of 2, at most once, and never after 0 or 1.
- The record the run writes is keyed on version and sha under KOSMOS_PLUS_VERIFY_DIR, which the gate reads.
- The run's stdout goes to the terminal, never into RENDER_OUT, so it cannot change the warning line or the log.
- Nothing writes to the site before this block; the pointer-moved check still guards the longer window.
- Every caller of promote-channel.sh under tools/ either stubs the run, switches it off, stops before the gates, or
  takes the Windows path, so no test can start a real download or browser.
- board-render-check.js has 30 s step timeouts and the board start a 90 s limit, so the run cannot hang the promote.
