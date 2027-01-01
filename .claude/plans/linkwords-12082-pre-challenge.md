---
pre_challenge: true
method: challenge-loop
branch: linkwords-12082
diff_hash: f268054ecb7c92c5181b27ef869a62026cf6d7cefc9ef5e04a4dc1f0e13bae23
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T01:03:08Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 17 (1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0 (some NITs also taken, listed per iteration)

Before review: iOS main logic suite, Android ChatMarkdownTest and ChatTableLinksTest, the full Android unit suite (1259) and the iOS 16 typecheck passed; mutants (link words turned off) failed 13 iOS checks and 6 Android tests.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [BLOCKER] android/.../ChatMarkdown.kt:244 - linkWords read a bare address as Markdown again, so `__init__.py` became "init.py" and the bare link gained false words --> FIXED (6c71e299a0: the address test runs on the words as typed first; shared case added)
- [WARNING] ios/Kosmos/BoardLogic.swift:2342 - the iPhone's bare-address URL is percent-encoded, so "only the address" missed non-ASCII addresses --> FIXED (6c71e299a0: both phones also compare the percent-decoded forms; shared case added)
- [WARNING] ChatMarkdown.kt:258 / BoardLogic.swift:2300 - words placed before the host could imitate it ("notes, to github.com"), and on Android the label is all TalkBack says --> FIXED (6c71e299a0: "Open link N to HOST: words", host always straight after the number; shared case added)
- [WARNING] android/evidence/tables-8046/run.sh:163 - the after-Done check still expected the old label, so it could not fail --> FIXED (6c71e299a0)
- [NIT] plan/KDoc said "words as drawn" though Android draws link words raw --> taken (6c71e299a0)
- [NIT] [a](u)[b](u) merges on the iPhone, two entries on Android --> recorded in the plan
- [NIT] regex compiled per call on Android --> taken (hoisted)
- [NIT] a room table's test used the URL-only overload --> taken (linkChoices(items:) check added)
- [NIT] grapheme-unaware cut; old example labels in comments --> left

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] plan Verify said the existing tests were unchanged --> taken (plan only)
- [NIT] iOS computes table link words even when the bubble owns the links; no cache (cost not measured) --> left
- [NIT] escapes, entities, nested brackets, a port written as words, a non-ASCII host could read differently on the two phones --> left (the port one is #12083)
- [NIT] merged runs join words with no space; invisible-only words; linkActionLabels and tableMessageLinks only used by tests --> left

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | android/app/src/main/java/io/kosmos/app/board/ChatMarkdown.kt:244 | BRANCH | bare address re-read as Markdown | FIXED | 6c71e299a0 |
| 2 | 1 | WARNING | ios/Kosmos/BoardLogic.swift:2342 | BRANCH | percent-encoded bare address not recognised | FIXED | 6c71e299a0 |
| 3 | 1 | WARNING | ChatMarkdown.kt:258 | BRANCH | words before the host could imitate it | FIXED | 6c71e299a0 |
| 4 | 1 | WARNING | android/evidence/tables-8046/run.sh:163 | BRANCH | after-Done check could not fail | FIXED | 6c71e299a0 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] the cut counts scalars or code points and can split a grapheme cluster (iteration 1)
- [NIT] example labels in ChatScreen.kt:1824, ChatView.swift:3262 and the tables-8046 README still show the bare-address wording (iteration 1)
- [NIT] iOS computes link words per body evaluation, unused when the bubble owns the links (iteration 2)
- [NIT] escapes, entities, nested brackets, non-ASCII hosts and invisible-only words may read differently on the two phones (iteration 2)
- [NIT] merged same-address runs join their words with no space on the iPhone (iteration 2)
- [NIT] linkActionLabels and tableMessageLinks are now only used by tests (iteration 2)

### Strengths (across all iterations)
- One shared case file drives both phones and checks its own count before looping (iterations 1, 2)
- The preview card's address gets no words, so a page's title cannot shape the label (iterations 1, 2)
- The host always comes straight after the number, with an adversarial shared case (iteration 2)
- The URL-only entry points stay as thin wrappers, so the old label shape keeps its tests (iteration 1)
