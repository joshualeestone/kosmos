---
pre_challenge: true
method: challenge-loop
branch: presentingleft-11655
diff_hash: fc000e61acf1f7e8289f7e339be458a8129e3c477ac1c5a7dba8071d9baf6dd7
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T00:00:24Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6 raised NITs only, 2026-12-21 18:24 CST)
**Total findings:** 6 actionable (1 BLOCKER, 5 WARNINGs, 0 CONVENTIONs) plus NITs listed below
**Fixed:** 6 | **Deferred:** 0 | **Asked (awaiting user):** 0

The loop ran against origin/presenting3-11652, the stack base, because this branch could open as a PR only once that stack was on main. #11740 merged 2026-12-22 17:33 CST; the branch was then rebased onto origin/main. `git range-diff` shows all seven of this branch's commits identical before and after the rebase (`=` on every line). Four empty commits carrying the stacked branches' Browser-check-surface trailers came along; they change no files.

After the rebase the full validation failed once: the shell shard's browser-check gate (tools.shell-shard-4317.test.js, #6791) found this branch's web/index.html change with no browser-check assertion and no `Browser-check:` trailer, which the stacked branches had supplied before. Treated as a synthetic finding: docs/browser-checks/render-presenting-11643.js was run on the rebased branch (all passed, Chromium and WebKit) and an empty commit 81b5111cc8 records that as the trailer. The gate test then passed 27/27, and the full validation PASSED at hash fc000e61acf1 on head 81b5111cc8; subdir audit rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html - an IPv6:-tagged URL host fell to the new pass, so the user name and the start of the password showed --> FIXED (ebfe94f81f)
- [NIT] run-on text after the bracket; comment wording; plan test names (taken)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html - any short hex bracket was taken while the plan called it an IP literal --> FIXED (2db5d8fd41: behaviour pinned, plan worded to match)
- [NIT] comment wording; IPv6 tag case mix (taken); https://jo@[::1] masks like the plain-domain form (not taken)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [BLOCKER] web/index.html - the new pass ran before the address pass and uncovered pat@ in "pat@example.com/jo@[::1]" --> FIXED (1b2b739d09: moved after the address pass)
- [WARNING] web/index.html - the card's rewrap was still uneven --> FIXED (1b2b739d09)
- [NIT] mask-twice coverage (taken)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html - a bare @[ip] after a masked address showed and was not listed --> FIXED (081a5f54ee: listed; superseded by iteration 5)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 1 of the above (the iteration 4 sentence)
- [WARNING] web/index.html - the iteration 4 sentence was wrong: the split-address pass hides @example.com, so @[ip] should go too --> FIXED (4309d1b99c: code changed so the split pass takes the bracket; the sentence deleted, per the SELF-prose rule)
- [NIT] comment wording; plan order wording; test comment (taken); a timing guard for @[ input (not taken: measured linear by three reviewers)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [NIT] a trailing run swallows a sentence stop (hides more; not taken); a quoted local part shows, as in the address pass (not taken); one large test (the file's style; not taken)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html | BRANCH | IPv6:-tagged URL host showed user and password start | FIXED | ebfe94f81f |
| 2 | 2 | WARNING | web/index.html | BRANCH | any short hex bracket taken; plan said IP literal | FIXED | 2db5d8fd41 |
| 3 | 3 | BLOCKER | web/index.html | BRANCH | new pass ran before the address pass, pat@ uncovered | FIXED | 1b2b739d09 |
| 4 | 3 | WARNING | web/index.html | BRANCH | card rewrap uneven | FIXED | 1b2b739d09 |
| 5 | 4 | WARNING | web/index.html | BRANCH | bare @[ip] after a masked address showed | FIXED | 081a5f54ee |
| 6 | 5 | WARNING | web/index.html | SELF | iteration 4 sentence wrong; split pass now takes the bracket | FIXED | 4309d1b99c |
| 7 | post-rebase | BLOCKER | tools.shell-shard-4317.test.js | BRANCH | final-validation: browser-check gate, no trailer once the stack merged | FIXED | 81b5111cc8 |

Mutation controls: removing the new pass fails 1 of 16 tests in web.presenting-11643.test.js; running it before the address pass fails 1 of 16.

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- https://jo@[::1] masks like the plain-domain form (iteration 2)
- A trailing run swallows a sentence stop, which hides more rather than less (iteration 6)
- A quoted local part shows, as it does in the address pass (iteration 6)
- One large test, the file's own style (iteration 6)
- No timing guard for @[ input; three reviewers measured it linear (iteration 5)

### Strengths (across all iterations)
- Each fix carries a test, and the two mutation controls fail on exactly the case they target.
- The new pass sits after the address pass, so no address that was masked before is uncovered.
- A wrong sentence written by the loop itself was deleted rather than rewritten (iteration 5).
