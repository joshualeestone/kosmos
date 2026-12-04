# train84-angel: build 84's train 2 (four reviewed iPhone cards in one pull request)

Splinter, 12-04 07:13 (m9562), on Baron's measured costs (#9889): build 84 goes as two trains, one pull request each,
because seven iPhone pull requests would cost about 3,200 hosted Mac minutes and two trains about 920. Train 1 is
Mona Lisa's (#9845 with #9883 and chatdroprec-8055 folded in). This is train 2, opened after train 1 merges, since
#9832 stands on #9845.

## What finished looks like

One branch on current main carrying the four cards below, each card's commits kept together and in order, every
conflict between them resolved, the iPhone logic tests and the repo's ios.*.test.js passing, the iPhone suites passing
on this Mac's simulator queue, one challenge-loop proof for the whole branch, and one pull request that lists each card
with its commits so a real red can be traced to one card and that card backed out without the others waiting.

## The cards, in order (cherry-picked from their own reviewed branches)

1. **#9832** (textsize-9832): the Text size control in Settings, the app's own size on every screen and sheet.
2. **#9731, the iPhone half** (phonehalf-9731): one tap on Allow after a texted second step, and the code kept small.
3. **#9857** (chatlist-9857): the New chat list switch comes out of Settings; a chat always opens on the new list.
4. **#8956** (oneinfo-8956): a project's info is one screen with nothing on it twice.

Each card has its own plan and its own converged proof under .claude/plans/; this file covers only the train.

## Where the cards met (the conflicts, and how each was resolved)

- **Settings (SettingsView.swift):** #9832 placed Text size directly above the Chat section; #9857 removed the Chat
  section. Resolved by keeping Text size and dropping Chat, so Text size sits between the account section and Blocked,
  and by dropping "chat" from the KOSMOS_SAMPLE_SCROLL sample values (its section is gone).
- **#9832's placement check (ios.textsize-9832.test.js):** it asserted Text size sits right above Chat. Now it asserts
  the section sits between the account section and Blocked. Control: with Blocked moved away, the check fails.
- **Project info (ProjectInfoView.swift):** #8956 added a sheet for editing the name and description (editSheet) and a
  task read on appearance; #9832 requires every sheet to carry the app's text size (.appTextSize(), guarded by
  ios.textsize-sheets-9832.test.js). Resolved by keeping both: #8956's refresh and task read, #9832's Group wrapper on
  the add-member sheet, and .appTextSize() on the new edit sheet.

## Decided

- **One proof for the train, made on the combined branch** (Splinter's rule 3). Findings that only restate a card's
  settled review are defended by pointing at that card's proof, not rebuilt.
- **No old pull requests to close:** none of the four cards had one open.

## Measured on the combined branch (12-04)

- iPhone logic tests: all 30 runners pass (main 2992/2992, room 1253/1253, taskpage 1233/1233, settings 87/87 and
  the rest), after the iteration 1 fixes.
- The repo's ios.*.test.js and the server tests the cards touch: pass (the validation helper's full run, and the four
  card-touched tests 12/12).
- TextSizeUITests on the combined build: the one test where two cards meet with no textual conflict. Its "top" case
  drags the row to 20% of the screen, which needs list below the row, and #9857 removed the Chat section that sat
  there in #9832's own branch. Run on a fresh simulator, 08:39 to 08:47: all four tests pass. The "top" case reached
  its start (row at 124 points), settled at the top (62) and held through three more steps; middle and bottom held too.

## Still to run

Everything under "Measured" above was run on today's main, without train 1. Train 1 changes six files this branch
also changes (ChatView.swift, ContentView.swift, TasksView.swift, BoardLogic.swift, LogicTests/main.swift and
ios/tools/ui-sample.sh); the Swift ones merge with no conflict, so nothing textual would warn of a clash there.
After the rebase onto train 1, before the pull request opens, all of it runs again:

- the iPhone logic runners, the repo's ios.*.test.js and the server tests the cards touch;
- the full iPhone suites on the simulator queue.

## Expected at the rebase

- ios/tools/ui-sample.sh: a trial merge against #8055's branch conflicts in the header comment and the `classes=`
  line. Train 1 raises WarmReturnChatUITests from 3 to 5 and rewrites its comment; this branch drops
  NewChatListSwitchUITests:2 and its comment. Keep both: WarmReturnChatUITests:5 with its new comment, and no
  NewChatListSwitch entry. Taking this branch's side would put the count back to 3.

## Weakest premise

That the cards meet only where git reported a conflict. Two cards can change the same behaviour in different files
without a textual conflict; the review loop on the whole branch and the iPhone suites on the combined build are what
look for that.
