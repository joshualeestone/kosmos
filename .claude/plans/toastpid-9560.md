# toastpid-9560: render-update-toast's throwaway install records its board

**Why.** The 0.8.41 re-cut's page checks were red on `render-update-toast` only (12-01 16:57, failed twice): the chip said
"A newer version is out, see Settings, Updates". Since #9560 (PR #9584) a board offers to update an install only when
that install's `board.pid` names it. The check boots its board from a throwaway install that had no `board.pid`, so the
board is right to hold the offer and the check described the old rule. Reproduced on main here.

**Change.** The check writes `board.pid` (the pid it spawned) into its throwaway install, as a real one has. Review 1: that
also lets the board start an automatic install there (stopped only by the fake host's 404), so the check turns automatic
updates off in its sandbox. Nothing that ships changes.

**Checked.** Red on main (1 of 1), green with it (2 of 2). On real installs `board.pid` names the listening board:
measured on two Macs.

**Rejected.** Accepting the held words in the check: the check exists for the Update chip, its dialog and its presses.
