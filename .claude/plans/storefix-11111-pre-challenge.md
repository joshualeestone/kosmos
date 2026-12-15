---
pre_challenge: true
method: challenge-loop
branch: storefix-11111
diff_hash: d39c1c89a85b60962682bff9f0d5ce23c59d69d70b632971f47000f25bf7ea58
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T03:05:17Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes
**Total findings:** 44 (0 BLOCKERs, 12 WARNINGs, 0 CONVENTIONs, 32 NITs), plus a design ruling
**Fixed:** 12 WARNINGs and 10 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1703: removing the ring took away the only landing mark a keyboard user gets --> FIXED (no ring after a click, the designed ring after a key, c5bccc0609)
- [WARNING] plan:15: the weakest premise named the wrong risk --> FIXED (plan rewritten)
- [WARNING] render-storebadge-10934.js:234: no control for New Agent open on another screen --> FIXED (Role step control)
- [NIT] render-marketplace-10403.js:276: Discover arm had no control --> FIXED (the key arm now asserts a positive ring)
- [NIT] web/index.html:1701: "only from code" untrue for a click --> FIXED (comment)
- [NIT] web/index.html:10913 and 1664: other wide New Agent screens; padding rule --> no change (no other screen draws into the corner; consistent with existing hides)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (both in iteration 1's check arms)
- [WARNING] render-marketplace-10403.js:281: the click arms cannot fail on the rule --> FIXED (measured; labelled regression guards, d4570ab00d)
- [WARNING] render-marketplace-10403.js:276: re-focusing a focused title tested nothing --> FIXED (blur, Tab, then focus(); the key arms need the ring in both engines)
- [NIT] colour and offset unchecked; rule placement; plan wording --> no change / plan updated

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1704: the Role and Team titles still drew the notched ring --> FIXED (rule covers them, key arms added, 668649b3cd)
- [WARNING] render-marketplace-10403.js:286: click-arm labels overstate --> FIXED (labelled "regression guard")
- [NIT] render-storebadge-10934.js:244: the Role control did not read back that New Agent was open --> FIXED
- [NIT] grey vs gold ring; rule placement; colour unchecked --> no change (grey decided in the plan)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1705: #tc-title (team setup) not covered --> FIXED (68c7b9922f)
- [WARNING] web/index.html:10064: #gs-title drew no ring after a key --> FIXED (folded into the rule, its old rule removed; decision recorded in the plan)
- [NIT] specificity, the create-step arm's assertion, click arm scope, Role/Team loop --> notes, no change needed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs (whole branch)
**Self-generated:** 0 of the above
- [NIT] render-storebadge-10934.js:186: the create-step arm accepts any ring; the designed one is checked in render-marketplace-10403
- [NIT] render-storebadge-10934.js:19: header omits the second control
- [NIT] render-marketplace-10403.js:652: the guard lists h2 headings only (all six are h2)
- [NIT] plan:9: New Agent and first run now differ for a keyboard user (the reviewer found the reasoning holds)
**Converged** on findings. Then Mona's design ruling on the PR (via Splinter, 12-14 19:26): the 2px ring round the whole heading read as a text field; a yes as fit-content or an underline. Changed to an underline under the words after a key (4ac13d71a2); every changed line took further rounds.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above (both in the check arms written for the underline)
- [WARNING] render-marketplace-10403.js:288: the click arms never asserted no underline --> FIXED (clicked() needs no ring and no underline; an underline on a click fails them in both engines, measured; 5adf02bdf2)
- [WARNING] render-marketplace-10403.js:655: team setup and getting started are empty until a team loads, so a computed underline could pass with nothing drawn --> FIXED (keyed() needs words and a width; the two get a team's name first)
- [NIT] stale "ring rule" wording --> FIXED
- [NIT] dark-mode contrast and offset on a wrapped title --> no change (reviewer: about 4:1, adequate)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the shorthand written for the underline)
- [WARNING] web/index.html:1709: an older WebKit drops a text-decoration shorthand carrying a thickness, and with the outline gone a keyboard landing would draw nothing (reasoned from compatibility data, not measured) --> FIXED (thickness as its own declaration, as .tkwho-pick; 2e117f9a90)
- [NIT] plan said "ring" for #gs-title; badge header missed the Role control; unused outlineWidth --> FIXED

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (whole branch)
**Self-generated:** 0 of the above
- [NIT] web/index.html:1699: the block splits the #pjs-save-live pair; a long comment line
- [NIT] web/index.html:1709: the older-WebKit claim is reasoned; every fallback still draws a mark
- [NIT] plan: claims match the code
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:1703 | BRANCH | keyboard landing lost its mark | FIXED | c5bccc0609 |
| 2 | 1 | WARNING | plan:15 | BRANCH | wrong weakest premise | FIXED | c5bccc0609 |
| 3 | 1 | WARNING | render-storebadge-10934.js:234 | BRANCH | second control missing | FIXED | c5bccc0609 |
| 4 | 2 | WARNING | render-marketplace-10403.js:281 | SELF | click arms cannot fail | FIXED | d4570ab00d |
| 5 | 2 | WARNING | render-marketplace-10403.js:276 | SELF | re-focus tested nothing | FIXED | d4570ab00d |
| 6 | 3 | WARNING | web/index.html:1704 | BRANCH | Role and Team titles | FIXED | 668649b3cd |
| 7 | 3 | WARNING | render-marketplace-10403.js:286 | SELF | click-arm labels | FIXED | 668649b3cd |
| 8 | 4 | WARNING | web/index.html:1705 | BRANCH | #tc-title | FIXED | 68c7b9922f |
| 9 | 4 | WARNING | web/index.html:10064 | BRANCH | #gs-title no ring after a key | FIXED | 68c7b9922f |
| 10 | 6 | WARNING | render-marketplace-10403.js:288 | SELF | click arms did not check the underline | FIXED | 5adf02bdf2 |
| 11 | 6 | WARNING | render-marketplace-10403.js:655 | SELF | empty headings could pass | FIXED | 5adf02bdf2 |
| 12 | 7 | WARNING | web/index.html:1709 | SELF | shorthand with thickness dropped by older WebKit | FIXED | 2e117f9a90 |

### NITs (non-blocking, across all iterations)
- [NIT] ring colour and offset not asserted (iterations 2, 3)
- [NIT] rule placement among project-settings rules (iterations 2, 3)
- [NIT] create-step arm accepts any ring (iteration 5)
- [NIT] header omits the Role control; guard reads h2 only; plan wording on first run (iteration 5)

### Strengths (across all iterations)
- The badge rule copies the Tasks-bar :has rule and its two controls are aimed at each half of its selector (iterations 1 to 5)
- The key arms tell auto, none and the designed ring apart, and every mutant measured fails them in both engines (iterations 4, 5)
- The six focused headings are read from the page, so a new one breaks the check instead of escaping it (iteration 5)
- Measured, not assumed: an engine variable bug (the Chromium-only clause read the browser object) was found by a mutant that passed, and fixed

### Validation
validation-log PASSED, hash 0bdaaba1ba78: 4,767 pass, 0 fail; subdir audit rc 0. Browser checks render-marketplace-10403, render-storebadge-10934, render-guidedsetup-10405 and render-teamcreate-4557 all passed in chromium and webkit.

## Post-rebase re-review (2026-12-15T03:05:17Z)

Rebased onto main because the PR had gone CONFLICTING. One conflict, resolved by hand: the `// Browser-check-surface:` header of docs/browser-checks/render-marketplace-10403.js, where main had added `mk-sub marketSubline`. The resolution keeps both lists. Every other change is unchanged (range-diff: only the two commits that touch that header differ).

One blind whole-branch round on Sonnet after the resolution:
[STRENGTH] - the merged header is main's plus the branch's six names; all 34 names exist in web/index.html (measured), and the consumer (tools/lib/browser-check-surface-lib.sh) matches per whole token, so order and repeats do not matter.
[STRENGTH] - the web/index.html change fits main's current marketplace subline code.
[NIT] - `cstep-team-title` appears twice in the header (harmless); the title rules split the `#pjs-*` group; the comment could say "inside #panel-create"; the click arms are labelled regression guards. Left as they are: no BLOCKER or WARNING.

Both browser checks (render-marketplace-10403, render-storebadge-10934) pass on the merged tree. Validation re-run and passed (4,800 tests, 0 failed).
