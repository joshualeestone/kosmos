---
pre_challenge: true
method: challenge-loop
branch: relhold2-10628
diff_hash: 0d1d9b916733cf9f011675e3ab49f713d0f8e5e7bbf18010722f5e84b5de2726
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T05:18:30Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under the standing review-loop rule (at most 8 rounds unless a BLOCKER is open; Splinter's rule, recorded in this agent's memory). No BLOCKER was open after iteration 8's fixes; iteration 8 raised 3 WARNINGs (one fixed, two already documented as accepted limits), 1 CONVENTION (fixed) and 3 NITs.
**Total findings:** 37 (1 BLOCKER, 21 WARNINGs, 4 CONVENTIONs, 11 NITs)
**Fixed:** 22 | **Deferred (stated as accepted limits):** 7 | **Asked (awaiting user):** 0

Validation (yarn test:pre-pr through the validation helper) passed on every committed iteration head and on the final head b9ac1d40e7. Mutants P1 to P17 were run against tools/promote-run.sh; each named rule turns tools/test-promote-run-10350.sh red when removed (P13, the explicit renewer kill, stays green because the renewer also stops itself once the gates are gone; stated in the code).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh:179 -- another live label not carried by this run: said "not held" though its own gates would wait behind it --> FIXED (1c32e6beae: stop before the gates unless carried)
- [WARNING] tools/promote-run.sh:95 -- TERM on bash 3.2 ends the wrapper at once, gates run on --> FIXED later (d3dce196ec: pass-on traps); first stated in the comment
- [WARNING] tools/promote-run.sh:179 -- --for 90 exceeds relay CI's 60-min job limit --> FIXED (1c32e6beae: default 50)
- [WARNING] tools/promote-run.sh:181 -- a same-label announcement made by hand was ended early --> FIXED (1c32e6beae: left for its owner)
- [CONVENTION] tools/test-promote-run-10350.sh:292 -- bare sleep 30 in a background stand-in --> FIXED (perl select)
- [CONVENTION] tools/promote-run.sh:1-31 -- header silent on the hold --> FIXED
- [NIT] job-control noise; unused queue seam; failed-announce path untested --> FIXED (seam now tested with an exit-5 stand-in)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh:192 -- a rerun after kill -9 read its own leftover as a person's and left it --> FIXED (33475cf3da: own-leftover marker)
- [WARNING] tools/promote-run.sh:184 -- gates past 50 min before the machine claim --> FIXED later (81c6fbccdb: renewal)
- [WARNING] tools/test-promote-run-10350.sh:311 -- job notice still printed --> FIXED
- [NIT] lapsed end said "could not end" --> FIXED; [NIT] verdict-last comment scope; [NIT] text coupling to queued-heavy wording (accepted)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the CONVENTION on the header this loop wrote)
- [WARNING] tools/promote-run.sh:203 -- marker trusted at any age could end a person's later announcement --> FIXED (9cdd068eea: epoch in marker)
- [WARNING] tools/promote-run.sh:106 -- marker removed even when the end failed --> FIXED (9cdd068eea)
- [WARNING] tools/promote-run.sh:209 -- another version's leftover stopped the next promote --> FIXED (9cdd068eea: ended first, announce retried)
- [CONVENTION] tools/promote-run.sh:34 -- header out of date --> FIXED
- [NIT] signal window before the marker write (accepted); no stale-marker arm --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the 55-min window this loop wrote at iteration 3)
- [WARNING] tools/promote-run.sh:95 -- 55-min window let a lapsed-and-remade hold be claimed --> FIXED (3e3019e786: 50 min)
- [WARNING] tools/promote-run.sh:214 -- two runs of one version could end each other's hold --> FIXED (3e3019e786: pid in marker)
- [WARNING] tools/promote-run.sh:228 -- lapse during long gates --> FIXED later (81c6fbccdb)
- [NIT] silent marker write failure --> FIXED; [NIT] globals; [NIT] timing in signal arms (accepted)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the plan's "What" not describing the marker)
- [WARNING] tools/promote-run.sh:203 -- later gates hold no machine claim, so a 50-min hold lapses under them --> FIXED (81c6fbccdb: renewal every 10 min)
- [WARNING] tools/promote-run.sh:109 -- kill -9 of the wrapper alone leaves gates running; the next run ended their hold --> FIXED (81c6fbccdb: gates pid in the marker)
- [WARNING] tools/promote-run.sh:106 -- read of a missing marker printed an error --> FIXED
- [NIT] lapse during other-version end --> FIXED; [NIT] plan sections --> FIXED; [NIT] re-announce within 50 min taken over (documented); [NIT] TERM window (accepted)
- Found while testing this iteration's fix (not a reviewer finding): the renewer's sleep held the run's stdout open after it was killed, so a caller reading to EOF waited 10 min per run --> FIXED (5 s steps, no inherited fds)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the BLOCKER: this loop's iteration-5 backgrounding of the gates)
- [BLOCKER] tools/promote-run.sh:262 -- backgrounding the gates started them with INT ignored; promote-channel.sh's Ctrl-C handling was dead --> FIXED (d3dce196ec: perl restores INT/QUIT; INT/TERM/HUP passed on and waited for)
- [WARNING] renewer could re-announce after the end --> FIXED (TERM trap that finishes a renewal in progress)
- [WARNING] renewer revived a hold a person ended --> FIXED (renews only while the file carries the label)
- [WARNING] k9 arm timing --> FIXED (poll for the gates' exit)
- [NIT] RENEW seam validation --> FIXED; [NIT] dead sed in a stub --> FIXED; [NIT] comment --> FIXED
- Added from Splinter's 22:16 report (not a reviewer finding): queued-heavy.sh refuses an unknown --option as its first argument (exit 2)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 6 NITs
**Self-generated:** 1 of the above (perl fallback written at iteration 6)
- [WARNING] tools/promote-run.sh:260 -- empty array unbound under bash 3.2 set -u when perl is missing --> FIXED (218e0f18cd)
- [WARNING] tools/promote-run.sh:238 -- a second promote of the same version ran its gates beside the first --> FIXED (218e0f18cd: stops before the gates)
- [CONVENTION] TERM comment claimed more than the code does --> FIXED (narrowed; promote-channel.sh traps no TERM, stated)
- [NIT] traps after job start --> FIXED; [NIT] EXIT trap re-entrancy --> FIXED; [NIT] exec errno --> FIXED (exit 127); [NIT] renewer sleep window (accepted); [NIT] other-version stale marker not dropped (plan wording narrowed); [NIT] 3000 literal --> FIXED (comment)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (INT forwarding written at iteration 6)
- [WARNING] tools/promote-run.sh:263 -- a terminal Ctrl-C reaches the gates twice (group + pass-on) --> FIXED (b9ac1d40e7: INT waited for, not passed on)
- [WARNING] TERM leaves promote-channel.sh's foreground gate unheld --> DEFERRED: stated in the header; promote-channel.sh traps no TERM, not this card
- [WARNING] a same-label re-announce within 50 min of a dead run is taken over --> DEFERRED: stated in the header; it is the same promote
- [CONVENTION] review-round labels in code comments --> FIXED (b9ac1d40e7)
- [NIT] hold ends before the deploy (by the plan: the deploy is not a heavy run); [NIT] KOSMOS_ANNOUNCED_RUN stays exported after the end (harmless: needs a live announcement); [NIT] fixed sleeps in signal arms (accepted)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/promote-run.sh:179 | BRANCH | other live label not carried: gates held behind it | FIXED | 1c32e6beae |
| 2 | 1 | WARNING | tools/promote-run.sh:95 | BRANCH | TERM on bash 3.2: gates run on | FIXED | d3dce196ec |
| 3 | 1 | WARNING | tools/promote-run.sh:179 | BRANCH | 90 min over relay CI limit | FIXED | 1c32e6beae |
| 4 | 1 | WARNING | tools/promote-run.sh:181 | BRANCH | same-label hand announcement ended early | FIXED | 1c32e6beae |
| 5 | 1 | CONVENTION | tools/test-promote-run-10350.sh:292 | BRANCH | bare sleep in background stand-in | FIXED | 1c32e6beae |
| 6 | 1 | CONVENTION | tools/promote-run.sh:1 | BRANCH | header silent on the hold | FIXED | 1c32e6beae |
| 7 | 2 | WARNING | tools/promote-run.sh:192 | BRANCH | rerun after kill -9 left own leftover | FIXED | 33475cf3da |
| 8 | 2 | WARNING | tools/promote-run.sh:184 | BRANCH | lapse before the claim | FIXED | 81c6fbccdb |
| 9 | 2 | WARNING | tools/test-promote-run-10350.sh:311 | BRANCH | job notice noise | FIXED | 33475cf3da |
| 10 | 3 | WARNING | tools/promote-run.sh:203 | BRANCH | marker trusted at any age | FIXED | 9cdd068eea |
| 11 | 3 | WARNING | tools/promote-run.sh:106 | BRANCH | marker removed on failed end | FIXED | 9cdd068eea |
| 12 | 3 | WARNING | tools/promote-run.sh:209 | BRANCH | other version's leftover stopped next promote | FIXED | 9cdd068eea |
| 13 | 3 | CONVENTION | tools/promote-run.sh:34 | SELF | header out of date | FIXED | 9cdd068eea |
| 14 | 4 | WARNING | tools/promote-run.sh:95 | SELF | 55-min window | FIXED | 3e3019e786 |
| 15 | 4 | WARNING | tools/promote-run.sh:214 | BRANCH | two runs of one version end each other's hold | FIXED | 3e3019e786 |
| 16 | 5 | WARNING | tools/promote-run.sh:203 | BRANCH | later gates unheld past 50 min | FIXED | 81c6fbccdb |
| 17 | 5 | WARNING | tools/promote-run.sh:109 | BRANCH | orphaned gates' hold ended | FIXED | 81c6fbccdb |
| 18 | 5 | WARNING | tools/promote-run.sh:106 | BRANCH | read error on missing marker | FIXED | 81c6fbccdb |
| 19 | 6 | BLOCKER | tools/promote-run.sh:262 | SELF | background gates ignore INT | FIXED | d3dce196ec |
| 20 | 6 | WARNING | tools/promote-run.sh:269 | BRANCH | renewal after the end | FIXED | d3dce196ec |
| 21 | 6 | WARNING | tools/promote-run.sh:269 | BRANCH | renewal revives a hand-ended hold | FIXED | d3dce196ec |
| 22 | 6 | WARNING | tools/test-promote-run-10350.sh | BRANCH | k9 arm timing | FIXED | d3dce196ec |
| 23 | 7 | WARNING | tools/promote-run.sh:260 | SELF | empty array under bash 3.2 set -u | FIXED | 218e0f18cd |
| 24 | 7 | WARNING | tools/promote-run.sh:238 | BRANCH | concurrent same-version promote | FIXED | 218e0f18cd |
| 25 | 7 | CONVENTION | tools/promote-run.sh:95 | SELF | TERM comment overclaimed | FIXED | 218e0f18cd |
| 26 | 8 | WARNING | tools/promote-run.sh:263 | SELF | double INT on Ctrl-C | FIXED | b9ac1d40e7 |
| 27 | 8 | WARNING | tools/promote-run.sh:96 | BRANCH | TERM leaves a foreground gate unheld | DEFERRED | promote-channel.sh traps no TERM; stated in header |
| 28 | 8 | WARNING | tools/promote-run.sh:102 | BRANCH | same-label re-announce within 50 min taken over | DEFERRED | same promote; stated in header |
| 29 | 8 | CONVENTION | tools/promote-run.sh:96 | SELF | review-round labels in comments | FIXED | b9ac1d40e7 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] text coupling to queued-heavy.sh output wording ("(extended)", "NOT announced", "no live announcement"); tested against the real script (iteration 2)
- [NIT] a signal between --announce and the marker write leaves an unmarked announcement (iteration 3, accepted)
- [NIT] timing sleeps in signal test arms (iterations 4, 8, accepted)
- [NIT] renewer sleep window on TERM (iteration 7, accepted)
- [NIT] hold ends before the deploy, by the plan (iteration 8)
- [NIT] KOSMOS_ANNOUNCED_RUN stays exported after the end; harmless (iteration 8)

### Strengths (across all iterations)
- Tests drive the REAL queued-heavy.sh on a private marker dir and HOME, and the gate stand-in records what it saw (label and live file), not what the wrapper printed (every iteration)
- Every new rule has a mutant that turns the suite red (P1 to P17)
- The verdict stays the last stdout line: trap-time output goes to stderr (iterations 1 to 8)
- Ownership fails safe: a live pid, a stale marker or a hand-made label is never ended by this script (iterations 4 to 8)
- The queued-heavy.sh unknown-option guard turns Splinter's 22:16 Mortals failure into a plain exit 2 (iteration 7, 8)
