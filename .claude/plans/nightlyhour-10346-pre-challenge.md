---
pre_challenge: true
method: challenge-loop
branch: nightlyhour-10346
diff_hash: 5a9be367f98dd9cb2d8a0f2b244daef8fd753ead1127517c3c74e4fae8de47bc
validation: passed (tools/test-browser-checks-workflow.sh, tools/test-nightly-plain-9636.sh and tools/test-page-failed-list-9785.sh all green; the workflow parses with schedule [{cron: '0 17 * * *'}]. Full suite not run: one cron line and two comments)
subdir_audit: passed
timestamp: 2026-12-07T13:26:48Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10346: the nightly full page check moves from 03:30 CST to 11:00 Central. One blind round (sonnet) on the whole branch.

#### Iteration 1
- No blocker, no should-fix. Cron checked against the stated hours; no file reads the old hour (repo grep); both workflow tests run and pass.
- [NIT] "night"/"nightly" remain as the run's name. Left: renaming is churn.
- [NIT] "outside cut hours" is a measured claim the file cannot check. Accepted, it cites #9889.
- Checked: '0 17 * * *' is 17:00 UTC, 11:00 CST now (December) and 12:00 CDT in summer; the comment at line 49 says exactly that.
- Checked: git grep at HEAD for 09:30, '30 9', 03:30 and 04:30 finds no workflow, tool, test or script reading the old time; only dated .claude/plans notes, left as records.
- Checked: nightly-plain.yml (0 9 * * *) and windows-rest.yml (0 10 * * *) neither read nor wait on this workflow, so no ordering assumption breaks.
- Checked: no tool in tools/ reads the nightly card or the run list at a fixed time; tools/bc-pr-select.js:169 only mentions the card in a comment.
- Checked: the card job (lines 196-209) is time-independent: one concurrency lane, first attempts only. "Merges land overnight" (line 205) is about main's head and still true.
- Checked: line 75's "avoid re-running old nights around 17:00 UTC" agrees with the new cron.
- Ran: tools/test-browser-checks-workflow.sh ("all browser-checks-workflow invariants hold") and tools/test-nightly-plain-9636.sh ("0 failures").
