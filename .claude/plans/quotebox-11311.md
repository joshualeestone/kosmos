# kosmos#11311: text left unsent in the input box is not the agent asking

**Seen 2026-12-16 CST:** the phone said "Splinter asked you something" with no question open. A message quoting another agent's dialog had
been left unsent in that agent's input box, and the board read the quoted menu as the agent's own.

**Cause, measured:** the saved screen, read by `status.classify` from main, is `needs_you` ("it is asking you something") and
`chat.questionIn` finds a question. Controls: the same screen with an empty box, and with ordinary unsent text, are idle with no question.

**Change:** `status.withoutUnsentText` blanks the text inside Claude Code's input box, and five readers use it: `classify`,
`chat.questionIn`, `startupMenuIn` (the typing refusal on a just-started card), `claudeMenuRefusal` (the same on a busy card) and the
reminder sweep's `screenOpen`. All five were fooled by a quoted dialog. Every rule after
that step in `classify` is covered, so unsent words about a usage limit or a failed sign-in no longer count either.

**And the three menu readers** (`claudeQuestionMenu`, `claudeQuestionMenuUp`, `claudePermissionPrompt`) blank it themselves (kosmos#11323).
They decide which number the board presses for an answer, and whether it presses Escape before a typed reply. On a card asking for another
reason, a menu only quoted in unsent text got that key: Escape at a live prompt can interrupt the agent. Doing it inside the readers covers
every caller.

**A long text has an end out of sight, and Claude Code has two displays.** Captured from a real 2.1.349 pane with a made-up report:
- full screen: the box scrolls and its edge says so, "─── ↑ 30 more ───" above, "─── ↓ 22 more ───" below when the cursor has moved up,
  and a named session's name at the end of the top edge, where a long one leaves no rule before it, on a short box too;
- the other display: the box grows past the top of the pane, so no top edge is on the screen at all.
Both are in use on the fleet, so `claudeBox` reads every one of them, and eight screens are recorded in `test-support/claude-screens`. The board also reads
scrollback (40 and 200 rows). Captured live with it, the second display always has the box's own top edge or nothing but its rows there, also
after the box was cleared and filled again, and all read right.

**Why the box only, and not a menu above it.** Existing tests hold that a menu above a live box still reads as asking ("blocked beats
busy"), and showing a blocked agent as fine is worse than a false alarm. So a dialog quoted in the conversation itself still reads as
asking, as before. The message that caused this no longer quotes dialogs.

**What keeps a real dialog safe:** the box needs its top rule and mark, or the "more" edge, or nothing but its own rows up to the top of
the pane; rows indented by two; a bottom rule; and the prompt's own footer below. A dialog replaces that footer. Every recorded dialog in `test-support/claude-screens` comes back unchanged,
and a test holds that.

**Weakest premise:** that a dialog always replaces the prompt's footer. The code already rests on it (the idle rule in `classify`).

**What the false reading was hiding:** with the card no longer asking, a message could be typed behind the unsent text and one Enter send
both. The guard that reads the box first (`composerText`) looks for the box's ❯, and a box whose first row is out of sight draws none, so it
could not read it, or read an older box further up as empty. The existing design already says what to do with a box that shows only its
end, so `composerText` now returns those visible rows with `cut`, and the rest follows unchanged: other text is never typed behind, the
board's own long line is recognised by its end and pressed (never with rows hidden below: those cannot be its own, and
the text says "↓ 5 more" at its end, so it does not match), the card says text is waiting, and the sweep leaves it as "too long to read
whole". `claudeBox` is the one finder behind this and the blanking.

**Still read as asking, as before (each errs toward asking, never toward calm):**
- a prompt whose footer has none of ⏵⏵, "⏸ manual mode on", "⏸ plan mode on" and "? for shortcuts". The manual footer is recorded; the plan
  one is Claude Code's wording for the same row.
- text after the shell mark (`!`) in place of ❯.
- unsent text whose first row is a numbered item, while that row is in sight.

The box's first row may be the first row captured, its top edge just out of reach: that is read as the box too.

The count of background jobs under the box (`backgroundShellsIn`) uses the same finder, so a box taller than it shows no longer reads as none.

Other providers' prompts are not touched.

**Tested:** `engine/status.unsenttext-11311.test.js`, new cases in the menu-hold, 6436 and 6717 files (each fails with its piece removed), the saved screen, and a throwaway board with a control (results on the card).
