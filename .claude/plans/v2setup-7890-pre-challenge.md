---
pre_challenge: true
method: challenge-loop
branch: v2setup-7890
diff_hash: d803740f7e0189a67b4297d54bcc5570bfb5c5b19135a14353f085ca6657fca3
validation: focused
subdir_audit: passed
timestamp: 2026-12-05T06:20:56Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Five blind iterations, opus, sonnet, opus, sonnet, opus. Iteration 5 found no BLOCKER, WARNING or CONVENTION:
converged. Validation was focused: tools.win-staging-verify.test.js (28 tests, 0 failures),
tools/test-publish-r2-3725.sh (offline fake bucket, all passed), tools/test-promote-channel-win.sh (all pass),
tools/test-ci-created-url-6742.sh, and the tools.*.test.js files plus the engine backup tests and the meta tests
(2,289 tests, 0 failures). Mutants: loosening "both 404" to "both failed" is caught. The workflow's three run:
blocks parse with pwsh's Parser; the irm | iex child, encoded, was run through pwsh 7 against the live
setup-0.8.47.ps1: a wrong sha fails before iex, the right one hashes 605f413bab70 and runs it. The workflow itself
cannot be started before it is on main; the plan's Known limits say the first dispatch is the real test.

## [CHALLENGE-LOOP] Ledger

### Iteration 1 (sonnet)
- [WARNING] FIXED: the irm | iex route did not hash what it ran; it now runs in a child PowerShell and hashes the
  text irm returned before iex.
- [WARNING] FIXED: the installer answer was not bound to an installer; --attest installer needs --for-setup-sha and
  a re-staged installer is refused.
- [WARNING] FIXED: the workflow did not check which zip staging names; new zip_sha input, checked against the pointer.
- [WARNING] FIXED: missing test arms (both 403, sidecar 503) added.
- [NIT] FIXED: header and usage name the new check, flag and KOSMOS_WIN_SETUP_BASE; the wait loop sleeps.

### Iteration 2 (sonnet)
- [WARNING] FIXED: Windows PowerShell 5.1 strips double quotes inside a native -Command argument; the child now goes
  by -EncodedCommand.
- [WARNING] FIXED: nothing at promote compared the record's setup_sha256 (slice B folded in): -Promote refuses unless
  it equals the staged installer's sha, or none for both; both directions tested.
- [WARNING] FIXED: a 401 or 403 was a fail record; it is now cannot tell.
- [CONVENTION] FIXED: tests for an old-shape record and for the workflow's encoded child.
- [NIT] FIXED: the plan and doc state the operator-word limit and the re-verify of old records.
- [NIT] DEFERRED: a re-stage between workflow steps; the final step now re-checks the pointer (iteration 3).

### Iteration 3 (opus)
- [WARNING] FIXED: the pointer was read without a cache-buster and only before the install; now cache-busted, before
  and after.
- [WARNING] FIXED: a failed setup check was shown as none staged; the checklist now says to re-stage, tested.
- [CONVENTION] FIXED: docs/staging-channel.md names --for-setup-sha in the printed line.
- [CONVENTION] FIXED: RELEASING.md names the flag, where the workflow runs, and the new promote rule.
- [NIT] FIXED: one predicate spelling ($null -ne $SetupBytes).
- [NIT] DEFERRED: text vs byte hash under 5.1 for a non-ASCII script; fails loud, never a false pass; stated.

### Iteration 4 (sonnet)
- [WARNING] FIXED: the promote refusal's advice hit the existing record; it now names --force-rewrite, tested.
- [NIT] FIXED: the none checklist names the URL that answered 404, tested.
- [NIT] FIXED: the gate's header lists setup_sha256 and its refusal.
- [NIT] DEFERRED: the workflow does not check the process survives step boundaries; covered by run 47475333544.

### Iteration 5 (opus)
- [NIT] DEFERRED: a failed setup check stores setup_sha256 "none" in a fail record and words the --for-setup-sha
  refusal as re-staged; nothing promotes from a fail record. Follow-up on the card.
- [NIT] DEFERRED: docs/staging-channel.md's cannot-tell list omits 401/403 for setup-<v>.ps1; the plan states it.
- [NIT] DEFERRED: the workflow reads only production addresses while V1 can be overridden; the sha and pointer
  checks make that fail, never pass.

## [CHALLENGE-LOOP] Strengths noted by reviewers
- The record spec stays single-sourced; setup_sha256 is validated only on pass.
- The promote compares against the bucket's own bytes, so a stale edge copy can only refuse.
- Inputs reach the workflow's scripts only through env, regex-checked, pinned by a test; dispatch-only trigger.
