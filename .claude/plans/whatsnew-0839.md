# whatsnew-0839: What's New for 0.8.39

0.8.39 is cut for kosmos#8728 (Josh's remote Refresh login), as soon as its three halves are on main.

## The change
- Two lines: #8728 (since 0.8.39, rank 10.4), the second step typed where an action asks for it; and #9469 (since 0.8.38, rank
  10.5), Settings' Claude sign-in shows its link and a copy button. #9469 merged after 0.8.38's What's New was validated, so
  its line is owed here; the pool is built for that ("not yet announced").
- One notes-only line, windows: #9481, a Claude sign-in on Claude 2.1.332 can finish with no pasted code. Notes-only until a
  person has finished one on a served Windows build (the PR says nobody has).
- `build` recorded prod 0.8.38 and marked its three lines shown. Windows prod serves 0.8.38 since about 13:3x (review 1: the
  first build read 0.8.33), so `build` was run again and records lastProdWin 0.8.38.

## Rejected
- #9476 (two sentences corrected) and #9427 (a Windows file lock waits out a pending delete): no new screen, verb or
  instruction a person would look for.
- #9471 (the iPhone app signs out on a fresh install, and has a Sign out row): the App Store ships it.
- #9469's other half (Windows on Claude 2.1.332: Sign in again opens the page again): a repair, in 0.8.38's versions entry.
- #9485 (a test) and the lock-code words in engine/sendertoken.js (#9427's): nothing a person sees.
- kosmos#9477's --every-project: not merged; its notes line goes to the next pool.

## Checks
whats-new-check 0.8.39: mac 2, windows 2. prod-check exit 0 after the second build. What's New tests by name: 86 pass, 0 fail.

## Weakest premise
#8728's line says "most": the time-bounded routes (org enroll, federation, Kosmos+ sign-in, webhooks, second-reset) still say to
sign out, a follow-up in stepupdialog-8728's plan. It needs kosmos-relay #884 (merged) and #883 (stepup-8728: the coordinator
routes and the two mac-request lines, open when this was written) on relay main and the coordinator deployed, and connectors
built from that main: the cut does not pin before then. It is untagged, so it is true on Windows only with a Windows connector built from a relay main carrying
ticketsid-8728 and stepup-8728 (the board refuses without the `session-id` capability). Homer is asked to rebuild it.
