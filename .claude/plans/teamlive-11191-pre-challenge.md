---
pre_challenge: true
method: challenge-loop
branch: teamlive-11191
diff_hash: fea34565f3fef31b8df82e9e7e46421f3847a98940576d1f7a2cc6a6dfd84145
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T18:49:54Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total actionable findings:** 6 fixed, 3 accepted with reasons
**Deferred:** 0 | **Asked (awaiting user):** 0

Stacked on teamlook-11188 (PR #11468); the review covered only this card's commits (2d0e2c4e7f onward).

#### Iteration 1 (opus, blind, prototype at 112324a9b4)
- [MUST-FIX] The Work view said things the Members row does not (its own wording for working and waiting). Fixed in 9c369e0dd7: it says only what the Members row would.
- [MUST-FIX] A task waiting on a review was called the person's. Fixed in 112324a9b4 with its check.
- [NIT] Paused built tasks count as waiting. Accepted: the engine's #5864 rule counts them, and the view mirrors the engine.

- Checked: the Messages / Work switch, its aria-pressed state, and phone and desktop layouts.

#### Iteration 2 (opus, blind, whole branch at 9c369e0dd7)
- [MUST-FIX] Opening a team project again kept it on Work, so its messages were never marked read. Fixed in c30d8293b5: a project opened again starts on Messages.
- [MUST-FIX] The Work view's check hid the bug above (it never reopened). Fixed: the check reopens and asserts Messages.
- [MUST-FIX] Under read-aloud, Work still showed the conversation search row. Fixed: .pjmid.show-live hides .pjconvsearch and the heading label (!important beats the read-aloud rule).
- [NIT] Focus was lost when the focused row left Work. Fixed: falls back to the Work switch.
- [NIT] The quiet line could read "Needs you". Fixed and asserted absent.
- [NIT] A notification or settings open of the same project keeps Work. Accepted: those paths do not enter from the list, and the person chose Work there.

- Checked: reopen paths (list, back, notification), read-aloud, focus after a row leaves.

#### Iteration 3 (sonnet, blind, whole branch at c30d8293b5)
- [MUST-FIX] The Work reset ran after pjMarkSeen, which skips a project whose work is showing, so the reopen still did not mark it seen. Fixed in b76a228f12: the reset sits before pjMarkSeen; the check goes Work, Back, reopen and asserts a /seen request. Control: the old order gives zero /seen in both engines.
- [NIT] The archive half of the read-aloud assertion may be vacuous (.dlab may not render in the fixture). Accepted: the search half is the one that failed before the fix, and it is not vacuous (control without !important fails at 390).
- Checked: the order of the reset against pjMarkSeen, and every fix from iteration 2 against its control.
- No further findings. Converged.

#### Full validation
- First run at ac8599243a: 1 fail, the #670 pin in server.test.js wanted pjMarkSeen right after PJ_LAST_OPENED. Fixed in 2b5a0acba7: the pin names the reset between them. Control: the reset after pjMarkSeen fails it.
- Second run at 2b5a0acba7: 39,689 tests, 0 fail, LOCAL-VALIDATION rc=0, hash 47b3fb3c755717b12a7b0077c88ae36a6a55199b6fea4b9db4f5ba5f1cb44409.
- Browser checks run: teamlive (116), titlewrap-10981, convmode-5624, occurrences-9142, taskreview-10592, taskhead-10993, alltasks, teamlook-11188; all pass.

#### After the rebase onto main (8f444040d6, #11468 merged)
- The diff hash changed with the base (only #11468's plan files and package.json differ from the validated head).
- [MUST-FIX] The CI-mode surface gate named render-allagents-4812, render-phone-offline-718 and render-star-6719: the new .tlv-lane CSS says `grid`. All three run on this branch and pass (64, 20, 274); per-check trailers on the proof commit.
- Local full runs then lost one different timing test each (#5727 class: tools.shell-shard, bridges.board-proof-1765 twice), each green alone; moved to Mortals.
- Mortals run 1: node 0 fail; test-queued-heavy-4977.sh lost one ordering case while relay CI's queue job ran beside it; green alone.
- Mortals run 2 at b9649f14d3: clean, hash fea34565f3fe, recorded.

