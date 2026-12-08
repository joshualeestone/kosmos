---
pre_challenge: true
method: challenge-loop
branch: invitedas-guest
diff_hash: 895b058b54b2ee9ea5f755bf3cad72569594cba09110ee811645096ab4fcd86c
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T17:01:34Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No: stopped at round 8, Splinter's review-loop cap (8 rounds unless a BLOCKER is open). No BLOCKER was
ever raised. Round 6 had converged; CI then went red on the phone's room check (a pinned selector order), and the fix
reopened the loop for rounds 7 and 8, whose WARNINGs are all fixed. Their remaining NITs go to a follow-up card.
**Total findings:** 0 BLOCKERs, 13 WARNINGs, 0 CONVENTIONs, 19 NITs

Validation: tools/pre-pr.sh at 7f43872d95: 4514 pass, 0 fail, both browser-check gates green; ios.board-parity-7084 25/25
with the room check run (29 s); web.invitedas-guestwalk 9/9; mutants: the search prose back reds 1, the agent stand-in
back reds 1.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] web/index.html:87035 - the Block dialog named "someone who joined" while the row named the label --> FIXED (d9a9ec0e8c, one xWho rule)
- [NIT] web/index.html:88355 - fallback string shared with server.js as a magic string --> FIXED (X_JOINED_FALLBACK, named source)
- [NIT] test disc assertion loose --> FIXED; [NIT] aria-labels only asserted once --> FIXED; [NIT] non-string/blank from untested --> FIXED
- [NIT] the owner cannot see that the guest set no name --> DEFERRED (intended; later marked by round 4's fix)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] web/index.html:87087 - block toast preferred the route's name --> FIXED (7d005cb79c, dialog name first)
- [WARNING] web/index.html:88558 - room search matched m.from, not what the row shows --> FIXED (7d005cb79c, tested)
- [WARNING] server.js:29043 - Settings' blocked list stores row.from --> DEFERRED (server-side, filed kosmos#10503)
- [NIT] agent-facing room text keeps the sender's name --> DEFERRED (deliberate: the label is the owner's private note)
- [NIT] whitespace-only name now falls through --> no change needed (tested); [NIT] helper name --> FIXED (pageFns)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 (the new span from iteration 1)
- [WARNING] web/index.html:86657 - copying an outside message carried "invited as <label>" into the paste --> FIXED (9836b66f22, removal list, tested)
- [NIT] the toast line has no test --> DEFERRED (an async route answer; stated in the plan)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (the stand-in from iteration 1)
- [WARNING] web/index.html:88340 - a label standing in for the fallback looked like a name an outsider typed --> FIXED (5b2555a2b9, the row always marks a label)
- [WARNING] web.invitedas-guestwalk.test.js:122 - the copy test is a source pin --> DEFERRED (accepted: needs a DOM the harness lacks; the pin and the class test both fail on a revert)
- [NIT] agent posts read as if the agent was invited --> FIXED (agent wording); [NIT] search missed the shown line --> FIXED

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the marker wording from iteration 4)
- [WARNING] web/index.html:88340 - "your label" did not say what was labelled --> FIXED (c8b1ecdb29, "the name you gave them")
- [NIT] inverted assertion message --> FIXED; [NIT] Block dialog without the label beside a typed name --> DEFERRED (the row beside it says it); [NIT] agent row under a stand-in label --> DEFERRED (rare; the only name there is)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [NIT] web/index.html:87091 - out.name in the toast is unreachable --> DEFERRED (harmless fallback)
- [NIT] web/index.html:88574 - a trailing space in search text for an unlabelled row --> DEFERRED (harmless)

### Deferred
- Settings' blocked list name (server.js) --> kosmos#10503, next on this owner's list.
- The other deferrals are listed per iteration above, each with its reason.

#### Iteration 7 (after the CI fix 37cf2fcbe4: ".msg-ext-tag, .msg-ext-unv," kept whole for the phone's pin)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] web/index.html:88574 - search matched the explanation line ("you" found every labelled row) --> FIXED (d7b411a276, name and label only; control)
- [WARNING] web/index.html:88574 - named senders skipped pjNameOf, which the phone mirrors --> FIXED (d7b411a276)
- [WARNING] Blocked list stores the sender's claim while the toast names the label --> ROUTED (kosmos#10503, server side, in progress)
- [NIT] dead out.name fallback in the toast --> FIXED; [NIT] pjReplyWho/quote do not reach outside rows --> no change

#### Iteration 8 (the cap)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html:87092 - the toast capitalised typed names --> FIXED (3a4c428dff; stand-ins written out after the open-sentence guard)
- [WARNING] web/index.html:88578 - search skipped pjNameOf when a typed name equalled the label --> FIXED (3a4c428dff)
- [WARNING] web/index.html:88344 - an unnamed agent was stood in for as "the name you gave them" --> FIXED (3a4c428dff, xWho arm + mutant)
- [NIT] assertion messages read inverted --> no change (failure messages, the file's convention)
- [NIT] Copy tested by source pin --> FOLLOW-UP card; [NIT] X_JOINED_FALLBACK coupling --> FIXED (commented beside the constant)
