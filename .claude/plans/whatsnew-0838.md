# whatsnew-0838: What's New for 0.8.38

0.8.32 to 0.8.37 were cut with KOSMOS_CUT_NO_WHATS_NEW=1. Main has web/ changes since 0.8.37, so 0.8.38 has a window again.

## The change
- Three lines, untagged, since 0.8.38, ranks 10.6 to 10.8:
  - #9436 item 2 (PRs #9449, #9452): an open task whose due date has passed says so on its row and page, and its holder is
    usually told once (a newly passed date only: not repeating tasks, paused projects or dates over three days old).
  - #9424: a reply that answers several room posts names each one on the page; one not drawn is counted. The iPhone half ships through the App Store and is not part of the line.
  - #9422 item 1 slice 3 (PR #9456): an idle Claude agent seen working, with a launch and no turn reported, says Not reporting.
- Four notes-only lines: #9449's words on task show and the activity lists; #9422 item 1 slice 1 (409aaa6994, in 0.8.37
  with no line); #9422 item 2's several ids on `kosmos post --in-reply-to` (308708ece9; it shipped in 0.8.37 with no
  line), and #9422 item 1 slice 2 (PR #9446, a lost end-of-turn report is told to the agent).
- `shown 0.8.37 --promoted --none`: prod 0.8.37 served no window of its own (its file at 7fd2795687 is still 0.8.31's).
- lastProdWin set to 0.8.33 by hand. `build` refuses there because Windows 0.8.33's commit carries 0.8.31's file (it too was
  cut with no window). I read that file at 9100a5133b: it is 0.8.31's, already recorded, so no Windows-only line is owed.

## Rejected
- The room's reply-header words and the phone's reader changes (#9424) as their own lines: the App Store ships them.
- Lines for test-only fixes (#9459, #9461, #8378, #9450), and #9444 (Windows: a slow registry read no longer loses the
  person's environment when a browser opens; rare, not seen), with #9440 (a failed registry read names PowerShell's
  first error line; a diagnostic).
- #9451, the iPhone task page's half of #9449: the App Store ships it.

## Checks
whats-new-check 0.8.38: mac 3, windows 3. prod-check exit 0. notes 0.8.38 exit 0 on mac, linux and windows.

## Weakest premise
That the Not reporting line is worth a highlight: the state is rare and calm, and the row was read in the source, not seen.
