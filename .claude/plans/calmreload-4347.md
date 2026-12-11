# kosmos#4347: the page reloads itself after an update when nothing would be lost

Aim for 0.8.60, "Kosmos is calmer" (with #10847). Shape from Splinter, 12-11 12:09: the page reloads itself when no draft, no open box and no running upload would be lost; otherwise the "Reload to finish updating" line stays.

## Change
- `web/index.html`: new `updateQuietInFront()`. It is true only when restartHold() is false (no click, key or scroll for 30 s, What's New neither pending nor open, nothing read aloud), no menu is open (tipMenuOpen), no first-run or update cover is open (tipModalOpen), and no visible `[aria-modal="true"]`, `[role="dialog"]`, `[role="alertdialog"]` or `dialog[open]`. A missing helper means false.
- `updateSafeReload` no longer stops at a visible page. It still needs `updateNothingToLose()` (drafts, typed words, attachments, uploads, sends, dictation, unchanged), plus `updateQuietInFront()` when the page is visible. The once-per-version key is unchanged.
- The chip calls updateSafeReload on every paint as before, so a page that is busy at first reloads at the next quiet paint.

## Rejected
- Reloading at once whenever nothing is unsent: it would jump a page under someone reading or clicking. The 30 s quiet rule is the one the Mac window already uses before it restarts itself.
- A new countdown line ("reloading in 10 s"): it adds a message, and the aim is fewer.

## Weakest premise
That a reload puts the person back where they were. The URL follows the view (history.replaceState; web/index.html near line 88858), so an open agent or project comes back, but a scroll position inside a long chat may not. A browser check after 13:30 should look at that.

## Tests
- `web.calmreload-4347.test.js` (5 tests): visible and quiet reloads once per version; each hold (recent activity, menu, cover, open dialog, draft, typed words, attachment, upload, send) keeps the line; a hidden dialog box does not hold; a missing helper never reloads; a hidden tab keeps its old rule; the chip still asks every paint.
- `web.reload-toast.test.js`: one assertion's message updated (its premise moved to the new file).
- Mutants: 7, all killed.
