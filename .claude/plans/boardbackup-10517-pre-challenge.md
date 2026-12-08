---
pre_challenge: true
method: challenge-loop
branch: boardbackup-10517
diff_hash: 0bbb5eb6cbd8914bea74652da32952194bca3619f93bb916394018a66f5c4fbf
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T19:16:08Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6: no BLOCKER, no WARNING; one NIT on an unreachable layout, recorded on the card)
**Fixed:** every BLOCKER and WARNING of iterations 1-5, one commit per round | **Asked:** 0

Validation: the backup, restore, personal backup, handover, data export and org enrolment suites (engine/*backup*, *restore*, *handover*, *dataexport*, *orgenroll* test files) plus engine.reachable, tmpscope, no-brand-refs, fixture-discipline and no-name-refs through the heavy queue on cf6469de02, 12-08 13:15 CST: 21052 tests, 20614 pass, 0 fail, rc 0. engine/rawwrites-8718.test.js and personalrestore-7404.test.js pass. Every guard was mutated out in turn and a test went red.

CI fix after the PR opened: one skip reason reworded to the page's existing words (web.personalbackup-job-7404.test.js red on linux 3/3). The six root-level tests that read the changed engine files pass, and the board and web backup tests pass (88).

### Per-Iteration Breakdown

#### Iteration 1
- [BLOCKER] room log over 4 MB skipped: scanned in blocks of whole lines.
- [WARNING] rooms could share a folder by name: backup-origin.json and exact repoint.
- [WARNING] same-computer restore kept live paths; handover wrote rooms; rerun stranded files; export and handover took rooms: all fixed.
- Words gate added: rooms only under accepted words naming them.

#### Iteration 2
- [WARNING] rerun after the list was rewritten lost room folders; unreadable list still restored posts; line blocks applied to posted .jsonl: fixed. Wiring test added. Raw writes moved to store.saveFlushed.

#### Iteration 3
- [WARNING] growing log skipped on a busy board; no list restored orphan posts; rooms pointed into the restore folder; begun mark never ended: fixed.

#### Iteration 4
- [WARNING] grown-log test did not check content; half-written last line stored: fixed, round-trip test. Folder check before mkdir.

#### Iteration 5
- [WARNING] folder check untested: tested. [NIT] cut limited to .jsonl; empty-log reason; comment.

#### Iteration 6
- No BLOCKER or WARNING. [NIT] the namesInside nesting skip also applies with no board root; unreachable today (rootsFor drops such a transcript root), recorded on the card.
