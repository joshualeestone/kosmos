---
pre_challenge: true
method: challenge-loop
branch: setupcomputer-9615
diff_hash: ae122170c084cb91382b98b63c2129dd11ef057c1b3b0a9d0fa82ec4b229a665
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T20:26:37Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews of this branch's own diff (on top of slice 1, iossignup-9615), opus and sonnet alternating. Stopped at the fleet's 8-round cap, not at convergence: round 8 still had findings, fixed after it.
**Converged:** No, stopped at the 8-round cap
**Total findings:** 0 BLOCKERs, 22 WARNINGs, 2 CONVENTIONs, 20+ NITs
**Fixed:** 13 WARNINGs, 2 CONVENTIONs, 8 NITs | **Deferred:** 9 WARNINGs (decided or known, below; several are repeats of one item) | **Asked (awaiting user):** 0
**Final validation:** head 015cfeb031 (slice 2 rebased on slice 1 c53ff3a474): 31/31 logic suites, the build, TextSetupUITests 5/5 including the new no-computer test (SignInUITests skips without a live account), pre-pr VALIDATION rc=0 AUDIT rc=0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] SignUpLogic.swift setupWhat - never said where on the computer to sign in --> FIXED: Settings, then Kosmos+
- [WARNING] SignUpLogic.swift installURL - install page's top bar links Kosmos+ --> DEFERRED, decided (Angel m8140), on the card
- [WARNING] signup/main.swift - selling list leaves out the product name --> FIXED: written beside the list that a name is not selling
- [CONVENTION] plan - "not yet" named a UI test that exists --> FIXED
- [NIT] "when your computer is ready" vague --> FIXED; [NIT] "them" --> FIXED; [NIT] 900-char window --> FIXED round 4; [NIT] Copy fallback comment --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] SignUpLogic.swift - "open Settings" read as the computer's own --> FIXED: "open Kosmos, go to Settings"
- [WARNING] SignInView.swift - wait line identical to the Allow step's --> FIXED: its own words; the UI test tells them apart
- [WARNING] TextSetupUITests.swift - share sheet check has a Copy fallback --> DEFERRED, decided: element names differ by iOS version
- [NIT] skips the Allow step --> FIXED round 3, then dropped round 5; [NIT] source-text checks --> kept

#### Iteration 3
**Reviewer model:** opus
- [WARNING] SignUpLogic.swift - told everyone to install, though many have Kosmos --> FIXED: install only if missing
- [WARNING] SignInView.swift - "moves on by itself" not measured --> DEFERRED: the card closes only after the live check
- [WARNING] plan - held computers drop from addresses --> DEFERRED, read in relay HELD_MAC: known gap, on the card
- [NIT] two wait lines --> FIXED: one footnote; [NIT] others kept

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] held-computer gap only in the plan --> FIXED: on the card
- [WARNING] moves-on unmeasured --> DEFERRED (as round 3)
- [WARNING] signup/main.swift - Account check reads a fixed window --> FIXED: reads only the no-computer branch
- [NIT] "it ... it ... it" --> FIXED; [NIT] share text "this computer" --> FIXED: "your computer"

#### Iteration 5
**Reviewer model:** opus
- [WARNING] AccountLogic.swift - a recorded rule (CAN_LINK_OUT, no download link in the apps) reversed without saying so --> FIXED: the exception written beside the rule
- [WARNING] moves-on unmeasured --> DEFERRED (as round 3)
- [WARNING] the two screens' sentence orders differ --> FIXED: the Account page's order and words
- [CONVENTION] plan names setupMovesOn --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] full stop after the email could join it when copied --> DEFERRED, read: a plain Text, neither selectable nor linked
- [WARNING] share-sheet fallback --> DEFERRED (as round 2)

#### Iteration 7
**Reviewer model:** opus
- [WARNING] SignUpLogic.swift / AccountLogic.swift - the computer's Kosmos+ section leads with "Join Kosmos+", which asks for a card --> FIXED: both phone sentences say "choose Sign in" (web/index.html 20684, 20805-20810)
- [WARNING] moves-on unmeasured --> DEFERRED (as round 3)
- [WARNING] UI test not yet run --> FIXED: run, 5/5 on 015cfeb031
- [NIT] Account page link shows for held computers --> FIXED: on the card

#### Iteration 8 (the last of eight; reads the whole branch)
**Reviewer model:** sonnet
- [WARNING] AccountLogic.swift - still claimed the web page's words --> FIXED: comment and check name; relay follow-up on the card
- [WARNING] sentence order and the full stop --> DEFERRED (rounds 5 and 6)
- [WARNING] SweepDots and VoiceOver --> DEFERRED, read: hidden (SweepDots.swift:52)
- [WARNING] share-sheet and Account link UI coverage --> DEFERRED (round 2; Account link by source check)
- [WARNING] substring selling list --> DEFERRED: a false red is loud

#### After iteration 8
The first UI run found slice 1's moved-sentence test failing on this branch: it sat on an older slice 1 (before 0b41d1affe). Rebased onto slice 1's head c53ff3a474; 5/5.

### Final Ledger

| # | Iter | Category | File | Description | Status |
|---|------|----------|------|-------------|--------|
| 1 | 1 | WARNING | SignUpLogic.swift | where to sign in unsaid | FIXED |
| 2 | 1 | WARNING | SignUpLogic.swift | install page links Kosmos+ | DEFERRED (decided, card) |
| 3 | 1 | WARNING | signup/main.swift | product name in selling list | FIXED (written) |
| 4 | 2 | WARNING | SignUpLogic.swift | Settings ambiguous | FIXED |
| 5 | 2 | WARNING | SignInView.swift | wait line same as Allow's | FIXED |
| 6 | 2 | WARNING | TextSetupUITests.swift | Copy fallback | DEFERRED (decided) |
| 7 | 3 | WARNING | SignUpLogic.swift | install told to all | FIXED |
| 8 | 3 | WARNING | SignInView.swift | moves on unmeasured | DEFERRED (live check) |
| 9 | 3 | WARNING | plan | held computers | DEFERRED (card) |
| 10 | 4 | WARNING | signup/main.swift | fixed-window check | FIXED |
| 11 | 5 | WARNING | AccountLogic.swift | CAN_LINK_OUT reversed silently | FIXED |
| 12 | 5 | WARNING | SignUpLogic.swift | order differs from Account | FIXED |
| 13 | 7 | WARNING | both sentences | Join vs Sign in | FIXED |
| 14 | 7 | WARNING | TextSetupUITests.swift | UI test unrun | FIXED (run) |
| 15 | 8 | WARNING | AccountLogic.swift | claimed the web page's words | FIXED |

### Strengths (across all iterations)
- One screen for sign-up and sign-in, reusing watchAllow's one-way switch; every exit (.acked, .denied, .ended, Continue to the app) still leaves it
- The Account page carries the same link for a relaunch, as its own VoiceOver element
- No em dash, no "Mac", no selling words, pinned by tests that were shown to fail on broken copies

### Rebase onto #9715 at 8ca85119ab (main 2a10f99c01), 12-02
Clean rebase, no conflicts. This PR shows slice 1 too until #9715 merges. diff_hash recomputed against main.
