---
pre_challenge: true
method: challenge-loop
branch: pasteweb-9923
diff_hash: e5ed7587fe55b516c4d4cc4d59764488ae2c15de2ff885123ef5c1f2d66e5d5f
validation: focused
subdir_audit: passed
timestamp: 2026-12-05T04:04:08Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

Six blind iterations alternating opus and sonnet. Iteration 6 found no BLOCKER, WARNING or CONVENTION, only NITs:
converged. Validation was focused (no whole-suite local run): every page test plus the meta tests, 7,757 tests,
0 failures, on the final code; mutants on the pattern's case, the arm, and sendTerm's return were each caught.

## [CHALLENGE-LOOP] Ledger

### Iteration 1 (opus)
- [BLOCKER] FIXED: the pattern used a lookbehind, which iOS 16.0 to 16.3 cannot parse; one such regex stops the whole
  page script on the app's floor. Rewritten with a character class; a page-wide test keeps lookbehinds out, with a control.
- [WARNING] FIXED: four more boxes send typed words to an agent (project thread, Terminal tab, task messages, setup
  assistant): all now hold.
- [WARNING] FIXED: the warning was keyed by box only, so one agent's line let the same words go to another unheld.
- [NIT] FIXED: the line named an "attach button" the page does not label so.
- [NIT] FIXED: tests gained the iPhone suite's cases (percent-encoding, brackets, /var/containers/Bundle, localhost).
- [NIT] DEFERRED: a send that fails after the second press asks again; safe, one extra press.
- [NIT] DEFERRED: the line can stay after the address is deleted, until the next send or switch.

### Iteration 2 (sonnet)
- [WARNING] FIXED: the project thread's key now carries the picked agent.
- [WARNING] FIXED: the setup assistant bar (guide-agent path) holds.
- [WARNING] FIXED: sendTerm and pjSend held before their own refusals, so a refused press used up the second press.
- [WARNING] FIXED: an old line counted as the second press forever; the arm now lives two minutes.
- [WARNING] FIXED: the call-site test named weak markers; each now names the box's first state change.
- [NIT] FIXED: comment names Retry as deliberately unheld.

### Iteration 3 (opus)
- [WARNING] FIXED: four boxes have no + button; their line now says where to add the file.
- [WARNING] DEFERRED with reason: the New task dialog and instructions are forms written on purpose, not a pasted
  message; written in the code comment and the plan.
- [WARNING] FIXED: sendTalk's hold pinned with its return; sendTerm runs the real hold in its harness.
- [CONVENTION] FIXED: plan and test header listed two boxes; now all six with keys and exclusions.
- [NIT] FIXED then reversed in iteration 4: re-announce of a repeated line.

### Iteration 4 (sonnet)
- [WARNING] FIXED: the re-announce timer could write the line after a quick second press sent the words; removed.
- [WARNING] FIXED with iteration 4's removal: tkSayPost's dead re-announce branch.
- [NIT] FIXED: "the project's room" read wrong for the setup assistant.
- [NIT] DEFERRED: asbSend counts a held press as use of the assistant; harmless.

### Iteration 5 (opus)
- [WARNING] FIXED: tkSayPost now runs the real hold (no POST, words and Send kept, one POST on the second press, a control).
- [CONVENTION] FIXED: the new block sat between sendTalk and its doc comment; moved above it.
- [NIT] FIXED: comments pointed to iPhone code not on main; now name kosmos#9952.

### Iteration 6 (sonnet)
- [NIT] DEFERRED: the hold fires when a real file is attached and an address typed too; rare, one press.
- [NIT] DEFERRED: the setup assistant's "answering again" line is replaced by the hold line; cosmetic.
- [NIT] DEFERRED: sendTalk, pjPostSend, pjSend and asbSend are checked by order, not run; two boxes run for real.
- [NIT] DEFERRED: "a project's room" in the shared line; a fair trade across four boxes.

## [CHALLENGE-LOOP] Weakest premise
That the report came through one of these composers. The share sheet and drag routes on the phone are #9923 piece 2.
