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

## Not here
The pool step itself (Baron owns it): the invocation and refusal wording go to him.
