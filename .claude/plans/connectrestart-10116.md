# kosmos#10116: a connect computer restarts onto an installed update once the person is away

**Asked by:** Splinter 12-05 12:58, from Angel's proposal on #9827 (Josh's laptop kept running an app from before notifications because a connect computer never restarts onto an installed update unasked).

**Finished looks like:** on a computer set to connect, with updates on, an update that installs while the person is using it shows the Restart bar as today; once nobody has touched the Mac for 2 minutes and the board page it shows says nothing would be lost, the app restarts by itself and opens again on the same computer's page (the conversation that was open). Served, then observed on a connect computer.

## The rule (#4347, and where it differs)
- #4347 (Macs that run agents): restart when the page says safe; with another app in front, only after 30 s of no input on the whole Mac; ask the person when the page cannot tell or words have waited 10 minutes; never under the app's own dialog; What's New holds while attended.
- #10116 (connect computers), as built after four review rounds:
  - never asks, because the Restart bar is the question; the bar promises a restart by itself only while that loop runs;
  - the whole Mac idle for 2 minutes, or 5 with Kosmos in front; time asleep never counts;
  - waits while: a dialog of the app's own is open, a download of its own runs, its microphone is on, the display is held awake by any app (a call, a video, a presentation), or any app is taking microphone input (sound going out does not count; on macOS 13 only an input-only microphone is read, so a headset call there is seen only if the call app keeps the display awake);
  - 24 hours of uptime waiting with nobody using the Mac, whatever holds it (a keep-awake app, a virtual microphone, the other computer switched off, a sign-in page): the bar stops promising and says to restart; the restart still happens once the hold ends;
  - only the page answer "safe" restarts; anything else waits, and the log says once per reason why (one reason per signal, naming the app that holds the display awake);
  - a window closed (Kosmos kept running) restarts closed; one in the Dock is shown briefly and goes back to the Dock; with Kosmos hidden (Cmd-H) it restarts hidden, unless its window was closed first (then closed) or was in the Dock (then as the Dock case);
  - comes back on the same computer page, keeping only the board's place keys (tab, agent, project, task, docs, sec), read once, within 10 minutes, by another process;
  - a process that came back from a restart still at its own version offers only (no loop); a launch the person made is never counted as a came-back; a later version gets its own try;
  - a failed restart goes back to the idle-gated loop; after the failure limit the bar says plainly to restart.
- Both: dictation holds a restart ("would lose"); a message read aloud, or conversation mode reading a reply, holds ("not now") while the browser is still speaking.
- "Not Now" on the bar hides the offer for this version; the restart while away still happens. Decided: the bar is the attended question, the self-restart is for when nobody is there.

## Overturned
"Installed because updates are on, or a dialog of ours is open: never restart unasked" (#4382 review 1). That rule protected words typed on the page. The page's own check now covers that, and nothing runs on a connect computer.

## Rejected
- Restarting the moment the update lands: it would cut a person off mid-sentence.
- Asking each time: the bar already asks, and an ask is what gets dismissed.
- Waiting forever on a put-away window (review 3): it left the #9827 laptop, which keeps Kosmos running with its window closed, on the old app.

## Weakest premise
That no input plus the busy signals means nobody is there. Covered: drafts, replies, uploads, sends, dialogs, What's New, dictation, reading aloud, downloads, a display held awake, a microphone in use. Not covered: someone reading the screen without touching it, in an app that holds nothing awake, for 2 minutes with Kosmos behind (5 in front). Reading aloud is held by the page only: a board older than this release does not hold for it, so on such a board a reading over 2 minutes with Kosmos behind can be cut off (dictation has an app-side check; reading aloud has none). Scroll position is not kept. The microphone check's positive arm is unmeasured (this Mac has no microphone; sound going out measured as not counted). Not measured: whether the computer's sign-in survives the reopen (it loads the computer address directly). Also not measured: whether the page in a window that starts closed loads and answers. All three to be checked on the served app in connect mode before the card closes.

## Validation
- Update self-test: 62 rows. Every Mac app self-test the bundle runs.
- The display-held-awake reading measured on this Mac with a control (0, 1 while held, 0 after), and its holder named; sound playing out read as output, not input.
- 58 related test files (1343 tests), and the repo-wide lints.
- Each guard perturbed (dictation hold, idle call, the last decision's reads).
- Blind review rounds (proof file).
