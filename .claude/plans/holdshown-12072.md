# holdshown-12072: the iPhone tells the Mac a for-you hold's question was shown

Card: kosmos#12072 (from the 12-31 feedback triage). Asked by Splinter 17:29 CST.

## Problem
#11611 records the first time the person's screen showed a for-you hold's question (`onHoldShownAt`), so
`kosmos task show` can say "shown on the person's screen" or "not shown yet". Only the board page writes it
(web/index.html `holdShownSweep`, `POST /api/project/<p>/task/<n>/hold-shown {question}`). The iPhone app
never called that route, so a person who reads and answers holds on the phone leaves every hold reading
"not shown yet".

## Change
- `ios/Kosmos/TaskPageLogic.swift`:
  - the page reads `onHoldShownAt` and the question as kept (`onHoldBecause`, raw).
  - `TaskPage.holdShownQuestion` follows the board's holdShownKey rules: on hold, for the person, not the
    person's own hold, open, no record yet, a real number.
  - `Board.taskHoldShownRequest` goes through the shared `taskPost`.
  - Also added: `holdShownAnswered` (2xx or 409), `holdShownTriesMax` (2) and `holdShownAgain` (60 s, the
    board's HOLD_SHOWN_AGAIN_MS).
- `ios/Kosmos/TaskPageModel.swift`: `markHoldShown()` runs on every page tick after the task is read. It
  sends only while the person is present (the page on screen, the app in front, a touch in the last two
  minutes, the same gate as the seen mark), on a task still on their computer, and not while their own
  hold change is in the air or a saved hold has not been read back (the hold's lines are not drawn then).
  It runs after the activity read, so the first open of a task never waits on it. An answered
  (task, question) is not sent again for a minute, then once more if no record has been read back.
- `server.ios-routes-6838.test.js`: the route is added to the taskRoute callers and to the taskPost SITES
  entry, so the board must keep answering it.
- `ios/LogicTests/taskpage/main.swift`: `holdShownModelTests`, driven through the real `tick`.

## Decided
**The task page only, not the Tasks list.**
- Why: the page has the presence gate the seen mark already uses. The list has none, so a list sweep
  would mark a question shown while the phone sits open and unread.
- The board does count the Tasks-view row. This is a deliberate difference, and it errs toward "not shown
  yet", which only makes the agent ask again.

**Rejected:** a sweep over every row the Tasks list draws. It needs a presence notion the list does not
have, and rows are cut to a line (`rowLine`), so "drawn" is weaker there.

**Weakest premise:** a person who reads the question in the Tasks list and answers the agent in a chat,
without opening the task, still leaves "not shown yet". I judge that rare, because taking a hold off is
done on the task page.

**What would change my mind:** feedback that holds answered from the list read "not shown".

**Android** is likely the same (per the card). It is not built here: the Android app is not mine to change
in this PR, so it gets its own card.

## Proof
- Node, this Mac: 264 of 264 iPhone and hold-shown tests pass. Mutant: with "hold-shown" removed from the
  routes test's expect list, that test goes red and names the route.
- Swift compiles and the LogicTests run only on the CI hosted Macs (no Swift builds on the fleet Mac).
- Controls in the new suite:
  - an agent's hold not for the person
  - the person's own hold
  - a closed task
  - a task not on hold
  - the person away
  - the page off screen
- Retry behaviour pinned in the same suite: two failures, then stop; a 409 settles it; a changed question
  is sent at once; one more after the minute when no record is read back.
- Not pinned by a test (reasoned): the `holdShown == nil` arm (a saved hold not read back), and a cancelled
  send not counting as a failure.

## Review
- Round 1 (sonnet): 4 WARNINGs, all fixed.
  - the off-screen control could not fail (it sat behind the minute throttle); it now runs on a fresh page
    with a positive arm.
  - the new function had split markSeen from its comment; it moved below markSeen.
  - the comment claimed `holdShown` meant "being saved"; added `!holding` and corrected the comment.
  - the mark delayed the first activity read; the call moved after it.
- NITs taken: `!gone`, a parsed-page premise on each control, the resend test.
- Round 2 (opus): 1 BLOCKER, reasoned: `project`/`number` were read before the same scope's local `let
  (project, number)`, which Swift rejects. The let now comes first. 1 CONVENTION: the `!holding` reason
  (the lines ARE drawn then); the comment now says why. NITs taken: a real nil "no answer" in the retry
  test; the plan's "once" wording.
