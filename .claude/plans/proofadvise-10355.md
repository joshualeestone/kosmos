# kosmos#10355: the proof check runs, as advisory on pull_request; the merge pool enforces

## Why
proof-check.yml (PR #10360) ran on pull_request_target, which GitHub restricts on public repositories by default:
all 26 runs since its merge ended in startup_failure with no job, so nothing was checked.

## Decision (Splinter, 2026-12-08 00:40)
- No change to the repository's Actions policy: that default guards every workflow here, not only this one.
- Enforcement moves to the merge pool (Baron's), which runs MAIN's copy of tools/proof-check-10355.sh against each
  pull request before merging and refuses on a failure. A pull request cannot edit that copy.
- The workflow moves to pull_request, is named and worded advisory, never fails, says in its output that the pool's
  run counts, and names a pull request that changes the checker or the workflow.

## Changes
- .github/workflows/proof-check.yml: pull_request; name "proof-check (advisory)"; the KOSMOS_CI_PROOF_CHECK switch is
  gone (a pull request controls its own workflow file under pull_request, so an enforce mode here would mean nothing);
  a notice on a match, a warning otherwise, exit 0 always; the touched-checker sentence.

## Proof (done when)
The step as written, run on three real pull requests from a scratch clone of main: #10360 matches and is named as
changing the check; #10224 does not match (rebased after its proof); #10459 matches, not named.

## The pool step (Baron owns it)
Installed in Baron's merge pool 2026-12-08 00:44: main's copy, read from origin/main's objects, before the CI wait;
on a refusal it posts the checker's one line on the pull request and in the releases room. His controls: #10360
pass, #10224 refused, #10459 pass, the same head under a wrong branch name refused.

## Limit, measured
Not every merge goes through the pool: 9 of the last 40 merged pull requests were made outside it (Baron, 00:45).
Those are held only by this advisory run. Per Splinter's stated condition, allowing pull_request_target for this
repository goes to Josh as a one-line ask (Splinter's to make).
