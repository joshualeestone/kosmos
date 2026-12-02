---
pre_challenge: true
method: challenge-loop
branch: pkgsig-9702
diff_hash: ed5ad722f05465dd6780b8f9e32e90bb34a6d29b273fb3248ba9676b15ea10e9
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T16:08:29Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 1 BLOCKER, 13 WARNINGs, 1 CONVENTION, and NITs (counted per iteration below)
**Fixed:** 1 BLOCKER, 11 WARNINGs, 1 CONVENTION | **Deferred:** 2 WARNINGs (iteration 7, reasons below) | **Asked (awaiting user):** 0

Order note: the branch was squashed into one commit and rebased onto origin/main after iteration 6 (package.json
resolved by hand, keeping main's additions and the new test entry); iteration 7 reviewed the rebased head.
Validation ran through the machine queue on the final head d6c38a2a60: pre-pr 488 tests, 0 fail; validation-log PASSED (hash ed5ad722f054); subdir audit rc 0. After iteration 7, one comment in tools/lib/pkg-signer.sh (the one-signature-block check) was reworded to say what the check guarantees; no code changed, and validation re-ran on that head.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
- [BLOCKER] tools/lib/pkg-signer.sh - the table of contents could carry more than one signature block, and the check read the first --> FIXED: exactly one signature and one x-signature block are required, with a refusal arm for two

#### Iteration 2
**Reviewer model:** opus
- [WARNING] tools/lib/pkg-signer.sh - the certificate list was checked but not tied to the signature that was verified --> FIXED: step 7, the CMS signature verified over the pkg's checksum, with its one signer equal to the leaf; arms for another key's CMS and a CMS that does not verify

#### Iteration 3
**Reviewer model:** sonnet
- [WARNING] tools/lib/pkg-signer.sh - the checksum was not compared with the table of contents' hash --> FIXED: digest compare, arm 24
- [WARNING] tools/lib/pkg-signer.sh - offsets and sizes from the table of contents were unbounded --> FIXED: checksum 20 or 32, CMS bounded, arms 25 and 26
- [WARNING] tools/lib/pkg-signer.sh - extension OIDs matched as substrings --> FIXED: matched as whole lines
- [WARNING] tools/verify-served.sh - the library was loaded from the script's folder only --> FIXED: both locations tried
- [NIT] tools/test-pkg-signer-9702.sh - the CMS corruption arm changed padding --> FIXED: it changes the signature value

#### Iteration 4
**Reviewer model:** opus
- [WARNING] tools/lib/pkg-signer.sh - `-CAfile` also trusts the machine's store under OpenSSL 3 and later --> FIXED: `-trusted`, arm 28 with a root in the store
- [WARNING] tools/lib/pkg-signer.sh - more than three certificates were accepted --> FIXED: exactly three, arm 27
- [WARNING] tools/lib/pkg-signer.sh - an over-long number in a table of contents tag --> FIXED: tags over 9 digits refuse
- [NIT] tools/test-pkg-signer-9702.sh - no sha256 arm --> FIXED: arm 29

#### Iteration 5
**Reviewer model:** sonnet
- [WARNING] tools/lib/pkg-signer.sh - the bounds were looser than any real pkg needs --> FIXED: CMS at most 64 KiB, table of contents at most 1 MiB, arm 30
- [CONVENTION] tools/lib/pkg-signer.sh - header comment wording for a public repo --> FIXED: describes what is checked
- [NIT] digest choice comment --> FIXED

#### Iteration 6
**Reviewer model:** opus
- [WARNING] package.json - conflicts with main --> FIXED: rebased, resolved by hand
- [WARNING] tools/lib/pkg-signer.sh - the xar header size was not checked --> FIXED: must be 28, arm 31, mutation measured red on its own arm
- [NIT] tools/verify-served.sh - "NOT signed by" also covered checks that could not run --> FIXED: "NOT accepted: <step>"
- [NIT] tools/verify-served.sh - library load order --> FIXED: the copy beside the script first
- [NIT] tools/test-pkg-signer-9702.sh - arm 13's sed range relied on wrapping --> FIXED: asserts exactly one block came out
- [NIT] no arms for the one-signer guard and the start-time choice --> not acted on: stated in the plan's Not covered, with why
- [NIT] reuse of the arm 5 chain --> FIXED: guarded

#### Iteration 7
**Reviewer model:** sonnet
- [WARNING] tools/lib/pkg-signer.sh:96 - no trap for the scratch directory on SIGINT --> DEFERRED: the same deferral already recorded in the plan (a sourced function would replace its caller's trap); the directory holds public bytes only
- [WARNING] tools/verify-served.sh - the block is gated on pkgutil but also needs xar, dd, od, openssl --> DEFERRED: a missing tool refuses with "its certificates could NOT be read", failing closed with a named line; verify-served runs on macOS where all are present
- [NIT] digest picked by checksum size --> not acted on: only 20 and 32 are accepted and a mismatched digest cannot match
- [NIT] name the critical extension behind -ignore_critical --> not acted on: the comment states why the step ignores it
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status |
|---|------|----------|------|--------|-------------|--------|
| 1 | 1 | BLOCKER | tools/lib/pkg-signer.sh | BRANCH | more than one signature block | FIXED |
| 2 | 2 | WARNING | tools/lib/pkg-signer.sh | BRANCH | certificates not tied to the verified signature | FIXED |
| 3-6 | 3 | WARNING | tools/lib/pkg-signer.sh, verify-served.sh | BRANCH | checksum hash, bounds, OIDs, load path | FIXED |
| 7-9 | 4 | WARNING | tools/lib/pkg-signer.sh | BRANCH | trust store, cert count, tag length | FIXED |
| 10 | 5 | WARNING | tools/lib/pkg-signer.sh | BRANCH | bounds | FIXED |
| 11 | 6 | WARNING | package.json | BRANCH | conflict with main | FIXED |
| 12 | 6 | WARNING | tools/lib/pkg-signer.sh | BRANCH | header size | FIXED |
| 13 | 7 | WARNING | tools/lib/pkg-signer.sh | BRANCH | no trap | DEFERRED |
| 14 | 7 | WARNING | tools/verify-served.sh | BRANCH | tool gating | DEFERRED |

### Strengths (across all iterations)
- Every check has a refusal arm with a control, and each library check was mutated and measured red on its own arm
- The certificate checks are tied to the verified CMS signature and its one signer
- Reads are bounded and every failure names the step that failed
