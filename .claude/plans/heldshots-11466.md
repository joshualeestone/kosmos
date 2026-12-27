# heldshots-11466: hosted-simulator pictures for #11466 and #11183, and #11028 in dark

Splinter (12-27 06:14): give the needs-device cards light and dark pictures from a hosted simulator, needs-device kept.
#11466 had no picture at all, and #11028's were light only.

## What this changes
- ios/Kosmos/BoardClient.swift: KOSMOS_SAMPLE_HELD_DM=1 (KOSMOS_SAMPLE_HELD is #7072's held room) (sample board, Debug sample launches only) adds two of the person's
  messages to Dana's chat: one the Mac could not deliver, then one it holds to send by itself, with the server's held
  reason text.
- ios/KosmosUITests/DesignShotsUITests.swift: testAHeldMessageShowsNothingUnderIt, light and dark. A row's spoken label
  ends with its note in lower case; the undelivered message's "message failed to deliver" is the control that the
  reading finds a note, and the held message's label must end with its own words, so any note after them fails. The reason text
  is drawn only under such a note, so the same check covers it. Kept as 11466-held-shows-nothing.
- The two #11028 tests now run light and dark (missedRuns takes the theme).
- ios/Kosmos/BoardClient.swift: KOSMOS_SAMPLE_QUESTIONFORM=1 puts Farah on Claude Code's question form (needs_you and
  askingQuestion, no word of the Mac's own), =control the same row without askingQuestion; either gives her a short
  chat so it opens. testAnAgentOnTheQuestionFormReadsQuestion: her chat says "Status: Question" on the form and
  "Status: Issue" in the control, light and dark; the form is kept as 11183-question-form-status. The sample sends no word
  of the Mac's own, so the shot is the phone's fallback, the path of a Mac that sends none; a current Mac sends
  "Question" itself.
- ios/tools/ui-sample.sh: DesignShotsUITests:24 to 26.
- .github/workflows/ios.yml: the uikit list job's limit from 75 to 90 minutes.

## Decided
- The limit is raised rather than a class moved to 2/2: 1/2 took 65, 66 and 74 minutes on the last three green runs,
  so it was near its limit before this change, and moving a class changes where every other test runs. Rejected
  dropping #11028's dark pass, which is what was asked for. Weakest premise: 74 minutes may have been one slow runner.
- Each test also has ui-sample.sh's own 420-second stop. On run 52094059113 testLeaveItOnAScrolledRow took 46.7 s and
  testLeaveItsAnswerAtTheLargestText 59.3 s for their light passes, so with dark they come to about 94 s and 119 s.
- #10858 (the room's held post) and #11189 are not in this branch: #11189's result is on the computer's page, not the
  phone's, and #10858 needs a room sample of its own.

## Not done
- A look on a real phone. needs-device stays on both cards.
