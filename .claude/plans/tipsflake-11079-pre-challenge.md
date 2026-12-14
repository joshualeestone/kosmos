---
pre_challenge: passed
method: challenge-loop
branch: tipsflake-11079
diff_hash: 1853f4d6681406410b938a604ed81fb712171ef29601d3496521369ef117501e
validation: pre-pr
subdir_audit: n/a
timestamp: 2026-12-14T06:11:23Z
iterations: 2
converged: true
---

# kosmos#11079 challenge loop

Two blind rounds, Opus 5.5 then Sonnet 5.5, the second a whole-branch read with no blocker or warning. Both ran the browser check itself with page mutants.

#### Iteration 1
Reviewer: Opus 5.5, blind. Ran the check on a copy, unchanged and with three page mutants. The race diagnosis confirmed: three things set TIP_RELAYOUT during T32f (the 1200 ms tick, the window resize listener, the capture-phase document scroll listener), and nothing else left running by earlier steps. settle() closes it for idle, byScroll and byPage: after its last frame check, everything up to each read and dispatch is microtasks and synchronous code, so no tick or listener can run between. A page that never stops queuing fails idle, not a scroll read. Measured: removing the words-scroll guard fails (byScroll true); removing the document scroll listener fails (byPage false). No blocker.
- [WARNING] byResize > 0 could not fail (MEASURED: with the resize listener removed T32f passed with byResize 3): the resize was dispatched while byPage's own placement still held the flag, and the 1300 ms window always caught a tick. Fixed: settle, idle3, then dispatch the resize and read byResize synchronously, as the others; the placements counted across the wait stay as a secondary `placed`. Measured: the resize listener removed now fails (byResize false).
- [NIT] The comment claimed the reads are where no tick can land, which is not true of the 1300 ms wait. Fixed: the comment says only the read-and-dispatch pairs are race-free, and why byResize is read before the wait.

#### Iteration 2
Reviewer: Sonnet 5.5, blind, WHOLE-BRANCH read. Ran the check on a copy, unchanged and with four page mutants, every one failing T32f: the words-scroll guard removed (byScroll true), the document scroll listener removed (byPage false, with byScroll still false, so the control is what fails), the resize listener removed (byResize false), and the words' scroll reset in tipPlace (after 0). Race freedom confirmed (the page's own frame callback was queued first, so it clears the flag before settle's continuation reads); tipPlace restored in finally; no viewport or focus change; T32g onward passed. No blocker or warning: converged.
- [NIT] `placed > 0` is nearly vacuous (a tick alone places inside the 1300 ms wait). Declined: byResize is what covers the resize listener; placed only says placements ran before `after` is read, which is what `after` needs.
- [NIT] The comment's "Review 1:" reads as review history. Declined: the sentence says why byResize is read before the wait, which a later reader needs; the history itself is here, not in the file.
- [NIT] `at` is only 3 px of scroll. Declined: fixed by this fixture's words, not by timing.
