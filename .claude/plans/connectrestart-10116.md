# kosmos#10116: a connect computer restarts onto an installed update once the person is away

**Asked by:** Splinter 12-05 12:58, from Angel's proposal on #9827 (Josh's laptop kept running an app from before notifications because a connect computer never restarts onto an installed update unasked).

**Finished looks like:** on a computer set to connect, with updates on, an update that installs while the person is using it shows the Restart bar as today; once nobody has touched the Mac for 2 minutes and the board page it shows says nothing would be lost, the app restarts by itself and opens again on the same computer's page (the conversation that was open). Served, then observed on a connect computer.

## The rule (#4347, and where it differs)
- #4347 (Macs that run agents): restart when the page says safe; with another app in front, only after 30 s of no input on the whole Mac; ask the person when the page cannot tell or words have waited 10 minutes; never under the app's own dialog; What's New holds while attended.
- #10116 (connect computers):
  - never asks, because the Restart bar is the question;
  - the whole Mac idle for 2 minutes, front or not;
  - any answer but "safe" waits (a Kosmos+ page that is not a board cannot answer, so it waits);
  - never under the app's own dialog;
  - comes back on the same computer page (query dropped, read once, within 10 minutes, by another process).
- Both: dictation now holds a restart (page check), since talking is not a click or key.

## Overturned
"Installed because updates are on, or a dialog of ours is open: never restart unasked" (#4382 review 1). That rule protected words typed on the page. The page's own check now covers that, and nothing runs on a connect computer.

## Rejected
- Restarting the moment the update lands: it would cut a person off mid-sentence.
- Asking each time: the bar already asks, and an ask is what gets dismissed.

## Weakest premise
That an unasked restart on a viewing computer never loses anything. The page's check covers drafts, replies, uploads, sends, dialogs, What's New and now dictation. It does not cover scroll position (not kept by design), or a call or recording that is not dictation. To be measured on the served app in connect mode before the card closes.

## Validation
- Update self-test: 44 rows, 18 of them new.
- Every Mac app self-test the bundle runs.
- 22 related test files (322 tests), and the repo-wide lints.
- Each guard perturbed: dictation hold, idle restart call.
- Blind review rounds.
