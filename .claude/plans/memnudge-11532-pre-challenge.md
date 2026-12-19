---
pre_challenge: true
method: challenge-loop
branch: memnudge-11532
diff_hash: 630d3befd912a2f9a13215e9b354172499ba7a14c6423e804d4a7d35423224ad
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T23:57:05Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No. Round 8 was the review cap, a standing rule from Splinter (2026-10-22: review loops cap at 8 rounds, past 8 only with a BLOCKER, leftovers to a follow-up card). Two minutes after that proof was written, the note's words were changed for Mona Lisa's design review, so the code in the PR was not the code reviewed. The merge pool refused it, and Baron Draxum asked for a review of the code as it stands. Round 9 read the whole branch, rebased on main 3db24b89de, and raised no BLOCKER and nothing that changed the code. Full validation then passed on 804960ef64.

Commit ids in rounds 1 to 8 are from before the rebase.
**Total findings:** 22 in the ledger (0 BLOCKERs, 20 WARNINGs, 0 CONVENTIONs, 2 NITs acted on as findings) plus 30 other NITs
**Fixed:** 12 | **Deferred:** 10 | **Asked (awaiting user):** 0
**Self-generated:** not recorded per finding this loop (the 6c-bis blame lookup was not run); several round 3 to 8 findings were in this loop's own comments and wording, and were fixed by deleting or narrowing the claim.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/projects.js idsFor: archived projects were included --> FIXED (89ebe7b53d)
- [WARNING] server.js autohandoffTick: a board restart re-notes every room --> DEFERRED: accepted and documented in the plan; the handoff prompt itself repeats after a restart the same way
- [WARNING] does a room note wake other agents --> DEFERRED: verified it does not (notes show only in room views); documented
- [NIT] session-name fallback text --> fixed (89ebe7b53d)
- [NIT] long source pin --> left
- [NIT] source-grep-only test --> fixed with an end-to-end test (89ebe7b53d)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] server.js: the note went out only on a PLACED delivery, so a busy or held box told nobody --> FIXED (700c2f36c0): tell once per climb on the first prompt whatever the delivery, own told map
- [WARNING] engine/autohandoff-sweep.js nearFullNote: wording promised reuse of auto-save's handoff, which the restart button does not do --> FIXED (700c2f36c0)
- [NIT] exact Restart label --> fixed later (4516e90288)
- [NIT] raw session id fallback --> fixed later (709bbabb5c)
- [NIT] vacuous assert and source-regex test --> assert removed (700c2f36c0)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] told was cleared only on a known low fill; a null reading never ends a climb --> DEFERRED: same rule as the bands; clearing on null re-tells an agent whose reading blinks; documented
- [WARNING] told set with nothing posted (no project, all writes failed) --> FIXED (8c3692e5db): tell returns rooms written, 0 leaves the climb untold
- [WARNING] agent removed from the fresh reading still announced by session name --> FIXED (8c3692e5db)
- [NIT] comment claimed the note says "was asked" --> fixed (8c3692e5db)
- [NIT] Restart label, map growth, test assert on told --> label later; growth accepted (as bands); assert added (8c3692e5db)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
- [WARNING] engine/autohandoff-sweep.js: directions skipped the AI Settings step (the page opens on its direct conversation) --> FIXED (9e33a341a8)
- [NIT] "soon summarise" contradicts the page at a 75% threshold --> fixed (9e33a341a8)
- [NIT] test stubs relied on push's return value --> fixed (9e33a341a8)
- [NIT] older tests share the module told map (order-dependent, harmless today) --> left
- [NIT] removed agents' marks never pruned; stale fill in the note; no link in the note --> stale fill fixed later (919ce77234); others left

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] agents on no project get no note --> DEFERRED: the plan's stated gap; follow-up card kosmos#11535 filed (Mona's design, Renet's card)
- [WARNING] a removed agent's told mark is never cleared, so a same-named new agent mid-climb is not told --> DEFERRED: same as bands; clearing on absence would re-tell every agent caught mid-restart; documented
- [NIT] two comments claimed more than the code --> fixed (7f243db5db)
- [NIT] label, flapping near the threshold --> label later; flapping accepted (prompts do the same)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] the iPhone app's restart dialog has no handoff choice, so the note's steps on a phone restart with no handoff --> FIXED (919ce77234): the note says "on the board in a browser"; gap recorded on kosmos#11535
- [WARNING] an unreadable fresh fill refused the prompt but still sent the note (and the comment said otherwise) --> FIXED (919ce77234): the note follows the prompt's rule, fresh fill at or over the threshold, and carries the fresh fill
- [NIT] coordinator wording, older tests' shared map, partial room failure, restart repeats --> wording fixed (4516e90288); others left or recorded in the plan

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] the card's design asks for a direct-conversation line for every agent --> DEFERRED: that design is kosmos#11535 (Renet); scope split posted on kosmos#11532
- [WARNING] no note with auto-save off --> DEFERRED: same, kosmos#11535 carries it
- [WARNING] note did not name the button's exact label --> FIXED (4516e90288): "Restart: stop and start <name>"
- [WARNING] agents reading the room see a person-addressed instruction --> DEFERRED: notes are information only and wake nobody
- [WARNING] a throw partway through several rooms re-tells rooms --> DEFERRED: only idsFor can throw, before any write
- [NIT] comment wrap fixed (4516e90288); others left

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] server.js: a card with no name was told by its session name, naming a button the page never draws ("Restart: stop and start it") --> FIXED (709bbabb5c)
- [NIT] #8021 comment separated from its push --> fixed (c54bab3811)
- [NIT] no test for a throwing tell --> added (c54bab3811)
- [NIT] auto-save toggled mid-climb freezes told; restart repeat frequency --> recorded in the plan (c54bab3811)

#### Iteration 9 (after the design-review wording change and the rebase)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Duplicates of prior findings:** 2 (a board restart re-notes, ledger 2; the exact-signature source pin, listed as a NIT since round 1 and raised here as a CONVENTION)
- [WARNING] server.js tick: when no room took the note, every later prompt of the climb tries again --> DEFERRED: that is round 3's fix working (ledger 7); each try is a pure read and no write, and a project joined mid-climb is then told
- [NIT] the told mark is set in one file and undone in another --> left; the docblock says so
- [NIT] the plan said a nameless card is told by its session name, which the code does not do --> fixed in the plan (804960ef64)
- The author also fixed a plan paragraph that explained the note's old words (5c59510316)
- The reviewer checked every label in the new note against web/index.html: AI Settings, Fresh start, Restart, and "Write a handoff, then restart"

### Final Ledger

| # | Iter | Category | File:Line | Description | Status | Resolution |
|---|------|----------|-----------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/projects.js idsFor | archived projects included | FIXED | 89ebe7b53d |
| 2 | 1 | WARNING | server.js tick | board restart re-notes | DEFERRED | accepted, plan |
| 3 | 1 | WARNING | server.js tellRooms | note may wake agents | DEFERRED | verified it does not |
| 4 | 2 | WARNING | server.js tick | silent when the prompt is held | FIXED | 700c2f36c0 |
| 5 | 2 | WARNING | autohandoff-sweep.js note | promised handoff reuse | FIXED | 700c2f36c0 |
| 6 | 3 | WARNING | autohandoff-sweep.js | null reading ends no climb | DEFERRED | as bands, plan |
| 7 | 3 | WARNING | server.js tick | told with nothing posted | FIXED | 8c3692e5db |
| 8 | 3 | WARNING | server.js tick | removed agent announced | FIXED | 8c3692e5db |
| 9 | 4 | WARNING | autohandoff-sweep.js note | AI Settings step missing | FIXED | 9e33a341a8 |
| 10 | 5 | WARNING | server.js tellRooms | no-project agents | DEFERRED | kosmos#11535 |
| 11 | 5 | WARNING | server.js tick | removed agent's mark kept | DEFERRED | as bands, plan |
| 12 | 6 | WARNING | autohandoff-sweep.js note | iPhone has no handoff restart | FIXED | 919ce77234 |
| 13 | 6 | WARNING | server.js tick | note on unreadable fill | FIXED | 919ce77234 |
| 14 | 7 | WARNING | scope | direct-conversation line | DEFERRED | kosmos#11535 |
| 15 | 7 | WARNING | scope | auto-save off | DEFERRED | kosmos#11535 |
| 16 | 7 | WARNING | autohandoff-sweep.js note | exact Restart label | FIXED | 4516e90288 |
| 17 | 7 | WARNING | autohandoff-sweep.js note | agents see a person's instruction | DEFERRED | notes are information |
| 18 | 7 | WARNING | server.js tick | throw mid-rooms re-tells | DEFERRED | only idsFor throws |
| 19 | 8 | WARNING | server.js tick | nameless card told by session name | FIXED | 709bbabb5c |
| 22 | 9 | WARNING | server.js tick | a tell that reached no room is retried each prompt | DEFERRED | by design, see 7 |
| 20 | 3 | NIT-promoted | server.js tick | comment claimed "was asked" | FIXED | 8c3692e5db |
| 21 | 5 | NIT-promoted | two comments overclaimed | FIXED | 7f243db5db |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- Long exact-signature source pins in server.agyhold-4588.test.js and the tick test (iterations 1, 7)
- Older #9486 tick tests run the real tell and share the module told map; harmless because no project exists until the last test (iterations 4, 6)
- Module told map, like the bands, never prunes removed agents (iterations 3, 4)
- A note in a paused room may be read late (iteration 7)
- One room failing while another succeeds counts the climb as told (iteration 6)

### Strengths (across all iterations)
- A throw in the note path can never cost the handoff prompt: the tell runs after sweepOnce delivers everything, inside its own try, and each room write has its own try (iterations 2 to 8)
- idsFor is a pure read like namesFor, skips archived projects, and is tested to write nothing (iterations 1 to 8)
- The once-per-climb rule reuses the postAsked pattern and every untold path has a test with a control that the tick ran (iterations 3 to 8)
- The note's directions were checked step by step against web/index.html: AI Settings, Fresh start, freshStartLabel, rst-handoff-go (iterations 4, 7, 8)
