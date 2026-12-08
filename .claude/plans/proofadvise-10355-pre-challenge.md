---
pre_challenge: true
method: challenge-loop
branch: proofadvise-10355
diff_hash: 0dced3cf2298717fd641bb3e2c60a7781f6e881f2e4a124791d3c1e72d63f2ed
validation: passed (tools/test-proof-check-10355.sh 34 of 34; the workflow step extracted from the YAML and run as written from a scratch clone of main on #10360, #10224, #10459 and #10459 under a wrong branch name)
subdir_audit: passed
timestamp: 2026-12-08T06:47:44Z
iterations: 2
converged: true
---

# Challenge loop: proofadvise-10355 (kosmos#10355)

The proof check moves from pull_request_target (every run startup_failure: GitHub restricts that trigger on public
repositories by default) to pull_request, advisory. Enforcement is the merge pool's run of main's copy (Baron,
installed 2026-12-08 00:44). The repository's Actions policy is not changed (Splinter, 00:40 and 00:45).

### Iteration 1 (Opus, blind)

- [WARNING] proof-check.yml: a pull request changing only the checker script was told "this run reads the pull
  request's own copy of the workflow"; main's checker ran. FIXED: one sentence per changed file.
- [WARNING] the run said in the present tense that the pool runs this check; the pool step was not yet live. FIXED:
  the pool step is live (00:44); the note now says "this run holds no merge. A merge through the merge pool runs
  main's copy ...", and the header states the lane limit.
- [NIT] stacked pull request: the changed-file sentence is against the default branch. Stated in the header.
- [NIT] stale comment on edited triggers. FIXED.
- [NIT] stale "required check by name" comment. FIXED: the job never fails, so it adds nothing as a required check.
- [NIT] a conflicting pull request gets no run. FIXED: stated in the header.

### Iteration 2 (Sonnet, blind)

- No BLOCKER and no WARNING.
- [NIT] git diff --quiet treated any non-zero exit as "changed". FIXED: only exit 1 means changed.
- [NIT] a failed merge-base drops the changed-file sentences; the checker's own line says why. Left: true output.
- [NIT] the warning title says "No matching review proof" on a fetch failure; the body says the real reason. Left.
- [NIT] stacked pull requests are judged against the default branch. Stated, as the gate takes it.
- [NIT] the header's pool facts are not verified by the repository. Reworded to class words; the facts are on the card.

### Final Ledger

Converged at iteration 2: no BLOCKER or WARNING open. Tests 34 of 34.
