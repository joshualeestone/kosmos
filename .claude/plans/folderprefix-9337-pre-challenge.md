---
pre_challenge: true
method: challenge-loop
branch: folderprefix-9337
diff_hash: d4e6cadf4b79dfde228319fec4b8a6bb0d53a331868692605c9028190425645e
validation: passed
subdir_audit: passed
timestamp: 2026-11-28T23:07:06Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Iteration 4 raised no BLOCKER, WARNING or CONVENTION (only NITs).
**Total findings:** 17 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 12 NITs), summed from the per-iteration counts below
**Ledger (WARNINGs, 5 rows):** Fixed 3 | Deferred 2 | Asked 0

Validation: one full run on this Mac through the shared queue, passed at 16:36 CST (hash 26125459eda0). That run was on the branch while it was still stacked on tildehook-9273's pre-squash head. After #9338 merged, only this branch's three commits were rebased onto origin/main d34004e2af (with `git rebase --onto`). The rebase had no conflicts, and the three-file diff is unchanged. On the new base, accountcarry-8048 plus windows-tests-1777 gave 49 pass, 0 fail. PR CI runs the full suite on current main before the merge.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (my separator-only lookahead)
- [WARNING] engine/accountcarry.js:42 - requiring a separator after the folder made ordinary identical hooks (`echo "$CLAUDE_CONFIG_DIR"/state`) read as a loss --> FIXED; a quoted-folder CONTROL pins it
- [WARNING] .claude/plans/folderprefix-9337.md - the weakest premise understated those false losses --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] a trailing "." after the folder reads as not the folder --> DEFERRED: a false loss (the safe direction), and the plan's stated premise
- [WARNING] a root or empty home behaves differently --> DEFERRED: equal hooks still compare equal, an empty home is better than on the base, and a root home is not a real account setup

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (counted with the exec-form gap below as one row), 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (my not-a-name-character rule)
- [WARNING] engine/accountcarry.js:45 - "+", "@" or any name character outside the listed set still continued a longer name, the unsafe direction --> FIXED: the rule now names what may follow (end, separator, quote, space, listed shell punctuation). It gains a "+" arm, which reds under the iteration-1 rule. The exec-form twin (oneX) was untested and now has an arm that reds with oneX reverted.
- [NIT] the plan's "words are split on whitespace" was false for exec args --> FIXED (removed); the `.claude.json` side effect --> FIXED (noted)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged.** NITs left as they are:
- POSIX-legal `:` `,` `=` `{` `}` after the folder still count as its end (a narrow residual)
- the comment does not list backtick and backslash in the class
- no arm pins the `.claude.json` side effect
- a home that ends in a separator no longer swaps (not produced by os.homedir or path.resolve)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/accountcarry.js:42 | SELF | separator-only rule: false losses | FIXED | name-character rule, then iteration 3's set |
| 2 | 1 | WARNING | .claude/plans/folderprefix-9337.md | BRANCH | premise understated | FIXED | plan updated |
| 3 | 2 | WARNING | engine/accountcarry.js:45 | BRANCH | trailing "." false loss | DEFERRED | safe direction, the premise |
| 4 | 2 | WARNING | engine/accountcarry.js:45 | BRANCH | root/empty home | DEFERRED | not a real setup; equal still equal |
| 5 | 3 | WARNING | engine/accountcarry.js:45 | SELF | other name chars continued the name (unsafe) | FIXED | named followers, + arm, exec arm, mutant-red |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking)
- `:` `,` `=` `{` `}` are legal POSIX name characters but count as the folder's end (iteration 4)
- a home ending in a separator (iteration 4)
- the `.claude.json` side effect has no arm (iteration 4)

### Strengths
- The rule fails toward a false loss in every remaining case the reviews found, apart from the POSIX punctuation residual, which is narrow
- Each fix is pinned by an arm proven red without it: the base split (pq), the iteration-1 rule ("+"), and a reverted oneX (exec form)
- The regex is built only from the escaped folder or home, and the replacement string is constant
