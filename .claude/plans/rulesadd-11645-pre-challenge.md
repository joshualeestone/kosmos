---
pre_challenge: true
method: challenge-loop
branch: rulesadd-11645
diff_hash: ea973d9121dfe2a38600dc00c4f319322740faca556d46701d687be0e314fa69
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T21:13:10Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 30 (1 BLOCKER, 11 WARNINGs, 0 CONVENTIONs, 18 NITs)
**Fixed:** 15 | **Deferred:** 15 | **Asked (awaiting user):** 0

The baseline validation (6.0) was not run before iteration 1: validation runs once, after the review converges (the author's standing practice on this machine, where one full suite is a heavy shared job). Validation at 6j passed on the final HEAD: 6849 tests, 6834 pass, 0 fail.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/defaults.js:299 - The command the working rules teach (`--rule --from <file>`) was refused by both CLIs --> FIXED (e6ba2a35): both CLIs take the flags anywhere after the name; a test runs the taught command
- [WARNING] engine/instructionadds.js:405 - --more after an unrecorded Apply would write the old text twice, out of Undo's reach --> FIXED (e6ba2a35)
- [WARNING] server.js:671 - Dismiss did not carry the shown id, so --more text could be dismissed unseen --> FIXED (e6ba2a35)
- [WARNING] engine/defaults.test.js - nothing asserted the new section or its command --> FIXED (e6ba2a35)
- [NIT] install/kosmos:625 - --more refused for another asker said "use --more" --> FIXED (e6ba2a35)
- [NIT] engine/instructionadds.js:446 - no-id Apply residual --> DEFERRED: recorded in the plan as the accepted residual for older pages
- [NIT] engine/defaults.js:1432 - long version-log line --> FIXED (2dc4d099)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/instructionadds.js:190 - changedAt written and never read --> FIXED (1362a1b6): dropped
- [WARNING] engine/instructionadds.js:165 - --more compared display names, which two agents can share --> FIXED (1362a1b6): compares the token's session name (askerKey)
- [NIT] engine/instructionadds.js:178 - single-newline join --> DEFERRED: rules are one line each
- [NIT] install/kosmos:11500 - a file named --rule after --from --> DEFERRED: correct and consistent on both CLIs

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the Windows test written in iteration 1)
- [WARNING] cli.instradd-5293.test.js:191 - the Windows file-named-`--rule` arm could not fail --> FIXED (2dc4d099)
- [WARNING] engine/instructionadds.js:242 - the 'changed' refusal named Apply, which refuses that case --> FIXED (2dc4d099): names Dismiss, with a test
- [WARNING] tools/windows/kosmos-cli.js:453 - wording assumes a board that knows --more --> DEFERRED: the CLIs ship in the board's bundle; said so in a comment at each site
- [NIT] engine/instructionadds.js:12 - header and propose doc not updated --> FIXED (2dc4d099)
- [NIT] engine/instructionadds.js:254 - a join onto a keyless entry stays keyless --> FIXED (2dc4d099)
- [NIT] web/index.html:57536 - INSTR_ADD_CHANGED after a dropped reload --> DEFERRED: only affects the next paint of the same agent
- [NIT] engine/defaults.js:1424 - version-68 rows in doctrine-past unexplained --> FIXED (2dc4d099)
- [NIT] engine/defaults.js:1428 - hard-to-parse wording --> FIXED (2dc4d099)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/defaults.js:375 - the taught command left the name unquoted, so a two-word name failed --> FIXED (e0ffc9c8): quoted, repinned v69, test runs it with a two-word name
- [NIT] engine/instructionadds.js:13 - long header line --> FIXED (e0ffc9c8)
- [NIT] engine/instructionadds.js:84 - refusal could say the text is in the file --> DEFERRED: it already says so
- [NIT] engine/instructionadds.js:163 - legacy display-name match --> DEFERRED: bounded, and a join records the key

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] engine/instructionadds.js:14 - header sentences run together on one line
- [NIT] engine/instructionadds.js:238 - "Rules you always keep" refused at the start of a rule line (a courtesy check, explained in its message)
- [NIT] cli.instradd-5293.test.js:186 - the Mac arm passes a path ending in --rule, not the bare word
- [NIT] engine/instructionadds.js:255 - the refusal returns the other agent's askerKey (its session name)
- [NIT] engine/defaults.js:1323 - two old version-log comments quote the reworded paragraph
- [NIT] web/index.html:57036 - the changed sentence can be skipped on a busy or unreadable repaint

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/defaults.js:299 | BRANCH | taught command refused by both CLIs | FIXED | e6ba2a35 |
| 2 | 1 | WARNING | engine/instructionadds.js:405 | BRANCH | --more after unrecorded Apply double-writes | FIXED | e6ba2a35 |
| 3 | 1 | WARNING | server.js:671 | BRANCH | Dismiss without shown id | FIXED | e6ba2a35 |
| 4 | 1 | WARNING | engine/defaults.test.js | BRANCH | new section untested | FIXED | e6ba2a35 |
| 5 | 2 | WARNING | engine/instructionadds.js:190 | BRANCH | changedAt dead state | FIXED | 1362a1b6 |
| 6 | 2 | WARNING | engine/instructionadds.js:165 | BRANCH | display-name ownership | FIXED | 1362a1b6 |
| 7 | 3 | WARNING | cli.instradd-5293.test.js:191 | SELF | Windows test arm could not fail | FIXED | 2dc4d099 |
| 8 | 3 | WARNING | engine/instructionadds.js:242 | BRANCH | 'changed' refusal names the wrong button | FIXED | 2dc4d099 |
| 9 | 3 | WARNING | tools/windows/kosmos-cli.js:453 | BRANCH | version-skew wording | DEFERRED | CLIs ship with the board |
| 10 | 4 | WARNING | engine/defaults.js:375 | BRANCH | unquoted name in taught command | FIXED | e0ffc9c8 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] engine/instructionadds.js:14 - header sentences run together (iteration 5)
- [NIT] engine/instructionadds.js:238 - rule-heading courtesy check can refuse a natural first line (iteration 5)
- [NIT] cli.instradd-5293.test.js:186 - Mac arm uses a path, not the bare word (iteration 5)
- [NIT] engine/instructionadds.js:255 - refusal returns the other agent's askerKey (iteration 5)
- [NIT] engine/defaults.js:1323 - old version-log quotes (iteration 5)
- [NIT] web/index.html:57036 - changed sentence skipped on a busy repaint (iteration 5)

### Strengths (across all iterations)
- Apply, Dismiss and Undo stay behind isViaScreen; the asker and askerKey come from the token's card, never the body (iterations 1 to 5)
- The rule heading changes only the heading line, so the id line and exact-span Undo work unchanged (iterations 1, 4, 5)
- The Mac and Windows CLIs parse and answer identically, and a test runs the command the doctrine teaches on both (iterations 4, 5)
