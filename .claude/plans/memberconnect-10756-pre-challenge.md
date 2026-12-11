---
pre_challenge: true
method: challenge-loop
branch: memberconnect-10756
diff_hash: e521fc313031c8153dc6cc70a0072ee2c8b86efaa124bb853e900ca396ccefad
validation: passed (focused: 181 files, 2599 tests, 2517 pass, 0 fail, 82 platform skips; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T08:07:50Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. The 8-round usage cap (Splinter 10-22, 10-26) ended the loop after round 8, which found no BLOCKER; its two WARNINGs were addressed (one fixed, one deferred with reasoning in the plan) without a further review round.
**Total findings:** 20 actionable (1 BLOCKER, 18 WARNINGs, 1 CONVENTION-class doc drift), plus NITs
**Fixed:** 18 | **Deferred:** 2 | **Asked (awaiting user):** 0

Browser checks (this Mac, queued-heavy, run started 02:06:05 CST after the last code commit at 02:05:08): render-memberconnect-10756 M1 to M11 all PASS, render-orgenroll-5531 rc=0, render-org-family-6239 rc=0.
Gates: browser-check surface gate GATE=0 (per-check trailers for render-unread-edge-3743, render-agentdm-3414, render-fed-plus-gate), coarse gate (#1720) 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html plusOrgLeave: a leave (localOnly or pending) could be offered back at once --> FIXED (77743c0d23)
- [WARNING] web/index.html plusOrgMemberConnect: refusals named Connect Account or a code --> FIXED (77743c0d23)
- [WARNING] web/index.html plusOrgMemberMaybe: a peek landing during a connect repainted --> FIXED (77743c0d23)
- [NIT] family panel wording, focus after refusal, test message, browser check coverage --> FIXED (77743c0d23, M9 added)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/orgenroll.js memberPreview: incomplete member answer coded org_not_member --> FIXED (a730367830)
- [WARNING] web/index.html plusOrgMaybe: failed /api/org read started a peek --> FIXED (a730367830)
- [WARNING] web/index.html plusOrgMemberMaybe: failed peek held off 10 minutes --> FIXED (a730367830)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION-class (plan stale), 8 NITs
**Self-generated:** 0 of the above
- [WARNING] existing browser checks count preview POSTs exactly; the peek could land inside --> FIXED (be8f579763, peek answered before it is recorded)
- [WARNING] enroll refused as not a member left the offer up --> FIXED (be8f579763)
- [CONVENTION] plan described memberPeek/memberPreview returns that the code no longer had --> FIXED (be8f579763)
- [NIT] sign-out peek, Not now focus, route filter, README M9 --> FIXED (be8f579763)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the sign-out guard added in iteration 3)
- [WARNING] web/index.html plusOrgMemberMaybe: peek across a sign-out and sign-in as another account --> FIXED (3dc09fc125, memberGen)
- [WARNING] engine/orgenroll.js memberPreview: garbled org for a member read as not a member --> FIXED (3dc09fc125)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the member-path rewrite of the family note, iteration 1)
- [WARNING] Connect this computer could join a company the offer did not name (offer up to 10 min old) --> FIXED (16ef0a494e, M10)
- [WARNING] family note pointed a child's computer at a button it will not have --> FIXED (16ef0a494e)
- [WARNING] offer can show under an unconfirmed leave after 10 minutes --> DEFERRED: offer is true then, does not open the block, enroll has its own checks; reporting those states is a GET /api/org change out of scope (plan, Deferred in review)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (iteration 5's slug check; iterations 1 and 3's dismissal)
- [WARNING] stale-offer check compared slug only, not kind --> FIXED (4b996e722f)
- [WARNING] Cancel/Leave dismissal was permanent for every offer --> FIXED (4b996e722f, slug-keyed; plan records the choice)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the sign-out reset placed in iteration 1, unreachable)
- [BLOCKER] web/index.html paintPlus: the sign-out reset sat after the not-enrolled branch returns, so it never ran --> FIXED (a2963f3637, moved into that branch; mutant control: test fails with the reset removed; browser check M11)
- [WARNING] regex-only page tests could not see the dead branch --> FIXED (a2963f3637, branch-position assertion + M11)
- [WARNING] peek landing while family words are open --> FIXED (a2963f3637)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (iteration 6's Cancel dismissal)
- [WARNING] Cancel before the first peek did not set the offer aside --> FIXED (7fcd3069af)
- [WARNING] sign-out during a Connect this computer press paints joined until the next paintPlus --> DEFERRED: same as Connect Account (plusOrgConnect) today, not new; plan, Deferred in review
- [NIT] test message said the opposite of its check --> FIXED (7fcd3069af)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html plusOrgLeave | BRANCH | leave offered back at once | FIXED | 77743c0d23 |
| 2 | 1 | WARNING | web/index.html plusOrgMemberConnect | BRANCH | refusals name Connect Account | FIXED | 77743c0d23 |
| 3 | 1 | WARNING | web/index.html plusOrgMemberMaybe | BRANCH | peek during connect | FIXED | 77743c0d23 |
| 4 | 2 | WARNING | engine/orgenroll.js memberPreview | BRANCH | incomplete coded not member | FIXED | a730367830 |
| 5 | 2 | WARNING | web/index.html plusOrgMaybe | BRANCH | failed read started a peek | FIXED | a730367830 |
| 6 | 2 | WARNING | web/index.html plusOrgMemberMaybe | BRANCH | failed peek held 10 min | FIXED | a730367830 |
| 7 | 3 | WARNING | docs/browser-checks (5531, 6239) | BRANCH | peek in exact counts | FIXED | be8f579763 |
| 8 | 3 | WARNING | web/index.html enroll refusal | BRANCH | offer left up | FIXED | be8f579763 |
| 9 | 3 | CONVENTION | .claude/plans/memberconnect-10756.md | BRANCH | plan stale | FIXED | be8f579763 |
| 10 | 4 | WARNING | web/index.html plusOrgMemberMaybe | SELF | peek across account switch | FIXED | 3dc09fc125 |
| 11 | 4 | WARNING | engine/orgenroll.js memberPreview | BRANCH | garbled org read as not member | FIXED | 3dc09fc125 |
| 12 | 5 | WARNING | web/index.html plusOrgMemberConnect | BRANCH | joins an org the offer did not name | FIXED | 16ef0a494e |
| 13 | 5 | WARNING | web/index.html plusOrgMemberSay | SELF | family note names a missing button | FIXED | 16ef0a494e |
| 14 | 5 | WARNING | web/index.html (offer vs pending leave) | BRANCH | offer under unconfirmed leave | DEFERRED | out of scope, plan |
| 15 | 6 | WARNING | web/index.html plusOrgMemberConnect | SELF | slug-only compare | FIXED | 4b996e722f |
| 16 | 6 | WARNING | web/index.html memberDismissed | SELF | permanent dismissal | FIXED | 4b996e722f |
| 17 | 7 | BLOCKER | web/index.html paintPlus | SELF | sign-out reset unreachable | FIXED | a2963f3637 |
| 18 | 7 | WARNING | web/index.html plusOrgMemberMaybe | BRANCH | peek over family words | FIXED | a2963f3637 |
| 19 | 8 | WARNING | web/index.html plusOrgCancel | SELF | Cancel before first peek | FIXED | 7fcd3069af |
| 20 | 8 | WARNING | web/index.html plusOrgMemberConnect | BRANCH | sign-out during press | DEFERRED | as Connect Account today, plan |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- Page tests are mostly source pins; behaviour rests on render-memberconnect-10756 (M1 to M11) (iterations 2 to 8)
- A not-a-member refusal on the member path says "company" even for a family offer (iterations 5, 7)
- An error-shaped /api/org object still allows one peek a minute (iteration 8)

### Strengths (across all iterations)
- The peek issues no ticket, so it never replaces one a code or a family's words are waiting on; tested (every iteration)
- preview's org_already_member path calls memberPreview: one copy of the move logic (every iteration)
- memberPeek's three states (member, not, unknown) carried through to the page (iterations 2 to 8)
- Agent token refused on both new shapes, with no engine call reached (every iteration)

### Restamp after the proof (2026-12-11, for the merge pool)

One commit landed after this proof: `82f4ac70e4`, a two-line order swap in `plusOrgMaybe` (web/index.html). CI's test job was red because the #6367 test holds `plusForgetRequiredOnRead()` within 120 characters after `PLUS_ORG.state = j`, and the #10756 member check sat between them. The two calls now run in the other order; both run on every read as before. `plusForgetRequiredOnRead` only repaints the forget confirm and never reads `PLUS_ORG.member`, so the order does not change behaviour.

Not reviewed by a blind round: the change is the swap above and nothing else. Checked: the 14 related tests (web.plus-forget-required-6367, web.memberconnect-10756 and their neighbours) pass, the browser gate passes, and CI passed on main 16295a7906 (checkout "Merge 82f4ac70e4 into 16295a7906": test, windows, linux-setup, browser-checks). The diff_hash above is recomputed over the branch with this commit.
