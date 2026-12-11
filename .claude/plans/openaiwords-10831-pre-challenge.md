---
pre_challenge: true
method: challenge-loop
branch: openaiwords-10831
diff_hash: fb79836fd9c7ab255640e3d998c751be2cb3fb61a0c2fa2d9ed02b9a0893cd1b
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T23:33:34Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (4 before the rebase, 3 on the fixes the full suite needed)
**Converged:** Yes
**Total findings:** 9 actionable (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs) plus 15 NITs; 1 synthetic validation finding
**Fixed:** 7 | **Deferred:** 1 | **Asked (awaiting user):** 0 | duplicates confirmed resolved: 2

Validation at the final head 7a77a287ad: pre-pr 5864 tests, 5798 pass, 0 fail (643 files and the gates; CI runs the rest), subdir audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] web/index.html:16049/16914 - download sentence said "To connect ChatGPT" before the subscription-or-key choice --> FIXED (a40d1ab853): "To connect ChatGPT or an OpenAI API key, ..."
- [WARNING] web/index.html:22848 - hardcoded sizes can drift from the pinned runner --> FIXED (a40d1ab853): drift test against runners.manifestFor downloadBytes for all five builds, shown red twice on scratch copies
- [WARNING] docs/browser-checks/render-openai-step.js:94 - expected the Mac sentence on any host --> FIXED (a40d1ab853): expected sentence from the served platform
- [NIT] web/index.html:41397 - ambiguous "name the person chose" comment (fixed)
- [NIT] web/index.html:99121 - "SAME gold box" comment (fixed: same box, title differs)
- [NIT] web/index.html:22852 - "from OpenAI" doubled (fixed)
- [NIT] web/index.html:99447 - cold read takes the first openai row (matches existing keyTail behaviour)
- [NIT] ios/Kosmos/NewAgentPicker.swift:408 - iOS note still advises an API key (follow-up posted on kosmos#10834)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (midpoint sizes, covered by the iteration 1 drift test)
- [WARNING] engine/create.js:7864 - old label spliced into a comment sentence --> FIXED (ad094ebae0): claim reduced to a plain sentence
- [WARNING] web/index.html:16047 - static range wording shows until the load-time paint --> DEFERRED: by design, it is the unstamped-page fallback the test pins; the render checks run after the release hold
- [NIT] web/index.html:22857 - no darwin-x64 branch (Kosmos is Apple silicon only)
- [NIT] engine/create.js:7866 - "got it ready to start" is short on subject (wording chosen in the plan)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (the create.js wrap NIT was SELF; NITs do not count)
- [WARNING] web/index.html:15708 - Settings "Add a provider" menu still said "OpenAI" while the other two menus say "OpenAI (ChatGPT)" --> FIXED (7a77a287ad, amended from 05293f1b89 to add the surface trailer)
- [NIT] engine/create.js:7863 - over-long comment line (fixed)
- [NIT] docs/browser-checks/render-openai-step.js:67 - placeholder platform not normalised like the page (fixed)
- [NIT] web/index.html:16890 - Connect button keeps "Connect OpenAI" (intended, plan)
- [NIT] engine/create.js:7865 - step label says less than before (acceptable for words-only)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Duplicates of prior findings (confirmed resolved):** 1 (size drift: web.win32-board-copy.test.js sits under the root *.test.js glob the full suite runs, with the kosmos#1934 coverage assertion)
**Converged** - no new actionable findings.

#### Final validation (6j)
- [BLOCKER] final-validation: browser-check surface gate (#2518) flagged render-cloud-signin-4903.js (token data-cloud-hide on the first-run OpenAI row) and, through it, tools.shell-shard-4317.test.js --> FIXED (7a77a287ad): per-check Browser-check-surface trailer; only the row's words changed, which rows data-cloud-hide hides is unchanged. Rerun green.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:16049 | BRANCH | download sentence says ChatGPT to a key user | FIXED | a40d1ab853 |
| 2 | 1 | WARNING | web/index.html:22848 | BRANCH | hardcoded sizes can drift | FIXED | a40d1ab853 |
| 3 | 1 | WARNING | docs/browser-checks/render-openai-step.js:94 | BRANCH | Mac-only expectation | FIXED | a40d1ab853 |
| 4 | 2 | WARNING | engine/create.js:7864 | BRANCH | spliced comment | FIXED | ad094ebae0 |
| 5 | 2 | WARNING | web/index.html:16047 | BRANCH | static fallback before paint | DEFERRED | by design, pinned fallback |
| 6 | 3 | WARNING | web/index.html:15708 | BRANCH | Settings provider menu not renamed | FIXED | 7a77a287ad |
| 7 | 6j | BLOCKER | final-validation surface gate | BRANCH | render-cloud-signin-4903 surface trailer missing | FIXED | 7a77a287ad |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- iOS copies of the old wording left for a follow-up (kosmos#10831 and #10834 comments list file:line)
- "Connect OpenAI" accessible name kept on the ChatGPT row (iteration 3)
- step labels "got it ready to start" / "let it work in its own folder" have no subject (iterations 2, 3, 4)
- "(ChatGPT)" in the menus is also seen by API-key users (iteration 4)

### Strengths (across all iterations)
- authMode threaded through frPaintOpenai with a neutral default, both arms asserted (iterations 1-4)
- sizes measured, recorded with date and runner version, and tied to the manifest by a test shown able to fail (iterations 3, 4)
- every old pinned string swept repo-wide outside the excluded ios/ tree (iterations 1, 3, 4)
- text set with textContent, no injection surface (iteration 2)

### Rebase after the 0.8.59 cut

Rebased onto origin/main 2ecbce4001 (v0859). `git range-diff` shows all five patches identical (`=`), so the reviewed code is unchanged; only the diff's context and index ids moved, and `diff_hash` was recomputed for the new base. Validation re-run at the rebased head (see the PR).

### Iterations 5 to 7 (after the full suite at 3ae422a45d)

The full local `run-tests.sh` at 3ae422a45d had 2 reds that pre-pr and Linux CI do not run (engine/orgpolicy-names-6233, and the ios.board-parity-7084 room suite pinning the phone picker to the desktop). Fixed in aba98cefcb (orgpolicy PROVIDER_NAMES openai "OpenAI (ChatGPT)"; NewAgentPicker.swift label and not-an-api-key note; the iOS part with Liu Kang's OK, m9764).

#### Iteration 5
**Reviewer model:** sonnet (blind, the fix commit)
- [WARNING] ios/Kosmos/AgentInfoLogic.swift:367 switch-provider label still "OpenAI / Codex" while its comment says it mirrors d-provider. Deferred by PM ruling (m9764: leave it unless a suite pins it; named in the PR as a follow-up). No suite pins it.
- [NIT] ModelsLogic.swift:90, LogicTests/models/fixture.json, ModelsUITests.swift:33 carry the server providerName sample "OpenAI / Codex"; the Models screen labels by the server's providerName, not the picker (ModelsLogic.swift:74/82). Left.
- [NIT] policy refusals now say "OpenAI (ChatGPT)" for key accounts too; matches the menus, which is what #6233 pins. Accepted.

#### Iteration 6
**Reviewer model:** opus (blind, whole branch)
- [BLOCKER] five assertions in engine/create.test.js:7387/7393, discover.adopt.test.js:812, register.test.js:533, worldstarts.test.js:862 still pinned "does not allow OpenAI for new agents". Confirmed by the full suite at aba98cefcb (4 tests red, nothing else; room suite green). Fixed in 698502060b; the four files' policy tests pass (140 + 4).
- [NIT] "Connect OpenAI" aria-label: duplicate of the iteration 3 decision (kept).
- [NIT] render-firstrun-keyed-connect-3658.js:170/244 comments say "in GPT's words". Left (comment only).

#### Iteration 7
**Reviewer model:** sonnet (blind, whole branch)
- 0 BLOCKER, 0 WARNING, 0 CONVENTION. NITs: frPaintOpenai cold read takes the first OpenAI row when a key and a ChatGPT account both exist (title only; the told-directly paths pass authMode); subjectless step labels (as the card asked); the 10 MB drift tolerance; a long header comment line. All left.

**Converged:** yes, at iteration 7 (cap 8 not reached). Validation: the full `run-tests.sh` at the final head, quoted on the PR.
