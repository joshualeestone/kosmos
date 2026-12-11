# kosmos#10856: the Mac window's own restart after an update holds for what the page shows

Stacked on #4347 (branch calmreload-4347). Not a must for 0.8.60 (Splinter 12-11): nothing is lost for good. The recovery code stays on the computer until "I saved my recovery code", and after a restart Settings offers Finish setting up, which shows the same code again. But that way back is a button a person would have to know.

## Change (web/index.html only)
- #4347's updateQuietInFront is split: `updateShowsOver()` (a menu, cover, dialog or window open over the page) and `updateShowsOnce()` (Settings open, a sign-in code, an Undo, an action running, a focused box, a thread scrolled up). Each answers true when it holds. updateQuietInFront is restartHold, 2 minutes of quiet, and neither of them; its behaviour is unchanged.
- `window.kosmosSafeToRestart` answers 'hold' when restartHold() or either new check holds; otherwise updateNothingToLose's answer, as before. The window keeps its own 30 s and #9901's two-hour unattended rule (the native side is unchanged).
- `restartHoldWhy` answers 'whatsnew' (What's New is all that holds it, so an unattended Mac restarts) only if updateShowsOnce() also holds nothing. updateShowsOver is not asked there, because What's New is itself a dialog.

## Found, not changed here
On a real page, updateNothingToLose() is false while What's New is open (tipModalOpen matches What's New's own `.rm-back`), so restartHoldWhy never answers 'whatsnew' and #9901's unattended restart cannot happen. The tests stub updateNothingToLose. That is reasoned from the code, not measured; it is on #9901 for Angel (issuecomment-7630628679).

## Weakest premise
That 'hold' is the right answer for Settings left open on an unattended Mac. The window then waits for #9901's two-hour rule and asks its Restart question, rather than restarting quietly. That is the safe direction (a person sees a question), and the same as any other hold today.

## Tests
- `web.macrestart-10856.test.js` (5 tests): nothing on screen gives true; each page-shows hold and each open-over hold gives 'hold', with controls; What's New answers 'whatsnew' only with nothing under it; a throwing check gives 'unknown'.
- `web.calmreload-4347.test.js`, `web.reload-toast.test.js`, `native-app.whatsnew-hold-9901.test.js`, `web.connectrestart-10116.test.js`: the lifted helpers get a "nothing on screen" stand-in for the two new checks, since each tests updateNothingToLose or restartHold alone.
- Related set 81 of 81. Mutants: 7, all killed.
