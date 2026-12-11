# kosmos#4347: the page reloads itself after an update when nothing would be lost

Aim for 0.8.60, "Kosmos is calmer" (with #10847). Shape from Splinter, 12-11 12:09: the page reloads itself when no draft, no open box and no running upload would be lost; otherwise the "Reload to finish updating" line stays.

## Change
- `web/index.html`: new `updateQuietInFront()`. It is true only when restartHold() is false (What's New, reading aloud), no input for 2 minutes, nothing running, Settings closed, no sign-in code or Undo showing, no focused text box, no chat or room scrolled up, no menu is open (tipMenuOpen), no first-run or update cover is open (tipModalOpen), and no visible `[aria-modal="true"]`, `[role="dialog"]`, `[role="alertdialog"]` or `dialog[open]`. A missing helper means false.
- `updateSafeReload` no longer stops at a visible page. It still needs `updateNothingToLose()` (drafts, typed words, attachments, uploads, sends, dictation, unchanged), plus `updateQuietInFront()` when the page is visible. The once-per-version key is unchanged.
- The chip calls updateSafeReload on every paint as before, so a page that is busy at first reloads at the next quiet paint.

## Review 1 (Opus): 1 BLOCKER, 3 WARNINGs, all taken
- BLOCKER: the personal backup recovery code is shown once in Settings, in a plain panel; reading it off for 30 s would reload it away. Same class: a backup turn-on in flight. Now held: Settings open, and any of RLINE, PLUS_ADMINKEY, PLUS_ORG, PB, PBP, PBF, TSK, WORK_ORG busy.
- Device sign-in codes being typed elsewhere: held while a `.devcode` shows.
- Undo buttons and receipts after a press: held while an `Undo` button shows, and the quiet time is 2 minutes, not 30 s.
- Place in reading: held while the agent chat or a room is scrolled up from its newest message.
- Also: a focused text box holds; a missing tipMenuOpen no longer allows it; the old vacuous assertion in web.reload-toast.test.js is replaced by a pointer.
- Checked afterwards (12:35): the recovery code is not lost for good. It is kept on the computer until "I saved my recovery code" (engine/personalbackupkey.js writePending, removed in confirmRecoveryCodeSaved), and after a reload Settings offers Finish setting up, which shows the same code again. So the blocker was an interruption with a way back, not a loss; the hold stays, because that way back is a button a person would have to know.
- Known, not changed here: the Mac window's own restart after an update (kosmosSafeToRestart) uses only restartHold and updateNothingToLose, so it has the same gap today. That is #10856.

## Review 2 (Sonnet): no BLOCKER, 4 WARNINGs
- Taken: `#pj-thread` is a plain wrapper that never scrolls, so the hold named an element that could not fire, and the guide panel thread (`.asp-th`) was missed. The scroll hold now reads the scrolling classes `.thread, .dmthread, .asp-th`, and a guard asserts each has `overflow-y: auto` in its own rule and is drawn (negative control: `pj-thread` fails both).
- Not changed: touch scrolls and scrollbar drags do not count as input (the same three events as the Mac window's rule); a reload there loses only the place, which the scroll hold covers.
- Not changed: busy flags are read at each poll, which is what makes a busy page reload at the next quiet poll.
- The scroll-place premise stays the weakest, for the browser check after 13:30.

## Review 3 (Opus): no BLOCKER, ready
- No path leaves a visible thread a few px off its bottom (setThread, holdFloorOnResize and pinToBottom all pin to scrollHeight), so the scroll hold does not hold forever on a normal board.
- Taken: the hold uses the page's own threadAtBottom (one definition of "at the newest message", with its 4 px slack), and tests at 3 px (reloads) and 6 px (holds).
- Kept: `.asp-th` as a backstop (the guide panel is a dialog, so held earlier); the comment says so.
- For the browser check: one arm where the person never touches a long thread and only an agent's posts arrive, to see the page still reloads.

## Rejected
- Reloading at once whenever nothing is unsent: it would jump a page under someone reading or clicking. The quiet time is 2 minutes, longer than the Mac window's 30 s.
- A new countdown line ("reloading in 10 s"): it adds a message, and the aim is fewer.

## Weakest premise
That a reload puts the person back where they were. The URL follows the view (history.replaceState; web/index.html near line 88858), so an open agent or project comes back, but a scroll position inside a long chat may not. A browser check after 13:30 should look at that.

## Tests
- `web.calmreload-4347.test.js` (5 tests): visible and quiet reloads once per version; each hold (recent activity, menu, cover, open dialog, draft, typed words, attachment, upload, send) keeps the line; a hidden dialog box does not hold; a missing helper never reloads; a hidden tab keeps its old rule; the chip still asks every paint.
- `web.reload-toast.test.js`: one assertion's message updated (its premise moved to the new file).
- Mutants: 7 in the first version and 11 after review 1, all killed. A guard checks that every id, class and busy flag the holds name exists in the page.
