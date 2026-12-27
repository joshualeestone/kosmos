# heldshots-11466: hosted-simulator pictures for #11466 and #11183, and #11028 in dark

Splinter (12-27 06:14): give the needs-device cards light and dark pictures from a hosted simulator, needs-device kept.
#11466 had no picture at all, and #11028's were light only.

## What this changes
- ios/Kosmos/BoardClient.swift: KOSMOS_SAMPLE_HELD_DM=1 (KOSMOS_SAMPLE_HELD is #7072's held room) (sample board, Debug sample launches only) adds two of the person's
  messages to Dana's chat: one the Mac could not deliver, then one it holds to send by itself, with the server's held
  reason text.
- ios/KosmosUITests/DesignShotsUITests.swift: testAHeldMessageAddsNoNoteToItsLabel, light and dark. A row's spoken label
  ends with its note in lower case; the undelivered message's "message failed to deliver" is the control that the
  reading finds a note, and the held message's label must end with its own words, so any note after them fails. The reason text
  is drawn only under such a note, so the same check covers it. Kept as 11466-held-shows-nothing.
- The two #11028 tests now run light and dark (missedRuns takes the theme).
- ios/Kosmos/BoardClient.swift: KOSMOS_SAMPLE_QUESTIONFORM=1 puts Farah on Claude Code's question form (needs_you and
  askingQuestion, no word of the Mac's own), =control the same row without askingQuestion; either gives her a short
  chat so it opens. testAnAgentOnTheQuestionFormReadsQuestion: her chat says "Status: Question" on the form and
  "Status: Issue" in the control, light and dark; the form is kept as 11183-question-form-status. The sample sends the row
  as a current Mac does: askingQuestion with cardlabel.js's word "Question" and tone "asked"; the control is the row for
  needs_you without it (word "Issue").
- ios/tools/ui-sample.sh: two more DesignShotsUITests methods (with roommissed-10858's one, main's 28 becomes 31).

## Decided
- No job limit is changed. A raise from 75 to 90 minutes was in an earlier version of this branch; kosmos#11896 then
  split the uikit list job into thirds (each about 32 to 34 minutes of tests), so it was dropped.
- Each test also has ui-sample.sh's own 420-second stop. On run 52094059113 testLeaveItOnAScrolledRow took 46.7 s and
  testLeaveItsAnswerAtTheLargestText 59.3 s for their light passes, so with dark they come to about 94 s and 119 s.
- #10858 (the room's held post) and #11189 are not in this branch: #11189's result is on the computer's page, not the
  phone's, and #10858 needs a room sample of its own.

## Not done
- A look on a real phone. needs-device stays on both cards.
- The held message's check reads the bubble's spoken label, which ChatView writes by hand. It proves that label adds no
  note for a held message, not that nothing is drawn under the bubble; the picture is what shows that.
